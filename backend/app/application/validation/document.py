"""A validation result as a JSON document - the form it is published in.

Deterministic and lossless for everything a reader needs: decimals stay exact
strings, times are ISO-8601, enums are their values, durations are seconds.
The same result always produces the same document, so a published result can
be compared byte for byte with a re-derivation.

One deliberate reduction: a parameter-sensitivity row's sealed trade sample is
published as its trade count and the moment it was sealed from, not as the
trades themselves - the trades are in the run's own ledger, and repeating them
here would be a second copy of numbers the ledger already holds.
"""

from __future__ import annotations

import dataclasses
from collections.abc import Mapping
from datetime import date, datetime, timedelta
from decimal import Decimal
from enum import Enum
from typing import Any

from app.domain.validation.partition import SelectionSample
from app.domain.validation.result import ValidationResult

__all__ = ["DOCUMENT_VERSION", "to_document"]

DOCUMENT_VERSION = "validation-document/v1"


def to_document(result: ValidationResult) -> dict[str, Any]:
    document = _plain(result)
    assert isinstance(document, dict)  # noqa: S101 - a dataclass becomes a mapping
    return {"document_version": DOCUMENT_VERSION, **document}


def _plain(value: object) -> Any:  # noqa: PLR0911 - one branch per JSON shape
    if value is None or isinstance(value, bool | int | str):
        return value
    if isinstance(value, Enum):
        return value.value
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, datetime | date):
        return value.isoformat()
    if isinstance(value, timedelta):
        return format(Decimal(str(value.total_seconds())), "f")
    if isinstance(value, SelectionSample):
        return {
            "trade_count": len(value.trades),
            "sealed_from": value.sealed_from.isoformat(),
        }
    if dataclasses.is_dataclass(value) and not isinstance(value, type):
        return {f.name: _plain(getattr(value, f.name)) for f in dataclasses.fields(value)}
    if isinstance(value, Mapping):
        return {str(k): _plain(v) for k, v in value.items()}
    if isinstance(value, tuple | list):
        return [_plain(item) for item in value]
    raise TypeError(f"{type(value).__name__} has no document form")
