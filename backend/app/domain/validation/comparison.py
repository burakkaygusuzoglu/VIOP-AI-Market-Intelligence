"""Backtest versus Shadow: what may be compared, and what may not.

A backtest fills simulated orders through the Phase 9 engine; Shadow records
what a rule decided over a stream and, afterwards, whether price **touched**
the levels it proposed. A touch is not a fill: nobody was in that market, no
order rested at the level, and the bar's internal path is unknown. So the two
are compared only on what both actually observe:

* how many boundaries were evaluated, and what each decided - no signal, wait,
  a proposed entry, an exit request, unavailable;
* the direction of proposed entries;
* the regime recorded with a decision, where one was recorded;
* for Shadow only, how proposed levels developed - touched stop, touched
  target, both in one bar, neither, still pending, unavailable - reported as
  **level touches**, under that name, beside nothing they could be mistaken for.

There is deliberately no realized-result comparison: a Shadow decision has no
P&L, and constructing one from a touch would manufacture an execution that
never happened. :attr:`Comparison.realized_result` states that, as data.

Superseded Shadow decisions (Phase 14 corrections) count once, in their latest
form: the journal is read, never rewritten.
"""

from __future__ import annotations

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum, unique

from app.domain.backtest.run import DecisionOutcome, DecisionRecord
from app.domain.shadow.decision import (
    JournalEntryKind,
    OperationalKind,
    ShadowDecision,
    ShadowOutcome,
)
from app.domain.shadow.outcome import ShadowOutcomeRecord

__all__ = [
    "REALIZED_RESULT_NOT_COMPARABLE",
    "Comparison",
    "ComparisonOutcome",
    "ComparisonSubject",
    "compatibility",
    "DecisionTally",
    "TallySource",
    "compare",
    "tally_backtest",
    "tally_shadow",
]

REALIZED_RESULT_NOT_COMPARABLE = (
    "Shadow records level touches, not fills: no order existed, no position was held "
    "and the intrabar path is unknown. A realized result cannot be compared."
)


@unique
class TallySource(StrEnum):
    BACKTEST = "BACKTEST"
    SHADOW = "SHADOW"


@dataclass(frozen=True, slots=True)
class DecisionTally:
    source: TallySource
    boundaries: int
    no_signal: int
    """No entry was proposed. For a backtest this includes ``HOLDING``
    boundaries, where a position was open and the rule asked for nothing."""

    wait: int
    entry_proposals: int
    """Entries the rule proposed - approved or refused by risk alike."""

    exit_requests: int
    unavailable: int
    """Boundaries whose input could not be used (Shadow only; a backtest
    reads a complete stored dataset, so it reports zero)."""

    long_proposals: int
    short_proposals: int
    regimes: tuple[tuple[str, int], ...] = ()
    """Regime labels recorded with entry proposals. Empty when the source
    records none - the backtest trace does not."""

    level_touches: tuple[tuple[str, int], ...] = ()
    """Shadow only: how proposed levels developed. Touches, never fills."""

    gaps: int = 0
    """Shadow only: operational data-gap and disconnection entries - kept
    visible, because a quiet stretch with no decisions may be a hole."""

    def rate(self, count: int) -> Decimal | None:
        if self.boundaries == 0:
            return None
        return (Decimal(count) / Decimal(self.boundaries) * Decimal(100)).quantize(
            Decimal("0.0001")
        )


_PROPOSALS = frozenset(
    {DecisionOutcome.ENTERED, DecisionOutcome.REFUSED_BY_RISK, DecisionOutcome.REFUSED_BY_ENGINE}
)


def tally_backtest(decisions: Sequence[DecisionRecord]) -> DecisionTally:
    counts = Counter(d.outcome for d in decisions)
    proposals = [d for d in decisions if d.outcome in _PROPOSALS]
    return DecisionTally(
        source=TallySource.BACKTEST,
        boundaries=len(decisions),
        no_signal=counts[DecisionOutcome.NO_SIGNAL] + counts[DecisionOutcome.HOLDING],
        wait=counts[DecisionOutcome.WAIT],
        entry_proposals=len(proposals),
        exit_requests=counts[DecisionOutcome.EXIT_REQUESTED],
        unavailable=0,
        long_proposals=sum(1 for d in proposals if d.direction == "LONG"),
        short_proposals=sum(1 for d in proposals if d.direction == "SHORT"),
    )


def tally_shadow(
    entries: Sequence[ShadowDecision], outcomes: Sequence[ShadowOutcomeRecord] = ()
) -> DecisionTally:
    superseded = {e.supersedes for e in entries if e.supersedes is not None}
    decisions = [
        e
        for e in entries
        if e.kind is JournalEntryKind.DECISION and e.decision_key not in superseded
    ]
    counts = Counter(e.outcome for e in decisions)
    proposals = [
        e for e in decisions if e.outcome in (ShadowOutcome.ENTRY_INTENT, ShadowOutcome.REFUSED)
    ]
    regimes = Counter(
        e.evidence.regime for e in proposals if e.evidence is not None and e.evidence.regime
    )
    keys = {e.decision_key for e in proposals}
    latest: dict[str, ShadowOutcomeRecord] = {}
    for record in outcomes:
        if record.decision_key in keys:
            held = latest.get(record.decision_key)
            if held is None or record.sequence > held.sequence:
                latest[record.decision_key] = record
    touches = Counter(
        f"{r.development.state.value}:{r.development.event.value}" for r in latest.values()
    )
    gaps = sum(
        1
        for e in entries
        if e.kind is JournalEntryKind.OPERATIONAL
        and e.operational in (OperationalKind.DATA_GAP, OperationalKind.PROVIDER_DISCONNECTED)
    )
    return DecisionTally(
        source=TallySource.SHADOW,
        boundaries=len(decisions),
        no_signal=counts[ShadowOutcome.NO_SIGNAL],
        wait=counts[ShadowOutcome.WAIT],
        entry_proposals=len(proposals),
        exit_requests=counts[ShadowOutcome.EXIT_INTENT],
        unavailable=counts[ShadowOutcome.UNAVAILABLE],
        long_proposals=sum(
            1 for e in proposals if e.direction is not None and e.direction.value == "LONG"
        ),
        short_proposals=sum(
            1 for e in proposals if e.direction is not None and e.direction.value == "SHORT"
        ),
        regimes=tuple(sorted(regimes.items())),
        level_touches=tuple(sorted(touches.items())),
        gaps=gaps,
    )


@dataclass(frozen=True, slots=True)
class Comparison:
    backtest: DecisionTally
    shadow: DecisionTally
    proposal_rate: tuple[Decimal | None, Decimal | None]
    """Entry proposals per 100 evaluated boundaries: (backtest, shadow)."""

    long_share: tuple[Decimal | None, Decimal | None]
    """Long proposals as a percentage of all proposals: (backtest, shadow)."""

    shadow_unavailable_rate: Decimal | None
    realized_result: str = REALIZED_RESULT_NOT_COMPARABLE


def _long_share(tally: DecisionTally) -> Decimal | None:
    if tally.entry_proposals == 0:
        return None
    return (Decimal(tally.long_proposals) / Decimal(tally.entry_proposals) * Decimal(100)).quantize(
        Decimal("0.0001")
    )


def compare(backtest: DecisionTally, shadow: DecisionTally) -> Comparison:
    if backtest.source is not TallySource.BACKTEST or shadow.source is not TallySource.SHADOW:
        raise ValueError("compare a backtest tally with a shadow tally, in that order")
    return Comparison(
        backtest=backtest,
        shadow=shadow,
        proposal_rate=(
            backtest.rate(backtest.entry_proposals),
            shadow.rate(shadow.entry_proposals),
        ),
        long_share=(_long_share(backtest), _long_share(shadow)),
        shadow_unavailable_rate=shadow.rate(shadow.unavailable),
    )


# ---------------------------------------------------------------------------
# Compatibility (Part 2)


@dataclass(frozen=True, slots=True)
class ComparisonSubject:
    """What one side observed: enough to tell whether two sides match."""

    dataset_id: str
    instrument: str
    strategy_id: str
    strategy_version: str
    strategy_parameters: Mapping[str, str]
    driver: str
    start: datetime | None
    end: datetime | None
    """First and last evaluated market boundary; ``None`` with none."""


def compatibility(backtest: ComparisonSubject, shadow: ComparisonSubject) -> tuple[str, ...]:
    """Every reason the two sides cannot be compared; empty when they can.

    Matching symbol text is not enough: the same dataset, the same rules and
    parameters, the same driver and the same market-time coverage are all
    required, or the comparison answers a question nobody asked.
    """
    reasons: list[str] = []
    if backtest.dataset_id != shadow.dataset_id:
        reasons.append("DATASET_MISMATCH: the two sides observed different datasets")
    if backtest.instrument != shadow.instrument:
        reasons.append("INSTRUMENT_MISMATCH: the instrument identities differ")
    if (backtest.strategy_id, backtest.strategy_version) != (
        shadow.strategy_id,
        shadow.strategy_version,
    ):
        reasons.append("STRATEGY_VERSION_MISMATCH: different rules or rule versions")
    elif dict(backtest.strategy_parameters) != dict(shadow.strategy_parameters):
        reasons.append("CONFIGURATION_MISMATCH: the rule parameters differ")
    if backtest.driver != shadow.driver:
        reasons.append("DRIVER_MISMATCH: the decision timeframes differ")
    if shadow.start is None or shadow.end is None:
        reasons.append("NO_SHADOW_COVERAGE: the shadow run evaluated no boundary")
    elif (backtest.start, backtest.end) != (shadow.start, shadow.end):
        reasons.append("COVERAGE_MISMATCH: the two sides cover different market time")
    return tuple(reasons)


@dataclass(frozen=True, slots=True)
class ComparisonOutcome:
    available: bool
    reasons: tuple[str, ...]
    """Why the comparison is unavailable; empty when it is available."""

    comparison: Comparison | None = None

    def __post_init__(self) -> None:
        if self.available != (self.comparison is not None) or self.available == bool(self.reasons):
            raise ValueError("an available outcome has a comparison and no reasons")
