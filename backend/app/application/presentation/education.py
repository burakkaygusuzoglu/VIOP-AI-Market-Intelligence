"""Educational explanations (master spec §7).

Every concept answers the same four questions §7 requires:

    WHAT IS THIS?
    WHY DOES IT MATTER?
    HOW SHOULD I INTERPRET IT?
    WHAT SHOULD I NOT ASSUME?

The fourth is the one that matters most and the one a shorter implementation
would drop. §7 forbids teaching rules like *"RSI > 70 = SELL"*, so every
explanation carries the limitation alongside the reading, and a test asserts
that no explanation contains that shape of advice.

**An explanation is not a claim about the current market.** These are static
definitions; nothing here reads an analysis. `ConceptAvailability` records
whether the project can actually *measure* the concept: `Liquidity` and
`Spread` are in §7's required list but need order-book depth and bid/ask
quotes that this repository does not receive, so they are explained and
explicitly marked `NOT_MEASURED`. A test proves that marker cannot be read as
a live reading.

English is the product language. The Turkish name of each concept remains in
the terminology registry (`terms.py`) for the VİOP glossary.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import StrEnum, unique

from app.application.presentation.terms import TermKey, term


@unique
class Concept(StrEnum):
    """The §7 minimum set, in the order that section lists them."""

    EMA = "EMA"
    SMA = "SMA"
    RSI = "RSI"
    MACD = "MACD"
    ATR = "ATR"
    VWAP = "VWAP"
    ADX = "ADX"
    BOLLINGER_BANDS = "BOLLINGER_BANDS"
    VOLUME = "VOLUME"
    RELATIVE_VOLUME = "RELATIVE_VOLUME"
    OPEN_INTEREST = "OPEN_INTEREST"
    BASIS = "BASIS"
    MARGIN = "MARGIN"
    LEVERAGE = "LEVERAGE"
    RISK_REWARD = "RISK_REWARD"
    SUPPORT = "SUPPORT"
    RESISTANCE = "RESISTANCE"
    BREAKOUT = "BREAKOUT"
    RETEST = "RETEST"
    BOS = "BOS"
    CHOCH = "CHOCH"
    MARKET_REGIME = "MARKET_REGIME"
    LIQUIDITY = "LIQUIDITY"
    SPREAD = "SPREAD"


@unique
class ConceptAvailability(StrEnum):
    """Whether this project can currently measure the concept."""

    MEASURED = "MEASURED"
    """A deterministic engine computes it, so an analysis can report it."""

    NOT_MEASURED = "NOT_MEASURED"
    """Defined here for education only. No data source exists, so no analysis
    reports it, and none may imply that it does."""


@dataclass(frozen=True, slots=True)
class ConceptExplanation:
    """One concept, answering all four §7 questions."""

    concept: Concept
    term_key: TermKey
    what_is_this: str
    why_it_matters: str
    how_to_interpret: str
    what_not_to_assume: str
    availability: ConceptAvailability

    @property
    def name(self) -> str:
        return term(self.term_key).english

    @property
    def turkish_name(self) -> str:
        return term(self.term_key).turkish

    @property
    def bilingual_name(self) -> str:
        return term(self.term_key).bilingual()

    @property
    def is_measured(self) -> bool:
        return self.availability is ConceptAvailability.MEASURED

    @property
    def answers(self) -> tuple[str, str, str, str]:
        """The four answers in §7's order, for a caller that renders them
        uniformly without naming each field."""
        return (
            self.what_is_this,
            self.why_it_matters,
            self.how_to_interpret,
            self.what_not_to_assume,
        )


M = ConceptAvailability.MEASURED
N = ConceptAvailability.NOT_MEASURED

_EXPLANATIONS: dict[Concept, ConceptExplanation] = {
    item.concept: item
    for item in (
        ConceptExplanation(
            Concept.EMA,
            TermKey.EMA,
            "A moving average that gives more weight to recent prices.",
            "It shows the direction of price with the noise of individual candles filtered out.",
            "Price above the average suggests an upward tendency, below it a "
            "downward one. The ordering of short and long averages gives a view "
            "of the trend's direction.",
            "Averages are computed from past prices; they do not know the "
            "future. A crossover on its own is not a buy or sell signal, and it "
            "misleads often in a sideways market.",
            M,
        ),
        ConceptExplanation(
            Concept.SMA,
            TermKey.SMA,
            "The plain average of the closing prices of a fixed number of candles.",
            "It summarises the longer-term tendency simply.",
            "It reacts more slowly than an exponential average, so it gives a "
            "steadier reference for a longer-term view.",
            "Reacting slowly does not make it more accurate, only later. It "
            "reports turning points after the fact.",
            M,
        ),
        ConceptExplanation(
            Concept.RSI,
            TermKey.RSI,
            "A momentum indicator that measures recent gains against recent "
            "losses on a scale of 0 to 100.",
            "It shows whether the pace of a move is increasing or slowing.",
            "High values show buyers have dominated recently, low values that "
            "sellers have. In a strong trend it can stay high or low for a long "
            "time; that is normal.",
            "A high RSI does not mean 'sell' and a low RSI does not mean 'buy'. "
            "In a strong uptrend the indicator can stay high for weeks while "
            "price keeps rising. RSI is a measurement, not a probability.",
            M,
        ),
        ConceptExplanation(
            Concept.MACD,
            TermKey.MACD,
            "Compares the difference between two moving averages with its own average.",
            "It shows the direction of momentum and changes in its strength together.",
            "A histogram above zero indicates upward momentum, below zero downward momentum.",
            "Crossovers are lagging signals and produce many false signals in a "
            "sideways market. On its own it does not make a trading decision.",
            M,
        ),
        ConceptExplanation(
            Concept.ATR,
            TermKey.ATR,
            "Measures how far price has moved, on average, over a given period.",
            "It is used to judge how wide a stop-loss needs to be; as volatility "
            "rises, a tight stop gets caught by noise.",
            "A high value means wide movement, a low value narrow movement. It "
            "measures size, not direction.",
            "ATR shows no direction. A rising ATR does not mean price will rise; "
            "it only says the movement has grown.",
            M,
        ),
        ConceptExplanation(
            Concept.VWAP,
            TermKey.VWAP,
            "The average price weighted by traded volume.",
            "It gives an intraday reference close to the average cost of buyers and sellers.",
            "Price above VWAP shows intraday buyers ahead, below it shows sellers ahead.",
            "In this project VWAP is computed per UTC calendar day, because no "
            "verified exchange session hours are available. This is a "
            "development default and may not match the actual VIOP session.",
            M,
        ),
        ConceptExplanation(
            Concept.ADX,
            TermKey.ADX,
            "Measures the strength of a trend, not its direction.",
            "It helps tell whether the same signal formed in a strong trend or "
            "in a sideways market.",
            "High values point to a strong trend in either direction, low "
            "values to a market without direction.",
            "A high ADX does not mean an uptrend. ADX is also high in a strong "
            "downtrend. Direction has to come from another measurement.",
            M,
        ),
        ConceptExplanation(
            Concept.BOLLINGER_BANDS,
            TermKey.BOLLINGER_BANDS,
            "Draws bands around an average that widen and narrow with price's own volatility.",
            "It shows how extreme price is compared with its own recent history.",
            "Narrowing bands mean volatility is falling, widening bands that it "
            "is rising. Price touching a band means the move is extreme for "
            "that period.",
            "Touching the upper band is not a sell signal and touching the "
            "lower band is not a buy signal. In strong trends price can walk "
            "along a band.",
            M,
        ),
        ConceptExplanation(
            Concept.VOLUME,
            TermKey.VOLUME,
            "The number of contracts that changed hands in a given period.",
            "It shows whether a move is backed by real participation.",
            "A move on high volume reflects the view of more participants; a "
            "move on low volume carries less information.",
            "Volume shows no direction, and high volume does not guarantee "
            "that a move will continue. Missing volume data does not mean "
            "'low volume'; it means no measurement could be made.",
            M,
        ),
        ConceptExplanation(
            Concept.RELATIVE_VOLUME,
            TermKey.RELATIVE_VOLUME,
            "Current volume as a ratio of the same instrument's recent average volume.",
            "Absolute volume differs from instrument to instrument; the ratio makes it comparable.",
            "Values above 1 indicate busier-than-usual participation, values "
            "below 1 quieter-than-usual participation.",
            "High relative volume does not show that a move is in the right "
            "direction; it only says participation is above normal.",
            M,
        ),
        ConceptExplanation(
            Concept.OPEN_INTEREST,
            TermKey.OPEN_INTEREST,
            "The number of futures contracts that have not been closed.",
            "It gives context on whether new money is entering the market or "
            "existing positions are being closed.",
            "Price and open-interest changes have to be read together; open "
            "interest alone does not state a direction.",
            "Open-interest readings are deliberately directionless in this "
            "project. Rising open interest does not mean 'buy', falling open "
            "interest does not mean 'sell'.",
            M,
        ),
        ConceptExplanation(
            Concept.BASIS,
            TermKey.BASIS,
            "The difference between a futures price and the spot price of its underlying.",
            "It shows whether the future trades at a premium or a discount to spot.",
            "A positive basis means the future is more expensive than spot, a "
            "negative basis that it is cheaper. This is context.",
            "A premium does not mean 'will rise', a discount does not mean "
            "'will fall'. Basis produces no direction in this project; it only "
            "provides context.",
            M,
        ),
        ConceptExplanation(
            Concept.MARGIN,
            TermKey.MARGIN,
            "The amount blocked in the account to open a futures position.",
            "It determines how many contracts the account can carry.",
            "Margin is a small part of the total exposure the position "
            "controls. As free margin falls, capacity for new positions falls.",
            "Margin is not the maximum loss. A futures position can lose more "
            "than the margin posted.",
            M,
        ),
        ConceptExplanation(
            Concept.LEVERAGE,
            TermKey.LEVERAGE,
            "The ratio of the exposure a position controls to the size of the account.",
            "It determines how many times over the same price move is reflected in the account.",
            "As leverage rises, profit and loss grow in the same proportion. A "
            "small price move can create a large change in the account.",
            "Leverage is an amplifier, not a source of gains. High leverage "
            "does not increase the chance of winning; it increases how fast "
            "losses accumulate.",
            M,
        ),
        ConceptExplanation(
            Concept.RISK_REWARD,
            TermKey.RISK_REWARD,
            "The distance to the target divided by the distance to the stop-loss.",
            "It shows whether a trade's geometry is reasonable.",
            "A higher ratio means more potential return for the same risk.",
            "This ratio is not a probability of success and is not the same "
            "thing as setup quality. A high ratio does not mean the target will "
            "be reached.",
            M,
        ),
        ConceptExplanation(
            Concept.SUPPORT,
            TermKey.SUPPORT,
            "A zone below price where price has reacted more than once before.",
            "It helps anticipate areas where declines may slow.",
            "It is a zone, not a single level. The more often it has been "
            "touched, the more notable it is.",
            "Support does not guarantee that price will turn there. Support "
            "breaks; that is normal market behaviour.",
            M,
        ),
        ConceptExplanation(
            Concept.RESISTANCE,
            TermKey.RESISTANCE,
            "A zone above price where price has turned back more than once before.",
            "It helps anticipate areas where advances may struggle.",
            "Like support, it is a zone, not an exact price.",
            "Resistance does not guarantee that price will turn there, and "
            "being near resistance does not mean 'sell'.",
            M,
        ),
        ConceptExplanation(
            Concept.BREAKOUT,
            TermKey.BREAKOUT,
            "Price moving outside a support or resistance zone.",
            "It is the first sign that a zone may no longer hold.",
            "A breakout needs confirmation; not every move outside a zone lasts.",
            "Entering at the moment of a breakout is often the worst price. An "
            "unconfirmed breakout is not yet a fact.",
            M,
        ),
        ConceptExplanation(
            Concept.RETEST,
            TermKey.RETEST,
            "Price returning to a broken zone and testing it.",
            "It is one of the most concrete pieces of evidence that a breakout is genuine.",
            "If the zone holds in the new direction the breakout gains "
            "strength; if it fails, the breakout is considered failed.",
            "Not every breakout is retested, and even a successful retest does "
            "not make it certain that the move will continue.",
            M,
        ),
        ConceptExplanation(
            Concept.BOS,
            TermKey.BOS,
            "The market passing its last significant high or low while continuing in "
            "its current direction.",
            "It shows the current structure is continuing.",
            "Passing the previous high in an advance, or the previous low in a "
            "decline, means the structure continues.",
            "A break of structure is not a buy or sell order. It says the "
            "structure continues, not how far the move will go.",
            M,
        ),
        ConceptExplanation(
            Concept.CHOCH,
            TermKey.CHOCH,
            "The first structural sign that the market has changed direction.",
            "It shows early that the current direction is weakening.",
            "Breaking the last low in a rising structure, or exceeding the "
            "last high in a falling structure, counts as a change of character.",
            "A change of character does not prove the trend has fully "
            "reversed. On lower timeframes it can appear at every pullback.",
            M,
        ),
        ConceptExplanation(
            Concept.MARKET_REGIME,
            TermKey.MARKET_REGIME,
            "A classification of the kind of behaviour the market is in: "
            "trend, range, breakout or uncertain.",
            "The same indicator means different things in different regimes.",
            "In a trend regime the direction is followed; in a range the zone "
            "boundaries matter more.",
            "A regime is not a forecast; it classifies behaviour so far and "
            "can change. 'Uncertain' is a valid answer, not an error.",
            M,
        ),
        ConceptExplanation(
            Concept.LIQUIDITY,
            TermKey.LIQUIDITY,
            "How easily an instrument can be traded without moving its price much.",
            "In low liquidity the cost of entering and exiting is higher than expected.",
            "A deep order book and a narrow spread indicate high liquidity.",
            "Liquidity is not measured in this project. No order-book depth "
            "data is received, so no analysis says anything about liquidity; "
            "this explanation is for education only.",
            N,
        ),
        ConceptExplanation(
            Concept.SPREAD,
            TermKey.SPREAD,
            "The difference between the best bid and the best ask.",
            "It is the hidden cost incurred the moment a trade is entered.",
            "A narrow spread means low trading cost, a wide spread high cost.",
            "The spread is not measured in this project. No bid/ask quotes are "
            "received, so no analysis says anything about the spread; this "
            "explanation is for education only.",
            N,
        ),
    )
}


def explain(concept: Concept) -> ConceptExplanation:
    """The explanation for ``concept``.

    Every member of `Concept` has one; a test asserts the registry covers the
    §7 list completely, so this cannot raise in practice.
    """
    return _EXPLANATIONS[concept]


def all_concepts() -> tuple[ConceptExplanation, ...]:
    """Every explanation, in §7's declaration order."""
    return tuple(_EXPLANATIONS[concept] for concept in Concept)


def measured_concepts() -> tuple[ConceptExplanation, ...]:
    """Concepts an analysis can actually report on."""
    return tuple(item for item in all_concepts() if item.is_measured)


def unmeasured_concepts() -> tuple[ConceptExplanation, ...]:
    """Concepts defined for education only, with no data source."""
    return tuple(item for item in all_concepts() if not item.is_measured)
