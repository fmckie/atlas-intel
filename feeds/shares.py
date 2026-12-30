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


INDEXES = {  # share index: country, its usual name
    "^GSPC": ("USA", "S&P 500"), "^FTSE": ("GBR", "FTSE 100"), "^GDAXI": ("DEU", "DAX"), "^FCHI": ("FRA", "CAC 40"), "^IBEX": ("ESP", "IBEX 35"), "FTSEMIB.MI": ("ITA", "FTSE MIB"), "WIG20.WA": ("POL", "WIG20"),
    "^N225": ("JPN", "Nikkei 225"), "^HSI": ("HKG", "Hang Seng"), "000001.SS": ("CHN", "SSE Composite"), "^NSEI": ("IND", "Nifty 50"), "^KS11": ("KOR", "KOSPI"), "^TWII": ("TWN", "TAIEX"), "^JKSE": ("IDN", "IDX Composite"),
    "^AXJO": ("AUS", "ASX 200"), "^BVSP": ("BRA", "Bovespa"), "^MXX": ("MEX", "IPC"), "^GSPTSE": ("CAN", "TSX Composite"), "TA35.TA": ("ISR", "TA-35"), "^TASI.SR": ("SAU", "Tadawul"), "XU100.IS": ("TUR", "BIST 100"),
    "^JN0U.JO": ("ZAF", "FTSE/JSE Top 40"), "^CASE30": ("EGY", "EGX 30"),
}
GOODS = {  # futures: name, unit, group
    "BZ=F": ("Brent oil", "$ a barrel", "Energy"), "NG=F": ("US natural gas", "$ per million BTU", "Energy"), "TTF=F": ("European gas", "€ per MWh", "Energy"),
    "GC=F": ("Gold", "$ an ounce", "Metals"), "SI=F": ("Silver", "$ an ounce", "Metals"), "HG=F": ("Copper", "$ a pound", "Metals"), "ALI=F": ("Aluminium", "$ a tonne", "Metals"),
    "ZW=F": ("Wheat", "US cents a bushel", "Food"), "ZC=F": ("Maize", "US cents a bushel", "Food"), "ZS=F": ("Soybeans", "US cents a bushel", "Food"), "KC=F": ("Coffee", "US cents a pound", "Food"), "SB=F": ("Sugar", "US cents a pound", "Food"),
}
EURO = "AUT BEL HRV CYP EST FIN FRA DEU GRC IRL ITA LVA LTU LUX MLT NLD PRT SVK SVN ESP".split()
MONEY = {"EGP": "EGY", "TRY": "TUR", "ARS": "ARG", "NGN": "NGA", "PKR": "PAK", "RUB": "RUS", "UAH": "UKR", "ILS": "ISR", "ETB": "ETH", "KES": "KEN", "ZAR": "ZAF", "BRL": "BRA", "MXN": "MEX", "COP": "COL", "CLP": "CHL",
         "PEN": "PER", "INR": "IND", "IDR": "IDN", "PHP": "PHL", "THB": "THA", "VND": "VNM", "KRW": "KOR", "JPY": "JPN", "CNY": "CHN", "TWD": "TWN", "GBP": "GBR", "CHF": "CHE", "PLN": "POL", "HUF": "HUN", "CZK": "CZE",
         "SEK": "SWE", "NOK": "NOR", "DKK": "DNK", "RON": "ROU", "GHS": "GHA", "BDT": "BGD", "LKR": "LKA", "KZT": "KAZ", "MAD": "MAR", "TND": "TUN", "DZD": "DZA", "CAD": "CAN", "AUD": "AUS", "NZD": "NZL", "MYR": "MYS", "SGD": "SGP"}


def closes(symbols: list[str], span: str = "1mo") -> dict[str, list[float]]:
    """Recent daily prices for each symbol. Suspended, delisted or stale ones are left out."""
    out = {}
    for i in range(0, len(symbols), 20):
        data = get("https://query1.finance.yahoo.com/v8/finance/spark", symbols=",".join(symbols[i:i + 20]), range=span, interval="1d").json()
        for symbol, v in data.items():
            days = [(t, c) for t, c in zip(v.get("timestamp") or [], v.get("close") or []) if c]
            if len(days) >= 7 and time.time() - days[-1][0] < 10 * 86400:
                out[symbol] = [c for _, c in days]
        time.sleep(0.6)
    if not out:
        raise ValueError("no prices returned")
    return out


def moves(c: list[float]) -> dict[str, Any]:
    change = lambda n: round((c[-1] / c[-1 - n] - 1) * 100, 2)
    return {"price": round(c[-1], 4), "day": change(1), "week": change(5), "month": change(min(21, len(c) - 1)), "history": [round(x, 4) for x in c[-23:]]}


def shares() -> list[dict[str, Any]]:
    aviation = json.loads((DATA / "aviation_companies.json").read_text())
    symbols = {c[1] for c in [*aviation["airlines"].values(), *aviation["makers"].values()]}
    sites = DATA / "company_sites.json"
    if sites.exists():
        symbols |= {s["symbol"] for s in json.loads(sites.read_text())["sites"]}
    return [{"symbol": k, **moves(c)} for k, c in closes(sorted(symbols)).items()]


def indexes() -> list[dict[str, Any]]:
    return [{"symbol": k, "iso": INDEXES[k][0], "name": INDEXES[k][1], **moves(c)} for k, c in closes(list(INDEXES)).items()]


def goods() -> list[dict[str, Any]]:
    return [{"symbol": k, "name": GOODS[k][0], "unit": GOODS[k][1], "group": GOODS[k][2], **moves(c)} for k, c in closes(list(GOODS)).items()]


def currencies() -> list[dict[str, Any]]:
    """How much of each currency one US dollar buys. A rise means the currency has weakened."""
    found = closes([f"{c}=X" for c in ["EUR", *MONEY]], "3mo")
    return [{"code": k[:3], "isos": EURO if k[:3] == "EUR" else [MONEY[k[:3]]], **moves(c)} for k, c in found.items()]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "shares_live.json", {"shares": (shares, 25), "indexes": (indexes, 25), "goods": (goods, 25), "currencies": (currencies, 55)})
