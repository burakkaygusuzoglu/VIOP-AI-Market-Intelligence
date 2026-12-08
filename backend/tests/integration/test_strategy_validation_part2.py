"""Strategy validation Part 2 against real PostgreSQL.

What only the real database and the real engines can show:

* **Causal regimes.** Each backtest entry's regime is classified from candles
  whose coverage ended at or before the decision, by the existing analysis.
  Changing every candle *after* a decision changes nothing about its regime;
  the database itself refuses a regime that read past its decision.
* **Immutable evidence.** Regime evidence and published validations are
  append-only; re-tagging and re-publishing write nothing new.
* **Deterministic retries and run isolation.** The same key and request
  return the published document; a different request under the same key is a
  conflict; two keys never share a run.
* **The API.** Creation, reading, listing and refusal over HTTP, including the
  production refusal ``PRODUCT_METADATA_UNAVAILABLE`` with nothing written.
* **Persisted Shadow comparison.** A stored shadow run is compared on
  decisions only when it observed the same dataset, rules, parameters, driver
  and market time; its journal is read, never written.

As in Part 1, the runner is the production composition plus the disclosed
TEST_FIXTURE contract; without it, validation is refused.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from dataclasses import replace
from datetime import timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError, IntegrityError

from app.adapters.contract_metadata.manual_provider import ManualContractMetadataProvider
from app.adapters.market_data.csv_provider import CsvCandleTextParser
from app.adapters.performance.backtest_source import BacktestRunPerformanceSource
from app.adapters.persistence.backtest_store import SqlAlchemyBacktestStore
from app.adapters.persistence.database import Database
from app.adapters.persistence.replay_store import SqlAlchemyReplayStore
from app.adapters.persistence.shadow_store import SqlAlchemyShadowStore
from app.adapters.persistence.validation_store import (
    SqlAlchemyRegimeEvidenceStore,
    SqlAlchemyValidationStore,
)
from app.adapters.products.futures import FuturesProductResolver, FuturesSnapshotCodec
from app.adapters.validation.readers import ReplayDatasetCandles, StoredShadowJournal
from app.api.schemas.validation import ValidationDocumentModel
from app.application.analysis.orchestrator import run_analysis
from app.application.analysis.request import AnalysisRequest, TimeframeDataset
from app.application.analysis.serialisation import candles_to_csv
from app.application.backtest.service import BacktestRunner
from app.application.shadow.ports import StoredShadowRun
from app.application.validation.regime_tagging import RegimeTagger
from app.application.validation.service import (
    StrategyValidationService,
    ValidationError,
    ValidationRequest,
)
from app.core.config import Settings
from app.domain.backtest.run import RunStatus
from app.domain.backtest.strategies.ema_crossover import (
    IDENTIFIER,
    VERSION,
    EmaCrossoverStrategy,
)
from app.domain.common.enums import Timeframe
from app.domain.paper.rules import SimulationPolicy
from app.domain.shadow.run import EndReason, ShadowRunStatus
from app.domain.validation.monte_carlo import MonteCarloConfig, SequenceMethod
from app.domain.validation.partition import PartitionPlan, Window
from app.main import create_app
from tests.factories_paper import paper_contract
from tests.factories_replay import BASE, Row, aggregate
from tests.integration.backtest_support import (
    ACCOUNT,
    RISK,
    WALL,
    candles_of,
    runner,
    seed_dataset,
    trending,
)
from tests.integration.paper_support import FixedClock, truncate
from tests.integration.test_shadow_persistence import a_decision, a_run

pytestmark = pytest.mark.integration

TIMEFRAMES = (Timeframe.M5, Timeframe.M15, Timeframe.H1)
SHADOW_RUN = "SR-" + "3" * 24


def bar(index: int) -> Any:
    return BASE + timedelta(minutes=5 * index)


PLAN = PartitionPlan(
    development=Window(bar(300), bar(800)),
    holdout=Window(bar(800), bar(1390)),
)


@pytest.fixture
async def database(migrated: Settings) -> AsyncIterator[Database]:
    db = Database(migrated.sqlalchemy_url)
    await truncate(db)
    try:
        yield db
    finally:
        await db.dispose()


def service(database: Database, inner: BacktestRunner | None = None) -> StrategyValidationService:
    """Composed as ``app.main`` composes it, plus the TEST_FIXTURE runner."""
    candles = ReplayDatasetCandles(SqlAlchemyReplayStore(database))
    return StrategyValidationService(
        runner=inner or runner(database),
        outcomes=lambda run_id: BacktestRunPerformanceSource(
            SqlAlchemyBacktestStore(database), FuturesSnapshotCodec(), run_id
        ),
        clock=FixedClock(WALL),
        tagger=RegimeTagger(
            candles=candles,
            parser=CsvCandleTextParser(),
            store=SqlAlchemyRegimeEvidenceStore(database),
        ),
        candles=candles,
        shadow=StoredShadowJournal(SqlAlchemyShadowStore(database)),
        store=SqlAlchemyValidationStore(database),
    )


def request(dataset_id: str, **changes: Any) -> ValidationRequest:
    values: dict[str, Any] = {
        "key": "part2-validation-0001",
        "dataset_id": dataset_id,
        "driver": Timeframe.M5,
        "strategy": EmaCrossoverStrategy(),
        "account": ACCOUNT,
        "risk": RISK,
        "simulation": SimulationPolicy(),
        "plan": PLAN,
        "regime_timeframe": Timeframe.H1,
    }
    values.update(changes)
    return ValidationRequest(**values)


COUNT_RESULTS = "select count(*) from validation_results"
COUNT_POSITIONS = "select count(*) from backtest_positions"
COUNT_REGIMES = "select count(*) from backtest_decision_regimes"


async def scalar(database: Database, sql: str) -> Any:
    async with database.engine.connect() as connection:
        return (await connection.execute(text(sql))).scalar_one()


async def seeded(database: Database, rows: list[Row] | None = None) -> str:
    dataset = await seed_dataset(database, rows or trending(1400), timeframes=TIMEFRAMES)
    return dataset.dataset_id


# ----------------------------------------------------------------------
# Causal decision-time regimes
# ----------------------------------------------------------------------


class TestRegimesAreClassifiedAtTheDecision:
    async def test_every_entry_is_tagged_from_candles_closed_by_its_decision(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)

        result = await service(database).validate(request(dataset_id))

        assert result.regime_timeframe == "1H" and result.regime_unavailable is None
        assert result.decision_regimes, "the fixture enters, so decisions are tagged"
        hour = timedelta(hours=1)
        for regime in result.decision_regimes:
            assert regime.inputs_through is not None
            assert regime.inputs_through <= regime.decided_at
            # Exactly the 1H candles whose coverage ended by the decision.
            closed = sum(
                1 for i in range(1400 // 12) if BASE + i * hour + hour <= regime.decided_at
            )
            assert regime.candle_count == min(closed, 2_500)
            assert regime.timeframe is Timeframe.H1 and regime.rules == "regime-at-decision/v1"
        rows = await scalar(database, "select count(*) from backtest_decision_regimes")
        assert rows == len(result.decision_regimes)
        # The fixture has enough hourly history: decisions are classified, not
        # merely stated unknown - and the trades carry the regime.
        assert any(r.regime is not None for r in result.decision_regimes)
        assert result.development_regimes.tagged_trades > 0

    async def test_the_regime_is_the_one_the_analysis_gives_on_the_prefix(
        self, database: Database
    ) -> None:
        """An independent oracle: the existing analysis run directly over the
        fixture's own hourly prefix, in chronological order, never via storage."""
        dataset_id = await seeded(database)
        result = await service(database).validate(request(dataset_id))
        hourly = candles_of(aggregate(trending(1400), Timeframe.H1), Timeframe.H1)

        checked = 0
        for regime in result.decision_regimes[:4]:
            prefix = hourly[: regime.candle_count]
            outcome = await run_analysis(
                AnalysisRequest(
                    symbol="TEST_FIXTURE_FUT",
                    datasets=(
                        TimeframeDataset(
                            timeframe=Timeframe.H1,
                            content=candles_to_csv(prefix),
                            source_name="oracle",
                        ),
                    ),
                ),
                parser=CsvCandleTextParser(),
                clock=FixedClock(regime.decided_at),
                contracts=None,
            )
            assert outcome.analysis is not None
            (view,) = outcome.analysis.views.views
            assert regime.regime is view.structure.regime.regime
            checked += 1
        assert checked > 0

    async def test_changing_the_future_changes_no_regime(self, database: Database) -> None:
        """Two datasets identical up to bar 800 and different afterwards: every
        regime decided before the divergence is the same in both."""
        original = trending(1400)
        diverged = original[:800] + [
            replace(row, high=row.high + 50, close=row.close, open=row.open)
            for row in original[800:]
        ]
        first = await seeded(database, original)
        second = await seeded(database, diverged)
        validation = service(database)

        a = await validation.validate(request(first, key="part2-causal-first-01"))
        b = await validation.validate(request(second, key="part2-causal-second-1"))

        def development(result: Any) -> list[tuple[Any, ...]]:
            return [
                (r.decided_at, r.regime, r.candle_count, r.inputs_through, r.reason)
                for r in result.decision_regimes
                if r.decided_at < PLAN.development.end
            ]

        assert development(a) and development(a) == development(b)
        assert any(regime is not None for _, regime, *_ in development(a))

    async def test_a_missing_regime_timeframe_is_stated_never_guessed(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        validation = service(database)

        default = await validation.validate(request(dataset_id, regime_timeframe=None))

        assert default.regime_timeframe is None
        assert default.regime_unavailable is not None
        assert default.regime_unavailable.startswith("REGIME_EVIDENCE_UNAVAILABLE")
        assert default.decision_regimes == ()
        assert default.regimes.tagged_trades == 0
        with pytest.raises(ValidationError) as caught:
            await validation.validate(request(dataset_id, regime_timeframe=Timeframe.D1))
        assert caught.value.code == "REGIME_TIMEFRAME_UNAVAILABLE"


class TestRegimeEvidenceIsImmutable:
    async def test_re_tagging_writes_nothing_and_returns_what_was_written(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        validation = service(database)

        first = await validation.validate(request(dataset_id))
        rows = await scalar(database, "select count(*) from backtest_decision_regimes")
        second = await validation.validate(request(dataset_id))

        assert second.decision_regimes == first.decision_regimes
        assert await scalar(database, "select count(*) from backtest_decision_regimes") == rows

    @pytest.mark.parametrize(
        "statement",
        [
            "update backtest_decision_regimes set regime = 'RANGE'",
            "delete from backtest_decision_regimes",
        ],
    )
    async def test_the_database_refuses_edits(self, database: Database, statement: str) -> None:
        dataset_id = await seeded(database)
        await service(database).validate(request(dataset_id))

        with pytest.raises(DBAPIError, match="append-only"):
            async with database.engine.begin() as connection:
                await connection.execute(text(statement))

    async def test_the_database_refuses_a_regime_that_read_past_its_decision(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        await service(database).validate(request(dataset_id))
        async with database.engine.connect() as connection:
            run_id, sequence, decided = (
                await connection.execute(
                    text(
                        "select d.run_id, d.sequence, d.as_of from backtest_decisions d "
                        "left join backtest_decision_regimes r "
                        "on r.run_id = d.run_id and r.decision_sequence = d.sequence "
                        "where r.run_id is null limit 1"
                    )
                )
            ).one()

        with pytest.raises(IntegrityError, match="regime_reads_only_the_past"):
            async with database.engine.begin() as connection:
                await connection.execute(
                    text(
                        "insert into backtest_decision_regimes (run_id, decision_sequence, "
                        "position_id, decided_at, timeframe, regime, reason, inputs_through, "
                        "candle_count, dataset_id, rules) values (:r, :s, 'BP-x', :d, '1H', "
                        "null, 'forged', :later, 1, :ds, 'regime-at-decision/v1')"
                    ),
                    {
                        "r": run_id,
                        "s": sequence,
                        "d": decided,
                        "later": decided + timedelta(minutes=5),
                        "ds": dataset_id,
                    },
                )

    async def test_a_regime_cannot_describe_a_decision_that_does_not_exist(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)

        with pytest.raises(IntegrityError, match="fk_decision_regime_decision"):
            async with database.engine.begin() as connection:
                await connection.execute(
                    text(
                        "insert into backtest_decision_regimes (run_id, decision_sequence, "
                        "position_id, decided_at, timeframe, regime, reason, inputs_through, "
                        "candle_count, dataset_id, rules) values ('BR-none', 1, 'BP-x', now(), "
                        "'1H', null, 'forged', null, 0, :ds, 'regime-at-decision/v1')"
                    ),
                    {"ds": dataset_id},
                )


# ----------------------------------------------------------------------
# Publishing: deterministic retries, conflicts, isolation, immutability
# ----------------------------------------------------------------------


class TestPublishing:
    async def test_a_retry_returns_the_published_document_and_runs_nothing(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        validation = service(database)
        monte_carlo = MonteCarloConfig(seed=7, simulations=200, method=SequenceMethod.RESHUFFLE)

        first = await validation.publish(request(dataset_id, monte_carlo=monte_carlo))
        runs = await scalar(database, "select count(*) from backtest_runs")
        second = await validation.publish(request(dataset_id, monte_carlo=monte_carlo))

        assert second == first
        assert first.summary.validation_id.startswith("VR-")
        assert await scalar(database, "select count(*) from backtest_runs") == runs
        assert await scalar(database, "select count(*) from validation_results") == 1
        document = ValidationDocumentModel.model_validate(dict(first.document))
        assert document.monte_carlo is not None and document.monte_carlo.config.seed == 7
        assert document.provenance.financial_metadata["multiplier_source"] != "None"

    async def test_the_same_key_for_a_different_request_is_a_conflict(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        validation = service(database)
        await validation.publish(request(dataset_id))

        with pytest.raises(ValidationError) as caught:
            await validation.publish(request(dataset_id, regime_timeframe=Timeframe.M15))

        assert caught.value.code == "VALIDATION_KEY_REUSED"
        assert await scalar(database, "select count(*) from validation_results") == 1

    async def test_two_keys_never_share_a_run(self, database: Database) -> None:
        dataset_id = await seeded(database)
        validation = service(database)

        a = await validation.publish(request(dataset_id, key="part2-isolation-key-a"))
        b = await validation.publish(request(dataset_id, key="part2-isolation-key-b"))

        runs_a = set(dict(a.document)["provenance"]["run_ids"].values())
        runs_b = set(dict(b.document)["provenance"]["run_ids"].values())
        assert runs_a and runs_b and not runs_a & runs_b
        assert a.summary.validation_id != b.summary.validation_id

    @pytest.mark.parametrize(
        "statement",
        ["update validation_results set holdout_trades = 999", "delete from validation_results"],
    )
    async def test_a_published_validation_cannot_be_edited(
        self, database: Database, statement: str
    ) -> None:
        dataset_id = await seeded(database)
        await service(database).publish(request(dataset_id))

        with pytest.raises(DBAPIError, match="append-only"):
            async with database.engine.begin() as connection:
                await connection.execute(text(statement))

    async def test_without_verified_metadata_nothing_is_published_or_priced(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        validation = service(database, runner(database, with_products=False))

        with pytest.raises(ValidationError) as caught:
            await validation.publish(request(dataset_id))

        assert caught.value.code == "PRODUCT_METADATA_UNAVAILABLE"
        for count in (COUNT_RESULTS, COUNT_POSITIONS, COUNT_REGIMES):
            assert await scalar(database, count) == 0


# ----------------------------------------------------------------------
# Persisted Shadow comparison
# ----------------------------------------------------------------------


async def stored_shadow(database: Database, dataset_id: str, **changes: Any) -> StoredShadowRun:
    """A finished shadow run over the holdout window, journal included."""
    store = SqlAlchemyShadowStore(database)
    fields: dict[str, Any] = {
        "source_id": dataset_id,
        "strategy_id": IDENTIFIER,
        "strategy_version": VERSION,
        "strategy_parameters": dict(EmaCrossoverStrategy().parameters()),
    }
    run = replace(a_run(SHADOW_RUN), **(fields | changes))
    await store.create_run(run)
    await store.append(SHADOW_RUN, [a_decision(1, "k1"), a_decision(2, "k2")])
    return await store.finish_run(
        SHADOW_RUN,
        status=ShadowRunStatus.ENDED,
        end_reason=EndReason.STREAM_ENDED,
        ended_at=WALL,
        observations=2,
        decisions=2,
        entries=2,
        first_boundary=bar(900),
        last_boundary=bar(1000),
    )


JOURNAL_DIGEST = (
    "select md5(coalesce(string_agg(j::text, '|' order by j::text), '')) from shadow_journal j"
)


class TestShadowComparison:
    async def test_a_compatible_run_is_compared_on_decisions_and_never_written(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)
        await stored_shadow(database, dataset_id)
        before = await scalar(database, JOURNAL_DIGEST)

        result = await service(database).validate(request(dataset_id, shadow_run_id=SHADOW_RUN))

        shadow = result.shadow
        assert shadow is not None
        assert shadow.available, shadow.reasons
        assert shadow.comparison is not None
        assert shadow.comparison.shadow.entry_proposals == 2
        assert "not fills" in shadow.comparison.realized_result
        assert await scalar(database, JOURNAL_DIGEST) == before

    @pytest.mark.parametrize(
        ("changes", "reason"),
        [
            ({"strategy_parameters": {"fast_period": "7"}}, "CONFIGURATION_MISMATCH"),
            ({"driver": Timeframe.M15}, "DRIVER_MISMATCH"),
            ({"strategy_version": "0.9.0"}, "STRATEGY_VERSION_MISMATCH"),
            ({"source_id": "RD-" + "0" * 32}, "DATASET_MISMATCH"),
        ],
    )
    async def test_an_incompatible_run_is_explained_and_runs_nothing(
        self, database: Database, changes: dict[str, Any], reason: str
    ) -> None:
        dataset_id = await seeded(database)
        await stored_shadow(database, dataset_id, **changes)

        result = await service(database).validate(request(dataset_id, shadow_run_id=SHADOW_RUN))

        assert result.shadow is not None and not result.shadow.available
        assert any(r.startswith(reason) for r in result.shadow.reasons), result.shadow.reasons
        assert "SHADOWREF" not in result.provenance.run_ids

    async def test_a_different_instrument_is_named(self, database: Database) -> None:
        dataset_id = await seeded(database)
        await stored_shadow(database, dataset_id, instrument_label="ANOTHER_FUT")

        result = await service(database).validate(request(dataset_id, shadow_run_id=SHADOW_RUN))

        assert result.shadow is not None and not result.shadow.available
        assert any(r.startswith("INSTRUMENT_MISMATCH") for r in result.shadow.reasons)

    async def test_an_unknown_shadow_run_is_unavailable_not_invented(
        self, database: Database
    ) -> None:
        dataset_id = await seeded(database)

        result = await service(database).validate(request(dataset_id, shadow_run_id=SHADOW_RUN))

        assert result.shadow is not None and not result.shadow.available
        assert result.shadow.reasons == ("SHADOW_RUN_NOT_FOUND: no such shadow run",)


# ----------------------------------------------------------------------
# The read-only API
# ----------------------------------------------------------------------

API = "/api/validation"


@pytest.fixture
async def dataset_for_api(migrated: Settings) -> AsyncIterator[tuple[Settings, str]]:
    db = Database(migrated.sqlalchemy_url)
    try:
        await truncate(db)
        dataset_id = await seeded(db)
    finally:
        await db.dispose()
    yield migrated, dataset_id


def open_client(settings: Settings, *, with_products: bool) -> TestClient:
    app = create_app(settings)
    client = TestClient(app)
    client.__enter__()
    if with_products:
        # Explicit test composition. Production wires no metadata provider.
        app.state.product_resolver = FuturesProductResolver(
            ManualContractMetadataProvider([paper_contract()])
        )
    return client


@pytest.fixture
def api(dataset_for_api: tuple[Settings, str]) -> Iterator[TestClient]:
    client = open_client(dataset_for_api[0], with_products=True)
    try:
        yield client
    finally:
        client.__exit__(None, None, None)


@pytest.fixture
def production(dataset_for_api: tuple[Settings, str]) -> Iterator[TestClient]:
    client = open_client(dataset_for_api[0], with_products=False)
    try:
        yield client
    finally:
        client.__exit__(None, None, None)


def body(dataset: str, **changes: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "dataset_id": dataset,
        "driver_timeframe": "5M",
        "strategy_id": IDENTIFIER,
        "strategy_version": VERSION,
        "account": {"equity": "100000", "used_margin": "0"},
        "risk": {"mode": "FIXED", "fixed_risk": "5000"},
        "partitions": {
            "development": {
                "start": PLAN.development.start.isoformat(),
                "end": PLAN.development.end.isoformat(),
            },
            "holdout": {
                "start": PLAN.holdout.start.isoformat(),
                "end": PLAN.holdout.end.isoformat(),
            },
        },
        "regime_timeframe": "1H",
        "monte_carlo": {"seed": 11, "simulations": 100, "method": "BOOTSTRAP"},
    }
    payload.update(changes)
    return payload


KEY = {"Idempotency-Key": "api-validation-key-01"}


class TestTheApi:
    def test_the_routes_are_exactly_these(self, api: TestClient) -> None:
        paths = {
            (path, method)
            for path, item in api.app.openapi()["paths"].items()  # type: ignore[attr-defined]
            if path.startswith(API)
            for method in item
        }
        assert paths == {
            (f"{API}/capability", "get"),
            (f"{API}/runs", "post"),
            (f"{API}/runs", "get"),
            (f"{API}/runs/{{validation_id}}", "get"),
        }

    def test_create_read_list_and_retry(self, api: TestClient, dataset_for_api: Any) -> None:
        dataset_id = dataset_for_api[1]

        created = api.post(f"{API}/runs", json=body(dataset_id), headers=KEY)
        assert created.status_code == 201, created.text
        detail = created.json()
        validation_id = detail["summary"]["validation_id"]
        assert detail["computed"] == "PUBLISHED_ON_CREATION"
        assert detail["document"]["regime_timeframe"] == "1H"
        assert detail["document"]["monte_carlo"]["config"]["seed"] == 11

        retried = api.post(f"{API}/runs", json=body(dataset_id), headers=KEY)
        assert retried.status_code == 200 and retried.json() == detail

        read = api.get(f"{API}/runs/{validation_id}")
        assert read.status_code == 200 and read.json() == detail

        listed = api.get(f"{API}/runs").json()
        assert listed["total"] == 1
        assert listed["items"][0]["validation_id"] == validation_id

    def test_a_reused_key_is_a_conflict(self, api: TestClient, dataset_for_api: Any) -> None:
        dataset_id = dataset_for_api[1]
        assert api.post(f"{API}/runs", json=body(dataset_id), headers=KEY).status_code == 201

        reused = api.post(f"{API}/runs", json=body(dataset_id, regime_timeframe="15M"), headers=KEY)

        assert reused.status_code == 409
        assert reused.json()["detail"]["code"] == "VALIDATION_KEY_REUSED"

    @pytest.mark.parametrize(
        ("path", "status"),
        [("/runs/VR-0000000000000000", 404), ("/runs/not-an-id", 422), ("/runs/VR-../x", 404)],
    )
    def test_reading_what_does_not_exist(self, api: TestClient, path: str, status: int) -> None:
        assert api.get(f"{API}{path}").status_code == status

    @pytest.mark.parametrize(
        "changes",
        [
            {"minimum_trades": 1},
            {"scorecard_rules": {"wf_minimum_windows": 1}},
            {"strategy_code": "import os"},
            {"strategy_id": "anything-else"},
            {"monte_carlo": {"seed": 1, "simulations": 50_000, "method": "RESHUFFLE"}},
            {"shadow_run_id": "../../etc/passwd"},
            {"dataset_id": "RD-not-a-digest"},
        ],
    )
    def test_strict_request_validation(
        self, api: TestClient, dataset_for_api: Any, changes: dict[str, Any]
    ) -> None:
        response = api.post(f"{API}/runs", json=body(dataset_for_api[1], **changes), headers=KEY)

        assert response.status_code == 422, response.text
        assert api.get(f"{API}/runs").json()["total"] == 0

    def test_a_missing_or_short_key_is_refused(self, api: TestClient, dataset_for_api: Any) -> None:
        dataset_id = dataset_for_api[1]
        assert api.post(f"{API}/runs", json=body(dataset_id)).status_code == 422
        short = {"Idempotency-Key": "short"}
        assert api.post(f"{API}/runs", json=body(dataset_id), headers=short).status_code == 422


class TestTheProductionComposition:
    def test_capability_says_why_nothing_can_be_computed(self, production: TestClient) -> None:
        body_ = production.get(f"{API}/capability").json()

        assert body_["available"] is False
        assert body_["refusal_code"] == "PRODUCT_METADATA_UNAVAILABLE"
        assert body_["sample_policy"]["policy"] == "RESEARCH_POLICY_DEFAULTS"
        assert body_["monte_carlo_simulations"] == [100, 10_000]

    async def test_creation_is_refused_and_writes_nothing(
        self, production: TestClient, dataset_for_api: tuple[Settings, str]
    ) -> None:
        response = production.post(f"{API}/runs", json=body(dataset_for_api[1]), headers=KEY)

        assert response.status_code == 422
        assert response.json()["detail"]["code"] == "PRODUCT_METADATA_UNAVAILABLE"
        assert production.get(f"{API}/runs").json()["total"] == 0
        db = Database(dataset_for_api[0].sqlalchemy_url)
        try:
            for count in (COUNT_POSITIONS, COUNT_REGIMES):
                assert await scalar(db, count) == 0
        finally:
            await db.dispose()


class _ReturnsAnUnfinishedRun:
    """The runner as it behaves when an attempt key already holds an unfinished run.

    ``BacktestRunner.run`` answers a known attempt key with the run it already
    stores, whatever its status. This reproduces that answer on a real, completed
    run so that nothing else about the composition changes.
    """

    def __init__(self, inner: BacktestRunner, status: RunStatus) -> None:
        self._inner = inner
        self._status = status

    async def run(self, request: Any) -> Any:
        stored = await self._inner.run(request)
        failed = self._status is RunStatus.FAILED
        return replace(
            stored,
            status=self._status,
            result=None,
            failure_code="SIMULATED_INTERRUPTION" if failed else None,
            failure_reason="an earlier attempt stopped" if failed else None,
        )


class TestASubRunThatNeverFinishedIsNotZeroTrades:
    @pytest.mark.parametrize("status", [RunStatus.PENDING, RunStatus.RUNNING, RunStatus.FAILED])
    async def test_validation_refuses_instead_of_reporting_an_empty_segment(
        self, database: Database, status: RunStatus
    ) -> None:
        dataset_id = await seeded(database)
        unfinished = _ReturnsAnUnfinishedRun(runner(database), status)

        with pytest.raises(ValidationError) as refused:
            await service(database, unfinished).publish(request(dataset_id))  # type: ignore[arg-type]

        assert refused.value.code == "SUB_RUN_NOT_COMPLETED"
        assert status.value in refused.value.detail
        assert await scalar(database, COUNT_RESULTS) == 0, "nothing may be published"
