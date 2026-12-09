"""The language an AI narrative is written in, from the client's request.

The deterministic analysis is language-neutral: its numbers, codes and
digests never depend on the reader's language. Only free text a model writes
does. The client states its display language in the standard
``Accept-Language`` header, so the JSON body of a financial request stays
byte-for-byte the same in every language.

Only the first preference is read, and only English and Turkish are
recognised; anything else means English, the product's default (D-007).
"""

from __future__ import annotations

from dataclasses import replace

from app.application.synthesis.use_case import SynthesisSettings

ENGLISH = "English"
TURKISH = "Turkish"


def narrative_language(accept_language: str | None) -> str:
    """``"Turkish"`` when the first preference is Turkish, else ``"English"``."""
    if not accept_language:
        return ENGLISH
    first = accept_language.split(",", 1)[0].split(";", 1)[0].strip().lower()
    return TURKISH if first == "tr" or first.startswith("tr-") else ENGLISH


def with_narrative_language(
    settings: SynthesisSettings, accept_language: str | None
) -> SynthesisSettings:
    """The synthesis policy with the narrative written in the client's language."""
    return replace(settings, locale=narrative_language(accept_language))
