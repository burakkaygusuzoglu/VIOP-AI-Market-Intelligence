# CLAUDE.md — working rules for this repository

## The specification is on disk, not in memory

`docs/viop_master_spec.md` is the **single source of truth** (5,662 lines).
Read it from disk before creating, modifying, deleting, moving, installing or
generating anything. Never rely on a remembered version of it, and never infer
missing requirements from an earlier conversation.

## Resuming after an interruption

1. Read `PROJECT_STATE.md`: current status, the decision record (which
   supersedes parts of the master spec explicitly) and the final roadmap.
2. Read `docs/viop_master_spec.md`.
3. Read this file.
4. Run `git status` and `git log --oneline -5`.
5. Read the plan or report for the current work package. For WP1 that is
   `docs/wp1_research_demo_plan.md`. Phase reports in `docs/phase_reports/`
   are historical records.
6. Determine what was actually completed.
7. Continue **only** the currently approved work package. Never redo completed
   work.

## Phase gate — the hard rule

Work proceeds one phase, or one work package, at a time (master spec sections
103 and 119). The phases are complete; the final roadmap uses work packages
WP0–WP7, defined in `PROJECT_STATE.md`.

At the end of a phase or work package:

1. Run all validation.
2. Write the report.
3. **STOP.**

Do not start, scaffold, or install dependencies for the next one.

Silence is not approval. Passing tests are not approval. Finishing the work is
not approval. Only an explicit instruction such as *"Proceed to WP1"* is.

If corrections are requested after a report, stay inside the current work
package: fix, re-validate, re-report, and stop again.

**Current state (2026-12-04, after WP1).** `PROJECT_STATE.md` is authoritative; this is a
summary.

- **Phases 0–14** are completed and committed.
- **Phase 15** (the provider-independent sourcing foundation) is committed
  (`bcf60e6`).
- **Strategy Validation Parts 1–2** are committed (`0b4b3f1`), as are the
  Anthropic SDK repair (`2a16248`) and the English product standardization
  (`43f57ac`). CI is green on `43f57ac`.
- **The product is bilingual, English by default (D-007 amends D-002).**
  - Every user-visible frontend string goes through `useT()` and has `en`
    and `tr` entries. Parity is enforced by the types and `i18n.test.tsx`.
  - Never add a hard-coded UI string.
  - Never translate backend prose by substring matching. Use a stable code,
    the Why engine's `translations.tr`, or an exact whole-sentence entry in
    `frontend/src/i18n/serverText.ts`; otherwise show the English with
    `lang="en"`.
  - Locale never changes a financial value, an id or a digest.
  - API codes, enums and database fields are unchanged. The Phase 8 parity test maps current
  English prose back through
  `backend/tests/unit/multi_asset/phase8_prose_en.json`; the golden baseline
  itself is never rewritten.
- **No verified contract metadata is composed in the normal application.**
  Its risk sizing, paper trading, backtests and validations refuse with
  `PRODUCT_METADATA_UNAVAILABLE`.
- **WP1 (isolated Research Demo) is implemented and awaiting review.**
  - It runs from `docker-compose.demo.yml`, with database `viop_demo`, role
    `viop_demo` and ports 5174/8001.
  - It composes invented `TEST_FIXTURE` metadata for `SYNTH-*` symbols,
    admitted only by the composition-scoped `TrustPolicy`
    (`app/domain/common/trust.py`).
  - Never relabel a fact as verified.
  - Never weaken the fail-closed settings rules.
  - Never let anything but `app/main.py` import `app.adapters.demo`.
  - Never present demo results as market evidence.
  - Live Simulation and Shadow Mode are enabled in the demo compose only
    (`LIVE_SIMULATION_ENABLED: 'true'`). They replay stored history as a
    simulated stream and are never real-time data. The normal stack stays off.
- **No real-market profitability has been demonstrated.** The demo's own
  validation is `INSUFFICIENT_EVIDENCE` (12 holdout trades).
- **No real Anthropic API call has been made.** Vision and Synthesis are
  `NOT_CONFIGURED`.
- **The Phase 8 golden baseline is never rewritten.** Reviewed defect
  corrections go in `backend/tests/unit/multi_asset/phase8_corrections.json`;
  English prose goes in `phase8_prose_en.json`.
- **v1.0.0 finalization (WP2–WP6) is implemented and is a release candidate
  awaiting human acceptance.** It is not committed, not tagged and not
  released; `PROJECT_STATE.md` §9–§13 hold the evidence and the human steps.
- **Cloud deployment is out of scope (D-001).** Do not propose AWS, Azure,
  public hosting or cloud CD. GitHub Actions CI stays.
- **The bilingual frontend and the frontend quality closure
  (`PROJECT_STATE.md` §16–§17) await human visual acceptance.** They are not
  committed. Server prose is localized only through whole-sentence catalogue
  shapes with stable ids (`frontend/src/i18n/serverTemplates.ts`); never add
  fragment matching.
- **Phase 16** has not started and is not authorized.

## Never

- Never commit or push unless explicitly instructed. A `PreToolUse` hook in
  `.claude/settings.json` enforces this mechanically; read-only git commands
  stay available. Do not disable it to work around a block.
- Never let Claude own a financial calculation. Indicators, structure, risk,
  sizing, P&L, margin and basis are deterministic Python. The LLM interprets,
  explains and challenges — it is never the source of truth for a number.
- Never fabricate a price, indicator, volume, open interest, multiplier,
  margin, expiry or tick size. Mark it `UNVERIFIED` instead.
- Never hard-code a mutable exchange fact into domain logic. It goes through a
  provider or a `VerifiedValue` with a `VerificationStatus`.
- Never claim guaranteed profit, risk-free, or certain prediction. Use
  bullish/bearish bias, conditional, waiting for confirmation, uncertain.
- Never scrape Midas, browser-automate Midas, request broker credentials, or
  send a real order. Execution is disabled (master spec section 120).
- Never let unvalidated AI output drive application state.
- Never mark a placeholder as complete. Use IMPLEMENTED / PARTIAL / NOT STARTED
  and report failures honestly.
- Never add a library, database, queue, cloud service, MCP server or ML model
  to look sophisticated. Every dependency needs a stated reason.

## Architecture rules

Dependency direction: `api → application → domain`; adapters implement ports;
the domain depends on nothing.

- `app/domain/` — stdlib only. No pydantic, FastAPI, SQLAlchemy, SDKs, HTTP.
- `app/application/` — domain + its own ports. No infrastructure, no API.
- `app/adapters/` — the only place infrastructure libraries appear.
- `app/main.py` and `app/api/dependencies.py` — the composition root, the only
  place adapters are wired into the API.

Enforced by import-linter contracts in `backend/pyproject.toml`, run by
`backend/tests/unit/test_architecture.py`. If a contract is in the way, the
design is wrong — do not weaken the contract.

Prices and money are `Decimal`. Never float.

Live, replay, backtest and shadow mode must share the same deterministic
engines; only the data provider changes.

## Commands

```bash
# Backend (from backend/)
./.venv/Scripts/python.exe -m pytest
./.venv/Scripts/python.exe -m ruff check .
./.venv/Scripts/python.exe -m ruff format --check .
./.venv/Scripts/python.exe -m mypy --platform linux
./.venv/Scripts/python.exe -m mypy --platform win32
./.venv/Scripts/lint-imports

# Frontend (from frontend/)
npm test && npm run typecheck && npm run lint && npm run build

# Docker (from repository root) - or scripts/viop.ps1 start|demo|status
docker compose config
docker compose up -d --build
docker compose --profile tools run --rm migrate          # migrations: owner role only
docker compose exec -T postgres sh /docker-entrypoint-initdb.d/20-runtime-role.sh

# Browser smoke (both stacks running), from frontend/
node scripts/browser-smoke.mjs
```

The backend container connects as the least-privilege runtime role
(`viop_app` / `viop_demo_app`): never run migrations through it, and never give
it DDL rights. Install backend dependencies with
`pip install -c requirements.lock -e ".[dev]"`.

CI (`.github/workflows/ci.yml`) runs exactly these gates. A green local run
and a green CI run must mean the same thing.

Run all of these before writing a phase report. Report a check as passed only
if it actually ran and actually passed.

## Environment notes (updated 2026-12-04, v1.0.0)

- Python 3.14 everywhere: local 3.14.3, Docker `python:3.14.7-slim`, CI 3.14.
- Node 24 (Docker and CI `24.21.0`). Base images pinned to exact patch tags.
- Windows 11. Python 3.14.3. Node 24.13.1. npm 11.8.0.
- Docker daemon available (server 29.7.2, Linux containers). Both images build;
  the three-service stack runs healthy.
- PostgreSQL runs via `docker compose up -d postgres`. Integration tests need
  a `viop_test` database and `POSTGRES_DB=viop_test`, **and** that database must
  carry the disposable-database marker (`python -m tests.db_safety authorize`,
  or just `scripts/viop.ps1 test`). The harness (`backend/tests/db_safety.py`)
  refuses to migrate or truncate anything else, including `viop` and
  `viop_demo`. A direct `alembic downgrade` is refused too, unless the database
  carries the marker or `VIOP_ALLOW_DOWNGRADE=<its name>` is set on purpose.
  See `AGENTS.md`.

## Platform traps already paid for

Four bugs were invisible on the host and only appeared in the container or in
CI, or vice versa. Do not re-introduce them:

1. **Windows event loop.** psycopg's async mode cannot run on the default
   `ProactorEventLoop`. `app/core/runtime.py` installs a selector policy, and it
   must run *before* the loop is created — hence `python -m app` and the
   `configure_event_loop_policy()` call at the top of `tests/conftest.py`.
   Its *shape* is load-bearing too — see trap 4.
2. **Environment-variable parsing.** pydantic-settings JSON-decodes complex
   types from the environment before field validators run. `cors_origins` needs
   `NoDecode`. Tests that use `Settings(...)` or `model_validate` bypass this
   path entirely and will not catch it — test through `monkeypatch.setenv`.
3. **Connect timeouts.** Without `connect_args={"connect_timeout": ...}` a probe
   against an unroutable host blocks for over two minutes and stalls the health
   endpoint.
4. **mypy is platform-specific.** It resolves `sys.platform` for the platform it
   targets and eliminates the branch that cannot be taken, so a single-platform
   run proves nothing about the other. Any module that branches on the platform
   must keep every platform-dependent statement *inside* a branch of the
   `sys.platform` test, with control flow rejoining afterwards, and must compare
   against the literal `"win32"` — a named constant disables mypy's narrowing.
   Always run mypy for both `--platform linux` and `--platform win32`;
   `tests/unit/test_runtime.py` checks the platform-sensitive modules both ways.
