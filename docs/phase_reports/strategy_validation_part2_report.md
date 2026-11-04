# STRATEGY VALIDATION PART 2 COMPLETION REPORT

Research workstream, not a phase. **Not Phase 16. Nothing committed or
pushed. No cloud deployment. No profitability claimed.**

Date: 2026-11-03. Baseline: HEAD `bcf60e6` (Phase 15). All work below is
uncommitted in the working tree.

## Verdict

**Part 2 is complete.** Every Part 2 requirement is implemented and
validated. The single limitation that matters is unchanged and intentional:
**in this deployment every validation is refused
`PRODUCT_METADATA_UNAVAILABLE`**, because no verified contract metadata is
composed. All populated results exist only in tests and in the disposable
`viop_test` database, over the disclosed TEST_FIXTURE contract and synthetic
data. None of them is evidence about any real strategy or market.

## 1. Recovery findings (start of this session)

| Item | State found | Classification |
| --- | --- | --- |
| Monte Carlo, regime evidence, comparison, scorecard explanations, document, API, migration 0010 | Present | DONE |
| Unit tests (`test_part2.py`) | 40 passing; 1 ruff + 7 mypy errors | PARTIAL |
| Full backend suite | 5 failing schema tests | BROKEN |
| Decision-time regime tagging | Ran, but classified **nothing** (see §2.1) | BROKEN (undetected) |
| Scorecard ROBUSTNESS / COST_SENSITIVITY | Could read STRONG on a 17-trade sample | BROKEN (undetected) |
| PostgreSQL integration tests for Part 2 | Absent | NOT STARTED |
| Frontend scorecard | Absent | NOT STARTED |
| Docs | Part 1 only | PARTIAL |
| Docker | Frontend container exited at startup | BROKEN |
| Dev DB | `0009_fact_verification` | as expected |

## 2. Errors fixed

1. **Regime reader reversed chronological candles.**
   `ReplayDatasetCandles.confirmed` reversed a series the store already
   returns oldest-first, so the analysis refused every prefix and every
   decision regime was "unknown". Found by asserting that a real fixture
   produces at least one classified regime, plus an independent oracle (the
   analysis run directly on the fixture's hourly prefix). Mutation-checked:
   re-introducing the reversal fails 3 integration tests.
2. **Scorecard over-claimed on small samples.** ROBUSTNESS and
   COST_SENSITIVITY ignored the development sample size. They now require a
   sufficient development sample (the rule PERFORMANCE/RISK already apply to
   the holdout) and are `INSUFFICIENT_EVIDENCE` otherwise, keeping any warning
   among the reasons. Rules version stays `strategy-validation/v1`: nothing was
   ever published under the old behaviour.
3. **CHECK constraint name > 63 chars** was silently truncated by PostgreSQL,
   so model and database disagreed (4 parity tests). Renamed to
   `regime_reads_only_the_past` in the uncommitted, never-dev-applied 0010.
4. Expected-tables test updated for the two new tables (1 test).
5. 8 ruff/mypy errors in `test_part2.py` fixed by typing, no test weakened.
6. **Frontend startup race** (§6).

## 3. Features completed

* **Causal regime evidence** - existing analysis orchestrator over candles
  closed by each decision; append-only `backtest_decision_regimes`; DB CHECK
  `inputs_through <= decided_at`; FK to the decision; first classification
  kept.
* **Seeded, bounded Monte Carlo** - one `random.Random(seed)`, 100-10,000
  simulations, percentiles, no best-run field, exchangeability statement,
  sufficiency label.
* **Backtest/Shadow comparison** from a persisted shadow run, compared only
  when dataset, instrument, rules, parameters, driver and coverage match; every
  mismatch named; journal never written; touches are not fills; no P&L.
* **Publishing** - deterministic retries (same key + request -> stored
  document, nothing re-run), key reuse -> 409, run isolation between keys,
  append-only `validation_results`.
* **Read-only API** `/api/validation`: capability, create (Idempotency-Key),
  list, get. Strict bodies: no thresholds, rules, code or unknown fields.
* **Frontend "Strateji doğrulama"** - 7 tabs (Overview, Partitions,
  Walk-forward, Regimes, Robustness, Monte Carlo, Shadow), Beginner and Pro,
  Turkish, honest empty and refusal states, read-only (no create/run/tune
  control), no composite score.
* **Docs** - `docs/research/strategy_validation.md`, `docs/architecture.md`.

## 4. Migration status

* **Review of 0010:** additive only - 2 tables, 1 function, 2 append-only
  triggers, 1 index. Alters no existing table, updates/deletes no row.
  `down_revision = 0009_fact_verification`. Function name unique. One FK from
  the new table to `backtest_decisions` (`RESTRICT`); no code path deletes
  backtest decisions.
* **Backup before applying:** a verified backup of the development database,
  `viop_pre_0010_20261103_140906.dump`, is stored **outside the repository**
  (pg_dump custom format, 614 KB, SHA-256 in `.sha256` beside it). Verified by
  restoring into a scratch database: 19/19 table counts identical, md5 of
  `replay_candles` and `shadow_journal` identical; scratch DB dropped.
* **Applied with the user's confirmation.** Dev DB `viop`:
  `0009_fact_verification` -> **`0010_strategy_validation (head)`**. Existing
  data unchanged afterwards (all counts and both md5 digests identical).
  New tables empty. No downgrade was run on the dev DB.
* `viop_test`: upgrade -> downgrade -> upgrade exercised; at head.

## 5. Test counts (all executed)

| Gate | Result |
| --- | --- |
| ruff check | All checks passed |
| ruff format --check | 560 files already formatted |
| mypy --platform linux | no issues, 548 files |
| mypy --platform win32 | no issues, 548 files |
| lint-imports | **51 kept, 0 broken** |
| **pytest, real PostgreSQL (`viop_test`)** | **4936 passed, 0 failed, 0 skipped** (622.97 s) |
| of which Part 2 integration (`test_strategy_validation_part2.py`) | 38 passed |
| of which validation unit tests | 130 passed |
| npm ci --dry-run | ok |
| Vitest | **516 passed** (25 files), incl. 16 new screen tests |
| typecheck / eslint / prettier / build | all clean |
| docker compose config | valid |

Backend gates ran on the final backend code (last backend edit 14:01:23;
gate run started after and finished 14:13). Frontend gates were re-run after
the last change.

## 6. Docker

* **Startup race reproduced:** with the backend container not running, nginx
  exits 1 after ~5 s with `host not found in upstream "backend"` and stays
  down (Docker Desktop resuming containers bypasses compose ordering).
* **Fix (`docker-compose.yml`, frontend only):** `depends_on: backend:
  condition: service_healthy` and `restart: on-failure`. Tested:
  T1 `compose up` waits for a healthy backend (12 s, frontend 200);
  T2 frontend started first outside compose -> retried twice, serving
  `/api/health/live` 200 through nginx 4 s after the backend started;
  T3 a deliberately stopped frontend stays stopped.
* **Rebuilt** backend and frontend images; all three services healthy.
* **HTTP:** `/api/health` 200 (database reachable); `/api/validation/capability`
  200 `available=false, PRODUCT_METADATA_UNAVAILABLE`; list 200 empty; unknown
  id 404; PUT/DELETE 405; POST with a real dev dataset **422
  PRODUCT_METADATA_UNAVAILABLE** with 0 rows written to validation, backtest
  or regime tables; forged field 422; missing key 422; frontend 200; API via
  nginx 200.
* **Restart persistence:** after `docker compose restart`, healthy in ~8 s;
  migration still `0010`; `replay_candles` 5049 and `shadow_journal` 3585 with
  unchanged md5.

## 7. Real browser (headless Chrome 156 over nginx, DevTools protocol)

* **Production composition (dev DB):** 17/17 - banner, refusal explained,
  honest empty state, no invented scorecard, Pro shows the refusal code,
  no page overflow at 1280/768/390/320 in both modes, no unnamed buttons,
  **no write request**, no console error. First render 116 ms.
* **Published fixture** (backend temporarily on `viop_test`, `--no-deps`,
  dev DB untouched, then restored and verified): 27/27 - 7 separate
  dimensions, all "Yetersiz kanıt" for the small fixture, no composite score,
  all 7 tabs render their truthful content, Pro rules/thresholds/missing and
  decision-time evidence, arrow-key tab navigation, identical document after
  reload, no overflow in any tab at four widths in both modes, no write
  request, no console error.
* Two first-run failures were defects in the test script (a check matched the
  banner's own disclaimer text; a reload comparison taken on the wrong tab),
  fixed in the script, not the product. No WCAG certification is claimed.

## 8. Security boundaries

* No order, broker, credential or Midas access anywhere; execution disabled.
* The validation API cannot import adapters, paper, shadow, sourcing or the
  operator command (import contract). Nothing that trades, decides, streams or
  observes may import validation.
* Frontend rule exception: the words walk-forward / Monte Carlo are allowed
  **only** in `api/validation.ts`, `screens/Validation.tsx`, its test and
  `test/validationDto.ts`; every other file is still checked. Optimisation
  bans kept and extended (`bestVariant`, `best_variant`, `bestParameters`,
  `selectBest`); a new test pins that the transport and screen never POST.
* Holdout sealed: diagnostics read a `SelectionSample` that refuses holdout
  trades; holdout runs last with the request's own configuration.
* No financial metadata fabricated; TEST_FIXTURE never promoted.
* Shadow journals are read, never written (verified by digest).

## 9. Remaining limitations and blockers

1. **Blocker for real use:** verified contract metadata from a licensed
   source (Phase 15 integration pending) - until then every validation is
   refused.
2. A dataset large enough that the holdout is not `INSUFFICIENT_SAMPLE`.
3. One reference strategy; nothing ranks or selects strategies.
4. Intervals and Monte Carlo assume independent, exchangeable trades
   (labelled).
5. The screen reads published validations only; plans are submitted through
   the API.
6. Deprecation warnings (18) come from `asyncio.WindowsSelectorEventLoopPolicy`
   on Python 3.14 - pre-existing, not Part 2.

## 10. Files

**Modified (18):** `backend/alembic/env.py`,
`backend/app/domain/performance/engine.py`, `backend/app/main.py`,
`backend/pyproject.toml`, `backend/tests/integration/{paper_support,
test_backtest_parity, test_fact_verification_persistence,
test_journal_persistence, test_paper_persistence, test_replay_persistence,
test_sources_api, test_sources_closeout}.py`,
`backend/tests/unit/performance/test_golden_metrics.py`, `docker-compose.yml`,
`docs/architecture.md`, `frontend/src/App.tsx`,
`frontend/src/screens/Dashboard.tsx`, `frontend/src/test/architecture.test.ts`.

**New:** `backend/alembic/versions/0010_strategy_validation.py`,
`backend/app/adapters/persistence/validation_{models,store}.py`,
`backend/app/adapters/validation/`, `backend/app/api/routes/validation.py`,
`backend/app/api/schemas/validation.py`, `backend/app/application/validation/`,
`backend/app/domain/validation/`,
`backend/tests/integration/test_strategy_validation{,_part2}.py`,
`backend/tests/unit/validation/`, `docs/research/`,
`frontend/src/api/validation.ts`, `frontend/src/components/Validation.css`,
`frontend/src/screens/Validation{,.test}.tsx`,
`frontend/src/test/validationDto.ts`, and this report.

Part 1 and Part 2 together: 18 files modified (+300/-13), about 10,100 lines
in new files.

## 11. Final git status

HEAD `bcf60e6`, branch `main`. 18 modified, 17 untracked paths (plus this
report). Nothing staged, committed or pushed.

**Stopped. Awaiting review. Phase 16 not started.**
