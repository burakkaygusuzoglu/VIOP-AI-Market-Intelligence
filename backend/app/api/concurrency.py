"""Per-capability concurrency limits for expensive endpoints (WP1).

Analysis, backtest runs and strategy validations are CPU-bound work executed
inside the request. Their *size* is already bounded where the work is defined
(``InputLimits``, ``RunBounds``: 2,500 boundaries and 200 positions per run,
``MAX_RUNS``: 64 runs per validation, the Monte Carlo simulation range). This
module bounds how many of them may run **at once**.

Design, and its honest limits:

* **Refuse, never queue.** A request that finds every slot taken is answered
  ``429 BUSY`` immediately, with ``Retry-After``. Queuing would turn a burst
  into unbounded waiting work held in memory.
* **A slot is held until the computation actually ends.** The work runs inside
  the ``async with`` block, so the slot is released only when the awaited
  computation returns or raises. There is no response timeout: a timeout
  that answered the client while the computation kept running would be
  reported as a cancellation that never happened. The work is bounded by its
  input limits instead.
* **Check-and-take is atomic.** There is no ``await`` between testing the
  semaphore and acquiring it, and the event loop runs one coroutine at a time,
  so two concurrent requests cannot both pass the check.
* **Per process.** The counters live in this process. The container runs a
  single uvicorn worker, so this is the whole service; running several
  workers or replicas would multiply the limit by their number. That is a
  documented limit of in-process controls, not something this module hides.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

from fastapi import HTTPException, Request, status

ANALYSIS = "analysis"
BACKTEST = "backtest"
VALIDATION = "validation"

DEFAULT_SLOTS: dict[str, int] = {ANALYSIS: 2, BACKTEST: 1, VALIDATION: 1}
"""Small on purpose. One backtest or one validation at a time keeps a local
single-user machine responsive; two analyses lets a Replay analysis and an
Analyze request overlap. A validation runs up to 64 backtests internally, so it
is never run beside another."""


@dataclass
class CapabilityGate:
    """A non-blocking slot counter for one capability."""

    name: str
    slots: int
    _in_use: int = field(default=0, init=False)

    def __post_init__(self) -> None:
        if self.slots < 1:
            raise ValueError("a capability needs at least one slot")

    @property
    def in_use(self) -> int:
        return self._in_use

    @asynccontextmanager
    async def slot(self) -> AsyncIterator[None]:
        if self._in_use >= self.slots:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail={
                    "code": "BUSY",
                    "detail": (
                        f"a {self.name} computation is already running; at most {self.slots} "
                        "may run at once. Nothing was started - try again when it finishes."
                    ),
                },
                headers={"Retry-After": "5"},
            )
        self._in_use += 1
        try:
            yield
        finally:
            self._in_use -= 1


def build_gates(slots: dict[str, int] | None = None) -> dict[str, CapabilityGate]:
    chosen = {**DEFAULT_SLOTS, **(slots or {})}
    return {name: CapabilityGate(name, count) for name, count in chosen.items()}


def capability_slot(request: Request, name: str) -> CapabilityGate:
    """The gate the composition root composed for ``name``.

    Missing gates fail closed: an expensive route with no composed gate is a
    wiring error, answered 503 rather than run unbounded.
    """
    gates: dict[str, CapabilityGate] | None = getattr(request.app.state, "capability_gates", None)
    if gates is None or name not in gates:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "LIMITS_NOT_CONFIGURED", "detail": f"no limit is composed for {name}"},
        )
    return gates[name]


__all__ = [
    "ANALYSIS",
    "BACKTEST",
    "VALIDATION",
    "CapabilityGate",
    "build_gates",
    "capability_slot",
]
