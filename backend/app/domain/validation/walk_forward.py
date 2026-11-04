"""Walk-forward windows: develop on the past, evaluate on what comes next.

::

    [ development k ][ evaluation k ]
          step  →    [ development k+1 ][ evaluation k+1 ]

Every length is stated by the caller; there is no default, because a default
window length would be a research decision made silently. Evaluation windows
may not overlap (``step >= evaluation``) so a trade is never counted twice in
the pooled out-of-sample view, and no window may extend past ``end``.

``anchored`` keeps every development window starting at ``start`` (an
expanding window); otherwise each has the fixed ``development`` length and
rolls forward with the evaluation.

## No leakage, by construction

A window's development ends exactly where its evaluation begins, and a trade
counts for a window only when it was decided and closed inside it - a trade
from a later window, or one that straddles a boundary, is excluded and
counted as such. Nothing here selects or fits: the reference strategy has no
fitted state, so a development window is reported beside its evaluation for
comparison, and that is all it is used for.

## Bad windows stay visible

The aggregate lists every window and counts how many had positive, non-
positive and insufficient out-of-sample expectancy, and names the worst. The
pooled out-of-sample metrics are an additional view, never a replacement.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta
from decimal import Decimal

from app.domain.validation.metrics import (
    RESEARCH_SAMPLE_RULES,
    SampleRules,
    SampleSufficiency,
    SegmentMetrics,
    segment_metrics,
    sufficiency_of,
)
from app.domain.validation.partition import PartitionError, Window
from app.domain.validation.trades import ValidationTrade

__all__ = [
    "MAX_WINDOWS",
    "WalkForwardConfig",
    "WalkForwardReport",
    "WalkForwardWindow",
    "WindowEvidence",
    "walk_forward_report",
]

MAX_WINDOWS = 60
"""Windows one configuration may define. Each is two backtest runs, so this
bounds the work a validation request can cause; more is refused, never
truncated."""


@dataclass(frozen=True, slots=True)
class WalkForwardWindow:
    index: int
    development: Window
    evaluation: Window


@dataclass(frozen=True, slots=True)
class WalkForwardConfig:
    start: datetime
    end: datetime
    development: timedelta
    evaluation: timedelta
    step: timedelta
    anchored: bool = False

    def __post_init__(self) -> None:
        Window(self.start, self.end)  # aware and non-empty, or raises
        for name in ("development", "evaluation", "step"):
            if getattr(self, name) <= timedelta(0):
                raise PartitionError("WALK_FORWARD_INVALID", f"{name} must be positive")
        if self.step < self.evaluation:
            raise PartitionError(
                "WALK_FORWARD_INVALID",
                "evaluation windows may not overlap: step must be at least the evaluation length",
            )
        count = len(self.windows())
        if count == 0:
            raise PartitionError(
                "WALK_FORWARD_EMPTY", "no complete window fits between start and end"
            )
        if count > MAX_WINDOWS:
            raise PartitionError(
                "WALK_FORWARD_TOO_MANY", f"{count} windows; at most {MAX_WINDOWS} are allowed"
            )

    def windows(self) -> tuple[WalkForwardWindow, ...]:
        windows: list[WalkForwardWindow] = []
        evaluation_start = self.start + self.development
        while evaluation_start + self.evaluation <= self.end and len(windows) <= MAX_WINDOWS:
            development_start = self.start if self.anchored else evaluation_start - self.development
            windows.append(
                WalkForwardWindow(
                    index=len(windows),
                    development=Window(development_start, evaluation_start),
                    evaluation=Window(evaluation_start, evaluation_start + self.evaluation),
                )
            )
            evaluation_start += self.step
        return tuple(windows)


@dataclass(frozen=True, slots=True)
class WindowEvidence:
    window: WalkForwardWindow
    development: SegmentMetrics
    evaluation: SegmentMetrics
    excluded: int
    """Trades offered for this window that were not inside it - a later
    window's, or straddling a boundary - and were therefore not counted."""


@dataclass(frozen=True, slots=True)
class WalkForwardReport:
    config: WalkForwardConfig
    windows: tuple[WindowEvidence, ...]
    positive: int
    """Windows whose out-of-sample expectancy was available, sufficient and above zero."""

    non_positive: int
    insufficient: int
    """Windows whose out-of-sample sample was too small to read."""

    worst_window: int | None
    """Index of the sufficient window with the lowest out-of-sample expectancy."""

    pooled_evaluation: SegmentMetrics
    """Every evaluation window's trades together. Windows are disjoint, so no
    trade is counted twice."""


def walk_forward_report(
    config: WalkForwardConfig,
    *,
    development: Mapping[int, Sequence[ValidationTrade]],
    evaluation: Mapping[int, Sequence[ValidationTrade]],
    rules: SampleRules = RESEARCH_SAMPLE_RULES,
) -> WalkForwardReport:
    """Evidence per window, from the trades each window's runs produced."""
    rows: list[WindowEvidence] = []
    pooled: list[ValidationTrade] = []
    positive = non_positive = insufficient = 0
    worst: tuple[int, Decimal] | None = None
    for window in config.windows():
        offered_dev = tuple(development.get(window.index, ()))
        offered_eval = tuple(evaluation.get(window.index, ()))
        kept_dev = tuple(t for t in offered_dev if window.development.holds(t))
        kept_eval = tuple(t for t in offered_eval if window.evaluation.holds(t))
        dev_metrics = segment_metrics(
            kept_dev, rules=rules, window=(window.development.start, window.development.end)
        )
        eval_metrics = segment_metrics(
            kept_eval, rules=rules, window=(window.evaluation.start, window.evaluation.end)
        )
        rows.append(
            WindowEvidence(
                window=window,
                development=dev_metrics,
                evaluation=eval_metrics,
                excluded=(len(offered_dev) - len(kept_dev)) + (len(offered_eval) - len(kept_eval)),
            )
        )
        pooled.extend(kept_eval)
        value = eval_metrics.expectancy.value
        if (
            sufficiency_of(eval_metrics.trade_count, _group(rules))
            is (SampleSufficiency.INSUFFICIENT_SAMPLE)
            or value is None
        ):
            insufficient += 1
            continue
        if value > 0:
            positive += 1
        else:
            non_positive += 1
        if worst is None or value < worst[1]:
            worst = (window.index, value)
    return WalkForwardReport(
        config=config,
        windows=tuple(rows),
        positive=positive,
        non_positive=non_positive,
        insufficient=insufficient,
        worst_window=None if worst is None else worst[0],
        pooled_evaluation=segment_metrics(
            pooled, rules=rules, window=(config.start + config.development, config.end)
        ),
    )


def _group(rules: SampleRules) -> SampleRules:
    """A window is a slice: it is judged by the slice minimum."""
    return SampleRules(
        minimum_trades=rules.minimum_group_trades,
        adequate_trades=max(rules.minimum_group_trades, rules.adequate_trades),
        minimum_group_trades=rules.minimum_group_trades,
    )
