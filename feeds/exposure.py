#!/usr/bin/env python3
"""Who sells and buys the goods that world events can disrupt, and which companies' shares have moved with their prices.

Trade is UN Comtrade. Russia, Iran and a few others don't report theirs, so what they sell is added up from the
countries that say they bought it. Gold is left out: its biggest exporters are trading hubs, not producers.
"""

from __future__ import annotations

import json
import logging
import math
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect
from feeds.country import codes, slowly
from feeds.shares import closes, moves
from feeds.stock import EUROPE, MARKETS, core, rest, slope, weekly

GOODS = {"oil": ("Crude oil", "2709", "BZ=F", "$ a barrel"), "gas": ("Natural gas and LPG", "2711", "TTF=F", "€ per megawatt hour, Europe"),
         "wheat": ("Wheat", "1001", "ZW=F", "US cents a bushel"), "copper": ("Copper ore", "2603", "HG=F", "$ a pound of copper")}
# Sellers that often report late or not at all. Only used when their own figures are missing
SILENT = ["RUS", "IRN", "ARE", "IRQ", "VEN", "LBY", "TKM", "YEM", "SYR", "SDN", "KWT", "QAT", "OMN", "SAU", "AGO", "DZA", "AZE", "NGA", "COG", "GNQ", "GAB", "SSD", "TCD", "ECU", "COD", "MNG", "ZMB", "UKR"]
PLAIN = {"USA": "United States", "Rep. of Korea": "South Korea", "Russian Federation": "Russia", "China, Hong Kong SAR": "Hong Kong", "Türkiye": "Turkey", "Viet Nam": "Vietnam"}
ROW_LIMIT = 500  # the free service cuts answers off here
COMTRADE = "https://comtradeapi.un.org/public/v1/preview/C/A/HS"
SURE = 4.5  # standard errors from zero. Very strict, because hundreds of companies are tested at once


def flows(code: str, year: int, flow: str, partners: list[int] | None = None) -> dict[int, float]:
    """Value of trade by reporting country, or by seller when `partners` are given."""
    rows = slowly(COMTRADE, period=str(year), cmdCode=code, flowCode=flow, partnerCode=",".join(map(str, partners or [0])), partner2Code=0, motCode=0, customsCode="C00").json().get("data") or []
    if len(rows) >= ROW_LIMIT:
        raise ValueError("trade answer was cut short")
    out: dict[int, float] = {}
    for r in rows:
        who = r["partnerCode"] if partners else r["reporterCode"]
        out[who] = out.get(who, 0) + (r["primaryValue"] or 0)
    return out


def goods() -> list[dict[str, Any]]:
    to_code, names = codes()
    iso = {v: k for k, v in to_code.items()}
    out = []
    for key, (name, hs, _, _) in GOODS.items():
        for year in (datetime.now(timezone.utc).year - 1, datetime.now(timezone.utc).year - 2):
            sold = flows(hs, year, "X")
            if len(sold) >= 60:
                break
        missing = [to_code[c] for c in SILENT if c in to_code and to_code[c] not in sold]
        mirrored = flows(hs, year, "M", missing) if missing else {}
        sold, bought = {**sold, **mirrored}, flows(hs, year, "M")
        total, paid = sum(sold.values()), sum(bought.values())
        top = lambda d, whole: [{"iso": iso.get(c), "name": PLAIN.get(names.get(c, ""), names.get(c, str(c))), "share": round(100 * v / whole, 1), "from_buyers": c in mirrored} for c, v in sorted(d.items(), key=lambda x: -x[1]) if v / whole >= 0.01]
        out.append({"key": key, "name": name, "year": year, "sellers": top(sold, total), "buyers": top(bought, paid)[:6]})
    return out


def prices() -> list[dict[str, Any]]:
    found = closes([g[2] for g in GOODS.values()])
    return [{"key": k, "unit": g[3], **{x: moves(found[g[2]])[x] for x in ("price", "week", "month")}} for k, g in GOODS.items() if g[2] in found]


def link(share: dict[Any, float], market: dict[Any, float], good: dict[Any, float]) -> tuple[float, float] | None:
    """Percent move in a share when the good rises 10%, with the market's own move taken out, and how certain that is."""
    weeks = sorted(set(share) & set(market) & set(good))
    if len(weeks) < 80:
        return None
    change = lambda s: [(s[b] / s[a] - 1) * 100 for a, b in zip(weeks, weeks[1:])]
    m, s, g = change(market), change(share), change(good)
    b, r = slope(rest(m, g), rest(m, s))
    return b * 10, abs(r) * math.sqrt((len(s) - 3) / max(1 - r * r, 1e-9))


def companies() -> list[dict[str, Any]]:
    names: dict[str, str] = {}
    for file, rows in (("index_parts.json", lambda d: d["sp500"]["rows"]), ("company_sites.json", lambda d: [{"symbol": s["symbol"], "name": s["company"]} for s in d["sites"]])):
        if (DATA / file).exists():
            for r in rows(json.loads((DATA / file).read_text())):
                names.setdefault(r["symbol"], r["name"])
    airlines = json.loads((DATA / "aviation_companies.json").read_text())["airlines"].values()
    names.update({s: n for n, s in airlines if s not in names})
    market = lambda s: MARKETS.get(s.rsplit(".", 1)[1] if "." in s else "", EUROPE)[0]
    wanted, history = [*sorted({*names, *(market(s) for s in names)}), *(g[2] for g in GOODS.values())], {}
    for i in range(0, len(wanted), 20):
        history.update(weekly(wanted[i:i + 20]))
        time.sleep(0.6)
    out = []
    for key, g in GOODS.items():
        rows = []
        for s, name in names.items():
            r = link(history.get(s, {}), history.get(market(s), {}), history.get(g[2], {}))
            if r and r[1] >= SURE:
                rows.append({"good": key, "symbol": s, "name": name, "effect": round(r[0], 1), "certainty": round(r[1], 1)})
        seen: set[str] = set()
        for r in sorted(rows, key=lambda r: -r["certainty"]):  # one listing for each company
            if core(r["name"]) not in seen:
                seen.add(core(r["name"]))
                out.append(r)
    if not history:
        raise ValueError("no prices returned")
    return out


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "exposure_live.json", {"goods": (goods, 10080), "prices": (prices, 55), "companies": (companies, 1440)})
