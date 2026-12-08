"""Off-grid simulated fills, end to end against real PostgreSQL.

The unit tests (``tests/unit/paper/test_admission.py``) prove the admission rule.
These prove that it is actually in the path: that the real paper service refuses
a price the product cannot quote, that a refusal leaves the stored position
exactly as it was, and that a ledger written *before* the rule existed is still
read, rebuilt and answered unchanged.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal

import pytest

from app.adapters.market_data.csv_provider import CsvCandleTextParser
from app.adapters.persistence.database import Database
from app.adapters.persistence.paper_store import SqlAlchemyPaperStore
from app.adapters.products.futures import FuturesSnapshotCodec
from app.application.paper.service import PaperErrorKind, PaperServiceError, _project
from app.application.replay.service import ReplayServiceError
from app.domain.common.enums import Direction, Timeframe
from app.domain.paper import (
    SimulationPolicy,
    SlippageMode,
    SlippagePolicy,
    TargetSpec,
    apply_observation,
    rebuild,
)
from app.domain.risk.sizing import AccountState, RiskMode, RiskPolicy
from tests.factories_replay import (
    BASE,
    GRID_TICK,
    aggregate,
    csv_of,
    five_minute,
)
from tests.integration.paper_support import (
    ENTRY,
    TARGET_ONE,
    FixedClock,
    bars_csv,
    create_command,
    service,
)
from tests.integration.replay_support import create_command as replay_command
from tests.integration.replay_support import replay_service

pytestmark = pytest.mark.integration

KEY = "grid-admission-key-01"
OFF_GRID_OPEN = (0, "100.10", "101", "99.50", "100.50")
OFF_GRID_HIGH = (1, "101", "104.30", "100.75", "104.25")


async def _ledger(database: Database, position_id: str) -> tuple[int, int]:
    stored = await SqlAlchemyPaperStore(database).get(position_id)
    assert stored is not None
    return len(stored.events), stored.version


def _slippage(points: str) -> SimulationPolicy:
    return SimulationPolicy(slippage=SlippagePolicy(SlippageMode.FIXED_POINTS, Decimal(points)))


class TestOpeningRefusesOffGridSlippage:
    async def test_off_grid_slippage_is_refused_and_nothing_is_stored(
        self, database: Database
    ) -> None:
        paper = service(database)
        with pytest.raises(PaperServiceError) as raised:
            await paper.create(create_command(KEY, policy=_slippage("0.10")))
        assert raised.value.kind is PaperErrorKind.REFUSED
        assert raised.value.code == "SLIPPAGE_OFF_GRID"
        _, total = await SqlAlchemyPaperStore(database).list_summaries(offset=0, limit=10)
        assert total == 0

    async def test_whole_tick_slippage_is_accepted(self, database: Database) -> None:
        paper = service(database)
        created = await paper.create(create_command(KEY, policy=_slippage("0.50")))
        assert created.stored.projection.state == "PENDING_ENTRY"


class TestObservingRefusesOffGridBars:
    async def test_an_off_grid_open_is_refused_and_the_position_is_untouched(
        self, database: Database
    ) -> None:
        paper = service(database)
        created = await paper.create(create_command(KEY))
        position_id = created.stored.position_id
        before = await _ledger(database, position_id)

        with pytest.raises(PaperServiceError) as raised:
            await paper.observe(position_id, bars_csv(OFF_GRID_OPEN), "bars.csv")

        assert raised.value.kind is PaperErrorKind.REFUSED
        assert raised.value.code == "BAR_OFF_GRID"
        assert await _ledger(database, position_id) == before
        assert (await paper.get(position_id)).stored.projection.state == "PENDING_ENTRY"

    async def test_one_bad_bar_rejects_the_whole_batch(self, database: Database) -> None:
        """A good bar before the bad one must not be applied on its own."""
        paper = service(database)
        created = await paper.create(create_command(KEY))
        position_id = created.stored.position_id
        before = await _ledger(database, position_id)

        with pytest.raises(PaperServiceError) as raised:
            await paper.observe(position_id, bars_csv(ENTRY, OFF_GRID_HIGH), "bars.csv")

        assert raised.value.code == "BAR_OFF_GRID"
        assert await _ledger(database, position_id) == before

    async def test_on_grid_bars_are_still_applied(self, database: Database) -> None:
        paper = service(database)
        created = await paper.create(create_command(KEY))
        view = await paper.observe(
            created.stored.position_id, bars_csv(ENTRY, TARGET_ONE), "bars.csv"
        )
        assert view.stored.projection.entry_fill_price == Decimal("100")
        assert view.stored.projection.realized_gross == Decimal("80.00")


class TestALedgerWrittenBeforeTheRuleStillReads:
    async def test_stored_off_grid_events_rebuild_and_answer_unchanged(
        self, database: Database
    ) -> None:
        """Write an off-grid ledger the way the old service did, then read it back.

        The unguarded ``apply_observation`` - what a rebuild runs - appends the
        event, bypassing the new admission exactly as a pre-change service
        would have. ``get`` must still verify and serve it, and a retry of the
        same bar must stay an idempotent answer, not a new refusal.
        """
        paper = service(database)
        created = await paper.create(create_command(KEY))
        position_id = created.stored.position_id

        store = SqlAlchemyPaperStore(database)
        product_codec = FuturesSnapshotCodec()
        async with store.unit_of_work() as work:
            stored = await work.load_for_update(position_id)
            assert stored is not None
            product = product_codec.restore(stored.product_snapshot)
            position = rebuild(stored.spec, stored.approval, product, stored.events)
            fetch = CsvCandleTextParser().parse(
                bars_csv(OFF_GRID_OPEN),
                symbol=stored.spec.symbol,
                timeframe=stored.spec.timeframe,
                source_name="bars.csv",
                max_rows=100,
            )
            position = apply_observation(position, fetch.candles[0], product)
            await work.append(stored, position, _project(position, product), FixedClock().now())
            await work.commit()

        before = await _ledger(database, position_id)
        assert before[0] > len(created.stored.events)

        fetched = await paper.get(position_id)  # rebuild + projection check, no refusal
        assert fetched.stored.projection.entry_fill_price == Decimal("100.10")

        await paper.observe(position_id, bars_csv(OFF_GRID_OPEN), "bars.csv")
        assert await _ledger(database, position_id) == before


class TestReplayRefusesAnOffGridBarRatherThanDeliverIt:
    async def test_the_cursor_stays_put_and_the_position_holds_no_bar(
        self, database: Database
    ) -> None:
        """Replay feeds positions through the paper service, so it inherits the rule.

        The bar the first step would reveal is off the tick grid. The paper
        trader refuses it, replay reports it as undelivered, and - the point -
        the cursor does not move past a bar no position received.
        """
        start = BASE + timedelta(hours=8)
        rows = five_minute(288, tick=GRID_TICK)
        bad = rows[96]  # the 5M bar a first step from ``start`` reveals
        rows[96] = type(bad)(
            open_time=bad.open_time,
            open=bad.open + Decimal("0.10"),
            high=bad.high + Decimal("0.10"),
            low=bad.low,
            close=bad.close,
            volume=bad.volume,
        )
        content = {
            Timeframe.M5: csv_of(rows),
            Timeframe.M15: csv_of(aggregate(rows, Timeframe.M15)),
            Timeframe.H1: csv_of(aggregate(rows, Timeframe.H1)),
        }
        replay = replay_service(database)
        session, _ = await replay.create(
            replay_command("grid-replay-0000001", content=content, replay_start=start)
        )
        _s, stored = await replay.open_paper_position(
            session.session_id,
            idempotency_key="grid-replay-position-1",
            direction=Direction.LONG,
            quantity=2,
            intended_entry=Decimal("100"),
            stop=Decimal("80"),
            targets=(TargetSpec(Decimal("130"), 2),),
            account=AccountState(equity=Decimal("100000")),
            risk=RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal("1000")),
            policy=SimulationPolicy(),
        )
        before = (await replay.get(session.session_id)).session.cursor

        with pytest.raises(ReplayServiceError) as raised:
            await replay.step(session.session_id, command_key=None, expected_version=None)

        assert raised.value.code == "OBSERVATION_NOT_DELIVERED"
        assert "BAR_OFF_GRID" in raised.value.detail
        assert (await replay.get(session.session_id)).session.cursor == before
        ledger = await SqlAlchemyPaperStore(database).get(stored.position_id)
        assert ledger is not None
        assert not [e for e in ledger.events if e.type.value == "OBSERVATION_APPLIED"]
