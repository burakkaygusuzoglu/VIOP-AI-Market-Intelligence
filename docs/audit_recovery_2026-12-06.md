# Independent audit recovery — 2026-12-06

Starting point: `07c4885` "Finalize VIOP Intelligence v1.0.0" (remote CI at that
commit: backend green, frontend red on Prettier, Docker red on a missing
compose variable). Everything below is **uncommitted** working-tree change.
Nothing was committed, staged, pushed, tagged or released.

## 1. Defects: confirmed, root cause, correction

| # | Defect | Root cause | Correction | Proof |
| --- | --- | --- | --- | --- |
| P0 | Integration tests could migrate/truncate any database the environment pointed at | Fixtures read a bare `Settings()`, had no identity check, `DATABASE_URL` silently took precedence over `POSTGRES_*` | `backend/tests/db_safety.py`: fail-closed guard (effective parsed target, name `viop_test[_x]`, loopback, denied roles, connected-identity check, out-of-band `COMMENT ON DATABASE` marker). Wired into `truncate`, `migrate_to_head`, `require_database`, an autouse integration fixture, CI and `scripts/viop.ps1 test` | `tests/unit/test_database_test_safety.py` (44), `tests/integration/test_database_safety.py`; a static test forbids any test issuing its own `TRUNCATE` |
| P1-a | EMA 9/20 hard-coded in `application/strategy/context.py`, so a `fast_period`/`slow_period` variant produced the base result and sensitivity read as "stable" | Readings ignored the strategy's own periods | Periods flow from the strategy's settings through `readings_series`/`readings_at` and `TechnicalConfig(ema_periods=...)` for backtest and shadow, driver and higher timeframes. No strategy version bump (default behaviour is byte-identical) | `tests/unit/backtest/test_strategy_periods.py` (18) + integration; mutation-checked |
| P1-b | A timeframe excluded for reading past the analysis moment still contributed its RSI fact (`_facts`) | `_facts` did not honour `usable` | Skip `not usable or technicals is None` | 4 tests in `test_temporal_coherence.py` (exact id sets, whole-surface equality); mutation-checked |
| P1-c | Simulated fills could land off the tick grid (off-grid bar opens, off-grid slippage; also gap, manual-close and breakeven fills) | Paper engine checked only the stop/targets; the backtest checked bars and slippage, paper/replay did not | `app/domain/paper/admission.py`: verified-tick, exact-`Decimal` admission of **new** inputs (slippage at open, every bar price at observe). Rebuilds still use the original engine functions, so stored ledgers rebuild unchanged. **No new rules version**: how a fill is computed did not change, only which inputs are accepted | `test_admission.py` (25), `test_paper_grid_admission.py` (7, includes a pre-existing off-grid ledger that must still read, and replay refusing with an unmoved cursor); mutation-checked |
| P1-d | Delayed retry of an earlier command advanced the replay again (A, B, delayed A with `expected_version` omitted) | Session remembers only `last_command_key`; the version check was optional | `expected_version` **required** (API 422; service `EXPECTED_VERSION_REQUIRED` for a keyed step). Matching key checks request consistency by version arithmetic (`IDEMPOTENCY_CONFLICT`). No table, no migration | `test_replay_command_contract.py` (14), 3 API tests, live check against the running stack; mutation-checked |
| D1 | A retried validation could publish zero-trade metrics for a sub-run that never completed | `StrategyValidationService._run` accepted the runner's PENDING/RUNNING/FAILED answer for a known attempt key | Raise `SUB_RUN_NOT_COMPLETED` (409) unless COMPLETED with a result | `TestASubRunThatNeverFinishedIsNotZeroTrades` (3) |
| D2/D3 | Retrying a replay position-open returned a raw `IntegrityError`; a delayed retry after a step or at the position cap was refused | Link insert not idempotent; cap check and decision time ignored an existing position | Port error `PositionLinkConflictError`; retry answered from the known position with its original decision time | `test_replay_position_retry.py` (5) |
| A1 | `ParameterSpec.base` was never compared with the strategy's real value | Variants perturbed the real settings and ignored the stated base | `require_declared_base` → `PARAMETER_BASE_MISMATCH` | 8 tests |
| A2 | Same shadow attempt key with a different `required` set returned the first run | `required` missing from the fingerprint | Added **only when non-default**, so every stored default run keeps its digest | 2 tests |
| A3 | Validation digest omitted `rolling_window`, `scorecard_rules`, sample-policy label | Fields not in the canonical document | Added only when non-default. **Superseded 2026-12-07 (§8):** the digest now also carries the runner version, so every digest changed on purpose; a validation from runner v1 is never returned for a v2 request | `test_digest.py` (5) |
| CI | Prettier failure on `frontend/index.html`; compose validation lacked variables | LF/CRLF drift (`autocrlf`) and unset required vars | `.gitattributes` pins LF; `index.html` formatted; compose validated with dummy values for both stacks (gates kept) | `prettier --check .` passes; `docker compose config -q` passes with dummies |

Consequences of P1-c worth knowing: the shared replay fixture walked in 0.1 steps
with 0.20 wicks, which a 0.25-tick contract cannot quote. Position-feeding tests
now use `factories_replay.GRID_TICK`. Nothing about stored data changes.

### Documented, not changed

- **B1** an excluded timeframe's row still reports its `coverage_end`/`candle_count` (labelled diagnostic metadata; it is the stated reason for the exclusion).
- ~~B2~~ and ~~B3~~: corrected 2026-12-07, see §8.
- Latent multi-asset gaps (see §4): no per-currency P&L aggregation, whole-unit quantities, shorting allowed unconditionally, margin-first sizing. All dormant because only futures are implemented.
- ~~Weak assertions~~: tightened 2026-12-07, see §8.

## 2. Why ~5,000 tests missed these (QA investigation)

1. **The code path under test was bypassed.** Strategy unit tests built `Readings(...)` by hand, so nothing exercised `readings_at`, and every strategy in every test used the 9/20 defaults, which makes a hard-coded 9/20 invisible.
2. **Assertions on labels, not on effect.** The sensitivity test asserted run labels and intervals, never that a variant differed from the base. The temporal-leak test compared five keys of the response and never `facts`, `technical`, `chart` or `why`; other `facts` assertions were subset checks that also pass on an empty set.
3. **Fixtures could not discriminate.** Tick 0.25 with every price a multiple of 0.25 and a 0.25 slippage can never produce an off-grid fill; the replay fixture that did produce them was only read, never fed to a position.
4. **Sequence coverage was A,A or A,B, never A,B,A.** Every retry test; none had a stale key after an interleaved command, and the version argument was almost always `None`.
5. **Integration tests are database-dependent** and skip silently with no database, so the tests relevant to defects 1, 3 and 4 do nothing on a machine without PostgreSQL. CI does run them.
6. **The destructive-test hole was invisible by construction:** tests passed precisely because they were allowed to truncate whatever they connected to.
7. **The one remote skip** is `test_windows_gets_a_selector_policy` (`pytest.skip` off Windows; CI is Ubuntu). The Linux branch asserts nothing. Locally on Windows nothing skips.

## 3. Product capability matrix

Evidence is runtime unless marked. "Normal" is the stack on :5173/:8000; "Demo" is the
isolated Research Demo on :5174/:8001. `/api/deployment` `runtime` flags are all
`false` on both (Live, Shadow, Vision, Synthesis not configured; Live/Shadow answer 503).

| Module | Status | Evidence / limit |
| --- | --- | --- |
| CSV analysis: parsing, data quality, technicals, structure, multi-timeframe, suitability | VERIFIED FUNCTIONAL | Phase 8 golden parity, walkthrough 19/19, browser smoke 16/16. Verified against recorded baselines, **not** an external market source |
| Replay (dataset stepping, cursor, analysis at the cursor) | VERIFIED FUNCTIONAL | Integration suites; live A/B/delayed-A check on the demo stack |
| Risk sizing | RESEARCH DEMO ONLY (Demo) / EXTERNAL DEPENDENCY BLOCKED (Normal) | Needs verified contract metadata; none ships. Normal refuses with `PRODUCT_METADATA_UNAVAILABLE` |
| Paper trading, replay positions, performance, journal | RESEARCH DEMO ONLY / EXTERNAL DEPENDENCY BLOCKED (Normal) | Same cause. Ledger, rules `paper-sim/v1`, grid admission verified in tests and on the demo |
| Backtest | RESEARCH DEMO ONLY / EXTERNAL DEPENDENCY BLOCKED (Normal) | Demo runs on SYNTH data; results are artefacts of a seeded generator |
| Strategy validation (holdout, walk-forward, sensitivity, scorecard) | RESEARCH DEMO ONLY / EXTERNAL DEPENDENCY BLOCKED (Normal) | Demo holdout has 12 trades, so the scorecard is `INSUFFICIENT_EVIDENCE`. That is the honest result. **No profitability is demonstrated** |
| Live simulation | FUNCTIONAL WITH CONFIGURATION | Disabled by default (503). Exercised by integration tests with mock streams; no real provider exists |
| Shadow mode | FUNCTIONAL WITH CONFIGURATION | As Live; depends on a Live session |
| Vision (screenshot reading) | IMPLEMENTED BUT NOT RUNTIME-VERIFIED | Mock-only tests; no key, no real API call ever made |
| Synthesis (AI explanation) | IMPLEMENTED BUT NOT RUNTIME-VERIFIED | As Vision. The AI never owns a number |
| Sourcing / contract-fact verification (Phase 15) | PARTIALLY IMPLEMENTED | Manual review workflow and append-only journal exist; no provider, no shipped verified facts |
| Real-market data provider | EXTERNAL DEPENDENCY BLOCKED | `MARKET_DATA_PROVIDER` accepts only `none` |
| Equities, FX, crypto, commodities, indices | INTENTIONALLY OUT OF SCOPE | Named in an enum, `NOT_IMPLEMENTED`, refused fail-closed; no commodity/index class exists |
| Real-money execution, broker integration | INTENTIONALLY OUT OF SCOPE | Disabled (master spec §120) |
| Cloud deployment | INTENTIONALLY OUT OF SCOPE | D-001 |
| Local Docker operation (two isolated stacks, least-privilege runtime role) | VERIFIED FUNCTIONAL | Both images rebuilt, stacks healthy, no migration needed |

## 4. Multi-asset boundaries (honest statement)

Only dated, linear futures are implemented, through `FuturesProductPolicy`. The
analysis pipeline is mechanically asset-agnostic on any uploaded OHLCV but has no
asset-class awareness (no session or 24/7 gap model, UTC-date VWAP, per-candle
volatility). No real provider and no verified contract specification ships; contract
metadata is entered manually and is `UNVERIFIED` until a person verifies it.
Backtest, paper trading and performance assume whole-unit quantities, allow shorting,
model no sessions or expiry, and sum P&L without a currency field. Multi-asset support
is an architectural foundation, not a delivered capability. No new asset engine was
built.

## 5. Dependency security

- **Zod** migrated 3.25.76 → 4.6.7 (GHSA-mrhx-c7xc-m3w5, fixed in 4.6.6). 11 single-argument `z.record(v)` calls became `z.record(z.string(), v)`; typecheck, lint, 542 tests, build, browser smoke all pass. `npm audit --omit=dev`: **0 vulnerabilities**.
- `npm audit fix` (non-breaking) applied. **Remaining: 6 dev-tooling findings** (vite, vitest, esbuild, tinypool, vite-node, @vitest/mocker). They need breaking vite 8 / vitest 5 upgrades, are not in the production bundle, and affect the dev server and test runner. **The audit is not clean**; localhost binding reduces exposure but is not treated as a fix.
- Backend: `pip-audit` of `requirements.lock` in a throwaway container: no known vulnerabilities. Lock pins `pillow==13.0.0`, `certifi==2026.10.18`.

## 6. Migration and historical-data policy

No schema change, no Alembic revision, no data migration. Existing databases were not
touched (destructive verification used a throwaway tmpfs PostgreSQL on 127.0.0.1:55432).
Compatibility choices: paper ledgers rebuild through the unchanged engine; shadow and
validation fingerprints gain fields only when non-default; the EMA strategy keeps its
version. **API contract change:** `POST /api/replay/sessions/{id}/advance` now
requires `expected_version` (the frontend already sent it; `research_demo_walkthrough.py`
updated). New refusal codes: `EXPECTED_VERSION_REQUIRED`, `IDEMPOTENCY_CONFLICT` (advance),
`SLIPPAGE_OFF_GRID`, `BAR_OFF_GRID`, `SUB_RUN_NOT_COMPLETED`, `PARAMETER_BASE_MISMATCH`.

## 7. Agents

Three read-only subagents ran (multi-asset boundaries, QA investigation, defect-class
sweep). Their reports are evidence, not authority: each finding acted on above was
re-verified by reading the code. D2/D3 were additionally reproduced with failing
tests before the fix; D1, A1, A2 and A3 were confirmed by reading and are covered by
regression tests added with the fix (not by a before-fix failing run).

## 8. Independent final acceptance corrections (2026-12-07)

A second, independent pass re-verified every correction above against the code and
fixed what it confirmed. Still uncommitted.

| # | Finding | Correction | Proof |
| --- | --- | --- | --- |
| G1 | A direct `alembic downgrade` (outside the test harness) could drop every table of any database the environment named, including `viop` and `viop_demo` | `backend/alembic/env.py` refuses any downgrade step **inside the migration transaction** (`on_version_apply`; PostgreSQL DDL is transactional, so nothing is dropped) unless the connected database carries the disposable-test marker, or `VIOP_ALLOW_DOWNGRADE=<that database name>` names it deliberately. Upgrades are unaffected | `tests/integration/test_database_safety.py::TestADirectAlembicDowngradeIsGuarded` (3, real `alembic` subprocesses on throwaway databases) + marker-sharing test; mutation: 2 fail without the hook |
| B3 | A blocking data-quality defect *after* a decision point turned every earlier decision into WAIT (future information changed past decisions) | `readings_series` reads the **longest clean prefix**: dataset integrity is still judged (nothing is read from the first blocking candle on), but a decision at boundary *t* depends only on candles up to *t*. Every blocking rule is local to a candle and its predecessor, so one or two assessments suffice (no per-boundary recomputation). A blocking issue without a candle index fails closed (nothing readable) | `tests/unit/backtest/test_future_quality_causality.py` (11: duplicate, misaligned and out-of-order defects appended after a clean prefix; earlier readings **and decisions** unchanged); mutation: 6 fail |
| B2 | The synthesis (AI) context stated `analysis_as_of` as the newest candle *open*, one bar before the response's `analysis_as_of` (coverage end) | The route passes the response's own `identity.analysis_as_of`; the context's fallback uses the same definition (open + one interval, surviving views only). Docstrings in `snapshot.py` corrected | `tests/unit/analysis_api/test_synthesis_as_of.py` (5, incl. a future-dated 1D series contributing no fact or evidence); mutation: 3 fail. The Phase 8 baseline is **not** rewritten: each case's `synthesis.context_digest` moved, recorded as exact-value entries in `phase8_corrections.json`, and `test_a_context_digest_correction_moves_only_the_analysis_moment` proves that substituting the old open time reproduces every Phase 8 digest byte for byte |
| H1 | Historical EMA/B3 results could not be told apart from corrected ones | `RUNNER_RULES_VERSION` → `backtest-runner/v2` (in the configuration fingerprint) and the validation digest now includes the runner. A run's producing runner is **derived at read time** by recomputing its fingerprint against `KNOWN_RUNNER_VERSIONS` (`app/application/backtest/provenance.py`; the product snapshot is first restored and re-frozen through the codec, because JSONB reorders nested keys and a naive recomputation matched nothing); the run API returns `runner_version` and `current_runner`, and the Backtest screen labels an earlier-runner run as not comparable. No column, no migration, no row rewritten | `test_backtest_api.py` (2: a v2 run read back after a DB round trip; a v1 run labelled v1); frontend `runner provenance` (3; mutation: 2 fail). Validation documents already carried `runner_version` |
| T1 | Broad `pytest.raises(Exception)` on safety and money guarantees | Exact types: `StrategyInputError`, `RiskInputError`, `UnverifiedFinancialFactError`, and `sqlalchemy.exc.DBAPIError` for the append-only triggers | Same tests, narrower |

**Historical records.** In the demo database after this pass: 24 validation documents
from `backtest-runner/v1` (kept as written, labelled v1) and 3 from v2; all 262 backtest
runs attributed through the live API (233 v1, 29 v2, none unattributed, split exactly
by creation time). The
paper ledgers there (12 positions) all fill on the 0.5 grid; the normal database has
no positions. No record was modified.

**Dependencies (re-audited).** `npm ci` reproducible; `npm audit --omit=dev`: 0.
The six dev advisories remain and have **no compatible fix**: vite 5.4.21 and vitest
2.1.9 are the last releases of their lines, and every fix is a major upgrade (vite 8,
vitest 5). Reachability: none ships (runtime is nginx serving the static build). They
do apply to a developer running `npm run dev` (vite dev-server advisories, including
cross-origin script execution by any website open in the developer's browser and a
Windows `server.fs.deny` bypass); binding to localhost does **not** remove that.
The critical vitest/tinypool items need `vitest --ui` or attacker-controlled worker
options, neither of which is used. Recommendation: upgrade vite/vitest as a separate,
reviewed change. `pip-audit`: no known vulnerabilities. Zod 4 runtime behaviour
(defaults, unknown-key stripping, type and null rejection) checked directly.
