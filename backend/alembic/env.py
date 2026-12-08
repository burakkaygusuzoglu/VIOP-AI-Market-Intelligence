"""Alembic environment.

The connection URL comes from application settings, never from alembic.ini,
so that credentials stay in the environment.
"""

from __future__ import annotations

import asyncio
import os
from logging.config import fileConfig
from typing import Any

from alembic import context
from sqlalchemy import pool, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import async_engine_from_config

from app.adapters.persistence import (
    backtest_models,  # noqa: F401  (registers Phase 12 tables)
    fact_models,  # noqa: F401  (registers Phase 15 tables)
    journal_models,  # noqa: F401  (registers Phase 10 table)
    paper_models,  # noqa: F401  (registers Phase 9 tables)
    replay_models,  # noqa: F401  (registers Phase 11 tables)
    shadow_models,  # noqa: F401  (registers Phase 14 tables)
    validation_models,  # noqa: F401  (registers strategy-validation tables)
)
from app.adapters.persistence.base import Base
from app.core.config import get_settings
from app.core.runtime import configure_event_loop_policy

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

settings = get_settings()
config.set_main_option("sqlalchemy.url", settings.sqlalchemy_url)

target_metadata = Base.metadata


def run_migrations_offline() -> None:
    """Emit SQL without connecting to a database."""
    context.configure(
        url=settings.sqlalchemy_url,
        target_metadata=target_metadata,
        literal_binds=True,
        compare_type=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


DISPOSABLE_MARKER = "viop:disposable-test-database"
"""Must equal ``tests.db_safety.MARKER`` (a unit test pins the two together)."""

ALLOW_DOWNGRADE_ENV = "VIOP_ALLOW_DOWNGRADE"
"""An operator who really means to downgrade a non-test database names it here."""


def _refuse_unconsented_downgrade(*, ctx: Any, step: Any, heads: Any, run_args: Any) -> None:
    """A downgrade drops tables, and with them financial records.

    Allowed only on a database carrying the disposable-test marker (CI's round
    trip, ``python -m tests.db_safety authorize``) or one an operator named in
    ``VIOP_ALLOW_DOWNGRADE``. Runs inside the migration transaction, so raising
    here rolls back every statement of the downgrade (PostgreSQL DDL is
    transactional) - nothing is dropped.
    """
    if step.is_upgrade:
        return
    name, marker = ctx.connection.execute(
        text(
            "SELECT current_database(), (SELECT shobj_description(oid, 'pg_database') "
            "FROM pg_database WHERE datname = current_database())"
        )
    ).one()
    if marker == DISPOSABLE_MARKER or os.environ.get(ALLOW_DOWNGRADE_ENV) == name:
        return
    raise RuntimeError(
        f"refusing to downgrade database {name!r}: a downgrade drops tables and their "
        f"records. Set {ALLOW_DOWNGRADE_ENV}={name} to confirm it deliberately."
    )


def do_run_migrations(connection: Connection) -> None:
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        on_version_apply=_refuse_unconsented_downgrade,
    )
    with context.begin_transaction():
        context.run_migrations()


async def run_async_migrations() -> None:
    connectable = async_engine_from_config(
        config.get_section(config.config_ini_section, {}),
        prefix="sqlalchemy.",
        poolclass=pool.NullPool,
    )
    async with connectable.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await connectable.dispose()


def run_migrations_online() -> None:
    # Platform trap 1 (CLAUDE.md): psycopg's async mode cannot run on Windows'
    # default ProactorEventLoop. A no-op on Linux, where the container runs this.
    configure_event_loop_policy()
    asyncio.run(run_async_migrations())


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
