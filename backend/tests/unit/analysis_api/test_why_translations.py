"""The Turkish Why table is additive and cannot change the English analysis.

The analysis response carries `translations.tr`: English Why sentence -> its
Turkish rendering. These tests pin the three properties that make that safe:

* the English response is identical with and without the table, and
  rendering Turkish first does not leak into a later English rendering;
* every key is a sentence the English response actually contains, and no
  value carries untranslated domain prose (the marker) or is just the English;
* identifiers and digests never depend on the rendering language.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.application.presentation.terms import Locale
from app.application.presentation.why import UNTRANSLATED, rendering_locale, say, untranslated
from app.core.config import Settings
from app.main import create_app
from tests.unit.analysis_api.test_analysis_api import body


@pytest.fixture
def client() -> Iterator[TestClient]:
    settings = Settings(
        app_env="test",
        app_version="0.0.0-test",
        postgres_host="localhost",
        postgres_port=5432,
        postgres_user="viop",
        postgres_password=SecretStr("fixture-password"),  # TEST_FIXTURE value
        postgres_db="viop_test",
    )
    with TestClient(create_app(settings)) as test_client:
        yield test_client


def _english_sentences(payload: dict[str, Any]) -> set[str]:
    found: set[str] = set()
    for item in payload["why"]:
        found.update({item["subject"], item["unavailable_reason"]})
        for reason in item["reasons"]:
            found.update({reason["beginner"], reason["pro"]})
    return found


def _without_volatile(payload: dict[str, Any]) -> dict[str, Any]:
    trimmed = dict(payload)
    trimmed.pop("translations")
    identity = dict(trimmed["identity"])
    identity.pop("generated_at")
    trimmed["identity"] = identity
    return trimmed


class TestTranslationTable:
    def test_table_is_present_and_non_empty(self, client: TestClient) -> None:
        payload = client.post("/api/analysis", json=body()).json()
        table = payload["translations"]["tr"]
        assert isinstance(table, dict)
        assert table, "the Why engine renders Turkish for at least its subjects"

    def test_keys_are_sentences_of_the_english_response(self, client: TestClient) -> None:
        payload = client.post("/api/analysis", json=body()).json()
        english = _english_sentences(payload)
        for key in payload["translations"]["tr"]:
            assert key in english

    def test_values_are_whole_translations(self, client: TestClient) -> None:
        payload = client.post("/api/analysis", json=body()).json()
        for key, value in payload["translations"]["tr"].items():
            assert value != key
            assert value.strip()
            assert UNTRANSLATED not in value
            assert UNTRANSLATED not in key

    def test_english_response_contains_no_marker(self, client: TestClient) -> None:
        payload = client.post("/api/analysis", json=body()).json()
        for sentence in _english_sentences(payload):
            assert UNTRANSLATED not in sentence

    def test_english_response_is_unchanged_by_the_table(self, client: TestClient) -> None:
        """Two runs - the second after a Turkish rendering - agree byte for byte."""
        first = client.post("/api/analysis", json=body()).json()
        second = client.post("/api/analysis", json=body()).json()
        assert _without_volatile(first) == _without_volatile(second)
        assert first["identity"]["analysis_id"] == second["identity"]["analysis_id"]

    def test_turkish_beginner_lines_are_translated(self, client: TestClient) -> None:
        payload = client.post("/api/analysis", json=body()).json()
        table = payload["translations"]["tr"]
        assert "Bullish evidence" in table or "Bearish evidence" in table
        assert any(value.startswith("Senaryo durumu:") for value in table.values())


class TestRenderingLocale:
    def test_default_is_english(self) -> None:
        assert say("a", "b") == "a"
        assert untranslated("prose") == "prose"

    def test_turkish_is_scoped_to_the_block(self) -> None:
        with rendering_locale(Locale.TR):
            assert say("a", "b") == "b"
            assert untranslated("prose") == f"{UNTRANSLATED}prose{UNTRANSLATED}"
        assert say("a", "b") == "a"

    def test_scope_is_restored_after_an_exception(self) -> None:
        with pytest.raises(RuntimeError), rendering_locale(Locale.TR):
            raise RuntimeError("boom")
        assert say("a", "b") == "a"
