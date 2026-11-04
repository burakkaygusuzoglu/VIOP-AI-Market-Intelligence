"""Strategy validation through the real Phase 12 runner and real PostgreSQL.

Items I, J, P, R, S of the workstream brief, end to end. The runner is the
one production composes plus the TEST_FIXTURE contract every backtest test
uses (disclosed in ``backtest_support``); without it, as in this deployment,
validation is refused - which is test J.

The ``trending`` fixture is perfectly periodic, so its trades are alike by
construction. These tests are about plumbing, partitions and honesty, not
about any result the fixture happens to produce.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.adapters.performance.backtest_source import BacktestRunPerformanceSource
from app.adapters.persistence.backtest_store import SqlAlchemyBacktestStore
from app.adapters.persistence.database import Database
from app.adapters.products.futures import FuturesSnapshotCodec
from app.application.backtest.ports import StoredRun
from app.application.backtest.service import BacktestRunner, RunRequest
from app.application.validation.service import (
    DATASET_PROVENANCE,
    StrategyValidationService,
    ValidationError,
    ValidationRequest,
)
from app.core.config import Settings
from app.domain.backtest.strategies.ema_crossover import EmaCrossoverStrategy
from app.domain.common.enums import Timeframe
from app.domain.paper.rules import (
    FeeMode,
    FeePolicy,
    SimulationPolicy,
    SlippageMode,
    SlippagePolicy,
)
from app.domain.validation.partition import PartitionPlan, Window
from app.domain.validation.robustness import ParameterSpec
from app.domain.validation.scorecard import Dimension, DimensionStatus
from app.domain.validation.walk_forward import WalkForwardConfig
from tests.factories_replay import BASE
from tests.integration.backtest_support import (
    ACCOUNT,
    RISK,
    WALL,
    ScriptedStrategy,
    runner,
    seed_dataset,
    trending,
)
from tests.integration.paper_support import FixedClock, truncate

pytestmark = pytest.mark.integration


def bar(index: int):  # type: ignore[no-untyped-def]
    return BASE + timedelta(minutes=5 * index)


PLAN = PartitionPlan(
    development=Window(bar(30), bar(700)),
    validation=Window(bar(700), bar(1000)),
    holdout=Window(bar(1000), bar(1390)),
)


class Recording:
    """The real runner, recording the order in which segments were run."""

    def __init__(self, inner: BacktestRunner) -> None:
        self.inner = inner
        self.labels: list[str] = []
        self.intervals: dict[str, tuple[object, object]] = {}

    async def run(self, request: RunRequest) -> StoredRun:
        label = request.attempt_key.split("-", 1)[1]
        self.labels.append(label)
        self.intervals[label] = (request.interval.start, request.interval.end)
        return await self.inner.run(request)


@pytest.fixture
async def database(migrated: Settings) -> AsyncIterator[Database]:
    db = Database(migrated.sqlalchemy_url)
    await truncate(db)
    try:
        yield db
    finally:
        await db.dispose()


def service(
    database: Database, inner: BacktestRunner | None = None
) -> tuple[StrategyValidationService, Recording]:
    recording = Recording(inner or runner(database))
    return (
        StrategyValidationService(
            runner=recording,
            outcomes=lambda run_id: BacktestRunPerformanceSource(
                SqlAlchemyBacktestStore(database), FuturesSnapshotCodec(), run_id
            ),
            clock=FixedClock(WALL),
        ),
        recording,
    )


def request(dataset_id: str, **changes: object) -> ValidationRequest:
    values: dict[str, object] = {
        "key": "integration-validation-01",
        "dataset_id": dataset_id,
        "driver": Timeframe.M5,
        "strategy": EmaCrossoverStrategy(),
        "account": ACCOUNT,
        "risk": RISK,
        "simulation": SimulationPolicy(),
        "plan": PLAN,
    }
    values.update(changes)
    return ValidationRequest(**values)  # type: ignore[arg-type]


async def counts(database: Database, sql: str) -> str:
    async with database.engine.connect() as connection:
        return str((await connection.execute(text(sql))).scalar_one())


class TestRProvenanceAndSDeterminism:
    async def test_a_result_names_everything_needed_to_reproduce_it(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        result = await validation.validate(request(dataset.dataset_id))
        p = result.provenance

        assert p.dataset_id == dataset.dataset_id
        assert p.dataset_provenance == DATASET_PROVENANCE
        assert p.symbol == "TEST_FIXTURE_FUT"
        assert (p.strategy_id, p.strategy_version) == ("ema-crossover-atr", "1.0.0")
        assert p.strategy_parameters["fast_period"] == "9"
        assert (
            p.simulation["slippage_mode"] == "ZERO" and p.simulation["fee_mode"] == "NOT_MODELLED"
        )
        assert p.plan == PLAN
        assert set(p.run_fingerprints) == {"DEV", "VALID", "HOLD"}
        assert all(f.startswith("BC-") and len(f) == 35 for f in p.run_fingerprints.values())
        assert all(r.startswith("BR-") for r in p.run_ids.values())
        assert (p.data_start, p.data_end) == (bar(30), bar(1390))
        assert result.validation is not None

    async def test_repeating_a_validation_repeats_nothing_and_says_the_same(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        first = await validation.validate(request(dataset.dataset_id))
        runs_after_first = await counts(database, "select count(*) from backtest_runs")
        second = await validation.validate(request(dataset.dataset_id))

        assert second == first
        assert await counts(database, "select count(*) from backtest_runs") == runs_after_first


class TestPHoldoutIsSealed:
    async def test_diagnostics_run_on_development_and_the_holdout_runs_last(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, recording = service(database)

        result = await validation.validate(
            request(
                dataset.dataset_id,
                cost_scenarios=(
                    (
                        "SLIPPAGE_ONE_TICK",
                        SimulationPolicy(
                            slippage=SlippagePolicy(SlippageMode.FIXED_POINTS, Decimal("0.25"))
                        ),
                    ),
                ),
                parameters=(ParameterSpec("fast_period", "9", "8", "10"),),
            )
        )

        assert recording.labels[-1] == "HOLD"
        development_end = PLAN.development.end
        for label in ("DEV", "COST0", "PARFPL", "PARFPU"):
            start, end = recording.intervals[label]
            assert start >= PLAN.development.start and end < development_end  # type: ignore[operator]
        for row in result.parameters.rows:  # type: ignore[union-attr]
            assert all(t.closed_at < PLAN.sealed_from for t in row.row.sample.trades)

    async def test_walk_forward_reaching_the_holdout_is_refused_before_any_run(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, recording = service(database)
        reaching = WalkForwardConfig(
            start=bar(30),
            end=bar(1100),
            development=timedelta(minutes=5 * 300),
            evaluation=timedelta(minutes=5 * 200),
            step=timedelta(minutes=5 * 200),
        )

        with pytest.raises(ValidationError) as caught:
            await validation.validate(request(dataset.dataset_id, walk_forward=reaching))

        assert caught.value.code == "HOLDOUT_SEALED"
        assert recording.labels == []


class TestICostsCanReducePerformance:
    async def test_a_stated_cost_scenario_lowers_the_expectancy(self, database: Database) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        result = await validation.validate(
            request(
                dataset.dataset_id,
                cost_scenarios=(
                    (
                        "SLIPPAGE_TWO_TICKS",
                        SimulationPolicy(
                            slippage=SlippagePolicy(SlippageMode.FIXED_POINTS, Decimal("0.50"))
                        ),
                    ),
                    (
                        "FEE_STATED",
                        SimulationPolicy(
                            fees=FeePolicy(FeeMode.USER_DEFINED_PER_UNIT, Decimal("2"))
                        ),
                    ),
                ),
            )
        )
        costs = result.costs
        assert costs is not None
        changes = dict(costs.expectancy_change)

        assert changes["SLIPPAGE_TWO_TICKS"].value is not None
        assert changes["SLIPPAGE_TWO_TICKS"].value < 0
        fee = next(s for s in costs.scenarios if s.name == "FEE_STATED")
        assert fee.metrics.basis.value == "REALIZED_NET"
        assert fee.assumptions["fee_per_unit"] == "2"
        assert changes["FEE_STATED"].value is not None and changes["FEE_STATED"].value < 0


class TestJNoMetadataNoPnl:
    async def test_without_verified_metadata_validation_is_refused_and_prices_nothing(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database, runner(database, with_products=False))

        with pytest.raises(ValidationError) as caught:
            await validation.validate(request(dataset.dataset_id))

        assert caught.value.code == "PRODUCT_METADATA_UNAVAILABLE"
        assert await counts(database, "select count(*) from backtest_positions") == "0"


class TestRefusals:
    async def test_an_illegal_neighbour_is_refused_not_adjusted(self, database: Database) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        with pytest.raises(ValidationError) as caught:
            await validation.validate(
                request(
                    dataset.dataset_id, parameters=(ParameterSpec("fast_period", "9", "8", "20"),)
                )
            )
        assert caught.value.code == "PARAMETER_VALUE_INVALID"

    async def test_a_strategy_without_perturbable_parameters_is_refused(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        with pytest.raises(ValidationError) as caught:
            await validation.validate(
                request(
                    dataset.dataset_id,
                    strategy=ScriptedStrategy({}),
                    parameters=(ParameterSpec("fast_period", "9", "8", "10"),),
                )
            )
        assert caught.value.code == "PARAMETERS_UNSUPPORTED"

    async def test_a_request_needing_too_many_runs_is_refused(self, database: Database) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, recording = service(database)
        many = WalkForwardConfig(
            start=bar(30),
            end=bar(990),
            development=timedelta(minutes=5 * 30),
            evaluation=timedelta(minutes=5 * 30),
            step=timedelta(minutes=5 * 30),
        )

        with pytest.raises(ValidationError) as caught:
            await validation.validate(request(dataset.dataset_id, walk_forward=many))
        assert caught.value.code == "RESOURCE_LIMIT"
        assert recording.labels == []


class TestEndToEnd:
    async def test_walk_forward_keeps_every_window_and_datasets_are_untouched(
        self, database: Database
    ) -> None:
        dataset = await seed_dataset(database, trending(1400))
        digest_sql = "select md5(string_agg(c::text, '|' order by c::text)) from replay_candles c"
        before = await counts(database, digest_sql)
        validation, recording = service(database)
        walk = WalkForwardConfig(
            start=bar(30),
            end=bar(990),
            development=timedelta(minutes=5 * 300),
            evaluation=timedelta(minutes=5 * 200),
            step=timedelta(minutes=5 * 200),
        )

        result = await validation.validate(request(dataset.dataset_id, walk_forward=walk))

        assert result.walk_forward is not None
        assert len(result.walk_forward.windows) == len(walk.windows()) == 3
        assert {f"WF{i:02d}{k}" for i in range(3) for k in "DE"} <= set(recording.labels)
        assert result.walk_forward.pooled_evaluation.trade_count == sum(
            w.evaluation.trade_count for w in result.walk_forward.windows
        )
        assert await counts(database, digest_sql) == before

    async def test_the_scorecard_is_honest_about_a_small_fixture(self, database: Database) -> None:
        dataset = await seed_dataset(database, trending(1400))
        validation, _ = service(database)

        result = await validation.validate(request(dataset.dataset_id))
        card = result.scorecard

        assert card.of(Dimension.SAMPLE_QUALITY).status is DimensionStatus.INSUFFICIENT_EVIDENCE
        assert card.of(Dimension.REGIME_STABILITY).status is DimensionStatus.INSUFFICIENT_EVIDENCE
        assert result.regimes.tagged_trades == 0  # no regime source in Part 1
