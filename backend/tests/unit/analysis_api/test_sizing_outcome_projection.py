"""The risk panel reports the sizing engine's own outcome (WP1 defect fix).

Before WP1 the projection tested ``allowed_contracts is None`` first and called
every such result UNDETERMINED. ``SizingOutcome.INVALID`` also has no allowed
count, so a request the engine *rejected* - an entry or stop off a verified
tick grid - was shown as "could not be determined". These tests pin each of the
four engine outcomes to its own wire value, through the real HTTP path.

The contracts here are ``VERIFIED_CURRENT_FACT`` test fixtures so that the
engine actually runs in the normal composition; they are test data only.
"""

from __future__ import annotations

import pytest

from app.domain.common.verification import VerificationStatus
from tests.unit.analysis_api.test_analysis_api import body
from tests.unit.analysis_api.test_contract_verification import (
    SYMBOL,
    StubContracts,
    contract,
    make_client,
)

VERIFIED = VerificationStatus.VERIFIED_CURRENT_FACT


def _risk(*, margin: bool, entry: str, stop: str, fixed_risk: str = "1000") -> dict[str, object]:
    request = body(
        symbol=SYMBOL,
        account={"equity": "100000", "used_margin": "0"},
        risk={"mode": "FIXED", "fixed_risk": fixed_risk},
        entry_price=entry,
        stop_price=stop,
    )
    for client in make_client(StubContracts(contract(VERIFIED, margin=margin))):
        payload = client.post("/api/analysis", json=request).json()
    risk = payload["risk"]
    assert isinstance(risk, dict)
    return risk


def test_valid_levels_on_the_grid_are_allowed() -> None:
    risk = _risk(margin=True, entry="120.00", stop="118.00")
    assert risk["outcome"] == "ALLOWED"
    assert risk["available"] is True


def test_a_budget_below_one_contract_is_not_permitted() -> None:
    """Multiplier 10, distance 2 -> 20 per contract; a budget of 5 sizes to zero."""
    risk = _risk(margin=True, entry="120.00", stop="118.00", fixed_risk="5")
    assert risk["outcome"] == "NOT_PERMITTED"


@pytest.mark.parametrize(("entry", "stop"), [("120.10", "118.00"), ("120.00", "118.10")])
def test_an_off_grid_level_is_invalid_not_undetermined(entry: str, stop: str) -> None:
    """Tick 0.25: 120.10 and 118.10 are not whole numbers of ticks."""
    risk = _risk(margin=True, entry=entry, stop=stop)
    assert risk["outcome"] == "INVALID"
    assert risk["available"] is False
    assert "tick:OFF_GRID" in risk["warnings"]  # type: ignore[operator]
    reasons = risk["unavailable_reasons"]
    assert isinstance(reasons, list) and reasons
    assert "not rounded" in reasons[0]
    assert risk["facts"] == []


def test_a_missing_margin_is_still_undetermined() -> None:
    """The other side: an unknown constraint is UNDETERMINED, not INVALID."""
    risk = _risk(margin=False, entry="120.00", stop="118.00")
    assert risk["outcome"] == "UNDETERMINED"
    assert risk["available"] is False


def test_off_grid_without_margin_is_invalid() -> None:
    """Rejection outranks an unknown margin: the request itself is unusable."""
    risk = _risk(margin=False, entry="120.10", stop="118.00")
    assert risk["outcome"] == "INVALID"
