"""Segment metrics: the Phase 10 authority, plus what validation needs.

## Reused, not re-implemented

Win rate, average win and loss, profit factor, expectancy, the cumulative
realized curve, absolute maximum drawdown, win/loss streaks and the choice of
gross or net basis all come from :mod:`app.domain.performance.engine`. A
second implementation of any of them would be a second authority that could
disagree with the first; so this module calls them.

## Added here, each with its formula and its undefined case

* ``loss_rate`` = losses / completed trades x 100. Breakevens stay in the
  denominator (the Phase 10 win-rate convention). Undefined with no trades.
* ``payoff_ratio`` = average win / average loss magnitude. Undefined without
  at least one win and one loss.
* ``total_result`` = sum of results on the chosen basis. Defined (and may be
  zero) whenever there is a trade.
* ``best_trade`` / ``worst_trade`` = largest and smallest single result.
* drawdown profile: the longest stretch, in trades and in market time, spent
  below a previous peak of the curve (which starts at zero, before the first
  trade), and whether the deepest drawdown recovered by the end.
* ``losing_streaks`` = how many losing runs of each length occurred
  (breakevens end a run - the Phase 10 ``BREAKEVEN_POLICY``).
* ``time_in_market`` = the fraction of the evaluated window during which a
  position was open (entry to close, overlaps merged). Undefined without a
  window.
* ``worst_rolling_sum`` = the lowest sum of ``k`` consecutive results, for an
  explicit ``k``. Undefined with fewer than ``k`` trades.

## Not computed, and why

Percentage drawdown, Sharpe, Sortino, Calmar, CAGR and annualised return need
a capital base and a periodic return series that this data model does not
hold; R multiples need one unambiguous initial-risk amount; MAE and MFE need
an intrabar path that OHLC does not record. Phase 10's
``unavailable_by_design`` states each reason and is reported as-is.

## Uncertainty, with its assumptions on the label

Two intervals are offered, only when the sample is not insufficient, and each
names its assumption: a Wilson score interval for the win rate (independent,
identically distributed win/loss outcomes) and a normal-approximation
interval for the expectancy (independent, identically distributed trade
results; the central limit theorem). Trade outcomes in a market are rarely
independent, so these describe sampling noise under that assumption - they
are not confidence in a strategy, and they forecast nothing.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum, unique

from app.domain.performance.engine import (
    Streaks,
    TimelinePoint,
    average_loss,
    average_win,
    choose_basis,
    classify,
    completed,
    expectancy,
    max_drawdown_absolute,
    profit_factor,
    streaks,
    timeline,
    unavailable_by_design,
    win_rate,
)
from app.domain.performance.model import (
    Metric,
    Outcome,
    PnlBasis,
    PositionOutcome,
    available,
    unavailable,
)
from app.domain.validation.trades import ValidationTrade

__all__ = [
    "RESEARCH_SAMPLE_RULES",
    "DrawdownProfile",
    "Interval",
    "SampleRules",
    "SampleSufficiency",
    "SegmentMetrics",
    "segment_metrics",
    "sufficiency_of",
]

ZERO = Decimal(0)
_PLACES = Decimal("0.0001")
_Z95 = Decimal("1.96")


def _ratio(value: Decimal) -> Decimal:
    return value.quantize(_PLACES, rounding=ROUND_HALF_UP)


@unique
class SampleSufficiency(StrEnum):
    INSUFFICIENT_SAMPLE = "INSUFFICIENT_SAMPLE"
    LIMITED = "LIMITED"
    ADEQUATE = "ADEQUATE"


@dataclass(frozen=True, slots=True)
class SampleRules:
    """RESEARCH POLICY thresholds for how many trades a statistic needs.

    The one central place they are defined. Every result reports the values
    it was judged by (``policy`` names them), and no HTTP request can change
    them - a client cannot lower a threshold to improve a scorecard.

    Not statistical guarantees and not claims about any market: they decide
    only which label a sample carries, so a 70% win rate from ten trades is
    never shown beside a 55% rate from a thousand as if they were alike.
    """

    policy: str = "RESEARCH_POLICY_DEFAULTS"
    """A label, not a claim: these are conventions of this research
    workstream, not statistical significance and not universal truths."""

    minimum_trades: int = 30
    """Below this, a sample is ``INSUFFICIENT_SAMPLE`` and no interval is
    computed. Thirty is the common rule of thumb at which a normal
    approximation of a mean starts to be usable - a convention, chosen for
    being widely understood, not tuned to any result."""

    adequate_trades: int = 100
    """At or above this, ``ADEQUATE``; between the two, ``LIMITED``."""

    minimum_group_trades: int = 20
    """The same idea for a slice (a regime, a walk-forward window): a slice
    below this is reported, but marked insufficient and given no verdict."""

    def __post_init__(self) -> None:
        if not 1 <= self.minimum_trades <= self.adequate_trades:
            raise ValueError("minimum_trades is positive and at most adequate_trades")
        if self.minimum_group_trades < 1:
            raise ValueError("minimum_group_trades is positive")


RESEARCH_SAMPLE_RULES = SampleRules()


def sufficiency_of(count: int, rules: SampleRules) -> SampleSufficiency:
    if count < rules.minimum_trades:
        return SampleSufficiency.INSUFFICIENT_SAMPLE
    if count < rules.adequate_trades:
        return SampleSufficiency.LIMITED
    return SampleSufficiency.ADEQUATE


@dataclass(frozen=True, slots=True)
class Interval:
    """A stated uncertainty interval, or the reason there is none."""

    method: str
    assumption: str
    lower: Decimal | None = None
    upper: Decimal | None = None
    reason: str | None = None
    caveats: tuple[str, ...] = ()
    """Measured reasons to distrust the assumption on this sample (Part 2):
    ``SERIAL_DEPENDENCE_SUSPECTED``, ``HEAVY_TAILS``. Present beside the
    interval, never instead of it."""

    @property
    def available(self) -> bool:
        return self.lower is not None and self.upper is not None


@dataclass(frozen=True, slots=True)
class DrawdownProfile:
    max_drawdown: Metric
    """Phase 10's absolute drawdown of the realized curve (money)."""

    longest_underwater_trades: int
    """The most consecutive trades closed below a previous peak."""

    longest_underwater: timedelta | None
    """Market time from the peak to the trade that regained it - or to the
    last trade, when it never did. ``None`` with no trades."""

    deepest_recovered: bool | None
    """Whether the curve regained the peak before its deepest trough by the
    end. ``None`` when there was no drawdown at all."""

    deepest_recovery: timedelta | None
    """Market time from that trough to the trade that regained the peak."""


@dataclass(frozen=True, slots=True)
class SegmentMetrics:
    """One segment's evidence, every number with its basis and sample size."""

    basis: PnlBasis
    basis_reason: str
    trade_count: int
    wins: int
    losses: int
    breakevens: int
    sufficiency: SampleSufficiency
    total_result: Metric
    win_rate: Metric
    loss_rate: Metric
    average_win: Metric
    average_loss: Metric
    payoff_ratio: Metric
    expectancy: Metric
    profit_factor: Metric
    best_trade: Metric
    worst_trade: Metric
    drawdown: DrawdownProfile
    streaks: Streaks
    losing_streaks: tuple[tuple[int, int], ...]
    """``(length, occurrences)``, ascending by length."""

    time_in_market: Metric
    worst_rolling_sum: Metric
    rolling_window: int | None
    win_rate_interval: Interval
    expectancy_interval: Interval
    median_result: Metric
    """The middle trade result: robust to a few extreme trades, unlike the mean."""

    lag1_autocorrelation: Metric
    """Correlation of each result with the next, a check on independence."""

    excess_kurtosis: Metric
    """Tail weight relative to a normal distribution (0 for normal)."""
    not_computed: tuple[tuple[str, Metric], ...]
    """Phase 10's deliberately unavailable metrics, each with its reason."""

    results: tuple[Decimal, ...]
    """Each trade's result on ``basis``, in closing order. Read-only evidence
    for concentration and scorecard rules - never re-priced."""


def segment_metrics(
    trades: Sequence[ValidationTrade],
    *,
    rules: SampleRules = RESEARCH_SAMPLE_RULES,
    window: tuple[datetime, datetime] | None = None,
    rolling_window: int | None = None,
) -> SegmentMetrics:
    """The evidence for one segment of trades. Never mutates its input."""
    if rolling_window is not None and rolling_window < 1:
        raise ValueError("a rolling window is at least one trade")
    sample = completed(t.outcome for t in trades)
    basis, basis_reason, _ = choose_basis(sample)
    results = tuple(r.amount(basis) or ZERO for r in sample)
    wins, losses, breakevens = classify(sample, basis)
    count = len(sample)
    points = timeline(sample, basis)
    return SegmentMetrics(
        basis=basis,
        basis_reason=basis_reason,
        trade_count=count,
        wins=wins,
        losses=losses,
        breakevens=breakevens,
        sufficiency=sufficiency_of(count, rules),
        total_result=_total(results, basis),
        win_rate=win_rate(sample, basis),
        loss_rate=_loss_rate(losses, count, basis),
        average_win=average_win(sample, basis),
        average_loss=average_loss(sample, basis),
        payoff_ratio=_payoff(sample, basis),
        expectancy=expectancy(sample, basis),
        profit_factor=profit_factor(sample, basis),
        best_trade=_extreme(results, basis, best=True),
        worst_trade=_extreme(results, basis, best=False),
        drawdown=_drawdown(sample, basis, points),
        streaks=streaks(sample, basis),
        losing_streaks=_losing_streaks(sample, basis),
        time_in_market=_time_in_market(sample, window),
        worst_rolling_sum=_worst_rolling(results, rolling_window, basis),
        rolling_window=rolling_window,
        win_rate_interval=_wilson(wins, count, rules),
        expectancy_interval=_mean_interval(results, rules),
        median_result=_median(results, basis),
        lag1_autocorrelation=_lag1(results, rules),
        excess_kurtosis=_kurtosis(results, rules),
        not_computed=tuple(sorted(unavailable_by_design().items())),
        results=results,
    )


# ---------------------------------------------------------------------------


def _total(results: Sequence[Decimal], basis: PnlBasis) -> Metric:
    if not results:
        return unavailable("no completed trades in this segment", basis=basis)
    return available(sum(results, ZERO), basis=basis, sample_size=len(results))


def _loss_rate(losses: int, count: int, basis: PnlBasis) -> Metric:
    if count == 0:
        return unavailable("no completed trades, so there is no loss rate", basis=basis)
    return available(
        _ratio(Decimal(losses) / Decimal(count) * Decimal(100)),
        basis=basis,
        sample_size=count,
        numerator=losses,
        denominator=count,
    )


def _payoff(sample: Sequence[PositionOutcome], basis: PnlBasis) -> Metric:
    win, loss = average_win(sample, basis), average_loss(sample, basis)
    if win.value is None or loss.value is None or loss.value == ZERO:
        return unavailable(
            "a payoff ratio needs at least one winning and one losing trade", basis=basis
        )
    return available(_ratio(win.value / loss.value), basis=basis, sample_size=len(sample))


def _extreme(results: Sequence[Decimal], basis: PnlBasis, *, best: bool) -> Metric:
    if not results:
        return unavailable("no completed trades in this segment", basis=basis)
    return available(max(results) if best else min(results), basis=basis, sample_size=1)


def _drawdown(
    sample: Sequence[PositionOutcome], basis: PnlBasis, points: Sequence[TimelinePoint]
) -> DrawdownProfile:
    """The drawdown's shape. The curve starts at zero at the first decision."""
    max_dd = max_drawdown_absolute(points, basis)
    if not sample:
        return DrawdownProfile(max_dd, 0, None, None, None)
    times = [r.terminal_time for r in sample]
    curve = [p.cumulative for p in points]
    origin = sample[0].decision_time

    # Longest stretch below a previous peak, in trades and in market time.
    peak, peak_time, run, longest, longest_time = ZERO, origin, 0, 0, timedelta(0)
    for value, moment in zip(curve, times, strict=True):
        assert moment is not None  # noqa: S101 - completed() guarantees it
        if value >= peak:
            if run:
                longest_time = max(longest_time, moment - peak_time)
            peak, peak_time, run = value, moment, 0
        else:
            run += 1
            longest = max(longest, run)
    last = times[-1]
    assert last is not None  # noqa: S101
    if run:
        longest_time = max(longest_time, last - peak_time)

    # The deepest drawdown, and whether the curve regained its peak afterwards.
    peak, depth, trough_index, trough_peak = ZERO, ZERO, -1, ZERO
    for index, value in enumerate(curve):
        peak = max(peak, value)
        if peak - value > depth:
            depth, trough_index, trough_peak = peak - value, index, peak
    if trough_index < 0:
        return DrawdownProfile(max_dd, longest, longest_time, None, None)
    trough_time = times[trough_index]
    assert trough_time is not None  # noqa: S101
    for index in range(trough_index + 1, len(curve)):
        if curve[index] >= trough_peak:
            regained = times[index]
            assert regained is not None  # noqa: S101
            return DrawdownProfile(max_dd, longest, longest_time, True, regained - trough_time)
    return DrawdownProfile(max_dd, longest, longest_time, False, None)


def _losing_streaks(
    sample: Sequence[PositionOutcome], basis: PnlBasis
) -> tuple[tuple[int, int], ...]:
    runs: Counter[int] = Counter()
    current = 0
    for record in sample:
        if record.outcome(basis) is Outcome.LOSS:
            current += 1
            continue
        if current:
            runs[current] += 1
        current = 0
    if current:
        runs[current] += 1
    return tuple(sorted(runs.items()))


def _time_in_market(
    sample: Sequence[PositionOutcome], window: tuple[datetime, datetime] | None
) -> Metric:
    if window is None:
        return unavailable("no evaluated window was stated, so there is no denominator")
    start, end = window
    if end <= start:
        return unavailable("the evaluated window is empty")
    spans = sorted(
        (max(r.entry_time, start), min(r.terminal_time, end))
        for r in sample
        if r.entry_time is not None and r.terminal_time is not None
    )
    held = timedelta(0)
    current: tuple[datetime, datetime] | None = None
    for begin, finish in spans:
        if finish <= begin:
            continue
        if current is None or begin > current[1]:
            if current is not None:
                held += current[1] - current[0]
            current = (begin, finish)
        else:
            current = (current[0], max(current[1], finish))
    if current is not None:
        held += current[1] - current[0]
    fraction = Decimal(held.total_seconds()) / Decimal((end - start).total_seconds())
    return available(_ratio(fraction * Decimal(100)), sample_size=len(sample))


def _worst_rolling(results: Sequence[Decimal], k: int | None, basis: PnlBasis) -> Metric:
    if k is None:
        return unavailable("no rolling window was requested", basis=basis)
    if len(results) < k:
        return unavailable(f"fewer than {k} trades, so no {k}-trade segment exists", basis=basis)
    worst = min(sum(results[i : i + k], ZERO) for i in range(len(results) - k + 1))
    return available(worst, basis=basis, sample_size=len(results))


_WILSON = "WILSON_SCORE_95"
_WILSON_ASSUMPTION = "independent, identically distributed win/loss outcomes"
_MEAN = "NORMAL_APPROXIMATION_95"
_MEAN_ASSUMPTION = (
    "independent, identically distributed trade results; central limit theorem; "
    "describes sampling noise, not confidence in a strategy"
)


def _wilson(wins: int, count: int, rules: SampleRules) -> Interval:
    if sufficiency_of(count, rules) is SampleSufficiency.INSUFFICIENT_SAMPLE:
        return Interval(
            _WILSON,
            _WILSON_ASSUMPTION,
            reason=f"{count} trades is below the {rules.minimum_trades}-trade minimum",
        )
    n = Decimal(count)
    p = Decimal(wins) / n
    z2 = _Z95 * _Z95
    denominator = 1 + z2 / n
    centre = (p + z2 / (2 * n)) / denominator
    half = _Z95 * ((p * (1 - p) / n) + z2 / (4 * n * n)).sqrt() / denominator
    hundred = Decimal(100)
    return Interval(
        _WILSON,
        _WILSON_ASSUMPTION,
        lower=_ratio(max(ZERO, centre - half) * hundred),
        upper=_ratio(min(Decimal(1), centre + half) * hundred),
    )


def _mean_interval(results: Sequence[Decimal], rules: SampleRules) -> Interval:
    count = len(results)
    if sufficiency_of(count, rules) is SampleSufficiency.INSUFFICIENT_SAMPLE:
        return Interval(
            _MEAN,
            _MEAN_ASSUMPTION,
            reason=f"{count} trades is below the {rules.minimum_trades}-trade minimum",
        )
    n = Decimal(count)
    mean = sum(results, ZERO) / n
    variance = sum(((r - mean) ** 2 for r in results), ZERO) / (n - 1)
    half = _Z95 * (variance / n).sqrt()
    return Interval(
        _MEAN,
        _MEAN_ASSUMPTION,
        lower=_ratio(mean - half),
        upper=_ratio(mean + half),
        caveats=_caveats(results, rules),
    )


HEAVY_TAIL_KURTOSIS = Decimal(3)
"""Excess kurtosis above which the sample is called heavy-tailed: a research
convention (a Laplace distribution has 3), stated so it can be argued with."""


def _caveats(results: Sequence[Decimal], rules: SampleRules) -> tuple[str, ...]:
    caveats: list[str] = []
    lag1 = _lag1(results, rules).value
    if lag1 is not None and abs(lag1) > Decimal(2) / Decimal(len(results)).sqrt():
        caveats.append("SERIAL_DEPENDENCE_SUSPECTED")
    kurtosis = _kurtosis(results, rules).value
    if kurtosis is not None and kurtosis > HEAVY_TAIL_KURTOSIS:
        caveats.append("HEAVY_TAILS")
    return tuple(caveats)


def _median(results: Sequence[Decimal], basis: PnlBasis) -> Metric:
    if not results:
        return unavailable("no completed trades in this segment", basis=basis)
    ordered = sorted(results)
    middle = len(ordered) // 2
    value = ordered[middle] if len(ordered) % 2 else (ordered[middle - 1] + ordered[middle]) / 2
    return available(value, basis=basis, sample_size=len(ordered))


def _lag1(results: Sequence[Decimal], rules: SampleRules) -> Metric:
    if sufficiency_of(len(results), rules) is SampleSufficiency.INSUFFICIENT_SAMPLE:
        return unavailable(
            f"{len(results)} trades is below the {rules.minimum_trades}-trade minimum"
        )
    mean = sum(results, ZERO) / Decimal(len(results))
    deviations = [r - mean for r in results]
    denominator = sum((d * d for d in deviations), ZERO)
    if denominator == ZERO:
        return unavailable("every result is identical, so correlation is undefined")
    numerator = sum((a * b for a, b in zip(deviations, deviations[1:], strict=False)), ZERO)
    return available(_ratio(numerator / denominator), sample_size=len(results))


def _kurtosis(results: Sequence[Decimal], rules: SampleRules) -> Metric:
    if sufficiency_of(len(results), rules) is SampleSufficiency.INSUFFICIENT_SAMPLE:
        return unavailable(
            f"{len(results)} trades is below the {rules.minimum_trades}-trade minimum"
        )
    n = Decimal(len(results))
    mean = sum(results, ZERO) / n
    second = sum(((r - mean) ** 2 for r in results), ZERO) / n
    if second == ZERO:
        return unavailable("every result is identical, so tail weight is undefined")
    fourth = sum(((r - mean) ** 4 for r in results), ZERO) / n
    return available(_ratio(fourth / (second * second) - Decimal(3)), sample_size=len(results))
