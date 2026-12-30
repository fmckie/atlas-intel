#!/usr/bin/env python3
"""What is inside the S&P 500, and which companies moved it.

Weights are the daily holdings of the State Street SPDR S&P 500 fund, which copies the index. Sectors are from Wikipedia
and prices from Yahoo Finance. A company's effect is its weight at the start of the period times its price move.
"""

from __future__ import annotations

import io
import logging
import re
import sys
from pathlib import Path
from typing import Any

import openpyxl

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get
from feeds.shares import closes, moves

FUND = "https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx"


def holdings() -> tuple[dict[str, float], str]:
    rows = list(openpyxl.load_workbook(io.BytesIO(get(FUND).content), read_only=True).active.iter_rows(values_only=True))
    found = {str(r[1]): float(r[4]) for r in rows[5:] if re.fullmatch(r"[A-Z.]+", str(r[1])) and isinstance(r[4], (int, float))}
    if len(found) < 480 or not 98 < sum(found.values()) < 101:
        raise ValueError("fund file layout has changed")
    return found, str(rows[2][1]).replace("As of ", "")


def read_sectors(wiki: str) -> dict[str, tuple[str, str, str]]:
    """Ticker: (company, sector, line of business)."""
    table = wiki[wiki.find('id="constituents"'):]
    out = {}
    for row in table[:table.find("\n|}")].split("\n|-")[1:]:
        cells = [re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", re.sub(r"<ref.*?(?:</ref>|/>)", "", c, flags=re.S)).strip() for c in re.split(r"\n\s*\|\|?|\|\|", row) if c.strip()]
        ticker = re.search(r"\{\{\w+\|([A-Z.\-]+)", cells[0]) if cells else None
        if ticker and len(cells) > 3:
            out[ticker[1]] = (cells[1], cells[2], cells[3])
    return out


def add_effects(rows: list[dict[str, Any]]) -> None:
    """Points each company added to the index. Weights are wound back to the start of the period, or winners would count too much."""
    for span in ("day", "week", "month"):
        start = [r["weight"] / (1 + r[span] / 100) for r in rows]
        for r, w in zip(rows, start):
            r.setdefault("effect", {})[span] = round(w / sum(start) * r[span], 4)


def parts() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    weights, as_of = holdings()
    sectors = read_sectors(get("https://en.wikipedia.org/w/api.php", action="parse", page="List of S&P 500 companies", prop="wikitext", format="json").json()["parse"]["wikitext"]["*"])
    yahoo = {t: t.replace(".", "-") for t in weights}
    prices = closes([*yahoo.values(), "^GSPC"])
    rows = []
    for ticker, weight in weights.items():
        name, sector, business = sectors.get(ticker, (ticker, "Other", ""))
        if yahoo[ticker] in prices:
            m = moves(prices[yahoo[ticker]])
            rows.append({"symbol": yahoo[ticker], "name": name, "sector": sector, "business": business, "weight": round(weight, 4), **{k: m[k] for k in ("price", "day", "week", "month")}})
    add_effects(rows)
    index = moves(prices["^GSPC"])
    return rows, {"weights_from": as_of, "index": {k: index[k] for k in ("price", "day", "week", "month")}, "missing": len(weights) - len(rows)}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "index_parts.json", {"sp500": (parts, 55)})
