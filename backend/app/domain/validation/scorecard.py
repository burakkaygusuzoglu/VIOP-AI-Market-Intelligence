"""The research scorecard: seven dimensions, read separately.

There is no composite score. A single number would let a strong in-sample
result hide a weak holdout, or a large sample hide a cost-fragile edge -
exactly the averaging-away this workstream exists to prevent. Each dimension
gets one status and the reasons that produced it:

``STRONG`` · ``ACCEPTABLE`` · ``WEAK`` · ``INSUFFICIENT_EVIDENCE``

A status describes **research evidence about a historical simulation**. It is
not a forecast, not a claim of profitability, and not a permission to trade:
nothing reads it to approve, size or place anything.

## The rules, stated in full

Every threshold below is in :class:`ScorecardRules`, documented there as a
research convention. They were written before any result was produced and
must not be tuned to make a result pass or fail.

* **SAMPLE_QUALITY** - the holdout's completed trades:
  ``ADEQUATE`` -> STRONG, ``LIMITED`` -> ACCEPTABLE, otherwise INSUFFICIENT.
* **PERFORMANCE** - holdout expectancy, only with a sufficient holdout:
  not above zero -> WEAK; the normal-approximation interval's lower bound
  above zero -> STRONG; otherwise ACCEPTABLE.
* **GENERALIZATION** - holdout against development, and the walk-forward
  windows: a positive development expectancy with a non-positive holdout ->
  WEAK; then the share of sufficient walk-forward windows with positive
  expectancy: at least ``wf_strong_share`` -> STRONG, at least
  ``wf_acceptable_share`` -> ACCEPTABLE, else WEAK; fewer than
  ``wf_minimum_windows`` sufficient windows -> INSUFFICIENT.
* **RISK** - holdout total result over its maximum drawdown (a recovery
  factor, dimensionless): total not positive -> WEAK; no drawdown at all with
  a positive total -> STRONG; at least ``recovery_strong`` -> STRONG, at
  least ``recovery_acceptable`` -> ACCEPTABLE, else WEAK.
* **ROBUSTNESS** - parameter neighbours and concentration (development
  only): any neighbour reversing the expectancy's sign, or the total turning
  non-positive without the top ``concentration_top`` winners -> WEAK; every
  neighbour within ``parameter_tolerance`` relative change -> STRONG;
  otherwise ACCEPTABLE. Not run -> INSUFFICIENT.
* **COST_SENSITIVITY** - stated cost scenarios (development only): baseline
  not positive or any scenario not surviving -> WEAK; all surviving ->
  STRONG. No scenario -> INSUFFICIENT.
* ROBUSTNESS and COST_SENSITIVITY read the development sample, so an
  ``INSUFFICIENT_SAMPLE`` development is INSUFFICIENT for both - exactly as
  an insufficient holdout is for PERFORMANCE and RISK. Any warning found on
  that small sample is still listed among the reasons; it is not upgraded
  to a status in either direction.
* **REGIME_STABILITY** - regime slices of the holdout: concentrated ->
  WEAK; fewer than two sufficient tagged regimes -> INSUFFICIENT; any
  sufficient regime with non-positive expectancy -> ACCEPTABLE; otherwise
  STRONG.
"""

from __future__ import annotations

from dataclasses import dataclass
from decimal import Decimal
from enum import StrEnum, unique

from app.domain.validation.metrics import RESEARCH_SAMPLE_RULES as _SAMPLE_RULES
from app.domain.validation.metrics import SampleSufficiency, SegmentMetrics
from app.domain.validation.regime import RESEARCH_CONCENTRATION_RULE as _CONCENTRATION
from app.domain.validation.regime import UNTAGGED, RegimeReport
from app.domain.validation.robustness import (
    ConcentrationPoint,
    CostSensitivity,
    ParameterSensitivity,
)
from app.domain.validation.walk_forward import WalkForwardReport

__all__ = [
    "RESEARCH_SCORECARD_RULES",
    "Dimension",
    "DimensionStatus",
    "Evidence",
    "Scorecard",
    "ScorecardRules",
    "build_scorecard",
]

ZERO = Decimal(0)


@unique
class Dimension(StrEnum):
    PERFORMANCE = "PERFORMANCE"
    RISK = "RISK"
    GENERALIZATION = "GENERALIZATION"
    ROBUSTNESS = "ROBUSTNESS"
    COST_SENSITIVITY = "COST_SENSITIVITY"
    REGIME_STABILITY = "REGIME_STABILITY"
    SAMPLE_QUALITY = "SAMPLE_QUALITY"


@unique
class DimensionStatus(StrEnum):
    STRONG = "STRONG"
    ACCEPTABLE = "ACCEPTABLE"
    WEAK = "WEAK"
    INSUFFICIENT_EVIDENCE = "INSUFFICIENT_EVIDENCE"


@dataclass(frozen=True, slots=True)
class ScorecardRules:
    """Research conventions. Each is a stated choice, not a market fact."""

    wf_minimum_windows: int = 3
    """Fewer sufficient walk-forward windows than this say nothing about stability."""

    wf_strong_share: Decimal = Decimal("0.75")
    wf_acceptable_share: Decimal = Decimal("0.5")
    recovery_strong: Decimal = Decimal("3")
    """Total result at least three times the worst drawdown."""

    recovery_acceptable: Decimal = Decimal("1")
    parameter_tolerance: Decimal = Decimal("0.5")
    """A neighbour within 50% relative change of the base expectancy."""

    concentration_top: int = 5

    def __post_init__(self) -> None:
        if self.wf_minimum_windows < 1 or self.concentration_top < 1:
            raise ValueError("window and concentration counts are positive")
        if not ZERO < self.wf_acceptable_share <= self.wf_strong_share <= 1:
            raise ValueError("walk-forward shares are ordered fractions")
        if not ZERO < self.recovery_acceptable <= self.recovery_strong:
            raise ValueError("recovery thresholds are ordered and positive")
        if self.parameter_tolerance <= ZERO:
            raise ValueError("parameter tolerance is positive")


RESEARCH_SCORECARD_RULES = ScorecardRules()


@dataclass(frozen=True, slots=True)
class Evidence:
    dimension: Dimension
    status: DimensionStatus
    reasons: tuple[str, ...]
    rule: str = ""
    """The rule that produced the status, in words (Part 2)."""

    thresholds: tuple[tuple[str, str], ...] = ()
    """Every research-policy threshold the rule compares against."""

    evidence: tuple[tuple[str, str], ...] = ()
    """The values the rule read, exactly as computed."""

    missing: tuple[str, ...] = ()
    """Inputs the rule needed and did not have."""


@dataclass(frozen=True, slots=True)
class Scorecard:
    dimensions: tuple[Evidence, ...]
    rules: ScorecardRules
    statement: str = (
        "Research evidence about a historical simulation. STRONG means strong evidence on "
        "this research dimension under the stated test configuration - not profitable, "
        "not safe, not recommended and not a future winner. Not a forecast, and not a "
        "permission to trade."
    )

    def of(self, dimension: Dimension) -> Evidence:
        return next(e for e in self.dimensions if e.dimension is dimension)


def _e(dimension: Dimension, status: DimensionStatus, *reasons: str) -> Evidence:
    return Evidence(dimension, status, reasons)


_S, _A, _W, _I = (
    DimensionStatus.STRONG,
    DimensionStatus.ACCEPTABLE,
    DimensionStatus.WEAK,
    DimensionStatus.INSUFFICIENT_EVIDENCE,
)


def build_scorecard(
    *,
    development: SegmentMetrics,
    holdout: SegmentMetrics,
    walk_forward: WalkForwardReport | None = None,
    parameters: ParameterSensitivity | None = None,
    concentration: tuple[ConcentrationPoint, ...] = (),
    costs: CostSensitivity | None = None,
    regimes: RegimeReport | None = None,
    rules: ScorecardRules = RESEARCH_SCORECARD_RULES,
) -> Scorecard:
    raw = (
        _performance(holdout),
        _risk(holdout, rules),
        _generalization(development, holdout, walk_forward, rules),
        _robustness(development, parameters, concentration, rules),
        _costs(development, costs),
        _regimes(regimes),
        _sample(holdout),
    )
    context = _Context(development, holdout, walk_forward, parameters, costs, regimes)
    return Scorecard(
        dimensions=tuple(_explain(item, context, rules) for item in raw),
        rules=rules,
    )


@dataclass(frozen=True, slots=True)
class _Context:
    development: SegmentMetrics
    holdout: SegmentMetrics
    walk_forward: WalkForwardReport | None
    parameters: ParameterSensitivity | None
    costs: CostSensitivity | None
    regimes: RegimeReport | None


RULES: dict[Dimension, str] = {
    Dimension.PERFORMANCE: (
        "Holdout expectancy with a sufficient holdout sample: not above zero is WEAK; "
        "the normal-approximation interval lower bound above zero is STRONG; "
        "otherwise ACCEPTABLE."
    ),
    Dimension.RISK: (
        "Holdout total result over its maximum drawdown (recovery factor): total not "
        "positive is WEAK; at or above the strong threshold STRONG; at or above the "
        "acceptable threshold ACCEPTABLE; otherwise WEAK."
    ),
    Dimension.GENERALIZATION: (
        "A positive development expectancy with a non-positive holdout is WEAK; then the "
        "share of sufficient walk-forward windows with positive expectancy against the "
        "strong and acceptable shares; too few sufficient windows is INSUFFICIENT_EVIDENCE."
    ),
    Dimension.ROBUSTNESS: (
        "Development only. A neighbouring parameter reversing the sign of the "
        "expectancy, or the total turning non-positive without the top winners, is WEAK; "
        "every neighbour within the tolerance is STRONG; otherwise ACCEPTABLE. An "
        "insufficient development sample is INSUFFICIENT_EVIDENCE."
    ),
    Dimension.COST_SENSITIVITY: (
        "Development only. A non-positive baseline, or any stated scenario whose "
        "expectancy is not positive, is WEAK; every scenario positive is STRONG. An "
        "insufficient development sample is INSUFFICIENT_EVIDENCE."
    ),
    Dimension.REGIME_STABILITY: (
        "Holdout trades grouped by decision-time regime: concentrated is WEAK; fewer than "
        "two sufficient tagged regimes is INSUFFICIENT_EVIDENCE; any sufficient regime "
        "with non-positive expectancy is ACCEPTABLE; otherwise STRONG."
    ),
    Dimension.SAMPLE_QUALITY: (
        "Completed holdout trades against the research-policy sample thresholds."
    ),
}


def _v(value: object) -> str:
    return "unavailable" if value is None else str(value)


def _explain(item: Evidence, c: _Context, rules: ScorecardRules) -> Evidence:
    h = c.holdout
    thresholds: tuple[tuple[str, str], ...] = ()
    evidence: tuple[tuple[str, str], ...] = ()
    missing: list[str] = []
    sample = (
        ("policy", _SAMPLE_RULES.policy),
        ("minimum_trades", str(_SAMPLE_RULES.minimum_trades)),
        ("adequate_trades", str(_SAMPLE_RULES.adequate_trades)),
    )
    match item.dimension:
        case Dimension.PERFORMANCE:
            thresholds = sample
            evidence = (
                ("holdout_trades", str(h.trade_count)),
                ("holdout_expectancy", _v(h.expectancy.value)),
                ("interval_lower", _v(h.expectancy_interval.lower)),
                ("interval_caveats", ",".join(h.expectancy_interval.caveats) or "none"),
            )
        case Dimension.RISK:
            thresholds = (
                *sample,
                ("recovery_strong", str(rules.recovery_strong)),
                ("recovery_acceptable", str(rules.recovery_acceptable)),
            )
            evidence = (
                ("holdout_total", _v(h.total_result.value)),
                ("holdout_max_drawdown", _v(h.drawdown.max_drawdown.value)),
                ("max_loss_streak", str(h.streaks.max_loss_streak)),
            )
        case Dimension.GENERALIZATION:
            thresholds = (
                ("wf_minimum_windows", str(rules.wf_minimum_windows)),
                ("wf_strong_share", str(rules.wf_strong_share)),
                ("wf_acceptable_share", str(rules.wf_acceptable_share)),
            )
            wf = c.walk_forward
            evidence = (
                ("development_expectancy", _v(c.development.expectancy.value)),
                ("holdout_expectancy", _v(h.expectancy.value)),
                ("wf_positive", _v(None if wf is None else wf.positive)),
                ("wf_non_positive", _v(None if wf is None else wf.non_positive)),
                ("wf_insufficient", _v(None if wf is None else wf.insufficient)),
            )
            if wf is None:
                missing.append("walk_forward")
        case Dimension.ROBUSTNESS:
            thresholds = (
                ("parameter_tolerance", str(rules.parameter_tolerance)),
                ("concentration_top", str(rules.concentration_top)),
            )
            p = c.parameters
            thresholds = (*thresholds, *sample)
            evidence = (
                ("development_trades", str(c.development.trade_count)),
                ("any_sign_flip", _v(None if p is None else p.any_sign_flip)),
                ("largest_relative_change", _v(None if p is None else p.largest_relative_change)),
            )
            if p is None:
                missing.append("parameter_sensitivity")
            elif not _sufficient(c.development):
                missing.append("sufficient_development_sample")
        case Dimension.COST_SENSITIVITY:
            thresholds = sample
            survives = () if c.costs is None else c.costs.survives
            evidence = (
                ("development_trades", str(c.development.trade_count)),
                *((f"survives:{name}", _v(ok)) for name, ok in survives),
            )
            if c.costs is None or not c.costs.scenarios:
                missing.append("cost_scenarios")
            elif not _sufficient(c.development):
                missing.append("sufficient_development_sample")
        case Dimension.REGIME_STABILITY:
            regimes = c.regimes
            thresholds = (
                ("minimum_group_trades", str(_SAMPLE_RULES.minimum_group_trades)),
                ("concentration_result_share", str(_CONCENTRATION.result_share)),
                ("concentration_trade_share", str(_CONCENTRATION.trade_share)),
            )
            evidence = (
                ("tagged_trades", _v(None if regimes is None else regimes.tagged_trades)),
                ("total_trades", _v(None if regimes is None else regimes.total_trades)),
                ("concentrated_in", _v(None if regimes is None else regimes.concentrated_in)),
            )
            if regimes is None or regimes.tagged_trades == 0:
                missing.append("decision_time_regimes")
        case Dimension.SAMPLE_QUALITY:
            thresholds = sample
            evidence = (
                ("holdout_trades", str(h.trade_count)),
                ("sufficiency", h.sufficiency.value),
            )
    if item.status is DimensionStatus.INSUFFICIENT_EVIDENCE and not missing:
        missing.append("sufficient_holdout_sample")
    return Evidence(
        dimension=item.dimension,
        status=item.status,
        reasons=item.reasons,
        rule=RULES[item.dimension],
        thresholds=thresholds,
        evidence=evidence,
        missing=tuple(missing),
    )


def _sufficient(metrics: SegmentMetrics) -> bool:
    return metrics.sufficiency is not SampleSufficiency.INSUFFICIENT_SAMPLE


def _small(development: SegmentMetrics) -> str:
    return (
        f"the development sample is insufficient ({development.trade_count} completed trades, "
        f"{development.sufficiency.value}); a sensitivity read on it is not evidence"
    )


def _sample(holdout: SegmentMetrics) -> Evidence:
    reason = f"{holdout.trade_count} completed holdout trades ({holdout.sufficiency.value})"
    status = {
        SampleSufficiency.ADEQUATE: _S,
        SampleSufficiency.LIMITED: _A,
        SampleSufficiency.INSUFFICIENT_SAMPLE: _I,
    }[holdout.sufficiency]
    return _e(Dimension.SAMPLE_QUALITY, status, reason)


def _performance(holdout: SegmentMetrics) -> Evidence:
    d = Dimension.PERFORMANCE
    value = holdout.expectancy.value
    if not _sufficient(holdout) or value is None:
        return _e(d, _I, "the holdout sample is insufficient to read an expectancy")
    if value <= ZERO:
        return _e(d, _W, f"holdout expectancy {value} is not above zero")
    interval = holdout.expectancy_interval
    if interval.lower is not None and interval.lower > ZERO:
        return _e(d, _S, f"holdout expectancy {value}; interval lower bound {interval.lower} > 0")
    return _e(d, _A, f"holdout expectancy {value} > 0, but its interval includes zero")


def _generalization(
    development: SegmentMetrics,
    holdout: SegmentMetrics,
    walk_forward: WalkForwardReport | None,
    rules: ScorecardRules,
) -> Evidence:
    d = Dimension.GENERALIZATION
    dev, out = development.expectancy.value, holdout.expectancy.value
    if dev is not None and out is not None and _sufficient(holdout) and dev > ZERO >= out:
        return _e(d, _W, f"development expectancy {dev} > 0 but holdout {out} is not")
    if walk_forward is None:
        return _e(d, _I, "no walk-forward evaluation was run")
    sufficient = walk_forward.positive + walk_forward.non_positive
    if sufficient < rules.wf_minimum_windows:
        return _e(
            d,
            _I,
            f"{sufficient} sufficient walk-forward windows; at least "
            f"{rules.wf_minimum_windows} are needed",
        )
    share = Decimal(walk_forward.positive) / Decimal(sufficient)
    reason = (
        f"{walk_forward.positive} of {sufficient} sufficient windows had positive "
        f"out-of-sample expectancy; worst window {walk_forward.worst_window}"
    )
    if share >= rules.wf_strong_share:
        return _e(d, _S, reason)
    if share >= rules.wf_acceptable_share:
        return _e(d, _A, reason)
    return _e(d, _W, reason)


def _risk(holdout: SegmentMetrics, rules: ScorecardRules) -> Evidence:
    d = Dimension.RISK
    total = holdout.total_result.value
    drawdown = holdout.drawdown.max_drawdown.value
    if not _sufficient(holdout) or total is None or drawdown is None:
        return _e(d, _I, "the holdout sample is insufficient to read risk")
    streak = f"longest losing streak {holdout.streaks.max_loss_streak}"
    if total <= ZERO:
        return _e(d, _W, f"holdout total {total} is not positive", streak)
    if drawdown == ZERO:
        return _e(d, _S, "a positive total with no drawdown", streak)
    recovery = total / drawdown
    reason = f"recovery factor {recovery.quantize(Decimal('0.01'))} (total / max drawdown)"
    if recovery >= rules.recovery_strong:
        return _e(d, _S, reason, streak)
    if recovery >= rules.recovery_acceptable:
        return _e(d, _A, reason, streak)
    return _e(d, _W, reason, streak)


def _robustness(
    development: SegmentMetrics,
    parameters: ParameterSensitivity | None,
    concentration: tuple[ConcentrationPoint, ...],
    rules: ScorecardRules,
) -> Evidence:
    d = Dimension.ROBUSTNESS
    if parameters is None:
        return _e(d, _I, "no parameter sensitivity was run")
    reasons: list[str] = []
    weak = False
    top = next((p for p in concentration if p.top == rules.concentration_top), None)
    if top is not None and top.sign_changes:
        weak = True
        reasons.append(f"the total is not positive without the top {top.top} winners")
    if parameters.any_sign_flip:
        weak = True
        reasons.append("a neighbouring parameter value reverses the expectancy's sign")
    if parameters.any_sign_flip is None:
        return _e(d, _I, "the base or a neighbour has no expectancy to compare", *reasons)
    if not _sufficient(development):
        return _e(d, _I, _small(development), *reasons)
    if weak:
        return _e(d, _W, *reasons)
    largest = parameters.largest_relative_change
    if largest is not None and largest <= rules.parameter_tolerance:
        return _e(d, _S, f"every neighbour within {largest} relative change of the base")
    return _e(d, _A, f"neighbours keep the sign; largest relative change {largest}")


def _costs(development: SegmentMetrics, costs: CostSensitivity | None) -> Evidence:
    d = Dimension.COST_SENSITIVITY
    if costs is None or not costs.scenarios:
        return _e(d, _I, "no cost scenario was stated")
    base = costs.baseline.metrics.expectancy.value
    if base is None:
        return _e(d, _I, "the baseline has no expectancy")
    failed = [name for name, ok in costs.survives if ok is False]
    unknown = [name for name, ok in costs.survives if ok is None]
    warnings = [
        *([f"baseline expectancy {base} is not above zero"] if base <= ZERO else []),
        *([f"expectancy is not positive under: {', '.join(failed)}"] if failed else []),
    ]
    if not _sufficient(development):
        return _e(d, _I, _small(development), *warnings)
    if base <= ZERO:
        return _e(d, _W, f"baseline expectancy {base} is not above zero before added costs")
    if failed:
        return _e(d, _W, f"expectancy is not positive under: {', '.join(failed)}")
    if unknown:
        return _e(d, _I, f"no expectancy under: {', '.join(unknown)}")
    return _e(d, _S, "expectancy stays positive under every stated scenario")


def _regimes(regimes: RegimeReport | None) -> Evidence:
    d = Dimension.REGIME_STABILITY
    if regimes is None or regimes.tagged_trades == 0:
        return _e(d, _I, "no trade is tagged with a regime")
    if regimes.concentrated_in is not None:
        return _e(d, _W, f"the result is concentrated in {regimes.concentrated_in}")
    sufficient = [s for s in regimes.slices if s.sufficient and s.regime != UNTAGGED]
    if len(sufficient) < 2:
        return _e(d, _I, f"{len(sufficient)} regime(s) with a sufficient sample")
    weak = [
        s.regime
        for s in sufficient
        if s.metrics.expectancy.value is not None and s.metrics.expectancy.value <= ZERO
    ]
    if weak:
        return _e(d, _A, f"non-positive expectancy in: {', '.join(weak)}")
    return _e(d, _S, f"positive expectancy in all {len(sufficient)} sufficient regimes")
