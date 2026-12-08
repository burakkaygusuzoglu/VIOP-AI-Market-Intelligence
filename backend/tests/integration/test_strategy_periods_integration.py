"""Through the real runner: configured EMA periods decide the trades.

The unit tests (``tests/unit/backtest/test_strategy_periods.py``) prove the
readings builder honours the periods. This proves the *wiring*: the runner a
parameter-sensitivity run actually uses hands its strategy's periods to that
builder, so perturbing ``fast_period`` / ``slow_period`` changes real decisions.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.adapters.persistence.database import Database
from app.domain.backtest.run import DecisionOutcome
from app.domain.backtest.strategies.ema_crossover import EmaCrossoverSettings
from app.domain.common.enums import Timeframe
from app.domain.technical.smoothing import ema
from tests.factories_replay import BASE
from tests.integration.backtest_support import (
    candles_of,
    request_for,
    runner,
    seed_dataset,
    trending,
)

pytestmark = pytest.mark.integration

ROWS = trending(1400)
CLOSES = [float(c.close) for c in candles_of(ROWS, Timeframe.M5)]


def crossing_boundaries(fast: int, slow: int) -> set[object]:
    """Boundaries (bar close times) where the EMA(fast) crossed EMA(slow)."""
    fast_series, slow_series = ema(CLOSES, fast), ema(CLOSES, slow)
    found: set[object] = set()
    for i in range(1, len(CLOSES)):
        values = (fast_series[i - 1], slow_series[i - 1], fast_series[i], slow_series[i])
        if None in values:
            continue
        pf, ps, cf, cs = values
        assert pf is not None and ps is not None and cf is not None and cs is not None
        if (pf <= ps and cf > cs) or (pf >= ps and cf < cs):
            found.add(BASE + timedelta(minutes=5 * (i + 1)))
    return found


async def entered_boundaries(database: Database, fast: int, slow: int, key: str) -> set[object]:
    dataset = await seed_dataset(database, ROWS)
    request = request_for(
        dataset,
        key=key,
        start_minutes=5 * 40,
        end_minutes=5 * 1300,
        settings=EmaCrossoverSettings(fast_period=fast, slow_period=slow, adx_minimum=None),
    )
    stored = await runner(database).run(request)
    assert stored.result is not None
    return {d.as_of for d in stored.result.decisions if d.outcome is DecisionOutcome.ENTERED}


async def test_a_perturbed_period_changes_the_trades_and_follows_its_own_crossings(
    database: Database,
) -> None:
    base = await entered_boundaries(database, 9, 20, "periods-base-0000001")
    faster = await entered_boundaries(database, 5, 20, "periods-fast-0000001")
    slower = await entered_boundaries(database, 9, 40, "periods-slow-0000001")

    assert base and faster and slower
    # Each configuration enters only where *its own* EMAs cross...
    assert base <= crossing_boundaries(9, 20)
    assert faster <= crossing_boundaries(5, 20)
    assert slower <= crossing_boundaries(9, 40)
    # ...so the perturbed runs genuinely differ from the base run. Before the
    # fix all three were identical apart from the warm-up length.
    assert faster != base
    assert slower != base
