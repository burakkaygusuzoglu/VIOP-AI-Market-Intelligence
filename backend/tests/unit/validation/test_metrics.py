"""Segment metrics: reuse of Phase 10, the new formulas, and every edge case.

Items C, D, E, F, G, H of the workstream brief. Expected values are derived
by hand in the comments.
"""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.domain.performance.model import MetricStatus, PnlBasis
from app.domain.validation.metrics import (
    SampleRules,
    SampleSufficiency,
    segment_metrics,
    sufficiency_of,
)
from tests.unit.validation.support import D, at, trade, trades

pytestmark = pytest.mark.unit


class TestCEmptyRun:
    def test_every_metric_says_why_it_is_absent(self) -> None:
        m = segment_metrics([])

        assert m.trade_count == 0
        assert m.sufficiency is SampleSufficiency.INSUFFICIENT_SAMPLE
        for metric in (
            m.total_result,
            m.win_rate,
            m.loss_rate,
            m.average_win,
            m.average_loss,
            m.payoff_ratio,
            m.expectancy,
            m.profit_factor,
            m.best_trade,
            m.worst_trade,
            m.drawdown.max_drawdown,
        ):
            assert metric.status is not MetricStatus.AVAILABLE
            assert metric.value is None and metric.reason
        assert m.drawdown.longest_underwater is None
        assert not m.win_rate_interval.available and m.win_rate_interval.reason
        assert m.losing_streaks == ()
        assert m.results == ()


class TestDOneTrade:
    def test_one_winning_trade_is_not_statistical_strength(self) -> None:
        m = segment_metrics(trades("100"))

        assert m.win_rate.value == D("100.0000")
        assert m.sufficiency is SampleSufficiency.INSUFFICIENT_SAMPLE
        assert not m.win_rate_interval.available
        assert not m.expectancy_interval.available
        assert "below the 30-trade minimum" in (m.expectancy_interval.reason or "")


class TestEAllWinners:
    def test_undefined_ratios_are_unavailable_never_infinite(self) -> None:
        m = segment_metrics(trades("100", "50", "25"))

        assert m.profit_factor.status is MetricStatus.UNAVAILABLE
        assert "no losing" in (m.profit_factor.reason or "")
        assert m.payoff_ratio.status is MetricStatus.UNAVAILABLE
        assert m.average_loss.status is MetricStatus.UNAVAILABLE
        assert m.loss_rate.value == D("0.0000")
        assert m.drawdown.max_drawdown.value == D("0")
        assert m.drawdown.deepest_recovered is None


class TestFAllLosers:
    def test_losses_are_measured_from_the_zero_origin(self) -> None:
        # -100 -50: cumulative -100, -150; from the origin 0 the fall is 150.
        m = segment_metrics(trades("-100", "-50"))

        assert m.profit_factor.value == D("0.0000")  # no gains over 150 of losses
        assert m.payoff_ratio.status is MetricStatus.UNAVAILABLE
        assert m.average_win.status is MetricStatus.UNAVAILABLE
        assert m.win_rate.value == D("0.0000")
        assert m.drawdown.max_drawdown.value == D("150")
        assert m.drawdown.deepest_recovered is False
        assert m.drawdown.longest_underwater_trades == 2
        assert m.losing_streaks == ((2, 1),)


class TestGDrawdownShapes:
    def test_a_rising_curve_has_zero_drawdown_and_no_recovery_question(self) -> None:
        m = segment_metrics(trades("10", "20", "30"))

        assert m.drawdown.max_drawdown.value == D("0")
        assert m.drawdown.longest_underwater_trades == 0
        assert m.drawdown.longest_underwater == timedelta(0)
        assert m.drawdown.deepest_recovered is None
        assert m.drawdown.deepest_recovery is None

    def test_a_recovered_drawdown_reports_its_duration(self) -> None:
        # +100 (h1) -60 (h2) -20 (h3) +100 (h4): peak 100 at h1, trough 20 at h3,
        # regained 120 at h4. Deepest 80; recovery h3 -> h4; underwater h1 -> h4.
        m = segment_metrics(trades("100", "-60", "-20", "100"))

        assert m.drawdown.max_drawdown.value == D("80")
        assert m.drawdown.longest_underwater_trades == 2
        assert m.drawdown.longest_underwater == timedelta(hours=3)
        assert m.drawdown.deepest_recovered is True
        assert m.drawdown.deepest_recovery == timedelta(hours=1)


class TestNewFormulas:
    def test_rates_payoff_extremes_and_streak_distribution(self) -> None:
        # W L L W L B L L L W
        m = segment_metrics(trades("30", "-10", "-10", "50", "-20", "0", "-10", "-10", "-10", "20"))

        assert (m.wins, m.losses, m.breakevens) == (3, 6, 1)
        assert m.loss_rate.value == D("60.0000")  # 6 / 10
        # average win (30+50+20)/3 = 33.3333; average loss 70/6 = 11.6667
        assert m.payoff_ratio.value == D("2.8571")  # 33.3333 / 11.6667
        assert m.best_trade.value == D("50") and m.worst_trade.value == D("-20")
        assert m.total_result.value == D("30")
        # losing runs: [2], [1], (breakeven ends it), [3]
        assert m.losing_streaks == ((1, 1), (2, 1), (3, 1))
        assert m.basis is PnlBasis.REALIZED_GROSS

    def test_worst_rolling_segment_needs_its_window(self) -> None:
        m = segment_metrics(trades("10", "-30", "-20", "40"), rolling_window=2)
        short = segment_metrics(trades("10"), rolling_window=2)

        assert m.worst_rolling_sum.value == D("-50")
        assert short.worst_rolling_sum.status is MetricStatus.UNAVAILABLE
        assert segment_metrics(trades("1")).worst_rolling_sum.status is MetricStatus.UNAVAILABLE

    def test_time_in_market_merges_overlaps_and_needs_a_window(self) -> None:
        # [1h, 3h) and [2h, 4h) merge to 3h held, of a 10h window.
        held = [trade(1, "5", decided=1, closed=3), trade(2, "5", decided=2, closed=4)]
        m = segment_metrics(held, window=(at(0), at(10)))

        assert m.time_in_market.value == D("30.0000")
        assert segment_metrics(held).time_in_market.status is MetricStatus.UNAVAILABLE

    def test_net_basis_when_every_trade_modelled_fees(self) -> None:
        m = segment_metrics([trade(1, "100", fees="10"), trade(2, "-50", fees="10")])

        assert m.basis is PnlBasis.REALIZED_NET
        assert m.total_result.value == D("30")  # 90 + (-60)

    def test_unavailable_by_design_metrics_are_reported_with_reasons(self) -> None:
        m = segment_metrics(trades("1"))
        names = dict(m.not_computed)

        assert {"sharpe_ratio", "sortino_ratio", "annualised_return", "mae", "mfe"} <= set(names)
        assert all(metric.value is None and metric.reason for metric in names.values())

    def test_the_input_is_never_mutated(self) -> None:
        sample = trades("10", "-5")
        before = list(sample)

        segment_metrics(sample)
        assert sample == before


class TestHSampleSufficiency:
    @pytest.mark.parametrize(
        ("count", "expected"),
        [
            (0, SampleSufficiency.INSUFFICIENT_SAMPLE),
            (29, SampleSufficiency.INSUFFICIENT_SAMPLE),
            (30, SampleSufficiency.LIMITED),
            (99, SampleSufficiency.LIMITED),
            (100, SampleSufficiency.ADEQUATE),
        ],
    )
    def test_the_research_thresholds(self, count: int, expected: SampleSufficiency) -> None:
        assert sufficiency_of(count, SampleRules()) is expected

    def test_a_seventy_percent_rate_on_ten_trades_carries_no_interval(self) -> None:
        m = segment_metrics(trades(*(["10"] * 7 + ["-10"] * 3)))

        assert m.win_rate.value == D("70.0000")
        assert m.sufficiency is SampleSufficiency.INSUFFICIENT_SAMPLE
        assert not m.win_rate_interval.available

    def test_the_wilson_interval_matches_a_hand_computation(self) -> None:
        # 50 wins of 100: centre 0.5; half-width
        # 1.96 * sqrt(0.0025 + 0.00009604) / 1.038416 = 0.0961700 -> [40.3830, 59.6170]
        m = segment_metrics(trades(*(["10", "-10"] * 50)))

        assert m.sufficiency is SampleSufficiency.ADEQUATE
        assert m.win_rate_interval.lower == D("40.3830")
        assert m.win_rate_interval.upper == D("59.6170")
        assert "independent" in m.win_rate_interval.assumption

    def test_the_mean_interval_states_its_assumption(self) -> None:
        # +10/-10 alternating, 100 trades: mean 0, sample sd 10.0504, se 1.0050
        m = segment_metrics(trades(*(["10", "-10"] * 50)))

        assert m.expectancy_interval.lower == D("-1.9699")
        assert m.expectancy_interval.upper == D("1.9699")
        assert "not confidence in a strategy" in m.expectancy_interval.assumption

    def test_rules_must_be_ordered(self) -> None:
        with pytest.raises(ValueError):
            SampleRules(minimum_trades=50, adequate_trades=40)
