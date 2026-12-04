"""Research Demo contract metadata - synthetic, disclosed, never an exchange fact.

**Every value in this module is invented.** The numbers are round, chosen so a
person can check the arithmetic by hand, and they are not copied from, scaled
from or approximated to any VİOP or other exchange specification. The symbols
start with ``SYNTH-`` so they cannot be mistaken for a real ticker.

Every fact is labelled ``TEST_FIXTURE`` with the research-demo source. Nothing
here is ever relabelled ``VERIFIED_CURRENT_FACT``: the demo's trust policy
(``app.domain.common.trust``) admits these facts for these symbols, and that
admission is the only difference from the normal application.

``build_demo_provider`` checks its own output before returning it and refuses
to start the demo on any inconsistency (fail closed).
"""

from __future__ import annotations

from collections.abc import Iterable
from decimal import Decimal

from app.adapters.contract_metadata.manual_provider import ManualContractMetadataProvider
from app.domain.common.trust import (
    RESEARCH_DEMO_FACT_SOURCE,
    SYNTHETIC_SYMBOL_PREFIX,
    TrustPolicy,
    research_demo_trust,
)
from app.domain.common.verification import VerificationStatus, VerifiedValue
from app.domain.futures.contract import FuturesContract

DEMO_FACT_SOURCE = f"{RESEARCH_DEMO_FACT_SOURCE} - invented value, not an exchange specification"

DEMO_SPECIFICATIONS: tuple[tuple[str, str, str, str, str], ...] = (
    # symbol, name, multiplier, tick size, initial margin (all invented)
    ("SYNTH-IDX", "Synthetic index future (Research Demo)", "10", "0.5", "2000"),
    ("SYNTH-FX", "Synthetic currency future (Research Demo)", "1000", "0.001", "3000"),
)
DEMO_SYMBOLS: tuple[str, ...] = tuple(spec[0] for spec in DEMO_SPECIFICATIONS)


class DemoConfigurationError(RuntimeError):
    """The demo's synthetic metadata is not what the isolation rules require."""


def _fact(value: str, note: str) -> VerifiedValue[Decimal]:
    return VerifiedValue[Decimal](
        value=Decimal(value),
        status=VerificationStatus.TEST_FIXTURE,
        source=DEMO_FACT_SOURCE,
        note=note,
    )


def demo_contracts(trust: TrustPolicy) -> tuple[FuturesContract, ...]:
    """The synthetic contracts, carrying the policy the composition root chose."""
    return tuple(
        FuturesContract(
            symbol=symbol,
            underlying_symbol=f"{symbol}-UNDERLYING",
            contract_name=name,
            multiplier=_fact(multiplier, "round invented multiplier for hand-checkable arithmetic"),
            tick_size=_fact(tick, "round invented price increment"),
            initial_margin=_fact(margin, "round invented initial margin per contract"),
            trust=trust,
        )
        for symbol, name, multiplier, tick, margin in DEMO_SPECIFICATIONS
    )


def demo_trust() -> TrustPolicy:
    return research_demo_trust(DEMO_SYMBOLS)


def check_demo_contracts(contracts: Iterable[FuturesContract], trust: TrustPolicy) -> None:
    """Refuse anything but disclosed synthetic fixtures under the demo policy."""
    seen: list[str] = []
    for record in contracts:
        seen.append(record.symbol)
        if not record.symbol.startswith(SYNTHETIC_SYMBOL_PREFIX):
            raise DemoConfigurationError(f"{record.symbol!r} is not a synthetic symbol")
        if record.symbol not in trust.fixture_symbols:
            raise DemoConfigurationError(f"{record.symbol!r} is not authorised by the demo policy")
        if record.trust != trust:
            raise DemoConfigurationError(f"{record.symbol!r} carries a different trust policy")
        facts = (record.multiplier, record.tick_size, record.initial_margin)
        for fact in facts:
            if fact is None:
                continue
            if fact.status is not VerificationStatus.TEST_FIXTURE:
                raise DemoConfigurationError(
                    f"{record.symbol!r} carries a {fact.status.value} fact; the demo accepts "
                    "TEST_FIXTURE facts only, so no real-market fact can enter it"
                )
            if not fact.source.startswith(RESEARCH_DEMO_FACT_SOURCE):
                raise DemoConfigurationError(f"{record.symbol!r} carries an undisclosed source")
    if sorted(seen) != sorted(trust.fixture_symbols):
        raise DemoConfigurationError("the demo policy and the demo contracts disagree")


def build_demo_provider(trust: TrustPolicy) -> ManualContractMetadataProvider:
    """The demo's contract provider, checked before it is handed out."""
    contracts = demo_contracts(trust)
    check_demo_contracts(contracts, trust)
    return ManualContractMetadataProvider(contracts)
