"""Fail-closed safety boundary for every test that writes to PostgreSQL.

## Why this exists

The integration fixtures migrate and ``TRUNCATE`` a database. Which database
was decided by ``Settings()`` read from the ambient environment, where
``DATABASE_URL`` beats ``POSTGRES_*`` and the default database is ``viop`` -
the normal application's real database, published on the same loopback port as
the test database. So a bare ``pytest``, or a stray ``DATABASE_URL``, would have
emptied real data. ``POSTGRES_DB=viop_test`` in the documentation was a
convention, not a control.

## The control

A destructive operation is allowed only against a target that passes **all** of:

1. **Name.** The *effective parsed* connection target - the URL the engine
   really uses, after ``DATABASE_URL`` precedence - names a disposable test
   database: ``viop_test`` or ``viop_test_<suffix>``. ``viop``, ``viop_demo``,
   ``postgres`` and everything else are refused.
2. **Role.** Not the application's runtime roles or the demo's roles.
3. **Host.** Loopback only (a test run never targets a remote server).
4. **Connected identity.** ``current_database()`` on the live connection equals
   the parsed name, so a redirecting proxy or a renamed target cannot slip by.
5. **Marker.** The database carries ``COMMENT ON DATABASE`` equal to
   :data:`MARKER`. The marker is set deliberately, once, by
   ``python -m tests.db_safety authorize`` (which itself refuses any target
   that fails 1-3). A database that merely *happens* to be called
   ``viop_test`` - say, a restored copy of real data - has no marker and is
   refused.

Checks 1-3 are pure (no connection) and run first, so a refused configuration
never opens a connection, let alone reaches ``TRUNCATE``. Errors name the
host, port and database only: never a password or a credential-bearing URL.
"""

from __future__ import annotations

import asyncio
import re
import sys
from typing import TYPE_CHECKING

from sqlalchemy import text
from sqlalchemy.engine import URL, make_url

if TYPE_CHECKING:
    from app.adapters.persistence.database import Database
    from app.core.config import Settings

MARKER = "viop:disposable-test-database"
"""The out-of-band identity a test database must carry (see module docstring)."""

ALLOWED_NAME = re.compile(r"^viop_test(_[a-z0-9]+)*$")
DENIED_ROLES = frozenset({"viop_app", "viop_demo", "viop_demo_app"})
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})

ADVICE = (
    "Integration tests may only touch a disposable test database. Point them at one: "
    "set POSTGRES_DB=viop_test (and unset DATABASE_URL), create it, then authorize it once "
    "with `python -m tests.db_safety authorize`."
)


class UnsafeTestDatabaseError(RuntimeError):
    """A test tried to use a database that is not an authorized disposable one."""


def describe(url: URL) -> str:
    """``host:port/database`` - never a user name's password or a raw URL."""
    return f"{url.host or '?'}:{url.port or '?'}/{url.database or '?'}"


def check_url(url: str | URL) -> URL:
    """Pure checks 1-3 on the effective parsed target. Raises before any connection."""
    parsed = make_url(url) if isinstance(url, str) else url
    target = describe(parsed)
    name = parsed.database or ""
    if not ALLOWED_NAME.fullmatch(name):
        raise UnsafeTestDatabaseError(
            f"refusing database {target!r}: its name is not a disposable test database "
            f"(expected viop_test or viop_test_<suffix>). {ADVICE}"
        )
    if (parsed.username or "") in DENIED_ROLES:
        raise UnsafeTestDatabaseError(
            f"refusing {target!r}: tests must not connect as an application or demo role "
            f"({parsed.username!r}). {ADVICE}"
        )
    if (parsed.host or "localhost") not in LOOPBACK_HOSTS:
        raise UnsafeTestDatabaseError(
            f"refusing {target!r}: tests only target a loopback PostgreSQL. {ADVICE}"
        )
    return parsed


def check_settings(settings: Settings) -> URL:
    """Validate what ``settings`` would really connect to (DATABASE_URL included)."""
    return check_url(settings.sqlalchemy_url)


async def assert_disposable(database: Database) -> None:
    """Checks 1-5 on a live engine. Call before every destructive statement."""
    parsed = check_url(database.engine.url)
    target = describe(parsed)
    async with database.engine.connect() as connection:
        row = (
            await connection.execute(
                text(
                    "SELECT current_database(), "
                    "(SELECT shobj_description(oid, 'pg_database') FROM pg_database "
                    "WHERE datname = current_database())"
                )
            )
        ).one()
    actual, marker = row[0], row[1]
    if actual != parsed.database:
        raise UnsafeTestDatabaseError(
            f"refusing {target!r}: connected to database {actual!r}, not the configured one"
        )
    if marker != MARKER:
        raise UnsafeTestDatabaseError(
            f"refusing {target!r}: the database carries no disposable-test marker. "
            "Authorize it deliberately with `python -m tests.db_safety authorize`."
        )


async def authorize(url: str | URL) -> str:
    """Mark a disposable test database. Refuses a target that fails checks 1-3."""
    from app.adapters.persistence.database import Database

    parsed = check_url(url)
    database = Database(parsed.render_as_string(hide_password=False))
    try:
        async with database.engine.begin() as connection:
            # COMMENT ON cannot take a bind parameter; both values are constants
            # that already passed the name pattern, so formatting them is safe.
            await connection.execute(
                text(f"COMMENT ON DATABASE \"{parsed.database}\" IS '{MARKER}'")
            )
    finally:
        await database.dispose()
    return describe(parsed)


def main(argv: list[str]) -> int:
    from app.core.config import Settings
    from app.core.runtime import configure_event_loop_policy

    # psycopg's async mode cannot run on Windows' default ProactorEventLoop; the
    # selector policy must be installed before the loop is created (CLAUDE.md,
    # platform trap 1).
    configure_event_loop_policy()

    if argv != ["authorize"]:
        print("usage: python -m tests.db_safety authorize", file=sys.stderr)
        return 2
    try:
        authorized = asyncio.run(authorize(Settings().sqlalchemy_url))
    except UnsafeTestDatabaseError as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 1
    print(f"authorized disposable test database {authorized}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
