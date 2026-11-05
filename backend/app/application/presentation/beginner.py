"""Level 1: the simple explanation (master spec §5, §8).

§5's instruction is concrete. Instead of

    EMA20 > EMA50 > EMA200 · RSI 61.3 · ADX 28

say

    "The trend supports buyers."
    "Momentum is positive."
    "Trend strength is moderate."

Every sentence below is a **translation of a fused evidence group**, never a
fresh reading of the market. The builder holds no indicator series, computes
nothing, and cannot mention a value the engines did not produce - it carries
the evidence items and lets `Statement` enforce that each sentence has one.

Three rules shape the wording.

**Simplify without softening.** A range is reported as a range, a contradiction
as a contradiction. §2 forbids manufacturing confidence, and a beginner is the
reader most likely to be harmed by it.

**Missing stays missing.** An unavailable group becomes a sentence saying so.
It never becomes silence, and it never becomes "neutral" - a gap in the data
is not a balanced market.

**No action, ever.** Nothing here says buy, sell, enter, exit or wait. §25's
decision belongs to a later phase; this layer describes.
"""

from __future__ import annotations

from app.application.presentation.statements import (
    SimpleExplanation,
    Statement,
    StatementTone,
    StatementTopic,
)
from app.application.presentation.terms import TermKey, label
from app.domain.analysis.contradictions import ContradictionSeverity
from app.domain.analysis.engine import MultiTimeframeAnalysis
from app.domain.analysis.evidence import EvidenceCategory, EvidenceDirection, EvidenceStrength
from app.domain.analysis.fusion import EvidenceGroup
from app.domain.analysis.quality import SetupQuality
from app.domain.analysis.scenarios import ScenarioState
from app.domain.analysis.timeframes import TimeframeRole

_STRENGTH_WORD: dict[EvidenceStrength, str] = {
    EvidenceStrength.WEAK: "low",
    EvidenceStrength.MODERATE: "moderate",
    EvidenceStrength.STRONG: "high",
}

_ROLE_WORD: dict[TimeframeRole, str] = {
    TimeframeRole.REGIME: "the overall picture",
    TimeframeRole.BIAS: "the main direction",
    TimeframeRole.SETUP: "the setup",
    TimeframeRole.ENTRY: "entry timing",
}


def build_simple_explanation(analysis: MultiTimeframeAnalysis) -> SimpleExplanation:
    """Describe ``analysis`` in plain language, sentence by sentence.

    Deterministic in content and order: the builders run in a fixed sequence
    and each reads the fused groups in the order fusion emitted them.
    """
    statements: list[Statement] = []
    statements.extend(_trend(analysis))
    statements.extend(_momentum(analysis))
    statements.extend(_structure(analysis))
    statements.extend(_regime(analysis))
    statements.extend(_levels(analysis))
    statements.extend(_timeframes(analysis))
    statements.extend(_contradictions(analysis))
    statements.extend(_setup(analysis))
    statements.extend(_gaps(analysis))
    return SimpleExplanation(statements=tuple(statements))


def _bias_group(
    analysis: MultiTimeframeAnalysis, category: EvidenceCategory
) -> EvidenceGroup | None:
    """The group a beginner sentence should speak for.

    Prefers the directional-bias timeframe, because §10 makes 1H the primary
    directional read, and falls back to the broadest role available so a
    partial analysis still says something true.
    """
    for role in (TimeframeRole.BIAS, TimeframeRole.REGIME, TimeframeRole.SETUP):
        group = analysis.fused.group_for(role, category)
        if group is not None:
            return group
    return None


def _on(group: EvidenceGroup) -> str:
    """The "On 1H, " prefix that says which timeframe a sentence describes.

    Not decoration. A sentence reading *"The trend supports sellers"* while
    the daily chart is bullish is true of one timeframe and misleading as a
    summary, and a beginner is exactly the reader who will take it as the
    whole picture. Naming the timeframe costs three characters and removes the
    ambiguity; the agreement and contradiction sentences then say how the
    timeframes relate.
    """
    timeframe = group.items[0].timeframe
    return f"On {timeframe.value}, " if timeframe is not None else ""


def _sentence(text: str) -> str:
    """Capitalise the first letter: the timeframe prefix may be absent."""
    return text[:1].upper() + text[1:]


def _tone(direction: EvidenceDirection) -> StatementTone:
    if direction is EvidenceDirection.BULLISH:
        return StatementTone.SUPPORTIVE
    if direction is EvidenceDirection.BEARISH:
        return StatementTone.OPPOSING
    if direction is EvidenceDirection.UNAVAILABLE:
        return StatementTone.UNAVAILABLE
    return StatementTone.NEUTRAL


def _trend(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """§5's worked example, in both halves: direction and strength."""
    group = _bias_group(analysis, EvidenceCategory.TREND)
    if group is None:
        return ()

    where = _on(group)
    if group.direction is EvidenceDirection.BULLISH:
        text = _sentence(f"{where}the trend supports buyers.")
    elif group.direction is EvidenceDirection.BEARISH:
        text = _sentence(f"{where}the trend supports sellers.")
    elif group.direction is EvidenceDirection.NEUTRAL:
        text = _sentence(f"{where}the trend does not currently favour either side.")
    else:
        text = _sentence(f"{where}the trend cannot be calculated: not enough data.")

    found = [
        Statement(
            topic=StatementTopic.TREND,
            tone=_tone(group.direction),
            text=text,
            evidence=group.items,
            timeframe=group.items[0].timeframe,
            role=group.role,
        )
    ]

    if group.strength is not None:
        found.append(
            Statement(
                topic=StatementTopic.TREND_STRENGTH,
                tone=StatementTone.NEUTRAL,
                text=_sentence(f"{where}trend strength is {_STRENGTH_WORD[group.strength]}."),
                evidence=group.items,
                timeframe=group.items[0].timeframe,
                role=group.role,
            )
        )
    return tuple(found)


def _momentum(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    group = _bias_group(analysis, EvidenceCategory.MOMENTUM)
    if group is None:
        return ()

    where = _on(group)
    if group.direction is EvidenceDirection.BULLISH:
        text = _sentence(f"{where}momentum is positive.")
    elif group.direction is EvidenceDirection.BEARISH:
        text = _sentence(f"{where}momentum is negative.")
    elif group.direction is EvidenceDirection.NEUTRAL:
        text = _sentence(f"{where}momentum is flat.")
    else:
        text = _sentence(
            f"{where}momentum cannot be calculated: the indicators are still warming up."
        )

    return (
        Statement(
            topic=StatementTopic.MOMENTUM,
            tone=_tone(group.direction),
            text=text,
            evidence=group.items,
            timeframe=group.items[0].timeframe,
            role=group.role,
        ),
    )


def _structure(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    group = _bias_group(analysis, EvidenceCategory.STRUCTURE)
    if group is None:
        return ()

    name = label(TermKey.MARKET_STRUCTURE).lower()
    where = _on(group)
    if group.direction is EvidenceDirection.BULLISH:
        text = _sentence(f"{where}{name} is bullish: highs and lows are moving up.")
    elif group.direction is EvidenceDirection.BEARISH:
        text = _sentence(f"{where}{name} is bearish: highs and lows are moving down.")
    elif group.direction is EvidenceDirection.NEUTRAL:
        text = _sentence(f"{where}{name} shows no clear direction.")
    else:
        text = _sentence(f"{where}there are not enough confirmed highs and lows for {name}.")

    return (
        Statement(
            topic=StatementTopic.STRUCTURE,
            tone=_tone(group.direction),
            text=text,
            evidence=group.items,
            timeframe=group.items[0].timeframe,
            role=group.role,
        ),
    )


def _regime(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    group = _bias_group(analysis, EvidenceCategory.REGIME)
    if group is None:
        return ()

    name = label(TermKey.MARKET_REGIME).lower()
    where = _on(group)
    if group.direction is EvidenceDirection.BULLISH:
        text = _sentence(f"{where}the {name} is pointing up.")
    elif group.direction is EvidenceDirection.BEARISH:
        text = _sentence(f"{where}the {name} is pointing down.")
    else:
        text = _sentence(f"{where}the {name} is not leaning to either side.")

    return (
        Statement(
            topic=StatementTopic.REGIME,
            tone=_tone(group.direction),
            text=text,
            evidence=group.items,
            timeframe=group.items[0].timeframe,
            role=group.role,
        ),
    )


def _levels(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """Nearby zones, named as areas rather than prices.

    No number is quoted here on purpose: §13 treats a zone as a band, and a
    beginner shown a single price reads it as a guarantee. The exact
    boundaries are in the Pro layer.
    """
    found: list[Statement] = []
    for group in analysis.fused.groups:
        if group.category is not EvidenceCategory.LEVEL or not group.is_directional:
            continue
        where = _on(group)
        if group.direction is EvidenceDirection.BEARISH:
            text = _sentence(
                f"{where}price is near a significant {label(TermKey.RESISTANCE).lower()} "
                "zone; an advance may struggle here."
            )
        else:
            text = _sentence(
                f"{where}price is near a significant {label(TermKey.SUPPORT).lower()} "
                "zone; a decline may slow here."
            )
        found.append(
            Statement(
                topic=StatementTopic.LEVEL,
                tone=StatementTone.NEUTRAL,
                text=text,
                evidence=group.items,
                timeframe=group.items[0].timeframe,
                role=group.role,
            )
        )
    return tuple(found)


def _timeframes(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """Whether the timeframes agree, and the pullback case §10 cares about."""
    found: list[Statement] = []
    readings = [item for item in analysis.contradictions.readings if item.is_directional]

    if len(readings) >= 2:
        directions = {item.direction for item in readings}
        evidence = tuple(item for reading in readings for item in reading.evidence)
        if len(directions) == 1:
            text = "The timeframes point in the same direction."
            tone = StatementTone.SUPPORTIVE
        else:
            text = "The timeframes point in different directions."
            tone = StatementTone.CAUTION
        found.append(
            Statement(
                topic=StatementTopic.TIMEFRAME_AGREEMENT,
                tone=tone,
                text=text,
                evidence=evidence,
            )
        )

    for pullback in analysis.contradictions.pullbacks:
        reading = analysis.contradictions.reading_for(pullback.role)
        if reading is None:
            continue
        found.append(
            Statement(
                topic=StatementTopic.PULLBACK,
                tone=StatementTone.NEUTRAL,
                text=(
                    f"{pullback.timeframe.value} is moving against the trend in the short term. "
                    "Because the higher timeframes agree, this is treated as a "
                    f"{label(TermKey.PULLBACK).lower()}; it does not mean the main "
                    "direction has changed."
                ),
                evidence=reading.evidence,
                timeframe=pullback.timeframe,
                role=pullback.role,
            )
        )
    return tuple(found)


def _contradictions(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """Conflicts, surfaced rather than smoothed over.

    Only the most severe is turned into a sentence: §17 requires the conflict
    to be visible, and repeating one logical disagreement in several sentences
    would make it look like several problems.
    """
    conflicts = analysis.contradictions.contradictions
    if not conflicts:
        return ()

    worst = max(conflicts, key=lambda item: item.severity.rank)
    if worst.severity is ContradictionSeverity.MAJOR:
        text = (
            "The higher timeframes contradict each other. In this situation no "
            "signal on a lower timeframe resolves the contradiction."
        )
    elif worst.severity is ContradictionSeverity.MODERATE:
        text = "There is a notable contradiction between the timeframes."
    else:
        text = "There are minor contradictions in the evidence; both sides are reported."

    return (
        Statement(
            topic=StatementTopic.CONTRADICTION,
            tone=StatementTone.CAUTION,
            text=text,
            evidence=worst.evidence,
        ),
    )


def _quality_word(score: int) -> str:
    """A band, not a number. The exact score stays in the Pro layer."""
    if score >= 70:
        return "strong"
    if score >= 40:
        return "moderate"
    return "weak"


def _setup(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """The two directional cases, as coherence bands with the §19 caveat."""
    found: list[Statement] = []
    for scenario, side in (
        (analysis.scenarios.bull, "bullish"),
        (analysis.scenarios.bear, "bearish"),
    ):
        quality: SetupQuality | None = scenario.quality
        if quality is None or scenario.state is ScenarioState.UNAVAILABLE:
            continue
        evidence = tuple(item for group in scenario.supporting for item in group.items)
        if not evidence:
            continue
        found.append(
            Statement(
                topic=StatementTopic.SETUP,
                tone=StatementTone.NEUTRAL,
                text=(
                    f"Evidence consistency for the {side} scenario is "
                    f"{_quality_word(quality.score)}. This is not a probability of success; "
                    "it only shows how well the available evidence agrees."
                ),
                evidence=evidence,
            )
        )

        if scenario.state is ScenarioState.WAITING_FOR_CONFIRMATION:
            outstanding = scenario.outstanding_requirements
            found.append(
                Statement(
                    topic=StatementTopic.ENTRY,
                    tone=StatementTone.NEUTRAL,
                    text=(f"The {side} scenario has {len(outstanding)} condition(s) not yet met."),
                    evidence=evidence,
                )
            )
    return tuple(found)


def _gaps(analysis: MultiTimeframeAnalysis) -> tuple[Statement, ...]:
    """What could not be measured, said out loud.

    The one topic allowed to carry no evidence, because the absence is the
    fact. Silence here would let a partial analysis read as a complete one.
    """
    found: list[Statement] = []
    for role in analysis.views.missing_roles:
        found.append(
            Statement(
                topic=StatementTopic.DATA_GAP,
                tone=StatementTone.UNAVAILABLE,
                text=(
                    f"No {analysis.policy.timeframe_for(role).value} data; "
                    f"{_ROLE_WORD[role]} could not be assessed."
                ),
                role=role,
            )
        )

    unavailable = {
        group.category
        for group in analysis.fused.groups
        if group.direction is EvidenceDirection.UNAVAILABLE
    }
    for category in sorted(unavailable, key=lambda item: item.value):
        found.append(
            Statement(
                topic=StatementTopic.DATA_GAP,
                tone=StatementTone.UNAVAILABLE,
                text=(
                    f"{category.value} cannot be measured right now. This does not "
                    "mean the measurement is neutral."
                ),
            )
        )
    return tuple(found)
