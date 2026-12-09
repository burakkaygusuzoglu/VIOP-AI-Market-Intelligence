"""Collect the English sentences the Research Demo API writes.

Reads GET endpoints and runs ephemeral analysis POSTs (an analysis persists
nothing) against the demo stack on port 8001, then writes
`frontend/src/i18n/serverTemplates.corpus.json`: every distinct sentence and
where it appeared. Why-engine (`:beginner`) sentences are left out because
they carry their own `translations.tr` table. Nothing is created or changed
in the demo database.

Usage, from the repository root, with the demo stack running:

    backend/.venv/Scripts/python.exe frontend/scripts/collect-server-prose.py
"""

import json
import re
import urllib.request
from pathlib import Path
from typing import Any

API = "http://localhost:8001/api"
ROOT = Path(__file__).resolve().parents[2]
DATASETS = ROOT / "demo" / "datasets"
OUT = ROOT / "frontend" / "src" / "i18n" / "serverTemplates.corpus.json"
PROSE = re.compile(r"[a-z]{3,} [a-z]{2,}")

strings: dict[str, set[str]] = {}


def _local(url: str) -> str:
    # Only the fixed local demo API is ever opened - never a file: or other scheme.
    if not url.startswith("http://localhost:8001/"):
        raise ValueError(f"refusing to open {url!r}")
    return url


def get(path: str) -> Any:
    with urllib.request.urlopen(_local(API + path), timeout=60) as response:  # noqa: S310
        return json.load(response)


def post(path: str, body: dict[str, Any]) -> Any:
    request = urllib.request.Request(  # noqa: S310 - scheme checked by _local
        _local(API + path),
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", "Origin": "http://localhost:5174"},
    )
    with urllib.request.urlopen(request, timeout=120) as response:  # noqa: S310
        return json.load(response)


def walk(node: Any, where: str, key: str = "") -> None:
    if isinstance(node, dict):
        for name, value in node.items():
            walk(value, where, name)
    elif isinstance(node, list | tuple):
        for value in node:
            walk(value, where, key)
    elif isinstance(node, str) and len(node) > 12 and PROSE.search(node):
        strings.setdefault(node, set()).add(f"{where}:{key}")


def lines(symbol: str, timeframe: str) -> list[str]:
    return (DATASETS / f"{symbol}_{timeframe}.csv").read_text().splitlines()


def analyses() -> None:
    """Analyse both shipped symbols over six history windows (ephemeral)."""
    for symbol in ("SYNTH-IDX", "SYNTH-FX"):
        daily, hourly = lines(symbol, "1D"), lines(symbol, "1H")
        for fraction in (1.0, 0.85, 0.7, 0.55, 0.4, 0.25):
            n_daily = max(30, int((len(daily) - 1) * fraction))
            n_hourly = max(30, int((len(hourly) - 1) * fraction))
            body = {
                "symbol": symbol,
                "datasets": [
                    {
                        "timeframe": "1D",
                        "content": "\n".join(daily[: n_daily + 1]),
                        "source_name": f"{symbol}_1D.csv",
                    },
                    {
                        "timeframe": "1H",
                        "content": "\n".join(hourly[: n_hourly + 1]),
                        "source_name": f"{symbol}_1H.csv",
                    },
                ],
                "account": {"equity": "100000", "used_margin": "0"},
                "risk": {"mode": "FIXED", "fixed_risk": "1000"},
            }
            result = post("/analysis", body)
            walk({k: v for k, v in result.items() if k != "translations"}, "analysis")


def stored_research() -> None:
    for run in get("/backtest/runs?limit=3")["items"][:2]:
        run_id = run["run_id"]
        walk(get(f"/backtest/runs/{run_id}"), "backtest.run")
        walk(get(f"/backtest/runs/{run_id}/trace?limit=200"), "backtest.trace")
        walk(get(f"/backtest/runs/{run_id}/positions?limit=50"), "backtest.positions")
        walk(get(f"/backtest/runs/{run_id}/performance"), "backtest.performance")
    for item in get("/validation/runs?limit=2")["items"][:2]:
        walk(get(f"/validation/runs/{item['validation_id']}"), "validation")
    for path, where in (
        ("/backtest/strategies", "backtest.strategies"),
        ("/backtest/capability", "backtest.capability"),
        ("/backtest/datasets", "backtest.datasets"),
        ("/validation/capability", "validation.capability"),
        ("/paper/performance", "performance"),
        ("/paper/performance/breakdowns", "performance.breakdowns"),
        ("/sources/capabilities", "sources"),
        ("/sources/metadata/SYNTH-IDX", "sources.metadata"),
    ):
        walk(get(path), where)


def main() -> None:
    analyses()
    stored_research()
    corpus = {
        text: sorted(where)
        for text, where in sorted(strings.items())
        if not text.startswith("{") and not all(w.endswith(":beginner") for w in where)
    }
    OUT.write_bytes((json.dumps(corpus, ensure_ascii=False, indent=1) + "\n").encode())
    print(f"{len(corpus)} sentences -> {OUT}")


if __name__ == "__main__":
    main()
