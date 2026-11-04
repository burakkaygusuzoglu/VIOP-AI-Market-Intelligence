"""Results per market regime, with nothing invented and nothing dropped.

Regimes are the existing :class:`~app.domain.structure.regime.MarketRegime`
values, attached to a trade by whoever classified its decision with the
existing classifier. A trade with no tag is grouped as ``UNTAGGED`` - not
assigned to a guessed regime - so the slices always add up to the total.

## Concentration, as an explicit rule

A strategy that earns everything in one small corner of the market is not
robust, even if its total looks good. :class:`ConcentrationRule` states when a
result is called concentrated: one regime holding at least ``result_share`` of
the total result while holding less than ``trade_share`` of the trades. Both
numbers are research conventions, stated here, not tuned to any outcome. With
a non-positive total the question has no meaning and is not answered.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from decimal import Decimal

from app.domain.validation.metrics import (
    RESEARCH_SAMPLE_RULES,
    SampleRules,
    SegmentMetrics,
    segment_metrics,
)
from app.domain.validation.trades import ValidationTrade

__all__ = [
    "RESEARCH_CONCENTRATION_RULE",
    "UNTAGGED",
    "ConcentrationRule",
    "RegimeReport",
    "RegimeSlice",
    "regime_report",
]

UNTAGGED = "UNTAGGED"


@dataclass(frozen=True, slots=True)
class ConcentrationRule:
    result_share: Decimal = Decimal("0.8")
    """A regime contributing at least this fraction of the total result..."""

    trade_share: Decimal = Decimal("0.25")
    """...while holding less than this fraction of the trades is concentrated."""

    def __post_init__(self) -> None:
        for name in ("result_share", "trade_share"):
            value = getattr(self, name)
            if not Decimal(0) < value <= Decimal(1):
                raise ValueError(f"{name} is a fraction in (0, 1]")


RESEARCH_CONCENTRATION_RULE = ConcentrationRule()


@dataclass(frozen=True, slots=True)
class RegimeSlice:
    regime: str
    metrics: SegmentMetrics
    trade_share: Decimal | None
    """This slice's trades over all trades; ``None`` with no trades at all."""

    result_share: Decimal | None
    """This slice's result over the total result; ``None`` when the total is
    not positive, because a share of a loss or of zero means nothing."""

    sufficient: bool


@dataclass(frozen=True, slots=True)
class RegimeReport:
    slices: tuple[RegimeSlice, ...]
    total_trades: int
    tagged_trades: int
    concentrated_in: str | None
    """The regime the result is concentrated in, or ``None``."""

    concentration_evaluated: bool
    """False when the total result is not positive or nothing is tagged."""


def regime_report(
    trades: Sequence[ValidationTrade],
    *,
    rules: SampleRules = RESEARCH_SAMPLE_RULES,
    concentration: ConcentrationRule = RESEARCH_CONCENTRATION_RULE,
) -> RegimeReport:
    groups: dict[str, list[ValidationTrade]] = {}
    for trade in trades:
        key = trade.regime.value if trade.regime is not None else UNTAGGED
        groups.setdefault(key, []).append(trade)
    overall = segment_metrics(trades, rules=rules)
    total = overall.total_result.value
    count = overall.trade_count
    slices: list[RegimeSlice] = []
    for key in sorted(groups):
        metrics = segment_metrics(groups[key], rules=rules)
        result = metrics.total_result.value
        slices.append(
            RegimeSlice(
                regime=key,
                metrics=metrics,
                trade_share=None if count == 0 else Decimal(metrics.trade_count) / Decimal(count),
                result_share=(
                    None if total is None or total <= 0 or result is None else result / total
                ),
                sufficient=metrics.trade_count >= rules.minimum_group_trades,
            )
        )
    tagged = count - len(groups.get(UNTAGGED, ()))
    evaluated = total is not None and total > 0 and tagged > 0
    concentrated = None
    if evaluated:
        for item in slices:
            if (
                item.regime != UNTAGGED
                and item.result_share is not None
                and item.trade_share is not None
                and item.result_share >= concentration.result_share
                and item.trade_share < concentration.trade_share
            ):
                concentrated = item.regime
                break
    return RegimeReport(
        slices=tuple(slices),
        total_trades=count,
        tagged_trades=tagged,
        concentrated_in=concentrated,
        concentration_evaluated=evaluated,
    )
