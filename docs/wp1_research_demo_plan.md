# WP1 — Isolated Research Demo: design, acceptance criteria and implementation plan

**Status: IMPLEMENTED in WP1 (2026-12-04), awaiting human review.** Sections
1–12 are the design as approved during WP0. Section 13 records what was
actually built and every deviation from that design. Decision record:
`PROJECT_STATE.md` D-003.

Baseline: `main` @ `43f57ac`. File and line references below were checked
against that commit.

---

## 1. Problem

The normal composition has no product resolver (`backend/app/main.py:139`), and
`get_contract_metadata()` returns `None` (`backend/app/api/routes/analysis.py:90`).
This is correct and honest, because no verified VİOP contract metadata exists.
The consequences:

- Risk sizing, Paper Trading, Performance on new positions, Backtesting and
  Strategy Validation refuse every request with
  `PRODUCT_METADATA_UNAVAILABLE`.
- None of these modules can be shown working end to end.

The Research Demo makes these modules demonstrable on **disclosed synthetic
data** without weakening the normal application.

## 2. Design constraint: the trust gate

The engines release a financial fact only when its status is
`VERIFIED_CURRENT_FACT`:

- `VerifiedValue.require_authoritative`, in
  `backend/app/domain/common/verification.py:60`
- `is_authoritative` checks on the calculation path: `domain/risk/pnl.py`,
  `whatif.py`, `sizing.py`, `margin.py`, `domain/paper/engine.py`,
  `domain/futures/policy.py`, `validation.py`, `application/backtest/service.py`
  and the analysis orchestrator

Today's tests pass this gate by building fixture contracts marked
`VERIFIED_CURRENT_FACT` (`backend/tests/factories_futures.py`). That is
acceptable inside a test, but would be a false label in a demonstration. Two
options were considered and rejected:

- **(B) Label demo metadata `VERIFIED_CURRENT_FACT`.** Rejected: it falsifies
  provenance, and the demo must use `TEST_FIXTURE` metadata.
- **(C) Use operator-verified real specifications** (master spec §118), entered
  by the student from official Borsa İstanbul documents. Not chosen as the demo
  mechanism, because the facts go stale and the demo is meant to be synthetic.
  It stays available as a separate, later option.

**Proposed design (A): an explicit, composition-scoped trust policy.**

- A stdlib-only domain value `TrustPolicy` lists the statuses it admits:
  - `PRODUCTION_TRUST` = {`VERIFIED_CURRENT_FACT`}. This is the default
    everywhere.
  - `RESEARCH_DEMO_TRUST` = {`VERIFIED_CURRENT_FACT`, `TEST_FIXTURE`}.
    `UNVERIFIED`, `DEVELOPMENT_DEFAULT` and `MOCK_DATA` stay refused.
- The policy travels **with the product**:
  - `FuturesProductPolicy` is constructed with a trust policy by the resolver
    built in the composition root.
  - The calculation-path gates ask the product's policy instead of calling
    `is_authoritative` directly.
  - No route or use case can choose the policy.
- `require_authoritative()` keeps its current meaning and default behaviour.
  Gates outside the demo path, in `domain/sourcing/*`, are not changed.
- Arithmetic does not change. The only difference between the two policies is
  which statuses reach a formula. Provenance does not change either: every fact
  keeps its `TEST_FIXTURE` status, and `FuturesSnapshotCodec` already freezes
  each fact's status into paper and backtest records.

This is the one change in WP1 that touches safety-critical code. It therefore
needs explicit approval at the start of WP1 (decision WP1-D1). It is also
covered by the regression tests in §8.

## 3. Isolation model

| Boundary | Normal application | Research Demo |
| --- | --- | --- |
| Compose project | `viop-ai` (`docker-compose.yml`) | `viop-ai-demo` (new `docker-compose.demo.yml`) using the same images |
| Database | `viop`, volume `postgres_data` | `viop_demo`, its own volume. Postgres port not published to the host. |
| Host ports (loopback only) | 5173 / 8000 / 5432 | e.g. 5174 / 8001; postgres unpublished |
| Setting | `RESEARCH_DEMO_ENABLED=false` (default) | `RESEARCH_DEMO_ENABLED=true` |
| Product resolver | `None` (unchanged) | `FuturesProductResolver(ManualContractMetadataProvider(demo contracts))` with `RESEARCH_DEMO_TRUST` |
| Contract metadata | `None` (unchanged) | The same demo provider, injected through the existing `get_contract_metadata` dependency seam |

Because the two compose projects are separate, they have separate networks,
containers and volumes. Both stacks can run at the same time. Removing the demo
volume (`down -v`) cannot touch the normal one.

**Fail-closed rules**, checked by a `Settings` validator and at startup. Every
violation stops the process with a named error rather than degrading:

1. Demo enabled while `APP_ENV=production`: refuse.
2. Demo enabled while the database name is not `viop_demo`: refuse.
3. Demo disabled while the database name is `viop_demo`: refuse. This stops the
   normal application from running against demo data.
4. Demo enabled while any demo contract is not `TEST_FIXTURE`: refuse. This
   stops a real or mislabelled fact from entering through the demo path.

**Code isolation.** The demo contract fixtures and the dataset seeder live in
one adapter package, `app/adapters/demo/`. A new import-linter contract allows
only the composition root (`app/main.py`, `app/api/dependencies.py`) to import
that package. A unit test asserts that with the flag off, the resolver and
contract provider are `None` and no demo contract object exists.

## 4. Synthetic datasets

- A deterministic generator, `backend/scripts/generate_demo_datasets.py`:
  - uses the stdlib only (seeded `random.Random` and `Decimal`)
  - writes CSV in the format the existing dataset import already accepts
  - adds no new dependency
- **Content.** Two clearly synthetic symbols, named so that they cannot be
  mistaken for a real VİOP ticker (for example `SYNTH-IDX`, `SYNTH-FX`). The
  data has 5-minute bars, aggregated to higher timeframes by the existing
  engine, and alternating trend, range and volatility-shock segments. This lets
  regime, NO TRADE, walk-forward and holdout all have something to show.
- **Size.** Chosen to reach the existing sample-sufficiency thresholds in
  `app/domain/validation`, and to stay inside the resource limits in §6.
  Thresholds are **not** lowered for the demo. Where the sample is still too
  small, the scorecard showing `INSUFFICIENT_EVIDENCE` is a correct demo
  result.
- **Loading.** Data is loaded through the existing upload and import API, so
  the normal validation and data-quality engine checks it. No direct SQL is
  used.
- **Determinism.** The same seed produces byte-identical files. The dataset
  hash is recorded in the demo README section.
- **Reuse.** The existing E2E fixture datasets (1–3 days) may be reused for
  short Replay and Analysis demonstrations, but they are too short for
  validation.

## 5. Contract metadata fixture handling

- The demo contracts are built in `app/adapters/demo/contracts.py`, following
  the pattern of `tests/factories_futures.py`. Every fact is labelled as
  follows:
  - status: `TEST_FIXTURE`
  - source: `"RESEARCH_DEMO synthetic fixture - not an exchange specification"`
  - note: why the value was chosen
- Values are round, obviously synthetic numbers: multiplier, tick size, tick
  value, margin and an expiry on the synthetic calendar. They are **not**
  copied from real VİOP specifications, so they cannot be mistaken for them.
- They are registered through `ManualContractMetadataProvider`, which validates
  invariants and never upgrades a status. The demo adds no new provider class.

## 6. Resource limits

Existing limits are kept:

- validation: `MAX_RUNS = 64`, `MAX_COST_SCENARIOS = 4` and `MAX_PARAMETERS`
- Monte Carlo: 100–10,000 simulations
- `MAX_SHADOW_ENTRIES`
- the 200-position limit

Before any demo endpoint can do heavy work, WP1 adds:

- **Concurrency:** one in-process `asyncio.Semaphore` per expensive capability
  (backtest run, validation run). A request that finds it busy gets
  `429 BUSY`. It is not queued.
- **Wall-clock bound:** a per-run timeout, after which the run is recorded as
  failed and not as partial success.
- **Input bounds:** a maximum dataset row count and upload size for demo
  imports. WP1 first verifies what the import path already enforces.

These limits apply in both compositions. No new service, queue or dependency is
added. The wider local threat model belongs to WP5.

## 7. Provenance and UI disclosure

- **Backend.** A read-only endpoint, `GET /api/deployment`, reports
  `{mode: "NORMAL" | "RESEARCH_DEMO", disclosure}`. It is set by the
  composition root and cannot be changed by a request. Results keep returning
  per-fact `TEST_FIXTURE` statuses, as they already do.
- **Frontend:**
  - When the mode is `RESEARCH_DEMO`, a banner that cannot be dismissed appears
    on every screen: "Research Demo — synthetic data and TEST_FIXTURE contract
    metadata. Not real market evidence."
  - Every risk, paper, performance, backtest and validation result card carries
    a `SYNTHETIC DEMO` badge.
  - The validation scorecard states that it is not evidence about any market.
- **Unchanged:** the safety scanner, the forbidden-claim rules and the
  "simulation" labels.

## 8. Regression tests (added in WP1)

1. **Normal composition is unchanged.** With the flag off:
   - the resolver is `None` and the contract metadata is `None`
   - every capability endpoint refuses with `PRODUCT_METADATA_UNAVAILABLE`
     exactly as today
   - the existing tests and golden baselines pass unmodified
2. **Fail-closed configuration.** Each of the four rules in §3 has a test,
   driven through `monkeypatch.setenv` (CLAUDE.md platform trap 2).
3. **Trust policy:**
   - `PRODUCTION_TRUST` refuses every status except `VERIFIED_CURRENT_FACT`.
     This is a parametrised test over all five statuses at every
     calculation-path gate.
   - `RESEARCH_DEMO_TRUST` admits only `VERIFIED_CURRENT_FACT` and
     `TEST_FIXTURE`.
4. **Calculation equivalence.** The same contract values under both policies
   give identical `Decimal` results. Only the statuses differ.
5. **Import boundary.** An import-linter contract for `app.adapters.demo`, plus
   a test that no demo object is constructed when the flag is off.
6. **Generator determinism:** the same seed gives the same file hash.
7. **Disclosure.** Vitest checks that the banner appears on every screen in
   demo mode and nowhere in normal mode, and that the badges appear on every
   affected result card.
8. **Limits:** a concurrent second run gets `429 BUSY`, and the timeout
   records a failure.
9. **Defect regression** (§9): off-grid gives `INVALID`, missing margin gives
   `UNDETERMINED`, and valid inputs give `ALLOWED` or `NOT_PERMITTED`.

## 9. Known defect fixed in WP1: INVALID shown as UNDETERMINED

**Where:** `backend/app/api/schemas/analysis_projection.py:553`.

**What goes wrong.** The projection reads `sizing.allowed_contracts is None` as
"the engine could not conclude" and reports `UNDETERMINED`. But
`SizingOutcome.INVALID` also has `allowed_contracts = None`. Examples are an
off-grid stop or entry (`domain/risk/sizing.py:327`), a wrong stop orientation
and a zero distance. As a result, a request the engine rejected is shown as
undetermined.

**Fix.**
- Branch on `sizing.outcome` explicitly before testing `allowed_contracts`.
- `INVALID` is reported as `INVALID`, with the engine's reason and the tick
  feasibility warning.
- Check the frontend Zod schema and the outcome display, and add `INVALID` if
  it is missing.
- The engine does not change.

## 10. Implementation order

Each step keeps every gate green before the next one starts.

1. Fix the §9 defect and add its regression tests. This is independent of the
   demo and lowest risk.
2. Add `TrustPolicy` and thread it through `FuturesProductPolicy` and the
   calculation-path gates, with production as the default. Run the full suite
   and the golden tests, and confirm no output changed (§8 items 3 and 4).
3. Add the `RESEARCH_DEMO_ENABLED` setting and the fail-closed rules (§8
   item 2).
4. Add the `app/adapters/demo/` contracts, the composition-root branch and the
   import-linter contract (§8 items 1 and 5).
5. Add the resource limits (§8 item 8).
6. Add the generator script and the demo dataset seeding (§8 item 6).
7. Add `docker-compose.demo.yml` and run both stacks side by side.
8. Add `GET /api/deployment`, the frontend banner and the badges (§8 item 7).
9. Run the end-to-end acceptance scenarios (§11) and write the WP1 report.

Expected change footprint:

- **Backend:** `domain/common/verification.py`, `domain/futures/policy.py`, the
  calculation-path gate modules listed in §2, `adapters/products/futures.py`,
  new `adapters/demo/`, `core/config.py`, `main.py`, `api/dependencies.py`, a
  small new route, `api/schemas/analysis_projection.py`, `pyproject.toml`
  (import-linter contract only), and the new script.
- **Frontend:** the deployment-mode query, the banner and badge components, the
  affected result cards and the schema update.
- **Infrastructure:** `docker-compose.demo.yml` and `.env.example` entries.
- **Not changed:** dependencies and the database schema. No migration is
  expected. If one turns out to be required, WP1 stops and asks.

## 11. End-to-end acceptance scenarios

| # | Scenario | Expected |
| --- | --- | --- |
| 1 | Start the normal stack | No banner. Paper, Backtest and Validation refuse with `PRODUCT_METADATA_UNAVAILABLE`, as today. |
| 2 | Start the demo stack alongside it | Both healthy on separate ports. Banner visible on every demo screen. Database contents are disjoint. |
| 3 | Analyse a synthetic dataset in the demo | Sizing returns a definite outcome. Every contract fact shows `TEST_FIXTURE`. |
| 4 | Enter an off-grid stop | Outcome `INVALID` with the engine's reason. It is not shown as `UNDETERMINED`. |
| 5 | Open and close a paper position, then view the journal and performance | Numbers come from the deterministic engines. Every card carries the demo badge. |
| 6 | Run a backtest | The run completes. Trades and performance are labelled synthetic. |
| 7 | Run strategy validation | Walk-forward, holdout, Monte Carlo, sensitivity and scorecard are shown. `INSUFFICIENT_EVIDENCE` appears wherever the sample is too small. |
| 8 | Start the demo backend against database `viop`, or the normal backend against `viop_demo` | Startup refused with a named error. |
| 9 | Request a validation above `MAX_RUNS`, or two concurrent runs | `RESOURCE_LIMIT`, or `429 BUSY`. |
| 10 | Tear down the demo with its volume | The normal stack and its data are unaffected. |

## 11a. WP1 acceptance criteria

WP1 is complete when all of the following hold:

- §8 tests 1–9 pass.
- Scenarios 1–10 have been run and their results recorded in the WP1 report.
- The backend, frontend, architecture and Docker gates are green locally and in
  CI.
- No synthetic fact or result appears in the normal composition.

## 12. Out of scope for WP1

- Real-market data and licensed providers.
- Operator-verified real specifications (option C).
- New screens beyond the banner and badges.
- Authentication.
- Cloud deployment (D-001).
- Phase 16.

## 13. As built (WP1) and deviations from the design

### Implemented as designed

* `TrustPolicy`, `PRODUCTION_TRUST` and `research_demo_trust()` live in
  `backend/app/domain/common/trust.py`.
* `FuturesContract.trust` defaults to production. `ProductPolicy.admits()` is
  used by every calculation-path gate, and `require_admitted()` replaces
  `require_authoritative()` in P&L and what-if.
* The gates moved are:
  - `contract.py`, including the `authoritative_*` readers
  - `futures/validation.py`: `contract_issues` and `contract_state`
  - `futures/policy.py`: the tick-grid check
  - `risk/sizing.py`, `risk/margin.py`, `risk/pnl.py`, `risk/whatif.py`
  - `paper/engine.py`
  - the three tick gates in `application/backtest/service.py`
  - the analysis orchestrator's sizing gate
* Deliberately **unchanged**:
  - `provenance_issues`, which still checks only claims of
    `VERIFIED_CURRENT_FACT`
  - every `domain/sourcing` gate
  - `ContractResponse.verified` and `contract_metadata_verified`, which still
    mean `VERIFIED_CURRENT_FACT`, so a demo contract always reports
    `verified: false`
* A separate compose project, its own database, volume and loopback ports, and
  no published database port.
* `GET /api/deployment`, the banner and the badges.
* The off-grid `INVALID` fix, branching on `sizing.outcome` (the frontend
  already modelled `INVALID`).

### Deviations, each deliberate

1. **No wall-clock timeout.** The work runs inside the request on the event
   loop and cannot be pre-empted. A timeout would therefore answer the client
   while the computation continued, which the WP1 instruction forbids. The
   work is bounded by the existing input limits instead: 2,500 boundaries and
   200 positions per run, 64 runs per validation, and 2,500 rows per
   timeframe. Slots are held until the computation actually ends.
2. **Limits also cover analysis.** That means `POST /api/analysis` and the
   replay analysis, with 2 slots, beside backtest runs (1) and validation runs
   (1). A refused request starts nothing, not even a store read.
3. **Separate database role.** The settings also require the role `viop_demo`
   in demo mode. This is stricter than the plan.
4. **Generator location.** It is `app/adapters/demo/datasets.py`, with a
   seeding CLI `python -m app.adapters.demo.seed`, rather than a host script.
   The demo therefore needs no Python on the host. The CLI refuses unless both
   its own settings and the target API say `RESEARCH_DEMO`. The generated files
   are shipped in `demo/datasets/` with hashes.
5. **Dataset size is bound by existing limits.** SYNTH-IDX has 2,400 1H bars
   plus 100 1D bars (100 days), the most that fits the 2,500-row replay limit.
   With the reference strategy this yields 29 backtest positions and only **12
   holdout trades**, so the demo validation's scorecard is
   `INSUFFICIENT_EVIDENCE`. Thresholds were not lowered, and the seed was not
   re-rolled to change this.
6. **Demo contracts carry no expiry and no tick value.** The demo-path
   engines do not use them. The analysis honestly reports `MISSING_EXPIRY`.
7. **Phase 8 golden baseline.** The baseline recorded the defect: `api/off_grid`
   had outcome `UNDETERMINED`. The baseline file is unchanged. A reviewed,
   one-entry table, `tests/unit/multi_asset/phase8_corrections.json`, maps the
   corrected value back before digesting, and a guard test limits it to sizing
   outcomes that the domain baseline itself recorded.
8. **Three pre-WP1 source guards were rewritten**
   (`tests/unit/backtest/test_metadata_trust.py`). Their old literal claims
   were "no provider is ever built" and "no setting exists". They now pin the
   single approved path in source and check it behaviourally: no environment
   without the flag composes anything, the flag is refused in production, only
   `adapters/demo/contracts.py` builds a provider, and `research_demo_enabled`
   is the only such setting.
9. **Capability wording.** The backtest and validation capability endpoints
   said "Verified contract metadata is composed" whenever a resolver existed.
   In the demo they now name `TEST_FIXTURE` metadata instead.
10. **Browser verification.** Both stacks' dashboards were rendered in a
    headless Chromium (the cached Playwright headless shell). The banner is
    present on the demo and absent on the normal stack, and each shows its own
    database. Interactive flows were verified through the API walkthrough
    (`backend/scripts/research_demo_walkthrough.py`) and Vitest. Committed
    browser automation is WP6, since there is no such dependency today.


### Combined workload and the single-worker assumption

Each container runs **one uvicorn worker, one event loop**, so the slots are
process-wide.

The most expensive work that can be admitted at the same moment:

- 2 analyses, which also covers replay analyses. Each is at most 4 timeframes ×
  2,500 rows.
- 1 backtest run: at most 2,500 boundaries and 200 positions.
- 1 strategy validation: at most 64 internal backtest runs of that size, plus
  at most 10,000 Monte Carlo resamples.

CPU-bound engine code runs on the event loop, so these interleave only at their
awaits and in practice largely serialise. The slots bound how much work can be
admitted, not how fast it runs.

No gated computation is offloaded to a thread. A slot is therefore released
only when its computation returns, raises or is cancelled together with it,
and a test pins this.

Two other kinds of route are not gated:

- **Cheap, bounded routes:** paper positions and observations (512 KiB), replay
  creation and steps, journal writes.
- **Opt-in routes:** live and shadow, which are off in both the demo and the
  default normal configuration and have their own session limits.

Running several workers or replicas would multiply every limit by their
number. That is acceptable for a local, single-user, loopback-bound
application and is recorded for WP5.

### Pre-commit review fixes (2026-12-04)

1. **Disclosure wording.** The banner said every price is invented. A user can
   upload any candles under a `SYNTH-*` name, and the demo cannot verify where
   they came from. The banner and limitations now say that uploaded data is
   still priced with the invented specifications and is not evidence. Trust is
   unaffected: in the normal application a `SYNTH-*` name grants nothing.
2. **`X-Deployment-Mode` header.** Every HTTP response, errors included, is
   stamped by a pure-ASGI middleware, so direct API clients also see the mode.
3. **Unconfirmed mode.** If `/api/deployment` fails or returns an invalid body,
   the banner says the mode is unconfirmed and every result badge reads
   `MODE UNCONFIRMED`. A result is never shown unmarked.
4. **`hide_input_in_errors`** on `Settings`. A refused configuration's printed
   error no longer echoes the raw input, which included the database password
   and was hidden only by pydantic's length truncation.
5. **`.gitattributes`** keeps `demo/datasets/**` LF on every checkout, so the
   published SHA-256 hashes match the files on Windows too.
6. **New negative tests:**
   - only the two composition-controlled modules set `trust=`
   - a forged trust key in a stored snapshot is ignored
   - request bodies reject trust fields
   - eleven spoofed status, source and symbol combinations fail closed
   - the mode header is present
   - a slot stays held for an awaited computation and is released only with it
