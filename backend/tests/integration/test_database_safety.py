"""The marker flow against a real server, using a throwaway database.

Creates ``viop_test_guard_<random>`` in the already-authorized test cluster,
exercises refuse -> authorize -> accept on it, and drops it again. It never
touches the configured test database's data and never touches ``viop`` or
``viop_demo``.
"""

from __future__ import annotations

import os
import secrets
import subprocess
import sys
from collections.abc import AsyncIterator

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.adapters.persistence.database import Database
from app.core.config import Settings
from tests.db_safety import MARKER, UnsafeTestDatabaseError, assert_disposable, authorize
from tests.integration.paper_support import BACKEND, authorized_settings, truncate

ALLOW_DOWNGRADE_ENV = "VIOP_ALLOW_DOWNGRADE"

pytestmark = pytest.mark.integration


@pytest.fixture
async def throwaway(migrated: Settings) -> AsyncIterator[str]:
    base = make_url(migrated.sqlalchemy_url)
    name = f"viop_test_guard_{secrets.token_hex(4)}"
    admin = Database(base.set(database="postgres").render_as_string(hide_password=False))
    try:
        async with admin.engine.connect() as connection:
            connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
            try:
                await connection.execute(text(f'CREATE DATABASE "{name}"'))
            except Exception as error:  # no CREATEDB privilege: nothing to test with
                pytest.skip(f"cannot create a throwaway database: {type(error).__name__}")
        try:
            yield base.set(database=name).render_as_string(hide_password=False)
        finally:
            async with admin.engine.connect() as connection:
                connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
                await connection.execute(text(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)'))
    finally:
        await admin.dispose()


async def test_the_configured_test_database_is_authorized(migrated: Settings) -> None:
    database = Database(authorized_settings().sqlalchemy_url)
    try:
        await assert_disposable(database)
    finally:
        await database.dispose()


async def test_an_unmarked_database_is_refused_then_accepted_once_authorized(
    throwaway: str,
) -> None:
    database = Database(throwaway)
    try:
        async with database.engine.begin() as connection:
            await connection.execute(text("CREATE TABLE paper_positions (id text)"))
            await connection.execute(text("INSERT INTO paper_positions VALUES ('keep-me')"))

        # Unmarked: refused by identity, and the destructive statement never runs.
        with pytest.raises(UnsafeTestDatabaseError, match="no disposable-test marker"):
            await assert_disposable(database)
        with pytest.raises(UnsafeTestDatabaseError):
            await truncate(database)
        async with database.engine.connect() as connection:
            rows = (await connection.execute(text("SELECT count(*) FROM paper_positions"))).scalar()
        assert rows == 1, "a refused truncate must leave the data untouched"

        # Deliberate authorization flips exactly this check.
        await authorize(throwaway)
        await assert_disposable(database)
    finally:
        await database.dispose()


async def test_authorizing_a_non_test_database_is_itself_refused() -> None:
    with pytest.raises(UnsafeTestDatabaseError):
        await authorize("postgresql+psycopg://viop:x@127.0.0.1:5432/viop")
    with pytest.raises(UnsafeTestDatabaseError):
        await authorize("postgresql+psycopg://viop:x@127.0.0.1:5432/viop_demo")


def _alembic(url: str, *args: str, **extra_env: str) -> subprocess.CompletedProcess[str]:
    env = {k: v for k, v in os.environ.items() if k != ALLOW_DOWNGRADE_ENV}
    env.update({"DATABASE_URL": url, **extra_env})
    return subprocess.run(  # noqa: S603 - fixed argv, the interpreter running the tests
        [sys.executable, "-m", "alembic", *args],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        check=False,
    )


async def _tables(url: str) -> set[str]:
    database = Database(url)
    try:
        async with database.engine.connect() as connection:
            result = await connection.execute(
                text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")
            )
            return set(result.scalars())
    finally:
        await database.dispose()


class TestADirectAlembicDowngradeIsGuarded:
    """``alembic downgrade`` drops tables; outside the test harness it is guarded too."""

    async def test_an_unmarked_database_refuses_and_keeps_every_table(self, throwaway: str) -> None:
        assert _alembic(throwaway, "upgrade", "head").returncode == 0
        before = await _tables(throwaway)
        assert "paper_positions" in before

        refused = _alembic(throwaway, "downgrade", "base")

        assert refused.returncode != 0
        assert "refusing to downgrade" in refused.stderr
        assert await _tables(throwaway) == before, "a refused downgrade dropped something"

    async def test_an_operator_may_name_the_database_to_confirm(self, throwaway: str) -> None:
        assert _alembic(throwaway, "upgrade", "head").returncode == 0
        name = make_url(throwaway).database or ""
        wrong = _alembic(throwaway, "downgrade", "-1", **{ALLOW_DOWNGRADE_ENV: "viop"})
        assert wrong.returncode != 0, "consent for another database must not count"

        allowed = _alembic(throwaway, "downgrade", "base", **{ALLOW_DOWNGRADE_ENV: name})
        assert allowed.returncode == 0, allowed.stderr[-800:]
        assert await _tables(throwaway) <= {"alembic_version"}

    async def test_an_authorized_disposable_database_round_trips(self, throwaway: str) -> None:
        """CI's migration round trip runs on the authorized service database."""
        await authorize(throwaway)
        assert _alembic(throwaway, "upgrade", "head").returncode == 0
        assert _alembic(throwaway, "downgrade", "base").returncode == 0
        assert _alembic(throwaway, "upgrade", "head").returncode == 0


def test_the_migration_guard_and_the_test_guard_share_one_marker() -> None:
    env = (BACKEND / "alembic" / "env.py").read_text(encoding="utf-8")
    assert f'DISPOSABLE_MARKER = "{MARKER}"' in env
