# Visual acceptance index — frontend quality closure

Captured by `frontend/scripts/browser-smoke.mjs --screenshots docs/screenshots`
against the running local stacks (Research Demo on :5174, normal on :5173),
headless Chromium at 1440×900 unless stated. Every image of the Research Demo
shows **synthetic data**; nothing here is market evidence.

Status column: to be filled in by the human reviewer (ACCEPT / CHANGE + note).

## Portfolio set (English, top level)

| File | Shows | Status |
|---|---|---|
| `dashboard-desktop.png` | Research Overview, desktop | |
| `dashboard-tablet.png` | Research Overview, 820 px | |
| `dashboard-mobile.png` | Research Overview, 390 px | |
| `market-analysis.png` | Analysis result after a sized analysis | |
| `risk-assessment.png` | Risk section of the same result | |
| `paper-trading.png` | Paper positions with the SYNTHETIC DEMO badge | |
| `performance-analytics.png` | Performance & Journal report | |
| `backtesting.png` | A stored backtest run, Results tab | |
| `strategy-validation.png` | A published validation (INSUFFICIENT_EVIDENCE) | |

## Bilingual set (`en/` and `tr/`, same file names)

| File | Shows | EN | TR |
|---|---|---|---|
| `dashboard.png` | Research Overview with the guided demo | | |
| `analysis-form.png` | Market Analysis form | | |
| `analysis-sample.png` (en only) | Form after "Load SYNTH-IDX sample" — filled, not submitted | | – |
| `analysis-chart.png` | Interactive chart: zoomed and panned window, EMA overlays, RSI and MACD panes, planned entry and stop lines, legend toggles | | |
| `paper.png` | Paper Trading | | |
| `performance.png` | Performance & Journal | | |
| `performance-curve.png` | Cumulative / per-trade / drawdown curve | | |
| `replay.png` | Market Replay | | |
| `backtest.png` | Backtesting | | |
| `backtest-curve.png` | Backtest result curve and trade table | | |
| `validation.png` | Strategy Validation | | |
| `validation-charts.png` | Scorecard strip and dimension cards | | |
| `sources.png` | Data Sources | | |
| `live.png` | Live Simulation (demo only; replayed history, not real time) | | |
| `shadow.png` | Shadow Mode (demo only) | | |
| `analysis-mobile.png` (en only) | Market Analysis at 390 px | | – |
| `dashboard-768.png`, `dashboard-360.png` (tr only) | Turkish dashboard at 768 and 360 px | – | |

## What to look for

- Turkish screens: no English sentences except the language switcher's own
  "English" option (the smoke test counts these; the last run found 0).
- Charts: labels never crossed by lines; values on the chart are the
  server's strings; nothing drawn where the data has no value.
- The demo banner and the SYNTHETIC DEMO badge on every demo screen.
- Known, documented limitations (see `PROJECT_STATE.md`): backtest trade
  amounts are shown exactly as stored, including long trailing zeros such as
  `-60.000000000000000`; the native date picker draws in the browser's own
  language, so each date input restates the chosen date in the app language
  beneath it.
