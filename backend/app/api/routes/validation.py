"""Strategy-validation routes (research workstream, Part 2).

Research results, not execution authority. A validation is computed once,
published as an immutable document, and read back unchanged. Nothing here
places, sizes, approves or fills anything, and nothing here can submit code,
choose a strategy implementation by name, alter a dataset, or lower a
research threshold.

## Why validation is usually unavailable

A validation prices simulated trades through the Phase 12 runner, which
requires verified contract metadata. This deployment composes none, so the
capability reports ``PRODUCT_METADATA_UNAVAILABLE`` and creation is refused
with that code - read from the same dependency the runner refuses on.

## Status codes

``201`` published · ``200`` read, or the same key's published result ·
``404`` no such validation · ``409`` a key reused for a different request ·
``422`` malformed or refused input (including the metadata refusal) ·
``503`` storage unreachable.
"""

from __future__ import annotations

from collections.abc import Awaitable
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any

from fastapi import (
    APIRouter,
    Depends,
    Header,
    HTTPException,
    Path,
    Query,
    Request,
    Response,
    status,
)
from pydantic import ValidationError as SchemaError

from app.api.concurrency import VALIDATION, capability_slot
from app.api.dependencies import get_clock
from app.api.routes.backtest import get_backtest_runner
from app.api.routes.deployment import metadata_available_statement
from app.api.routes.paper import get_product_resolver
from app.api.schemas.analysis import AccountBody, RiskSettingsBody
from app.api.schemas.paper import SimulationBody
from app.api.schemas.validation import (
    VALIDATION_ID_PATTERN,
    CreateValidationBody,
    SamplePolicyResponse,
    ValidationCapabilityResponse,
    ValidationDetailResponse,
    ValidationDocumentModel,
    ValidationListResponse,
    ValidationSummaryResponse,
)
from app.application.backtest.service import BacktestRunner
from app.application.ports.paper import ProductResolver
from app.application.ports.system import ClockPort
from app.application.validation.ports import (
    StoredValidation,
    ValidationStoreUnavailableError,
    ValidationSummary,
)
from app.application.validation.regime_tagging import DEFAULT_REGIME_TIMEFRAME
from app.application.validation.service import (
    MAX_COST_SCENARIOS,
    MAX_RUNS,
    StrategyValidationService,
    ValidationError,
    ValidationRequest,
)
from app.domain.backtest.registry import SUPPORTED_STRATEGIES
from app.domain.backtest.strategies.ema_crossover import IDENTIFIER as EMA_IDENTIFIER
from app.domain.backtest.strategies.ema_crossover import EmaCrossoverStrategy
from app.domain.common.enums import Timeframe
from app.domain.paper.rules import (
    FeeMode,
    FeePolicy,
    SameBarPolicy,
    SimulationPolicy,
    SimulationPolicyError,
    SlippageMode,
    SlippagePolicy,
)
from app.domain.risk.sizing import AccountState, RiskInputError, RiskMode, RiskPolicy
from app.domain.validation.metrics import RESEARCH_SAMPLE_RULES
from app.domain.validation.monte_carlo import (
    MAX_SIMULATIONS,
    MIN_SIMULATIONS,
    MONTE_CARLO_STATEMENT,
    MonteCarloConfig,
    SequenceMethod,
)
from app.domain.validation.partition import PartitionError, PartitionPlan, Window
from app.domain.validation.robustness import MAX_PARAMETERS, ParameterSpec
from app.domain.validation.scorecard import Scorecard
from app.domain.validation.walk_forward import MAX_WINDOWS, WalkForwardConfig

router = APIRouter(prefix="/validation", tags=["validation"])

ValidationId = Annotated[str, Path(pattern=VALIDATION_ID_PATTERN)]

_TIMEFRAMES = {"1D": Timeframe.D1, "1H": Timeframe.H1, "15M": Timeframe.M15, "5M": Timeframe.M5}

_STATUS = {
    "NOT_FOUND": status.HTTP_404_NOT_FOUND,
    "VALIDATION_KEY_REUSED": status.HTTP_409_CONFLICT,
    "SUB_RUN_NOT_COMPLETED": status.HTTP_409_CONFLICT,
    "VALIDATION_STORE_UNAVAILABLE": status.HTTP_503_SERVICE_UNAVAILABLE,
    "VALIDATION_STORE_NOT_COMPOSED": status.HTTP_503_SERVICE_UNAVAILABLE,
    "BACKTEST_STORE_UNAVAILABLE": status.HTTP_503_SERVICE_UNAVAILABLE,
}

_SAMPLE_STATEMENT = (
    "Research-policy thresholds of this workstream. They decide which label a sample "
    "carries; they are not statistical significance and not universal truths, and no "
    "request can change them."
)


def _fail(
    code: str, detail: str, http: int = status.HTTP_422_UNPROCESSABLE_CONTENT
) -> HTTPException:
    return HTTPException(status_code=http, detail={"code": code, "detail": detail})


def get_validation_service(
    request: Request,
    runner: Annotated[BacktestRunner, Depends(get_backtest_runner)],
    clock: Annotated[ClockPort, Depends(get_clock)],
) -> StrategyValidationService:
    state = request.app.state
    return StrategyValidationService(
        runner=runner,
        outcomes=state.backtest_outcome_source,
        clock=clock,
        tagger=state.regime_tagger,
        candles=state.validation_candles,
        shadow=state.validation_shadow,
        store=state.validation_store,
    )


Service = Annotated[StrategyValidationService, Depends(get_validation_service)]


@router.get("/capability", response_model=ValidationCapabilityResponse)
async def capability(
    request: Request,
    resolver: Annotated[ProductResolver | None, Depends(get_product_resolver)],
) -> ValidationCapabilityResponse:
    """Whether a validation can be computed here, and the fixed research policy."""
    available = resolver is not None
    rules = RESEARCH_SAMPLE_RULES
    return ValidationCapabilityResponse(
        available=available,
        refusal_code=None if available else "PRODUCT_METADATA_UNAVAILABLE",
        reason=(
            metadata_available_statement(request)
            if available
            else "No verified contract metadata is composed in this deployment, so no simulated "
            "trade can be priced and no validation can be computed. Nothing is shown in its place."
        ),
        regime_source="ANALYSIS_ORCHESTRATOR_AT_DECISION",
        default_regime_timeframe=DEFAULT_REGIME_TIMEFRAME.value,
        shadow_comparison="PERSISTED_JOURNAL_IF_COMPATIBLE",
        max_runs=MAX_RUNS,
        max_parameters=MAX_PARAMETERS,
        max_cost_scenarios=MAX_COST_SCENARIOS,
        max_walk_forward_windows=MAX_WINDOWS,
        monte_carlo_simulations=(MIN_SIMULATIONS, MAX_SIMULATIONS),
        sample_policy=SamplePolicyResponse(
            policy=rules.policy,
            minimum_trades=rules.minimum_trades,
            adequate_trades=rules.adequate_trades,
            minimum_group_trades=rules.minimum_group_trades,
            statement=_SAMPLE_STATEMENT,
        ),
        scorecard_statement=Scorecard.__dataclass_fields__["statement"].default,  # type: ignore[arg-type]
        monte_carlo_statement=MONTE_CARLO_STATEMENT,
    )


@router.post("/runs", response_model=ValidationDetailResponse, status_code=status.HTTP_201_CREATED)
async def create(
    body: CreateValidationBody,
    service: Service,
    request: Request,
    response: Response,
    idempotency_key: Annotated[str, Header(alias="Idempotency-Key", min_length=16, max_length=40)],
) -> ValidationDetailResponse:
    """Compute and publish one validation, or return the one this key published."""
    validation_request = _request(body, idempotency_key)
    # Slot first, held until the validation (up to MAX_RUNS backtests) ends.
    async with capability_slot(request, VALIDATION).slot():
        held = await _call(request.app.state.validation_store.find(idempotency_key.strip()))
        stored = await _call(service.publish(validation_request))
    if held is not None:
        response.status_code = status.HTTP_200_OK
    return _detail(stored)


@router.get("/runs", response_model=ValidationListResponse)
async def list_runs(
    request: Request,
    offset: Annotated[int, Query(ge=0, le=10_000)] = 0,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
) -> ValidationListResponse:
    items, total = await _call(request.app.state.validation_store.page(offset=offset, limit=limit))
    return ValidationListResponse(
        items=[_summary(item) for item in items], total=total, offset=offset, limit=limit
    )


@router.get("/runs/{validation_id}", response_model=ValidationDetailResponse)
async def get_run(validation_id: ValidationId, request: Request) -> ValidationDetailResponse:
    """The published document, unchanged since it was computed."""
    stored = await _call(request.app.state.validation_store.get(validation_id))
    if stored is None:
        raise _fail("NOT_FOUND", "no such validation", status.HTTP_404_NOT_FOUND)
    return _detail(stored)


# ----------------------------------------------------------------------


async def _call[T](awaitable: Awaitable[T]) -> T:
    try:
        return await awaitable
    except ValidationError as error:
        raise _fail(error.code, error.detail, _STATUS.get(error.code, 422)) from None
    except ValidationStoreUnavailableError:
        raise _fail(
            "VALIDATION_STORE_UNAVAILABLE",
            "the validation store is unreachable; this says nothing about the market",
            status.HTTP_503_SERVICE_UNAVAILABLE,
        ) from None


def _summary(item: ValidationSummary) -> ValidationSummaryResponse:
    return ValidationSummaryResponse(
        validation_id=item.validation_id,
        key=item.key,
        dataset_id=item.dataset_id,
        symbol=item.symbol,
        strategy_id=item.strategy_id,
        strategy_version=item.strategy_version,
        holdout_trades=item.holdout_trades,
        created_at=item.created_at.isoformat(),
    )


def _detail(stored: StoredValidation) -> ValidationDetailResponse:
    try:
        document = ValidationDocumentModel.model_validate(dict(stored.document))
    except SchemaError:
        raise _fail(
            "DOCUMENT_INCOMPATIBLE",
            "the published document does not match this build's schema",
            status.HTTP_409_CONFLICT,
        ) from None
    return ValidationDetailResponse(summary=_summary(stored.summary), document=document)


def _request(body: CreateValidationBody, key: str) -> ValidationRequest:
    if body.strategy_id != EMA_IDENTIFIER or body.strategy_version not in SUPPORTED_STRATEGIES.get(
        EMA_IDENTIFIER, frozenset()
    ):
        raise _fail("STRATEGY_UNSUPPORTED", "this strategy and version are not registered")
    try:
        plan = PartitionPlan(
            development=_window(body.partitions.development),
            validation=None
            if body.partitions.validation is None
            else _window(body.partitions.validation),
            holdout=_window(body.partitions.holdout),
        )
        walk = None
        if body.walk_forward is not None:
            w = body.walk_forward
            walk = WalkForwardConfig(
                start=w.start,
                end=w.end,
                development=timedelta(minutes=w.development_minutes),
                evaluation=timedelta(minutes=w.evaluation_minutes),
                step=timedelta(minutes=w.step_minutes),
                anchored=w.anchored,
            )
    except PartitionError as error:
        raise _fail(error.code, error.reason) from None
    try:
        parameters = tuple(ParameterSpec(p.name, p.base, p.lower, p.upper) for p in body.parameters)
    except ValueError as error:
        raise _fail("PARAMETER_SPEC_INVALID", str(error)) from None
    monte_carlo = (
        None
        if body.monte_carlo is None
        else MonteCarloConfig(
            seed=body.monte_carlo.seed,
            simulations=body.monte_carlo.simulations,
            method=SequenceMethod(body.monte_carlo.method),
        )
    )
    return ValidationRequest(
        key=key,
        dataset_id=body.dataset_id,
        driver=_TIMEFRAMES[body.driver_timeframe],
        strategy=EmaCrossoverStrategy(),
        account=_account(body.account),
        risk=_risk(body.risk),
        simulation=_simulation(body.simulation),
        plan=plan,
        walk_forward=walk,
        cost_scenarios=tuple((s.name, _simulation(s.simulation)) for s in body.cost_scenarios),
        parameters=parameters,
        shadow_run_id=body.shadow_run_id,
        regime_timeframe=None
        if body.regime_timeframe is None
        else _TIMEFRAMES[body.regime_timeframe],
        monte_carlo=monte_carlo,
    )


def _window(body: Any) -> Window:
    return Window(start=body.start, end=body.end)


def _account(body: AccountBody) -> AccountState:
    try:
        return AccountState(equity=Decimal(body.equity), used_margin=Decimal(body.used_margin))
    except ArithmeticError, ValueError, RiskInputError:
        raise _fail("ACCOUNT_INVALID", "the account is not valid") from None


def _risk(settings: RiskSettingsBody) -> RiskPolicy:
    try:
        return RiskPolicy(
            mode=RiskMode(settings.mode),
            fixed_risk=None if settings.fixed_risk is None else Decimal(settings.fixed_risk),
            risk_ratio=None if settings.risk_ratio is None else Decimal(settings.risk_ratio),
            max_contracts=settings.max_contracts,
        )
    except ArithmeticError, ValueError, RiskInputError:
        raise _fail("RISK_CONFIGURATION_INVALID", "the risk settings are not valid") from None


def _simulation(policy: SimulationBody) -> SimulationPolicy:
    try:
        return SimulationPolicy(
            rules_version=policy.rules_version,
            same_bar=SameBarPolicy(policy.same_bar),
            slippage=SlippagePolicy(
                mode=SlippageMode(policy.slippage_mode),
                points=None if policy.slippage_points is None else Decimal(policy.slippage_points),
            ),
            fees=FeePolicy(
                mode=FeeMode(policy.fee_mode),
                per_unit=None if policy.fee_per_unit is None else Decimal(policy.fee_per_unit),
            ),
        )
    except InvalidOperation, ValueError, SimulationPolicyError:
        raise _fail("SIMULATION_INVALID", "the simulation settings are not valid") from None
