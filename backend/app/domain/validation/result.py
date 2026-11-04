"""One validation result: its segments kept apart, and how to reproduce it.

``IN_SAMPLE`` (development), ``VALIDATION``, ``OUT_OF_SAMPLE`` (holdout),
``WALK_FORWARD`` and ``SHADOW`` are separate fields. Nothing merges them into
one performance number; the scorecard reads each where its rule says to.

## No result without its provenance

:class:`Provenance` is required and refuses to be built incomplete: the
dataset and its provenance label, the instrument, the time range, the
strategy identifier, version and parameters, the simulation (cost and
slippage) assumptions, the risk assumptions, the partition boundaries, the
configuration fingerprint of every backtest run the result was derived from,
the evaluation time and the rules versions. A result that could not be
reproduced is not evidence.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime

from app.domain.validation.comparison import ComparisonOutcome
from app.domain.validation.metrics import SampleRules, SegmentMetrics
from app.domain.validation.monte_carlo import MonteCarloReport
from app.domain.validation.partition import PartitionPlan
from app.domain.validation.regime import RegimeReport
from app.domain.validation.regime_evidence import DecisionRegime
from app.domain.validation.robustness import (
    ConcentrationPoint,
    CostSensitivity,
    ParameterSensitivity,
)
from app.domain.validation.scorecard import Scorecard
from app.domain.validation.walk_forward import WalkForwardConfig, WalkForwardReport

__all__ = ["VALIDATION_RULES_VERSION", "Provenance", "ValidationResult"]

VALIDATION_RULES_VERSION = "strategy-validation/v1"
"""How segments, windows, diagnostics and the scorecard are computed. Part of
every result's provenance: a change to these rules is a change to results."""


@dataclass(frozen=True, slots=True)
class Provenance:
    dataset_id: str
    dataset_provenance: str
    """What the data is, e.g. a user-supplied stored historical dataset.
    Never upgraded: a simulation over user data is not exchange data."""

    symbol: str
    driver: str
    data_start: datetime
    data_end: datetime
    strategy_id: str
    strategy_version: str
    strategy_parameters: Mapping[str, str]
    simulation: Mapping[str, str]
    """Cost and slippage assumptions, exactly as the runs recorded them."""

    risk: Mapping[str, str]
    plan: PartitionPlan
    walk_forward: WalkForwardConfig | None
    run_fingerprints: Mapping[str, str]
    """Segment label -> configuration fingerprint of the backtest run."""

    run_ids: Mapping[str, str]
    financial_metadata: Mapping[str, str]
    """Status and source of the contract facts the runs priced with, exactly
    as the base run's product snapshot recorded them - so a result computed
    with test-fixture metadata says so on its face."""

    evaluated_at: datetime
    runner_version: str
    rules_version: str = VALIDATION_RULES_VERSION

    def __post_init__(self) -> None:
        for name in (
            "dataset_id",
            "dataset_provenance",
            "symbol",
            "driver",
            "strategy_id",
            "strategy_version",
            "runner_version",
            "rules_version",
        ):
            if not str(getattr(self, name)).strip():
                raise ValueError(f"provenance names its {name}")
        for name in ("data_start", "data_end", "evaluated_at"):
            if getattr(self, name).utcoffset() is None:
                raise ValueError(f"{name} must be timezone-aware")
        if self.data_end <= self.data_start:
            raise ValueError("the data range ends after it starts")
        if not self.run_fingerprints or set(self.run_fingerprints) != set(self.run_ids):
            raise ValueError("every derived segment names its run and that run's fingerprint")


@dataclass(frozen=True, slots=True)
class ValidationResult:
    provenance: Provenance
    in_sample: SegmentMetrics
    out_of_sample: SegmentMetrics
    validation: SegmentMetrics | None
    straddling: int
    """Trades that crossed a partition boundary and were counted nowhere."""

    walk_forward: WalkForwardReport | None
    shadow: ComparisonOutcome | None
    """``None`` when no shadow run was named; otherwise available, or
    unavailable with every incompatibility listed."""

    regimes: RegimeReport
    """Of the holdout: regime stability is read where nothing was selected."""

    development_regimes: RegimeReport
    decision_regimes: tuple[DecisionRegime, ...]
    """The decision-time regime evidence each tagged trade was grouped by."""

    regime_timeframe: str | None
    """The timeframe whose regime was read, or ``None`` when not tagged."""

    regime_unavailable: str | None
    """Why no decision-time regime evidence exists, when none does - e.g.
    ``REGIME_EVIDENCE_UNAVAILABLE: the dataset holds no 1D candles``."""

    monte_carlo: MonteCarloReport | None
    """Sequence risk of the holdout trades, when a configuration was given."""

    sample_rules: SampleRules
    """The research-policy thresholds the result was judged by."""

    concentration: tuple[ConcentrationPoint, ...]
    """Of the development segment, beside the parameter diagnostics."""

    costs: CostSensitivity | None
    parameters: ParameterSensitivity | None
    scorecard: Scorecard
