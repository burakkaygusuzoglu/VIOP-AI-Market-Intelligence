"""WP1: the isolated Research Demo - fail-closed configuration and composition.

* Settings refuse every unsafe combination at startup, through the real
  environment-variable path (CLAUDE.md platform trap 2).
* The normal composition is exactly what it was: no provider, no resolver,
  production trust, NORMAL mode - and a demo-labelled TEST_FIXTURE contract is
  still refused by it.
* The demo composition sizes only its own SYNTH-* contracts, never reports
  them as verified, and keeps their TEST_FIXTURE status in every response.
* Expensive routes refuse with 429 BUSY while their slot is taken.
"""

from __future__ import annotations

import dataclasses
from collections.abc import Iterator
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.adapters.demo.contracts import (
    DEMO_SYMBOLS,
    DemoConfigurationError,
    check_demo_contracts,
    demo_contracts,
    demo_trust,
)
from app.api.concurrency import CapabilityGate
from app.api.routes.analysis import get_contract_metadata
from app.core.config import Settings
from app.domain.common.trust import PRODUCTION_TRUST
from app.domain.common.verification import VerificationStatus, VerifiedValue
from app.main import create_app
from tests.unit.analysis_api.test_analysis_api import body
from tests.unit.analysis_api.test_contract_verification import StubContracts

# ----------------------------------------------------------------------
# Settings: fail closed, through the environment
# ----------------------------------------------------------------------

_ENV = ("APP_ENV", "RESEARCH_DEMO_ENABLED", "POSTGRES_DB", "POSTGRES_USER", "DATABASE_URL")


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name in _ENV:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("POSTGRES_PASSWORD", "fixture-password")  # TEST_FIXTURE value
    return monkeypatch


def _demo_env(env: pytest.MonkeyPatch) -> None:
    env.setenv("APP_ENV", "development")
    env.setenv("RESEARCH_DEMO_ENABLED", "true")
    env.setenv("POSTGRES_DB", "viop_demo")
    env.setenv("POSTGRES_USER", "viop_demo")


def test_a_consistent_demo_configuration_is_accepted(env: pytest.MonkeyPatch) -> None:
    _demo_env(env)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.research_demo_enabled
    assert settings.effective_database_name == "viop_demo"


def test_the_demo_is_refused_in_production(env: pytest.MonkeyPatch) -> None:
    _demo_env(env)
    env.setenv("APP_ENV", "production")
    with pytest.raises(ValidationError, match="production"):
        Settings(_env_file=None)  # type: ignore[call-arg]


@pytest.mark.parametrize("database", ["viop", "viop_test", "postgres", ""])
def test_the_demo_is_refused_against_any_other_database(
    env: pytest.MonkeyPatch, database: str
) -> None:
    _demo_env(env)
    env.setenv("POSTGRES_DB", database)
    with pytest.raises(ValidationError, match="viop_demo"):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_the_demo_is_refused_with_the_normal_role(env: pytest.MonkeyPatch) -> None:
    _demo_env(env)
    env.setenv("POSTGRES_USER", "viop")
    with pytest.raises(ValidationError, match="role"):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_a_refused_configuration_does_not_print_its_password(env: pytest.MonkeyPatch) -> None:
    """A small input, which pydantic would otherwise print in full."""
    with pytest.raises(ValidationError) as refused:
        Settings(
            _env_file=None,  # type: ignore[call-arg]
            app_env="production",
            research_demo_enabled=True,
            postgres_db="viop_demo",
            postgres_password="do-not-print-this-secret",  # type: ignore[arg-type]
        )
    # The printed form is what reaches a log or a traceback. Without
    # hide_input_in_errors it echoes the raw input (`input_value=...`) and only
    # pydantic's length truncation stands between it and the password.
    printed = str(refused.value)
    assert "do-not-print-this-secret" not in printed
    assert "input_value" not in printed
    assert "production" in str(refused.value)


def test_the_normal_application_refuses_the_demo_database(env: pytest.MonkeyPatch) -> None:
    env.setenv("POSTGRES_DB", "viop_demo")
    with pytest.raises(ValidationError, match="Research Demo data"):
        Settings(_env_file=None)  # type: ignore[call-arg]


def test_database_url_is_the_target_that_is_checked(env: pytest.MonkeyPatch) -> None:
    """DATABASE_URL wins over POSTGRES_DB, so the rule must read it."""
    _demo_env(env)
    env.setenv("DATABASE_URL", "postgresql+psycopg://viop_demo:x@db:5432/viop")
    with pytest.raises(ValidationError, match="viop_demo"):
        Settings(_env_file=None)  # type: ignore[call-arg]
    env.delenv("RESEARCH_DEMO_ENABLED")
    env.setenv("POSTGRES_DB", "viop")
    env.setenv("DATABASE_URL", "postgresql+psycopg://viop:x@db:5432/viop_demo")
    with pytest.raises(ValidationError, match="Research Demo data"):
        Settings(_env_file=None)  # type: ignore[call-arg]


# ----------------------------------------------------------------------
# Demo fixture provenance: refused unless disclosed and synthetic
# ----------------------------------------------------------------------


def test_the_shipped_demo_contracts_pass_their_own_check() -> None:
    trust = demo_trust()
    records = demo_contracts(trust)
    check_demo_contracts(records, trust)
    assert {record.symbol for record in records} == set(DEMO_SYMBOLS)
    for record in records:
        assert record.multiplier.status is VerificationStatus.TEST_FIXTURE
        assert not record.multiplier.is_authoritative


def _with_multiplier(status: VerificationStatus, source: str | None = None) -> None:
    trust = demo_trust()
    first, *rest = demo_contracts(trust)
    changed = dataclasses.replace(
        first,
        multiplier=VerifiedValue(
            value=first.multiplier.value,
            status=status,
            source=source if source is not None else first.multiplier.source,
        ),
    )
    check_demo_contracts([changed, *rest], trust)


@pytest.mark.parametrize(
    "status",
    [
        VerificationStatus.VERIFIED_CURRENT_FACT,
        VerificationStatus.UNVERIFIED,
        VerificationStatus.DEVELOPMENT_DEFAULT,
        VerificationStatus.MOCK_DATA,
    ],
)
def test_a_non_fixture_fact_stops_the_demo(status: VerificationStatus) -> None:
    """Including a 'verified' one: no real-market fact may enter the demo."""
    with pytest.raises(DemoConfigurationError):
        _with_multiplier(status)


def test_an_undisclosed_source_stops_the_demo() -> None:
    with pytest.raises(DemoConfigurationError, match="undisclosed"):
        _with_multiplier(VerificationStatus.TEST_FIXTURE, source="test fixture")


def test_a_contract_under_another_policy_stops_the_demo() -> None:
    trust = demo_trust()
    first, *rest = demo_contracts(trust)
    with pytest.raises(DemoConfigurationError, match="trust policy"):
        check_demo_contracts([dataclasses.replace(first, trust=PRODUCTION_TRUST), *rest], trust)


def test_a_missing_or_extra_contract_stops_the_demo() -> None:
    trust = demo_trust()
    records = demo_contracts(trust)
    with pytest.raises(DemoConfigurationError, match="disagree"):
        check_demo_contracts(records[:1], trust)


# ----------------------------------------------------------------------
# Composition: normal is unchanged, demo is narrow and disclosed
# ----------------------------------------------------------------------


def _settings(*, demo: bool) -> Settings:
    return Settings(
        app_env="test",
        app_version="0.0.0-test",
        postgres_host="localhost",
        postgres_port=5432,
        postgres_user="viop_demo" if demo else "viop",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_demo" if demo else "viop_test",
        research_demo_enabled=demo,
    )


@pytest.fixture
def normal() -> Iterator[TestClient]:
    with TestClient(create_app(_settings(demo=False))) as client:
        yield client


@pytest.fixture
def demo() -> Iterator[TestClient]:
    with TestClient(create_app(_settings(demo=True))) as client:
        yield client


def _sized(symbol: str, entry: str = "1000.0", stop: str = "990.0") -> dict[str, object]:
    return body(
        symbol=symbol,
        account={"equity": "100000", "used_margin": "0"},
        risk={"mode": "FIXED", "fixed_risk": "1000"},
        entry_price=entry,
        stop_price=stop,
    )


def test_normal_composition_is_unchanged(normal: TestClient) -> None:
    app = normal.app
    assert app.state.product_resolver is None  # type: ignore[attr-defined]
    assert app.state.product_codec._trust is PRODUCTION_TRUST  # type: ignore[attr-defined]
    assert get_contract_metadata not in app.dependency_overrides  # type: ignore[attr-defined]
    payload = normal.get("/api/deployment").json()
    assert payload["mode"] == "NORMAL"
    assert payload["synthetic_data"] is False
    assert payload["disclosure"] is None
    assert payload["trust_policy"] == "PRODUCTION"


def test_normal_composition_has_no_synthetic_contract(normal: TestClient) -> None:
    payload = normal.post("/api/analysis", json=_sized("SYNTH-IDX")).json()
    assert payload["risk"]["outcome"] == "UNAVAILABLE"
    assert payload["risk"]["contract"] is None


def test_normal_composition_refuses_a_demo_labelled_contract() -> None:
    """Even handed the exact demo record, production trust refuses it."""
    record = dataclasses.replace(demo_contracts(demo_trust())[0], trust=PRODUCTION_TRUST)
    app = create_app(_settings(demo=False))
    app.dependency_overrides[get_contract_metadata] = lambda: StubContracts(record)
    with TestClient(app) as client:
        payload = client.post("/api/analysis", json=_sized(record.symbol)).json()
    assert payload["risk"]["outcome"] == "UNAVAILABLE"
    assert payload["risk"]["facts"] == []


def test_demo_composition_reports_itself(demo: TestClient) -> None:
    payload = demo.get("/api/deployment").json()
    assert payload["mode"] == "RESEARCH_DEMO"
    assert payload["synthetic_data"] is True
    assert payload["trust_policy"] == "RESEARCH_DEMO"
    assert payload["synthetic_symbols"] == sorted(DEMO_SYMBOLS)
    assert "synthetic" in payload["disclosure"].lower()
    assert payload["limitations"]


def test_demo_sizes_a_synthetic_contract_but_never_calls_it_verified(demo: TestClient) -> None:
    payload = demo.post("/api/analysis", json=_sized("SYNTH-IDX")).json()
    risk = payload["risk"]
    assert risk["outcome"] in {"ALLOWED", "NOT_PERMITTED"}
    assert risk["contract"]["verified"] is False
    assert risk["contract"]["multiplier_status"] == "TEST_FIXTURE"
    assert risk["contract"]["tick_size_status"] == "TEST_FIXTURE"
    assert payload["identity"]["contract_metadata_verified"] is False
    facts = {item["id"]: item["raw"] for item in risk["facts"]}
    # 10-point stop x multiplier 10 = 100 per contract; budget 1000 -> 10.
    assert Decimal(facts["FACT-ALLOWED_CONTRACTS"]) == 10


def test_demo_still_refuses_an_off_grid_level(demo: TestClient) -> None:
    payload = demo.post("/api/analysis", json=_sized("SYNTH-IDX", entry="1000.2")).json()
    assert payload["risk"]["outcome"] == "INVALID"


def test_demo_has_no_contract_for_a_real_looking_symbol(demo: TestClient) -> None:
    payload = demo.post("/api/analysis", json=_sized("F_XU0301225")).json()
    assert payload["risk"]["contract"] is None
    assert payload["risk"]["outcome"] == "UNAVAILABLE"


def test_demo_capabilities_open_only_through_the_resolver(demo: TestClient) -> None:
    backtest = demo.get("/api/backtest/capability").json()
    validation = demo.get("/api/validation/capability").json()
    assert backtest["financial_execution_available"] is True
    assert validation["available"] is True
    for reason in (backtest["reason"], validation["reason"]):
        # Pricing is possible, but on disclosed fixtures - never called verified.
        assert "TEST_FIXTURE" in reason
        assert not reason.startswith("Verified")


def test_normal_capabilities_stay_refused(normal: TestClient) -> None:
    backtest = normal.get("/api/backtest/capability").json()
    assert backtest["refusal_code"] == "PRODUCT_METADATA_UNAVAILABLE"
    assert normal.get("/api/validation/capability").json()["available"] is False


# ----------------------------------------------------------------------
# Resource protection
# ----------------------------------------------------------------------


async def test_a_gate_refuses_when_full_and_frees_on_exit_or_error() -> None:
    gate = CapabilityGate("backtest", 1)
    async with gate.slot():
        assert gate.in_use == 1
        with pytest.raises(Exception, match="429"):
            async with gate.slot():
                pass  # pragma: no cover - never entered
        assert gate.in_use == 1, "a refused request must not take or free a slot"
    assert gate.in_use == 0
    with pytest.raises(RuntimeError):
        async with gate.slot():
            raise RuntimeError("computation failed")
    assert gate.in_use == 0, "a failed computation releases its slot"


async def test_a_slot_is_held_for_the_whole_computation_and_freed_with_it() -> None:
    """Released only when the awaited work ends - including when it is cancelled."""
    import asyncio

    gate = CapabilityGate("validation", 1)
    started = asyncio.Event()
    finish = asyncio.Event()

    async def computation() -> None:
        async with gate.slot():
            started.set()
            await finish.wait()  # stands in for a long, awaited computation

    task = asyncio.create_task(computation())
    await started.wait()
    for _ in range(5):
        await asyncio.sleep(0)
        assert gate.in_use == 1, "the slot must stay taken while work is in progress"
    task.cancel()
    with pytest.raises(asyncio.CancelledError):
        await task
    assert gate.in_use == 0, "cancelling the work releases the slot with it, never before"


@pytest.mark.parametrize(
    ("gate", "method", "path"),
    [
        ("analysis", "post", "/api/analysis"),
        ("backtest", "post", "/api/backtest/runs"),
        ("validation", "post", "/api/validation/runs"),
    ],
)
def test_expensive_routes_answer_busy_while_their_slot_is_taken(
    demo: TestClient, gate: str, method: str, path: str
) -> None:
    held = demo.app.state.capability_gates[gate]  # type: ignore[attr-defined]
    held._in_use = held.slots  # a computation is running
    try:
        if gate == "analysis":
            response = demo.post(path, json=_sized("SYNTH-IDX"))
        elif gate == "backtest":
            response = demo.post(
                path, json=_backtest_body(), headers={"Idempotency-Key": "wp1-busy-key-000001"}
            )
        else:
            response = demo.post(
                path, json=_validation_body(), headers={"Idempotency-Key": "wp1-busy-key-0002"}
            )
    finally:
        held._in_use = 0
    assert response.status_code == 429
    assert response.json()["detail"]["code"] == "BUSY"
    assert response.headers["Retry-After"] == "5"


def _backtest_body() -> dict[str, object]:
    return {
        "dataset_id": "RD-" + "0" * 32,
        "driver_timeframe": "1H",
        "start": "2025-01-01T00:00:00+00:00",
        "end": "2025-02-01T00:00:00+00:00",
        "strategy_id": "ema-crossover-atr",
        "strategy_version": "1.0.0",
        "account": {"equity": "100000", "used_margin": "0"},
        "risk": {"mode": "FIXED", "fixed_risk": "1000"},
    }


def _validation_body() -> dict[str, object]:
    return {
        "dataset_id": "RD-" + "0" * 32,
        "driver_timeframe": "1H",
        "strategy_id": "ema-crossover-atr",
        "strategy_version": "1.0.0",
        "account": {"equity": "100000", "used_margin": "0"},
        "risk": {"mode": "FIXED", "fixed_risk": "1000"},
        "partitions": {
            "development": {
                "start": "2025-01-01T00:00:00+00:00",
                "end": "2025-03-01T00:00:00+00:00",
            },
            "holdout": {
                "start": "2025-03-01T00:00:00+00:00",
                "end": "2025-04-01T00:00:00+00:00",
            },
        },
    }
