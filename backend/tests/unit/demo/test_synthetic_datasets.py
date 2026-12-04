"""WP1: the Research Demo's synthetic datasets are reproducible and honest.

* Same seed -> byte-identical files, and the files shipped in ``demo/datasets``
  are exactly what the generator produces (nobody hand-edited a candle).
* Every price sits on its contract's tick grid; 1D bars are exact
  aggregations of 1H bars; every timeframe fits the replay import's limits.
* The seeder refuses any target that is not the isolated Research Demo before
  it writes anything.
"""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path

import pytest
from pydantic import SecretStr

from app.adapters.demo import seed as seeder
from app.adapters.demo.contracts import DEMO_SPECIFICATIONS
from app.adapters.demo.datasets import PLANS, SEED, daily, datasets, digest, hourly, manifest
from app.application.replay.service import ReplayLimits
from app.core.config import Settings

SHIPPED = Path(__file__).resolve().parents[4] / "demo" / "datasets"
TICKS = {symbol: Decimal(tick) for symbol, _, _, tick, _ in DEMO_SPECIFICATIONS}


def _rows(text: str) -> list[list[str]]:
    return [line.split(",") for line in text.strip().splitlines()[1:]]


def test_generation_is_deterministic() -> None:
    assert datasets() == datasets()
    assert datasets(SEED + 1) != datasets()


def test_the_shipped_files_are_exactly_the_generated_ones() -> None:
    shipped = json.loads((SHIPPED / "MANIFEST.json").read_text(encoding="utf-8"))
    assert shipped == json.loads(json.dumps(manifest()))
    for name, entry in shipped["files"].items():
        text = (SHIPPED / name).read_text(encoding="utf-8")
        assert digest(text) == entry["sha256"], name


def test_every_price_is_on_the_contract_tick_grid() -> None:
    for symbol, frames in datasets().items():
        tick = TICKS[symbol]
        for row in _rows(frames["1H"]) + _rows(frames["1D"]):
            for price in row[1:5]:
                assert Decimal(price) % tick == 0, (symbol, row)
            opened, high, low, close = (Decimal(value) for value in row[1:5])
            assert low <= min(opened, close) <= max(opened, close) <= high


def test_daily_bars_are_exact_aggregations() -> None:
    for plan in PLANS:
        hours = hourly(plan)
        days = daily(hours)
        assert len(days) == len(hours) // 24
        for index, day in enumerate(days):
            group = hours[index * 24 : (index + 1) * 24]
            assert day.open == group[0].open and day.close == group[-1].close
            assert day.high == max(item.high for item in group)
            assert day.low == min(item.low for item in group)


def test_the_series_fit_the_existing_import_limits() -> None:
    """The limits are not raised for the demo; the data is sized to them."""
    limits = ReplayLimits()
    for frames in datasets().values():
        counts = [len(_rows(text)) for text in frames.values()]
        assert max(counts) <= limits.max_rows_per_timeframe
        assert sum(counts) <= limits.max_total_rows
        assert all(len(text.encode("utf-8")) <= 1024 * 1024 for text in frames.values())


def test_symbols_and_ticks_match_the_demo_contracts() -> None:
    assert {plan.symbol for plan in PLANS} == set(TICKS)
    for plan in PLANS:
        assert Decimal(plan.tick) == TICKS[plan.symbol]


def _normal_settings() -> Settings:
    return Settings(
        app_env="test",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_test",
    )


def test_the_seeder_refuses_a_normal_process_before_any_request(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []
    monkeypatch.setattr(seeder, "_request", lambda *args, **kwargs: calls.append(args[1]))
    with pytest.raises(seeder.SeedRefusedError, match="RESEARCH_DEMO_ENABLED"):
        seeder.require_demo_target("http://127.0.0.1:8000/api", _normal_settings())
    assert calls == []


def test_the_seeder_refuses_an_api_that_is_not_the_demo(monkeypatch: pytest.MonkeyPatch) -> None:
    demo = Settings(
        app_env="development",
        postgres_user="viop_demo",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_demo",
        research_demo_enabled=True,
    )
    monkeypatch.setattr(seeder, "_request", lambda *args, **kwargs: {"mode": "NORMAL"})
    with pytest.raises(seeder.SeedRefusedError, match="NORMAL"):
        seeder.require_demo_target("http://127.0.0.1:8000/api", demo)
