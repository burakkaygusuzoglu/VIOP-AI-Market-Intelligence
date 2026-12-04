# VIOP Intelligence v1.0.0: technical handover

For the student, to understand, operate and defend the system. It describes
what exists; where something is absent, it says so. The detailed design record
is `docs/architecture.md`, and decisions are recorded in `PROJECT_STATE.md`.

## 1. System architecture

Clean / hexagonal, three layers plus adapters, with dependencies pointing
inwards only:

| Layer | Path | May depend on | Contains |
| --- | --- | --- | --- |
| domain | `backend/app/domain` | the standard library only | every financial engine: indicators, structure, regime, evidence, risk, sizing, P&L, paper, backtest, validation, trust |
| application | `backend/app/application` | domain and its own ports | use cases (analysis, paper, replay, backtest, validation, synthesis, vision) and port interfaces |
| api | `backend/app/api` | application, domain | FastAPI routes, Pydantic schemas, projections, middleware, limits |
| adapters | `backend/app/adapters` | application ports, domain | PostgreSQL stores, CSV parsing, the Anthropic clients, the demo fixtures |
| composition root | `backend/app/main.py` | everything | builds the one object graph and wires adapters into the API |

The rules are enforced by 53 import-linter contracts in
`backend/pyproject.toml`, run by `tests/unit/test_architecture.py`. A
forbidden import fails the test suite.

## 2. Technology choices

| Choice | Reason |
| --- | --- |
| Python 3.14 + `Decimal` | Money and tick arithmetic must be exact; binary floats are wrong for prices. 3.14 is the version Docker, CI and local development all run. |
| FastAPI + Pydantic v2 | Typed request and response models and OpenAPI for free. Pydantic is confined to the API edge so the domain stays framework-free. |
| PostgreSQL 17 + SQLAlchemy 2 + Alembic | Transactional integrity. Database triggers make ledgers append-only, and migrations are versioned (`0001`–`0010`). |
| React 19 + TypeScript strict + TanStack Query + Zod | Every response is validated by a Zod schema before it reaches state, so the UI never trusts an unvalidated value. |
| No chart or i18n library | The candlestick chart is plain SVG, and the dictionary is a typed object. Neither needed a dependency. |
| Docker Compose + nginx | A reproducible local stack. nginx serves the bundle and proxies `/api`, so no API host is baked into the build. |
| Anthropic SDK behind ports | AI is optional and replaceable; tests use fake transports. |

## 3. Request flow (one analysis)

1. The browser posts `/api/analysis` with CSV text per timeframe, the account,
   risk settings, entry and stop.
2. nginx (in the frontend container) proxies it to the backend.
3. Middleware runs first:
   - security headers
   - the Host allowlist
   - the deployment-mode header
   - CORS
   - the request-size ceiling
   - request-id logging
4. The analysis route takes an `analysis` concurrency slot (`429 BUSY` if
   full).
5. `run_analysis` (application):
   - parses and quality-checks the candles
   - runs the domain engines per timeframe
   - fuses the evidence
   - sizes the risk against the contract metadata the composition root
     provided
6. The projection turns domain results into the API schema. Synthesis runs
   only if configured.
7. The frontend validates the JSON with Zod, maps it to view models and
   renders Beginner or Pro.

## 4. Financial calculation boundaries

- **The engines own every number:** indicators, structure, sizing, margin,
  P&L, metrics and validation statistics. They are deterministic and use
  `Decimal`.
- **AI never computes a number.** Synthesis receives the finished facts and
  returns schema-validated prose. A safety scanner rejects guarantee and
  certainty language.
- **Provenance.** Every mutable exchange fact (multiplier, tick size, margin,
  expiry) is a `VerifiedValue` with a `VerificationStatus`.
- **Trust policy** (`domain/common/trust.py`):
  - Production admits only `VERIFIED_CURRENT_FACT`.
  - The Research Demo additionally admits `TEST_FIXTURE` facts, and only for
    authorised `SYNTH-*` symbols with the demo source.
  - The policy is set only by the composition root, is never stored with
    data, and never relabels a fact.
- **The frontend never alters a financial number.** It displays the server's
  exact decimal strings.

## 5. AI integration

| Item | State |
| --- | --- |
| Vision (chart screenshots) and Synthesis (explanations) | implemented behind ports, structured output, schema validation, safety scanning |
| Configuration | `ANTHROPIC_API_KEY` plus `VISION_MODEL`, or `SYNTHESIS_MODEL` plus `SYNTHESIS_CONTEXT_WINDOW`, in `.env`. A blank value means not configured. |
| Without configuration | typed `NOT_CONFIGURED`. The UI says it is a system status, not a market opinion. No request is made. |
| Cost bounds | timeouts, retry limits, max output tokens, a prompt budget against the stated context window, and a context-entry cap |
| Secrets | `SecretStr`, redacted from logs; the Research Demo never passes a key |
| Verification | network-free tests (849 AI-related tests) against mocked transports. **No real API call has ever been made**, because no credentials or budget exist. |

## 6. Database structure

- **Ten migrations**, covering:
  - the paper trading ledger and the journal
  - replay datasets, candles and sessions
  - backtest runs, decisions, positions and events
  - the shadow journal and outcomes
  - fact verification
  - published validations and decision regimes
- **Append-only by triggers:** event ledgers and replay candles refuse
  `UPDATE` and `DELETE`.
- **Datasets** are content-addressed (`RD-<sha256 prefix>`): the same candles
  always produce the same dataset.
- **Roles:**
  - The owner role (`viop` / `viop_demo`) runs migrations and backups.
  - The runtime role (`viop_app` / `viop_demo_app`) is what the backend uses.
    It can do `SELECT`, `INSERT`, `UPDATE` and `DELETE` only: no DDL, no
    writes to `alembic_version`.
  - Default privileges cover future tables. Setup:
    `docker/postgres/20-runtime-role.sh`.

## 7. Docker architecture

| Stack | Project | Services | Host ports (loopback) |
| --- | --- | --- | --- |
| Normal | `viop-ai` (`docker-compose.yml`) | postgres, backend, frontend, `migrate` (one-off, profile `tools`) | 5432, 8000, 5173 |
| Research Demo | `viop-ai-demo` (`docker-compose.demo.yml`) | the same services, the same images | 8001, 5174 (database not published) |

- **Images are pinned:** `python:3.14.7-slim`, `node:24.21.0-alpine`,
  `nginx:1.27.5-alpine` and `postgres:17.11-alpine`.
- **The backend installs from `backend/requirements.lock`.**
- **Health checks:**
  - the backend container checks liveness (`/api/health/live`)
  - readiness is `/api/health/ready`, and is 503 when the database is
    unreachable
  - the frontend starts only after the backend is healthy

## 8. Normal and demo isolation

The two stacks share nothing at runtime: separate projects, networks, volumes,
databases, roles and passwords.

The backend refuses to start, with a named error and without echoing secrets,
if:

- the demo is enabled while `APP_ENV=production`
- the demo is enabled against any database other than `viop_demo`
- the demo is enabled with a role other than the demo's own
- the normal application targets `viop_demo` or a demo role
- the demo's fixture contracts fail their provenance check

The seeder writes only through the demo API, and only after both its own
settings and the API report `RESEARCH_DEMO`. Every demo response carries
`X-Deployment-Mode: RESEARCH_DEMO`. The UI shows a banner, a sticky
navigation tag and per-result badges, and shows "MODE UNCONFIRMED" if the mode
cannot be confirmed.

## 9. Research methodology

- **Synthetic data:**
  - generated by `backend/app/adapters/demo/datasets.py`
  - one fixed seed (`20261204`)
  - a pre-declared regime sequence, prices on the contract tick grid
  - 1D candles that are exact aggregations of 1H candles
- **Shipped files:** `demo/datasets` holds the generated files with SHA-256
  hashes in `MANIFEST.json`, and a test proves they equal the generator's
  output.
- **Validation:**
  - development and holdout partitions
  - walk-forward windows
  - cost and parameter scenarios
  - seeded Monte Carlo (reshuffle or bootstrap)
  - regime evidence taken at decision time
  - a scorecard whose dimensions become `INSUFFICIENT_EVIDENCE` below the
    sample rules (30 / 100 trades, 20 per slice)
- **Result on the bundled data:** 29 backtest positions and 12 holdout trades,
  so the result is insufficient. This is reported as it is.

## 10. Testing strategy

| Kind | Where | Examples |
| --- | --- | --- |
| Unit | `backend/tests/unit` | engines, projections, trust policy, settings, middleware |
| Integration | `backend/tests/integration` | real PostgreSQL: ledgers, replay, backtest, validation |
| Golden and parity | `tests/unit/multi_asset` | the Phase 8 baseline is never rewritten. Reviewed prose and corrections tables map current output back. |
| Negative | throughout | no order vocabulary, no guarantee language, spoofed trust combinations, foreign hosts |
| Architecture | `test_architecture.py` | 53 import contracts |
| Frontend | `frontend/src/**/*.test.tsx` | Vitest and Testing Library: rendering, accessibility, the disclosure states |
| Browser smoke | `frontend/scripts/browser-smoke.mjs` | real Chromium at 3 viewports against the running stacks |
| API walkthrough | `backend/scripts/research_demo_walkthrough.py` | the full demo flow and the normal application's refusals |

Mutation checks were run during development: a deliberately broken engine,
projection or trust rule is caught by the suite.

## 11. Security controls (local model)

The threat model is a single user on one machine. The realistic risks are:

- other software or web pages on the same machine reaching the
  unauthenticated API (DNS rebinding, cross-origin requests)
- resource exhaustion
- secret leakage
- database misuse

| Control | Implementation |
| --- | --- |
| Network exposure | ports bound to 127.0.0.1 and [::1] only |
| DNS rebinding | Host allowlist (`HostAllowlistMiddleware`), a typed `403 HOST_REFUSED` |
| Cross-origin | CORS limited to the interface origin and its four headers |
| Headers | API: CSP `default-src 'none'`, `nosniff`, `DENY`, `no-referrer`, `no-store`. Interface: CSP, `nosniff`, `DENY`, `no-referrer`. |
| Input | Zod and Pydantic validation, request-size ceiling, row limits, image decode limits |
| Resource use | per-capability concurrency slots, bounded backtests and validations |
| Database | least-privilege runtime role; owner used only by migrate and backup |
| Secrets | `.env` git-ignored, `SecretStr`, log redaction, `hide_input_in_errors` |
| Backups | `scripts/viop.ps1 backup` and `restore` (into a new database; never overwrites) |
| Execution | no broker integration, no order path, no broker credentials |

## 12. Dependency lock

`backend/requirements.lock` is a pip constraints file: the exact set the test
suite passed on, plus two Linux-only packages. Install with
`pip install -c requirements.lock -e ".[dev]"`.

To regenerate after changing `pyproject.toml`, in a clean venv on Python 3.14:

1. Run `pip install -e ".[dev]"`.
2. Run the full test suite.
3. Run `pip freeze --exclude-editable`, keeping the header comment.
4. Add the Linux-only pins by resolving the same install in
   `python:3.14.7-slim`.

The frontend uses `package-lock.json` with `npm ci`.

## 13. Known limitations

- **No licensed market data and no verified contract metadata.** The normal
  application refuses the money engines.
- **AI has never been called for real.**
- **Concurrency limits are per process** (single worker).
- **`zod` 3.x** carries an accepted advisory. Zod validates only bounded
  loopback responses; upgrading to zod 4 is a breaking change, deferred.
- **No `pip-audit` run.** It is not installed, and was not added only for this
  release. `npm audit` was run.
- **Native date inputs follow the operating system's locale.**
- **The demo database accumulates every demonstration run.**
  `docker compose -f docker-compose.demo.yml down -v` followed by
  `scripts/viop.ps1 demo` resets it. This deletes demo data only, and is
  never done automatically.
