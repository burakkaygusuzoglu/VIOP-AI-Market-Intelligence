"""Sequence risk: how bad could the *order* of these same trades have been?

A sequence-risk diagnostic, and nothing more. It generates no price, no
candle and no new trade: every simulated sequence is built only from the
segment's own completed trade results.

* ``RESHUFFLE`` - each simulation is a permutation of the actual results.
  The terminal result is identical in every permutation (a sum does not
  depend on order), so it is reported as invariant; the maximum drawdown and
  the longest losing streak do depend on order, and their distributions are
  the point.
* ``BOOTSTRAP`` - each simulation draws as many results as there were trades,
  with replacement, from the actual results. Terminal result, drawdown and
  streak all vary.

## Determinism

The generator is a ``random.Random`` seeded with the configuration's explicit
seed and owned by the call - never the module-level generator - so the same
results, configuration and seed give the same report on every run and every
platform. One seed is used; there is no search over seeds, and the report has
no "best simulation": it gives percentiles, the adverse extreme, and where
the observed (actual-order) value falls.

## What it is not

Reordering or resampling trades assumes trades are exchangeable -
independent of when they happened. Real trades often are not: losses
cluster, regimes persist. So this describes how fragile the observed path is
*under that assumption*. It is not a market forecast, not evidence of
profitability, not a synthetic future, and not a substitute for walk-forward
testing. It is never used to choose a parameter.
"""

from __future__ import annotations

import random
from collections.abc import Sequence
from dataclasses import dataclass
from decimal import ROUND_HALF_UP, Decimal
from enum import StrEnum, unique

from app.domain.validation.metrics import (
    RESEARCH_SAMPLE_RULES,
    SampleRules,
    SampleSufficiency,
    sufficiency_of,
)

__all__ = [
    "MAX_SIMULATIONS",
    "MIN_SIMULATIONS",
    "MONTE_CARLO_STATEMENT",
    "Distribution",
    "MonteCarloConfig",
    "MonteCarloReport",
    "SequenceMethod",
    "sequence_risk",
]

ZERO = Decimal(0)
MIN_SIMULATIONS = 100
MAX_SIMULATIONS = 10_000
"""Simulations one report may run. More is refused, never truncated: each
simulation walks every trade, so this bounds the work a request can cause."""

MAX_SEED = 2**63 - 1

MONTE_CARLO_STATEMENT = (
    "Sequence-risk diagnostic built only from these completed trades. It assumes the "
    "trades are exchangeable, which real markets often violate (losses cluster, regimes "
    "persist). It is not a price forecast, not proof of profitability and not a "
    "substitute for walk-forward testing."
)

_PERCENTILES = (Decimal("0.05"), Decimal("0.25"), Decimal("0.50"), Decimal("0.75"), Decimal("0.95"))


@unique
class SequenceMethod(StrEnum):
    RESHUFFLE = "RESHUFFLE"
    BOOTSTRAP = "BOOTSTRAP"


@dataclass(frozen=True, slots=True)
class MonteCarloConfig:
    seed: int
    simulations: int
    method: SequenceMethod

    def __post_init__(self) -> None:
        if isinstance(self.seed, bool) or not 0 <= self.seed <= MAX_SEED:
            raise ValueError(f"the seed is an explicit integer in [0, {MAX_SEED}]")
        if not MIN_SIMULATIONS <= self.simulations <= MAX_SIMULATIONS:
            raise ValueError(f"simulations must be between {MIN_SIMULATIONS} and {MAX_SIMULATIONS}")


@dataclass(frozen=True, slots=True)
class Distribution:
    """Nearest-rank percentiles of one measurement across simulations."""

    p05: Decimal
    p25: Decimal
    p50: Decimal
    p75: Decimal
    p95: Decimal
    adverse_extreme: Decimal
    """The worst simulated value: the deepest drawdown, the longest streak,
    the lowest terminal result. Never the most favourable one."""

    mean: Decimal


@dataclass(frozen=True, slots=True)
class MonteCarloReport:
    config: MonteCarloConfig
    trade_count: int
    sufficiency: SampleSufficiency
    observed_max_drawdown: Decimal | None
    observed_max_loss_streak: int | None
    observed_terminal: Decimal | None
    max_drawdown: Distribution | None
    max_loss_streak: Distribution | None
    terminal: Distribution | None
    terminal_invariant: bool
    """True for RESHUFFLE: reordering cannot change a sum."""

    drawdown_at_or_below_observed: Decimal | None
    """Share of simulations whose drawdown was no deeper than the observed one."""

    reason: str | None = None
    """Why nothing was simulated, when nothing was."""

    statement: str = MONTE_CARLO_STATEMENT


def _quantize(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)


def _max_drawdown(sequence: Sequence[Decimal]) -> Decimal:
    """From a zero origin, the convention of the Phase 10 curve."""
    peak = cumulative = worst = ZERO
    for value in sequence:
        cumulative += value
        peak = max(peak, cumulative)
        worst = max(worst, peak - cumulative)
    return worst


def _max_loss_streak(sequence: Sequence[Decimal]) -> int:
    """A breakeven ends a run (Phase 10's BREAKEVEN_POLICY)."""
    longest = current = 0
    for value in sequence:
        current = current + 1 if value < ZERO else 0
        longest = max(longest, current)
    return longest


def _distribution(values: list[Decimal], *, adverse_high: bool) -> Distribution:
    ordered = sorted(values)
    count = len(ordered)

    def rank(p: Decimal) -> Decimal:
        index = max(0, int((p * count).to_integral_value(rounding="ROUND_CEILING")) - 1)
        return ordered[min(index, count - 1)]

    p05, p25, p50, p75, p95 = (rank(p) for p in _PERCENTILES)
    return Distribution(
        p05=p05,
        p25=p25,
        p50=p50,
        p75=p75,
        p95=p95,
        adverse_extreme=ordered[-1] if adverse_high else ordered[0],
        mean=_quantize(sum(ordered, ZERO) / Decimal(count)),
    )


def sequence_risk(
    results: Sequence[Decimal],
    config: MonteCarloConfig,
    *,
    rules: SampleRules = RESEARCH_SAMPLE_RULES,
) -> MonteCarloReport:
    """Simulate ``config.simulations`` sequences of these results. Pure."""
    actual = tuple(results)  # the segment's results are never touched
    count = len(actual)
    sufficiency = sufficiency_of(count, rules)
    if count < 2:
        return MonteCarloReport(
            config=config,
            trade_count=count,
            sufficiency=sufficiency,
            observed_max_drawdown=None if count == 0 else _max_drawdown(actual),
            observed_max_loss_streak=None if count == 0 else _max_loss_streak(actual),
            observed_terminal=None if count == 0 else sum(actual, ZERO),
            max_drawdown=None,
            max_loss_streak=None,
            terminal=None,
            terminal_invariant=config.method is SequenceMethod.RESHUFFLE,
            drawdown_at_or_below_observed=None,
            reason=(
                "no completed trades, so there is no sequence to reorder"
                if count == 0
                else "a single trade has only one order"
            ),
        )
    generator = random.Random(config.seed)  # noqa: S311 - reproducible research sampling, not security
    drawdowns: list[Decimal] = []
    streaks: list[Decimal] = []
    terminals: list[Decimal] = []
    for _ in range(config.simulations):
        if config.method is SequenceMethod.RESHUFFLE:
            sequence = list(actual)
            generator.shuffle(sequence)
        else:
            sequence = generator.choices(actual, k=count)
        drawdowns.append(_max_drawdown(sequence))
        streaks.append(Decimal(_max_loss_streak(sequence)))
        terminals.append(sum(sequence, ZERO))
    observed = _max_drawdown(actual)
    no_deeper = sum(1 for value in drawdowns if value <= observed)
    return MonteCarloReport(
        config=config,
        trade_count=count,
        sufficiency=sufficiency,
        observed_max_drawdown=observed,
        observed_max_loss_streak=_max_loss_streak(actual),
        observed_terminal=sum(actual, ZERO),
        max_drawdown=_distribution(drawdowns, adverse_high=True),
        max_loss_streak=_distribution(streaks, adverse_high=True),
        terminal=_distribution(terminals, adverse_high=False),
        terminal_invariant=config.method is SequenceMethod.RESHUFFLE,
        drawdown_at_or_below_observed=_quantize(Decimal(no_deeper) / Decimal(config.simulations)),
    )
