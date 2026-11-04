"""Read-only adapters: stored dataset candles and persisted shadow journals.

Validation cannot import the replay or shadow services; these adapters give
it exactly the reads it needs through its own ports, and nothing that writes.
"""

from __future__ import annotations

from datetime import datetime

from app.application.replay.ports import ReplayStore
from app.application.shadow.ports import ShadowJournalStore
from app.application.validation.ports import ShadowRunFacts
from app.domain.common.enums import Timeframe
from app.domain.market.candle import Candle
from app.domain.shadow.decision import ShadowDecision
from app.domain.shadow.outcome import ShadowOutcomeRecord

__all__ = ["ReplayDatasetCandles", "StoredShadowJournal"]

_PAGE = 500


class ReplayDatasetCandles:
    """Candles of an immutable dataset, bounded by coverage end in the query."""

    def __init__(self, replay: ReplayStore) -> None:
        self._replay = replay

    async def timeframes(self, dataset_id: str) -> tuple[Timeframe, ...]:
        dataset = await self._replay.get_dataset(dataset_id)
        if dataset is None:
            return ()
        return tuple(item.timeframe for item in dataset.timeframes if item.rows > 0)

    async def confirmed(
        self, dataset_id: str, timeframe: Timeframe, *, until: datetime, limit: int
    ) -> tuple[Candle, ...]:
        # ``newest_first`` chooses *which* candles survive the limit (the most
        # recent); the store still returns them in chronological order.
        return await self._replay.candles(
            dataset_id, timeframe, until=until, limit=limit, newest_first=True
        )


class StoredShadowJournal:
    """A persisted shadow journal, read in bounded pages. Never written."""

    def __init__(self, store: ShadowJournalStore) -> None:
        self._store = store

    async def run(self, run_id: str) -> ShadowRunFacts | None:
        stored = await self._store.get_run(run_id)
        if stored is None:
            return None
        return ShadowRunFacts(
            run_id=stored.run_id,
            dataset_id=stored.source_id,
            instrument=stored.instrument_label,
            strategy_id=stored.strategy_id,
            strategy_version=stored.strategy_version,
            strategy_parameters=dict(stored.strategy_parameters),
            driver=stored.driver,
            first_boundary=stored.first_boundary,
            last_boundary=stored.last_boundary,
        )

    async def entries(self, run_id: str, *, limit: int) -> tuple[ShadowDecision, ...] | None:
        items: list[ShadowDecision] = []
        after = 0
        while True:
            page, total = await self._store.read_entries(run_id, after_sequence=after, limit=_PAGE)
            if total > limit:
                return None
            items.extend(page)
            if len(page) < _PAGE:
                return tuple(items)
            after = page[-1].sequence

    async def outcomes(self, run_id: str, *, limit: int) -> tuple[ShadowOutcomeRecord, ...] | None:
        items: list[ShadowOutcomeRecord] = []
        after = 0
        while True:
            page, total = await self._store.read_outcomes(run_id, after_sequence=after, limit=_PAGE)
            if total > limit:
                return None
            items.extend(page)
            if len(page) < _PAGE:
                return tuple(items)
            after = page[-1].sequence
