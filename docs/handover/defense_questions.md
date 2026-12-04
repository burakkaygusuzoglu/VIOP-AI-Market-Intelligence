# Technical defence: question bank

Short model answers. Each one points to the code, so you can answer from
understanding rather than memory.

## Architecture

1. **Why hexagonal architecture?**
   The financial engines must not depend on frameworks, databases or AI.
   Ports let adapters change (CSV, PostgreSQL, Claude) without touching the
   domain. It is enforced by 53 import-linter contracts
   (`backend/pyproject.toml`).
2. **What is the composition root and why only one?**
   `app/main.py` builds every adapter and decides the trust policy. One place
   decides what is real, so no route can secretly wire something else.
3. **How do live, replay, backtest and shadow share one engine?**
   They call the same domain functions; only the candle source differs.

## Financial correctness

4. **Why `Decimal` and not float?**
   Binary floats cannot represent 0.1 exactly. Tick rounding and P&L must be
   exact and reproducible.
5. **Why refuse instead of using a default multiplier?**
   A wrong multiplier produces a convincing but false position size. Refusal
   (`PRODUCT_METADATA_UNAVAILABLE`) is the honest output.
6. **What is the difference between INVALID and UNDETERMINED?**
   INVALID means the request itself is unusable (off-grid level, wrong stop
   side). UNDETERMINED means the engine ran but a constraint is unknown
   (missing margin).
7. **How do you prevent look-ahead bias?**
   Evidence is dated when it became knowable; replay and backtests read only
   candles closed by the decision time. Tests check causality.

## Research Demo and trust

8. **Isn't the demo "fake data"?**
   Yes, and it is disclosed on every screen. It shows that the pipeline works,
   not that a strategy does.
9. **How can demo trust never leak into the normal application?**
   Several independent guards:
   - production trust is the default
   - only the composition root can build the demo policy, and only when
     settings allow it, which they never do in production or against the
     normal database
   - the policy is never stored with data
   - an import contract keeps the demo fixtures reachable only from the root
10. **What if someone uploads real data named SYNTH-IDX?**
    It is priced with invented specifications and disclosed as not evidence.
    In the normal application the name grants nothing.

## Research methodology

11. **Why is the validation result "insufficient"?**
    Twelve holdout trades is below the 30-trade rule. Lowering the threshold
    or re-rolling the data would manufacture a result.
12. **What does Monte Carlo add?**
    It resamples the trade order to show the range of drawdowns the same
    trades could have produced. It reports no "best run".
13. **Why walk-forward?**
    It tests repeatedly on data the configuration never saw, which approximates
    out-of-sample behaviour.

## AI

14. **What exactly does the AI do?**
    It explains deterministic results and reads screenshots. Its output is
    schema-validated and safety-scanned, and never becomes a number.
15. **Has the AI been tested?**
    Yes, against mocked transports (849 tests). **No real API call has been
    made**, because there are no credentials or budget.

## Security and operations

16. **There is no login. Is that insecure?**
    For a single-user local tool bound to loopback, the realistic threats are
    other local pages and software. A Host allowlist (DNS rebinding), strict
    CORS, CSP, a least-privilege database role and resource limits address
    them.
17. **Why two database roles?**
    The running backend cannot alter the schema or the migration state even if
    compromised. Only the one-off migrate container uses the owner role.
18. **How do you back up and restore?**
    `scripts/viop.ps1 backup` runs `pg_dump`. Restore goes into a new database,
    so a backup can never overwrite live data.

## Process

19. **How was AI used to build it, and how do you know the code is right?**
    It was built phase by phase with Claude Code under human review. The
    safeguards do not depend on trusting the author: golden tests, negative
    tests, mutation checks, architecture contracts and CI.
20. **What would you do next with more time?**
    - a licensed data provider with verified contract metadata
    - real AI verification within a budget
    - the zod 4 upgrade
    - multi-worker limits if the tool ever left the local machine
