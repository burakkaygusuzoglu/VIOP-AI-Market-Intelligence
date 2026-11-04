"""Robustness diagnostics: concentration, costs, nearby parameters.

Diagnostics only. Nothing here re-prices a trade, removes a trade from a run,
chooses a configuration or produces a number another layer will act on.

## Trade concentration

How much of the result the few largest winners carry: the top-``n`` winners'
share of gross winnings, and the total result with them set aside. Computed
on a *copy* of the segment's results; the run, its ledger and its metrics are
untouched.

## Cost and slippage sensitivity

Each scenario is a complete backtest re-run by the existing engine under an
explicitly stated simulation policy - more slippage points, a stated fee per
unit. This module only compares the resulting segments with the baseline. It
never invents a fee or a contract value; a scenario whose inputs are not
supplied does not exist.

## Parameter sensitivity, never optimisation

A specification names at most :data:`MAX_PARAMETERS` parameters, each with
exactly one lower and one upper neighbour of its base value. Variants are
evaluated one parameter at a time - never a grid - and **only** on a
:class:`~app.domain.validation.partition.SelectionSample`, which cannot
contain holdout trades. The report keeps the order the specification gave,
names no best variant, and answers one question: does a small change
reverse the sign of the expectancy, or move it a long way?
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum, unique

from app.domain.performance.model import Metric, available, unavailable
from app.domain.validation.metrics import (
    RESEARCH_SAMPLE_RULES,
    SampleRules,
    SegmentMetrics,
    segment_metrics,
)
from app.domain.validation.partition import SelectionSample

__all__ = [
    "MAX_PARAMETERS",
    "ConcentrationPoint",
    "CostScenarioResult",
    "CostSensitivity",
    "EvaluatedRow",
    "ParameterSensitivity",
    "ParameterSpec",
    "SensitivityRow",
    "VariantRole",
    "concentration",
    "cost_sensitivity",
    "parameter_sensitivity",
]

ZERO = Decimal(0)
MAX_PARAMETERS = 4


# ---------------------------------------------------------------------------
# Concentration


@dataclass(frozen=True, slots=True)
class ConcentrationPoint:
    top: int
    winners_share: Metric
    """The top-``n`` winners' share of all gross winnings, as a percentage."""

    total_without: Metric
    """The segment's total result with the top-``n`` winners set aside."""

    sign_changes: bool | None
    """Whether setting them aside turns a positive total non-positive."""


def concentration(
    metrics: SegmentMetrics, *, tops: Sequence[int] = (1, 5)
) -> tuple[ConcentrationPoint, ...]:
    results = tuple(metrics.results)  # a copy; the segment is not touched
    winners = sorted((r for r in results if r > ZERO), reverse=True)
    gross_winnings = sum(winners, ZERO)
    total = sum(results, ZERO)
    points: list[ConcentrationPoint] = []
    for top in tops:
        if top < 1:
            raise ValueError("a concentration point names at least one trade")
        if not results:
            reason = "no completed trades in this segment"
            points.append(ConcentrationPoint(top, unavailable(reason), unavailable(reason), None))
            continue
        removed = sum(winners[:top], ZERO)
        share = (
            unavailable("no winning trades, so winnings have no share to divide")
            if gross_winnings == ZERO
            else available(
                (removed / gross_winnings * Decimal(100)).quantize(Decimal("0.0001")),
                sample_size=len(winners),
            )
        )
        without = total - removed
        points.append(
            ConcentrationPoint(
                top=top,
                winners_share=share,
                total_without=available(without, basis=metrics.basis, sample_size=len(results)),
                sign_changes=(total > ZERO) and (without <= ZERO),
            )
        )
    return tuple(points)


# ---------------------------------------------------------------------------
# Cost sensitivity


@dataclass(frozen=True, slots=True)
class CostScenarioResult:
    name: str
    assumptions: Mapping[str, str]
    """The simulation policy facts the scenario ran under, as recorded by the
    backtest run - never a value this module chose."""

    metrics: SegmentMetrics


@dataclass(frozen=True, slots=True)
class CostSensitivity:
    baseline: CostScenarioResult
    scenarios: tuple[CostScenarioResult, ...]
    expectancy_change: tuple[tuple[str, Metric], ...]
    """Scenario expectancy minus baseline expectancy, per scenario."""

    survives: tuple[tuple[str, bool | None], ...]
    """Whether a positive baseline expectancy stays positive. ``None`` when
    either side is unavailable or the baseline was not positive."""


def cost_sensitivity(
    baseline: CostScenarioResult, scenarios: Sequence[CostScenarioResult]
) -> CostSensitivity:
    names = [baseline.name, *(s.name for s in scenarios)]
    if len(set(names)) != len(names):
        raise ValueError("every cost scenario has a distinct name")
    base = baseline.metrics.expectancy.value
    changes: list[tuple[str, Metric]] = []
    survives: list[tuple[str, bool | None]] = []
    for scenario in scenarios:
        value = scenario.metrics.expectancy.value
        if base is None or value is None:
            changes.append((scenario.name, unavailable("an expectancy on one side is unavailable")))
            survives.append((scenario.name, None))
            continue
        changes.append(
            (scenario.name, available(value - base, sample_size=scenario.metrics.trade_count))
        )
        survives.append((scenario.name, (value > ZERO) if base > ZERO else None))
    return CostSensitivity(baseline, tuple(scenarios), tuple(changes), tuple(survives))


# ---------------------------------------------------------------------------
# Parameter sensitivity


@unique
class VariantRole(StrEnum):
    BASE = "BASE"
    LOWER = "LOWER"
    UPPER = "UPPER"


@dataclass(frozen=True, slots=True)
class ParameterSpec:
    """One parameter's base value and its two stated neighbours, as text."""

    name: str
    base: str
    lower: str
    upper: str

    def __post_init__(self) -> None:
        if len({self.base, self.lower, self.upper}) != 3:
            raise ValueError(f"{self.name}: base and both neighbours must differ")


@dataclass(frozen=True, slots=True)
class SensitivityRow:
    parameter: str | None
    """``None`` for the base configuration."""

    role: VariantRole
    value: str | None
    sample: SelectionSample
    """The development trades this variant produced - sealed against the
    holdout by the type itself."""


@dataclass(frozen=True, slots=True)
class EvaluatedRow:
    row: SensitivityRow
    metrics: SegmentMetrics
    sign_flip: bool | None
    """Expectancy on the other side of zero from the base. ``None`` when
    either is unavailable."""

    relative_change: Decimal | None
    """(variant - base) / |base| expectancy; ``None`` when the base is zero or
    either is unavailable."""


@dataclass(frozen=True, slots=True)
class ParameterSensitivity:
    rows: tuple[EvaluatedRow, ...]
    """Base first, then each variant in the order the specification gave.
    Never sorted by result."""

    any_sign_flip: bool | None
    largest_relative_change: Decimal | None


def parameter_sensitivity(
    specs: Sequence[ParameterSpec],
    rows: Sequence[SensitivityRow],
    *,
    rules: SampleRules = RESEARCH_SAMPLE_RULES,
) -> ParameterSensitivity:
    """Evaluate a base and its stated neighbours. Selects nothing."""
    if not 1 <= len(specs) <= MAX_PARAMETERS:
        raise ValueError(f"name between 1 and {MAX_PARAMETERS} parameters")
    expected = [(None, VariantRole.BASE, None)] + [
        (spec.name, role, value)
        for spec in specs
        for role, value in ((VariantRole.LOWER, spec.lower), (VariantRole.UPPER, spec.upper))
    ]
    supplied = [(r.parameter, r.role, r.value) for r in rows]
    if supplied != expected:
        raise ValueError(
            "rows must be the base followed by each parameter's lower and upper "
            "neighbour, in specification order - nothing more"
        )
    sealed = {r.sample.sealed_from for r in rows}
    if len(sealed) != 1:
        raise ValueError("every variant is sealed against the same holdout")
    base_metrics = segment_metrics(rows[0].sample.trades, rules=rules)
    base = base_metrics.expectancy.value
    evaluated = [EvaluatedRow(rows[0], base_metrics, None, None)]
    for row in rows[1:]:
        metrics = segment_metrics(row.sample.trades, rules=rules)
        value = metrics.expectancy.value
        flip = None if base is None or value is None else (base > ZERO) != (value > ZERO)
        change = (
            None
            if base is None or value is None or base == ZERO
            else ((value - base) / abs(base)).quantize(Decimal("0.0001"))
        )
        evaluated.append(EvaluatedRow(row, metrics, flip, change))
    flips = [r.sign_flip for r in evaluated[1:] if r.sign_flip is not None]
    changes = [abs(r.relative_change) for r in evaluated[1:] if r.relative_change is not None]
    return ParameterSensitivity(
        rows=tuple(evaluated),
        any_sign_flip=(any(flips) if flips else None),
        largest_relative_change=(max(changes) if changes else None),
    )
