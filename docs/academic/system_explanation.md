# VIOP AI Market Intelligence — System Explanation

An academic description of the implemented system, written for a Computer
Engineering graduation review. It describes what exists in this repository
today. Where something is planned but not built, it says so. It reports no
trading performance, because none has been measured on verified real market
data (see section 14).

The authoritative requirements document is `docs/viop_master_spec.md`; the
detailed design record is `docs/architecture.md`. Section numbers written as
"§N" refer to the master specification.

---

## 1. Purpose and scope

VIOP AI Market Intelligence is a **decision-support and research** application
for futures contracts traded on Borsa Istanbul's derivatives market (VİOP). It
analyses historical price data across several timeframes, explains the market
picture in plain language, assesses whether a trade would fit a user's risk
limits, and lets the user practise and evaluate ideas in simulation.

It is deliberately **not** a trading bot:

- **Execution is permanently disabled** (§120). The system never sends an
  order, never connects to a broker, never asks for broker credentials and
  never automates a broker website.
- **The language model never owns a number.** Indicators, market structure,
  position size, P&L and margin are computed by deterministic, tested Python.
  The model only interprets and challenges those results.
- **No profitability is claimed.** The product uses conditional language
  ("bullish bias", "waiting for confirmation", "uncertain") and a safety
  scanner rejects guaranteed-profit or certainty claims.

## 2. Problem statement and design goals

Retail traders frequently face three problems: (1) indicators and opinions are
mixed together with no visible provenance; (2) position sizing is skipped or
done by hand; (3) AI tools produce confident numbers that are not traceable to
data. The system's design goals answer these directly:

| Goal | How the implementation meets it |
| --- | --- |
| Every number is traceable | Each value carries a provenance label (calculated, market data, user confirmed, read from image, AI inference, unverified, missing). |
| Risk before opinion | A deterministic suitability layer can veto a setup ("NO TRADE") regardless of what the analysis or the model says. |
| Honest uncertainty | Missing data is reported as missing, never as zero; unverified contract facts block position sizing instead of being guessed. |
| Same engines everywhere | Live simulation, replay, backtesting and Shadow Mode share one set of deterministic engines; only the data source changes. |
| Explainability | A "Why Engine" attaches reasons to every score and statement, presented at two levels (Beginner and Pro). |

## 3. System overview

The system has three runtime services, defined in `docker-compose.yml`:

1. **Backend** — Python 3, FastAPI, SQLAlchemy, Alembic.
2. **Frontend** — React 19 + TypeScript single-page application built by Vite
   and served by an nginx container.
3. **PostgreSQL 17** — persistence for paper trading, the journal, replay
   sessions, backtests, Shadow Mode, verified facts and validation results.
   Schema history is ten Alembic migrations (`0001_baseline` …
   `0010_strategy_validation`).

User-facing features (all reachable from the dashboard):

- **Analyze Market** — upload historical OHLCV candles; receive a
  multi-timeframe analysis, risk assessment, scenarios, evidence and
  explanations. Optional chart-screenshot reading is a separate tool.
- **Paper Trading** — simulated positions with a full event ledger.
- **Journal and Performance** — realised results of simulated trades,
  breakdowns, drawdown and streaks, with fees shown as "not modelled" when
  they were not.
- **Market Replay** — step candle by candle through stored history, analysing
  only candles that had closed at the replayed moment.
- **Backtesting** — run the registered rule-based strategy over stored data
  with explicit simulation assumptions (slippage, fees, same-candle ambiguity).
- **Live Simulation** and **Shadow Mode** — stream stored data through the live
  pipeline and record what the strategy *would* have signalled, without trades.
- **Data Sources** — the provenance and verification state of contract
  metadata.
- **Strategy Validation** — read-only research documents (partitions,
  walk-forward, regimes, robustness, Monte Carlo, shadow comparison).

## 4. Architecture

The backend follows a **hexagonal (ports and adapters)** architecture:

```
api  ──▶  application  ──▶  domain
               ▲
           adapters (implement application ports)
```

- `app/domain/` — pure financial and analytical logic, standard library only
  (no FastAPI, Pydantic, SQLAlchemy or SDKs). Packages include `technical`,
  `structure`, `analysis`, `risk`, `futures`, `suitability`, `paper`,
  `backtest`, `replay`, `live`, `shadow`, `performance`, `validation`.
- `app/application/` — use cases, DTOs, ports (interfaces) and the
  presentation layer that turns domain results into explanations.
- `app/adapters/` — the only place infrastructure appears: PostgreSQL stores,
  CSV and synthetic market-data providers, the manual contract-metadata
  provider, and the Claude vision and synthesis transports.
- `app/api/` — FastAPI routes and response schemas.
- `app/main.py` and `app/api/dependencies.py` — the **composition root**, the
  only place adapters are attached to ports.

**Why this architecture.** Financial calculations must be testable in
isolation and impossible to couple accidentally to a database, a web framework
or an AI SDK. Keeping the domain dependency-free makes every engine a pure
function of its inputs, which is what allows replay, backtest and Shadow Mode
to reuse the same code as the live path.

**How it is enforced.** The dependency rules are not conventions: 51
import-linter contracts in `backend/pyproject.toml` are executed by
`tests/unit/test_architecture.py`. Examples: the domain may not import any
infrastructure library; the risk engine may not import the analysis engines;
adapters may not import indicator, structure, risk or analysis modules. A
violating import fails the build.

Inside the domain, the order is also strict: `market → technical → structure
→ analysis`, with `risk` kept analysis-blind and only `suitability` allowed to
combine an analysis result with a risk result.

## 5. Technology choices

| Technology | Where | Reason for choosing it |
| --- | --- | --- |
| Python 3 | backend | Mature numerical ecosystem, `decimal.Decimal` for exact money arithmetic, strong typing with mypy. |
| `Decimal` (not float) | all prices and money | Binary floating point cannot represent prices like 0.1 exactly; financial values must not drift. |
| FastAPI + Pydantic v2 | API edge | Typed request/response validation and generated OpenAPI; Pydantic is confined to the API and settings layer. |
| SQLAlchemy 2 (async) + psycopg 3 | persistence adapters | Typed ORM with async I/O; PostgreSQL CHECK and foreign-key constraints back up domain invariants (for example, append-only ledgers). |
| Alembic | migrations | Versioned, reviewable schema evolution. |
| PostgreSQL 17 | database | Transactions, constraints and reliable concurrency for ledgers and idempotent publishing. |
| Anthropic Claude SDK | `app/adapters/vision`, `app/adapters/synthesis` only | Vision extraction from chart screenshots and narrative synthesis. Disabled unless explicitly configured; no default model id is assumed. |
| Pillow | one module | Bounded image decoding before any byte is sent to a provider (decompression-bomb guard). |
| React 19 + TypeScript | frontend | Component model with static typing of every API payload. |
| Zod | frontend API boundary | Runtime validation of every server response; an unexpected payload becomes an error state, not a rendered guess. |
| TanStack Query | frontend | Request caching and cancellation; stale responses cannot overwrite newer ones. |
| Vite, Vitest, Testing Library | frontend build and tests | Fast build; tests that query by accessible role and label, which also checks accessibility. |
| Ruff, mypy, import-linter, ESLint, Prettier | quality gates | Lint, formatting, static typing (mypy run for both Linux and Windows targets) and architecture enforcement. |
| Docker Compose | local runtime | Reproducible three-service stack with health checks. |

Every dependency has a written justification in `backend/pyproject.toml`
(§106); none was added for appearance.

## 6. End-to-end flow of an analysis request

1. The user uploads OHLCV candles per timeframe, chooses a symbol and
   optionally enters account size, risk settings, planned entry and stop.
2. The frontend validates inputs and calls `POST /api/analysis`.
3. The backend loads and quality-checks the candles (ordering, gaps,
   duplicates, non-finite values). Timeframes are assigned roles —
   **Regime (1D), Bias (1H), Setup (15M), Entry (5M)**. A timeframe whose data
   would leak information from after the analysis moment is **excluded and
   reported**, never silently used (temporal coherence).
4. The **technical engine** computes indicators; the **structure engine**
   computes swings, zones, breakouts, divergences and regime.
5. The **analysis orchestrator** produces per-timeframe directions, evidence
   for and against, three independent scenarios (bullish, bearish, neutral)
   and a heuristic **Setup Quality** score out of 100 — explicitly labelled
   "not a probability".
6. The **risk engine** sizes the position from verified contract metadata; the
   **suitability** layer combines both and can issue a blocking NO TRADE.
7. If configured, **AI synthesis** receives a bounded, canonical context and
   returns a structured narrative that is validated and safety-scanned before
   it can be shown. If it is not configured or fails, the response carries a
   system status, never a market verdict.
8. The **presentation layer** builds Beginner and Pro explanations, the
   checklist, risk warnings and the Why Engine output.
9. The frontend validates the response with Zod and renders it. Beginner mode
   hides raw floats and reference ids; Pro mode shows them. Both modes show
   the same facts and the same blockers.

## 7. Deterministic analysis engines

**Technical engine** (`app/domain/technical`). Implemented indicators: SMA,
EMA, RSI (Wilder smoothing), MACD, Bollinger Bands, ATR and true range, ADX,
historical volatility, VWAP with daily anchors, relative volume, volume moving
average and volume acceleration. Each function validates its period and input
lengths and rejects non-finite values. An indicator without enough candles is
reported as unavailable with a reason, never as zero.

**Structure engine** (`app/domain/structure`). Swing highs/lows, market
structure (higher highs/lower lows), support/resistance zones, breakouts and
retests, divergences and regime classification.

**Analysis layer** (`app/domain/analysis`). Combines per-timeframe readings.
Evidence for and against a direction is kept in **separate lists** and never
netted into a single number; contradictions between timeframes are surfaced
rather than averaged away.

**Suitability** (`app/domain/suitability`). The only place an analysis result
meets a risk result. Deterministic blockers produce NO TRADE, which waiting
cannot resolve; a forming setup produces WAIT, which is "not rejected".

**Testing.** Indicator outputs are checked against committed golden vectors
(`tests/fixtures/golden_indicators.json`, exercised by
`tests/unit/technical/test_golden_vectors.py`), alongside unit tests for each
engine under `tests/unit/technical` and `tests/unit/structure`.

## 8. Risk assessment and position sizing

`app/domain/risk` computes position size, loss per contract, margin
feasibility, P&L (gross and net) and what-if scenarios, all in `Decimal`.

Contract facts that change over time — multiplier, tick size, margin,
expiry — are **never hard-coded**. They arrive as a `VerifiedValue` with a
`VerificationStatus`. If the multiplier or tick size is not verified, position
sizing is **refused** ("No verified contract metadata (multiplier, tick
size)") instead of estimated. Because no licensed provider is connected in
this deployment, sizing on real contracts is currently refused by design.

A multi-asset foundation (Phase 8.5) moved futures-specific money rules behind
a `ProductPolicy`. Its correctness is guarded by a **parity test** that
compares the refactored code against a baseline captured from the unmodified
Phase 8 code (`tests/unit/multi_asset/golden_phase8_baseline.json`). The
English standardisation changed only the wording of API sentences; the test
maps the current English sentences back through a reviewed table
(`phase8_prose_en.json`, 93 pairs, each pair checked to carry identical
numbers) and still requires a byte-identical SHA-256 digest, so any change to
a number, key, enum or identifier would still fail it.

## 9. AI components and their boundaries

Two optional components use Anthropic Claude, isolated in `app/adapters`:

- **Vision** (`vision-extraction/2` prompt) reads values from a chart
  screenshot. Its output is labelled "read from image — not authoritative",
  its confidence is shown as the model's own statement about legibility (not
  a probability), the user can confirm, correct or reject each reading, and
  **no value read from an image enters the analysis, the risk or the
  synthesis** in the current version.
- **Synthesis** (`synthesis-prompt/2`) writes an explanatory narrative and a
  "devil's advocate" counter-argument from the deterministic results. Its
  output must match a strict JSON schema, is checked by a validator and by the
  safety scanner, and may only choose among the actions the deterministic
  layer already permitted.

Prompts instruct the model to answer in clear professional English. Neither
component is enabled unless an API key and an explicit model id are
configured. Tests never call the real API: transports are exercised against
recorded/mock HTTP (`tests/unit/test_anthropic_wire.py`).

## 10. Simulation: paper trading, replay, backtesting, live and Shadow Mode

- **Paper trading** keeps an append-only event ledger (entry, partial exits,
  stop moves, closes). Fill rules are explicit; when a candle touches both
  stop and target, the order cannot be known, so the stop is assumed first and
  this is stated. New paper positions are refused when contract metadata is
  unverified.
- **Market Replay** reveals candles one at a time; analysis at a replayed
  moment sees only candles closed at or before it.
- **Backtesting** runs the registered strategy with fixed parameters (no
  optimiser, no parameter sweep — enforced by a test that bans such concepts
  from the code). Refusals are recorded as refusals, not trades. When fees
  are not modelled, no net result is reported.
- **Live Simulation** streams stored data through the same pipeline (SSE) and
  is clearly marked as not connected to an exchange.
- **Shadow Mode** records hypothetical signals and later "touches" of levels.
  A touch is not an executed trade, and Shadow Mode reports no P&L. It runs
  only in local development when explicitly enabled, never in production.

All of these call the same deterministic engines as the analysis endpoint.

## 11. Data sourcing and provenance

The sourcing layer (Phase 15) is provider-independent: facts are stored with
their source, authority, effective period and the time they became known, so
a historical query can be answered "as known at" a given moment without
look-ahead. Only a manual provider is implemented; integration with a real,
licensed market-data or contract-metadata provider is **not started**. As a
result, every production backtest and validation is refused with
`PRODUCT_METADATA_UNAVAILABLE`, which is the intended, honest behaviour.

To demonstrate these engines anyway, WP1 added an **isolated Research Demo**.
It is a separate Docker Compose project with its own database. It runs the
same code on seeded synthetic candles and invented `TEST_FIXTURE` contract
specifications for `SYNTH-*` instruments. A composition-scoped trust policy
admits those facts there and nowhere else, without relabelling them, and every
screen carries a disclosure banner. Its results show that the pipeline works,
not that any strategy does: the demo validation itself reports
`INSUFFICIENT_EVIDENCE`.

## 12. Strategy validation research framework

`app/domain/validation` produces a validation document for a strategy run:
chronological development/holdout partitions, walk-forward windows,
decision-time regime evidence, robustness and cost sensitivity, a seeded and
bounded Monte Carlo resampling (100–10,000 simulations, no "best run"), a
Backtest/Shadow comparison, and a scorecard whose sections become
`INSUFFICIENT_EVIDENCE` when the sample is too small. Documents are published
idempotently and stored append-only. The API and screen are read-only: there
is no control to tune or rank strategies.

All populated validation results in this repository come from tests over a
disclosed `TEST_FIXTURE` contract and synthetic data. **They are not evidence
about any real strategy or market.**

## 13. User interface and the English product standardisation

The frontend offers **Beginner** and **Pro** views of the same facts. Meaning
never depends on colour alone (text labels accompany every state), controls
are keyboard reachable, blocking risk findings are announced with an ARIA
alert, progress is announced politely, and layouts stack on narrow screens.

English is the default product language. Strings were translated in the
frontend (a typed `en.ts` dictionary plus component copy), in the backend
presentation layer (`terms.py` default locale English), in API-level
explanatory sentences and in the AI prompts. English is the only locale a
user can select. The Turkish dictionary and term column are retained in code,
but nothing selects them (decision D-002 in `PROJECT_STATE.md`). A few
hard-coded Turkish remnants (one status label, `tr-TR` date formatting) are
still visible and are tracked for WP3. Machine
contracts — API error codes, enum values, JSON field names, database columns —
were deliberately **not** translated. No internationalisation framework was
added; two plain typed dictionaries were sufficient.

The safety scanner (`app/application/presentation/safety.py`) was extended for
English: it rejects claims such as "guaranteed", "risk-free", "certain
profit", "will definitely rise", "N% chance" and "buy immediately", while
accepting negated disclaimers ("this is not a guarantee"). The Turkish
patterns were kept.

## 14. Testing and quality methodology

Every change is gated by the same commands locally and in CI
(`.github/workflows/ci.yml`):

- Backend: `pytest` (unit tests plus PostgreSQL-backed integration tests
  against a dedicated `viop_test` database), `ruff check`, `ruff format
  --check`, `mypy` for both `--platform linux` and `--platform win32`, and
  `lint-imports` (51 contracts).
- Frontend: Vitest with Testing Library, `tsc` type checking, ESLint, Prettier
  and a production build.

Testing approaches used:

- **Golden and baseline tests** for indicators and for Phase 8 parity.
- **Negative tests** asserting what must *not* appear: no probability
  phrasing on scores, no order vocabulary, no optimisation concepts, no
  market verdict on a system failure, no forbidden claims.
- **Architecture tests** that fail on a forbidden import.
- **Mutation-style checks** during development (re-introducing a known bug to
  confirm a test catches it), documented in the phase reports.
- **Platform tests** for Windows-specific runtime behaviour (event loop
  policy) and environment-variable parsing.

Test counts are not recorded here because they change with every work
package. The current figures come from the latest CI run and the most recent
report.

**What has not been measured.** There is no verified real-market performance:
no live data provider is connected, and every populated backtest or validation
uses synthetic `TEST_FIXTURE` data. Any statement about profitability would be
unsupported, so none is made.

## 15. Limitations, ethics, AI-assisted development and future work

**Limitations.**
- No licensed market-data or contract-metadata provider is integrated, so real
  position sizing, backtests and validations are refused.
- Fees, liquidity, news and event risk are only partly modelled; where a cost
  is not modelled the UI says so rather than showing zero.
- The heuristic Setup Quality score is a measure of evidence agreement, not a
  forecast.
- Screenshot readings do not feed the analysis.
- Local security hardening is not yet done (WP5). Cloud deployment is out of
  scope by decision (D-001): the system runs locally through Docker, bound to
  loopback only.
- No real Anthropic API call has been made. Vision and Synthesis are
  implemented and tested with mocked transports, but not verified against the
  real API (WP2, D-006).

**Ethics and safety.** The system avoids financial-advice framing, keeps
execution disabled, never stores broker credentials, and labels simulated
results as simulations on every screen.

**AI-assisted development.** The code and documentation in this repository
were produced with substantial help from an AI coding assistant (Anthropic's
Claude Code), working phase by phase against the master specification under
human review. Every phase ended with a written report and a human approval
gate before the next phase began; the assistant was not permitted to commit or
push without explicit instruction. The safeguards listed above — architecture
contracts, typed boundaries, negative tests and independent oracles — were
used precisely so that AI-written code is checked by mechanisms that do not
depend on trusting the author.

**Future work.** Each item requires explicit approval and follows the final
roadmap in `PROJECT_STATE.md`:

- WP1: an isolated, disclosed Research Demo on synthetic data (implemented)
- WP2: controlled real-AI verification
- WP3: targeted simplification and dependency reproducibility
- WP4: renaming
- WP5: local security hardening
- WP6: student-led final testing
- WP7: thesis and defence

A licensed data provider and cloud deployment are outside the project's
scope.
