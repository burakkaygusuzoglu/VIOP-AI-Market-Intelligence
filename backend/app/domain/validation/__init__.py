"""Strategy validation: measuring research evidence, never producing a trade.

A research workstream parallel to the phased plan (not Phase 16). This
package holds the deterministic vocabulary and arithmetic for asking whether
a strategy's measured results generalise: data partitions with a sealed
holdout, walk-forward windows, robustness diagnostics, sample sufficiency,
regime grouping, a backtest-versus-shadow comparison and a research
scorecard.

It computes no fill, no price and no profit. Every amount it summarises is a
``PositionOutcome`` the Phase 9 engine already recorded in a ledger; every
headline metric it reports comes from :mod:`app.domain.performance`. It
cannot place, size or approve anything, and it imports nothing that can.

Pure: stdlib and ``app.domain`` only.
"""
