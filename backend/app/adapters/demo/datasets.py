"""Deterministic synthetic OHLCV for the Research Demo (WP1).

**Synthetic data, disclosed.** Every candle here is produced by a seeded
pseudo-random process. No price is copied from, fitted to or scaled from any
market. The instruments are ``SYNTH-*`` and trade on an invented continuous
24-hour calendar, so no exchange session is implied either.

How the series is built, so it can be explained and reproduced:

* One fixed seed (``SEED``), chosen once before any result was seen and never
  searched or re-rolled to improve an outcome.
* A fixed, pre-declared sequence of regime segments - trend up, range,
  volatility shock, trend down, range, trend up - so the analysis engine has
  trending, ranging and changing-volatility markets to classify. The segment
  parameters are round numbers, not tuned to the strategy.
* Each 1H close follows ``close * (1 + drift + volatility * N(0, 1))``, plus a
  pull back towards the segment's anchor price in range segments. Highs and
  lows extend the open/close body by a half-normal wick. Every price is
  rounded to the contract's tick so levels are executable on its grid.
* 1D candles are exact aggregations of 24 consecutive 1H candles, so the two
  timeframes always agree.

Two instruments, two purposes:

* ``SYNTH-IDX`` - 2,400 hourly bars (100 days), inside the replay import's
  2,500-rows-per-timeframe limit. Enough history for
  the backtest and validation pipeline to have something to measure.
* ``SYNTH-FX`` - 240 hourly bars (10 days). Deliberately short: a validation on
  it is expected to report ``INSUFFICIENT_SAMPLE``, and that result is part of
  the demonstration.

Floating point is used only to *generate* candidate prices; every value that
leaves this module is a ``Decimal`` quantized to the tick, written as text.
"""

from __future__ import annotations

import hashlib
import random
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_EVEN, Decimal

SEED = 20261204
"""Fixed once (the date WP1 began). Never re-rolled to change a result."""

START = datetime(2025, 1, 6, 0, 0, tzinfo=UTC)
HOURS_PER_DAY = 24
HEADER = "open_time,open,high,low,close,volume"


@dataclass(frozen=True, slots=True)
class Segment:
    regime: str
    bars: int
    drift: float
    volatility: float
    mean_reversion: float = 0.0


@dataclass(frozen=True, slots=True)
class InstrumentPlan:
    symbol: str
    start_price: str
    tick: str
    base_volume: int
    segments: tuple[Segment, ...]

    @property
    def bars(self) -> int:
        return sum(segment.bars for segment in self.segments)


PLANS: tuple[InstrumentPlan, ...] = (
    InstrumentPlan(
        symbol="SYNTH-IDX",
        start_price="1000",
        tick="0.5",
        base_volume=1_000,
        segments=(
            Segment("TREND_UP", 400, drift=0.0004, volatility=0.003),
            Segment("RANGE", 480, drift=0.0, volatility=0.0025, mean_reversion=0.03),
            Segment("VOLATILITY_SHOCK", 240, drift=0.0, volatility=0.008),
            Segment("TREND_DOWN", 440, drift=-0.0004, volatility=0.0035),
            Segment("RANGE", 440, drift=0.0, volatility=0.0025, mean_reversion=0.03),
            Segment("TREND_UP", 400, drift=0.0003, volatility=0.003),
        ),
    ),
    InstrumentPlan(
        symbol="SYNTH-FX",
        start_price="35",
        tick="0.001",
        base_volume=5_000,
        segments=(
            Segment("TREND_UP", 120, drift=0.0002, volatility=0.0015),
            Segment("RANGE", 120, drift=0.0, volatility=0.0012, mean_reversion=0.03),
        ),
    ),
)


@dataclass(frozen=True, slots=True)
class Candle:
    open_time: datetime
    open: Decimal
    high: Decimal
    low: Decimal
    close: Decimal
    volume: int

    def line(self) -> str:
        return ",".join(
            (
                self.open_time.isoformat(),
                format(self.open, "f"),
                format(self.high, "f"),
                format(self.low, "f"),
                format(self.close, "f"),
                str(self.volume),
            )
        )


def _on_tick(value: float, tick: Decimal) -> Decimal:
    steps = (Decimal(repr(value)) / tick).quantize(Decimal(1), rounding=ROUND_HALF_EVEN)
    return max(steps, Decimal(1)) * tick


def hourly(plan: InstrumentPlan, seed: int = SEED) -> list[Candle]:
    """The 1H series for ``plan``. Same seed, same plan -> identical candles."""
    # Seeded on purpose: reproducibility is the requirement, not secrecy.
    rng = random.Random(f"{seed}:{plan.symbol}")  # noqa: S311
    tick = Decimal(plan.tick)
    close = float(plan.start_price)
    candles: list[Candle] = []
    index = 0
    for segment in plan.segments:
        anchor = close
        for _ in range(segment.bars):
            opened = close
            pull = segment.mean_reversion * (anchor - opened) / opened
            change = segment.drift + segment.volatility * rng.gauss(0.0, 1.0) + pull
            close = max(opened * (1.0 + change), float(tick) * 10)
            wick_up = abs(rng.gauss(0.0, 1.0)) * segment.volatility * opened * 0.5
            wick_down = abs(rng.gauss(0.0, 1.0)) * segment.volatility * opened * 0.5
            o = _on_tick(opened, tick)
            c = _on_tick(close, tick)
            h = max(_on_tick(max(opened, close) + wick_up, tick), o, c)
            low = min(_on_tick(min(opened, close) - wick_down, tick), o, c)
            surge = 3.0 if segment.regime == "VOLATILITY_SHOCK" else 1.0
            volume = int(plan.base_volume * surge * (1.0 + abs(rng.gauss(0.0, 0.4))))
            candles.append(Candle(START + timedelta(hours=index), o, h, low, c, max(volume, 1)))
            close = float(c)
            index += 1
    return candles


def daily(hours: list[Candle]) -> list[Candle]:
    """Exact 24-bar aggregation; a partial final day is dropped, never invented."""
    out: list[Candle] = []
    for start in range(0, len(hours) - HOURS_PER_DAY + 1, HOURS_PER_DAY):
        group = hours[start : start + HOURS_PER_DAY]
        out.append(
            Candle(
                open_time=group[0].open_time,
                open=group[0].open,
                high=max(item.high for item in group),
                low=min(item.low for item in group),
                close=group[-1].close,
                volume=sum(item.volume for item in group),
            )
        )
    return out


def csv_text(candles: list[Candle]) -> str:
    return "\n".join([HEADER, *(candle.line() for candle in candles)]) + "\n"


def datasets(seed: int = SEED) -> dict[str, dict[str, str]]:
    """``{symbol: {timeframe: csv}}`` for every demo instrument."""
    out: dict[str, dict[str, str]] = {}
    for plan in PLANS:
        hours = hourly(plan, seed)
        out[plan.symbol] = {"1H": csv_text(hours), "1D": csv_text(daily(hours))}
    return out


def digest(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def manifest(seed: int = SEED) -> dict[str, object]:
    """What was generated, how, and its hashes - written beside the files."""
    files: dict[str, dict[str, object]] = {}
    for symbol, frames in datasets(seed).items():
        for timeframe, text in frames.items():
            files[f"{symbol}_{timeframe}.csv"] = {
                "symbol": symbol,
                "timeframe": timeframe,
                "rows": text.count("\n") - 1,
                "sha256": digest(text),
            }
    return {
        "disclosure": (
            "SYNTHETIC DATA - generated by a seeded pseudo-random process for the isolated "
            "Research Demo. Not market data. Not evidence about any market or strategy."
        ),
        "generator": "app.adapters.demo.datasets",
        "seed": seed,
        "calendar": "invented continuous 24-hour calendar, UTC, from " + START.isoformat(),
        "plans": [
            {
                "symbol": plan.symbol,
                "tick": plan.tick,
                "segments": [
                    {
                        "regime": s.regime,
                        "bars": s.bars,
                        "drift": s.drift,
                        "volatility": s.volatility,
                        "mean_reversion": s.mean_reversion,
                    }
                    for s in plan.segments
                ],
            }
            for plan in PLANS
        ],
        "files": files,
    }
