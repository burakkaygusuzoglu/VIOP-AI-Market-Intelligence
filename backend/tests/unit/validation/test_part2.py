"""Strategy validation Part 2: sequence risk, honesty diagnostics, causal regime
evidence, compatibility, scorecard explanations, documents and request safety.

Every value is TEST_FIXTURE data, derived by hand where a literal is asserted.
"""

from __future__ import annotations

import json
from dataclasses import fields, replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import pytest
from pydantic import ValidationError as SchemaError

from app.api.schemas.validation import CreateValidationBody, SegmentModel, ValidationDocumentModel
from app.application.validation.document import to_document
from app.domain.common.enums import Direction, Timeframe
from app.domain.shadow.decision import (
    JournalEntryKind,
    OperationalKind,
    ShadowDecision,
    ShadowOutcome,
)
from app.domain.shadow.outcome import LevelEvent, OutcomeState
from app.domain.structure.regime import MarketRegime
from app.domain.validation.comparison import (
    ComparisonOutcome,
    ComparisonSubject,
    compatibility,
    tally_shadow,
)
from app.domain.validation.metrics import SampleRules, segment_metrics
from app.domain.validation.monte_carlo import (
    MAX_SIMULATIONS,
    MONTE_CARLO_STATEMENT,
    MonteCarloConfig,
    MonteCarloReport,
    SequenceMethod,
    sequence_risk,
)
from app.domain.validation.regime_evidence import DecisionRegime, regime_from_value
from app.domain.validation.scorecard import Dimension, DimensionStatus, build_scorecard
from tests.unit.validation.support import D, at, trades
from tests.unit.validation.test_robustness import development, shadow_entry

pytestmark = pytest.mark.unit

RESULTS = tuple(D(x) for x in ("10", "-5", "-5", "20", "-10", "5", "-15", "30", "-5", "10"))


def mc(
    seed: int = 7, method: SequenceMethod = SequenceMethod.RESHUFFLE, n: int = 500
) -> MonteCarloConfig:
    return MonteCarloConfig(seed=seed, simulations=n, method=method)


class TestMonteCarlo:
    def test_the_same_seed_gives_byte_identical_output(self) -> None:
        first = sequence_risk(RESULTS, mc())
        second = sequence_risk(RESULTS, mc())

        assert first == second
        assert repr(first) == repr(second)

    def test_a_different_seed_can_change_the_sampled_ordering(self) -> None:
        a = sequence_risk(RESULTS, mc(seed=1, method=SequenceMethod.BOOTSTRAP))
        b = sequence_risk(RESULTS, mc(seed=2, method=SequenceMethod.BOOTSTRAP))

        assert a.terminal != b.terminal or a.max_drawdown != b.max_drawdown

    def test_the_trades_and_their_values_are_untouched(self) -> None:
        source = list(RESULTS)
        report = sequence_risk(source, mc())

        assert source == list(RESULTS)
        assert report.observed_terminal == sum(RESULTS, D("0")) == D("35")

    def test_reshuffling_cannot_change_a_sum(self) -> None:
        report = sequence_risk(RESULTS, mc())

        assert report.terminal_invariant
        assert report.terminal is not None
        assert (
            report.terminal.p05 == report.terminal.p95 == report.terminal.adverse_extreme == D("35")
        )

    def test_drawdown_distribution_is_ordered_and_bounded(self) -> None:
        report = sequence_risk(RESULTS, mc())
        dd = report.max_drawdown
        assert dd is not None

        assert D("0") <= dd.p05 <= dd.p25 <= dd.p50 <= dd.p75 <= dd.p95 <= dd.adverse_extreme
        # no ordering can lose more than every loss together (5+5+10+15+5)
        assert dd.adverse_extreme <= D("40")
        assert report.drawdown_at_or_below_observed is not None

    @pytest.mark.parametrize(
        ("results", "reason"),
        [((), "no completed trades"), ((D("10"),), "single trade")],
    )
    def test_zero_or_one_trade_simulates_nothing(
        self, results: tuple[Decimal, ...], reason: str
    ) -> None:
        report = sequence_risk(results, mc())

        assert report.max_drawdown is None and report.terminal is None
        assert reason in (report.reason or "")

    def test_all_winning_trades_have_no_drawdown_in_any_order(self) -> None:
        report = sequence_risk((D("1"), D("2"), D("3")), mc())

        assert report.max_drawdown is not None and report.max_drawdown.adverse_extreme == D("0")
        assert report.max_loss_streak is not None and report.max_loss_streak.adverse_extreme == D(
            "0"
        )

    def test_all_losing_trades_lose_everything_in_every_order(self) -> None:
        report = sequence_risk((D("-1"), D("-2"), D("-3")), mc())

        assert report.max_drawdown is not None
        assert report.max_drawdown.p05 == report.max_drawdown.adverse_extreme == D("6")
        assert report.max_loss_streak is not None and report.max_loss_streak.p50 == D("3")

    def test_a_small_sample_is_labelled_insufficient(self) -> None:
        assert sequence_risk(RESULTS, mc()).sufficiency.value == "INSUFFICIENT_SAMPLE"

    @pytest.mark.parametrize(
        "kwargs",
        [
            {"simulations": 99},
            {"simulations": MAX_SIMULATIONS + 1},
            {"seed": -1},
            {"seed": True},
        ],
    )
    def test_configuration_is_bounded_and_explicit(self, kwargs: dict[str, Any]) -> None:
        values: dict[str, Any] = {
            "seed": 1,
            "simulations": 500,
            "method": SequenceMethod.RESHUFFLE,
        } | kwargs
        with pytest.raises(ValueError):
            MonteCarloConfig(**values)

    def test_no_best_simulation_is_reported_and_the_disclaimer_stays(self) -> None:
        names = {f.name for f in fields(MonteCarloReport)}

        assert not names & {"best", "best_seed", "best_simulation", "most_favourable", "optimal"}
        report = sequence_risk(RESULTS, mc())
        assert report.statement == MONTE_CARLO_STATEMENT
        assert "not a price forecast" in report.statement
        assert "exchangeable" in report.statement


class TestUncertaintyHonesty:
    def test_alternating_results_are_flagged_as_serially_dependent(self) -> None:
        m = segment_metrics(trades(*(["10", "-10"] * 20)))

        assert m.lag1_autocorrelation.value is not None
        assert m.lag1_autocorrelation.value < D("-0.9")
        assert "SERIAL_DEPENDENCE_SUSPECTED" in m.expectancy_interval.caveats
        assert m.expectancy_interval.available  # supplemented, never removed

    def test_heavy_tails_are_flagged(self) -> None:
        m = segment_metrics(trades(*(["1"] * 38 + ["500", "-500"])))

        assert m.excess_kurtosis.value is not None and m.excess_kurtosis.value > 3
        assert "HEAVY_TAILS" in m.expectancy_interval.caveats

    def test_the_median_resists_one_extreme_trade(self) -> None:
        m = segment_metrics(trades("1", "1", "1", "1000"))

        assert m.median_result.value == D("1")
        assert m.expectancy.value == D("250.7500")

    def test_diagnostics_need_the_sample_minimum(self) -> None:
        m = segment_metrics(trades("1", "-1", "2"))

        assert m.lag1_autocorrelation.value is None and m.lag1_autocorrelation.reason
        assert m.excess_kurtosis.value is None

    def test_the_thresholds_are_labelled_policy_not_truth(self) -> None:
        rules = SampleRules()

        assert rules.policy == "RESEARCH_POLICY_DEFAULTS"
        assert (rules.minimum_trades, rules.adequate_trades, rules.minimum_group_trades) == (
            30,
            100,
            20,
        )


DECIDED = datetime(2026, 3, 2, 10, 0, tzinfo=UTC)


def regime(**changes: object) -> DecisionRegime:
    values: dict[str, object] = {
        "run_id": "BR-" + "0" * 24,
        "decision_sequence": 3,
        "position_id": "BP-1",
        "decided_at": DECIDED,
        "timeframe": Timeframe.H1,
        "regime": MarketRegime.RANGE,
        "reason": "classified from 50 confirmed 1H candles",
        "inputs_through": DECIDED,
        "candle_count": 50,
        "dataset_id": "RD-" + "0" * 32,
    }
    values.update(changes)
    return DecisionRegime(**values)  # type: ignore[arg-type]


class TestCausalRegimeEvidence:
    def test_a_regime_cannot_read_a_candle_after_its_decision(self) -> None:
        with pytest.raises(ValueError, match="had not closed"):
            regime(inputs_through=DECIDED + timedelta(minutes=5))

    def test_inputs_are_stated_exactly_when_candles_were_read(self) -> None:
        with pytest.raises(ValueError):
            regime(candle_count=0)
        with pytest.raises(ValueError):
            regime(inputs_through=None)
        unknown = regime(
            regime=None, candle_count=0, inputs_through=None, reason="no candle closed"
        )
        assert unknown.regime is None

    def test_an_unknown_regime_must_say_why(self) -> None:
        with pytest.raises(ValueError):
            regime(regime=None, reason=" ")

    def test_labels_round_trip_and_unknown_stays_unknown(self) -> None:
        assert regime_from_value("RANGE") is MarketRegime.RANGE
        assert regime_from_value(None) is None


def subject(**changes: object) -> ComparisonSubject:
    values: dict[str, object] = {
        "dataset_id": "RD-a",
        "instrument": "TEST_FIXTURE_FUT",
        "strategy_id": "ema-crossover-atr",
        "strategy_version": "1.0.0",
        "strategy_parameters": {"fast_period": "9"},
        "driver": "5M",
        "start": at(0),
        "end": at(10),
    }
    values.update(changes)
    return ComparisonSubject(**values)  # type: ignore[arg-type]


class TestCompatibility:
    def test_identical_subjects_are_compatible(self) -> None:
        assert compatibility(subject(), subject()) == ()

    @pytest.mark.parametrize(
        ("changes", "code"),
        [
            ({"dataset_id": "RD-b"}, "DATASET_MISMATCH"),
            ({"instrument": "TEST_FIXTURE_OTHER"}, "INSTRUMENT_MISMATCH"),
            ({"strategy_version": "2.0.0"}, "STRATEGY_VERSION_MISMATCH"),
            ({"strategy_parameters": {"fast_period": "8"}}, "CONFIGURATION_MISMATCH"),
            ({"driver": "15M"}, "DRIVER_MISMATCH"),
            ({"end": at(11)}, "COVERAGE_MISMATCH"),
            ({"start": None, "end": None}, "NO_SHADOW_COVERAGE"),
        ],
    )
    def test_every_mismatch_is_named(self, changes: dict[str, Any], code: str) -> None:
        reasons = compatibility(subject(), subject(**changes))

        assert any(r.startswith(code) for r in reasons), reasons

    def test_same_symbol_text_alone_is_not_enough(self) -> None:
        assert compatibility(subject(), subject(dataset_id="RD-other")) != ()

    def test_an_outcome_is_either_available_or_explained(self) -> None:
        with pytest.raises(ValueError):
            ComparisonOutcome(available=True, reasons=("x",))
        with pytest.raises(ValueError):
            ComparisonOutcome(available=False, reasons=())

    def test_gaps_ambiguity_and_unavailability_stay_visible(self) -> None:
        gap = ShadowDecision(
            kind=JournalEntryKind.OPERATIONAL,
            sequence=9,
            decision_key="g",
            market_boundary=None,
            recorded_at=DECIDED,
            operational=OperationalKind.DATA_GAP,
        )
        tally = tally_shadow(
            [
                shadow_entry(1, outcome, key=k, direction=Direction.LONG)
                for k, outcome in (("a", _intent()), ("b", _intent()))
            ]
            + [gap],
            [
                development("a", 1, LevelEvent.BOTH_LEVELS_TOUCHED_SAME_BAR),
                replace(
                    development("b", 1, LevelEvent.NONE_REACHED),
                    development=replace(
                        development("b", 1, LevelEvent.NONE_REACHED).development,
                        state=OutcomeState.UNAVAILABLE,
                        unresolved_reason="a gap",
                    ),
                ),
            ],
        )

        assert tally.gaps == 1
        assert dict(tally.level_touches) == {
            "OBSERVED:BOTH_LEVELS_TOUCHED_SAME_BAR": 1,
            "UNAVAILABLE:NONE_REACHED": 1,
        }
        assert all("PROFIT" not in k and "LOSS" not in k for k in dict(tally.level_touches))


def _intent() -> ShadowOutcome:
    return ShadowOutcome.ENTRY_INTENT


class TestScorecardExplains:
    def test_every_status_carries_rule_thresholds_evidence_and_missing(self) -> None:
        card = build_scorecard(
            development=segment_metrics(trades(*(["10"] * 40))),
            holdout=segment_metrics(trades(*(["3", "-1"] * 20))),
        )

        for evidence in card.dimensions:
            assert evidence.rule and evidence.reasons
            assert evidence.evidence or evidence.missing
        perf = card.of(Dimension.PERFORMANCE)
        assert ("minimum_trades", "30") in perf.thresholds
        assert ("policy", "RESEARCH_POLICY_DEFAULTS") in perf.thresholds
        regimes = card.of(Dimension.REGIME_STABILITY)
        assert regimes.status is DimensionStatus.INSUFFICIENT_EVIDENCE
        assert "decision_time_regimes" in regimes.missing

    def test_strong_is_never_profitability(self) -> None:
        card = build_scorecard(development=segment_metrics([]), holdout=segment_metrics([]))

        assert "not profitable" in card.statement and "not recommended" in card.statement
        text = json.dumps(to_document_like(card))
        for word in ("BUY", "SELL", "TRADE NOW", "likely profitable", "HIGH CONFIDENCE"):
            assert word not in text


def to_document_like(card: object) -> object:
    from app.application.validation.document import _plain

    return _plain(card)


class TestDocumentsAndSchemas:
    def test_time_in_market_is_never_called_exposure(self) -> None:
        names = set(SegmentModel.model_fields)

        assert "time_in_market" in names
        assert not any("exposure" in name for name in names)

    def test_a_request_cannot_carry_thresholds_code_or_unknown_fields(self) -> None:
        base: dict[str, Any] = {
            "dataset_id": "RD-" + "a" * 32,
            "driver_timeframe": "5M",
            "strategy_id": "ema-crossover-atr",
            "strategy_version": "1.0.0",
            "account": {"equity": "100000"},
            "risk": {"mode": "FIXED", "fixed_risk": "1000"},
            "partitions": {
                "development": {"start": "2026-03-02T09:00:00Z", "end": "2026-03-03T09:00:00Z"},
                "holdout": {"start": "2026-03-03T09:00:00Z", "end": "2026-03-04T09:00:00Z"},
            },
        }
        CreateValidationBody.model_validate(base)
        extras: tuple[dict[str, Any], ...] = (
            {"rules": {"minimum_trades": 1}},
            {"minimum_trades": 1},
            {"scorecard_rules": {}},
            {"strategy_code": "import os"},
        )
        for extra in extras:
            with pytest.raises(SchemaError):
                CreateValidationBody.model_validate(base | extra)
        with pytest.raises(SchemaError):
            CreateValidationBody.model_validate(
                base | {"monte_carlo": {"seed": 1, "simulations": 50_000, "method": "RESHUFFLE"}}
            )
        with pytest.raises(SchemaError):
            CreateValidationBody.model_validate(base | {"shadow_run_id": "../../etc/passwd"})
        naive = dict(
            base,
            partitions={
                **base["partitions"],
                "holdout": {"start": "2026-03-03T09:00:00", "end": "2026-03-04T09:00:00Z"},
            },
        )
        with pytest.raises(SchemaError):
            CreateValidationBody.model_validate(naive)

    def test_documents_are_deterministic_json_matching_the_schema(self) -> None:
        from app.domain.validation.partition import PartitionPlan, Window
        from app.domain.validation.regime import regime_report
        from app.domain.validation.result import Provenance, ValidationResult

        holdout = segment_metrics(trades("10", "-5"))
        plan = PartitionPlan(development=Window(at(0), at(10)), holdout=Window(at(10), at(20)))
        result = ValidationResult(
            provenance=Provenance(
                dataset_id="RD-a",
                dataset_provenance="USER_SUPPLIED_STORED_HISTORICAL_DATASET",
                symbol="TEST_FIXTURE_FUT",
                driver="5M",
                data_start=at(0),
                data_end=at(20),
                strategy_id="ema-crossover-atr",
                strategy_version="1.0.0",
                strategy_parameters={},
                simulation={},
                risk={},
                plan=plan,
                walk_forward=None,
                run_fingerprints={"DEV": "BC-x"},
                run_ids={"DEV": "BR-x"},
                financial_metadata={"multiplier_source": "test fixture"},
                evaluated_at=at(30),
                runner_version="backtest-runner/v1",
            ),
            in_sample=holdout,
            out_of_sample=holdout,
            validation=None,
            straddling=0,
            walk_forward=None,
            shadow=None,
            regimes=regime_report([]),
            development_regimes=regime_report([]),
            decision_regimes=(regime(),),
            regime_timeframe="1H",
            regime_unavailable=None,
            monte_carlo=sequence_risk(holdout.results, mc()),
            sample_rules=SampleRules(),
            concentration=(),
            costs=None,
            parameters=None,
            scorecard=build_scorecard(development=holdout, holdout=holdout),
        )

        first, second = to_document(result), to_document(result)

        assert json.dumps(first, sort_keys=True) == json.dumps(second, sort_keys=True)
        model = ValidationDocumentModel.model_validate(first)
        assert model.monte_carlo is not None and model.monte_carlo.config.seed == 7
        assert model.decision_regimes[0].inputs_through == DECIDED.isoformat()
