"""The drawdown series the charts draw agrees with the headline figure."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest

from app.domain.performance import PnlBasis, TimelinePoint, drawdown_curve, max_drawdown_absolute

START = datetime(2026, 1, 1, tzinfo=UTC)


def _points(*amounts: str) -> tuple[TimelinePoint, ...]:
    running = Decimal("0")
    points = []
    for index, amount in enumerate(amounts):
        running += Decimal(amount)
        points.append(
            TimelinePoint(
                position_id=f"P{index}",
                terminal_time=START + timedelta(hours=index),
                amount=Decimal(amount),
                cumulative=running,
            )
        )
    return tuple(points)


@pytest.mark.parametrize(
    "amounts",
    [
        ("100", "-40", "-30", "120", "-10"),
        ("-50",),
        ("-10", "-20", "5"),
        ("10", "20", "30"),
        ("0", "0"),
    ],
)
def test_maximum_of_the_curve_is_the_reported_drawdown(amounts: tuple[str, ...]) -> None:
    points = _points(*amounts)
    curve = drawdown_curve(points)
    assert len(curve) == len(points)
    assert all(depth >= 0 for depth in curve)
    reported = max_drawdown_absolute(points, PnlBasis.REALIZED_GROSS)
    assert reported.value == max(curve)


def test_curve_starts_from_a_zero_origin() -> None:
    assert drawdown_curve(_points("-50", "20")) == (Decimal("50"), Decimal("30"))


def test_empty_timeline_has_no_curve() -> None:
    assert drawdown_curve(()) == ()
