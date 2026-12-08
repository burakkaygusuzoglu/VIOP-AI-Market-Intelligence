"""The replay command contract: a retry can never advance a session twice.

## The defect

The session remembered only the **last** ``command_key``. Send A, then B, then a
delayed duplicate of A (a proxy retry, a queued request, a second tab) with
``expected_version`` omitted, and A was no longer the last key - so it looked
like a brand-new command and advanced the cursor again, feeding another bar to
every open paper position.

## The contract these tests pin

* ``expected_version`` is required with a key. A command is a statement about one
  particular cursor; a session that has moved on refuses it (``VERSION_CONFLICT``).
* The immediate duplicate of a finished command (same key, same version, same
  steps) is still a replay of the cursor it produced.
* A command that stopped part way is finished by its retry - exactly the
  remainder - and a retry that does not add up to the same ``steps`` is
  ``IDEMPOTENCY_CONFLICT``.
* Nothing here may apply a bar to a paper position twice.
"""

from __future__ import annotations

import asyncio
from datetime import timedelta
from decimal import Decimal

import pytest

from app.adapters.persistence.database import Database
from app.application.replay.service import ReplayService, ReplayServiceError
from app.domain.common.enums import Direction
from app.domain.paper import SimulationPolicy, TargetSpec
from app.domain.replay import ReplayCursor
from app.domain.risk.sizing import AccountState, RiskMode, RiskPolicy
from tests.factories_replay import BASE, GRID_TICK, csv_of, five_minute
from tests.integration.replay_support import create_command, replay_service

pytestmark = pytest.mark.integration

START = BASE + timedelta(hours=8)
KEY_A = "contract-key-a-000001"
KEY_B = "contract-key-b-000001"


async def cursor_of(service: ReplayService, session_id: str) -> ReplayCursor:
    return (await service.get(session_id)).session.cursor


async def new_session(
    service: ReplayService, name: str, *, positions: int = 0
) -> tuple[str, list[str]]:
    session, _ = await service.create(create_command(name, replay_start=START))
    ids: list[str] = []
    for index in range(positions):
        _s, stored = await service.open_paper_position(
            session.session_id,
            idempotency_key=f"{name}-position-{index:02d}",
            direction=Direction.LONG,
            quantity=2,
            intended_entry=Decimal("100"),
            stop=Decimal("80"),
            targets=(TargetSpec(Decimal("130"), 2),),
            account=AccountState(equity=Decimal("100000")),
            risk=RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal("1000")),
            policy=SimulationPolicy(),
        )
        ids.append(stored.position_id)
    return session.session_id, ids


async def applied_bars(service: ReplayService, session_id: str) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for stored in await service.positions(session_id):
        out[stored.position_id] = [
            event.market_time.isoformat()
            for event in stored.events
            if event.type.value == "OBSERVATION_APPLIED" and event.market_time is not None
        ]
    return out


class TestADelayedRetryOfAnEarlierCommand:
    async def test_a_then_b_then_a_does_not_advance_again(self, database: Database) -> None:
        service = replay_service(database)
        sid, ids = await new_session(service, "contract-aba-000001", positions=2)
        v0 = (await cursor_of(service, sid)).version

        a = await service.step(sid, command_key=KEY_A, expected_version=v0)
        b = await service.step(
            sid, command_key=KEY_B, expected_version=a.view.session.cursor.version
        )
        settled = b.view.session.cursor
        bars = await applied_bars(service, sid)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, command_key=KEY_A, expected_version=v0)

        assert refused.value.code == "VERSION_CONFLICT"
        assert await cursor_of(service, sid) == settled
        assert await applied_bars(service, sid) == bars
        for position_id in ids:
            assert len(bars[position_id]) == 2  # one bar per command, never a third

    async def test_the_old_loophole_is_closed_a_keyed_step_without_a_version_is_refused(
        self, database: Database
    ) -> None:
        """This is the exact call that used to advance: key A, no version."""
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-noversion-01")
        v0 = (await cursor_of(service, sid)).version
        await service.step(sid, command_key=KEY_A, expected_version=v0)
        await service.step(sid, command_key=KEY_B, expected_version=v0 + 1)
        settled = await cursor_of(service, sid)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, command_key=KEY_A, expected_version=None)

        assert refused.value.code == "EXPECTED_VERSION_REQUIRED"
        assert await cursor_of(service, sid) == settled

    async def test_a_delayed_retry_after_a_keyless_step_is_also_refused(
        self, database: Database
    ) -> None:
        """A keyless command clears the remembered key; the version still protects."""
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-keyless-001")
        v0 = (await cursor_of(service, sid)).version
        await service.step(sid, command_key=KEY_A, expected_version=v0)
        await service.step(sid, command_key=None, expected_version=v0 + 1)
        settled = await cursor_of(service, sid)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, command_key=KEY_A, expected_version=v0)
        assert refused.value.code == "VERSION_CONFLICT"
        assert await cursor_of(service, sid) == settled


class TestTheImmediateDuplicate:
    async def test_the_same_command_twice_is_one_advance(self, database: Database) -> None:
        service = replay_service(database)
        sid, ids = await new_session(service, "contract-dup-0000001", positions=1)
        v0 = (await cursor_of(service, sid)).version

        first = await service.step(sid, steps=3, command_key=KEY_A, expected_version=v0)
        again = await service.step(sid, steps=3, command_key=KEY_A, expected_version=v0)

        assert again.replayed is True
        assert again.revealed == ()
        assert again.view.session.cursor == first.view.session.cursor
        assert first.view.session.cursor.version == v0 + 3
        assert len((await applied_bars(service, sid))[ids[0]]) == 3

    async def test_a_duplicate_that_already_re_read_the_session_is_still_a_replay(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-reread-00001")
        v0 = (await cursor_of(service, sid)).version
        first = await service.step(sid, command_key=KEY_A, expected_version=v0)

        again = await service.step(
            sid, command_key=KEY_A, expected_version=first.view.session.cursor.version
        )
        assert again.replayed is True
        assert again.view.session.cursor == first.view.session.cursor


class TestAKeyReusedForADifferentRequest:
    async def test_a_finished_command_refuses_a_different_step_count(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-payload-0001")
        v0 = (await cursor_of(service, sid)).version
        await service.step(sid, steps=2, command_key=KEY_A, expected_version=v0)
        settled = await cursor_of(service, sid)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, steps=5, command_key=KEY_A, expected_version=v0)

        assert refused.value.code == "IDEMPOTENCY_CONFLICT"
        assert await cursor_of(service, sid) == settled

    async def test_a_part_finished_command_refuses_a_different_step_count(
        self, database: Database
    ) -> None:
        """Asking the retry for 3 when the original asked for 6 must not finish either."""
        from tests.integration.test_replay_recovery import arm_paper_failure

        service = replay_service(database)
        sid, _ = await new_session(service, "contract-payload-0002", positions=1)
        v0 = (await cursor_of(service, sid)).version
        arm_paper_failure(service, after=2)
        with pytest.raises(ReplayServiceError):
            await service.step(sid, steps=6, command_key=KEY_A, expected_version=v0)
        stalled = await cursor_of(service, sid)
        assert stalled.version == v0 + 2

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, steps=3, command_key=KEY_A, expected_version=v0)
        assert refused.value.code == "IDEMPOTENCY_CONFLICT"
        assert await cursor_of(service, sid) == stalled

        finished = await service.step(sid, steps=6, command_key=KEY_A, expected_version=v0)
        assert finished.view.session.cursor.version == v0 + 6


class TestStaleVersionWithoutAKey:
    async def test_a_stale_version_is_refused_and_moves_nothing(self, database: Database) -> None:
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-stale-000001")
        v0 = (await cursor_of(service, sid)).version
        await service.step(sid, command_key=None, expected_version=v0)
        settled = await cursor_of(service, sid)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, command_key=None, expected_version=v0)
        assert refused.value.code == "VERSION_CONFLICT"
        assert await cursor_of(service, sid) == settled

    async def test_a_version_from_the_future_is_refused_for_a_matching_key(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid, _ = await new_session(service, "contract-future-00001")
        v0 = (await cursor_of(service, sid)).version
        await service.step(sid, command_key=KEY_A, expected_version=v0)

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(sid, command_key=KEY_A, expected_version=v0 + 40)
        assert refused.value.code == "VERSION_CONFLICT"


class TestConcurrency:
    async def test_two_identical_commands_at_once_advance_exactly_once(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        other = replay_service(database)
        sid, ids = await new_session(service, "contract-race-0000001", positions=1)
        v0 = (await cursor_of(service, sid)).version

        results = await asyncio.gather(
            service.step(sid, command_key=KEY_A, expected_version=v0),
            other.step(sid, command_key=KEY_A, expected_version=v0),
            return_exceptions=True,
        )

        succeeded = [r for r in results if not isinstance(r, BaseException)]
        refused = [r for r in results if isinstance(r, ReplayServiceError)]
        assert len(succeeded) >= 1
        assert len(succeeded) + len(refused) == 2
        assert all(r.code == "VERSION_CONFLICT" for r in refused)
        settled = await cursor_of(service, sid)
        assert settled.version == v0 + 1, "two racing copies advanced the session twice"
        bars = (await applied_bars(service, sid))[ids[0]]
        assert len(bars) == 1

    async def test_two_different_commands_at_the_same_version_advance_once(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        other = replay_service(database)
        sid, _ = await new_session(service, "contract-race-0000002")
        v0 = (await cursor_of(service, sid)).version

        results = await asyncio.gather(
            service.step(sid, command_key=KEY_A, expected_version=v0),
            other.step(sid, command_key=KEY_B, expected_version=v0),
            return_exceptions=True,
        )
        assert sum(1 for r in results if not isinstance(r, BaseException)) == 1
        assert (await cursor_of(service, sid)).version == v0 + 1


class TestEndOfDataset:
    async def _short_session(self, service: ReplayService, name: str) -> str:
        rows = five_minute(14, tick=GRID_TICK)
        from app.domain.common.enums import Timeframe

        session, _ = await service.create(
            create_command(
                name,
                content={Timeframe.M5: csv_of(rows)},
                replay_start=BASE + timedelta(minutes=60),
            )
        )
        return session.session_id

    async def test_the_command_that_reaches_the_end_replays_and_a_new_one_is_refused(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid = await self._short_session(service, "contract-end-00000001")
        v0 = (await cursor_of(service, sid)).version

        last = await service.step(sid, steps=2, command_key=KEY_A, expected_version=v0)
        assert last.view.session.cursor.status.value == "END_OF_DATASET"

        again = await service.step(sid, steps=2, command_key=KEY_A, expected_version=v0)
        assert again.replayed is True

        with pytest.raises(ReplayServiceError) as refused:
            await service.step(
                sid, command_key=KEY_B, expected_version=last.view.session.cursor.version
            )
        assert refused.value.code == "REPLAY_END"

        # A command issued before the end, under another key, is stale now.
        with pytest.raises(ReplayServiceError) as delayed:
            await service.step(
                sid, steps=2, command_key="contract-end-other-key", expected_version=v0
            )
        assert delayed.value.code == "VERSION_CONFLICT"


class TestRestartPersistence:
    async def test_the_contract_survives_a_new_service_instance(self, database: Database) -> None:
        """Nothing is held in process memory: a restart forgets nothing it needs."""
        before_restart = replay_service(database)
        sid, ids = await new_session(before_restart, "contract-restart-0001", positions=1)
        v0 = (await cursor_of(before_restart, sid)).version
        first = await before_restart.step(sid, command_key=KEY_A, expected_version=v0)
        await before_restart.step(
            sid, command_key=KEY_B, expected_version=first.view.session.cursor.version
        )

        after_restart = replay_service(database)
        settled = await cursor_of(after_restart, sid)
        with pytest.raises(ReplayServiceError) as refused:
            await after_restart.step(sid, command_key=KEY_A, expected_version=v0)
        assert refused.value.code == "VERSION_CONFLICT"
        assert await cursor_of(after_restart, sid) == settled
        assert len((await applied_bars(after_restart, sid))[ids[0]]) == 2

    async def test_an_immediate_duplicate_after_a_restart_is_still_a_replay(
        self, database: Database
    ) -> None:
        before_restart = replay_service(database)
        sid, _ = await new_session(before_restart, "contract-restart-0002")
        v0 = (await cursor_of(before_restart, sid)).version
        first = await before_restart.step(sid, command_key=KEY_A, expected_version=v0)

        again = await replay_service(database).step(sid, command_key=KEY_A, expected_version=v0)
        assert again.replayed is True
        assert again.view.session.cursor == first.view.session.cursor
