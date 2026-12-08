"""New paper inputs must lie on the product's verified price grid.

Regression for a confirmed defect: the paper engine validated a position's stop
and targets against the contract tick grid, but not the bar prices or the
slippage that actually *produce* the fills. On a 0.25-tick contract an open of
100.10, or a slippage of 0.10, gave an entry, stop, manual-exit or breakeven
fill at a price the product cannot quote - and P&L, fees and performance were
computed from it.

The expectations below are derived by hand (one point = 10 per unit, 4 units).
They also pin the compatibility promise: the unchanged engine still rebuilds a
ledger that already contains an off-grid fill, because stored history is never
re-judged - only inputs arriving now are admitted or refused.
"""

from __future__ import annotations

from dataclasses import replace
from decimal import Decimal

import pytest

from app.domain.common.verification import VerificationStatus
from app.domain.market.candle import Candle
from app.domain.paper import (
    PaperEventType,
    PaperPosition,
    PaperRefusalError,
    PositionSpec,
    PositionState,
    SimulationPolicy,
    SlippageMode,
    SlippagePolicy,
    apply_observation,
    open_position,
    rebuild,
)
from app.domain.paper.admission import (
    apply_new_observation,
    open_new_position,
    require_bar_on_grid,
    require_slippage_on_grid,
)
from app.domain.paper.engine import RefusalCode
from tests.factories_futures import fact
from tests.factories_paper import approval_for, bar, long_spec, product, short_spec

D = Decimal
TICK = D("0.25")


def slipped(points: str) -> SimulationPolicy:
    return SimulationPolicy(slippage=SlippagePolicy(SlippageMode.FIXED_POINTS, D(points)))


def admitted(spec: PositionSpec, bars: list[Candle], *, policy: object = None) -> PaperPosition:
    """Run a position through the *admission* path, as the services do."""
    chosen = product()
    position = open_new_position(spec, approval_for(spec, chosen), chosen)
    for item in bars:
        position = apply_new_observation(position, item, chosen)
    return position


def fills(position: PaperPosition) -> list[Decimal]:
    prices: list[Decimal] = []
    for event in position.events:
        data = dict(event.data)
        for key in ("fill_price", "exit_price"):
            if key in data:
                prices.append(D(data[key]))
    return prices


# ---------------------------------------------------------------------------
# The defect, and its refusal
# ---------------------------------------------------------------------------


def test_the_unchanged_engine_still_produces_the_off_grid_fill() -> None:
    """Documents the defect and the compatibility promise in one assertion: the
    engine itself is untouched, so the arithmetic that exposed it is the same."""
    spec = long_spec()
    chosen = product()
    position = open_position(spec, approval_for(spec, chosen), chosen)
    position = apply_observation(position, bar(0, "100.10", "101", "99.50", "100.50"), chosen)
    assert position.entry_fill_price == D("100.10")
    assert D("100.10") % TICK != 0


def test_an_off_grid_entry_bar_is_refused_when_it_arrives() -> None:
    spec = long_spec()
    chosen = product()
    position = open_new_position(spec, approval_for(spec, chosen), chosen)
    with pytest.raises(PaperRefusalError) as refused:
        apply_new_observation(position, bar(0, "100.10", "101", "99.50", "100.50"), chosen)
    assert refused.value.code is RefusalCode.BAR_OFF_GRID
    assert "open 100.10" in refused.value.reason
    assert "0.25" in refused.value.reason
    assert position.bars_applied == 0, "a refused bar leaves the position untouched"


@pytest.mark.parametrize("field", ["open", "high", "low", "close"])
@pytest.mark.parametrize("make", [long_spec, short_spec])
def test_every_price_of_a_bar_is_checked(field: str, make: object) -> None:
    prices = {"open": "100", "high": "101", "low": "99.50", "close": "100.50"}
    prices[field] = "100.30"
    spec = make()  # type: ignore[operator]
    chosen = product()
    position = open_new_position(spec, approval_for(spec, chosen), chosen)
    with pytest.raises(PaperRefusalError, match=f"{field} 100.30") as refused:
        apply_new_observation(
            position, bar(0, prices["open"], prices["high"], prices["low"], prices["close"]), chosen
        )
    assert refused.value.code is RefusalCode.BAR_OFF_GRID


@pytest.mark.parametrize("slippage", ["0.10", "0.30", "0.125", "1.10"])
def test_an_off_grid_slippage_is_refused_at_opening(slippage: str) -> None:
    spec = long_spec(policy=slipped(slippage))
    chosen = product()
    with pytest.raises(PaperRefusalError) as refused:
        open_new_position(spec, approval_for(spec, chosen), chosen)
    assert refused.value.code is RefusalCode.SLIPPAGE_OFF_GRID
    assert "whole number of 0.25 ticks" in refused.value.reason


@pytest.mark.parametrize("slippage", ["0.25", "0.50", "1.00"])
def test_a_whole_tick_slippage_is_admitted(slippage: str) -> None:
    spec = long_spec(policy=slipped(slippage))
    chosen = product()
    assert open_new_position(spec, approval_for(spec, chosen), chosen).state in {
        PositionState.PENDING_ENTRY
    }


# ---------------------------------------------------------------------------
# Admitted inputs can only produce on-grid fills (hand-derived money)
# ---------------------------------------------------------------------------


def test_long_entry_stop_and_money_with_whole_tick_slippage() -> None:
    position = admitted(
        long_spec(policy=slipped("0.25")),
        [
            bar(0, "100", "101", "99.50", "100.50"),  # entry: open 100 + 0.25 = 100.25
            bar(1, "101", "101.50", "97.50", "98"),  # low 97.50 <= stop 98 -> 98 - 0.25 = 97.75
        ],
    )
    assert fills(position) == [D("100.25"), D("97.75")]
    assert all(price % TICK == 0 for price in fills(position))
    # (97.75 - 100.25) x 10 x 4 = -100
    assert position.realized_gross == D("-100.00")


def test_short_entry_stop_and_money_with_whole_tick_slippage() -> None:
    position = admitted(
        short_spec(policy=slipped("0.25")),
        [
            bar(0, "100", "100.50", "99", "99.50"),  # entry: open 100 - 0.25 = 99.75
            bar(1, "101", "102.50", "100.50", "102"),  # high 102.50 >= stop 102 -> 102 + 0.25
        ],
    )
    assert fills(position) == [D("99.75"), D("102.25")]
    assert all(price % TICK == 0 for price in fills(position))
    # (99.75 - 102.25) x 10 x 4 = -100
    assert position.realized_gross == D("-100.00")


def test_a_gap_through_the_stop_fills_on_the_grid() -> None:
    position = admitted(
        long_spec(policy=slipped("0.50")),
        [
            bar(0, "100", "101", "99.50", "100.50"),  # entry 100.50
            bar(1, "96.75", "97.25", "96.25", "96.50"),  # opens below stop 98: 96.75 - 0.50
        ],
    )
    assert fills(position) == [D("100.50"), D("96.25")]
    assert all(price % TICK == 0 for price in fills(position))
    # (96.25 - 100.50) x 10 x 4 = -170
    assert position.realized_gross == D("-170.00")


def test_a_ledger_of_admitted_inputs_rebuilds_exactly() -> None:
    spec = long_spec(policy=slipped("0.25"))
    position = admitted(
        spec,
        [bar(0, "100", "101", "99.50", "100.50"), bar(1, "101", "104.50", "100.75", "104.25")],
    )
    chosen = product()
    assert rebuild(position.spec, position.approval, chosen, position.events) == position


# ---------------------------------------------------------------------------
# Compatibility: stored history is never re-judged
# ---------------------------------------------------------------------------


def test_a_stored_ledger_with_an_off_grid_fill_still_rebuilds() -> None:
    """Rebuilding uses the unchanged engine. A ledger written before admission
    existed - off-grid slippage included - must reproduce exactly, not fail."""
    spec = long_spec(policy=slipped("0.10"))
    chosen = product()
    position = open_position(spec, approval_for(spec, chosen), chosen)
    position = apply_observation(position, bar(0, "100.10", "101", "99.50", "100.50"), chosen)
    entry = next(e for e in position.events if e.type is PaperEventType.ENTRY_FILLED)
    assert D(dict(entry.data)["fill_price"]) % TICK != 0  # genuinely off-grid history
    assert rebuild(position.spec, position.approval, chosen, position.events) == position


def test_a_retry_of_an_already_applied_bar_stays_a_retry() -> None:
    """Idempotency outranks admission: the ledger already holds this bar, so a
    retry is answered unchanged even if the grid it was judged on has changed."""
    spec = long_spec()
    first = product()
    position = open_new_position(spec, approval_for(spec, first), first)
    entry_bar = bar(0, "100.50", "101", "99.50", "100.75")
    position = apply_new_observation(position, entry_bar, first)
    # A 0.40 grid would convict 100.50 (251.25 ticks) - a retry must not care.
    coarser = product(tick_size=fact("0.40", VerificationStatus.VERIFIED_CURRENT_FACT))
    assert apply_new_observation(position, entry_bar, coarser) == position


# ---------------------------------------------------------------------------
# Scope of the check
# ---------------------------------------------------------------------------


def test_an_unverified_tick_cannot_convict_a_price() -> None:
    unverified = product(tick_size=fact("0.25", VerificationStatus.UNVERIFIED))
    require_bar_on_grid(bar(0, "100.10", "101", "99.50", "100.50"), unverified)
    require_slippage_on_grid(slipped("0.10"), unverified)  # neither raises


def test_zero_slippage_is_always_admissible() -> None:
    require_slippage_on_grid(SimulationPolicy(), product())
    spec = replace(long_spec(), policy=SimulationPolicy())
    chosen = product()
    assert open_new_position(spec, approval_for(spec, chosen), chosen) is not None
