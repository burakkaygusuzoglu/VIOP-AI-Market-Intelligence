"""Load the synthetic datasets into the running Research Demo (WP1).

Run inside the demo backend container::

    docker compose -f docker-compose.demo.yml exec backend python -m app.adapters.demo.seed

or write the CSV files (for the Analyze screen) without touching any API::

    python -m app.adapters.demo.seed --write ../demo/datasets

**Fail closed before any write.** Seeding refuses unless *both* this process's
settings say Research Demo (which `Settings` has already checked against the
``viop_demo`` database and role) *and* the API it is about to write to reports
``mode = RESEARCH_DEMO``. A normal-application container or URL is refused.

Data goes in through the ordinary replay import API - the same validation,
data-quality checks and content-addressed dataset identity as any user upload.
Re-running is harmless: the same candles produce the same dataset id, and the
fixed idempotency keys return the sessions already created.
"""

from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.request
from datetime import timedelta
from pathlib import Path
from typing import Any

from app.adapters.demo.datasets import SEED, START, datasets, manifest
from app.core.config import Settings

DEFAULT_API = "http://127.0.0.1:8000/api"
WARM_UP = timedelta(days=7)
"""Replay starts a week in, so indicators have history before the first step."""


class SeedRefusedError(RuntimeError):
    """The target is not the isolated Research Demo; nothing was written."""


def _request(method: str, url: str, payload: dict[str, Any] | None = None, **headers: str) -> Any:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(  # noqa: S310 - a fixed local http(s) URL
        url, data=data, method=method, headers={"Content-Type": "application/json", **headers}
    )
    with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310
        return json.loads(response.read().decode("utf-8"))


def require_demo_target(api: str, settings: Settings) -> None:
    if not settings.research_demo_enabled:
        raise SeedRefusedError(
            "RESEARCH_DEMO_ENABLED is not set for this process; synthetic data is only ever "
            "loaded into the isolated Research Demo"
        )
    mode = _request("GET", f"{api}/deployment").get("mode")
    if mode != "RESEARCH_DEMO":
        raise SeedRefusedError(f"the API at {api} reports mode {mode!r}, not RESEARCH_DEMO")


def seed(api: str) -> list[dict[str, Any]]:
    created: list[dict[str, Any]] = []
    for symbol, frames in datasets().items():
        body = {
            "symbol": symbol,
            "driver_timeframe": "1H",
            "replay_start": (START + WARM_UP).isoformat(),
            "datasets": [
                {
                    "timeframe": timeframe,
                    "content": text,
                    "source_name": f"SYNTHETIC research demo {symbol} {timeframe} (seed {SEED})",
                }
                for timeframe, text in frames.items()
            ],
        }
        session = _request(
            "POST",
            f"{api}/replay/sessions",
            body,
            **{"Idempotency-Key": f"research-demo-seed-{SEED}-{symbol}"},
        )
        created.append(
            {
                "symbol": symbol,
                "session_id": session["id"],
                "dataset_id": session["dataset"]["dataset_id"],
                "rows": session["dataset"]["total_rows"],
            }
        )
    return created


def write(directory: Path) -> list[Path]:
    directory.mkdir(parents=True, exist_ok=True)
    written: list[Path] = []
    for symbol, frames in datasets().items():
        for timeframe, text in frames.items():
            path = directory / f"{symbol}_{timeframe}.csv"
            path.write_text(text, encoding="utf-8", newline="\n")
            written.append(path)
    path = directory / "MANIFEST.json"
    path.write_text(json.dumps(manifest(), indent=2) + "\n", encoding="utf-8", newline="\n")
    written.append(path)
    return written


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--api", default=DEFAULT_API, help="the demo API base URL")
    parser.add_argument("--write", type=Path, help="write the CSV files here instead of seeding")
    args = parser.parse_args(argv)

    if args.write is not None:
        for path in write(args.write):
            print(f"wrote {path}")
        return 0
    try:
        require_demo_target(args.api, Settings())
        for item in seed(args.api):
            print(json.dumps(item))
    except SeedRefusedError as error:
        print(f"REFUSED: {error}", file=sys.stderr)
        return 2
    except urllib.error.HTTPError as error:
        print(
            f"FAILED: HTTP {error.code}: {error.read().decode('utf-8', 'replace')}", file=sys.stderr
        )
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
