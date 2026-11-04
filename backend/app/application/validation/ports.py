"""What validation needs from storage, stated as its own ports (Part 2).

Validation may not import the replay, shadow or paper services (an import
contract says so). It asks for exactly what it reads through these ports, and
adapters in ``app.adapters`` bridge them to the existing stores. Every port is
read-only except the two append-only journals validation owns: the
decision-time regime evidence and the published validation results.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol, runtime_checkable

from app.domain.common.enums import Timeframe
from app.domain.market.candle import Candle
from app.domain.shadow.decision import ShadowDecision
from app.domain.shadow.outcome import ShadowOutcomeRecord
from app.domain.validation.regime_evidence import DecisionRegime

__all__ = [
    "DatasetCandles",
    "RegimeEvidenceStore",
    "ShadowJournalReader",
    "ShadowRunFacts",
    "StoredValidation",
    "ValidationConflictError",
    "ValidationStore",
    "ValidationStoreUnavailableError",
    "ValidationSummary",
]


class ValidationStoreUnavailableError(RuntimeError):
    """Storage could not be reached. Carries no connection detail."""


class ValidationConflictError(RuntimeError):
    """An identity is already held with different content."""

    def __init__(self, code: str, detail: str) -> None:
        super().__init__(detail)
        self.code = code
        self.detail = detail


@runtime_checkable
class DatasetCandles(Protocol):
    """Read-only candles of an immutable stored dataset."""

    async def timeframes(self, dataset_id: str) -> tuple[Timeframe, ...]: ...

    async def confirmed(
        self, dataset_id: str, timeframe: Timeframe, *, until: datetime, limit: int
    ) -> tuple[Candle, ...]:
        """The most recent ``limit`` candles whose coverage ended at or before
        ``until``, in chronological order. Nothing later is ever read."""
        ...


@runtime_checkable
class RegimeEvidenceStore(Protocol):
    """Append-only: the first classification of a decision is the one kept."""

    async def get_many(self, run_id: str) -> Mapping[int, DecisionRegime]: ...

    async def append(self, regimes: Sequence[DecisionRegime]) -> int:
        """Write those not yet held. Returns how many were new."""
        ...


@dataclass(frozen=True, slots=True)
class ShadowRunFacts:
    """What validation needs to know about a shadow run to compare with it."""

    run_id: str
    dataset_id: str
    instrument: str
    strategy_id: str
    strategy_version: str
    strategy_parameters: Mapping[str, str]
    driver: Timeframe
    first_boundary: datetime | None
    last_boundary: datetime | None


@runtime_checkable
class ShadowJournalReader(Protocol):
    """Reads a persisted shadow journal. Cannot write one."""

    async def run(self, run_id: str) -> ShadowRunFacts | None: ...

    async def entries(self, run_id: str, *, limit: int) -> tuple[ShadowDecision, ...] | None:
        """Every journal entry, or ``None`` when there are more than ``limit``."""
        ...

    async def outcomes(
        self, run_id: str, *, limit: int
    ) -> tuple[ShadowOutcomeRecord, ...] | None: ...


@dataclass(frozen=True, slots=True)
class ValidationSummary:
    validation_id: str
    key: str
    dataset_id: str
    symbol: str
    strategy_id: str
    strategy_version: str
    holdout_trades: int
    created_at: datetime


@dataclass(frozen=True, slots=True)
class StoredValidation:
    summary: ValidationSummary
    configuration_digest: str
    document: Mapping[str, Any]
    """The published result, as a JSON document. Never edited."""


@runtime_checkable
class ValidationStore(Protocol):
    async def find(self, key: str) -> StoredValidation | None: ...

    async def save(self, stored: StoredValidation) -> StoredValidation:
        """Publish once. The same key and digest return the held result; the
        same key with another digest is a :class:`ValidationConflictError`."""
        ...

    async def get(self, validation_id: str) -> StoredValidation | None: ...

    async def page(
        self, *, offset: int, limit: int
    ) -> tuple[tuple[ValidationSummary, ...], int]: ...
