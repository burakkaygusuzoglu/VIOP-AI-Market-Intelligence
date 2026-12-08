"""Which runner produced a stored run - derived, never stored, never guessed.

The runner version is an input to the configuration fingerprint, and a stored
run keeps every other input beside it. So the version that produced a run is
the one whose recomputed fingerprint equals the stored one. No column, no
migration, and no rewriting of a historical row: a ``v1`` run stays exactly as
it was written and is *labelled* as ``v1`` when it is read.

One input does not survive storage verbatim. The fingerprint hashed the product
snapshot as the codec produced it, nested mappings in the codec's own key order;
JSONB stores objects with its own key order. So the stored snapshot is first
restored and re-frozen through the same codec, which reproduces the original
form exactly (the codec contract: ``restore`` returns an equal policy).

``None`` means no known version reproduces the fingerprint, or the snapshot can
no longer be restored. That is reported as it is - unattributed - rather than
assumed to be current.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from app.application.backtest.ports import StoredRun
from app.application.ports.paper import ProductSnapshotCodec, ProductSnapshotError
from app.domain.backtest.fingerprint import configuration_fingerprint
from app.domain.backtest.run import KNOWN_RUNNER_VERSIONS


def _canonical_snapshot(
    stored: Mapping[str, Any] | None, codec: ProductSnapshotCodec
) -> dict[str, str] | None:
    if stored is None:
        return {}
    try:
        frozen = codec.snapshot(codec.restore(stored))
    except ProductSnapshotError:
        return None
    return {key: str(value) for key, value in sorted(frozen.items())}


def runner_version_of(run: StoredRun, codec: ProductSnapshotCodec) -> str | None:
    """The known runner version whose fingerprint matches ``run``, if any."""
    snapshot = _canonical_snapshot(run.product_snapshot, codec)
    if snapshot is None:
        return None
    for version in reversed(KNOWN_RUNNER_VERSIONS):
        candidate = configuration_fingerprint(
            dataset_id=run.dataset_id,
            symbol=run.symbol,
            driver=run.driver.value,
            interval_start=run.interval_start,
            interval_end=run.interval_end,
            strategy_id=run.strategy_id,
            strategy_version=run.strategy_version,
            strategy_parameters=run.strategy_parameters,
            simulation=run.simulation,
            risk=run.risk,
            product_snapshot=snapshot,
            runner_version=version,
        )
        if candidate == run.configuration:
            return version
    return None


__all__ = ["runner_version_of"]
