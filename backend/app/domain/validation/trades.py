"""One completed trade, as validation sees it.

A thin, read-only view over a Phase 10 :class:`PositionOutcome` - which is
itself folded from the Phase 9 ledger - plus the market regime the trade was
decided in, when a regime source tagged it. Validation never builds an
outcome, never edits one and never computes its amount.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from app.domain.performance.model import PositionOutcome
from app.domain.structure.regime import MarketRegime

__all__ = ["ValidationTrade"]


@dataclass(frozen=True, slots=True)
class ValidationTrade:
    outcome: PositionOutcome
    regime: MarketRegime | None = None
    """The regime at the decision, from the existing regime classifier.
    ``None`` means untagged - unknown, never assumed."""

    def __post_init__(self) -> None:
        if not self.outcome.population.completed:
            raise ValueError("only a completed position is a trade sample")
        if self.outcome.entry_time is None or self.outcome.terminal_time is None:
            raise ValueError("a completed trade carries its entry and closing market times")

    @property
    def trade_id(self) -> str:
        return self.outcome.position_id

    @property
    def decided_at(self) -> datetime:
        return self.outcome.decision_time

    @property
    def opened_at(self) -> datetime:
        assert self.outcome.entry_time is not None  # noqa: S101 - checked above
        return self.outcome.entry_time

    @property
    def closed_at(self) -> datetime:
        assert self.outcome.terminal_time is not None  # noqa: S101 - checked above
        return self.outcome.terminal_time
