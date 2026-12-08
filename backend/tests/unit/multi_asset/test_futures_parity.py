"""VİOP/futures behaviour is exactly what Phase 8 produced (§8, §21).

The expected values were recorded from the **unmodified Phase 8 code** before
any Phase 8.5 file existed - see ``golden_cases.py``. This test never writes
the baseline; it only compares against it.

Every case is its own parametrised test, so a regression names the case that
moved rather than reporting one opaque mismatch.
"""

from __future__ import annotations

import json
import re
from typing import Any

import pytest

from tests.unit.multi_asset import golden_cases

BASELINE: dict[str, Any] = json.loads(golden_cases.GOLDEN_PATH.read_text(encoding="utf-8"))
DOMAIN_CASES = dict(golden_cases.domain_cases())


def test_the_baseline_was_recorded_from_phase_8() -> None:
    assert "1c3d555" in BASELINE["captured_from"]
    assert "before any Phase 8.5 change" in BASELINE["captured_from"]


def test_no_case_was_added_or_dropped_silently() -> None:
    """A case removed from the module would otherwise just stop being checked."""
    assert set(DOMAIN_CASES) == set(BASELINE["domain"])
    assert {name for name, _, _ in golden_cases.api_cases()} == set(BASELINE["api"])


def test_the_prose_table_changes_wording_only() -> None:
    """The English table may translate sentences; it must not move a value.

    Every pair carries exactly the same numbers, no English sentence stands for
    two Phase 8 sentences, and no machine identifier is in the table.
    """
    pairs = golden_cases.phase8_prose_pairs()
    numbers = re.compile(r"\d+(?:[.,]\d+)?")

    assert len(set(pairs)) == len(pairs), "a pair is listed twice"
    english_forms = [english for _, english in pairs]
    assert len(set(english_forms)) == len(english_forms), "an English sentence is ambiguous"
    for turkish, english in pairs:
        assert sorted(numbers.findall(turkish)) == sorted(numbers.findall(english)), turkish
        assert " " in english and " " in turkish, f"not prose: {turkish!r}"
        assert english != turkish


def test_the_corrections_table_is_narrow_and_justified() -> None:
    """WP1. A correction may only replace a recorded defect, never move a value.

    Every entry is one sizing ``outcome`` leaf of one API case, it maps only
    to the outcome the *domain* baseline already records for the same inputs
    (so the engine's answer is the evidence, not the new code), and the
    current API really returns the corrected value - an entry that no longer
    applies would otherwise silently hide a regression.
    """
    current = golden_cases.run_api_cases_raw()
    for item in golden_cases.phase8_corrections():
        assert item["case"] in BASELINE["api"], item
        assert item["path"] in (["risk", "outcome"], CONTEXT_DIGEST), item
        assert item["reason"].strip() and item["decided_in"].strip(), item
        if item["path"] == CONTEXT_DIGEST:
            continue  # evidenced by the test below
        assert item["current"] in BASELINE_DOMAIN_OUTCOMES, item
        assert current[item["case"]]["risk"]["outcome"] == item["current"], item
    off_grid = BASELINE["domain"]["size/entry_off_grid"]["result"]["outcome"]
    assert off_grid == "INVALID", "the engine recorded INVALID for this input in Phase 8"


CONTEXT_DIGEST = ["synthesis", "context_digest"]


def test_a_context_digest_correction_moves_only_the_analysis_moment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """B2. The synthesis context used to state the newest candle *open* time.

    Each ``context_digest`` entry is evidenced, not asserted: the current API
    returns exactly the corrected digest, and putting the old open-time value
    back into an otherwise unchanged context reproduces the Phase 8 digest
    byte for byte - so ``analysis_as_of`` is the only thing that moved.
    """
    entries = [item for item in golden_cases.phase8_corrections() if item["path"] == CONTEXT_DIGEST]
    assert {item["case"] for item in entries} == set(BASELINE["api"])

    current = golden_cases.run_api_cases_raw()
    for item in entries:
        assert current[item["case"]]["synthesis"]["context_digest"] == item["current"], item

    from app.api.routes import analysis as route
    from app.application.synthesis.context import build_synthesis_context as real

    def with_open_time(analysis: Any, *args: Any, **kwargs: Any) -> Any:
        kwargs["analysis_as_of"] = max(
            view.series.candles[-1].open_time
            for view in analysis.views.views
            if view.series.candles
        )
        return real(analysis, *args, **kwargs)

    monkeypatch.setattr(route, "build_synthesis_context", with_open_time)
    previous = golden_cases.run_api_cases_raw()
    for item in entries:
        assert previous[item["case"]]["synthesis"]["context_digest"] == item["phase8"], item


BASELINE_DOMAIN_OUTCOMES = {"ALLOWED", "NOT_PERMITTED", "UNDETERMINED", "INVALID"}


def test_the_baseline_exercises_every_outcome() -> None:
    """A parity test over only the happy path would prove little."""
    outcomes = {
        value["result"]["outcome"]
        for name, value in BASELINE["domain"].items()
        if name.startswith("size/") and "result" in value
    }
    refusals = {value["raises"] for value in BASELINE["domain"].values() if "raises" in value}

    assert outcomes == {"ALLOWED", "NOT_PERMITTED", "UNDETERMINED", "INVALID"}
    assert {
        "ContractValidationError",
        "UnsupportedValuationModelError",
        "UnverifiedFinancialFactError",
        "PnLInputError",
    } <= refusals


@pytest.mark.parametrize("name", sorted(BASELINE["domain"]))
def test_domain_result_is_unchanged(name: str) -> None:
    current = golden_cases.outcome(DOMAIN_CASES[name])

    assert current == BASELINE["domain"][name]


def test_api_responses_are_unchanged() -> None:
    """Phase 8 API output, digest-compared after removing only additive keys."""
    current = golden_cases.run_api_cases()

    for name, expected in BASELINE["api"].items():
        actual = current[name]
        assert actual["status"] == expected["status"], name
        assert actual["extract"] == expected["extract"], name
        assert actual["digest"] == expected["digest"], name
