"""Integration fixtures. Phase 9 paper-trading fixtures live in ``paper_support``."""

from collections.abc import Iterator

import pytest

from tests.db_safety import UnsafeTestDatabaseError
from tests.integration.paper_support import authorized_settings, database, migrated

__all__ = ["database", "migrated"]


@pytest.fixture(scope="session", autouse=True)
def _integration_target_is_authorized() -> Iterator[None]:
    """Refuse every integration test while the target is not a disposable database.

    Runs before any test, before reachability is even probed. Refusal is a
    **failure**, never a skip: a skip would let a misconfigured run look green
    (or look "no database here") while a different configuration, one keystroke
    away, empties real data.
    """
    try:
        authorized_settings()
    except UnsafeTestDatabaseError as error:
        pytest.fail(f"integration tests refused: {error}", pytrace=False)
    yield
