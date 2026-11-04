"""Regimes, concentration, costs, parameters, Shadow comparison, scorecard.

Items I (unit), K, L, M, N, O, Q of the workstream brief.
"""

from __future__ import annotations

from dataclasses import fields
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.domain.backtest.run import DecisionOutcome, DecisionRecord
from app.domain.common.enums import Direction
from app.domain.shadow.decision import (
    JournalEntryKind,
    ShadowDecision,
    ShadowEvidence,
    ShadowOutcome,
)
from app.domain.shadow.outcome import (
    LevelEvent,
    OutcomeState,
    PriceDevelopment,
    ShadowOutcomeRecord,
)
from app.domain.structure.regime import MarketRegime
from app.domain.validation.comparison import (
    REALIZED_RESULT_NOT_COMPARABLE,
    Comparison,
    compare,
    tally_backtest,
    tally_shadow,
)
from app.domain.validation.metrics import segment_metrics
from app.domain.validation.partition import PartitionPlan, SelectionSample, Window
from app.domain.validation.regime import UNTAGGED, regime_report
from app.domain.validation.robustness import (
    CostScenarioResult,
    ParameterSpec,
    SensitivityRow,
    VariantRole,
    concentration,
    cost_sensitivity,
    parameter_sensitivity,
)
from app.domain.validation.scorecard import Dimension, DimensionStatus, build_scorecard
from tests.unit.validation.support import D, at, trade, trades

pytestmark = pytest.mark.unit


class TestKLRegimes:
    def test_slices_add_up_to_the_total_including_untagged(self) -> None:
        sample = (
            [trade(i, "10", regime=MarketRegime.RANGE) for i in range(1, 6)]
            + [trade(i, "-5", regime=MarketRegime.STRONG_UPTREND) for i in range(6, 9)]
            + [trade(i, "1") for i in range(9, 11)]
        )

        report = regime_report(sample)

        assert report.total_trades == 10
        assert sum(s.metrics.trade_count for s in report.slices) == 10
        assert report.tagged_trades == 8
        assert {s.regime for s in report.slices} == {"RANGE", "STRONG_UPTREND", UNTAGGED}
        assert all(not s.sufficient for s in report.slices)  # each below 20 trades

    def test_a_result_earned_in_one_small_regime_is_marked_concentrated(self) -> None:
        sample = [trade(i, "100", regime=MarketRegime.BREAKOUT) for i in range(1, 4)] + [
            trade(i, "0", regime=MarketRegime.RANGE) for i in range(4, 21)
        ]

        report = regime_report(sample)

        assert report.concentration_evaluated
        assert report.concentrated_in == "BREAKOUT"  # all of the result, 15% of trades

    def test_a_losing_total_has_no_concentration_answer(self) -> None:
        report = regime_report([trade(1, "-10", regime=MarketRegime.RANGE)])

        assert not report.concentration_evaluated
        assert report.concentrated_in is None


class TestMNConcentration:
    def test_top_winner_shares_by_hand(self) -> None:
        # winners 60, 30, 10 (=100); losers -20; total 80
        m = segment_metrics(trades("60", "-20", "30", "10"))
        one, top = concentration(m, tops=(1, 3))

        assert one.winners_share.value == D("60.0000")
        assert one.total_without.value == D("20")
        assert one.sign_changes is False
        assert top.total_without.value == D("-20")
        assert top.sign_changes is True

    def test_the_diagnostic_mutates_nothing(self) -> None:
        sample = trades("60", "-20", "30")
        m = segment_metrics(sample)
        results_before = m.results

        concentration(m, tops=(1,))

        assert m.results == results_before
        assert segment_metrics(sample) == m

    def test_no_winners_means_no_share(self) -> None:
        (point,) = concentration(segment_metrics(trades("-5")), tops=(1,))

        assert point.winners_share.value is None and point.winners_share.reason


class TestICostSensitivity:
    def test_costs_reduce_and_a_flip_is_reported(self) -> None:
        base = CostScenarioResult(
            "BASELINE", {"slippage_points": "none"}, segment_metrics(trades("10", "-4"))
        )
        worse = CostScenarioResult(
            "SLIPPAGE_HIGH", {"slippage_points": "2"}, segment_metrics(trades("6", "-8"))
        )

        result = cost_sensitivity(base, [worse])

        assert dict(result.expectancy_change)["SLIPPAGE_HIGH"].value == D("-4.0000")
        assert dict(result.survives)["SLIPPAGE_HIGH"] is False

    def test_scenario_names_are_distinct(self) -> None:
        base = CostScenarioResult("BASELINE", {}, segment_metrics([]))
        with pytest.raises(ValueError):
            cost_sensitivity(base, [CostScenarioResult("BASELINE", {}, segment_metrics([]))])


PLAN = PartitionPlan(development=Window(at(0), at(20)), holdout=Window(at(20), at(40)))


def sealed(*amounts: str) -> SelectionSample:
    return SelectionSample(tuple(trades(*amounts)), PLAN.sealed_from, PLAN.development)


SPECS = (
    ParameterSpec("fast_period", "9", "8", "10"),
    ParameterSpec("atr_stop_multiple", "1.5", "1.4", "1.6"),
)


def rows(*samples: SelectionSample) -> list[SensitivityRow]:
    shape = [(None, VariantRole.BASE, None)] + [
        (s.name, role, value)
        for s in SPECS
        for role, value in ((VariantRole.LOWER, s.lower), (VariantRole.UPPER, s.upper))
    ]
    return [
        SensitivityRow(p, r, v, sample) for (p, r, v), sample in zip(shape, samples, strict=True)
    ]


class TestOParameterSensitivity:
    def test_the_report_keeps_specification_order_and_names_no_winner(self) -> None:
        result = parameter_sensitivity(
            SPECS,
            rows(sealed("10"), sealed("100"), sealed("-5"), sealed("1"), sealed("50")),
        )

        assert [(r.row.parameter, r.row.role) for r in result.rows] == [
            (None, VariantRole.BASE),
            ("fast_period", VariantRole.LOWER),
            ("fast_period", VariantRole.UPPER),
            ("atr_stop_multiple", VariantRole.LOWER),
            ("atr_stop_multiple", VariantRole.UPPER),
        ]
        names = {f.name for f in fields(result)}
        assert not names & {"best", "winner", "selected", "optimal", "ranking"}
        assert result.any_sign_flip is True  # the -5 neighbour

    def test_a_grid_or_a_reordered_set_is_refused(self) -> None:
        good = rows(sealed("1"), sealed("1"), sealed("1"), sealed("1"), sealed("1"))
        with pytest.raises(ValueError, match="specification order"):
            parameter_sensitivity(SPECS, [good[0], good[2], good[1], good[3], good[4]])
        with pytest.raises(ValueError, match="specification order"):
            parameter_sensitivity(SPECS, [*good, good[1]])

    def test_too_many_parameters_are_refused(self) -> None:
        with pytest.raises(ValueError):
            parameter_sensitivity(
                tuple(ParameterSpec(f"p{i}", "1", "0", "2") for i in range(5)), []
            )

    def test_a_neighbour_must_differ_from_its_base(self) -> None:
        with pytest.raises(ValueError):
            ParameterSpec("fast_period", "9", "9", "10")


BOUNDARY = datetime(2026, 3, 2, 10, 0, tzinfo=UTC)

WIDE = PartitionPlan(development=Window(at(0), at(100)), holdout=Window(at(100), at(200)))
"""Room for a sufficient development sample of one trade per hour."""


def shadow_entry(
    sequence: int,
    outcome: ShadowOutcome,
    *,
    key: str,
    direction: Direction | None = None,
    regime: str | None = None,
    supersedes: str | None = None,
) -> ShadowDecision:
    return ShadowDecision(
        kind=JournalEntryKind.DECISION,
        sequence=sequence,
        decision_key=key,
        market_boundary=BOUNDARY,
        recorded_at=BOUNDARY,
        outcome=outcome,
        direction=direction,
        evidence=ShadowEvidence(
            provenance="SIMULATED_HISTORICAL_STREAM",
            market_currency="HISTORICAL",
            connection="CONNECTED",
            bars_available=50,
            regime=regime,
        ),
        supersedes=supersedes,
    )


def development(key: str, sequence: int, event: LevelEvent) -> ShadowOutcomeRecord:
    return ShadowOutcomeRecord(
        run_id="SR-" + "0" * 24,
        decision_key=key,
        sequence=sequence,
        outcome_key=f"{key}-{sequence}".ljust(64, "0")[:64],
        recorded_at=BOUNDARY,
        decision_boundary=BOUNDARY,
        direction=Direction.LONG,
        development=PriceDevelopment(state=OutcomeState.OBSERVED, event=event),
    )


class TestQBacktestVersusShadow:
    def test_only_compatible_observations_are_compared(self) -> None:
        backtest = tally_backtest(
            [
                DecisionRecord(1, BOUNDARY, DecisionOutcome.NO_SIGNAL, "none", 30),
                DecisionRecord(
                    2,
                    BOUNDARY,
                    DecisionOutcome.ENTERED,
                    "cross",
                    31,
                    position_id="BP-1",
                    direction="LONG",
                ),
                DecisionRecord(
                    3, BOUNDARY, DecisionOutcome.REFUSED_BY_RISK, "cross", 32, direction="SHORT"
                ),
                DecisionRecord(4, BOUNDARY, DecisionOutcome.WAIT, "warm", 33),
            ]
        )
        shadow = tally_shadow(
            [
                shadow_entry(
                    1, ShadowOutcome.ENTRY_INTENT, key="a", direction=Direction.LONG, regime="RANGE"
                ),
                shadow_entry(2, ShadowOutcome.NO_SIGNAL, key="b"),
                shadow_entry(3, ShadowOutcome.UNAVAILABLE, key="c"),
                shadow_entry(4, ShadowOutcome.NO_SIGNAL, key="d", supersedes="b"),
            ],
            [
                development("a", 1, LevelEvent.NONE_REACHED),
                development("a", 2, LevelEvent.TARGET_LEVEL_TOUCHED),
            ],
        )

        result = compare(backtest, shadow)

        assert result.proposal_rate == (D("50.0000"), D("33.3333"))  # 2/4, 1/3 (b superseded)
        assert result.long_share == (D("50.0000"), D("100.0000"))
        assert result.shadow_unavailable_rate == D("33.3333")
        assert shadow.regimes == (("RANGE", 1),)
        assert shadow.level_touches == (("OBSERVED:TARGET_LEVEL_TOUCHED", 1),)  # latest only

    def test_a_touch_is_never_a_fill_or_a_result(self) -> None:
        names = {f.name for f in fields(Comparison)}

        assert not names & {"pnl", "profit", "realized_pnl", "fills", "win_rate", "expectancy"}
        assert (
            Comparison.__dataclass_fields__["realized_result"].default
            == REALIZED_RESULT_NOT_COMPARABLE
        )
        assert "not fills" in REALIZED_RESULT_NOT_COMPARABLE


class TestScorecard:
    def test_no_composite_score_and_every_dimension_present(self) -> None:
        card = build_scorecard(development=segment_metrics([]), holdout=segment_metrics([]))

        assert [e.dimension for e in card.dimensions] == list(Dimension)
        assert {e.status for e in card.dimensions} == {DimensionStatus.INSUFFICIENT_EVIDENCE}
        names = {f.name for f in fields(card)}
        assert not names & {"score", "total", "overall", "composite", "profitability"}
        assert "not a permission to trade" in card.statement

    def test_a_good_development_with_a_losing_holdout_is_weak_generalisation(self) -> None:
        card = build_scorecard(
            development=segment_metrics(trades(*(["10"] * 40))),
            holdout=segment_metrics(trades(*(["-1"] * 40))),
        )

        assert card.of(Dimension.GENERALIZATION).status is DimensionStatus.WEAK
        assert card.of(Dimension.PERFORMANCE).status is DimensionStatus.WEAK
        assert card.of(Dimension.RISK).status is DimensionStatus.WEAK
        assert card.of(Dimension.SAMPLE_QUALITY).status is DimensionStatus.ACCEPTABLE

    def test_a_strong_holdout_still_shows_unrun_dimensions_as_insufficient(self) -> None:
        holdout = segment_metrics(trades(*(["10", "-2"] * 60)))
        card = build_scorecard(development=holdout, holdout=holdout)

        assert card.of(Dimension.PERFORMANCE).status is DimensionStatus.STRONG
        assert card.of(Dimension.SAMPLE_QUALITY).status is DimensionStatus.STRONG
        for unrun in (
            Dimension.ROBUSTNESS,
            Dimension.COST_SENSITIVITY,
            Dimension.REGIME_STABILITY,
            Dimension.GENERALIZATION,
        ):
            assert card.of(unrun).status is DimensionStatus.INSUFFICIENT_EVIDENCE

    def test_one_trade_never_reads_as_strong(self) -> None:
        one = segment_metrics(trades("1000"))
        card = build_scorecard(development=one, holdout=one)

        assert DimensionStatus.STRONG not in {e.status for e in card.dimensions}

    def test_robustness_and_costs_need_a_sufficient_development_sample(self) -> None:
        """A sensitivity read on a handful of trades is not evidence of robustness:
        the same sample rule that keeps PERFORMANCE and RISK honest on the holdout
        keeps these two honest on development."""
        small = trades(*(["10"] * 17))
        holdout = segment_metrics(small)
        parameters = parameter_sensitivity(
            SPECS, rows(*(SelectionSample(tuple(small), WIDE.sealed_from, WIDE.development),) * 5)
        )
        costs = cost_sensitivity(
            CostScenarioResult("BASELINE", {}, segment_metrics(small)),
            [CostScenarioResult("SLIPPAGE", {}, segment_metrics(trades(*(["9"] * 17))))],
        )

        card = build_scorecard(
            development=segment_metrics(small),
            holdout=holdout,
            parameters=parameters,
            costs=costs,
        )

        for dimension in (Dimension.ROBUSTNESS, Dimension.COST_SENSITIVITY):
            evidence = card.of(dimension)
            assert evidence.status is DimensionStatus.INSUFFICIENT_EVIDENCE, dimension
            assert "development sample is insufficient" in evidence.reasons[0]
            assert evidence.missing == ("sufficient_development_sample",)
            assert ("development_trades", "17") in evidence.evidence

        sufficient = trades(*(["10"] * 40))
        card = build_scorecard(
            development=segment_metrics(sufficient),
            holdout=holdout,
            parameters=parameter_sensitivity(
                SPECS,
                rows(
                    *(SelectionSample(tuple(sufficient), WIDE.sealed_from, WIDE.development),) * 5
                ),
            ),
            costs=cost_sensitivity(
                CostScenarioResult("BASELINE", {}, segment_metrics(sufficient)),
                [CostScenarioResult("SLIPPAGE", {}, segment_metrics(trades(*(["9"] * 40))))],
            ),
        )
        assert card.of(Dimension.ROBUSTNESS).status is DimensionStatus.STRONG
        assert card.of(Dimension.COST_SENSITIVITY).status is DimensionStatus.STRONG

    def test_a_warning_on_a_small_sample_is_kept_but_not_promoted(self) -> None:
        small = trades(*(["10"] * 17))
        costs = cost_sensitivity(
            CostScenarioResult("BASELINE", {}, segment_metrics(small)),
            [CostScenarioResult("FEES", {}, segment_metrics(trades(*(["-1"] * 17))))],
        )

        evidence = build_scorecard(
            development=segment_metrics(small), holdout=segment_metrics(small), costs=costs
        ).of(Dimension.COST_SENSITIVITY)

        assert evidence.status is DimensionStatus.INSUFFICIENT_EVIDENCE
        assert any("not positive under: FEES" in r for r in evidence.reasons)

    def test_rules_are_explicit_and_validated(self) -> None:
        from app.domain.validation.scorecard import ScorecardRules

        with pytest.raises(ValueError):
            ScorecardRules(wf_strong_share=Decimal("0.4"), wf_acceptable_share=Decimal("0.5"))
