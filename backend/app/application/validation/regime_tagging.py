"""Decision-time regimes for a backtest run's entries (Part 2).

For each ``ENTERED`` decision of a run, the regime is classified by the
existing analysis orchestrator from the candles of the chosen timeframe whose
coverage ended **at or before the decision boundary** - the same availability
rule the runner and replay use, enforced by the dataset store's own query.
The dataset is immutable (Phase 11), so the inputs are exactly what the
strategy could have seen.

Each classification is appended to the regime-evidence journal. The journal
keeps the first entry for a decision: re-tagging returns what was written,
so a later run of the classifier - after a correction, a code change or with
more data - cannot rewrite a regime a published result was built on.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from app.application.analysis.orchestrator import run_analysis
from app.application.analysis.request import AnalysisRequest, TimeframeDataset
from app.application.analysis.serialisation import candles_to_csv
from app.application.backtest.ports import StoredRun
from app.application.ports.market_data import CandleTextParser
from app.application.validation.ports import DatasetCandles, RegimeEvidenceStore
from app.domain.backtest.run import DecisionOutcome
from app.domain.common.enums import Timeframe
from app.domain.validation.regime_evidence import DecisionRegime

__all__ = ["DEFAULT_REGIME_TIMEFRAME", "MAX_REGIME_CANDLES", "RegimeTagger"]

_LOG = logging.getLogger(__name__)

DEFAULT_REGIME_TIMEFRAME = Timeframe.D1
"""The timeframe the analysis orchestrator assigns the REGIME role
(master spec section 10) - the regime Shadow records. A request may name
another timeframe the dataset holds; the choice is part of the result."""

MAX_REGIME_CANDLES = 2_500
"""The analysis row limit. The most recent confirmed candles are read; the
bound is deterministic and recorded through ``candle_count``."""


class _AsOf:
    def __init__(self, moment: datetime) -> None:
        self._moment = moment

    def now(self) -> datetime:
        return self._moment


class RegimeTagger:
    def __init__(
        self,
        *,
        candles: DatasetCandles,
        parser: CandleTextParser,
        store: RegimeEvidenceStore,
    ) -> None:
        self._candles = candles
        self._parser = parser
        self._store = store

    async def tag(self, run: StoredRun, timeframe: Timeframe) -> dict[str, DecisionRegime]:
        """Position id -> the decision-time regime of the decision that opened it."""
        if run.result is None:
            return {}
        held = dict(await self._store.get_many(run.run_id))
        new: list[DecisionRegime] = []
        for decision in run.result.decisions:
            if decision.outcome is not DecisionOutcome.ENTERED or decision.position_id is None:
                continue
            if decision.sequence in held:
                continue
            new.append(
                await self._classify(
                    run, decision.sequence, decision.position_id, decision.as_of, timeframe
                )
            )
        if new:
            await self._store.append(new)
            held = dict(await self._store.get_many(run.run_id))
        return {regime.position_id: regime for regime in held.values()}

    async def _classify(
        self,
        run: StoredRun,
        sequence: int,
        position_id: str,
        decided_at: datetime,
        timeframe: Timeframe,
    ) -> DecisionRegime:
        def unknown(reason: str, count: int = 0, through: datetime | None = None) -> DecisionRegime:
            return DecisionRegime(
                run_id=run.run_id,
                decision_sequence=sequence,
                position_id=position_id,
                decided_at=decided_at,
                timeframe=timeframe,
                regime=None,
                reason=reason,
                inputs_through=through,
                candle_count=count,
                dataset_id=run.dataset_id,
            )

        confirmed = await self._candles.confirmed(
            run.dataset_id, timeframe, until=decided_at, limit=MAX_REGIME_CANDLES
        )
        if not confirmed:
            return unknown(f"no {timeframe.value} candle had closed by the decision")
        through = confirmed[-1].open_time + timedelta(minutes=timeframe.minutes)
        try:
            outcome = await run_analysis(
                AnalysisRequest(
                    symbol=run.symbol,
                    datasets=(
                        TimeframeDataset(
                            timeframe=timeframe,
                            content=candles_to_csv(confirmed),
                            source_name=f"regime at decision {timeframe.value}",
                        ),
                    ),
                ),
                parser=self._parser,
                clock=_AsOf(decided_at),
                contracts=None,
            )
        except Exception as error:  # noqa: BLE001 - an unknown regime is an answer
            _LOG.warning(
                "decision regime unavailable",
                extra={"run_id": run.run_id, "error_type": type(error).__name__},
            )
            return unknown(
                f"the analysis could not classify this decision ({type(error).__name__})",
                len(confirmed),
                through,
            )
        view = None
        if outcome.analysis is not None:
            view = next(
                (v for v in outcome.analysis.views.views if v.series.timeframe is timeframe), None
            )
        if view is None:
            return unknown(
                "the analysis produced no view of this timeframe from the confirmed candles",
                len(confirmed),
                through,
            )
        assessment = view.structure.regime
        return DecisionRegime(
            run_id=run.run_id,
            decision_sequence=sequence,
            position_id=position_id,
            decided_at=decided_at,
            timeframe=timeframe,
            regime=assessment.regime,
            reason=f"classified from {len(confirmed)} confirmed {timeframe.value} candles",
            inputs_through=through,
            candle_count=len(confirmed),
            dataset_id=run.dataset_id,
        )
