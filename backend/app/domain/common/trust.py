"""Which verification statuses a calculation may consume (WP1, decision WP1-D1).

``VerifiedValue.is_authoritative`` answers one fixed question: is this a
verified current fact? That never changes, and nothing here changes it. A
``TrustPolicy`` answers a narrower, composition-scoped question: may *this*
deployment's engines consume *this* fact for *this* symbol?

* ``PRODUCTION_TRUST`` - the default everywhere - admits exactly what
  ``is_authoritative`` admits: ``VERIFIED_CURRENT_FACT`` and nothing else. A
  contract or product built without an explicit policy gets it, so every
  existing caller behaves exactly as before.

* A research-demo policy (``research_demo_trust``) additionally admits a
  ``TEST_FIXTURE`` fact, and only when **all** of these hold:

  - the symbol is one of the policy's explicitly authorised fixture symbols;
  - every authorised symbol is visibly synthetic (``SYNTH-`` prefix), so no
    real-looking instrument can ever be authorised;
  - the fact's own ``source`` names the research-demo fixture
    (``RESEARCH_DEMO_FACT_SOURCE``), so a test fixture from anywhere else is
    still refused.

  ``UNVERIFIED``, ``DEVELOPMENT_DEFAULT`` and ``MOCK_DATA`` stay refused.

What this module deliberately is not:

* It never relabels a fact. A ``TEST_FIXTURE`` fact stays ``TEST_FIXTURE`` in
  every result, snapshot and response; only the gate's answer differs.
* It is not a global switch. There is no module-level mutable state. A policy
  is an immutable value handed to a contract by whoever builds the contract -
  in the running application, only the composition root (``app.main``) builds
  the demo policy, and only when the isolated Research Demo is configured.
* It changes no arithmetic. A formula receives the same ``Decimal`` it would
  have received had the fact been verified; the policy decides only whether
  the formula runs.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass

from app.domain.common.verification import VerificationStatus, VerifiedValue

SYNTHETIC_SYMBOL_PREFIX = "SYNTH-"
"""Every symbol a demo policy may authorise starts with this. It cannot be
mistaken for a VİOP ticker, and a policy naming anything else is refused at
construction."""

RESEARCH_DEMO_FACT_SOURCE = "RESEARCH_DEMO synthetic fixture"
"""The ``source`` prefix a ``TEST_FIXTURE`` fact must carry to be admitted by a
demo policy. Test fixtures elsewhere (the test suite's ``"test fixture"``) do
not carry it and stay refused even under a demo policy."""


class TrustPolicyError(ValueError):
    """A trust policy was constructed with an authorisation it may not hold."""


@dataclass(frozen=True, slots=True)
class TrustPolicy:
    """An immutable answer to "may this fact feed a calculation here?"."""

    name: str
    fixture_symbols: frozenset[str] = frozenset()

    def __post_init__(self) -> None:
        if not self.name.strip():
            raise TrustPolicyError("a trust policy needs a name")
        for symbol in self.fixture_symbols:
            if not symbol.startswith(SYNTHETIC_SYMBOL_PREFIX) or symbol == SYNTHETIC_SYMBOL_PREFIX:
                raise TrustPolicyError(
                    f"only visibly synthetic symbols ({SYNTHETIC_SYMBOL_PREFIX}*) may be "
                    f"authorised for fixture metadata, not {symbol!r}"
                )

    @property
    def admits_fixtures(self) -> bool:
        return bool(self.fixture_symbols)

    def admits(self, fact: VerifiedValue[object] | None, symbol: str) -> bool:
        """Whether ``fact`` may feed a calculation for ``symbol``."""
        if fact is None:
            return False
        if fact.status is VerificationStatus.VERIFIED_CURRENT_FACT:
            return True
        return (
            fact.status is VerificationStatus.TEST_FIXTURE
            and symbol in self.fixture_symbols
            and fact.source.startswith(RESEARCH_DEMO_FACT_SOURCE)
        )


PRODUCTION_TRUST = TrustPolicy(name="PRODUCTION")
"""The default. Admits ``VERIFIED_CURRENT_FACT`` only - identical to
``VerifiedValue.is_authoritative``."""


def research_demo_trust(symbols: Iterable[str]) -> TrustPolicy:
    """The Research Demo policy for exactly these synthetic symbols."""
    authorised = frozenset(symbols)
    if not authorised:
        raise TrustPolicyError("a research-demo policy must authorise at least one symbol")
    return TrustPolicy(name="RESEARCH_DEMO", fixture_symbols=authorised)
