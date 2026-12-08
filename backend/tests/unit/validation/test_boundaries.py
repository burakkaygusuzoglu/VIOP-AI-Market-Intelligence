"""Validation's boundaries: what it may not reach, perturb or become."""

from __future__ import annotations

import tomllib
from pathlib import Path

import pytest

from app.application.validation.variants import (
    PERTURBABLE,
    VariantError,
    require_declared_base,
    variant_of,
)
from app.domain.backtest.strategies.ema_crossover import EmaCrossoverStrategy

pytestmark = pytest.mark.unit

BACKEND = Path(__file__).resolve().parents[3]
VALIDATION = [
    *(BACKEND / "app" / "domain" / "validation").glob("*.py"),
    *(BACKEND / "app" / "application" / "validation").glob("*.py"),
]


def contracts() -> dict[str, dict[str, list[str]]]:
    data = tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))
    return {c["name"]: c for c in data["tool"]["importlinter"]["contracts"]}


class TestContracts:
    def test_the_domain_cannot_reach_execution_storage_or_providers(self) -> None:
        contract = contracts()[
            "The validation domain measures; it cannot trade, price, store or reach a provider"
        ]
        assert {"app.domain.paper", "app.domain.risk", "app.domain.sourcing", "sqlalchemy"} <= set(
            contract["forbidden_modules"]
        )

    def test_orchestration_cannot_trade_write_journals_or_grant_authority(self) -> None:
        contract = contracts()[
            "Validation orchestration backtests through the runner; it cannot trade, write "
            "journals or grant authority"
        ]
        assert {
            "app.application.paper",
            "app.application.shadow",
            "app.application.replay",
            "app.application.sourcing",
            "app.adapters",
        } <= set(contract["forbidden_modules"])

    def test_nothing_that_trades_or_decides_depends_on_validation(self) -> None:
        contract = contracts()[
            "Nothing that trades, decides, streams or observes depends on strategy validation"
        ]
        assert {"app.application.backtest", "app.application.paper", "app.domain.risk"} <= set(
            contract["source_modules"]
        )

    def test_the_validation_api_cannot_trade_or_write_journals(self) -> None:
        contract = contracts()[
            "The validation API publishes research; it cannot trade, write journals or grant "
            "authority"
        ]
        assert {
            "app.adapters",
            "app.application.paper",
            "app.application.shadow",
            "app.application.sourcing",
            "app.operator",
        } <= set(contract["forbidden_modules"])

    @pytest.mark.parametrize("path", VALIDATION, ids=lambda p: p.name)
    def test_no_validation_module_orders_or_fetches(self, path: Path) -> None:
        text = path.read_text(encoding="utf-8")
        imports = [line for line in text.splitlines() if line.startswith(("import ", "from "))]
        for forbidden in ("httpx", "socket", "urllib", "requests"):
            assert not any(forbidden in line for line in imports), (path.name, forbidden)
        if path.name != "monte_carlo.py":
            assert not any("random" in line for line in imports), path.name
        for verb in ("place_order", "submit_order", "send_order", "broker"):
            assert verb not in text.lower(), (path.name, verb)


class TestPerturbableParameters:
    def test_only_rule_parameters_are_perturbable(self) -> None:
        assert set(PERTURBABLE) == {
            "fast_period",
            "slow_period",
            "atr_stop_multiple",
            "atr_target_multiple",
            "adx_minimum",
        }

    @pytest.mark.parametrize("name", ["quantity", "allow_long", "allow_short", "secret"])
    def test_what_is_being_tested_cannot_be_perturbed(self, name: str) -> None:
        with pytest.raises(VariantError) as caught:
            variant_of(EmaCrossoverStrategy(), name, "2")
        assert caught.value.code == "PARAMETER_NOT_PERTURBABLE"

    @pytest.mark.parametrize(
        ("name", "value"),
        [
            ("fast_period", "9.5"),
            ("atr_stop_multiple", "NaN"),
            ("adx_minimum", "150"),
            ("slow_period", "5"),
        ],
    )
    def test_an_illegal_value_is_refused_not_adjusted(self, name: str, value: str) -> None:
        with pytest.raises(VariantError) as caught:
            variant_of(EmaCrossoverStrategy(), name, value)
        assert caught.value.code == "PARAMETER_VALUE_INVALID"

    def test_a_variant_changes_exactly_one_parameter(self) -> None:
        base = EmaCrossoverStrategy()
        variant = variant_of(base, "atr_stop_multiple", "1.6")

        changed = {k for k, v in variant.parameters().items() if base.parameters()[k] != v}
        assert changed == {"atr_stop_multiple"}
        assert variant.version == base.version


def test_the_only_randomness_is_one_seeded_local_generator() -> None:
    """Part 2: Monte Carlo may use ``random`` - only as ``random.Random(seed)``,
    never the shared module-level generator, so a result depends on its seed."""
    source = (BACKEND / "app" / "domain" / "validation" / "monte_carlo.py").read_text(
        encoding="utf-8"
    )
    code = chr(10).join(
        line for line in source.splitlines() if not line.lstrip().startswith(("#", '"'))
    )
    assert code.count("random.Random(config.seed)") == 1
    for shared in (
        "random.shuffle(",
        "random.choice(",
        "random.choices(",
        "random.random(",
        "random.seed(",
        "random.sample(",
    ):
        assert shared not in code


class TestAStatedBaseMustBeTheRealOne:
    """Neighbours only mean something around the value that was actually tested."""

    @pytest.mark.parametrize(
        ("parameter", "declared"),
        [
            ("fast_period", "9"),
            ("slow_period", "20"),
            ("atr_stop_multiple", "1.5"),
            ("atr_stop_multiple", "1.50"),
            ("atr_target_multiple", "3"),
            ("adx_minimum", "20"),
            ("adx_minimum", "20.0"),
        ],
    )
    def test_the_real_base_is_accepted(self, parameter: str, declared: str) -> None:
        require_declared_base(EmaCrossoverStrategy(), parameter, declared)

    @pytest.mark.parametrize(
        ("parameter", "declared"),
        [("adx_minimum", "30"), ("fast_period", "8"), ("atr_stop_multiple", "2")],
    )
    def test_a_base_the_strategy_does_not_have_is_refused(
        self, parameter: str, declared: str
    ) -> None:
        with pytest.raises(VariantError) as refused:
            require_declared_base(EmaCrossoverStrategy(), parameter, declared)
        assert refused.value.code == "PARAMETER_BASE_MISMATCH"

    def test_an_unreadable_base_is_a_value_error_not_a_crash(self) -> None:
        with pytest.raises(VariantError) as refused:
            require_declared_base(EmaCrossoverStrategy(), "fast_period", "nine")
        assert refused.value.code == "PARAMETER_VALUE_INVALID"

    def test_a_disabled_filter_has_no_base_to_match(self) -> None:
        from app.domain.backtest.strategies.ema_crossover import EmaCrossoverSettings

        strategy = EmaCrossoverStrategy(EmaCrossoverSettings(adx_minimum=None))
        with pytest.raises(VariantError) as refused:
            require_declared_base(strategy, "adx_minimum", "20")
        assert refused.value.code == "PARAMETER_BASE_MISMATCH"
