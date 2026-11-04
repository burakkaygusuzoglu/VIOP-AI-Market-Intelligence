"""Partitions, the sealed holdout and walk-forward windows (items A, B, P)."""

from __future__ import annotations

from datetime import timedelta

import pytest

from app.domain.validation.metrics import segment_metrics
from app.domain.validation.partition import (
    HoldoutViolationError,
    Partition,
    PartitionError,
    PartitionPlan,
    SelectionSample,
    Window,
    partition_trades,
    selection_sample,
)
from app.domain.validation.trades import ValidationTrade
from app.domain.validation.walk_forward import (
    MAX_WINDOWS,
    WalkForwardConfig,
    walk_forward_report,
)
from tests.unit.validation.support import D, at, trade

pytestmark = pytest.mark.unit

PLAN = PartitionPlan(
    development=Window(at(0), at(10)),
    validation=Window(at(10), at(15)),
    holdout=Window(at(15), at(25)),
)


class TestPartitionPlan:
    def test_partitions_are_chronological_and_disjoint(self) -> None:
        with pytest.raises(PartitionError) as caught:
            PartitionPlan(development=Window(at(0), at(10)), holdout=Window(at(9), at(20)))
        assert caught.value.code == "PARTITIONS_OVERLAP"

    def test_a_naive_or_empty_window_is_refused(self) -> None:
        with pytest.raises(PartitionError):
            Window(at(5), at(5))
        with pytest.raises(PartitionError):
            Window(at(0).replace(tzinfo=None), at(1))

    def test_a_trade_belongs_where_it_was_decided_and_closed(self) -> None:
        dev = trade(1, "10", decided=1, closed=2)
        val = trade(2, "10", decided=11, closed=12)
        hold = trade(3, "10", decided=16, closed=17)
        crossing = trade(4, "10", decided=9, closed=16)
        before = trade(5, "10", decided=-5, closed=-4)

        split = partition_trades([dev, val, hold, crossing, before], PLAN)

        assert split.of(Partition.DEVELOPMENT) == (dev,)
        assert split.of(Partition.VALIDATION) == (val,)
        assert split.of(Partition.HOLDOUT) == (hold,)
        assert split.straddling == (crossing,)
        assert split.outside == (before,)


class TestAHoldoutCannotInfluenceDevelopment:
    def test_the_development_result_ignores_the_holdout_entirely(self) -> None:
        development = [trade(i, "10", decided=i, closed=i + 0.5) for i in range(1, 5)]
        quiet = [trade(20, "1", decided=16, closed=17)]
        loud = [trade(20 + i, "-999", decided=16 + i * 0.1, closed=17 + i * 0.1) for i in range(5)]

        with_quiet = segment_metrics(
            partition_trades(development + quiet, PLAN).of(Partition.DEVELOPMENT)
        )
        with_loud = segment_metrics(
            partition_trades(development + loud, PLAN).of(Partition.DEVELOPMENT)
        )

        assert with_quiet == with_loud
        assert with_quiet.total_result.value == D("40")


class TestPSealedSelection:
    def test_a_selection_sample_holds_development_trades_only(self) -> None:
        sample = selection_sample(
            [trade(1, "10", decided=1, closed=2), trade(2, "10", decided=16, closed=17)], PLAN
        )

        assert [t.trade_id for t in sample.trades] == ["PP-000000000000000000000001"]
        assert sample.sealed_from == at(15)

    def test_a_holdout_trade_cannot_enter_a_selection_sample(self) -> None:
        with pytest.raises(HoldoutViolationError) as caught:
            SelectionSample(
                trades=(trade(2, "10", decided=16, closed=17),),
                sealed_from=PLAN.sealed_from,
                window=PLAN.development,
            )
        assert caught.value.code == "HOLDOUT_SEALED"

    def test_a_selection_window_cannot_reach_into_the_holdout(self) -> None:
        with pytest.raises(HoldoutViolationError):
            SelectionSample(trades=(), sealed_from=at(15), window=Window(at(0), at(16)))


CONFIG = WalkForwardConfig(
    start=at(0),
    end=at(30),
    development=timedelta(hours=10),
    evaluation=timedelta(hours=5),
    step=timedelta(hours=5),
)


class TestBWalkForward:
    def test_windows_roll_forward_and_never_overlap_evaluation(self) -> None:
        windows = CONFIG.windows()

        assert len(windows) == 4
        for window in windows:
            assert window.development.end == window.evaluation.start
            assert window.evaluation.end <= CONFIG.end
        for earlier, later in zip(windows, windows[1:], strict=False):
            assert later.evaluation.start >= earlier.evaluation.end

    def test_anchored_development_always_starts_at_the_beginning(self) -> None:
        anchored = WalkForwardConfig(
            start=at(0),
            end=at(30),
            development=timedelta(hours=10),
            evaluation=timedelta(hours=5),
            step=timedelta(hours=5),
            anchored=True,
        )

        assert {w.development.start for w in anchored.windows()} == {at(0)}

    @pytest.mark.parametrize(
        ("kwargs", "code"),
        [
            ({"step": timedelta(hours=2)}, "WALK_FORWARD_INVALID"),
            ({"development": timedelta(0)}, "WALK_FORWARD_INVALID"),
            ({"end": at(12)}, "WALK_FORWARD_EMPTY"),
        ],
    )
    def test_configuration_is_explicit_and_validated(
        self, kwargs: dict[str, object], code: str
    ) -> None:
        values = {
            "start": at(0),
            "end": at(30),
            "development": timedelta(hours=10),
            "evaluation": timedelta(hours=5),
            "step": timedelta(hours=5),
        } | kwargs
        with pytest.raises(PartitionError) as caught:
            WalkForwardConfig(**values)  # type: ignore[arg-type]
        assert caught.value.code == code

    def test_too_many_windows_are_refused_not_truncated(self) -> None:
        with pytest.raises(PartitionError) as caught:
            WalkForwardConfig(
                start=at(0),
                end=at(MAX_WINDOWS + 20),
                development=timedelta(hours=1),
                evaluation=timedelta(hours=1),
                step=timedelta(hours=1),
            )
        assert caught.value.code == "WALK_FORWARD_TOO_MANY"

    def test_a_window_never_reads_a_later_window_s_trades(self) -> None:
        first = CONFIG.windows()[0]  # development [0,10), evaluation [10,15)
        inside = trade(1, "10", decided=11, closed=12)
        future = trade(2, "999", decided=16, closed=17)  # belongs to window 1

        report = walk_forward_report(CONFIG, development={}, evaluation={0: [inside, future]})
        perturbed = walk_forward_report(
            CONFIG,
            development={},
            evaluation={0: [inside, trade(2, "-999", decided=16, closed=17)]},
        )

        assert report.windows[0].evaluation.total_result.value == D("10")
        assert report.windows[0].excluded == 1
        assert report.windows[0].evaluation == perturbed.windows[0].evaluation
        assert first.evaluation.contains(inside.closed_at)

    def test_bad_windows_stay_visible_in_the_aggregate(self) -> None:
        def window_trades(base: float, amount: str) -> list[ValidationTrade]:
            return [
                trade(
                    int(base * 10) + i, amount, decided=base + i * 0.1, closed=base + i * 0.1 + 0.05
                )
                for i in range(20)
            ]

        report = walk_forward_report(
            CONFIG,
            development={},
            evaluation={
                0: window_trades(10, "5"),
                1: window_trades(15, "-5"),
                2: window_trades(20, "5"),
                3: window_trades(25, "1")[:3],  # too few to read
            },
        )

        assert (report.positive, report.non_positive, report.insufficient) == (2, 1, 1)
        assert report.worst_window == 1
        assert len(report.windows) == 4
        assert report.pooled_evaluation.trade_count == 63
