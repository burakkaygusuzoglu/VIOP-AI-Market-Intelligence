# AGENTS.md — orientation for AI coding agents (Codex and others)

`CLAUDE.md` is the authoritative working-rules file and this one never
overrides it. Read, in order: `PROJECT_STATE.md` (status, decisions, resume
point), `CLAUDE.md`, then `docs/viop_master_spec.md` (the requirements source;
read it from disk, never from memory). Then run `git status` and
`git log --oneline -5`.

## What this is

VIOP Intelligence: a local, research-only decision-support tool for futures
(Python 3.14 / FastAPI / PostgreSQL 17 backend, React + TypeScript frontend,
Docker Compose). It never sends an order and never touches a broker. Product
name stays **VIOP Intelligence**; a rename is postponed, do not start it.

## Hard rules

- **No commit, push, tag or release** unless the user says so. Do not stage.
- **Financial numbers are deterministic Python (`Decimal`, never float).** An LLM
  never owns a price, indicator, size, P&L, margin or basis.
- **Never fabricate** a price, volume, multiplier, margin, tick size or expiry.
  Unverified facts stay `UNVERIFIED`; `INSUFFICIENT_EVIDENCE` is a valid result.
- **No guaranteed-profit language**, no real-money execution, no broker scraping.
- **No cloud** (D-001): local Docker only; GitHub Actions CI stays.
- **Do not weaken fail-closed behaviour** to make a feature look functional: the
  normal stack has no verified contract metadata, so it refuses sizing, paper,
  backtest and validation with `PRODUCT_METADATA_UNAVAILABLE`. Only the isolated
  Research Demo (`docker-compose.demo.yml`, synthetic `TEST_FIXTURE` data) runs
  them, and nothing it shows is market evidence.
- **Live Simulation and Shadow Mode are enabled only in the Research Demo.**
  `docker-compose.demo.yml` sets `LIVE_SIMULATION_ENABLED: 'true'`. The normal
  stack stays off by default. The stream is a simulated historical replay, never
  real-time market data.
- **The UI is bilingual, English by default (D-007).**
  - Every visible string goes through `useT()` with both `en` and `tr` entries.
  - Backend prose is translated only by stable code, by the Why engine's
    `translations.tr`, or by an exact sentence in
    `frontend/src/i18n/serverText.ts`. Never by substring.
  - Untranslated server text is shown in English with `lang="en"`.
- No real Anthropic call has been made; Vision/Synthesis are `NOT_CONFIGURED`.
  Verify AI adapters with mocks only. No paid API calls.
- One work package at a time; stop and report at the end of each.

## Architecture (enforced by import-linter, 53 contracts)

`api → application → domain`; adapters implement ports; the domain is stdlib
only. `app/main.py` and `app/api/dependencies.py` are the composition root.
Only `app/main.py` may import `app.adapters.demo`. If a contract is in the way,
the design is wrong — do not weaken the contract.

## Database safety (read before running any integration test)

Integration tests TRUNCATE and migrate. They therefore refuse to run unless
the effective target (after `DATABASE_URL` precedence) is a **disposable
database**: name `viop_test` or `viop_test_<suffix>`, loopback host, not the
app/demo/owner roles, and carrying the out-of-band marker
`viop:disposable-test-database` (a `COMMENT ON DATABASE`). The guard is
`backend/tests/db_safety.py`; authorise a database deliberately with
`python -m tests.db_safety authorize` (CI does this; `scripts/viop.ps1 test`
does it for the local `viop_test`). Never point tests at `viop` or
`viop_demo`, never run the marker command against them, never run migrations
through the runtime role (`viop_app`, `viop_demo_app`).

`alembic downgrade` drops tables. `backend/alembic/env.py` refuses every
downgrade step (inside the migration transaction, so nothing is dropped)
unless the connected database carries that same marker, or
`VIOP_ALLOW_DOWNGRADE=<database name>` names it deliberately. Never set that
variable for `viop` or `viop_demo` unless a human asked for exactly that.

## Commands

```bash
# backend/  (Windows venv; Linux uses .venv/bin)
./.venv/Scripts/python.exe -m pytest
./.venv/Scripts/python.exe -m ruff check . && ./.venv/Scripts/python.exe -m ruff format --check .
./.venv/Scripts/python.exe -m mypy --platform linux && ./.venv/Scripts/python.exe -m mypy --platform win32
./.venv/Scripts/lint-imports
# frontend/
npm run format:check && npm run typecheck && npm run lint && npm test && npm run build
# repo root
docker compose config -q   # needs POSTGRES_PASSWORD and APP_DB_PASSWORD (any dummy value to validate)
```

CI (`.github/workflows/ci.yml`) runs exactly these gates; a green local run and
a green CI run must mean the same thing. Report a check as passed only if it ran.

## Traps already paid for

Windows event loop (`configure_event_loop_policy()` before the loop exists);
`NoDecode` env parsing (test through `monkeypatch.setenv`); psycopg connect
timeouts; mypy must run for both platforms; git `autocrlf` (`.gitattributes`
pins LF, and `prettier --check .` runs in CI over `frontend/`); do not write
text containing backslashes through shell heredocs (use the file tools).

## Contracts worth knowing

- **Replay commands** (`POST /api/replay/sessions/{id}/advance`): `expected_version`
  is **required**; a keyed command is bound to the version it was issued against.
  See `docs/architecture.md` ("A command is bound to the cursor it was issued
  against").
- **Paper simulation inputs** must sit on the product's verified tick grid
  (`app/domain/paper/admission.py`); stored ledgers rebuild through the original
  engine functions and are never re-validated.
- **Temporal eligibility:** a timeframe excluded for reading past the analysis
  moment contributes no fact, chart, panel or explanation.
- **EMA strategy periods** come from the strategy's own settings, end to end.
- The Phase 8 golden baseline is never rewritten (`phase8_corrections.json` and
  `phase8_prose_en.json` carry reviewed changes).
