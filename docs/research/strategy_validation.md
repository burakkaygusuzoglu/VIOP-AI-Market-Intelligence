# Strategy validation — research workstream

**Status: PART 1 AND PART 2 IMPLEMENTED — research instruments, not
results.** A research workstream parallel to the phased plan. It is **not
Phase 16**. It proves nothing about profitability: it builds the instruments
that could, later, show whether the strategy architecture has robust
out-of-sample value — or that it does not. Committed in `0b4b3f1`; CI-green
from `2a16248` onward. In the final roadmap (`PROJECT_STATE.md`), these
instruments are demonstrated only inside the isolated Research Demo (WP1), on
disclosed synthetic data.

Baseline: HEAD `bcf60e6` "Add Phase 15 provider-independent sourcing
foundation", no licensed provider connected. Part 2 adds migration
`0010_strategy_validation`.

**In production every validation is refused `PRODUCT_METADATA_UNAVAILABLE`**,
because no verified contract metadata is composed. Every result quoted in
tests uses the disclosed TEST_FIXTURE contract and synthetic data; none of
them is evidence about any real strategy or market.

---

## 1. Why this exists

A backtest that looks good answers "did this rule, on this data, under these
assumptions, end up ahead?" It does not answer whether that would happen
again. The questions this workstream is built to answer are: positive
expectancy at all; stability outside the development period; survival under
worse costs; survival across market regimes; survival under small parameter
changes; dependence on a few trades; drawdown and losing streaks; whether the
sample can carry any of these statements; whether Backtest and Shadow tell the
same story; and whether we are quietly choosing the best historical result.

## 2. What the system actually has (audit)

| Area | What exists | Where |
| --- | --- | --- |
| Strategy | One reference rule, `ema-crossover-atr` 1.0.0: EMA crossover, ATR stop/target, optional ADX floor. Explicit settings, no fitted state, no optimiser. | `domain/backtest/strategies/ema_crossover.py` |
| Execution | Phase 12 runner → Phase 9 paper engine (fills) → Phase 3 risk engine (sizing/veto). Requires verified contract metadata. | `application/backtest/service.py` |
| Costs | `SlippagePolicy` (ZERO or FIXED_POINTS on the tick grid), `FeePolicy` (NOT_MODELLED or USER_DEFINED_PER_UNIT) | `domain/paper/rules.py` |
| Metrics | Win rate, average win/loss, profit factor, expectancy, absolute max drawdown, streaks, gross/net basis choice; deliberately unavailable: % drawdown, R, MAE/MFE, Sharpe, Sortino, annualised return | `domain/performance/engine.py` |
| Regime | `MarketRegime` (11 states) from a documented classifier | `domain/structure/regime.py` |
| Shadow | Decisions with optional regime evidence; level-touch outcomes, never fills | `domain/shadow/` |

**Production state:** no verified contract metadata is composed, so every
production backtest — and therefore every production validation — is refused
`PRODUCT_METADATA_UNAVAILABLE`. Nothing prices a trade without verified
metadata. All results in tests use the disclosed TEST_FIXTURE contract.

## 3. Metric authority

Reused unchanged from Phase 10: win rate, average win, average loss, profit
factor, expectancy, curve, absolute max drawdown, streaks, basis choice,
unavailable-by-design reasons.

**Corrected in Phase 10's authority:** the realized curve's drawdown peak used
to start at the *first trade's* cumulative result, so a single losing trade
showed **no** drawdown and a run that only lost showed less than it lost. The
curve now starts at zero, before the first trade. Golden sequences in Phase 10
are unchanged; one Phase 12 parity test that pinned the old value for a
single −30 trade now expects 30 (its intent, run isolation, is unchanged).

Added (`domain/validation/metrics.py`), each with its formula and undefined
case documented in the module: loss rate, payoff ratio, total result,
best/worst trade, drawdown profile (longest underwater stretch in trades and
market time, deepest drawdown recovered or not, recovery time), losing-streak
distribution, time in market (over a stated window), worst rolling k-trade
sum (for an explicit k).

Not computed, by design and with reasons: percentage drawdown, Sharpe,
Sortino, Calmar, CAGR, annualised return (no capital base or return series),
R multiples (no unambiguous initial-risk amount), MAE/MFE (no intrabar path).
Exposure as capital at risk and turnover are not computed for the same reason;
**time in market** is the defined substitute.

## 4. What counts as evidence

* Results produced by the existing engines over stored datasets, with full
  provenance (dataset, instrument, range, strategy/version/parameters, cost
  and risk assumptions, partition boundaries, every run's configuration
  fingerprint, evaluation time, rules versions).
* Out-of-sample (holdout) results evaluated **once** with a configuration
  fixed beforehand.
* Walk-forward windows read individually, bad windows included.
* Statements carrying their sample size and sufficiency label.

## 5. What does not count

* In-sample results alone; the best of several variants; a result from a
  holdout that informed any choice.
* A win rate or expectancy from an `INSUFFICIENT_SAMPLE`.
* Any Shadow "result": a level touch is not a fill.
* Any number produced without verified contract metadata (none can be).
* A scorecard status read as a forecast or as permission to trade.

## 6. Partitions and the sealed holdout

`DEVELOPMENT` (in-sample) → optional `VALIDATION` → `HOLDOUT` (out-of-sample),
chronological and disjoint. A trade belongs to a partition only if it was
decided **and** closed inside it; a trade crossing a boundary is counted as
`straddling`, in neither. Cost and parameter diagnostics take a
`SelectionSample`, which refuses (raises) any trade touching the holdout. The
service runs the holdout last, with the request's base configuration; nothing
between steps selects anything. A walk-forward configuration reaching the
holdout is refused before any run.

## 7. Walk-forward

Explicit `start`, `end`, `development`, `evaluation`, `step` lengths and
`anchored`; no defaults. Evaluation windows may not overlap; at most 60
windows. Each window's development and evaluation are separate backtest runs;
a trade outside its window is excluded and counted. The report keeps every
window, counts positive / non-positive / insufficient windows, names the
worst, and adds a pooled out-of-sample view without replacing the windows.
The reference strategy has no fitted state, so development windows are
reported for comparison only.

## 8. Cost and slippage sensitivity

Each scenario is an explicit `SimulationPolicy` (slippage points on the tick
grid, a stated fee per unit) re-run by the existing engine over development.
The comparison reports the expectancy change and whether a positive baseline
stays positive. No fee or contract value is invented; with fees modelled the
basis is net and says so.

## 9. Parameter sensitivity, not optimisation

At most four of the reference strategy's rule parameters
(`fast_period`, `slow_period`, `atr_stop_multiple`, `atr_target_multiple`,
`adx_minimum`), each with exactly one stated lower and upper neighbour,
varied one at a time over development only. Quantity and direction
eligibility are not perturbable. An illegal neighbour is refused, not
adjusted. The report keeps specification order, has no "best" field, and
answers only: does a neighbour reverse the sign of expectancy, and how far
does it move it.

## 10. Concentration, drawdown, streaks

Top-n winners' share of gross winnings and the total with them set aside —
computed on a copy; runs are never altered. Drawdown and loss-sequence
analysis is descriptive and vetoes nothing.

## 11. Regime analysis

Grouped by the existing `MarketRegime` values; untagged trades are
`UNTAGGED`, so slices always add up to the total. A slice below the group
minimum is marked insufficient. A result is *concentrated* when one regime
holds ≥ 80% of a positive total with < 25% of the trades (stated research
conventions).

**Decision-time regimes (Part 2).** Each entry decision of a development or
holdout run is classified by the existing analysis orchestrator from the
candles of one timeframe whose coverage ended at or before the decision
(default `1D`, the analysis REGIME role; a request may name another timeframe
the dataset holds, and the choice is recorded). The evidence - regime or the
reason it is unknown, `inputs_through`, candle count, timeframe, rules
version - is appended to `backtest_decision_regimes`, where a CHECK refuses
`inputs_through > decided_at` and a trigger refuses edits. Re-tagging reads
what was written; a later classification cannot rewrite a published regime.
If the dataset lacks the timeframe, every trade stays `UNTAGGED` and the
result says why (`REGIME_EVIDENCE_UNAVAILABLE`); naming a missing timeframe
explicitly is refused (`REGIME_TIMEFRAME_UNAVAILABLE`).

Verified against an independent oracle: the analysis run directly over the
fixture's own hourly prefix gives the stored regime, and two datasets that
differ only after a decision give it the same regime. (That oracle caught a
real defect during Part 2: the candle reader reversed an already
chronological series, so every decision had read as unclassifiable.)

## 12. Sample sufficiency

Research conventions, not guarantees: < 30 trades `INSUFFICIENT_SAMPLE`,
30–99 `LIMITED`, ≥ 100 `ADEQUATE`; slices need 20. Intervals are given only
above the minimum, each with its assumption on the label: a Wilson score
interval for the win rate and a normal-approximation interval for the
expectancy, both assuming independent, identically distributed trades — which
market trades rarely are.

## 13. Monte Carlo (Part 2)

`domain/validation/monte_carlo.py`. Over the holdout's completed results
only: `RESHUFFLE` (permutation; the total is invariant, so no total
distribution is reported) or `BOOTSTRAP` (resampling with replacement). One
local `random.Random(seed)` - the only randomness in the workstream, pinned
by a test - with 100 to 10,000 simulations; seed, method and count are in the
result and in its digest, so the same request reproduces it exactly. Reported:
percentiles (5/25/50/75/95), the adverse extreme and mean of maximum drawdown
and longest losing streak, and the share of simulations at or below the
observed drawdown. There is no "best simulation" field. Zero or one trade
simulates nothing; a small sample is simulated but carries its sufficiency
label, and the screen says it is description, not evidence. The fixed
statement on every result: it assumes exchangeable trades, which real markets
often violate.

## 14. Backtest versus Shadow

Part 2 reads the comparison from a **persisted** shadow run (`shadow_run_id`)
through a read-only adapter. It is attempted only when the two sides share
the dataset, instrument, strategy id and version, parameters, driver and
market-time coverage; otherwise every mismatch is listed
(`DATASET_MISMATCH`, `CONFIGURATION_MISMATCH`, ...) and, where it can be known
in advance, no reference run is made. An unknown run is
`SHADOW_RUN_NOT_FOUND`. The journal is never written.

Compared only on what both observe: decisions per evaluated boundary, entry
proposals and their direction, recorded regimes, Shadow availability, and
Shadow level-touch developments (labelled as touches). There is no
realized-result comparison; the model carries a fixed statement saying why.
Superseded Shadow decisions count once, in their latest form.

## 15. Scorecard

Seven independent dimensions — PERFORMANCE, RISK, GENERALIZATION,
ROBUSTNESS, COST_SENSITIVITY, REGIME_STABILITY, SAMPLE_QUALITY — each
`STRONG`, `ACCEPTABLE`, `WEAK` or `INSUFFICIENT_EVIDENCE` with its reasons.
No composite score. The rules and every threshold are written out in
`domain/validation/scorecard.py` as research conventions, fixed before any
result was produced. Part 2 gives every status its rule text, thresholds,
evidence values and missing inputs.

**Corrected in Part 2:** ROBUSTNESS and COST_SENSITIVITY did not check the
development sample, so a 17-trade development could read `STRONG` on both.
They now require a sufficient development sample - the same rule PERFORMANCE
and RISK apply to the holdout - and are `INSUFFICIENT_EVIDENCE` otherwise,
with any warning seen on the small sample kept among the reasons. Nothing had
been published under the old rule; the rules version stays
`strategy-validation/v1`.

## 16. Persistence and API

Every segment remains an ordinary, persisted backtest run with its
configuration fingerprint and a deterministic attempt key.

Part 2 adds migration `0010_strategy_validation` (forward only, after
`0009_fact_verification`) with two append-only tables:
`backtest_decision_regimes` (§11) and `validation_results`, one immutable
JSON document per validation key. The document is a summary of outcomes the
Phase 9 ledger already holds - no price, fill, quantity or money of its own.

Read-only API under `/api/validation`:

* `GET /capability` - whether a validation can be computed here (production:
  no, `PRODUCT_METADATA_UNAVAILABLE`), the fixed sample policy and limits.
* `POST /runs` with an `Idempotency-Key` (16-40 chars) - compute and publish
  once: `201`; the same key and body again: `200` with the stored document,
  nothing re-run; the same key with a different body: `409`; malformed or
  refused (including the metadata refusal): `422`; store unreachable: `503`.
  The body cannot carry thresholds, scorecard rules, code or unknown fields;
  only the registered reference strategy is accepted.
* `GET /runs` (paged) and `GET /runs/{VR-...}` - the published document,
  unchanged.

The "Strategy Validation" screen reads those documents (§15 statuses, the
seven sections, Beginner and Pro). It cannot create one.

## 17. Boundaries (import contracts, 51 kept)

* The validation domain cannot reach paper, risk, sourcing, live, replay,
  storage, the web layer or a provider.
* The orchestration can call the backtest runner and read outcomes; it cannot
  reach the paper, shadow, replay, live or sourcing services, the paper
  engine module, adapters or network/storage libraries.
* Nothing that trades, decides, streams or observes depends on validation.
  Part 2 narrowed this contract to let the validation API and the composition
  root reach the service, and added one for the API: it cannot reach
  adapters, paper, shadow, sourcing or the operator command.

## 18. Remaining limitations

1. **No real validation can run here.** It needs verified contract metadata
   for production pricing (a licensed source, Phase 15) and a dataset large
   enough that the holdout is not `INSUFFICIENT_SAMPLE`.
2. One reference strategy. Nothing here ranks or selects strategies.
3. Intervals and Monte Carlo assume independent, exchangeable trades; both
   say so on their labels, and a lag-1 autocorrelation or heavy-tail caveat
   is added when the sample shows it.
4. In the Shadow comparison only Shadow's recorded regimes appear in the
   tallies; the backtest's decision-time regimes are in the regime section.
5. The screen does not create validations: a research plan is stated through
   the API, deliberately, so the browser never chooses partitions or variants.
