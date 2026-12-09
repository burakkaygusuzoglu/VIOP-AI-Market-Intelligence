# PROJECT_STATE.md — current state, scope decisions and final roadmap

This file is the persistent record of **where the project stands, what has
been decided, and what remains**. It exists so that the student, the technical
reviewer or an AI assistant can resume the project without relying on any
conversation history.

- `docs/viop_master_spec.md` remains the original requirements source and is
  preserved unchanged. Where a decision below narrows or overrides it, the
  decision record says so explicitly.
- `CLAUDE.md` remains the working-rules file for AI assistance.
- Phase reports in `docs/phase_reports/` are historical records. Their status
  lines describe the state **at the time each was written** and are not
  rewritten. Commit status comes from git history; current status comes from
  this file.
- Update this file whenever a decision is made or a work package changes
  status. Record decisions; do not silently rewrite them. A later decision
  supersedes an earlier one by reference.

Last updated: 2026-12-09 (frontend quality closure §17, on top of §14–§16 and the
v1.0.0 release candidate; awaiting human visual acceptance, nothing committed).

> **Recovery note (2026-12-04).** This file was created during WP0 but was not
> on disk when WP1 began, and it had never been committed. It was recreated
> from the WP0 version and then updated for WP1. Please commit it with the WP0
> and WP1 changes.

---

## 1. Verified baseline

| Item | State |
| --- | --- |
| Committed HEAD | `main` @ `43f57ac` "Standardize product language to English", CI green |
| Uncommitted | WP0 documentation and WP1 implementation (this file, §6, §7) |
| Local Docker | Normal stack `viop-ai` (frontend :5173, backend :8000, postgres :5432). Research Demo stack `viop-ai-demo` (frontend :5174, backend :8001, postgres not published). All ports are loopback only. |
| Database | Normal `viop` at `0010_strategy_validation`. Demo `viop_demo` (own volume, own role) at `0010_strategy_validation`. No new migration in WP1. |
| Completed | Phases 0–14; Phase 15 foundation; Strategy Validation Parts 1–2; English standardization; WP0; WP1 (pending review) |
| Not started | WP2–WP7, Phase 16 |

Facts that every later decision must respect:

- **No real-market data and no verified contract metadata exist.** The normal
  application still refuses risk sizing, paper trading, backtests and
  validations with `PRODUCT_METADATA_UNAVAILABLE`. This is deliberate.
- **The Research Demo is synthetic.** Its candles come from a seeded generator
  and its contract specifications are invented `TEST_FIXTURE` facts for
  `SYNTH-*` symbols. Nothing it shows is market evidence.
- **No real Anthropic API call has ever been made.** Vision and Synthesis are
  `NOT_CONFIGURED` (D-006).
- **No profitability has been measured.** On SYNTH-IDX, the demo validation's
  holdout contains 12 trades, below the 30-trade minimum, so its scorecard
  reads `INSUFFICIENT_EVIDENCE`. That is the honest result and it is shown.
- **Real-money execution is disabled** and is not part of this project
  (master spec §120).

---

## 2. Decision record

### D-001 — Cloud deployment is out of scope (2026-12-03)

**Decided by:** the student.

**Decision.** The final project is a complete, professional, reliable,
English-first Computer Engineering graduation project that **runs locally
through Docker**.

**Out of scope:**

- AWS, Azure or any other cloud deployment
- public application hosting
- cloud infrastructure implementation
- a production or cloud continuous-deployment pipeline

**Supersedes:** every earlier objective about AWS, Azure, public deployment,
cloud infrastructure, cloud CD and student-led cloud learning.

**Retained:**

- GitHub Actions CI
- the local Docker environment
- security engineering and defensive testing, scoped to a local deployment
- reproducible dependency installation

The recovery audit's HIGH findings that applied only to public deployment
(no authentication, unthrottled expensive endpoints, AI-cost abuse, missing
TLS and headers) are not deployment blockers. They are addressed in WP5 to
the level a local, single-user, loopback-bound application needs.

### D-002 — English-first product interface (2026-12-04, records `43f57ac`)

**Supersedes:** the master specification's Turkish-first requirement and the
"Turkish-first" summary in `docs/implementation_plan.md`. Both documents are
preserved unchanged.

**Facts:**

- English is the only locale a user can select.
- **Not yet complete:** Three hard-coded Turkish remnants are still visible (found in the WP1 review): the 'Sistem durumu' kicker in `FinalActionCard.tsx` and `tr-TR` date formatting in `format/display.ts` and `domain/performance.ts`. Tracked for WP3.
- Turkish translation data is retained in code but not exposed:
  - `frontend/src/i18n/tr.ts`, which nothing selects
  - the Turkish column of `backend/app/application/presentation/terms.py`
- Machine contracts were never localized.

Whether the unexposed Turkish data is kept is a WP3 question.

**Amended 2026-12-09 (D-007, the bilingual product workstream, §16).** The facts above are historical.
English stays the default; Turkish is now a user-selectable second language.

### D-007 — Bilingual EN/TR interface, English default (2026-12-09; amends D-002)

**Requested by:** the "professional frontend, bilingual internationalization"
workstream (§16).

- The user picks EN or TR in the header. The choice is stored in `localStorage`
  (`viop.locale`), and `<html lang>` and the document title follow it.
- **Frontend text** comes from typed per-namespace dictionaries in
  `frontend/src/i18n/messages/`. Key, kind and parameter parity between the
  languages is enforced by the types and by `i18n.test.tsx`. Each screen has a
  Turkish render test that checks for leftover English.
- **Backend text** is localized by stable code, never by matching substrings
  of prose. Where codes are not enough:
  - the Why engine renders Turkish under `rendering_locale(Locale.TR)`, sent
    in the additive `translations.tr` field of the analysis response;
  - fixed server sentences have reviewed whole-sentence entries in
    `frontend/src/i18n/serverText.ts`.
- **Documented English exceptions.** These are shown in English, marked
  `lang="en"`:
  - the engines' own reasoning prose (evidence, scenario, contradiction,
    scorecard, sizing and capability reasons);
  - strategy descriptions;
  - stored free text;
  - AI output;
  - the Pro-mode technical lines.
- **Unchanged:** machine contracts (API codes, enums, database fields), ids,
  digests, golden baselines and every financial value. Numbers change only
  in how they are displayed (`display-format/v2`). No currency is inferred
  from the language.

### D-003 — Isolated Research Demo approved (2026-12-04; resolves P-1)

Risk, sizing, paper trading, performance, backtesting and strategy validation
are demonstrated end to end in an isolated Research Demo. It uses disclosed
synthetic datasets and `TEST_FIXTURE` contract metadata.

- Design, acceptance and as-built record: `docs/wp1_research_demo_plan.md`.
- **WP1-D1** (the composition-scoped `TrustPolicy`) was conditionally
  approved with WP1 and has been implemented within those conditions (§6).

### D-004 — Final name and visual identity deferred to WP4 (resolves P-2)

"VIOP AI Market Intelligence" is kept until WP4.

### D-005 — Repository visibility and license unchanged; decision deferred (resolves P-3)

The repository is **public**, `backend/pyproject.toml` declares
**`Proprietary`**, and there is no `LICENSE` file. So the code is visible, but
no reuse permission is granted. This is undecided. Nothing is changed until
the student decides, at release preparation (WP7 at the latest).

### D-006 — Vision and Synthesis retained; real-API verification in WP2 (resolves P-4)

| Level | State |
| --- | --- |
| Integration implemented (adapters, prompts, validators, safety scanner) | Yes |
| Tested with mocked transports | Yes |
| Real API call made and validated | **No.** Runtime state is `NOT_CONFIGURED`. |

WP2 runs only if the student provides credentials and a budget. The Research
Demo passes no API key, whatever `.env` holds.

---

## 3. Final MVP scope (FROZEN at WP0)

**Demonstrated:**

1. Multi-timeframe analysis of user-supplied CSV data, with Beginner and Pro
   modes and the "why" explanations.
2. Risk and position sizing, inside the Research Demo. Elsewhere the
   application gives an honest refusal.
3. Market Replay.
4. Paper Trading, Journal and Performance, inside the Research Demo.
5. Backtesting and Strategy Validation (walk-forward, holdout, Monte Carlo,
   cost and parameter sensitivity, sample sufficiency, scorecard), inside the
   Research Demo.
6. Data sources and provenance status.
7. AI synthesis and vision: live only if WP2 verifies them; otherwise
   presented as implemented and mock-tested.

**Implemented and preserved, not primary demo features:** Live simulation and
Shadow mode.

**Out of scope:**

- cloud deployment
- Phase 16
- licensed real-time providers
- open interest, news and breadth integrations
- order execution
- new features or screens beyond the Research Demo disclosure

## 4. Final local product acceptance criteria

The finished project must:

1. Run reliably on the student's computer through Docker.
2. Provide a straightforward installation and startup procedure.
3. Have a professional, English-first interface.
4. Demonstrate all approved MVP modules end to end.
5. Correctly handle missing, invalid and incomplete data.
6. Preserve numerical correctness and financial safety.
7. Keep real-money execution disabled.
8. Keep synthetic evidence clearly disclosed and isolated.
9. Have reproducible dependencies and appropriate local security controls.
10. Pass the backend, frontend, architecture and Docker quality gates.
11. Include reproducible browser tests.
12. Support comprehensive manual testing by the student and reviewer.
13. Be understandable and defensible in an English graduation presentation.

Live and Shadow are preserved but not mandatory demo features. No cloud
deployment is required. GitHub Actions CI remains in scope.

---

## 5. Final roadmap (authoritative numbering)

Each work package ends with validation, a report and a stop for human review.

| WP | Title | Status |
| --- | --- | --- |
| WP0 | Final MVP scope freeze and documentation | **COMPLETE**, uncommitted |
| WP1 | Functional completion and isolated Research Demo | **IMPLEMENTED — awaiting human review**, uncommitted |
| WP2 | Controlled AI integration verification | NOT STARTED |
| WP3 | Targeted simplification and dependency reproducibility | NOT STARTED |
| WP4 | Product renaming and visual identity | NOT STARTED |
| WP5 | Local security hardening and runtime stability | NOT STARTED |
| WP6 | Comprehensive student-led final testing | NOT STARTED |
| WP7 | English thesis, presentation and technical defense | NOT STARTED |

**WP2.** If D-006 conditions are met: one controlled real call each for
synthesis and vision through the existing adapters. The outcome is recorded
honestly. Otherwise AI stays `NOT_CONFIGURED`.

**WP3:**

- a backend lock file
- one Python version for CI (3.12 today), Docker (3.14 today) and local
- pinned base images
- simplification only where it brings a stated maintainability or
  correctness benefit, for example:
  - stale comments in `.env.example` and `docker-compose.yml`
  - the duplicated `ANTHROPIC_API_KEY`
  - the unexposed Turkish data

Broad module splitting and removing the bundle-size warning are not required.

**WP4.** Apply the D-004 name everywhere. Rename the database only with a
migration plan. Finalise the README.

**WP5:**

- a local threat model
- loopback binding kept
- bounded expensive endpoints, extending WP1's limits
- a least-privilege database role (the normal role `viop` is still a
  superuser)
- security headers
- backup and restore
- defensive security tests
- one-command setup

**WP6.** End-to-end functional, security, financial-correctness and UI
testing by the student and reviewer. Committed, reproducible browser tests
(no browser-automation dependency exists yet). A rehearsed demo script.

**WP7.** The thesis is written by the student; AI only reviews it. Honest
results. Presentation and dry runs. The D-005 decision.

The English standardization's historical label "Final MVP Preparation, Work
Package 1" is unrelated to this roadmap's WP1.

---

## 6. WP1 — what was built (2026-12-04)

**Trust policy (WP1-D1):**

- `app/domain/common/trust.py` defines an immutable `TrustPolicy`.
- `PRODUCTION_TRUST` is the default everywhere and is identical to
  `is_authoritative`.
- The demo policy admits a `TEST_FIXTURE` fact only when all three hold: the
  symbol is an authorised `SYNTH-*` symbol, and the fact's source is the
  research-demo source.
- The policy is carried by `FuturesContract.trust` and asked through
  `ProductPolicy.admits()`.
- It is set only by the composition root. It is never read from a request,
  snapshot or provider data. No status is relabelled.

**Isolation:**

- separate compose project `docker-compose.demo.yml`, with its own database
  `viop_demo`, role `viop_demo`, password, volume and loopback ports
- the database port is not published
- the backend refuses to start, before any data is touched, if the demo is
  enabled in production, against another database or with another role, or if
  the normal application targets `viop_demo`
- the demo contracts are re-checked at startup
- an import-linter contract allows only the composition root to reach
  `app.adapters.demo`

**Data:**

- `app/adapters/demo/datasets.py` is a deterministic stdlib generator. The
  seed `20261204` was fixed once and never re-rolled.
- The generated files are shipped in `demo/datasets/`, with SHA-256 hashes in
  `MANIFEST.json`.
- Data is loaded through the normal replay import API by
  `python -m app.adapters.demo.seed`, which refuses any non-demo target.

**Disclosure:**

- `GET /api/deployment`
- a banner on every screen that cannot be dismissed
- `SYNTHETIC DEMO` badges on every result surface
- capability messages that say "TEST_FIXTURE", never "verified"
- the risk card states what its numbers rest on

**Limits:** per-capability, refuse-don't-queue slots (analysis 2, backtest 1,
validation 1) answering `429 BUSY`. A slot is held until the computation
ends. There is no fake timeout. Existing input and work bounds are unchanged.

**Defect fixed:** the risk panel now reports the engine's own `INVALID`
instead of `UNDETERMINED`. The Phase 8 golden baseline is preserved
byte-for-byte; the one recorded defect is mapped back through the reviewed
table `tests/unit/multi_asset/phase8_corrections.json`.

**Pre-commit review (2026-12-04)** added:

- corrected disclosure wording for uploaded data
- an `X-Deployment-Mode` header on every response
- `MODE UNCONFIRMED` badges when the deployment mode cannot be confirmed
- `hide_input_in_errors` on `Settings`
- a `.gitattributes` rule pinning the dataset bytes
- further negative tests

Details: `docs/wp1_research_demo_plan.md` §13.

## 7. Running the application locally

Normal application:

```bash
cp .env.example .env              # set POSTGRES_PASSWORD; replace the DEMO_POSTGRES_PASSWORD
                                  # placeholder (README shows a one-liner that never prints it)
docker compose up -d --build
docker compose exec -T backend alembic upgrade head
# http://localhost:5173        stop: docker compose down
```

Isolated Research Demo:

```bash
docker compose -f docker-compose.demo.yml up -d --build
docker compose -f docker-compose.demo.yml exec -T backend alembic upgrade head
docker compose -f docker-compose.demo.yml exec -T backend python -m app.adapters.demo.seed
# http://localhost:5174
python backend/scripts/research_demo_walkthrough.py --normal-api http://127.0.0.1:8000/api
# stop: docker compose -f docker-compose.demo.yml down   (add -v to delete demo data only)
```

---

## 8. Standing rules

- Phase 16 is not authorized.
- No commit or push without explicit instruction.
- The deterministic engines own every number. The AI never does.
- No fabricated market facts, metadata, results, credentials or citations.
- Synthetic demo results are never presented as market evidence.
- Real-money execution stays disabled.

---

## 9. v1.0.0 finalization (WP2–WP6), 2026-12-04

**Status: RELEASE CANDIDATE, implementation complete and awaiting human
acceptance.** Not committed, not tagged, not released. GitHub CI has not run on
these changes yet.

Implemented, all items done:

- [x] **Identity:** "VIOP Intelligence", subtitle *AI-Assisted Market
  Intelligence & Strategy Research Platform*, logo and favicon, browser title,
  version 1.0.0. The repository name and database identifiers are unchanged.
- [x] **UI:**
  - persistent primary navigation
  - a design-system pass (tokens, controls, tables, tabular numerals)
  - the Backtest help panel contrast, caused by undefined tokens
  - the dashboard grid
  - responsive navigation
  - the demo disclosure: a full banner plus a sticky nav tag
  - remaining Turkish text removed (status label; `tr-TR` dates and `%`
    prefixes now English)
  - deployment-aware capability text, so the demo never claims "no metadata"
    or "verified"
  - stale "later phases" copy replaced
- [x] **Functional:** all MVP workflows verified end to end (API walkthrough
  and real-browser smoke).
- [x] **AI:** no key or budget exists, so there was no real call. 849
  network-free AI tests pass; compose now passes the optional AI settings to
  the normal backend; the UI explains `NOT_CONFIGURED`.
- [x] **Reproducibility:**
  - Python 3.14 in CI, Docker and local
  - `backend/requirements.lock` (constraints)
  - pinned images: `python:3.14.7-slim`, `node:24.21.0-alpine`,
    `nginx:1.27.5-alpine`, `postgres:17.11-alpine`
  - duplicate and stale entries removed from `.env.example`
- [x] **Security:**
  - Host allowlist (DNS rebinding)
  - API security headers and strict CSP, and an nginx CSP and headers
  - CORS narrowed
  - least-privilege runtime roles (`viop_app` / `viop_demo_app`), with
    migrations through a one-off owner `migrate` service
  - backup, and restore into a new database
  - `hide_input_in_errors`
- [x] **Operations:** `scripts/viop.ps1` (setup, start, demo, status, logs,
  stop, backup, restore, test), with both stacks left running.
- [x] **Documentation:** README; `docs/handover/` (technical handover, demo
  script, question bank); `docs/release/v1.0.0.md`; real screenshots in
  `docs/screenshots/`.
- [x] **Tests:** `frontend/scripts/browser-smoke.mjs` (real Chromium, three
  viewports, no dependency) and new backend and frontend regression tests.

## 10. Verification evidence (2026-12-04, local)

| Gate | Result |
| --- | --- |
| Backend pytest (PostgreSQL `viop_test`) | **5,113 passed, 0 failed** (unit + PostgreSQL integration) |
| ruff check / ruff format --check | clean / 577 files formatted |
| mypy --platform linux / win32 | no issues (564 files each) |
| import-linter | 53 contracts kept |
| Frontend Vitest / tsc / ESLint / Prettier / build | 542 passed / clean / clean / clean / built |
| Compose config (normal and demo) | valid, also from a fresh `.env.example` |
| Images | built from pinned bases and the lock |
| Containers | 6/6 healthy; both APIs ready (200) |
| Migrations | both databases at `0010_strategy_validation` (head) |
| Runtime role | not a superuser; CREATE, DROP, CREATE ROLE and the `alembic_version` write are refused; DML works |
| Fresh initialization | throwaway volume: role created at init; DML default privileges on migrated tables; CREATE refused |
| Persistence | demo stop and start: 2 datasets / 9 positions / 146 runs / 15 validations unchanged |
| Isolation | normal database row counts identical to the pre-WP1 snapshot |
| Backup and restore | `backup -Demo` wrote a dump; `restore` created `viop_demo_restore_<time>` with the data; live database untouched |
| API walkthrough | 19/19 |
| Browser smoke | 16/16: 10 screens × 3 viewports, Pro mode, interactions, failure states, normal refusals, no console errors or CSP violations |
| npm audit (production) | 1 high: `zod` 3.x GHSA-mrhx-c7xc-m3w5. No patched 3.x exists (3.25.76 is the latest and is installed); the fix is a zod 4 major upgrade. Accepted: see §13. |
| pip-audit (throwaway `python:3.14.7-slim` container) | First run: Pillow 12.3.0 (42 advisories) and certifi (2). Patched to Pillow 13.0.0 and certifi 2026.10.18 (lock updated; 488 image tests and the full suite pass). Re-audit: **no known vulnerabilities** (57 packages). |
| GitHub CI | **not run**: changes are uncommitted |

### Final presentation pass (2026-12-04)

- **Research Overview dashboard:**
  - a primary "Start Market Analysis" action
  - title-case module cards with icons, grouped into Workspace, Research and
    System
  - each card's status comes from the backend: "Synthetic demo", "Needs
    verified metadata", "Available" or "Off in this deployment"
- **Grouped sidebar:** Workspace, Research and System.
- **Compact disclosure:** the persistent banner reads "RESEARCH DEMO —
  Synthetic data, not real market evidence." with the full details
  expandable. Result-level TEST_FIXTURE badges and MODE UNCONFIRMED are
  unchanged.
- **Compact system status:** operational status and a readable English
  check time; environment, version and database details are expandable.
  Capabilities and release limitations are also expandable.
- **Runtime truth:** `/api/deployment` now reports `runtime` (live
  simulation, shadow mode, vision and synthesis, as composed), so no optional
  capability is shown as available unless it is configured.
- **Backtesting:** states its pricing basis when pricing is available, which
  in the demo names TEST_FIXTURE.
- **Removed:** the redundant per-screen "Back to dashboard" buttons. The
  sidebar replaces them, and the buttons still render if a caller passes
  `onBack`.

## 11. Startup instructions

```powershell
.\scripts\viop.ps1 setup      # once: .env with random passwords (never printed)
.\scripts\viop.ps1 demo       # Research Demo -> http://localhost:5174
.\scripts\viop.ps1 start      # normal app    -> http://localhost:5173
.\scripts\viop.ps1 status     # health of both
.\scripts\viop.ps1 stop -Demo # stop (data kept); backups: .\scripts\viop.ps1 backup [-Demo]
```

The manual equivalents are in the README under "Docker operation".

## 12. Manual acceptance checklist (for the student)

- [ ] `.\scripts\viop.ps1 status` shows both APIs ready.
- [ ] http://localhost:5174 shows the Research Demo banner and the nav tag on every screen.
- [ ] Market Analysis with `demo/datasets/SYNTH-IDX_1D.csv` and `_1H.csv`
  (risk 1000, entry 1077.5, stop 1067.5) gives 10 contracts and the
  TEST_FIXTURE note.
- [ ] Stop 1067.3 gives "Risk inputs are invalid".
- [ ] Beginner and Pro switch views without changing any number.
- [ ] Paper Trading, Performance & Journal, Replay, Backtesting and Strategy
  Validation all open, with badges.
- [ ] Strategy Validation for SYNTH-IDX shows INSUFFICIENT_EVIDENCE.
- [ ] http://localhost:5173 (normal) has no banner, and Backtesting refuses
  with PRODUCT_METADATA_UNAVAILABLE.
- [ ] Narrow the browser to phone width: the navigation scrolls and nothing
  overflows.
- [ ] `.\scripts\viop.ps1 backup -Demo` writes a file to `backups\`.
- [ ] Read the README and `docs/handover/` for accuracy.

## 13. Remaining external limitations and human actions

- **External:**
  - no licensed market data or verified contract metadata
  - no Anthropic key or budget, so real AI verification is not done
  - final human acceptance
  - GitHub CI on the committed changes
  - academic approval
- **Resolved 2026-12-06 (§14):** the `zod` advisory GHSA-mrhx-c7xc-m3w5 was fixed
  by migrating to zod 4.6.7. Six dev-tooling advisories remain (vite/vitest
  chain); they need breaking upgrades and are not in the production bundle.
- **Human actions:**
  1. Run the acceptance checklist above.
  2. Commit WP0–WP6 together (one consistent commit), push, and confirm CI is
     green.
  3. Decide the license and visibility (D-005).
  4. Apply the suggested GitHub description and topics
     (`docs/release/v1.0.0.md`).
  5. After acceptance and green CI: tag `v1.0.0` and publish the release
     notes.
- **Optional housekeeping:** the restore test left the database
  `viop_demo_restore_<time>` in the demo cluster (harmless; drop it only if
  wanted), and `backups/` holds one demo dump (git-ignored).

---

## 14. Independent-audit recovery (2026-12-06)

Full record: [docs/audit_recovery_2026-12-06.md](docs/audit_recovery_2026-12-06.md)
(defects, QA investigation, capability matrix, multi-asset boundaries, dependency
audit). Everything below is **uncommitted** on top of `07c4885`.

**Starting baseline.** `07c4885` "Finalize VIOP Intelligence v1.0.0". Remote CI at
that commit: backend green (5,112 passed, 1 skipped), frontend red (Prettier on
`frontend/index.html`), Docker red (`APP_DB_PASSWORD` unset in compose validation).
An external (Codex) audit report was treated as evidence, not truth; each finding was
re-checked against the code.

**Fixed (all with regression tests, mutation-checked where marked in the record).**
P0 disposable-database guard for integration tests; EMA periods honoured end to end;
temporal RSI leak in `_facts`; off-grid simulated fills (admission of new inputs, no
new rules version, stored ledgers unchanged); replay delayed-retry idempotency
(`expected_version` now required); validation masking an unfinished sub-run; replay
position-open retry (500 / 409 / cap); stated parameter base never compared; shadow
fingerprint missing `required`; validation digest missing inputs; CI (Prettier,
compose validation). Zod 3 → 4.6.7.

**Verification (2026-12-06, local, Windows, Python 3.14.3 / Node 24.13.1).**

| Gate | Result |
| --- | --- |
| Backend pytest (disposable tmpfs PostgreSQL 17, marker authorised) | **5258 passed, 0 failed, 0 skipped** (two full runs) |
| ruff check / format --check | clean / 588 files formatted |
| mypy `--platform linux` and `win32` | no issues, 575 files each |
| import-linter | 53 contracts kept, 0 broken (run via `python -m importlinter.cli`; the venv's `lint-imports.exe` launcher is stale, points at a moved path and exits 1 silently) |
| Frontend: prettier `format:check`, tsc, eslint, vitest, build | clean; **542 tests passed** |
| Docker | both stacks rebuilt and healthy; no migration |
| API walkthrough (demo + normal) | 19/19 |
| Headless-Chromium smoke (3 viewports) | 16/16 |
| `pip-audit requirements.lock` | no known vulnerabilities |
| `npm audit --omit=dev` | 0 vulnerabilities (6 dev-tooling findings remain: vite/vitest chain) |

One transient failure, `test_live_api.py::TestAnalysis::test_confirmed_analysis_is_historical_reused_and_trades_nothing`, occurred once while another job was
loading the machine; it passed alone and in both full runs. Cause not identified; watch for it.

**Not verified.** Remote CI on these changes (nothing is committed). The Linux
`mypy`/pytest on a Linux runner. The remote CI's single skip is
`test_windows_gets_a_selector_policy` (skips off Windows by design); on Windows nothing skips.

**API contract change.** `POST /api/replay/sessions/{id}/advance` requires
`expected_version`. New refusal codes: `EXPECTED_VERSION_REQUIRED`,
`IDEMPOTENCY_CONFLICT` (advance), `SLIPPAGE_OFF_GRID`, `BAR_OFF_GRID`,
`SUB_RUN_NOT_COMPLETED`, `PARAMETER_BASE_MISMATCH`. No migration. No existing database was
modified; the throwaway test database (tmpfs, 127.0.0.1:55432) was the only target of
destructive tests.

**Human actions needed.**
1. Review, then commit (one commit; suggested message in the final report) and push; confirm remote CI.
2. To run integration tests on your own local `viop_test`, authorise it once on purpose:
   `.\scripts\viop.ps1 test` (does this) or `python -m tests.db_safety authorize`.
   Until then those tests **fail closed** by design. It has not been done for you.
3. Decide on the remaining dev-tooling advisories (vite 8 / vitest 5 upgrades).

**Resume point.** Superseded by §15.

---

## 15. Independent final technical acceptance (2026-12-07)

Full record: [docs/audit_recovery_2026-12-06.md §8](docs/audit_recovery_2026-12-06.md).
Still **uncommitted**, on top of `07c4885` together with §14.

**Corrected in this pass (each with discriminating, mutation-checked tests).**
- **G1 direct `alembic downgrade` guard.** `backend/alembic/env.py` refuses any
  downgrade step inside the migration transaction unless the database carries the
  disposable-test marker or `VIOP_ALLOW_DOWNGRADE=<its name>` is set deliberately.
- **B3 future data quality changed past decisions.** Readings use the longest clean
  prefix; earlier decisions are now independent of later defects. O(1–2) assessments.
- **B2 AI context timestamp.** The synthesis context carries the response's own
  `analysis_as_of` (coverage end). Phase 8 baseline untouched; the moved
  `synthesis.context_digest` values are exact-value entries in
  `phase8_corrections.json`, proven to be the only change.
- **H1 historical results.** Runner `backtest-runner/v2`; validation digest includes the
  runner; a run's runner is derived from its fingerprint at read time
  (`runner_version`, `current_runner` on the run API; the Backtest screen labels an
  earlier-runner run). No migration; no stored row changed.
- **T1** broad `pytest.raises(Exception)` replaced by exact types where they guard
  money or append-only guarantees.

**Re-verified, no change needed.** P0 guard paths; P1-a…d; D1; D2/D3; A1–A3 (A3's
"default digest unchanged" is superseded on purpose by H1); CI Prettier and compose
gates; Zod 4 runtime behaviour; replay idempotency suites; paper admission on every
new execution path (rebuilds use the original engine; demo ledgers all on grid,
normal has no positions).

**Gates (local, Windows).**

| Gate | Result |
| --- | --- |
| Backend pytest on a throwaway marked PostgreSQL (127.0.0.1:55433) | **5281 passed, 0 failed, 0 skipped** |
| ruff check / format | clean / 591 files |
| mypy linux / win32 | no issues, 578 files each |
| import-linter | 53 kept, 0 broken |
| Phase 8 goldens | 192 passed; baseline file unmodified |
| Frontend `npm ci`, prettier, tsc, eslint, vitest, build | all clean; **545 tests** |
| Compose config, both stacks, CI env without `.env` | valid; refuses without secrets |
| Images | both stacks rebuilt; all 6 services healthy; volumes preserved |
| Migrations | `viop` and `viop_demo` at head `0010_strategy_validation`; none added |
| Runtime roles | `viop_app`/`viop_demo_app`: no superuser/CREATE/ownership, no `alembic_version` write |
| Isolation | demo backend resolves only its own DB; normal DB unreachable from it |
| Walkthrough / browser smoke | 19/19 / 16/16 (on the final build) |
| `npm audit --omit=dev` / `pip-audit` | 0 / no known vulnerabilities |

**Not verified.** Remote CI (nothing committed). Linux-runner execution.

**Residual risks.** Six dev-only advisories (vite 5 / vitest 2 chain) with no
compatible fix; they reach developers running `npm run dev`, not the shipped nginx
image, and localhost binding does not remove that. The walkthrough appended new
synthetic records to the demo database (by design). No real-market profitability
is demonstrated; Vision/Synthesis remain unverified against a real API.

**Human actions.** Review; commit and push; confirm remote CI; decide on the
vite 8 / vitest 5 upgrade as a separate change; the §13 actions still apply.

**Resume point.** Human review of this change set only. Do not start a new work package.

## 16. Professional frontend & bilingual product (2026-12-09) — awaiting human acceptance

Workstream: "Final product experience engineering". **Nothing is staged, committed,
tagged or released.** Decision D-007 (§2) records the bilingual rules.

**Delivered**

- **Bilingual EN/TR interface (English default).**
  - Typed per-namespace dictionaries (`frontend/src/i18n/`).
  - Key and parameter parity enforced by the types and tests.
  - The choice persists (`viop.locale`); `<html lang>` and the document title are localized.
  - A Turkish leftover-English render test for every screen.
- **Backend prose is localized by stable codes**, by the Why engine's Turkish
  rendering (`AnalysisResponse.translations.tr`, additive, built after ids and
  digests), or by exact whole-sentence entries (`serverText.ts`). Untranslated
  server prose is shown in English with `lang="en"`.
- **Locale-aware display** (`display-format/v2`, string-exact, no currency
  inferred), and explicit decimal-comma input parsing.
- **Errors are localized** from code, then code family, then HTTP status. The
  server text appears only under technical details.
- **Runtime-aware capability model** (`presentCapabilities`) with seven states
  that fail closed when the deployment is unknown. Forms that cannot run on the
  normal stack are replaced by plain-language explanations.
- **Research Overview** with real data widgets and a 6-step guided demo workflow.
  Market Analysis, Paper, Performance & Journal, Replay, Backtesting, Validation,
  Live, Shadow and Data Sources were reworked: jargon removed, Pro technical
  details collapsed, paging, readable parameters.
- **Candlestick chart** (custom SVG, no new dependency): undistorted geometry,
  price and time axes, a volume pane, and a keyboard/mouse crosshair with an exact
  OHLCV readout. Axis tick labels are scale values, not server prices.
- **Phone navigation** folds into a menu that names the current screen.
- **Accessibility:** a localized file picker in place of the native English
  control, a skip link, one h2 per screen, and AA contrast fixes for text.
- **Live Simulation and Shadow Mode are enabled in the demo only**
  (`docker-compose.demo.yml`). The normal stack stays DISABLED.

**Verification (2026-12-09, local)**

| Gate | Result |
|---|---|
| Frontend vitest | 671/671 (34 files) |
| tsc / eslint / prettier | clean / clean (0 warnings) / clean |
| Backend pytest (throwaway tmpfs PostgreSQL) | 5290/5290 (after registering `translations` as an additive parity key) |
| ruff / format / mypy linux+win32 / import-linter | clean / clean / clean / 53 kept |
| API walkthrough | 19/19 |
| Browser smoke (incl. bilingual, 6 widths) | 22/22 |
| npm audit --omit=dev | 0 |
| Dependencies | unchanged (package.json, lock, pyproject, requirements.lock) |
| Bundle | 843.7 kB JS (246.8 kB gzip), up from 619.9 kB (177.7 kB gzip) |

Screenshots: `docs/screenshots/en/`, `docs/screenshots/tr/`, plus the portfolio set.

**Known limitations**

- Domain reasoning prose, strategy descriptions, stored free text and AI output
  stay English (marked).
- Pro-mode technical lines stay English.
- Date inputs use the browser's own format.
- The demo seed's uniform breakeven results and the normal database's
  test-leftover datasets were left untouched on purpose.
- pip-audit was not re-run (not installed; backend dependencies unchanged).
- The six dev-only advisories (vite 5 / vitest 2) remain.

**Resume point.** Human review of this change set only. Do not start Phase 16.

## 17. Frontend quality closure (2026-12-09) — awaiting human visual acceptance

Workstream: "Final frontend quality closure — localization, charting,
performance & visual acceptance". Builds on §16. **Nothing is staged,
committed, tagged or released.** No migration, no new dependency, no paid AI
call, no change to stored results.

**Localization**

- Server prose is rendered in Turkish by a closed catalogue of whole-sentence
  shapes, each with a stable id (`frontend/src/i18n/serverTemplates.ts`).
  - Slots are typed: numbers (decimal comma only), timeframes, timestamps,
    identifiers and closed word sets. Identifiers stay verbatim.
  - A run of sentences, or of clauses joined by "; ", renders only if every
    part is catalogued.
  - There is no fragment matching. The one normalisation is a whole sentence
    whose first letter a screen raised for display.
  - Unknown prose stays English with `lang="en"`.
- The corpus is 911 sentences collected from the demo API
  (`frontend/scripts/collect-server-prose.py`); every one renders.
- The browser smoke test counts English left on the Turkish screens: 0.
- **Narrative language.** The client sends `Accept-Language`, and
  `app/api/language.py` passes it as the synthesis locale. The request body is
  identical in both languages; a test with a mocked transport proves the prompt
  differs only in the language word and the digests are unchanged. No real AI
  call was made.
- **Date inputs.** The native picker draws in the browser's language, so each
  date input restates the chosen value in the app language and UTC (`DateEcho`).

**Charts** (custom SVG, decision kept; see the `CandlestickChart` doc comment)

- **Analysis chart:**
  - zoom, pan and show-all controls; keyboard `+ - PageUp PageDown 0`; drag;
  - RSI and MACD panes from the additive `ChartSeriesResponse.oscillators`;
  - indicator toggles;
  - the user's planned entry and stop lines (none when risk is INVALID);
  - labels never crossed by lines.
- **Replay chart:** open-position entry, stop and target lines.
- **Result curve** (Performance, Backtesting, Replay): cumulative, per-trade
  bars and drawdown from the additive `TimelinePointResponse.drawdown`.
- **Validation:** scorecard strip, segment and walk-forward bars, sample
  gauge, cost and parameter bars, Monte Carlo quantile bands.
- Every value shown is the payload's own string. Pixel positions are the only
  browser arithmetic.
- There is no price chart for backtest runs (no candle projection exists).

**Demo presentation.** "Load SYNTH-IDX / SYNTH-FX sample" (demo only) fills the
analysis form from `demo/datasets`. The datasets are served read-only at
`/demo-data/` by the demo compose only, under a strict CSP; the normal stack
returns 404. The sample never submits. The guided step points to it.

**Verification (2026-12-09, local)**

| Gate | Result |
|---|---|
| Frontend vitest | 709/709 (39 files) |
| tsc / eslint / prettier | clean / clean / clean |
| Frontend build | entry 509.2 kB (156.2 kB gzip); Turkish chunk 149.6 kB (52.2 kB gzip, lazy) |
| Load (median of 5, demo, cache off) | initial JS 153.0 kB in 1 request; FCP 136 ms; DCL 88 ms; ready 166 ms; to Backtesting 11 ms; to Turkish 113 ms cold |
| Backend pytest (throwaway tmpfs PostgreSQL :55433) | 5311/5311 |
| ruff / format / mypy linux + win32 | clean / clean / clean / clean |
| import-linter | 53 kept, 0 broken (via the venv Python; the venv's pip-generated `.exe` launchers exit silently on this machine) |
| Golden (multi_asset) | 192 passed, baseline unchanged |
| API walkthrough | 19/19 |
| Browser smoke (bilingual, charts, EN/TR payload identity, sample) | 30/30 |
| axe-core 4.14.1 (isolated, scratchpad; 22 page states, EN+TR, WCAG 2.1 AA) | 0 violations after fixes (was: 16 nodes label-content-name-mismatch) |
| Keyboard-only checks | 11/11 |
| Text contrast tokens | all AA; the accent is used only for borders, and white on accent is 4.90:1 |
| npm audit --omit=dev | 0 (the six dev-only advisories remain; fixing them needs the excluded Vite/Vitest major) |
| Compose config (normal, demo) | valid |
| git diff --check | clean |

Screenshots: `docs/screenshots/en/`, `docs/screenshots/tr/`, the portfolio set,
and the index `docs/screenshots/VISUAL_ACCEPTANCE.md`.

**Known limitations**

- Backtest trade amounts are shown exactly as stored, including long trailing
  zeros (`-60.000000000000000`). Only chart axis labels trim trailing zeros,
  which is lossless.
- The P&L payloads carry no currency attribute, so the charts plot the
  ledger's numbers as-is (no currency is inferred).
- The Vision adapter ignores the screenshot `locale`, so vision output stays
  English.
- Coverage was not measured: no coverage provider is installed, and CI does
  not run one.
- The demo journal's uniform breakeven results make its performance curve
  flat; this is shown as-is.

**Resume point.** Human visual acceptance of §16–§17 only. Do not start Phase 16.
