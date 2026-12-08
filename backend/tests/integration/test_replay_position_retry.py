"""Opening a replay position is idempotent per key, whenever the retry arrives."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from typing import Any

import pytest

from app.adapters.persistence.database import Database
from app.application.replay.service import ReplayService, ReplayServiceError
from app.domain.common.enums import Direction
from app.domain.paper import SimulationPolicy, TargetSpec
from app.domain.risk.sizing import AccountState, RiskMode, RiskPolicy
from tests.factories_replay import BASE
from tests.integration.replay_support import create_command, replay_service

pytestmark = pytest.mark.integration

START = BASE + timedelta(hours=8)
KEY = "position-retry-key-0001"


def open_args(**changes: Any) -> dict[str, Any]:
    values: dict[str, Any] = {
        "idempotency_key": KEY,
        "direction": Direction.LONG,
        "quantity": 2,
        "intended_entry": Decimal("100"),
        "stop": Decimal("80"),
        "targets": (TargetSpec(Decimal("130"), 2),),
        "account": AccountState(equity=Decimal("100000")),
        "risk": RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal("1000")),
        "policy": SimulationPolicy(),
    }
    values.update(changes)
    return values


async def session_of(service: ReplayService, name: str) -> str:
    session, _ = await service.create(create_command(name, replay_start=START))
    return session.session_id


class TestRetryingAPositionOpen:
    async def test_an_immediate_retry_returns_the_same_position_once(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid = await session_of(service, "pos-retry-0000000001")
        _s, first = await service.open_paper_position(sid, **open_args())
        _s, again = await service.open_paper_position(sid, **open_args())
        assert again.position_id == first.position_id
        assert (await service.get(sid)).linked_positions == (first.position_id,)

    async def test_a_delayed_retry_after_the_session_moved_returns_the_original(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid = await session_of(service, "pos-retry-0000000002")
        _s, first = await service.open_paper_position(sid, **open_args())
        version = (await service.get(sid)).session.cursor.version
        await service.step(sid, command_key=None, expected_version=version)

        _s, again = await service.open_paper_position(sid, **open_args())

        assert again.position_id == first.position_id
        assert again.spec.decision_time == first.spec.decision_time

    async def test_a_retry_at_the_position_cap_still_answers(self, database: Database) -> None:
        service = replay_service(database)
        sid = await session_of(service, "pos-retry-0000000003")
        cap = service.limits.max_session_positions
        first = None
        for index in range(cap):
            _s, stored = await service.open_paper_position(
                sid, **open_args(idempotency_key=f"position-cap-key-{index:06d}")
            )
            first = first or stored
        assert first is not None
        _s, again = await service.open_paper_position(
            sid, **open_args(idempotency_key="position-cap-key-000000")
        )
        assert again.position_id == first.position_id

    async def test_the_same_key_with_a_different_request_is_a_conflict(
        self, database: Database
    ) -> None:
        service = replay_service(database)
        sid = await session_of(service, "pos-retry-0000000004")
        await service.open_paper_position(sid, **open_args())
        with pytest.raises(ReplayServiceError) as refused:
            await service.open_paper_position(sid, **open_args(quantity=4))
        assert refused.value.code == "IDEMPOTENCY_KEY_REUSED"

    async def test_another_session_cannot_claim_the_position(self, database: Database) -> None:
        service = replay_service(database)
        sid = await session_of(service, "pos-retry-0000000005")
        other = await session_of(service, "pos-retry-0000000006")
        await service.open_paper_position(sid, **open_args())
        with pytest.raises(ReplayServiceError) as refused:
            await service.open_paper_position(other, **open_args())
        assert refused.value.kind.value == "CONFLICT"
        assert await service.positions(other) == ()
