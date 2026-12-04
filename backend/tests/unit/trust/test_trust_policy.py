"""WP1-D1: the composition-scoped trust policy.

Four properties, each tested on its own:

1. **Production is unchanged.** ``PRODUCTION_TRUST`` admits exactly what
   ``VerifiedValue.is_authoritative`` admits, for every status, source and
   symbol - and a contract built without a policy gets it.
2. **Demo trust is narrow.** It admits a ``TEST_FIXTURE`` fact only for an
   explicitly authorised ``SYNTH-*`` symbol *and* only when the fact names the
   research-demo source. Every other non-verified status stays refused.
3. **Admission changes no number.** The same values give identical results
   whether they are verified facts or admitted demo fixtures.
4. **Nothing relabels.** A demo fact keeps ``TEST_FIXTURE`` through every
   result, and a stored snapshot cannot carry or select a policy.
"""

from __future__ import annotations

import dataclasses
import itertools
from decimal import Decimal

import pytest

from app.adapters.products.futures import FuturesSnapshotCodec
from app.domain.common.enums import Direction
from app.domain.common.trust import (
    PRODUCTION_TRUST,
    RESEARCH_DEMO_FACT_SOURCE,
    TrustPolicy,
    TrustPolicyError,
    research_demo_trust,
)
from app.domain.common.verification import (
    UnverifiedFinancialFactError,
    VerificationStatus,
    VerifiedValue,
)
from app.domain.futures.contract import FuturesContract
from app.domain.futures.policy import FuturesProductPolicy
from app.domain.futures.validation import contract_issues
from app.domain.instrument.policy import TickFeasibility
from app.domain.risk.margin import assess_margin_for_product
from app.domain.risk.pnl import pnl_for_product
from app.domain.risk.sizing import (
    AccountState,
    RiskMode,
    RiskPolicy,
    SizingOutcome,
    size_for_product,
)
from app.domain.risk.whatif import simulate_for_product
from tests.factories_futures import contract, fact

SYMBOL = "SYNTH-IDX"
DEMO_SOURCE = f"{RESEARCH_DEMO_FACT_SOURCE} - not an exchange specification"
ACCOUNT = AccountState(equity=Decimal("100000"))
BUDGET = RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal("1000"))
ALL_STATUSES = tuple(VerificationStatus)


def demo_fact(
    value: str, status: VerificationStatus = VerificationStatus.TEST_FIXTURE
) -> VerifiedValue[Decimal]:
    return fact(value, status, source=DEMO_SOURCE)


def demo_contract(
    trust: TrustPolicy, status: VerificationStatus = VerificationStatus.TEST_FIXTURE
) -> FuturesContract:
    """Round, visibly synthetic values. Not an exchange specification."""
    base = contract(
        symbol=SYMBOL,
        multiplier=demo_fact("10", status),
        tick_size=demo_fact("0.5", status),
        initial_margin=demo_fact("2000", status),
    )
    return dataclasses.replace(base, trust=trust)


DEMO = research_demo_trust([SYMBOL])


# ----------------------------------------------------------------------
# 1. Production is unchanged
# ----------------------------------------------------------------------


@pytest.mark.parametrize(
    ("status", "source", "symbol"),
    list(
        itertools.product(
            ALL_STATUSES, (DEMO_SOURCE, "test fixture", ""), (SYMBOL, "F_XU030", "TEST_FIXTURE_FUT")
        )
    ),
)
def test_production_trust_is_exactly_is_authoritative(
    status: VerificationStatus, source: str, symbol: str
) -> None:
    value = VerifiedValue(value=Decimal("1"), status=status, source=source)
    assert PRODUCTION_TRUST.admits(value, symbol) is value.is_authoritative


def test_a_contract_defaults_to_production_trust() -> None:
    assert contract().trust is PRODUCTION_TRUST
    assert FuturesSnapshotCodec()._trust is PRODUCTION_TRUST


def test_production_refuses_the_demo_contract_everywhere() -> None:
    """The exact demo facts, under the default policy: every gate refuses."""
    product = FuturesProductPolicy(demo_contract(PRODUCTION_TRUST))

    sizing = size_for_product(
        Direction.LONG, Decimal("120"), Decimal("118"), product, ACCOUNT, BUDGET
    )
    assert sizing.outcome is SizingOutcome.INVALID
    with pytest.raises(UnverifiedFinancialFactError):
        pnl_for_product(product, Direction.LONG, Decimal("120"), Decimal("121"), 1)
    with pytest.raises(UnverifiedFinancialFactError):
        simulate_for_product(
            product, Direction.LONG, Decimal("120"), 1, Decimal("1000"), (Decimal("121"),)
        )
    margin = assess_margin_for_product(product, ACCOUNT, Decimal("120"), 1, BUDGET)
    assert margin.notional_exposure is None
    assert product.price_increment_check(Decimal("120"), Decimal("118")).feasibility is (
        TickFeasibility.UNVERIFIED
    )


# ----------------------------------------------------------------------
# 2. Demo trust is narrow
# ----------------------------------------------------------------------


@pytest.mark.parametrize("status", ALL_STATUSES)
def test_demo_trust_admits_only_verified_and_its_own_fixtures(status: VerificationStatus) -> None:
    admitted = DEMO.admits(demo_fact("1", status), SYMBOL)
    expected = status in {VerificationStatus.VERIFIED_CURRENT_FACT, VerificationStatus.TEST_FIXTURE}
    assert admitted is expected


def test_demo_trust_refuses_a_fixture_from_another_source() -> None:
    """The test suite's own fixtures are not research-demo facts."""
    assert not DEMO.admits(
        fact("1", VerificationStatus.TEST_FIXTURE, source="test fixture"), SYMBOL
    )


def test_demo_trust_refuses_a_symbol_it_did_not_authorise() -> None:
    assert not DEMO.admits(demo_fact("1"), "SYNTH-OTHER")
    assert not DEMO.admits(demo_fact("1"), "F_XU030")


@pytest.mark.parametrize("symbol", ["F_XU030", "XU030", "SYNTH-", "synth-idx", "TEST_FIXTURE_FUT"])
def test_only_visibly_synthetic_symbols_can_be_authorised(symbol: str) -> None:
    with pytest.raises(TrustPolicyError):
        research_demo_trust([symbol])


def test_a_demo_policy_must_authorise_something() -> None:
    with pytest.raises(TrustPolicyError):
        research_demo_trust([])


def test_a_policy_is_immutable() -> None:
    with pytest.raises(dataclasses.FrozenInstanceError):
        DEMO.fixture_symbols = frozenset({"SYNTH-X"})  # type: ignore[misc]


# ----------------------------------------------------------------------
# 3. Admission changes no number
# ----------------------------------------------------------------------


def _verified_twin() -> FuturesProductPolicy:
    """The same values as the demo contract, as verified facts, production trust."""
    return FuturesProductPolicy(
        demo_contract(PRODUCTION_TRUST, VerificationStatus.VERIFIED_CURRENT_FACT)
    )


@pytest.mark.parametrize(
    ("entry", "stop", "risk"),
    [
        ("120", "118", "1000"),
        ("118", "120", "1000"),
        ("120", "119.5", "3"),
        ("120.0", "117.5", "999"),
    ],
)
def test_demo_sizing_equals_verified_sizing(entry: str, stop: str, risk: str) -> None:
    budget = RiskPolicy(mode=RiskMode.FIXED, fixed_risk=Decimal(risk))
    direction = Direction.LONG if Decimal(entry) > Decimal(stop) else Direction.SHORT
    demo = size_for_product(
        direction,
        Decimal(entry),
        Decimal(stop),
        FuturesProductPolicy(demo_contract(DEMO)),
        ACCOUNT,
        budget,
    )
    real = size_for_product(
        direction, Decimal(entry), Decimal(stop), _verified_twin(), ACCOUNT, budget
    )
    assert demo == real
    assert demo.outcome in {SizingOutcome.ALLOWED, SizingOutcome.NOT_PERMITTED}


def test_demo_off_grid_is_still_invalid() -> None:
    """Admission does not loosen the tick grid: the gate still refuses."""
    sizing = size_for_product(
        Direction.LONG,
        Decimal("120.2"),
        Decimal("118"),
        FuturesProductPolicy(demo_contract(DEMO)),
        ACCOUNT,
        BUDGET,
    )
    assert sizing.outcome is SizingOutcome.INVALID
    assert sizing.tick_feasibility is TickFeasibility.OFF_GRID


def test_demo_money_equals_verified_money() -> None:
    demo = FuturesProductPolicy(demo_contract(DEMO))
    real = _verified_twin()
    args = (Direction.SHORT, Decimal("120"), Decimal("117.5"), 3)
    assert pnl_for_product(demo, *args) == pnl_for_product(real, *args)
    margin_args = (ACCOUNT, Decimal("120"), 2, BUDGET)
    assert assess_margin_for_product(demo, *margin_args) == assess_margin_for_product(
        real, *margin_args
    )
    whatif_args = (
        Direction.LONG,
        Decimal("120"),
        2,
        Decimal("1000"),
        (Decimal("121"), Decimal("110")),
    )
    assert simulate_for_product(demo, *whatif_args) == simulate_for_product(real, *whatif_args)


def test_demo_contract_reports_no_unverified_issue_but_keeps_its_status() -> None:
    record = demo_contract(DEMO)
    codes = {issue.code.value for issue in contract_issues(record)}
    assert "UNVERIFIED_MULTIPLIER" not in codes
    assert record.multiplier.status is VerificationStatus.TEST_FIXTURE
    assert not record.multiplier.is_authoritative


# ----------------------------------------------------------------------
# 4. Nothing relabels; a snapshot cannot carry a policy
# ----------------------------------------------------------------------


def test_snapshot_never_stores_a_trust_policy() -> None:
    snapshot = FuturesSnapshotCodec(DEMO).snapshot(FuturesProductPolicy(demo_contract(DEMO)))
    assert "trust" not in repr(snapshot).lower()
    assert snapshot["contract"]["multiplier"]["status"] == "TEST_FIXTURE"


def test_restoring_applies_the_codecs_policy_not_the_rows() -> None:
    snapshot = FuturesSnapshotCodec(DEMO).snapshot(FuturesProductPolicy(demo_contract(DEMO)))

    in_production = FuturesSnapshotCodec().restore(snapshot)
    in_demo = FuturesSnapshotCodec(DEMO).restore(snapshot)

    assert not in_production.admits(in_production.point_value())
    assert in_demo.admits(in_demo.point_value())
    assert in_demo.point_value().status is VerificationStatus.TEST_FIXTURE
    with pytest.raises(UnverifiedFinancialFactError):
        pnl_for_product(in_production, Direction.LONG, Decimal("120"), Decimal("121"), 1)
