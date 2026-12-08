"""The test-database safety boundary refuses everything that is not disposable.

Pure unit tests - no PostgreSQL. They prove that an unsafe target is rejected
*before* any connection is made, and therefore before any destructive
statement could be sent. The real-marker flow against a live server is covered
in ``tests/integration/test_database_safety.py``.
"""

from __future__ import annotations

import re
import subprocess
from contextlib import asynccontextmanager
from types import SimpleNamespace
from typing import Any

import pytest
from sqlalchemy.engine import make_url

from app.adapters.persistence.database import Database
from app.core.config import Settings
from tests.db_safety import (
    MARKER,
    UnsafeTestDatabaseError,
    assert_disposable,
    check_settings,
    check_url,
)
from tests.integration import paper_support
from tests.integration.paper_support import authorized_settings, migrate_to_head, truncate

PASSWORD = "do-not-leak-this-password"


def url(database: str, *, user: str = "viop", host: str = "127.0.0.1", port: int = 5432) -> str:
    shown = f"[{host}]" if ":" in host else host  # IPv6 literals are bracketed in URLs
    return f"postgresql+psycopg://{user}:{PASSWORD}@{shown}:{port}/{database}"


@pytest.mark.parametrize(
    "database",
    [
        "viop",  # the normal application's real database
        "viop_demo",  # the Research Demo's database
        "postgres",
        "template1",
        "viop_test_",  # empty suffix
        "viop_testing",  # prefix without the separator
        "viop_test-x",
        "VIOP_TEST",  # case
        "viop_test_UPPER",
        "xviop_test",
        "",
    ],
)
def test_a_non_disposable_database_name_is_refused(database: str) -> None:
    with pytest.raises(UnsafeTestDatabaseError, match="not a disposable test database"):
        check_url(url(database))


@pytest.mark.parametrize("role", ["viop_app", "viop_demo", "viop_demo_app"])
def test_application_and_demo_roles_are_refused(role: str) -> None:
    with pytest.raises(UnsafeTestDatabaseError, match="application or demo role"):
        check_url(url("viop_test", user=role))


@pytest.mark.parametrize("host", ["db.example.com", "10.0.0.5", "postgres", "192.168.1.20"])
def test_a_remote_host_is_refused(host: str) -> None:
    with pytest.raises(UnsafeTestDatabaseError, match="loopback"):
        check_url(url("viop_test", host=host))


@pytest.mark.parametrize("database", ["viop_test", "viop_test_guard1", "viop_test_a_b2"])
@pytest.mark.parametrize("host", ["localhost", "127.0.0.1", "::1"])
def test_an_authorized_shape_is_accepted(database: str, host: str) -> None:
    parsed = check_url(url(database, host=host))
    assert parsed.database == database


def test_errors_never_contain_the_password_or_a_raw_url() -> None:
    for bad in (url("viop"), url("viop_test", user="viop_app"), url("viop_test", host="remote")):
        with pytest.raises(UnsafeTestDatabaseError) as refused:
            check_url(bad)
        message = str(refused.value)
        assert PASSWORD not in message
        assert "postgresql+psycopg://" not in message


# ---------------------------------------------------------------------------
# DATABASE_URL precedence: the effective target is what is validated
# ---------------------------------------------------------------------------


@pytest.fixture
def clean_env(monkeypatch: pytest.MonkeyPatch) -> pytest.MonkeyPatch:
    for name in ("DATABASE_URL", "POSTGRES_DB", "POSTGRES_USER", "POSTGRES_HOST", "APP_ENV"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("POSTGRES_PASSWORD", PASSWORD)
    monkeypatch.setenv("POSTGRES_HOST", "127.0.0.1")
    return monkeypatch


def test_a_conflicting_database_url_cannot_hide_behind_postgres_db(
    clean_env: pytest.MonkeyPatch,
) -> None:
    """The documented convention (POSTGRES_DB=viop_test) is not the control."""
    clean_env.setenv("POSTGRES_DB", "viop_test")
    clean_env.setenv("DATABASE_URL", url("viop"))
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.postgres_db == "viop_test"  # looks safe...
    with pytest.raises(UnsafeTestDatabaseError):  # ...but the effective target is not
        check_settings(settings)


def test_a_database_url_naming_the_demo_database_is_refused(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.setenv("POSTGRES_DB", "viop_test")
    clean_env.setenv("DATABASE_URL", url("viop_demo", user="viop_demo"))
    # Settings itself already refuses the demo database without the demo flag.
    with pytest.raises(Exception, match="viop_demo|Research Demo"):
        check_settings(Settings(_env_file=None))  # type: ignore[call-arg]


def test_the_default_target_is_refused(clean_env: pytest.MonkeyPatch) -> None:
    """With nothing set, Settings() targets `viop` - the real database."""
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    assert settings.postgres_db == "viop"
    with pytest.raises(UnsafeTestDatabaseError):
        check_settings(settings)


def test_a_database_url_to_a_test_database_is_the_validated_target(
    clean_env: pytest.MonkeyPatch,
) -> None:
    clean_env.setenv("POSTGRES_DB", "viop")  # would be unsafe on its own
    clean_env.setenv("DATABASE_URL", url("viop_test"))
    assert check_settings(Settings(_env_file=None)).database == "viop_test"  # type: ignore[call-arg]


def test_authorized_settings_refuses_the_ambient_default(clean_env: pytest.MonkeyPatch) -> None:
    clean_env.chdir("/")  # no .env to read
    with pytest.raises(UnsafeTestDatabaseError):
        authorized_settings()


# ---------------------------------------------------------------------------
# A refused configuration never reaches a destructive operation
# ---------------------------------------------------------------------------


async def test_truncate_refuses_before_connecting() -> None:
    """Port 1 is unreachable: a connection attempt would raise a connection error,
    not the safety error. Getting the safety error proves the refusal came first."""
    database = Database(url("viop", port=1))
    try:
        with pytest.raises(UnsafeTestDatabaseError):
            await truncate(database)
    finally:
        await database.dispose()


async def test_truncate_sends_no_statement_when_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    database = Database(url("viop_demo", user="viop_demo"))
    sent: list[object] = []
    monkeypatch.setattr(type(database.engine), "begin", lambda self: sent.append("begin"))
    try:
        with pytest.raises(UnsafeTestDatabaseError):
            await truncate(database)
    finally:
        await database.dispose()
    assert sent == []


def test_migration_refuses_before_starting_alembic(
    clean_env: pytest.MonkeyPatch, monkeypatch: pytest.MonkeyPatch
) -> None:
    clean_env.setenv("POSTGRES_DB", "viop")
    started: list[object] = []
    monkeypatch.setattr(subprocess, "run", lambda *a, **k: started.append(a))
    with pytest.raises(UnsafeTestDatabaseError):
        migrate_to_head(Settings(_env_file=None))  # type: ignore[call-arg]
    assert started == []


def test_migration_is_pinned_to_the_validated_url(
    clean_env: pytest.MonkeyPatch, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Alembic must be handed the validated URL, not left to resolve its own."""
    clean_env.setenv("POSTGRES_DB", "viop_test")
    seen: dict[str, Any] = {}

    def fake_run(*args: Any, **kwargs: Any) -> subprocess.CompletedProcess[str]:
        seen.update(kwargs["env"])
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(subprocess, "run", fake_run)
    settings = Settings(_env_file=None)  # type: ignore[call-arg]
    migrate_to_head(settings)
    assert make_url(seen["DATABASE_URL"]).database == "viop_test"


# ---------------------------------------------------------------------------
# Connected identity and marker (fake engine - no server needed)
# ---------------------------------------------------------------------------


class _Row:
    def __init__(self, *values: object) -> None:
        self._values = values

    def one(self) -> tuple[object, ...]:
        return self._values


def fake_database(url_text: str, *, connected: str, marker: str | None) -> Any:
    parsed = make_url(url_text)

    class _Connection:
        async def execute(self, *_: object) -> _Row:
            return _Row(connected, marker)

    @asynccontextmanager
    async def connect() -> Any:
        yield _Connection()

    return SimpleNamespace(engine=SimpleNamespace(url=parsed, connect=connect))


async def test_a_matching_identity_and_marker_is_accepted() -> None:
    await assert_disposable(fake_database(url("viop_test"), connected="viop_test", marker=MARKER))


async def test_a_connection_to_a_different_database_is_refused() -> None:
    redirected = fake_database(url("viop_test"), connected="viop", marker=MARKER)
    with pytest.raises(UnsafeTestDatabaseError, match="connected to database"):
        await assert_disposable(redirected)


@pytest.mark.parametrize("marker", [None, "", "something else", MARKER.upper()])
async def test_a_database_without_the_marker_is_refused(marker: str | None) -> None:
    unmarked = fake_database(url("viop_test"), connected="viop_test", marker=marker)
    with pytest.raises(UnsafeTestDatabaseError, match="no disposable-test marker"):
        await assert_disposable(unmarked)


def test_no_test_module_issues_its_own_truncate() -> None:
    """The guarded helper is the only place TRUNCATE is written."""
    from pathlib import Path

    tests = Path(__file__).resolve().parents[1]
    offenders = [
        path.relative_to(tests).as_posix()
        for path in tests.rglob("*.py")
        if re.search(r"TRUNCATE\s", path.read_text(encoding="utf-8"))
        and path.name not in {"paper_support.py", "test_database_test_safety.py", "db_safety.py"}
    ]
    assert offenders == []
    assert paper_support.truncate is truncate
