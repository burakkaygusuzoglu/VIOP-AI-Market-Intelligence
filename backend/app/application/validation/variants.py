"""Nearby variants of the reference strategy, for sensitivity - never search.

Only parameters the reference strategy exposes explicitly can be perturbed,
and only to values the caller states: one lower and one upper neighbour each.
Every variant goes back through the strategy's own settings validation, so a
neighbour that is not a legal configuration (a fast period at or above the
slow one, a non-positive multiple) is refused rather than adjusted.

The quantity, the eligible directions and anything else that would change
*what* is being tested rather than how sensitive it is are not perturbable.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from decimal import Decimal, InvalidOperation

from app.domain.backtest.policy import StrategyInputError, StrategyPolicy
from app.domain.backtest.strategies.ema_crossover import (
    EmaCrossoverSettings,
    EmaCrossoverStrategy,
)

__all__ = ["PERTURBABLE", "VariantError", "require_declared_base", "variant_of"]


class VariantError(ValueError):
    def __init__(self, code: str, reason: str) -> None:
        super().__init__(f"{code}: {reason}")
        self.code = code
        self.reason = reason


def _int(text: str) -> int:
    value = int(text)
    if str(value) != text.strip():
        raise ValueError(text)
    return value


def _decimal(text: str) -> Decimal:
    value = Decimal(text)
    if not value.is_finite():
        raise ValueError(text)
    return value


PERTURBABLE: dict[str, Callable[[str], object]] = {
    "fast_period": _int,
    "slow_period": _int,
    "atr_stop_multiple": _decimal,
    "atr_target_multiple": _decimal,
    "adx_minimum": float,
}
"""Parameter name -> parser of its stated value. The reference strategy's
explicitly configurable rule parameters, and nothing else."""


def require_declared_base(strategy: StrategyPolicy, parameter: str, declared: str) -> None:
    """Refuse a stated base that is not the value the strategy actually has.

    A sensitivity table is "the base, and the two values either side of it".
    Neighbours stated around a base the strategy does not have (an ``adx_minimum``
    of 30 declared on a strategy running 20) are not neighbours of anything the
    run tested, and presenting them as such would misdescribe the result. The
    comparison is numeric, so ``"9"`` and ``"9"`` match but ``"20"`` and
    ``"20.0"`` also do.
    """
    if not isinstance(strategy, EmaCrossoverStrategy):
        return  # variant_of states why this strategy cannot be perturbed
    parser = PERTURBABLE.get(parameter)
    if parser is None:
        return  # variant_of states why this name cannot be perturbed
    actual = getattr(strategy.settings, parameter)
    try:
        stated = Decimal(str(parser(declared)))
        matches = actual is not None and stated == Decimal(str(actual))
    except ValueError, InvalidOperation:
        raise VariantError(
            "PARAMETER_VALUE_INVALID", f"{parameter}: base {declared!r} is not valid"
        ) from None
    if not matches:
        raise VariantError(
            "PARAMETER_BASE_MISMATCH",
            (
                f"{parameter}: the stated base is {declared}, but the strategy under "
                f"validation uses {actual}; neighbours are only meaningful around the "
                "value that was actually tested"
            ),
        )


def variant_of(strategy: StrategyPolicy, parameter: str, value: str) -> StrategyPolicy:
    """The same strategy with one parameter set to ``value``, or a refusal."""
    if not isinstance(strategy, EmaCrossoverStrategy):
        raise VariantError(
            "PARAMETERS_UNSUPPORTED",
            f"{strategy.identifier} exposes no perturbable parameters to this workstream",
        )
    parser = PERTURBABLE.get(parameter)
    if parser is None:
        raise VariantError(
            "PARAMETER_NOT_PERTURBABLE",
            f"{parameter!r} is not one of {sorted(PERTURBABLE)}",
        )
    base = strategy.settings
    try:
        settings = _replaced(base, parameter, value)
    except (ValueError, InvalidOperation, StrategyInputError) as error:
        detail = str(error) if isinstance(error, StrategyInputError) else f"{value!r} is not valid"
        raise VariantError("PARAMETER_VALUE_INVALID", f"{parameter}: {detail}") from None
    return EmaCrossoverStrategy(settings)


def _replaced(base: EmaCrossoverSettings, parameter: str, value: str) -> EmaCrossoverSettings:
    """One typed replacement per perturbable field; the settings re-validate."""
    match parameter:
        case "fast_period":
            return replace(base, fast_period=_int(value))
        case "slow_period":
            return replace(base, slow_period=_int(value))
        case "atr_stop_multiple":
            return replace(base, atr_stop_multiple=_decimal(value))
        case "atr_target_multiple":
            return replace(base, atr_target_multiple=_decimal(value))
        case _:
            return replace(base, adx_minimum=float(value))
