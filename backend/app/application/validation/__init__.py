"""Strategy validation orchestration (research workstream, not Phase 16).

Drives the existing Phase 12 backtest runner - which drives the Phase 9 paper
engine and the Phase 3 risk engine - over explicit partitions and windows,
reads each run's outcomes through the Phase 10 source, and hands them to the
pure diagnostics in :mod:`app.domain.validation`. It computes no price, fill
or profit of its own, and it cannot place, size or approve anything.
"""
