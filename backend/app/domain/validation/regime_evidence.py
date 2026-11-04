"""The regime a decision was made in, and the proof it was knowable then.

A trade's regime must be the one available **at its decision boundary** - not
recomputed with later candles, not read from the trade's outcome, not taken
at its close, not derived from the whole dataset. A :class:`DecisionRegime`
therefore carries, beside the regime, the evidence of when its inputs ended:

* ``decided_at`` - the market boundary the strategy decided at;
* ``inputs_through`` - the coverage end of the last candle the classifier
  read. The constructor refuses a value later than ``decided_at``: a regime
  that read a candle still forming at the decision cannot exist;
* ``candle_count`` and ``timeframe`` - what it read;
* ``rules`` - which classifier and which version produced it.

The classifier is the existing one: the analysis orchestrator over a
confirmed prefix, whose view of the chosen timeframe carries the
``MarketRegime`` from :mod:`app.domain.structure.regime`. No second regime
engine exists. When the classifier cannot say (too little history, a view
that did not survive validation), the regime is ``None`` with the reason -
unknown, never guessed.

Once written to the regime-evidence journal an entry is not edited: a later
classification of the same decision, even with corrected data, is refused,
so a published validation cannot be rewritten by a later observation.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.domain.common.enums import Timeframe
from app.domain.structure.regime import MarketRegime

__all__ = ["REGIME_EVIDENCE_RULES", "DecisionRegime", "regime_from_value"]

REGIME_EVIDENCE_RULES = "regime-at-decision/v1"
"""The existing analysis orchestrator, run over the candles whose coverage
ended at or before the decision boundary (at most the analysis row limit,
most recent first). A change to this rule is a new version."""


@dataclass(frozen=True, slots=True)
class DecisionRegime:
    run_id: str
    decision_sequence: int
    position_id: str
    decided_at: datetime
    timeframe: Timeframe
    regime: MarketRegime | None
    reason: str
    inputs_through: datetime | None
    """Coverage end of the last candle read. ``None`` when nothing was read."""

    candle_count: int
    dataset_id: str
    rules: str = REGIME_EVIDENCE_RULES

    def __post_init__(self) -> None:
        for name in ("decided_at", "inputs_through"):
            moment = getattr(self, name)
            if moment is not None and moment.utcoffset() is None:
                raise ValueError(f"{name} must be timezone-aware")
        if self.inputs_through is not None and self.inputs_through > self.decided_at:
            raise ValueError(
                "a decision-time regime cannot read a candle that had not closed at the decision"
            )
        if self.candle_count < 0:
            raise ValueError("candle_count is not negative")
        if (self.candle_count == 0) != (self.inputs_through is None):
            raise ValueError("inputs_through is stated exactly when candles were read")
        if not self.reason.strip():
            raise ValueError("a regime states how it was reached, or why it is unknown")


def regime_from_value(value: str | None) -> MarketRegime | None:
    """A stored regime label back as the enum; unknown stays ``None``."""
    return None if value is None else MarketRegime(value)
