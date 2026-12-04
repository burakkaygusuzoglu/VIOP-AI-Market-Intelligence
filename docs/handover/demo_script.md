# VIOP Intelligence: demonstration script (about 12 minutes)

**Before the session:**

1. Run `.\scripts\viop.ps1 demo`, and optionally `.\scripts\viop.ps1 start`.
2. Run `.\scripts\viop.ps1 status`. Both APIs should report ready.
3. Open http://localhost:5174 (the demo) and http://localhost:5173 (normal) in
   two tabs.

Keep the disclosure visible and say it out loud: **everything in the demo is
synthetic.**

| # | Time | Show | Say |
| --- | --- | --- | --- |
| 1 | 0:00 | The demo dashboard: banner, nav tag, system status | "A local research workstation. This tab is the Research Demo: synthetic candles and invented contract facts, disclosed on every screen." |
| 2 | 0:45 | Market Analysis: symbol `SYNTH-IDX`, upload `demo/datasets/SYNTH-IDX_1D.csv` and `SYNTH-IDX_1H.csv`, account 100000, risk 1000, entry 1077.5, stop 1067.5, then Analyse | "Every number comes from deterministic engines, not AI." Point at the 10 contracts, 1000 risk and 100 per contract, and the TEST_FIXTURE note. |
| 3 | 2:30 | Switch Beginner and Pro | "One set of facts, two renderings: plain language or raw values with references." |
| 4 | 3:15 | New analysis with stop 1067.3 | "Off the tick grid, so the engine refuses: INVALID, with its reason. It is not rounded silently." |
| 5 | 4:00 | Paper Trading: open a closed position, then its ledger | "An append-only ledger; fills are simulated from closed bars only." |
| 6 | 5:00 | Performance & Journal: overview, breakdowns, a journal note | "Metrics that cannot be computed say why; they are never shown as zero." |
| 7 | 6:00 | Replay: step the SYNTH-IDX session forward, then analyse at the cursor | "No look-ahead: only candles closed by this moment exist." |
| 8 | 7:00 | Backtesting: History, open a run, then Results, Decision trace and Positions | "The same engines, a full trace of every decision." |
| 9 | 8:30 | Strategy Validation: open the SYNTH-IDX document; walk-forward, Monte Carlo, scorecard | "Twelve holdout trades is below our 30-trade rule, so it says INSUFFICIENT_EVIDENCE. That is the honest answer, and we did not tune the data to change it." |
| 10 | 10:00 | The normal tab, Backtesting | "Without verified contract metadata the real application refuses, instead of guessing a multiplier." |
| 11 | 10:45 | Data Sources | "No licensed provider is connected, and the screen says so." |
| 12 | 11:15 | Close: architecture slide or the README diagram | "Hexagonal layers enforced by 53 contracts, about 5,000 backend tests, a browser smoke test, and isolation that fails closed." |

**If something fails live:** say exactly what failed and switch to the
screenshots in `docs/screenshots`. Never improvise a number.
