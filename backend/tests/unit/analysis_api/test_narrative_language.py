"""The AI narrative is written in the reader's language; nothing else changes.

The client states its display language in ``Accept-Language``. It reaches the
synthesis prompt and nothing else: the request body, the deterministic
analysis and its digest are the same in both languages.

The provider is the real Claude synthesizer over a **fake transport**: the
test reads the exact prompt that would have been sent, and no network, key or
money is involved.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.adapters.synthesis.claude_synthesizer import (
    ClaudeMarketSynthesizer,
    SynthesizerConfig,
)
from app.adapters.synthesis.transport import (
    SynthesisTransportRequest,
    SynthesisTransportResponse,
    SynthesisUsage,
)
from app.api.language import narrative_language
from app.api.routes.analysis import get_synthesis_settings, get_synthesizer
from app.application.synthesis.use_case import SynthesisSettings
from tests.unit.analysis_api.test_analysis_api import body
from tests.unit.analysis_api.test_analysis_synthesis import MODEL, WINDOW, _payload, make_client


@dataclass
class FakeTransport:
    """Records every request; answers with a structurally valid draft."""

    sent: list[SynthesisTransportRequest] = field(default_factory=list)

    async def send(self, request: SynthesisTransportRequest) -> SynthesisTransportResponse:
        self.sent.append(request)
        return SynthesisTransportResponse(
            text=json.dumps(_payload("NO_TRADE")), usage=SynthesisUsage(model=MODEL)
        )


def _client(transport: FakeTransport) -> TestClient:
    client = make_client(ClaudeMarketSynthesizer(transport, SynthesizerConfig(model=MODEL)))
    app: Any = client.app
    app.dependency_overrides[get_synthesis_settings] = lambda: SynthesisSettings(
        model=MODEL, tokens=WINDOW
    )
    app.dependency_overrides[get_synthesizer] = lambda: ClaudeMarketSynthesizer(
        transport, SynthesizerConfig(model=MODEL)
    )
    return client


def _analyse(language: str | None) -> tuple[dict[str, Any], SynthesisTransportRequest]:
    transport = FakeTransport()
    headers = {} if language is None else {"Accept-Language": language}
    with _client(transport) as client:
        response = client.post("/api/analysis", json=body(), headers=headers)
    assert response.status_code == 200
    assert len(transport.sent) == 1
    return response.json(), transport.sent[0]


class TestTheNarrativeFollowsTheReader:
    def test_turkish_reader_gets_a_turkish_instruction(self) -> None:
        _, sent = _analyse("tr")
        assert "Write the synthesis in Turkish." in sent.user_message + sent.system

    def test_english_reader_gets_an_english_instruction(self) -> None:
        _, sent = _analyse("en")
        assert "Write the synthesis in English." in sent.user_message + sent.system

    def test_no_header_means_english(self) -> None:
        _, sent = _analyse(None)
        assert "Write the synthesis in English." in sent.user_message + sent.system

    def test_only_the_language_line_differs_between_languages(self) -> None:
        english, en = _analyse("en")
        turkish, tr = _analyse("tr")
        assert en.system == tr.system
        assert en.user_message.replace("English", "Turkish") == tr.user_message
        # The deterministic analysis is language-neutral.
        assert english["synthesis"]["context_digest"] == turkish["synthesis"]["context_digest"]
        assert english["identity"]["datasets"] == turkish["identity"]["datasets"]
        for key in ("risk", "scenarios", "evidence", "chart", "facts", "technical"):
            assert english[key] == turkish[key], key


@pytest.mark.parametrize(
    ("header", "expected"),
    [
        ("tr", "Turkish"),
        ("tr-TR", "Turkish"),
        ("tr-TR,tr;q=0.9,en;q=0.8", "Turkish"),
        ("TR", "Turkish"),
        ("en", "English"),
        ("en-GB,tr;q=0.9", "English"),
        ("de", "English"),
        ("", "English"),
        (None, "English"),
        ("trx", "English"),
    ],
)
def test_narrative_language_reads_only_the_first_preference(
    header: str | None, expected: str
) -> None:
    assert narrative_language(header) == expected
