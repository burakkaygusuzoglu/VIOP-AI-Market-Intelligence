"""Strategy-validation request and response schemas (research workstream).

## Requests are bounded and cannot change the research policy

A validation is named by a registered strategy id and version, a stored
dataset, explicit partition and walk-forward windows, at most four cost
scenarios and four parameter neighbours, an optional Monte Carlo
configuration (explicit seed, bounded count) and an optional persisted
shadow run. There is **no field for a sample threshold, a scorecard
threshold or a strategy implementation**: a client cannot lower a bar to
improve a scorecard, and cannot submit code. Unknown fields are refused.

## Responses mirror the published document

Every response model forbids extra fields and mirrors the deterministic
document the result was published as, so what a reader sees is exactly what
was stored. ``STRONG`` in a scorecard means strong evidence on one research
dimension under the stated configuration - not profitable, not safe, not
recommended. ``time_in_market`` is time with a position open, never capital
exposure.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, field_validator

from app.api.schemas.analysis import AccountBody, RiskSettingsBody
from app.api.schemas.backtest import BacktestTimeframe
from app.api.schemas.paper import SimulationBody

_PUBLIC = ConfigDict(extra="forbid", frozen=True)

VALIDATION_ID_PATTERN = r"^VR-[0-9a-f]{16}$"


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("times must carry a UTC offset")
    return value


class WindowBody(BaseModel):
    model_config = _PUBLIC

    start: datetime
    end: datetime

    @field_validator("start", "end")
    @classmethod
    def _tz(cls, value: datetime) -> datetime:
        return _aware(value)


class PartitionsBody(BaseModel):
    model_config = _PUBLIC

    development: WindowBody
    validation: WindowBody | None = None
    holdout: WindowBody


class WalkForwardBody(BaseModel):
    model_config = _PUBLIC

    start: datetime
    end: datetime
    development_minutes: StrictInt = Field(ge=5, le=525_600)
    evaluation_minutes: StrictInt = Field(ge=5, le=525_600)
    step_minutes: StrictInt = Field(ge=5, le=525_600)
    anchored: StrictBool = False

    @field_validator("start", "end")
    @classmethod
    def _tz(cls, value: datetime) -> datetime:
        return _aware(value)


class CostScenarioBody(BaseModel):
    model_config = _PUBLIC

    name: str = Field(pattern=r"^[A-Z][A-Z0-9_]{1,31}$")
    simulation: SimulationBody


class ParameterBody(BaseModel):
    model_config = _PUBLIC

    name: Literal[
        "fast_period", "slow_period", "atr_stop_multiple", "atr_target_multiple", "adx_minimum"
    ]
    base: str = Field(min_length=1, max_length=16)
    lower: str = Field(min_length=1, max_length=16)
    upper: str = Field(min_length=1, max_length=16)


class MonteCarloBody(BaseModel):
    model_config = _PUBLIC

    seed: StrictInt = Field(ge=0, le=2**63 - 1)
    simulations: StrictInt = Field(ge=100, le=10_000)
    method: Literal["RESHUFFLE", "BOOTSTRAP"]


class CreateValidationBody(BaseModel):
    model_config = _PUBLIC

    dataset_id: str = Field(pattern=r"^RD-[0-9a-f]{32}$")
    driver_timeframe: BacktestTimeframe
    strategy_id: str = Field(min_length=1, max_length=64)
    strategy_version: str = Field(min_length=1, max_length=32)
    account: AccountBody
    risk: RiskSettingsBody
    simulation: SimulationBody = SimulationBody()
    partitions: PartitionsBody
    walk_forward: WalkForwardBody | None = None
    cost_scenarios: list[CostScenarioBody] = Field(default_factory=list, max_length=4)
    parameters: list[ParameterBody] = Field(default_factory=list, max_length=4)
    monte_carlo: MonteCarloBody | None = None
    shadow_run_id: str | None = Field(default=None, pattern=r"^SR-[0-9a-f]{24}$")
    regime_timeframe: BacktestTimeframe | None = None


# ---------------------------------------------------------------------------
# The published document


class CoverageModel(BaseModel):
    model_config = _PUBLIC
    covered: int
    total: int


class MetricModel(BaseModel):
    model_config = _PUBLIC
    status: Literal["AVAILABLE", "UNAVAILABLE", "PARTIAL_COVERAGE", "NOT_IMPLEMENTED"]
    value: str | None
    basis: str | None
    sample_size: int
    coverage: CoverageModel | None
    reason: str | None
    numerator: int | None
    denominator: int | None


class IntervalModel(BaseModel):
    model_config = _PUBLIC
    method: str
    assumption: str
    lower: str | None
    upper: str | None
    reason: str | None
    caveats: list[str]


class DrawdownModel(BaseModel):
    model_config = _PUBLIC
    max_drawdown: MetricModel
    longest_underwater_trades: int
    longest_underwater: str | None
    deepest_recovered: bool | None
    deepest_recovery: str | None


class StreaksModel(BaseModel):
    model_config = _PUBLIC
    current_kind: str | None
    current_length: int
    max_win_streak: int
    max_loss_streak: int
    policy: str


class SegmentModel(BaseModel):
    model_config = _PUBLIC
    basis: str
    basis_reason: str
    trade_count: int
    wins: int
    losses: int
    breakevens: int
    sufficiency: Literal["INSUFFICIENT_SAMPLE", "LIMITED", "ADEQUATE"]
    total_result: MetricModel
    win_rate: MetricModel
    loss_rate: MetricModel
    average_win: MetricModel
    average_loss: MetricModel
    payoff_ratio: MetricModel
    expectancy: MetricModel
    profit_factor: MetricModel
    best_trade: MetricModel
    worst_trade: MetricModel
    drawdown: DrawdownModel
    streaks: StreaksModel
    losing_streaks: list[tuple[int, int]]
    time_in_market: MetricModel
    worst_rolling_sum: MetricModel
    rolling_window: int | None
    win_rate_interval: IntervalModel
    expectancy_interval: IntervalModel
    not_computed: list[tuple[str, MetricModel]]
    results: list[str]
    median_result: MetricModel
    lag1_autocorrelation: MetricModel
    excess_kurtosis: MetricModel


class WindowModel(BaseModel):
    model_config = _PUBLIC
    start: str
    end: str


class PlanModel(BaseModel):
    model_config = _PUBLIC
    development: WindowModel
    holdout: WindowModel
    validation: WindowModel | None


class WalkForwardConfigModel(BaseModel):
    model_config = _PUBLIC
    start: str
    end: str
    development: str
    evaluation: str
    step: str
    anchored: bool


class ProvenanceModel(BaseModel):
    model_config = _PUBLIC
    dataset_id: str
    dataset_provenance: str
    symbol: str
    driver: str
    data_start: str
    data_end: str
    strategy_id: str
    strategy_version: str
    strategy_parameters: dict[str, str]
    simulation: dict[str, str]
    risk: dict[str, str]
    plan: PlanModel
    walk_forward: WalkForwardConfigModel | None
    run_fingerprints: dict[str, str]
    run_ids: dict[str, str]
    financial_metadata: dict[str, str]
    evaluated_at: str
    runner_version: str
    rules_version: str


class WalkForwardWindowModel(BaseModel):
    model_config = _PUBLIC
    index: int
    development: WindowModel
    evaluation: WindowModel


class WindowEvidenceModel(BaseModel):
    model_config = _PUBLIC
    window: WalkForwardWindowModel
    development: SegmentModel
    evaluation: SegmentModel
    excluded: int


class WalkForwardReportModel(BaseModel):
    model_config = _PUBLIC
    config: WalkForwardConfigModel
    windows: list[WindowEvidenceModel]
    positive: int
    non_positive: int
    insufficient: int
    worst_window: int | None
    pooled_evaluation: SegmentModel


class TallyModel(BaseModel):
    model_config = _PUBLIC
    source: Literal["BACKTEST", "SHADOW"]
    boundaries: int
    no_signal: int
    wait: int
    entry_proposals: int
    exit_requests: int
    unavailable: int
    long_proposals: int
    short_proposals: int
    regimes: list[tuple[str, int]]
    level_touches: list[tuple[str, int]]
    gaps: int


class ComparisonModel(BaseModel):
    model_config = _PUBLIC
    backtest: TallyModel
    shadow: TallyModel
    proposal_rate: tuple[str | None, str | None]
    long_share: tuple[str | None, str | None]
    shadow_unavailable_rate: str | None
    realized_result: str


class ComparisonOutcomeModel(BaseModel):
    model_config = _PUBLIC
    available: bool
    reasons: list[str]
    comparison: ComparisonModel | None


class RegimeSliceModel(BaseModel):
    model_config = _PUBLIC
    regime: str
    metrics: SegmentModel
    trade_share: str | None
    result_share: str | None
    sufficient: bool


class RegimeReportModel(BaseModel):
    model_config = _PUBLIC
    slices: list[RegimeSliceModel]
    total_trades: int
    tagged_trades: int
    concentrated_in: str | None
    concentration_evaluated: bool


class DecisionRegimeModel(BaseModel):
    model_config = _PUBLIC
    run_id: str
    decision_sequence: int
    position_id: str
    decided_at: str
    timeframe: str
    regime: str | None
    reason: str
    inputs_through: str | None
    candle_count: int
    dataset_id: str
    rules: str


class MonteCarloConfigModel(BaseModel):
    model_config = _PUBLIC
    seed: int
    simulations: int
    method: Literal["RESHUFFLE", "BOOTSTRAP"]


class DistributionModel(BaseModel):
    model_config = _PUBLIC
    p05: str
    p25: str
    p50: str
    p75: str
    p95: str
    adverse_extreme: str
    mean: str


class MonteCarloModel(BaseModel):
    model_config = _PUBLIC
    config: MonteCarloConfigModel
    trade_count: int
    sufficiency: str
    observed_max_drawdown: str | None
    observed_max_loss_streak: int | None
    observed_terminal: str | None
    max_drawdown: DistributionModel | None
    max_loss_streak: DistributionModel | None
    terminal: DistributionModel | None
    terminal_invariant: bool
    drawdown_at_or_below_observed: str | None
    reason: str | None
    statement: str


class SampleRulesModel(BaseModel):
    model_config = _PUBLIC
    policy: str
    minimum_trades: int
    adequate_trades: int
    minimum_group_trades: int


class ConcentrationModel(BaseModel):
    model_config = _PUBLIC
    top: int
    winners_share: MetricModel
    total_without: MetricModel
    sign_changes: bool | None


class CostScenarioModel(BaseModel):
    model_config = _PUBLIC
    name: str
    assumptions: dict[str, str]
    metrics: SegmentModel


class CostsModel(BaseModel):
    model_config = _PUBLIC
    baseline: CostScenarioModel
    scenarios: list[CostScenarioModel]
    expectancy_change: list[tuple[str, MetricModel]]
    survives: list[tuple[str, bool | None]]


class SampleRefModel(BaseModel):
    model_config = _PUBLIC
    trade_count: int
    sealed_from: str


class SensitivityRowModel(BaseModel):
    model_config = _PUBLIC
    parameter: str | None
    role: Literal["BASE", "LOWER", "UPPER"]
    value: str | None
    sample: SampleRefModel


class EvaluatedRowModel(BaseModel):
    model_config = _PUBLIC
    row: SensitivityRowModel
    metrics: SegmentModel
    sign_flip: bool | None
    relative_change: str | None


class ParametersModel(BaseModel):
    model_config = _PUBLIC
    rows: list[EvaluatedRowModel]
    any_sign_flip: bool | None
    largest_relative_change: str | None


class EvidenceModel(BaseModel):
    model_config = _PUBLIC
    dimension: Literal[
        "PERFORMANCE",
        "RISK",
        "GENERALIZATION",
        "ROBUSTNESS",
        "COST_SENSITIVITY",
        "REGIME_STABILITY",
        "SAMPLE_QUALITY",
    ]
    status: Literal["STRONG", "ACCEPTABLE", "WEAK", "INSUFFICIENT_EVIDENCE"]
    reasons: list[str]
    rule: str
    thresholds: list[tuple[str, str]]
    evidence: list[tuple[str, str]]
    missing: list[str]


class ScorecardRulesModel(BaseModel):
    model_config = _PUBLIC
    wf_minimum_windows: int
    wf_strong_share: str
    wf_acceptable_share: str
    recovery_strong: str
    recovery_acceptable: str
    parameter_tolerance: str
    concentration_top: int


class ScorecardModel(BaseModel):
    model_config = _PUBLIC
    dimensions: list[EvidenceModel]
    rules: ScorecardRulesModel
    statement: str


class ValidationDocumentModel(BaseModel):
    model_config = _PUBLIC
    document_version: Literal["validation-document/v1"]
    provenance: ProvenanceModel
    in_sample: SegmentModel
    out_of_sample: SegmentModel
    validation: SegmentModel | None
    straddling: int
    walk_forward: WalkForwardReportModel | None
    shadow: ComparisonOutcomeModel | None
    regimes: RegimeReportModel
    development_regimes: RegimeReportModel
    decision_regimes: list[DecisionRegimeModel]
    regime_timeframe: str | None
    regime_unavailable: str | None
    monte_carlo: MonteCarloModel | None
    sample_rules: SampleRulesModel
    concentration: list[ConcentrationModel]
    costs: CostsModel | None
    parameters: ParametersModel | None
    scorecard: ScorecardModel


# ---------------------------------------------------------------------------


class ValidationSummaryResponse(BaseModel):
    model_config = _PUBLIC
    validation_id: str
    key: str
    dataset_id: str
    symbol: str
    strategy_id: str
    strategy_version: str
    holdout_trades: int
    created_at: str


class ValidationListResponse(BaseModel):
    model_config = _PUBLIC
    items: list[ValidationSummaryResponse]
    total: StrictInt
    offset: StrictInt
    limit: StrictInt


class ValidationDetailResponse(BaseModel):
    model_config = _PUBLIC
    summary: ValidationSummaryResponse
    document: ValidationDocumentModel
    computed: Literal["PUBLISHED_ON_CREATION"] = "PUBLISHED_ON_CREATION"
    """Every section was computed once, when the validation was created, and
    published unchanged. Nothing here is recomputed per request."""


class SamplePolicyResponse(BaseModel):
    model_config = _PUBLIC
    policy: str
    minimum_trades: int
    adequate_trades: int
    minimum_group_trades: int
    statement: str


class ValidationCapabilityResponse(BaseModel):
    model_config = _PUBLIC
    available: StrictBool
    refusal_code: str | None
    reason: str
    regime_source: Literal["ANALYSIS_ORCHESTRATOR_AT_DECISION"]
    default_regime_timeframe: str
    shadow_comparison: Literal["PERSISTED_JOURNAL_IF_COMPATIBLE"]
    max_runs: int
    max_parameters: int
    max_cost_scenarios: int
    max_walk_forward_windows: int
    monte_carlo_simulations: tuple[int, int]
    sample_policy: SamplePolicyResponse
    scorecard_statement: str
    monte_carlo_statement: str
