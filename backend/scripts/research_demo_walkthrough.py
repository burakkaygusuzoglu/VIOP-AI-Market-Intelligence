"""End-to-end walkthrough of the isolated Research Demo (WP1).

Drives the *running* demo stack through its public HTTP API - the same calls
the interface makes - and prints one evidence line per step. Standard library
only; run it from the repository root after starting and seeding the demo::

    python backend/scripts/research_demo_walkthrough.py            # demo on :8001
    python backend/scripts/research_demo_walkthrough.py --normal-api http://127.0.0.1:8000/api

Every number printed is computed by the application's deterministic engines
from SYNTHETIC candles and TEST_FIXTURE contract metadata. None of it is market
evidence. Expected refusals (risk rejection, off-grid levels, insufficient
evidence, resource limits, busy slots, the normal application's refusal) are
part of the walkthrough and are reported as passes when they occur as designed.

It refuses to run against anything but a Research Demo API.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import sys
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
DATASETS = ROOT / "demo" / "datasets"
ACCOUNT = {"equity": "100000", "used_margin": "0"}
RISK = {"mode": "FIXED", "fixed_risk": "1000"}

results: list[tuple[str, bool, str]] = []


def call(method: str, url: str, body: Any = None, key: bool = False) -> tuple[int, Any]:
    headers = {"Content-Type": "application/json"}
    if key:
        headers["Idempotency-Key"] = f"walkthrough-{uuid.uuid4().hex[:24]}"
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = urllib.request.Request(url, data=data, method=method, headers=headers)  # noqa: S310
    try:
        with urllib.request.urlopen(request, timeout=600) as response:  # noqa: S310
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8") or "null")


def check(name: str, ok: bool, evidence: str) -> None:
    results.append((name, ok, evidence))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}: {evidence}", flush=True)


def csv(symbol: str, timeframe: str) -> str:
    return (DATASETS / f"{symbol}_{timeframe}.csv").read_text(encoding="utf-8")


def rows(symbol: str, timeframe: str) -> list[list[str]]:
    return [line.split(",") for line in csv(symbol, timeframe).strip().splitlines()[1:]]


def analysis_body(
    symbol: str, entry: str, stop: str, risk: dict[str, str] = RISK
) -> dict[str, Any]:
    source = "SYNTH-IDX"
    return {
        "symbol": symbol,
        "datasets": [
            {"timeframe": tf, "content": csv(source, tf), "source_name": f"{source}_{tf}.csv"}
            for tf in ("1H", "1D")
        ],
        "account": ACCOUNT,
        "risk": risk,
        "entry_price": entry,
        "stop_price": stop,
    }


def facts(risk: dict[str, Any]) -> dict[str, str]:
    return {item["id"]: item["raw"] for item in risk.get("facts", [])}


def main() -> int:  # noqa: PLR0915 - a linear script reads best as one sequence
    parser = argparse.ArgumentParser()
    parser.add_argument("--api", default="http://127.0.0.1:8001/api")
    parser.add_argument("--normal-api", default=None)
    args = parser.parse_args()
    api = args.api

    # 1. Deployment ------------------------------------------------------
    _, deployment = call("GET", f"{api}/deployment")
    if deployment.get("mode") != "RESEARCH_DEMO":
        print(f"REFUSED: {api} is not the Research Demo ({deployment})", file=sys.stderr)
        return 2
    check("deployment mode", True, f"{deployment['mode']} trust={deployment['trust_policy']}")

    _, listing = call("GET", f"{api}/backtest/datasets")
    datasets = {item["symbol"]: item for item in listing["items"]}
    check(
        "synthetic datasets loaded",
        {"SYNTH-IDX", "SYNTH-FX"} <= set(datasets),
        ", ".join(f"{s}={d['dataset_id']}" for s, d in sorted(datasets.items())),
    )

    # 2. Analysis, risk and position sizing -----------------------------
    last_close = rows("SYNTH-IDX", "1H")[-1][4]
    entry = last_close
    stop = f"{float(last_close) - 10:.1f}"
    status, payload = call("POST", f"{api}/analysis", analysis_body("SYNTH-IDX", entry, stop))
    risk = payload["risk"]
    contract = risk["contract"] or {}
    check(
        "analysis + sizing (ALLOWED)",
        status == 200 and risk["outcome"] == "ALLOWED",
        f"outcome={risk['outcome']} allowed={facts(risk).get('FACT-ALLOWED_CONTRACTS')} "
        f"multiplier={contract.get('multiplier')}({contract.get('multiplier_status')}) "
        f"verified={contract.get('verified')} suitability_findings={len(payload['suitability'])}",
    )
    _, rejected = call(
        "POST",
        f"{api}/analysis",
        analysis_body("SYNTH-IDX", entry, stop, {"mode": "FIXED", "fixed_risk": "50"}),
    )
    check(
        "risk rejection (budget below one contract)",
        rejected["risk"]["outcome"] == "NOT_PERMITTED",
        f"outcome={rejected['risk']['outcome']}",
    )
    off_grid = f"{float(entry) + 0.2:.1f}"
    _, invalid = call("POST", f"{api}/analysis", analysis_body("SYNTH-IDX", off_grid, stop))
    check(
        "off-grid entry is INVALID (defect fix)",
        invalid["risk"]["outcome"] == "INVALID",
        f"entry={off_grid} outcome={invalid['risk']['outcome']} "
        f"reason={invalid['risk']['detail']!s:.90}",
    )
    _, unknown = call("POST", f"{api}/analysis", analysis_body("F_XU0301225", entry, stop))
    check(
        "real-looking symbol has no contract in the demo",
        unknown["risk"]["contract"] is None and unknown["risk"]["outcome"] == "UNAVAILABLE",
        f"outcome={unknown['risk']['outcome']}",
    )

    # 3. Paper trading, journal, performance -----------------------------
    hours = rows("SYNTH-IDX", "1H")
    k = 1500
    decision = hours[k][0]
    p_entry = hours[k][1]
    p_stop = f"{float(p_entry) - 15:.1f}"
    body = {
        "symbol": "SYNTH-IDX",
        "direction": "LONG",
        "quantity": 4,
        "intended_entry": p_entry,
        "stop": p_stop,
        "targets": [
            {"price": f"{float(p_entry) + 15:.1f}", "quantity": 2},
            {"price": f"{float(p_entry) + 30:.1f}", "quantity": 2},
        ],
        "timeframe": "1H",
        "decision_time": decision,
        "account": ACCOUNT,
        "risk": RISK,
    }
    status, position = call("POST", f"{api}/paper/positions", body, key=True)
    check(
        "paper position opened",
        status == 201,
        f"id={position.get('id')} state={position.get('state')} entry={p_entry} stop={p_stop}",
    )
    position_id = position["id"]
    header = "open_time,open,high,low,close,volume\n"
    # One bar at a time, as a person stepping through would: the engine refuses
    # any bar after the position has closed, so a batch running past the exit
    # is rejected as a whole. After 48 bars an open position is closed manually.
    applied = 0
    for bar in hours[k : k + 72]:
        _, position = call(
            "POST",
            f"{api}/paper/positions/{position_id}/observations",
            {"content": header + ",".join(bar) + "\n", "source_name": "SYNTH-IDX_1H.csv"},
        )
        applied += 1
        if position.get("state") == "CLOSED":
            break
        if applied == 48 and position.get("state") != "PENDING_ENTRY":
            call("POST", f"{api}/paper/positions/{position_id}/close")
    check(
        "paper position processed and closed",
        position.get("state") == "CLOSED",
        f"state={position.get('state')} after {applied} bars "
        f"realized_gross={position.get('realized_gross')}",
    )
    status, note = call(
        "PUT",
        f"{api}/paper/positions/{position_id}/journal",
        {
            "note": "Walkthrough: synthetic Research Demo trade.",
            "tags": ["research-demo"],
            "expected_version": 0,
        },
    )
    check(
        "journal entry saved",
        status == 200,
        f"version={note.get('version')} tags={note.get('tags')}",
    )
    status, performance = call("GET", f"{api}/paper/performance")
    check(
        "performance analytics",
        status == 200,
        f"basis={performance.get('basis')} keys={sorted(performance)[:6]}",
    )

    # 4. Replay ---------------------------------------------------------
    _, sessions = call("GET", f"{api}/replay/sessions")
    session = next(s for s in sessions["items"] if s["symbol"] == "SYNTH-IDX")
    # expected_version is required: the command says which cursor it was issued against.
    _, current = call("GET", f"{api}/replay/sessions/{session['id']}")
    status, stepped = call(
        "POST",
        f"{api}/replay/sessions/{session['id']}/advance",
        {"steps": 10, "expected_version": current["cursor"]["version"]},
    )
    check("replay advanced", status == 200, f"as_of={stepped.get('cursor', stepped)!s:.120}")
    status, replay_analysis = call(
        "POST",
        f"{api}/replay/sessions/{session['id']}/analysis",
        {"account": ACCOUNT, "risk": RISK},
    )
    check(
        "replay analysis at the cursor",
        status == 200,
        f"as_of={replay_analysis.get('replay_as_of')}",
    )

    # 5. Backtest -------------------------------------------------------
    idx = datasets["SYNTH-IDX"]
    first, last = hours[0][0], hours[-1][0]
    strategy = {"strategy_id": "ema-crossover-atr", "strategy_version": "1.0.0"}
    started = time.monotonic()
    status, run = call(
        "POST",
        f"{api}/backtest/runs",
        {
            "dataset_id": idx["dataset_id"],
            "driver_timeframe": "1H",
            "start": first,
            "end": last,
            "account": ACCOUNT,
            "risk": RISK,
            **strategy,
        },
        key=True,
    )
    seconds = time.monotonic() - started
    check(
        "backtest run",
        status in (200, 201) and run.get("status") == "COMPLETED",
        f"status={run.get('status')} run={run.get('run_id')} "
        f"positions={run.get('position_count', run.get('totals'))} "
        f"in {seconds:.1f}s",
    )
    status, run_performance = call("GET", f"{api}/backtest/runs/{run['run_id']}/performance")
    check("backtest performance", status == 200, f"{json.dumps(run_performance)[:200]}")

    # 6. Strategy validation -------------------------------------------
    development = {"start": hours[0][0], "end": hours[1680][0]}
    holdout = {"start": hours[1680][0], "end": hours[-1][0]}
    validation = {
        "dataset_id": idx["dataset_id"],
        "driver_timeframe": "1H",
        **strategy,
        "account": ACCOUNT,
        "risk": RISK,
        "partitions": {"development": development, "holdout": holdout},
        "walk_forward": {
            **development,
            "development_minutes": 20 * 24 * 60,
            "evaluation_minutes": 10 * 24 * 60,
            "step_minutes": 10 * 24 * 60,
        },
        "cost_scenarios": [
            {
                "name": "SLIPPAGE_ONE_TICK",
                "simulation": {"slippage_mode": "FIXED_POINTS", "slippage_points": "0.5"},
            }
        ],
        "monte_carlo": {"seed": 7, "simulations": 1000, "method": "RESHUFFLE"},
    }
    started = time.monotonic()
    status, document = call("POST", f"{api}/validation/runs", validation, key=True)
    seconds = time.monotonic() - started
    doc = document.get("document", {}) if isinstance(document, dict) else {}
    check(
        "strategy validation (walk-forward, cost, Monte Carlo)",
        status in (200, 201),
        f"http={status} in {seconds:.1f}s sections={sorted(doc)[:10]} "
        f"detail={json.dumps(document)[:160] if status >= 400 else ''}",
    )
    if status in (200, 201):
        print(json.dumps(_summary(doc), indent=1)[:3000])

    # 7. Insufficient evidence (short synthetic dataset) ----------------
    fx_hours = rows("SYNTH-FX", "1H")
    short = {
        **validation,
        "dataset_id": datasets["SYNTH-FX"]["dataset_id"],
        "partitions": {
            "development": {"start": fx_hours[0][0], "end": fx_hours[160][0]},
            "holdout": {"start": fx_hours[160][0], "end": fx_hours[-1][0]},
        },
        "walk_forward": None,
        "cost_scenarios": [],
        "monte_carlo": None,
    }
    status, short_doc = call("POST", f"{api}/validation/runs", short, key=True)
    text = json.dumps(short_doc)
    check(
        "insufficient evidence stays visible",
        status in (200, 201) and "INSUFFICIENT" in text,
        f"http={status} insufficient_markers={text.count('INSUFFICIENT')}",
    )

    # 8. Resource protection ------------------------------------------
    too_big = {
        **validation,
        "walk_forward": {
            **validation["walk_forward"],
            "evaluation_minutes": 24 * 60,
            "step_minutes": 24 * 60,
        },
        "parameters": [
            {"name": "fast_period", "base": "9", "lower": "7", "upper": "11"},
            {"name": "slow_period", "base": "20", "lower": "18", "upper": "22"},
        ],
        "cost_scenarios": validation["cost_scenarios"] * 1,
    }
    status, limited = call("POST", f"{api}/validation/runs", too_big, key=True)
    check(
        "validation above MAX_RUNS is refused",
        status >= 400 and "RESOURCE_LIMIT" in json.dumps(limited),
        f"http={status} {json.dumps(limited)[:160]}",
    )
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        futures = [
            pool.submit(call, "POST", f"{api}/validation/runs", validation, True) for _ in range(2)
        ]
        codes = sorted(future.result()[0] for future in futures)
    check(
        "concurrent validations: one runs, one is BUSY",
        429 in codes,
        f"http codes={codes}",
    )

    # 9. Normal application stays refused ------------------------------
    if args.normal_api:
        normal = args.normal_api
        _, mode = call("GET", f"{normal}/deployment")
        _, cap = call("GET", f"{normal}/backtest/capability")
        _, analysed = call("POST", f"{normal}/analysis", analysis_body("SYNTH-IDX", entry, stop))
        check(
            "normal application unaffected",
            mode.get("mode") == "NORMAL"
            and cap.get("refusal_code") == "PRODUCT_METADATA_UNAVAILABLE"
            and analysed["risk"]["contract"] is None,
            f"mode={mode.get('mode')} backtest={cap.get('refusal_code')} "
            f"SYNTH-IDX risk={analysed['risk']['outcome']}",
        )

    failed = [name for name, ok, _ in results if not ok]
    print(f"\n{len(results) - len(failed)}/{len(results)} steps behaved as designed")
    return 1 if failed else 0


def _summary(doc: dict[str, Any]) -> dict[str, Any]:
    """The headline of a validation document, for the console."""
    keep: dict[str, Any] = {}
    for key in ("scorecard", "sample", "walk_forward", "monte_carlo", "holdout", "partitions"):
        if key in doc:
            keep[key] = doc[key]
    return keep


if __name__ == "__main__":
    raise SystemExit(main())
