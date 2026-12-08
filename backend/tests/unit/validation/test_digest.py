"""The identity of a validation request: everything that changes the result counts."""

from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.application.validation.service import ValidationRequest, _digest
from app.domain.backtest.strategies.ema_crossover import EmaCrossoverStrategy
from app.domain.common.enums import Timeframe
from app.domain.paper.rules import SimulationPolicy
from app.domain.risk.sizing import AccountState, RiskMode, RiskPolicy
from app.domain.validation.metrics import SampleRules
from app.domain.validation.partition import PartitionPlan, Window
from app.domain.validation.scorecard import ScorecardRules

pytestmark = pytest.mark.unit


def _at(day: int) -> datetime:
    return datetime(2026, 1, day, tzinfo=UTC)


BASE = ValidationRequest(
    key="digest-test-key-0001",
    dataset_id="RD-test",
    driver=Timeframe.M5,
    strategy=EmaCrossoverStrategy(),
    account=AccountState(equity=Decimal("100000")),
    risk=RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal("1000")),
    simulation=SimulationPolicy(),
    plan=PartitionPlan(
        development=Window(_at(1), _at(10)),
        holdout=Window(_at(10), _at(20)),
    ),
)


class TestDigest:
    def test_it_is_deterministic(self) -> None:
        assert _digest(BASE) == _digest(replace(BASE))

    def test_a_rolling_window_is_part_of_the_identity(self) -> None:
        assert _digest(replace(BASE, rolling_window=20)) != _digest(BASE)
        assert _digest(replace(BASE, rolling_window=20)) != _digest(
            replace(BASE, rolling_window=30)
        )

    def test_scorecard_rules_are_part_of_the_identity(self) -> None:
        stricter = ScorecardRules(wf_minimum_windows=5)
        assert _digest(replace(BASE, scorecard_rules=stricter)) != _digest(BASE)

    def test_the_sample_policy_label_is_part_of_the_identity(self) -> None:
        relabelled = replace(BASE.rules, policy="SOMETHING_ELSE")
        assert isinstance(relabelled, SampleRules)
        assert _digest(replace(BASE, rules=relabelled)) != _digest(BASE)

    def test_a_document_from_the_previous_runner_never_answers_this_request(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        """``backtest-runner/v1`` read 9/20 whatever was asked and judged data
        quality over the whole dataset. Its documents keep their own name (the
        pre-change digest of this request was ``6f4d66923b45d26c``); a request
        today names a different document, so a retry of an old key is a
        conflict rather than the old result presented as the corrected one."""
        import app.application.validation.service as service

        current = _digest(BASE)
        assert current != "6f4d66923b45d26c"
        monkeypatch.setattr(service, "RUNNER_RULES_VERSION", "backtest-runner/v1")
        assert _digest(BASE) != current
