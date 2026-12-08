"""Confirmed candles to strategy readings (Phase 12 runner, Phase 14 shadow).

Moved here unchanged from the Phase 12 backtest runner, where these were
private helpers, because Phase 14 evaluates the *same* policies over a stream
and must not grow a second way of preparing their inputs. The runner now
imports them; its behaviour is unchanged, and its existing tests hold it there.

Nothing here decides anything or computes an indicator of its own: the Phase 1
engine produces the series and these functions read one index out of it.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime

from app.domain.backtest.policy import Readings, UsesEmaPeriods
from app.domain.common.enums import Timeframe
from app.domain.market.candle import Candle
from app.domain.market.quality import DataQualityEngine
from app.domain.market.series import CandleSeries, ValidatedCandleSeries
from app.domain.replay import coverage_end
from app.domain.technical.engine import TechnicalConfig, TechnicalSnapshot, compute_technicals

__all__ = [
    "DEFAULT_EMA_PERIODS",
    "confirmed_higher",
    "ema_periods_of",
    "readings_at",
    "readings_series",
    "value_at",
]

DEFAULT_EMA_PERIODS: tuple[int, int] = (9, 20)
"""(fast, slow) for a strategy that does not declare its own - the Phase 12
reference rule's defaults, and what every run read before periods were wired."""


def ema_periods_of(strategy: object) -> tuple[int, int]:
    """The EMA lengths ``strategy`` was configured with, or the defaults.

    A strategy declares them through :class:`UsesEmaPeriods`. One that reads no
    EMA simply gets the default pair, which it ignores.
    """
    if isinstance(strategy, UsesEmaPeriods):
        return strategy.ema_periods
    return DEFAULT_EMA_PERIODS


def readings_series(
    candles: Sequence[Candle], *, ema_periods: tuple[int, int] = DEFAULT_EMA_PERIODS
) -> list[Readings]:
    """Indicator readings per candle, or empty readings when unusable.

    ``ema_periods`` are the strategy's own (fast, slow) lengths. Exactly those
    two EMA series are computed and read - never a fixed pair - so a perturbed
    period in a sensitivity run reaches the decision it is meant to perturb.

    Computed once over the whole series. Phase 1 guarantees value ``i`` derives
    from candles ``0..i`` only, and a unit test proves that guarantee holds for
    every indicator read here - so indexing is identical to recomputing over
    each prefix, at a fraction of the cost.
    """
    if not candles:
        return []
    usable, series = _usable_prefix(tuple(candles))
    if series is None:
        return [Readings() for _ in candles]
    fast, slow = ema_periods
    config = replace(TechnicalConfig(), ema_periods=tuple(sorted({fast, slow})))
    snapshot = compute_technicals(series, config)
    readings = [readings_at(snapshot, index, ema_periods=ema_periods) for index in range(usable)]
    return readings + [Readings() for _ in range(len(candles) - usable)]


def _usable_prefix(candles: tuple[Candle, ...]) -> tuple[int, ValidatedCandleSeries | None]:
    """How many leading candles a decision may read, judged as of each candle.

    **Decision-time eligibility, not dataset admission.** A boundary may read
    exactly the candles that had closed by then, so whether its data is usable
    is a question about *that prefix*. Assessing the whole series instead let a
    blocking defect in a *later* row (a duplicate or misaligned timestamp, an
    impossible candle) turn every earlier boundary into "cannot decide": an
    earlier decision depended on data that did not yet exist.

    Every blocking rule of the quality engine is local - it convicts a candle,
    or a candle against its predecessor - so a prefix is clean exactly when it
    ends before the first convicted candle. That gives the per-prefix answer
    with one or two whole-series assessments instead of one per boundary. From
    the first convicted candle on, every prefix contains the defect, and those
    boundaries read nothing (a WAIT the data at that moment justifies). A
    blocking finding that names no candle convicts the whole series.
    """
    end = len(candles)
    while end > 0:
        assessment = DataQualityEngine().assess(CandleSeries.of(candles[:end]))
        if assessment.series is not None:
            return end, assessment.series
        located = [
            issue.candle_index
            for issue in assessment.report.blocking_issues
            if issue.candle_index is not None
        ]
        if len(located) != len(assessment.report.blocking_issues):
            return 0, None
        first = min(located)
        if first >= end:  # pragma: no cover - a finding outside the prefix it judged
            return 0, None
        end = first
    return 0, None


def readings_at(
    snapshot: TechnicalSnapshot,
    index: int,
    *,
    ema_periods: tuple[int, int] = DEFAULT_EMA_PERIODS,
) -> Readings:
    """One index of ``snapshot``. A period the snapshot lacks reads as ``None``
    (cannot decide) - never as a different period's value."""
    fast, slow = ema_periods
    return Readings(
        ema_fast=value_at(snapshot.ema.get(fast), index),
        ema_slow=value_at(snapshot.ema.get(slow), index),
        rsi=value_at(snapshot.rsi, index),
        atr=value_at(snapshot.atr, index),
        adx=value_at(snapshot.adx, index),
    )


def value_at(values: Sequence[float | None] | None, index: int) -> float | None:
    if values is None or index < 0 or index >= len(values):
        return None
    return values[index]


def confirmed_higher(
    candles: dict[Timeframe, tuple[Candle, ...]],
    readings: dict[Timeframe, list[Readings]],
    boundary: datetime,
) -> dict[Timeframe, Readings]:
    """Higher-timeframe readings, and only for candles that have closed.

    A forming 1H bar is *absent*, not present with partial values: the last
    index whose coverage ended at or before the boundary is the only one a
    strategy may see.
    """
    confirmed: dict[Timeframe, Readings] = {}
    for timeframe, series in candles.items():
        last = -1
        for index, candle in enumerate(series):
            if coverage_end(candle) <= boundary:
                last = index
            else:
                break
        if last >= 0:
            confirmed[timeframe] = readings[timeframe][last]
    return confirmed
