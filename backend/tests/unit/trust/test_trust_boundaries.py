"""WP1 pre-commit review: nothing outside the composition root can grant trust.

Covers the gaps found when reviewing WP1-D1:

* only two modules ever set ``trust=`` (the demo fixtures and the snapshot
  codec, both handed their policy by ``app.main``);
* a stored row carrying a forged ``trust`` key is ignored;
* a request body cannot carry a trust field at all;
* every spoofed combination of status, source and symbol is refused;
* every response names its deployment mode.
"""

from __future__ import annotations

import copy
import dataclasses
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.adapters.demo.contracts import DEMO_FACT_SOURCE, demo_contracts, demo_trust
from app.adapters.products.futures import FuturesSnapshotCodec
from app.core.config import Settings
from app.domain.common.enums import Direction
from app.domain.common.trust import PRODUCTION_TRUST, RESEARCH_DEMO_FACT_SOURCE
from app.domain.common.verification import (
    UnverifiedFinancialFactError,
    VerificationStatus,
    VerifiedValue,
)
from app.domain.futures.policy import FuturesProductPolicy
from app.domain.risk.pnl import pnl_for_product
from app.main import create_app
from tests.unit.analysis_api.test_analysis_api import body

APP_ROOT = Path(__file__).resolve().parents[3] / "app"
DEMO = demo_trust()


def _fact(status: VerificationStatus, source: str) -> VerifiedValue[object]:
    return VerifiedValue(value=Decimal("10"), status=status, source=source)


def test_only_the_composition_controlled_modules_set_a_trust_policy() -> None:
    setters = sorted(
        path.relative_to(APP_ROOT).as_posix()
        for path in APP_ROOT.rglob("*.py")
        if "trust=" in path.read_text(encoding="utf-8")
    )
    assert setters == ["adapters/demo/contracts.py", "adapters/products/futures.py"]
    for path in APP_ROOT.rglob("*.py"):
        text = path.read_text(encoding="utf-8")
        assert "research_demo_trust(" not in text or path.name in {"trust.py", "contracts.py"}


def test_a_forged_trust_key_in_a_stored_snapshot_is_ignored() -> None:
    record = demo_contracts(DEMO)[0]
    snapshot = dict(FuturesSnapshotCodec(DEMO).snapshot(FuturesProductPolicy(record)))
    forged = copy.deepcopy(snapshot)
    forged["trust"] = "RESEARCH_DEMO"
    forged["contract"]["trust"] = {"name": "RESEARCH_DEMO", "fixture_symbols": [record.symbol]}

    restored = FuturesSnapshotCodec().restore(forged)

    assert restored.admits(restored.point_value()) is False
    with pytest.raises(UnverifiedFinancialFactError):
        pnl_for_product(restored, Direction.LONG, Decimal("100"), Decimal("101"), 1)


def test_a_request_cannot_carry_a_trust_field() -> None:
    settings = Settings(
        app_env="test",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_test",
    )
    with TestClient(create_app(settings)) as client:
        for extra in ({"trust_policy": "RESEARCH_DEMO"}, {"trust": {"fixture_symbols": ["X"]}}):
            response = client.post("/api/analysis", json={**body(symbol="SYNTH-IDX"), **extra})
            assert response.status_code == 422, extra


@pytest.mark.parametrize(
    ("status", "source", "symbol", "admitted"),
    [
        # the one admitted combination
        (VerificationStatus.TEST_FIXTURE, DEMO_FACT_SOURCE, "SYNTH-IDX", True),
        # spoofed demo source on an unauthorised or real-looking symbol
        (VerificationStatus.TEST_FIXTURE, DEMO_FACT_SOURCE, "SYNTH-OTHER", False),
        (VerificationStatus.TEST_FIXTURE, DEMO_FACT_SOURCE, "F_XU0301225", False),
        (VerificationStatus.TEST_FIXTURE, DEMO_FACT_SOURCE, " SYNTH-IDX", False),
        (VerificationStatus.TEST_FIXTURE, DEMO_FACT_SOURCE, "synth-idx", False),
        # right symbol, wrong or merely similar source
        (VerificationStatus.TEST_FIXTURE, "test fixture", "SYNTH-IDX", False),
        (VerificationStatus.TEST_FIXTURE, "RESEARCH_DEMO", "SYNTH-IDX", False),
        (VerificationStatus.TEST_FIXTURE, f" {RESEARCH_DEMO_FACT_SOURCE}", "SYNTH-IDX", False),
        # right symbol and source, but any other non-verified status
        (VerificationStatus.MOCK_DATA, DEMO_FACT_SOURCE, "SYNTH-IDX", False),
        (VerificationStatus.DEVELOPMENT_DEFAULT, DEMO_FACT_SOURCE, "SYNTH-IDX", False),
        (VerificationStatus.UNVERIFIED, DEMO_FACT_SOURCE, "SYNTH-IDX", False),
    ],
)
def test_every_spoofed_combination_fails_closed(
    status: VerificationStatus, source: str, symbol: str, admitted: bool
) -> None:
    assert DEMO.admits(_fact(status, source), symbol) is admitted
    assert PRODUCTION_TRUST.admits(_fact(status, source), symbol) is False


def test_a_renamed_contract_under_production_trust_is_still_refused() -> None:
    """Calling something SYNTH-* grants nothing without the demo policy."""
    record = dataclasses.replace(demo_contracts(DEMO)[0], trust=PRODUCTION_TRUST)
    assert record.symbol.startswith("SYNTH-")
    assert FuturesProductPolicy(record).admits(record.multiplier) is False


@pytest.mark.parametrize("demo", [False, True])
def test_every_response_names_the_deployment_mode(demo: bool) -> None:
    settings = Settings(
        app_env="test",
        postgres_user="viop_demo" if demo else "viop",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_demo" if demo else "viop_test",
        research_demo_enabled=demo,
    )
    expected = "RESEARCH_DEMO" if demo else "NORMAL"
    with TestClient(create_app(settings)) as client:
        for response in (
            client.get("/api/deployment"),
            client.post("/api/analysis", json={"not": "valid"}),  # an error response
            client.get("/api/no-such-route"),
        ):
            assert response.headers["X-Deployment-Mode"] == expected
