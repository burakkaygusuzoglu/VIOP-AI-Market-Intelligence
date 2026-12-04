"""v1.0.0 local security hardening.

A single-user, loopback-bound application with no authentication, so the
controls are the ones that matter locally: refuse foreign Host headers (DNS
rebinding), send defensive headers, keep CORS to what the interface uses, and
keep the normal and demo database roles apart.
"""

from __future__ import annotations

from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr, ValidationError

from app.core.config import Settings
from app.main import create_app


def _settings(**changes: object) -> Settings:
    values: dict[str, object] = {
        "app_env": "test",
        "postgres_password": SecretStr("fixture-password"),  # TEST_FIXTURE value
        "postgres_db": "viop_test",
    }
    values.update(changes)
    return Settings(**values)  # type: ignore[arg-type]


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(create_app(_settings())) as api:
        yield api


@pytest.mark.parametrize(
    "host", ["evil.example", "localhost.evil.example", "192.168.1.20:8000", "attacker.test:5173"]
)
def test_a_foreign_host_is_refused_with_a_typed_403(client: TestClient, host: str) -> None:
    response = client.get("/api/health/live", headers={"Host": host})
    assert response.status_code == 403
    assert response.json()["detail"]["code"] == "HOST_REFUSED"


@pytest.mark.parametrize(
    "host", ["localhost", "localhost:5173", "127.0.0.1:8000", "[::1]:8000", "backend:8000"]
)
def test_loopback_and_proxy_hosts_are_served(client: TestClient, host: str) -> None:
    assert client.get("/api/health/live", headers={"Host": host}).status_code == 200


def test_defensive_headers_on_every_response(client: TestClient) -> None:
    for response in (client.get("/api/health/live"), client.get("/api/no-such-route")):
        headers = response.headers
        assert headers["X-Content-Type-Options"] == "nosniff"
        assert headers["X-Frame-Options"] == "DENY"
        assert headers["Referrer-Policy"] == "no-referrer"
        assert headers["Cache-Control"] == "no-store"
        assert headers["Content-Security-Policy"] == "default-src 'none'; frame-ancestors 'none'"


def test_a_refused_host_still_gets_the_headers(client: TestClient) -> None:
    response = client.get("/api/health/live", headers={"Host": "evil.example"})
    assert response.headers["X-Content-Type-Options"] == "nosniff"


def test_the_interactive_docs_are_not_given_the_json_only_policy(client: TestClient) -> None:
    response = client.get("/docs")
    assert response.status_code == 200
    assert "Content-Security-Policy" not in response.headers
    assert response.headers["X-Frame-Options"] == "DENY"


def test_cors_allows_only_the_interface_origin_and_headers(client: TestClient) -> None:
    allowed = client.options(
        "/api/analysis",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type,idempotency-key",
        },
    )
    assert allowed.status_code == 200
    foreign_origin = client.options(
        "/api/analysis",
        headers={"Origin": "http://evil.example", "Access-Control-Request-Method": "POST"},
    )
    assert "access-control-allow-origin" not in foreign_origin.headers
    odd_header = client.options(
        "/api/analysis",
        headers={
            "Origin": "http://localhost:5173",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "x-anything-else",
        },
    )
    assert odd_header.status_code == 400


def test_the_normal_application_refuses_the_demo_runtime_role() -> None:
    with pytest.raises(ValidationError, match="Research Demo's database roles"):
        _settings(postgres_user="viop_demo_app")


def test_the_demo_accepts_its_runtime_role_and_owner_only() -> None:
    for role in ("viop_demo_app", "viop_demo"):
        assert _settings(
            research_demo_enabled=True, postgres_db="viop_demo", postgres_user=role
        ).research_demo_enabled
    with pytest.raises(ValidationError):
        _settings(research_demo_enabled=True, postgres_db="viop_demo", postgres_user="viop_app")


def test_allowed_hosts_come_from_a_comma_separated_environment_value(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("ALLOWED_HOSTS", "localhost, 127.0.0.1")
    monkeypatch.setenv("POSTGRES_PASSWORD", "fixture-password")  # TEST_FIXTURE value
    assert Settings(_env_file=None).allowed_hosts == ("localhost", "127.0.0.1")  # type: ignore[call-arg]


def test_identity_and_version() -> None:
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.app_name == "VIOP Intelligence"
    assert settings.app_version == "1.0.0"


def test_a_blank_context_window_means_unset(monkeypatch: pytest.MonkeyPatch) -> None:
    """The template ships `SYNTHESIS_CONTEXT_WINDOW=`; that must not crash startup."""
    for name in (
        "SYNTHESIS_CONTEXT_WINDOW",
        "VISION_MODEL",
        "SYNTHESIS_MODEL",
        "ANTHROPIC_API_KEY",
    ):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("POSTGRES_PASSWORD", "fixture-password")  # TEST_FIXTURE value
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.synthesis_context_window == 0
    assert not settings.synthesis_is_configured
    assert not settings.vision_is_configured


def test_an_empty_ambiguous_setting_still_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    """Only the context window treats blank as unset; ambiguity elsewhere is refused."""
    monkeypatch.setenv("POSTGRES_PASSWORD", "fixture-password")  # TEST_FIXTURE value
    monkeypatch.setenv("LIVE_SIMULATION_ENABLED", "")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)  # type: ignore[call-arg]


@pytest.mark.parametrize("live", [False, True])
def test_the_deployment_endpoint_reports_what_is_actually_composed(live: bool) -> None:
    """The interface must not advertise Live, Shadow or AI when they are not configured."""
    with TestClient(create_app(_settings(live_simulation_enabled=live))) as api:
        runtime = api.get("/api/deployment").json()["runtime"]
    assert runtime == {
        "live_simulation": live,
        "shadow_mode": live,
        "vision": False,
        "synthesis": False,
    }
