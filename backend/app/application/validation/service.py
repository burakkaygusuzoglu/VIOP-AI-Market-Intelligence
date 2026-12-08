"""One strategy validation: explicit segments, run by the existing engines.

## What runs, in what order

Every segment is an ordinary Phase 12 backtest run - the same runner, the
same paper engine, the same risk engine, the same verified-metadata
requirement - persisted like any other run and identified by a deterministic
attempt key, so repeating a validation repeats nothing and returns the same
runs.

1. ``DEVELOPMENT`` with the base configuration.
2. Each stated cost scenario, over development only.
3. Each stated parameter neighbour, over development only. These two read a
   :class:`SelectionSample`, which cannot hold a holdout trade.
4. ``VALIDATION``, when the plan has one.
5. Each walk-forward window's development and evaluation, when configured.
6. ``HOLDOUT``, last, once, with the base configuration fixed in step 1.
7. A reference run over the Shadow window, when Shadow entries are supplied.

Nothing between these steps chooses anything: there is no "best" variant to
carry forward, so the holdout is evaluated with exactly the configuration the
request named.

## What it refuses

A request that would need more than :data:`MAX_RUNS` backtest runs; a
strategy whose parameters are not perturbable; any engine refusal, which is
passed on with its own code - most importantly ``PRODUCT_METADATA_UNAVAILABLE``
when no verified contract metadata is composed, which is the state of this
deployment. There is no fallback that prices trades without verified
metadata, and no partial result.

## Regime tags

Development and holdout entries are tagged with the regime of their
decision by :class:`RegimeTagger` - the existing analysis over candles closed
by the decision, appended once to an append-only journal. Without a tagger,
or when the dataset lacks the regime timeframe, every trade is ``UNTAGGED``
and the result states why; regime stability is then insufficient evidence.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field, replace
from datetime import timedelta
from typing import Protocol

from app.application.backtest.ports import StoredRun
from app.application.backtest.service import BacktestServiceError, RunRequest
from app.application.performance.ports import OutcomeFilters, PerformanceSource
from app.application.ports.system import ClockPort
from app.application.validation.document import to_document
from app.application.validation.ports import (
    DatasetCandles,
    ShadowJournalReader,
    StoredValidation,
    ValidationConflictError,
    ValidationStore,
    ValidationStoreUnavailableError,
    ValidationSummary,
)
from app.application.validation.regime_tagging import DEFAULT_REGIME_TIMEFRAME, RegimeTagger
from app.application.validation.variants import (
    VariantError,
    require_declared_base,
    variant_of,
)
from app.domain.backtest.policy import StrategyPolicy
from app.domain.backtest.run import RUNNER_RULES_VERSION, RunInterval, RunStatus
from app.domain.common.enums import Timeframe
from app.domain.paper.rules import SimulationPolicy
from app.domain.risk.sizing import AccountState, RiskPolicy
from app.domain.validation.comparison import (
    ComparisonOutcome,
    ComparisonSubject,
    compare,
    compatibility,
    tally_backtest,
    tally_shadow,
)
from app.domain.validation.metrics import (
    RESEARCH_SAMPLE_RULES,
    SampleRules,
    SegmentMetrics,
    segment_metrics,
)
from app.domain.validation.monte_carlo import MonteCarloConfig, sequence_risk
from app.domain.validation.partition import (
    Partition,
    PartitionPlan,
    SelectionSample,
    Window,
    partition_trades,
)
from app.domain.validation.regime import regime_report
from app.domain.validation.regime_evidence import DecisionRegime
from app.domain.validation.result import Provenance, ValidationResult
from app.domain.validation.robustness import (
    MAX_PARAMETERS,
    CostScenarioResult,
    CostSensitivity,
    ParameterSensitivity,
    ParameterSpec,
    SensitivityRow,
    VariantRole,
    concentration,
    cost_sensitivity,
    parameter_sensitivity,
)
from app.domain.validation.scorecard import (
    RESEARCH_SCORECARD_RULES,
    ScorecardRules,
    build_scorecard,
)
from app.domain.validation.trades import ValidationTrade
from app.domain.validation.walk_forward import WalkForwardConfig, walk_forward_report

MAX_SHADOW_ENTRIES = 10_000
"""Journal entries one comparison may read. More is reported as unavailable."""

__all__ = [
    "DATASET_PROVENANCE",
    "MAX_COST_SCENARIOS",
    "MAX_RUNS",
    "MAX_SHADOW_ENTRIES",
    "BacktestRunning",
    "StrategyValidationService",
    "ValidationError",
    "ValidationRequest",
]

MAX_RUNS = 64
MAX_COST_SCENARIOS = 4
DATASET_PROVENANCE = "USER_SUPPLIED_STORED_HISTORICAL_DATASET"
"""Every dataset this build can validate on: uploaded history, stored
immutably (Phase 11). Not exchange data, and never labelled as such."""


class ValidationError(Exception):
    def __init__(self, code: str, detail: str) -> None:
        super().__init__(f"{code}: {detail}")
        self.code = code
        self.detail = detail


class BacktestRunning(Protocol):
    """What validation needs from the Phase 12 runner: to run, nothing else."""

    async def run(self, request: RunRequest) -> StoredRun: ...


class _SegmentRun(Protocol):
    async def __call__(
        self,
        label: str,
        window: Window,
        *,
        strategy: StrategyPolicy | None = None,
        simulation: SimulationPolicy | None = None,
    ) -> tuple[StoredRun, tuple[ValidationTrade, ...]]: ...


@dataclass(frozen=True, slots=True)
class ValidationRequest:
    key: str
    """16-40 letters, digits, '-' or '_'. Derives every run's attempt key."""

    dataset_id: str
    driver: Timeframe
    strategy: StrategyPolicy
    account: AccountState
    risk: RiskPolicy
    simulation: SimulationPolicy
    plan: PartitionPlan
    walk_forward: WalkForwardConfig | None = None
    cost_scenarios: tuple[tuple[str, SimulationPolicy], ...] = ()
    parameters: tuple[ParameterSpec, ...] = ()
    shadow_run_id: str | None = None
    """A persisted shadow run to compare decisions with, when compatible."""

    regime_timeframe: Timeframe | None = None
    """``None`` reads the analysis REGIME role (1D) when the dataset has it."""

    monte_carlo: MonteCarloConfig | None = None
    rules: SampleRules = field(default=RESEARCH_SAMPLE_RULES)
    scorecard_rules: ScorecardRules = field(default=RESEARCH_SCORECARD_RULES)
    rolling_window: int | None = None


class StrategyValidationService:
    def __init__(
        self,
        *,
        runner: BacktestRunning,
        outcomes: Callable[[str], PerformanceSource],
        clock: ClockPort,
        tagger: RegimeTagger | None = None,
        candles: DatasetCandles | None = None,
        shadow: ShadowJournalReader | None = None,
        store: ValidationStore | None = None,
        max_positions: int = 200,
    ) -> None:
        self._runner = runner
        self._outcomes = outcomes
        self._clock = clock
        self._tagger = tagger
        self._candles = candles
        self._shadow_reader = shadow
        self._store = store
        self._max_positions = max_positions

    async def publish(self, request: ValidationRequest) -> StoredValidation:
        """Validate once and publish the result, or return the one published.

        The same key with the same request returns the held result without
        re-running anything; the same key with a different request is a
        conflict. A published result is never edited.
        """
        if self._store is None:
            raise ValidationError("VALIDATION_STORE_NOT_COMPOSED", "nothing can be published here")
        _check(request)
        digest = _digest(request)
        try:
            held = await self._store.find(request.key.strip())
        except ValidationStoreUnavailableError:
            raise ValidationError(
                "VALIDATION_STORE_UNAVAILABLE", "the store is unreachable"
            ) from None
        if held is not None:
            if held.configuration_digest != digest:
                raise ValidationError(
                    "VALIDATION_KEY_REUSED", "this key already published a different validation"
                )
            return held
        result = await self.validate(request)
        document = to_document(result)
        stored = StoredValidation(
            summary=ValidationSummary(
                validation_id=f"VR-{digest}",
                key=request.key.strip(),
                dataset_id=request.dataset_id,
                symbol=result.provenance.symbol,
                strategy_id=result.provenance.strategy_id,
                strategy_version=result.provenance.strategy_version,
                holdout_trades=result.out_of_sample.trade_count,
                created_at=result.provenance.evaluated_at,
            ),
            configuration_digest=digest,
            document=document,
        )
        try:
            return await self._store.save(stored)
        except ValidationConflictError as error:
            raise ValidationError(error.code, error.detail) from None
        except ValidationStoreUnavailableError:
            raise ValidationError(
                "VALIDATION_STORE_UNAVAILABLE", "the store is unreachable"
            ) from None

    async def validate(self, request: ValidationRequest) -> ValidationResult:
        _check(request)
        digest = _digest(request)
        regime_timeframe, regime_unavailable = await self._regime_timeframe(request)
        fingerprints: dict[str, str] = {}
        run_ids: dict[str, str] = {}

        async def run(
            label: str,
            window: Window,
            *,
            strategy: StrategyPolicy | None = None,
            simulation: SimulationPolicy | None = None,
            tag: bool = False,
        ) -> tuple[StoredRun, tuple[ValidationTrade, ...]]:
            stored = await self._run(
                RunRequest(
                    attempt_key=f"VAL{digest}-{label}",
                    dataset_id=request.dataset_id,
                    driver=request.driver,
                    interval=RunInterval(window.start, window.end - timedelta(microseconds=1)),
                    strategy=strategy or request.strategy,
                    account=request.account,
                    risk=request.risk,
                    simulation=simulation or request.simulation,
                )
            )
            fingerprints[label] = stored.configuration
            run_ids[label] = stored.run_id
            regimes: dict[str, DecisionRegime] = {}
            if tag and regime_timeframe is not None and self._tagger is not None:
                regimes = await self._tagger.tag(stored, regime_timeframe)
                tagged.extend(regimes.values())
            return stored, await self._trades(stored.run_id, regimes)

        tagged: list[DecisionRegime] = []
        plan = request.plan
        base_run, development_trades = await run("DEV", plan.development, tag=True)
        development = segment_metrics(
            partition_trades(development_trades, plan).of(Partition.DEVELOPMENT),
            rules=request.rules,
            window=(plan.development.start, plan.development.end),
            rolling_window=request.rolling_window,
        )

        costs = await self._costs(request, run, development)
        parameters = await self._parameters(request, run, development_trades)

        validation = None
        straddling = 0
        if plan.validation is not None:
            _, trades = await run("VALID", plan.validation)
            split = partition_trades(trades, plan)
            straddling += len(split.straddling)
            validation = segment_metrics(
                split.of(Partition.VALIDATION),
                rules=request.rules,
                window=(plan.validation.start, plan.validation.end),
            )

        walk = None
        if request.walk_forward is not None:
            dev_by: dict[int, tuple[ValidationTrade, ...]] = {}
            eval_by: dict[int, tuple[ValidationTrade, ...]] = {}
            for window in request.walk_forward.windows():
                _, dev_by[window.index] = await run(f"WF{window.index:02d}D", window.development)
                _, eval_by[window.index] = await run(f"WF{window.index:02d}E", window.evaluation)
            walk = walk_forward_report(
                request.walk_forward, development=dev_by, evaluation=eval_by, rules=request.rules
            )

        # The holdout, last, with the configuration fixed before any of the above.
        _, holdout_trades = await run("HOLD", plan.holdout, tag=True)
        split = partition_trades(holdout_trades, plan)
        straddling += len(split.straddling) + len(
            partition_trades(development_trades, plan).straddling
        )
        holdout_sample = split.of(Partition.HOLDOUT)
        out_of_sample = segment_metrics(
            holdout_sample,
            rules=request.rules,
            window=(plan.holdout.start, plan.holdout.end),
            rolling_window=request.rolling_window,
        )

        shadow = await self._shadow(request, run)
        regimes = regime_report(holdout_sample, rules=request.rules)
        development_regimes = regime_report(
            partition_trades(development_trades, plan).of(Partition.DEVELOPMENT),
            rules=request.rules,
        )
        monte_carlo = (
            None
            if request.monte_carlo is None
            else sequence_risk(out_of_sample.results, request.monte_carlo, rules=request.rules)
        )
        points = concentration(development, tops=(1, request.scorecard_rules.concentration_top))
        dataset_range = (
            min(w.start for _, w in plan.windows()),
            max(w.end for _, w in plan.windows()),
        )
        provenance = Provenance(
            dataset_id=request.dataset_id,
            dataset_provenance=DATASET_PROVENANCE,
            symbol=base_run.symbol,
            driver=request.driver.value,
            data_start=dataset_range[0],
            data_end=dataset_range[1],
            strategy_id=request.strategy.identifier,
            strategy_version=request.strategy.version,
            strategy_parameters=dict(request.strategy.parameters()),
            simulation=dict(base_run.simulation),
            risk=dict(base_run.risk),
            plan=plan,
            walk_forward=request.walk_forward,
            run_fingerprints=dict(fingerprints),
            run_ids=dict(run_ids),
            financial_metadata=_metadata_facts(base_run),
            evaluated_at=self._clock.now(),
            runner_version=RUNNER_RULES_VERSION,
        )
        return ValidationResult(
            provenance=provenance,
            in_sample=development,
            out_of_sample=out_of_sample,
            validation=validation,
            straddling=straddling,
            walk_forward=walk,
            shadow=shadow,
            regimes=regimes,
            development_regimes=development_regimes,
            decision_regimes=tuple(
                sorted(tagged, key=lambda r: (r.decided_at, r.run_id, r.decision_sequence))
            ),
            regime_timeframe=None if regime_timeframe is None else regime_timeframe.value,
            regime_unavailable=regime_unavailable,
            monte_carlo=monte_carlo,
            sample_rules=request.rules,
            concentration=points,
            costs=costs,
            parameters=parameters,
            scorecard=build_scorecard(
                development=development,
                holdout=out_of_sample,
                walk_forward=walk,
                parameters=parameters,
                concentration=points,
                costs=costs,
                regimes=regimes,
                rules=request.scorecard_rules,
            ),
        )

    # ------------------------------------------------------------------

    async def _run(self, request: RunRequest) -> StoredRun:
        try:
            stored = await self._runner.run(request)
        except BacktestServiceError as error:
            raise ValidationError(error.code, error.detail) from None
        # The runner answers an attempt key it has seen before with the run it
        # already holds - including one that is still PENDING/RUNNING (an
        # earlier validation was interrupted) or FAILED. Such a run has no
        # trades to read, and reading none would publish "zero trades" metrics
        # for a segment that was simply never evaluated.
        if stored.status is not RunStatus.COMPLETED or stored.result is None:
            raise ValidationError(
                "SUB_RUN_NOT_COMPLETED",
                (
                    f"run {stored.run_id} ({stored.attempt_key}) is {stored.status.value}"
                    + (f" - {stored.failure_code}" if stored.failure_code else "")
                    + "; a validation reads completed runs only"
                ),
            )
        return stored

    async def _trades(
        self, run_id: str, regimes: Mapping[str, DecisionRegime]
    ) -> tuple[ValidationTrade, ...]:
        page = await self._outcomes(run_id).outcomes(OutcomeFilters(), limit=self._max_positions)
        return tuple(
            ValidationTrade(
                outcome=record,
                regime=None
                if record.position_id not in regimes
                else regimes[record.position_id].regime,
            )
            for record in page.records
            if record.population.completed
        )

    async def _regime_timeframe(
        self, request: ValidationRequest
    ) -> tuple[Timeframe | None, str | None]:
        if self._tagger is None or self._candles is None:
            return None, "REGIME_EVIDENCE_UNAVAILABLE: no regime source is composed"
        wanted = request.regime_timeframe or DEFAULT_REGIME_TIMEFRAME
        held = await self._candles.timeframes(request.dataset_id)
        if wanted in held:
            return wanted, None
        if request.regime_timeframe is not None:
            raise ValidationError(
                "REGIME_TIMEFRAME_UNAVAILABLE",
                f"the dataset holds no {wanted.value} candles to classify a regime from",
            )
        return None, (
            f"REGIME_EVIDENCE_UNAVAILABLE: the dataset holds no {wanted.value} candles, the "
            "timeframe the analysis reads its regime from"
        )

    async def _costs(
        self, request: ValidationRequest, run: _SegmentRun, development: SegmentMetrics
    ) -> CostSensitivity | None:
        if not request.cost_scenarios:
            return None
        plan = request.plan
        baseline = CostScenarioResult("BASELINE", _facts(request.simulation), development)
        scenarios = []
        for index, (name, simulation) in enumerate(request.cost_scenarios):
            _, trades = await run(f"COST{index}", plan.development, simulation=simulation)
            sample = partition_trades(trades, plan).of(Partition.DEVELOPMENT)
            scenarios.append(
                CostScenarioResult(
                    name, _facts(simulation), segment_metrics(sample, rules=request.rules)
                )
            )
        return cost_sensitivity(baseline, scenarios)

    async def _parameters(
        self,
        request: ValidationRequest,
        run: _SegmentRun,
        development_trades: Sequence[ValidationTrade],
    ) -> ParameterSensitivity | None:
        if not request.parameters:
            return None
        plan = request.plan

        def sealed(trades: Sequence[ValidationTrade]) -> SelectionSample:
            kept = partition_trades(trades, plan).of(Partition.DEVELOPMENT)
            return SelectionSample(kept, plan.sealed_from, plan.development)

        rows = [SensitivityRow(None, VariantRole.BASE, None, sealed(development_trades))]
        for spec in request.parameters:
            try:
                require_declared_base(request.strategy, spec.name, spec.base)
            except VariantError as error:
                raise ValidationError(error.code, error.reason) from None
            for role, value in ((VariantRole.LOWER, spec.lower), (VariantRole.UPPER, spec.upper)):
                try:
                    strategy = variant_of(request.strategy, spec.name, value)
                except VariantError as error:
                    raise ValidationError(error.code, error.reason) from None
                label = f"PAR{_short(spec.name)}{role.value[0]}"
                _, trades = await run(label, plan.development, strategy=strategy)
                rows.append(SensitivityRow(spec.name, role, value, sealed(trades)))
        return parameter_sensitivity(request.parameters, rows, rules=request.rules)

    async def _shadow(
        self, request: ValidationRequest, run: _SegmentRun
    ) -> ComparisonOutcome | None:
        if request.shadow_run_id is None:
            return None
        reader = self._shadow_reader
        if reader is None:
            return _unavailable("SHADOW_JOURNAL_NOT_COMPOSED: no shadow journal can be read here")
        facts = await reader.run(request.shadow_run_id)
        if facts is None:
            return _unavailable("SHADOW_RUN_NOT_FOUND: no such shadow run")
        intended = ComparisonSubject(
            dataset_id=request.dataset_id,
            instrument=facts.instrument,
            strategy_id=request.strategy.identifier,
            strategy_version=request.strategy.version,
            strategy_parameters=dict(request.strategy.parameters()),
            driver=request.driver.value,
            start=facts.first_boundary,
            end=facts.last_boundary,
        )
        shadow_subject = ComparisonSubject(
            dataset_id=facts.dataset_id,
            instrument=facts.instrument,
            strategy_id=facts.strategy_id,
            strategy_version=facts.strategy_version,
            strategy_parameters=dict(facts.strategy_parameters),
            driver=facts.driver.value,
            start=facts.first_boundary,
            end=facts.last_boundary,
        )
        # Everything but the instrument and coverage can be refused before any run.
        early = tuple(
            r
            for r in compatibility(intended, shadow_subject)
            if not r.startswith(("COVERAGE_MISMATCH", "INSTRUMENT_MISMATCH"))
        )
        if early:
            return ComparisonOutcome(available=False, reasons=early)
        assert facts.first_boundary is not None and facts.last_boundary is not None  # noqa: S101
        stored, _ = await run(
            "SHADOWREF",
            Window(facts.first_boundary, facts.last_boundary + timedelta(microseconds=1)),
        )
        if stored.result is None:  # pragma: no cover - a completed run carries its result
            raise ValidationError("RUN_INCOMPLETE", "the reference run has no result")
        backtest_subject = replace(
            intended,
            instrument=stored.symbol,
            start=stored.result.first_boundary,
            end=stored.result.last_boundary,
        )
        reasons = compatibility(backtest_subject, shadow_subject)
        if reasons:
            return ComparisonOutcome(available=False, reasons=reasons)
        entries = await reader.entries(request.shadow_run_id, limit=MAX_SHADOW_ENTRIES)
        outcomes = await reader.outcomes(request.shadow_run_id, limit=MAX_SHADOW_ENTRIES)
        if entries is None or outcomes is None:
            return _unavailable(f"SHADOW_JOURNAL_TOO_LARGE: more than {MAX_SHADOW_ENTRIES} entries")
        return ComparisonOutcome(
            available=True,
            reasons=(),
            comparison=compare(
                tally_backtest(stored.result.decisions), tally_shadow(entries, outcomes)
            ),
        )


# ----------------------------------------------------------------------


def _check(request: ValidationRequest) -> None:
    key = request.key.strip()
    if not 16 <= len(key) <= 40 or not all(c.isalnum() or c in "-_" for c in key):
        raise ValidationError(
            "VALIDATION_KEY_INVALID", "a validation key is 16-40 letters, digits, '-' or '_'"
        )
    if len(request.cost_scenarios) > MAX_COST_SCENARIOS:
        raise ValidationError("TOO_MANY_SCENARIOS", f"at most {MAX_COST_SCENARIOS} cost scenarios")
    names = [name for name, _ in request.cost_scenarios]
    if len(set(names)) != len(names) or "BASELINE" in names:
        raise ValidationError(
            "SCENARIO_NAMES_INVALID", "scenario names are distinct and not BASELINE"
        )
    if len(request.parameters) > MAX_PARAMETERS:
        raise ValidationError("TOO_MANY_PARAMETERS", f"at most {MAX_PARAMETERS} parameters")
    if len({spec.name for spec in request.parameters}) != len(request.parameters):
        raise ValidationError("PARAMETERS_REPEATED", "each parameter is named once")
    walk = 0 if request.walk_forward is None else 2 * len(request.walk_forward.windows())
    runs = (
        2
        + (request.plan.validation is not None)
        + len(request.cost_scenarios)
        + 2 * len(request.parameters)
        + walk
        + (request.shadow_run_id is not None)
    )
    if runs > MAX_RUNS:
        raise ValidationError(
            "RESOURCE_LIMIT", f"this validation needs {runs} backtest runs; at most {MAX_RUNS}"
        )
    if request.walk_forward is not None and request.walk_forward.end > request.plan.sealed_from:
        raise ValidationError(
            "HOLDOUT_SEALED",
            "walk-forward windows must end before the holdout begins; the holdout is "
            "evaluated once, at the end",
        )


def _digest(request: ValidationRequest) -> str:
    """Deterministic: the same request names the same runs."""
    plan = request.plan
    walk = request.walk_forward
    canonical = {
        "key": request.key.strip(),
        "dataset": request.dataset_id,
        "driver": request.driver.value,
        "strategy": [
            request.strategy.identifier,
            request.strategy.version,
            request.strategy.parameters(),
        ],
        "simulation": _facts(request.simulation),
        "account": str(request.account),
        "risk": str(request.risk),
        "plan": [(p.value, w.start.isoformat(), w.end.isoformat()) for p, w in plan.windows()],
        "walk": None
        if walk is None
        else [
            walk.start.isoformat(),
            walk.end.isoformat(),
            str(walk.development),
            str(walk.evaluation),
            str(walk.step),
            walk.anchored,
        ],
        "costs": [(name, _facts(s)) for name, s in request.cost_scenarios],
        "parameters": [(s.name, s.base, s.lower, s.upper) for s in request.parameters],
        "shadow": request.shadow_run_id,
        "regime_timeframe": None
        if request.regime_timeframe is None
        else request.regime_timeframe.value,
        "monte_carlo": None
        if request.monte_carlo is None
        else [
            request.monte_carlo.seed,
            request.monte_carlo.simulations,
            request.monte_carlo.method.value,
        ],
        "rules": [
            request.rules.minimum_trades,
            request.rules.adequate_trades,
            request.rules.minimum_group_trades,
        ],
    }
    # The runner that produces every sub-run. A document made by an earlier
    # runner is a different result and must never answer this request.
    canonical["runner"] = RUNNER_RULES_VERSION
    # Inputs that also change the result, added to the identity **only when they
    # are not the defaults**: a validation published before they were counted
    # was named without them, and a default request must keep that name. (The
    # HTTP route cannot set them, so only programmatic callers ever differ.)
    if request.rolling_window is not None:
        canonical["rolling_window"] = str(request.rolling_window)
    if request.scorecard_rules != RESEARCH_SCORECARD_RULES:
        canonical["scorecard_rules"] = repr(request.scorecard_rules)
    if request.rules.policy != RESEARCH_SAMPLE_RULES.policy:
        canonical["rules_policy"] = request.rules.policy
    text = json.dumps(canonical, sort_keys=True, default=str)
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


def _facts(simulation: SimulationPolicy) -> dict[str, str]:
    return {
        "rules_version": simulation.rules_version,
        "same_bar": simulation.same_bar.value,
        "slippage_mode": simulation.slippage.mode.value,
        "slippage_points": "none"
        if simulation.slippage.points is None
        else format(simulation.slippage.points.normalize(), "f"),
        "fee_mode": simulation.fees.mode.value,
        "fee_per_unit": "none"
        if simulation.fees.per_unit is None
        else format(simulation.fees.per_unit.normalize(), "f"),
    }


def _short(name: str) -> str:
    return "".join(part[0] for part in name.split("_")).upper()


def _unavailable(reason: str) -> ComparisonOutcome:
    return ComparisonOutcome(available=False, reasons=(reason,))


def _metadata_facts(run: StoredRun) -> dict[str, str]:
    """The run snapshot's own words about its contract facts. Never upgraded."""
    snapshot = run.product_snapshot or {}
    contract = snapshot.get("contract") if isinstance(snapshot, Mapping) else None
    facts: dict[str, str] = {}
    if not isinstance(contract, Mapping):
        return {"snapshot": "absent"}
    for name in ("multiplier", "tick_size"):
        fact = contract.get(name)
        if isinstance(fact, Mapping):
            facts[f"{name}_status"] = str(fact.get("status"))
            facts[f"{name}_source"] = str(fact.get("source"))
    facts["contract_name"] = str(contract.get("contract_name"))
    return facts
