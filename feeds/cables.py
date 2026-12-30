#!/usr/bin/env python3
"""Undersea internet cables, from TeleGeography's public map.

The licence doesn't allow commercial use, so the data is fetched on your own computer and never stored in the repository.
"""

from __future__ import annotations

import logging
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get


def cables() -> list[dict[str, Any]]:
    seen: dict[str, dict[str, Any]] = {}
    for f in get("https://www.submarinecablemap.com/api/v3/cable/cable-geo.json").json()["features"]:
        p = f["properties"]
        lines = [[[round(x, 2), round(y, 2)] for x, y in line] for line in f["geometry"]["coordinates"]]
        seen.setdefault(p["id"], {"id": p["id"], "name": p["name"], "lines": []})["lines"] += lines
    return list(seen.values())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "cables_live.json", {"cables": (cables, 10080)})
