"""Configured EMA periods are the periods the strategy actually reads.

Regression for a confirmed defect: ``readings_at`` always read EMA 9 and EMA 20
from the snapshot, whatever the strategy was configured with. A sensitivity
perturbation of ``fast_period`` / ``slow_period`` therefore changed the run's
fingerprint and warm-up length but never the crossover it traded, so the
"sensitivity" it reported was an artefact.

The strategy unit tests could not see this because they hand-build ``Readings``,
bypassing the one function that was wrong. These tests feed the strategy with
the real ``readings_series`` output and judge it against an independent oracle:
EMA crossings computed directly with the indicator function.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.application.strategy import DEFAULT_EMA_PERIODS, ema_periods_of, readings_series
from app.application.validation.variants import variant_of
from app.domain.backtest.policy import (
    DecisionKind,
    Readings,
    StrategyContext,
    UsesEmaPeriods,
)
from app.domain.backtest.strategies.ema_crossover import (
    EmaCrossoverSettings,
    EmaCrossoverStrategy,
)
from app.domain.common.enums import Direction, Timeframe
from app.domain.market.candle import Candle
from app.domain.technical.smoothing import ema
from tests.factories import candles_from_closes

pytestmark = pytest.mark.unit

START = datetime(2026, 1, 2, 9, 0, tzinfo=UTC)


def zigzag(count: int = 120) -> list[int]:
    """Two superimposed oscillations (periods 12 and 31), so EMA pairs of
    different lengths cross on different bars - the fixture must discriminate."""
    out = []
    for i in range(count):
        fast_wave = (i % 12) if (i % 12) < 6 else 12 - (i % 12)
        slow_wave = (i % 31) if (i % 31) < 15 else 31 - (i % 31)
        out.append(1000 + 3 * fast_wave + 2 * slow_wave)
    return out


CLOSES = zigzag()
CANDLES = candles_from_closes(CLOSES)
FLOATS = [float(c) for c in CLOSES]


def strategy_for(fast: int, slow: int) -> EmaCrossoverStrategy:
    # No ADX floor: ADX has a long warm-up that is irrelevant to the EMA rule.
    return EmaCrossoverStrategy(
        EmaCrossoverSettings(fast_period=fast, slow_period=slow, adx_minimum=None)
    )


def context_at(
    candles: tuple[Candle, ...], readings: list[Readings], index: int
) -> StrategyContext:
    bar = candles[index]
    return StrategyContext(
        as_of=bar.open_time + timedelta(minutes=15),
        symbol=bar.symbol,
        driver=Timeframe.M15,
        bar=bar,
        current=readings[index],
        previous=readings[index - 1],
        higher={},
        bars_available=index + 1,
        has_open_position=False,
    )


def entries(strategy: EmaCrossoverStrategy) -> list[tuple[int, Direction]]:
    """Every entry the strategy decides over CANDLES, using real readings."""
    readings = readings_series(CANDLES, ema_periods=strategy.ema_periods)
    found: list[tuple[int, Direction]] = []
    for index in range(1, len(CANDLES)):
        decision = strategy.decide(context_at(CANDLES, readings, index))
        if decision.kind is DecisionKind.ENTRY_INTENT:
            assert decision.entry is not None
            found.append((index, decision.entry.direction))
    return found


def oracle(fast: int, slow: int, strategy: EmaCrossoverStrategy) -> list[tuple[int, Direction]]:
    """Crossings straight from the indicator function, honouring warm-up."""
    fast_series, slow_series = ema(FLOATS, fast), ema(FLOATS, slow)
    readings = readings_series(CANDLES, ema_periods=strategy.ema_periods)
    found: list[tuple[int, Direction]] = []
    for i in range(1, len(FLOATS)):
        values = (fast_series[i - 1], slow_series[i - 1], fast_series[i], slow_series[i])
        if None in values or i + 1 < strategy.warm_up_bars:
            continue
        if readings[i].atr is None or readings[i - 1].atr is None:
            continue
        pf, ps, cf, cs = values
        assert pf is not None and ps is not None and cf is not None and cs is not None
        if pf <= ps and cf > cs:
            found.append((i, Direction.LONG))
        elif pf >= ps and cf < cs:
            found.append((i, Direction.SHORT))
    return found


PAIRS = [(9, 20), (3, 6), (5, 12), (2, 4), (4, 30)]


@pytest.mark.parametrize(("fast", "slow"), PAIRS)
def test_the_strategy_trades_the_crossings_of_its_configured_periods(fast: int, slow: int) -> None:
    strategy = strategy_for(fast, slow)
    decided = entries(strategy)
    assert decided == oracle(fast, slow, strategy)
    assert decided, f"fixture must produce entries for EMA {fast}/{slow}"


def test_the_fixture_discriminates_between_period_pairs() -> None:
    """Different periods really do give different trades on this data; otherwise
    the equality tests above could pass with the periods ignored."""
    by_pair = {pair: tuple(entries(strategy_for(*pair))) for pair in PAIRS}
    assert len(set(by_pair.values())) == len(PAIRS)


@pytest.mark.parametrize(("fast", "slow"), PAIRS)
def test_readings_carry_exactly_the_configured_emas(fast: int, slow: int) -> None:
    readings = readings_series(CANDLES, ema_periods=(fast, slow))
    expected_fast, expected_slow = ema(FLOATS, fast), ema(FLOATS, slow)
    assert [r.ema_fast for r in readings] == list(expected_fast)
    assert [r.ema_slow for r in readings] == list(expected_slow)


def test_non_default_periods_do_not_read_ema_9_and_20() -> None:
    wrong = readings_series(CANDLES)  # defaults: EMA 9 / 20
    right = readings_series(CANDLES, ema_periods=(3, 6))
    assert [r.ema_fast for r in right] != [r.ema_fast for r in wrong]
    assert [r.ema_slow for r in right] != [r.ema_slow for r in wrong]


def test_the_default_configuration_is_unchanged() -> None:
    """Behaviour for EMA 9/20 - what every stored run used - is byte-identical."""
    assert DEFAULT_EMA_PERIODS == (9, 20)
    default_readings = readings_series(CANDLES)
    assert default_readings == readings_series(CANDLES, ema_periods=(9, 20))
    assert [r.ema_fast for r in default_readings] == list(ema(FLOATS, 9))
    assert [r.ema_slow for r in default_readings] == list(ema(FLOATS, 20))
    assert entries(EmaCrossoverStrategy(EmaCrossoverSettings(adx_minimum=None))) == entries(
        strategy_for(9, 20)
    )


def test_a_perturbed_variant_reads_its_own_periods() -> None:
    """Exactly what a sensitivity run constructs - and it must trade differently."""
    base = strategy_for(9, 20)
    faster = variant_of(base, "fast_period", "5")
    slower = variant_of(base, "slow_period", "30")
    assert isinstance(faster, EmaCrossoverStrategy) and isinstance(slower, EmaCrossoverStrategy)
    assert faster.ema_periods == (5, 20)
    assert slower.ema_periods == (9, 30)
    base_entries = entries(base)
    assert entries(faster) != base_entries
    assert entries(slower) != base_entries
    assert entries(faster) == oracle(5, 20, faster)
    assert entries(slower) == oracle(9, 30, slower)


def test_no_future_candle_changes_a_historical_reading() -> None:
    """Causality with non-default periods: a prefix reads the same as the whole."""
    periods = (4, 30)
    whole = readings_series(CANDLES, ema_periods=periods)
    for cut in (40, 70, 100):
        assert readings_series(CANDLES[:cut], ema_periods=periods) == whole[:cut]


def test_a_period_longer_than_the_data_is_unknown_not_a_default() -> None:
    short = CANDLES[:25]
    readings = readings_series(short, ema_periods=(5, 60))
    assert all(r.ema_slow is None for r in readings)
    assert any(r.ema_fast is not None for r in readings)


def test_ema_periods_are_declared_by_the_strategy_and_defaulted_otherwise() -> None:
    assert isinstance(strategy_for(5, 12), UsesEmaPeriods)
    assert ema_periods_of(strategy_for(5, 12)) == (5, 12)

    class NoEma:
        pass

    assert ema_periods_of(NoEma()) == DEFAULT_EMA_PERIODS


def test_the_fixture_prices_are_ordinary_decimals() -> None:
    """Guards the fixture itself (the generator must not drift into floats)."""
    assert all(isinstance(c.close, Decimal) for c in CANDLES)
