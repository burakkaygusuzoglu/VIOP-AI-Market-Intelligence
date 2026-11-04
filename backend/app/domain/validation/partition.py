"""Data partitions, and the holdout that selection may never read.

Three chronological partitions, in this order:

``DEVELOPMENT`` (in-sample)
    Where a configuration is studied. Robustness diagnostics - parameter and
    cost sensitivity - are computed here and nowhere else.

``VALIDATION`` (optional)
    Between development and holdout. Read for generalisation checks during
    research; still not the final word.

``HOLDOUT`` (out-of-sample)
    The final, untouched period. Evaluated once, with the configuration that
    was fixed before it was read. Nothing chooses an indicator period, a stop
    or target distance, a threshold or a filter from it.

## A trade belongs to one partition, or to none

A trade is in a partition only when it was **decided and closed** inside it.
A trade decided in development and closed in the holdout carries holdout
prices, so counting it in development would leak the holdout into the
in-sample result, and counting it in the holdout would credit the holdout
with a decision made before it. It is reported as ``straddling`` and counted
in neither - visibly, never silently dropped.

## Sealing, as a type

:class:`SelectionSample` is the only input the sensitivity diagnostics accept,
and it refuses any trade that closed at or after the holdout's start. A
holdout trade cannot reach a selection-shaped computation by mistake: the
constructor raises.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import datetime
from enum import StrEnum, unique

from app.domain.validation.trades import ValidationTrade

__all__ = [
    "HoldoutViolationError",
    "Partition",
    "PartitionError",
    "PartitionPlan",
    "PartitionedTrades",
    "SelectionSample",
    "Window",
    "partition_trades",
    "selection_sample",
]


class PartitionError(ValueError):
    """A partition plan or window that cannot be honoured, with a stable code."""

    def __init__(self, code: str, reason: str) -> None:
        super().__init__(f"{code}: {reason}")
        self.code = code
        self.reason = reason


class HoldoutViolationError(PartitionError):
    """Holdout data was offered to a computation that selects or tunes."""


@unique
class Partition(StrEnum):
    DEVELOPMENT = "DEVELOPMENT"
    VALIDATION = "VALIDATION"
    HOLDOUT = "HOLDOUT"


@dataclass(frozen=True, slots=True)
class Window:
    """A half-open market-time interval ``[start, end)``."""

    start: datetime
    end: datetime

    def __post_init__(self) -> None:
        for name, moment in (("start", self.start), ("end", self.end)):
            if moment.utcoffset() is None:
                raise PartitionError("WINDOW_INVALID", f"{name} must be timezone-aware")
        if self.end <= self.start:
            raise PartitionError("WINDOW_INVALID", "a window ends after it starts")

    def contains(self, moment: datetime) -> bool:
        return self.start <= moment < self.end

    def holds(self, trade: ValidationTrade) -> bool:
        """Decided and closed inside this window."""
        return self.contains(trade.decided_at) and self.contains(trade.closed_at)


@dataclass(frozen=True, slots=True)
class PartitionPlan:
    """Development, an optional validation window, and the final holdout.

    Chronological and non-overlapping; gaps between them are allowed (a gap
    is simply not evaluated). The holdout is always last.
    """

    development: Window
    holdout: Window
    validation: Window | None = None

    def __post_init__(self) -> None:
        ordered = self.windows()
        for (earlier_name, earlier), (later_name, later) in zip(ordered, ordered[1:], strict=False):
            if later.start < earlier.end:
                raise PartitionError(
                    "PARTITIONS_OVERLAP",
                    f"{later_name} starts before {earlier_name} ends; partitions are "
                    "chronological and disjoint",
                )

    def windows(self) -> tuple[tuple[Partition, Window], ...]:
        windows: list[tuple[Partition, Window]] = [(Partition.DEVELOPMENT, self.development)]
        if self.validation is not None:
            windows.append((Partition.VALIDATION, self.validation))
        windows.append((Partition.HOLDOUT, self.holdout))
        return tuple(windows)

    @property
    def sealed_from(self) -> datetime:
        """The first moment selection may never read."""
        return self.holdout.start


@dataclass(frozen=True, slots=True)
class PartitionedTrades:
    by_partition: dict[Partition, tuple[ValidationTrade, ...]]
    straddling: tuple[ValidationTrade, ...] = ()
    """Decided in one partition (or a gap) and closed in another."""

    outside: tuple[ValidationTrade, ...] = ()
    """Entirely before, after or between the planned windows."""

    def of(self, partition: Partition) -> tuple[ValidationTrade, ...]:
        return self.by_partition.get(partition, ())


def partition_trades(trades: Iterable[ValidationTrade], plan: PartitionPlan) -> PartitionedTrades:
    """Assign each trade to the one partition that holds it, or report it."""
    buckets: dict[Partition, list[ValidationTrade]] = {p: [] for p, _ in plan.windows()}
    straddling: list[ValidationTrade] = []
    outside: list[ValidationTrade] = []
    for trade in trades:
        home = next((p for p, w in plan.windows() if w.holds(trade)), None)
        if home is not None:
            buckets[home].append(trade)
        elif any(
            w.contains(trade.decided_at) or w.contains(trade.closed_at) for _, w in plan.windows()
        ):
            straddling.append(trade)
        else:
            outside.append(trade)
    return PartitionedTrades(
        by_partition={p: tuple(sorted(t, key=_order)) for p, t in buckets.items()},
        straddling=tuple(sorted(straddling, key=_order)),
        outside=tuple(sorted(outside, key=_order)),
    )


@dataclass(frozen=True, slots=True)
class SelectionSample:
    """Trades a selection-shaped computation may read: none from the holdout.

    Built by :func:`selection_sample`; constructing one with a trade that
    closed at or after ``sealed_from`` raises :class:`HoldoutViolationError`.
    """

    trades: tuple[ValidationTrade, ...]
    sealed_from: datetime
    window: Window = field(compare=True)

    def __post_init__(self) -> None:
        if self.window.end > self.sealed_from:
            raise HoldoutViolationError(
                "HOLDOUT_SEALED", "a selection window may not extend into the holdout"
            )
        for trade in self.trades:
            if trade.closed_at >= self.sealed_from or trade.decided_at >= self.sealed_from:
                raise HoldoutViolationError(
                    "HOLDOUT_SEALED",
                    f"trade {trade.trade_id} touches the holdout and may not inform selection",
                )


def selection_sample(trades: Iterable[ValidationTrade], plan: PartitionPlan) -> SelectionSample:
    """The development trades, sealed against the holdout."""
    development = tuple(sorted((t for t in trades if plan.development.holds(t)), key=_order))
    return SelectionSample(
        trades=development, sealed_from=plan.sealed_from, window=plan.development
    )


def _order(trade: ValidationTrade) -> tuple[datetime, str]:
    return (trade.closed_at, trade.trade_id)
