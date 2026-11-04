"""Builders for strategy-validation tests. Every amount is TEST_FIXTURE data.

Amounts are small round numbers so each expected value can be derived by hand
and written as a literal, never by calling the code under test.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import datetime, timedelta
from decimal import Decimal

from app.domain.structure.regime import MarketRegime
from app.domain.validation.trades import ValidationTrade
from tests.factories_performance import START, outcome

D = Decimal
HOUR = timedelta(hours=1)


def at(hours: float) -> datetime:
    return START + timedelta(hours=hours)


def trade(
    index: int,
    amount: str,
    *,
    decided: float | None = None,
    closed: float | None = None,
    regime: MarketRegime | None = None,
    fees: str | None = None,
) -> ValidationTrade:
    """A completed trade decided at ``decided`` hours and closed at ``closed``.

    Defaults: decided at ``index - 0.5`` hours, entered then, closed at
    ``index`` hours - one trade per hour, in order.
    """
    decided_at = at(index - 0.5 if decided is None else decided)
    closed_at = at(index if closed is None else closed)
    base = outcome(index, amount, fees=fees, position_id=f"PP-{index:024d}")
    record = replace(
        base,
        decision_time=decided_at,
        entry_time=decided_at,
        terminal_time=closed_at,
        fills=tuple(replace(f, market_time=closed_at) for f in base.fills),
    )
    return ValidationTrade(outcome=record, regime=regime)


def trades(*amounts: str, start: int = 1) -> list[ValidationTrade]:
    return [trade(start + i, amount) for i, amount in enumerate(amounts)]
