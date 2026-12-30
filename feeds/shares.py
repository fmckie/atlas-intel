#!/usr/bin/env python3
"""Share prices for companies that Atlas can place on the globe: site owners, airlines and aircraft makers.

Prices come from Yahoo Finance's public chart data. It isn't an official service and is for personal use,
so prices are fetched on your own computer and never stored in the repository.
"""

from __future__ import annotations

import json
import logging
import sys
import time
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get


def shares() -> list[dict[str, Any]]:
    aviation = json.loads((DATA / "aviation_companies.json").read_text())
    symbols = {c[1] for c in [*aviation["airlines"].values(), *aviation["makers"].values()]}
    sites = DATA / "company_sites.json"
    if sites.exists():
        symbols |= {s["symbol"] for s in json.loads(sites.read_text())["sites"]}
    out, ordered = [], sorted(symbols)
    for i in range(0, len(ordered), 20):
        data = get("https://query1.finance.yahoo.com/v8/finance/spark", symbols=",".join(ordered[i:i + 20]), range="1mo", interval="1d").json()
        for symbol, v in data.items():
            closes = [(t, c) for t, c in zip(v.get("timestamp") or [], v.get("close") or []) if c]
            if len(closes) < 7 or time.time() - closes[-1][0] > 10 * 86400:
                continue  # suspended or delisted
            c = [x for _, x in closes]
            out.append({"symbol": symbol, "price": round(c[-1], 3), "day": round((c[-1] / c[-2] - 1) * 100, 2), "week": round((c[-1] / c[-6] - 1) * 100, 2), "history": [round(x, 3) for x in c]})
        time.sleep(0.6)
    if not out:
        raise ValueError("no prices returned")
    return out


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "shares_live.json", {"shares": (shares, 25)})
