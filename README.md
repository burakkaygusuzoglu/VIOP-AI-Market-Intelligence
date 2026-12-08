<div align="center">

<img src="frontend/public/favicon.svg" width="72" alt="VIOP Intelligence logo" />

# VIOP Intelligence

**AI-Assisted Market Intelligence & Strategy Research Platform**

[![CI](https://github.com/burakkaygusuzoglu/VIOP-AI-Market-Intelligence/actions/workflows/ci.yml/badge.svg)](https://github.com/burakkaygusuzoglu/VIOP-AI-Market-Intelligence/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/Python-3.14-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.141-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

</div>

A local research workstation for futures on Borsa İstanbul's derivatives
market (VİOP). It analyses historical price data across timeframes, explains
the evidence for and against a trade, and sizes risk with deterministic,
`Decimal`-exact engines. It then lets you test a strategy honestly through
paper trading, replay, backtesting and statistical validation.

> **Decision support, not advice.** VIOP Intelligence never places an order.
> Real-money execution is disabled by design. Nothing it shows is a forecast,
> a guarantee or investment advice.

Version **1.0.0**, release candidate. This is a Computer Engineering graduation
project.

---

## Contents

1. [The problem](#the-problem)
2. [Key capabilities](#key-capabilities)
3. [Screenshots](#screenshots)
4. [Technology stack](#technology-stack)
5. [Architecture](#architecture)
6. [Normal application vs Research Demo](#normal-application-vs-research-demo)
7. [Research methodology](#research-methodology)
8. [Quick start](#quick-start)
9. [Docker operation](#docker-operation)
10. [Testing and CI](#testing-and-ci)
11. [Security and financial integrity](#security-and-financial-integrity)
12. [Known limitations](#known-limitations)
13. [Academic context](#academic-context)

---

## The problem

Retail derivatives traders usually decide with a chart, an indicator or two,
and a feeling. The usual failure is not a missing indicator. It is a decision
made without stating:

- what the evidence on each side actually is
- what would invalidate the idea
- whether the position size fits the account

Backtests then flatter the idea with look-ahead, unmodelled costs and samples
too small to mean anything.

VIOP Intelligence is built to answer *what is happening, what supports each
side, what would make a setup valid or invalid, and does it fit this account?*
`WAIT` and `NO TRADE` are first-class answers. Every strategy result is labelled
with its sample size and evidence quality, including when that quality is
*insufficient*.

## Key capabilities

| Area | What it does |
| --- | --- |
| **Market analysis** | Multi-timeframe analysis of your CSV data: EMA, RSI, MACD, Bollinger, ATR, ADX; market structure and regime; evidence fusion with contradictions; setup quality; NO TRADE / WAIT. |
| **Why engine** | Every conclusion carries the evidence it came from, in a Beginner view (plain language) and a Pro view (raw values and references). |
| **Risk and position sizing** | Risk-based sizing, margin feasibility, tick-grid checks, P&L and what-if. It refuses to size on unverified contract facts, and it reports `ALLOWED`, `NOT_PERMITTED`, `UNDETERMINED` or `INVALID` precisely. |
| **Paper trading and journal** | Simulated positions with an append-only event ledger, notes and tags, and performance analytics that never show a missing value as zero. |
| **Market replay** | Step candle by candle through history with no look-ahead, and analyse at any historical moment. |
| **Backtesting** | Deterministic, look-ahead-safe runs on the same engines, with a full decision trace and ledger. |
| **Strategy validation** | Development and holdout partitions, walk-forward windows, cost and parameter sensitivity, seeded Monte Carlo, sample sufficiency, and a scorecard. |
| **Data provenance** | Every financial fact carries a verification status. Source status is shown honestly: no licensed provider is connected. |
| **Live simulation and Shadow mode** | Opt-in, development-only: stored history streamed through the live pipeline, and observation without trading. |
| **AI (optional)** | Claude Vision reads chart screenshots, and Claude Synthesis explains deterministic results. Both are off unless configured, and AI output never drives a number. |

## Screenshots

Real captures of the running Research Demo, taken by the browser smoke test.
The synthetic-data disclosure is part of every screen.

| Dashboard | Market analysis |
| --- | --- |
| ![Dashboard](docs/screenshots/dashboard-desktop.png) | ![Market analysis](docs/screenshots/market-analysis.png) |
| **Risk assessment and chart** | **Paper trading** |
| ![Risk assessment](docs/screenshots/risk-assessment.png) | ![Paper trading](docs/screenshots/paper-trading.png) |
| **Performance analytics** | **Backtesting** |
| ![Performance analytics](docs/screenshots/performance-analytics.png) | ![Backtesting](docs/screenshots/backtesting.png) |
| **Strategy validation** | **Mobile (390 px)** |
| ![Strategy validation](docs/screenshots/strategy-validation.png) | ![Mobile](docs/screenshots/dashboard-mobile.png) |

## Technology stack

| Layer | Technology | Why |
| --- | --- | --- |
| Backend | Python 3.14, FastAPI, Pydantic v2 | Typed HTTP edge; Pydantic stays at the boundary only |
| Domain | Pure Python standard library, `Decimal` | Exact money arithmetic; no framework inside the engines |
| Persistence | PostgreSQL 17, SQLAlchemy 2, Alembic | Append-only ledgers enforced by database triggers |
| Frontend | React 19, TypeScript (strict), TanStack Query, Zod, Vite | Every API response is schema-validated before use |
| AI | Anthropic SDK (Claude), behind ports | Optional; structured, validated output only |
| Operations | Docker Compose, nginx, GitHub Actions | Local only, loopback-bound; CI runs every gate |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI["React SPA<br/>Zod-validated API client"]
  end
  subgraph Frontend container
    NGINX["nginx<br/>static bundle + /api proxy<br/>CSP and security headers"]
  end
  subgraph Backend container
    API["api<br/>FastAPI routes, schemas,<br/>host allowlist, limits"]
    APP["application<br/>use cases and ports"]
    DOM["domain<br/>deterministic engines<br/>Decimal, stdlib only"]
    ADP["adapters<br/>PostgreSQL, CSV, Claude,<br/>demo fixtures"]
    ROOT["composition root<br/>app/main.py"]
  end
  DB[("PostgreSQL 17<br/>runtime role: rows only")]
  CLAUDE["Anthropic API<br/>(optional, off by default)"]

  UI -->|"/api JSON"| NGINX --> API --> APP --> DOM
  ADP -.implements ports.-> APP
  ROOT --> ADP
  ROOT --> API
  ADP --> DB
  ADP -.-> CLAUDE
```

- **Hexagonal by enforcement, not convention.** Dependencies point
  `api → application → domain`, and adapters implement ports. 53
  import-linter contracts run as part of the test suite and fail the build on a
  forbidden import.
- **The engines own every number.** AI interprets and explains, and its output
  is schema-validated; it never computes a price, a size or a P&L.
- **Live, replay, backtest and shadow share one engine.** Only the data source
  changes.

Deeper material:

- [docs/handover/technical_handover.md](docs/handover/technical_handover.md):
  the full technical walkthrough
- [docs/architecture.md](docs/architecture.md): the design record

## Normal application vs Research Demo

Two independent Docker Compose projects run the **same images** side by side:

| | Normal application | Research Demo |
| --- | --- | --- |
| URL | http://localhost:5173 (API :8000) | **http://localhost:5174** (API :8001) |
| Database | `viop`, its own volume | `viop_demo`, its own volume, **no published port** |
| Roles | owner `viop` / runtime `viop_app` | owner `viop_demo` / runtime `viop_demo_app` |
| Contract metadata | none verified, so the money engines **refuse** with `PRODUCT_METADATA_UNAVAILABLE` | invented `TEST_FIXTURE` facts for `SYNTH-IDX` and `SYNTH-FX` |
| Data | your own CSV uploads | bundled seeded synthetic candles ([demo/datasets](demo/datasets)) |
| Disclosure | none needed | banner on every screen, a sticky nav tag, and a badge on every result |

No VİOP contract specification is verified in this project, so the normal
application honestly refuses risk sizing, paper trading, backtests and
validation.

The Research Demo makes those engines demonstrable without pretending:

- **A composition-scoped trust policy** admits a `TEST_FIXTURE` fact only for
  an authorised `SYNTH-*` symbol carrying the demo's own source. Nothing is
  ever relabelled as verified.
- **The backend refuses to start** on any unsafe combination: demo mode in
  production, the wrong database, the wrong role, or the normal application
  pointed at demo data.
- **Uploaded data is disclosed too.** Candles uploaded into the demo, even real
  ones renamed `SYNTH-*`, are still priced with the invented specifications
  and are explicitly not evidence.

## Research methodology

- **No look-ahead.** Every observation is dated when it became knowable.
  Replay and backtests read only closed candles up to the decision time.
- **Validation as research instruments, not verdicts:**
  - chronological development and holdout partitions
  - walk-forward windows
  - cost and parameter sensitivity
  - seeded Monte Carlo resampling (no "best run")
  - regime breakdowns using decision-time evidence
- **Sample sufficiency is explicit.** Fewer than 30 trades is
  `INSUFFICIENT_SAMPLE`, 30–99 is limited, 100 or more is adequate. These are
  stated conventions, not statistical significance.
- **Honest results.** The bundled demo strategy produces 12 holdout trades on
  the synthetic data, so its scorecard reads **`INSUFFICIENT_EVIDENCE`**. The
  data was generated from one fixed seed and was never tuned to look
  profitable, and thresholds were never lowered.
- **No profitability claim** is made anywhere: no real market data was used.

## Quick start

Requires Docker Desktop (or Docker Engine with Compose v2). On Windows:

```powershell
git clone https://github.com/burakkaygusuzoglu/VIOP-AI-Market-Intelligence.git
cd VIOP-AI-Market-Intelligence
.\scripts\viop.ps1 setup     # creates .env with random passwords it never prints
.\scripts\viop.ps1 demo      # builds, migrates, grants, seeds -> http://localhost:5174
.\scripts\viop.ps1 start     # optional: the normal application -> http://localhost:5173
```

Then open **http://localhost:5174**. The helper is a thin wrapper; every step it
runs is listed below for manual use on any OS.

## Docker operation

| Task | Command |
| --- | --- |
| First-time setup | `copy .env.example .env` and replace every `change-me` value, or `.\scripts\viop.ps1 setup` |
| Start normal | `docker compose up -d --build` → `docker compose --profile tools run --rm migrate` → `docker compose exec -T postgres sh /docker-entrypoint-initdb.d/20-runtime-role.sh` |
| Start demo | as above with `-f docker-compose.demo.yml`, then `docker compose -f docker-compose.demo.yml exec -T backend python -m app.adapters.demo.seed` |
| Health | `.\scripts\viop.ps1 status`, or `curl http://127.0.0.1:8001/api/health/ready` |
| Logs | `.\scripts\viop.ps1 logs -Demo`, or `docker compose -f docker-compose.demo.yml logs -f backend` |
| Stop (data kept) | `.\scripts\viop.ps1 stop -Demo`, or `docker compose -f docker-compose.demo.yml down` |
| Restart | start again; volumes persist |
| Backup | `.\scripts\viop.ps1 backup [-Demo]` writes `backups/<db>-<time>.dump` (git-ignored) |
| Restore | `.\scripts\viop.ps1 restore -File backups\x.dump [-Demo]` restores into a **new** database; the live one is never overwritten |

Every port is bound to **127.0.0.1 / [::1] only**. Never publish these services
on a network: there is no authentication, by design, for a single-user local
tool.

## Testing and CI

| Suite | Command | Result at v1.0.0 RC |
| --- | --- | --- |
| Backend (unit + PostgreSQL integration) | `.\scripts\viop.ps1 test` (creates and authorises the disposable `viop_test` database, then runs pytest) | see [PROJECT_STATE.md](PROJECT_STATE.md) §10 and §14 |
| Lint, format, types | `ruff check .`, `ruff format --check .`, `mypy --platform linux`, `mypy --platform win32` | clean |
| Architecture | `lint-imports` | 53 contracts kept |
| Frontend | `cd frontend; npm test; npm run typecheck; npm run lint; npm run build` | all green |
| Browser smoke (real Chromium, 3 viewports) | `cd frontend; node scripts/browser-smoke.mjs` (needs both stacks running) | 16/16 |
| API walkthrough | `python backend/scripts/research_demo_walkthrough.py --normal-api http://127.0.0.1:8000/api` | 19/19 |

Local development:

```powershell
cd backend
py -3.14 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -c requirements.lock -e ".[dev]"
```

**Integration tests only run against a disposable database.** They truncate and
migrate, so the harness refuses any target that is not named `viop_test` (or
`viop_test_<suffix>`), is not on loopback, uses an application/owner role of
the real stacks, or lacks the out-of-band marker set by
`python -m tests.db_safety authorize` (run by CI and by `viop.ps1 test`). Your
`viop` and `viop_demo` databases are never touched.

[GitHub Actions](.github/workflows/ci.yml) runs the same gates on Python 3.14
and Node 24.21: backend, frontend (including the production build), a
migration round trip against PostgreSQL, and both Docker image builds. CI
validates only; nothing is deployed.

## Security and financial integrity

- **Local only.** Loopback-bound ports, a Host-header allowlist against DNS
  rebinding, CORS limited to the interface origin and its headers.
- **Security headers.** A strict CSP and `nosniff`, `DENY` framing,
  `no-referrer` and `no-store` on the API; a CSP and security headers on the
  interface.
- **Least-privilege database.** The backend runs as a role that can only read
  and write rows. DDL, role creation and migration-state writes are refused.
  Migrations and backups use the owner role in one-off containers.
- **Secrets.** Secrets live in a git-ignored `.env` and are redacted from every
  log line. A refused configuration never echoes its input.
- **Bounded work.** Request-size ceilings, row limits and per-capability
  concurrency slots (`429 BUSY`) keep work bounded, with no fake timeouts.
- **Financial integrity:**
  - `Decimal` everywhere and deterministic engines
  - golden baselines that are never rewritten
  - provenance on every fact
  - no number ever comes from AI
  - no broker credentials, ever
  - real-money execution disabled

## Known limitations

- **No real market data or verified contract metadata.** No licensed provider
  is integrated, so the normal application refuses the money engines. The
  Research Demo uses synthetic data only.
- **Real AI calls have never been made.** Vision and Synthesis are implemented
  and tested against mocked transports. They need an Anthropic key, a model id
  and a budget to run.
- **Concurrency limits are per process.** The backend runs one worker, which
  suits a single-user local tool.
- **Native date pickers follow the operating system's locale.**
- **A known `zod` 3.x advisory** (GHSA-mrhx-c7xc-m3w5: memory use on
  oversized collections) is assessed and accepted. No patched 3.x exists; the
  fix is zod 4, a breaking upgrade. Zod validates only this app's own bounded
  loopback responses, so no untrusted party controls its input. The backend
  audit (`pip-audit`) is clean after patching Pillow (13.0.0) and certifi.
- **No license is granted yet.** The code is visible, but its reuse terms are
  undecided; `backend/pyproject.toml` declares `Proprietary`.

## Academic context

VIOP Intelligence is a Computer Engineering graduation project. The original
requirements are in [docs/viop_master_spec.md](docs/viop_master_spec.md),
preserved unchanged. Later decisions are recorded in
[PROJECT_STATE.md](PROJECT_STATE.md).

The code was built with substantial AI assistance (Claude Code), phase by phase
under human review. Mechanical safeguards keep AI-written code honest:
architecture contracts, golden tests, negative tests and independent checks.

Handover material for the defence:

- [technical handover](docs/handover/technical_handover.md)
- [demo script](docs/handover/demo_script.md)
- [question bank](docs/handover/defense_questions.md)
- [academic system explanation](docs/academic/system_explanation.md)

No thesis is claimed here; the student writes it.
