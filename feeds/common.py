"""Shared by the feeds that combine several sources in one file."""

from __future__ import annotations

import json
import logging
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import requests

# Live data goes in dashboard/live once scripts/env.sh has made it, so updates never change the files in the repository
_HOME = Path(__file__).resolve().parent.parent / "dashboard"
DATA = Path(os.environ.get("ATLAS_DATA") or (_HOME / "live" if (_HOME / "live").exists() else _HOME / "data"))
HEADERS = {"User-Agent": "atlas-intel/2.0.0 (+https://github.com/fmckie/atlas-intel)"}
logger = logging.getLogger("atlas_intel.feeds")


def get(url: str, **params: Any) -> requests.Response:
    r = requests.get(url, params=params or None, headers=HEADERS, timeout=90)
    r.raise_for_status()
    return r


def save(out: Path, data: dict[str, Any]) -> None:
    """Swap the file in one go, so the page never reads one that is half written."""
    part = out.with_suffix(".part")
    part.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    part.replace(out)


def collect(out: Path, sources: dict[str, tuple[Callable[[], Any], int]]) -> None:
    """Refresh each source once it is older than its own limit in minutes. A failure keeps its last real rows.

    A source can return "recheck" minutes to be asked again sooner, for example when only part of it arrived.
    The file is saved after every source, so the page can show each one as soon as it arrives.
    """
    data = json.loads(out.read_text(encoding="utf-8")) if out.exists() else {}
    data.pop("generated_at", None)  # put back at the end, so an unfinished run counts as still to do
    now, good = datetime.now(timezone.utc), 0
    old = lambda name: name not in data or (now - datetime.fromisoformat(data[name]["fetched"])).total_seconds() >= data[name].get("recheck", sources[name][1]) * 60
    todo = [name for name in sources if old(name)]
    for i, name in enumerate(todo):
        print(f"@ {i} {len(todo)}", flush=True)
        try:
            result = sources[name][0]()
            rows, extra = result if isinstance(result, tuple) else (result, {})
            data[name] = {"fetched": now.isoformat(), **extra, "rows": rows}
            good += 1
            save(out, data)
            print(f"{name:11} {len(rows)} rows {str(extra or '')[:120]}", flush=True)
        except (requests.RequestException, ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
            logger.warning("%s failed (%s: %s): keeping its last real data", name, type(exc).__name__, str(exc)[:90])
    if todo and not good:
        raise SystemExit("No source answered: keeping the last real data")
    save(out, {"generated_at": now.isoformat(), **data})
