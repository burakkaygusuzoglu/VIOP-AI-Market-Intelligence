"""The AI context states the same analysis moment as the analysis response (B2).

Measured before the fix: the response's ``analysis_as_of`` was the coverage end
of the newest surviving candle (open time + one interval), while the synthesis
context computed its own value as the newest candle *open* time - one bar
earlier. Two clocks for one analysis, and the one the AI saw was the wrong one.

These tests also pin that temporally excluded evidence never reaches the AI:
a 1D series that extends a year past the analysis moment is dropped by the
coherence policy, and nothing derived from it may appear in the context.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any

from app.api.routes.analysis import _narrated_direction
from app.application.analysis.request import TimeframeDataset
from app.application.synthesis.context import (
    SynthesisContext,
    _analysis_as_of,
    build_synthesis_context,
)
from app.domain.analysis.evidence import EvidenceDirection
from app.domain.analysis.scenarios import ScenarioCase
from app.domain.analysis.timeframes import TimeframeRole
from app.domain.common.enums import Timeframe
from tests.unit.analysis_api.test_temporal_coherence import (
    SNAPSHOT,
    coherent_datasets,
    run,
    series_ending,
)


def context_for(outcome: Any, *, explicit: bool) -> SynthesisContext:
    """Build the context the way the route does."""
    analysis = outcome.analysis
    direction = _narrated_direction(outcome)
    assert analysis is not None
    assert direction is not None
    assessment = next(
        verdict for candidate, verdict in outcome.suitability if candidate is direction
    )
    case = ScenarioCase.BULL if direction is EvidenceDirection.BULLISH else ScenarioCase.BEAR
    scenario = analysis.scenarios.case(case)
    extra = {"analysis_as_of": outcome.identity.analysis_as_of} if explicit else {}
    return build_synthesis_context(
        analysis,
        direction,
        assessment,
        contradictions=analysis.contradictions,
        setup_quality=scenario.quality,
        entry_quality=scenario.entry,
        scenario_set=analysis.scenarios,
        sizing=outcome.risk.sizing,
        **extra,
    )


def leaky_datasets() -> list[TimeframeDataset]:
    leaky = coherent_datasets()
    leaky[0] = TimeframeDataset(
        Timeframe.D1,
        series_ending(Timeframe.D1, count=250, ends_at=SNAPSHOT + timedelta(days=365)),
        "1D",
    )
    return leaky


class TestOneClock:
    async def test_the_context_states_the_response_analysis_moment(self) -> None:
        outcome = await run(coherent_datasets())
        assert outcome.identity.analysis_as_of == SNAPSHOT
        assert context_for(outcome, explicit=True).analysis_as_of == SNAPSHOT

    async def test_the_fallback_uses_the_same_definition(self) -> None:
        """Without the explicit value the context still means coverage end,
        not the newest open time one bar earlier."""
        outcome = await run(coherent_datasets())
        assert _analysis_as_of(outcome.analysis) == outcome.identity.analysis_as_of
        assert context_for(outcome, explicit=False).analysis_as_of == SNAPSHOT

    async def test_future_data_cannot_move_the_context_clock(self) -> None:
        outcome = await run(leaky_datasets())
        assert outcome.identity.analysis_as_of == SNAPSHOT
        assert context_for(outcome, explicit=True).analysis_as_of == SNAPSHOT
        assert context_for(outcome, explicit=False).analysis_as_of == SNAPSHOT


class TestOnlyEligibleEvidence:
    async def test_an_excluded_timeframe_contributes_no_fact(self) -> None:
        clean = context_for(await run(coherent_datasets()), explicit=True)
        leaky = context_for(await run(leaky_datasets()), explicit=True)
        regime = f"_{TimeframeRole.REGIME.value}"

        assert any(fact.name.endswith(regime) for fact in clean.numeric_facts)
        assert not any(fact.name.endswith(regime) for fact in leaky.numeric_facts)
        evidence = leaky.bull_evidence + leaky.bear_evidence + leaky.neutral_evidence
        assert evidence
        assert all(item.timeframe is not Timeframe.D1 for item in evidence)

    async def test_the_excluded_timeframe_changes_nothing_else(self) -> None:
        clean = context_for(await run(coherent_datasets()), explicit=True)
        leaky = context_for(await run(leaky_datasets()), explicit=True)
        regime = f"_{TimeframeRole.REGIME.value}"

        clean_rest = {f.name: f.value for f in clean.numeric_facts if not f.name.endswith(regime)}
        leaky_rest = {f.name: f.value for f in leaky.numeric_facts if not f.name.endswith(regime)}
        indicator = ("RSI_", "ATR_", "ADX_", "VWAP_")
        assert {k: v for k, v in clean_rest.items() if k.startswith(indicator)} == {
            k: v for k, v in leaky_rest.items() if k.startswith(indicator)
        }
