"""What the Anthropic adapters actually put on the wire.

The adapters build their request from the SDK's own typed params, so a shape
the installed SDK does not accept should be a type error. anthropic 2.x turned
``MessageParam`` from a TypedDict into a Union alias, and the adapters'
``MessageParam(...)`` calls stopped type-checking: CI, which resolves the
newest SDK, failed while the local environment, still on 1.x, passed.

These tests drive the real SDK client through a mock HTTP transport - no
network, no key - and assert the exact JSON body, so whichever SDK version is
installed, the request the provider receives is the one intended. The SDK
speaks ``httpx2`` (its own HTTP dependency, in 1.x and 2.x alike) and refuses a
plain ``httpx`` client, so the mock is built from ``httpx2``.
"""

from __future__ import annotations

import base64
import json
from typing import Any

import anthropic
import httpx2
import pytest

from app.adapters.synthesis.transport import (
    AnthropicSynthesisTransport,
    SynthesisTransportRequest,
)
from app.adapters.vision.transport import AnthropicVisionTransport, VisionRequest

pytestmark = pytest.mark.unit

REPLY = {
    "id": "msg_test",
    "type": "message",
    "role": "assistant",
    "model": "test-model",
    "content": [{"type": "text", "text": "ok"}],
    "stop_reason": "end_turn",
    "stop_sequence": None,
    "usage": {"input_tokens": 11, "output_tokens": 3},
}


REAL_CLIENT = anthropic.AsyncAnthropic


def recording_http(sent: list[dict[str, Any]]) -> httpx2.AsyncClient:
    def handler(request: httpx2.Request) -> httpx2.Response:
        assert request.url.path.endswith("/v1/messages")
        sent.append(json.loads(request.content))
        return httpx2.Response(200, json=REPLY)

    return httpx2.AsyncClient(transport=httpx2.MockTransport(handler))


def recording_client(sent: list[dict[str, Any]]) -> anthropic.AsyncAnthropic:
    return REAL_CLIENT(api_key="test-key-not-real", max_retries=0, http_client=recording_http(sent))


async def test_the_vision_request_is_one_user_message_with_image_then_text() -> None:
    sent: list[dict[str, Any]] = []
    image = b"\x89PNG fixture bytes"
    transport = AnthropicVisionTransport(
        api_key=None, timeout_seconds=5, max_retries=0, client=recording_client(sent)
    )

    response = await transport.send(
        VisionRequest(
            system="system text",
            user_message="describe the chart",
            image_bytes=image,
            image_media_type="image/png",
            max_tokens=256,
            model="test-model",
        )
    )

    (body,) = sent
    assert body["model"] == "test-model"
    assert body["max_tokens"] == 256
    assert body["system"] == "system text"
    assert body["messages"] == [
        {
            "role": "user",
            "content": [
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": base64.standard_b64encode(image).decode("ascii"),
                    },
                },
                {"type": "text", "text": "describe the chart"},
            ],
        }
    ]
    assert response.text == "ok"
    assert (response.usage.input_tokens, response.usage.output_tokens) == (11, 3)


async def test_the_synthesis_request_is_one_user_message_of_text(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    sent: list[dict[str, Any]] = []

    def with_recording(**kwargs: Any) -> anthropic.AsyncAnthropic:
        # The adapter's own constructor arguments are kept; only the HTTP
        # layer underneath the real SDK client is replaced.
        assert kwargs["api_key"] == "test-key-not-real"
        return REAL_CLIENT(**kwargs, http_client=recording_http(sent))

    monkeypatch.setattr(anthropic, "AsyncAnthropic", with_recording)
    transport = AnthropicSynthesisTransport("test-key-not-real", timeout_seconds=5, max_retries=0)

    response = await transport.send(
        SynthesisTransportRequest(
            system="system text", user_message="the evidence", model="test-model", max_tokens=512
        )
    )

    (body,) = sent
    assert body["model"] == "test-model"
    assert body["max_tokens"] == 512
    assert body["system"] == "system text"
    assert body["messages"] == [{"role": "user", "content": "the evidence"}]
    assert response.text == "ok"
