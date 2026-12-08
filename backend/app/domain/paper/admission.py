"""Admission of *new* inputs to a paper position: nothing off the price grid.

## The defect this closes

A simulated fill is arithmetic on three inputs: a bar's prices, the position's
stop and targets, and a slippage amount. The stop and targets were already
required to sit on the product's verified tick grid when a position opened.
The bar prices and the slippage were not. So a bar opening at 100.10 on a
0.25-tick contract, or a slippage of 0.10, produced an entry, stop, manual-exit
or breakeven fill at a price the product cannot quote - and the fees, P&L and
performance statistics downstream, and any research built on them, carried a
systematic error nobody chose. The backtest layer already refused both; the
paper trader (and with it replay) accepted them.

## The correction, and why it is not a new rules version

Nothing about *how a fill is computed* changes: ``paper-sim/v1`` still means
exactly what it meant, entry at the next open, stop at the stop or gapped open,
adverse slippage. What changes is **which inputs a new position may be given**.
With an on-grid open, an on-grid stop and an on-grid slippage, every fill the
unchanged arithmetic produces is on-grid by construction, so no rounding is
needed and none is done: a market price is not moved to make it executable.

That is also why these checks are *not* inside ``open_position`` and
``apply_observation``. Those two functions are how a stored position is
**rebuilt** from its persisted events, and a ledger written before this check
existed must keep reproducing exactly. The services call the ``..._new_...``
functions below for input arriving now; rebuilds keep calling the originals.
Persisted positions, events and projections are never touched.

## What is and is not checked

Only against a *verified* increment (an unverified grid cannot convict a
price - and an unverified grid already stops a position opening at all), and
only for what a fill actually uses: every price of a bar, and the slippage.
The comparison is exact ``Decimal`` remainder, with no tolerance.
"""

from __future__ import annotations

from decimal import Decimal

from app.domain.instrument.policy import ProductPolicy
from app.domain.market.candle import Candle
from app.domain.paper.engine import (
    PaperRefusalError,
    RefusalCode,
    apply_observation,
    open_position,
)
from app.domain.paper.model import PaperPosition, PositionSpec, RiskApproval
from app.domain.paper.rules import SimulationPolicy

__all__ = [
    "apply_new_observation",
    "open_new_position",
    "require_bar_on_grid",
    "require_slippage_on_grid",
]


def _verified_tick(product: ProductPolicy) -> Decimal | None:
    increment = product.price_increment()
    if increment is None or not product.admits(increment):
        return None
    return increment.value


def require_slippage_on_grid(policy: SimulationPolicy, product: ProductPolicy) -> None:
    """Refuse a fixed slippage that is not a whole number of ticks."""
    points = policy.slippage.points
    tick = _verified_tick(product)
    if points is None or tick is None:
        return
    if points % tick != 0:
        raise PaperRefusalError(
            RefusalCode.SLIPPAGE_OFF_GRID,
            f"a slippage of {points} points is not a whole number of {tick} ticks, so every "
            "market-style fill would land on a price this product cannot quote; state the "
            "slippage in whole ticks",
        )


def require_bar_on_grid(bar: Candle, product: ProductPolicy) -> None:
    """Refuse a bar whose prices this product could not have traded.

    The bar is not rounded: a historical price is an authoritative market fact,
    and moving it would fabricate a fill at a price nobody paid. Either the data
    is not this product's, or the verified tick size is wrong; a person decides.
    """
    tick = _verified_tick(product)
    if tick is None:
        return
    for name, price in (
        ("open", bar.open),
        ("high", bar.high),
        ("low", bar.low),
        ("close", bar.close),
    ):
        if price % tick != 0:
            raise PaperRefusalError(
                RefusalCode.BAR_OFF_GRID,
                f"the bar opening at {bar.open_time.isoformat()} has {name} {price}, which is "
                f"not a whole number of {tick} ticks for {product.instrument.symbol}; a fill "
                "at that price could not have happened and the bar is not rounded to make one "
                "possible",
            )


def open_new_position(
    spec: PositionSpec, approval: RiskApproval, product: ProductPolicy
) -> PaperPosition:
    """``open_position`` for a position being created now (not rebuilt)."""
    require_slippage_on_grid(spec.policy, product)
    return open_position(spec, approval, product)


def apply_new_observation(
    position: PaperPosition, bar: Candle, product: ProductPolicy
) -> PaperPosition:
    """``apply_observation`` for a bar arriving now (not a stored event).

    A bar already applied is answered idempotently by the original function and
    is checked here only if it is not - a retry of a bar the ledger holds must
    stay a retry, whatever the grid says today.
    """
    already_applied = position.last_bar_time is not None and bar.open_time <= position.last_bar_time
    if not already_applied:
        require_bar_on_grid(bar, product)
    return apply_observation(position, bar, product)
