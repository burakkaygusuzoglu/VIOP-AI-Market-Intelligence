"""A defect in a later candle must not change an earlier decision (B3).

Readings used to be prepared from a data-quality assessment of the *whole*
series. One blocking candle appended at the end - a duplicate timestamp, a
misaligned one - made the whole series unusable, so every earlier boundary read
"no readings" and decided WAIT: the past depended on data that did not exist yet.
"""

from __future__ import annotations

from dataclasses import replace
from datetime import timedelta

import pytest

from app.application.strategy import readings_series
from app.domain.backtest.policy import Readings
from tests.unit.backtest.test_strategy_periods import CANDLES, context_at, strategy_for

pytestmark = pytest.mark.unit

PREFIX = CANDLES[:100]


def _appended(kind: str) -> tuple:  # type: ignore[type-arg]
    last = PREFIX[-1]
    if kind == "duplicate-timestamp":
        bad = replace(last, close=last.close + 1)
    elif kind == "misaligned-timestamp":
        bad = replace(last, open_time=last.open_time + timedelta(minutes=7))
    else:  # out of order
        bad = replace(last, open_time=last.open_time - timedelta(hours=3))
    return (*PREFIX, bad, *CANDLES[100:110])


def _decisions(candles: tuple, readings: list[Readings], upto: int) -> list[str]:  # type: ignore[type-arg]
    strategy = strategy_for(9, 20)
    return [str(strategy.decide(context_at(candles, readings, index))) for index in range(1, upto)]


@pytest.mark.parametrize("kind", ["duplicate-timestamp", "misaligned-timestamp", "out-of-order"])
class TestAFutureDefectLeavesThePastAlone:
    def test_readings_before_the_defect_are_unchanged(self, kind: str) -> None:
        clean = readings_series(PREFIX)
        later = readings_series(_appended(kind))

        assert later[: len(PREFIX)] == clean
        assert any(r.ema_fast is not None for r in clean), "the fixture must produce readings"

    def test_decisions_before_the_defect_are_unchanged(self, kind: str) -> None:
        candles = _appended(kind)
        clean = _decisions(PREFIX, readings_series(PREFIX), len(PREFIX))
        later = _decisions(candles, readings_series(candles), len(PREFIX))
        assert later == clean
        assert any("WAIT" not in decision for decision in clean), "the fixture must trade"

    def test_from_the_defect_on_nothing_can_be_read(self, kind: str) -> None:
        later = readings_series(_appended(kind))
        assert all(r == Readings() for r in later[len(PREFIX) :])


def test_a_defect_in_the_first_candle_leaves_nothing_readable() -> None:
    first = PREFIX[0]
    bad = replace(first, open_time=first.open_time + timedelta(minutes=1))
    candles = (bad, *PREFIX[1:])
    assert all(r == Readings() for r in readings_series(candles))


def test_a_clean_series_is_read_exactly_as_before() -> None:
    from app.domain.market.quality import DataQualityEngine
    from app.domain.market.series import CandleSeries
    from app.domain.technical.engine import TechnicalConfig, compute_technicals

    series = DataQualityEngine().assess(CandleSeries.of(PREFIX)).series
    assert series is not None
    snapshot = compute_technicals(series, replace(TechnicalConfig(), ema_periods=(9, 20)))
    readings = readings_series(PREFIX)
    assert [r.ema_fast for r in readings] == list(snapshot.ema[9])
