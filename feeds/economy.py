#!/usr/bin/env python3
"""The wider forces on economies: rates, prices, jobs, trade, policy, conflict and climate. No keys needed.

Each reading is compared with its own last ten years, so you can see which ones are unusual. The explanations say what
usually happens, not what will. Readings that have gone stale are dropped, never shown as current.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests
import xlrd

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get
from feeds.country import shapes
from feeds.stock import DRIVERS, links, weekly

OUT = DATA / "economy_live.json"
Series = list[tuple[str, float]]
ONS = "https://www.ons.gov.uk/"
GPR = "https://www.matteoiacoviello.com/gpr_files/"
MONTHS = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split()

# where, group, name, before the number, after it, decimals, how to read it, days until stale, what it usually does
FACTORS = [
    ("fred:FEDFUNDS", "Interest rates and credit", "US central bank rate", "", "%", 2, "level", 75, "Higher rates make borrowing dearer. That usually slows spending and inflation, and strengthens the dollar."),
    ("fred:ECBDFR", "Interest rates and credit", "Eurozone central bank rate", "", "%", 2, "level", 20, "The same lever for the 21 countries that use the euro."),
    ("fred:IRSTCI01GBM156N", "Interest rates and credit", "UK overnight rate", "", "%", 2, "level", 100, "Follows the Bank of England’s rate closely, and feeds into UK mortgages and loans."),
    ("fred:IRSTCI01JPM156N", "Interest rates and credit", "Japan overnight rate", "", "%", 2, "level", 100, "Japan was a source of very cheap borrowing for years. When its rates rise, money invested abroad can flow home."),
    ("fred:T10Y2Y", "Interest rates and credit", "US long-term minus short-term rates", "", " points", 2, "level", 12, "Below zero, investors expect rates to fall, often because they expect a slowdown."),
    ("fred:MORTGAGE30US", "Interest rates and credit", "US 30-year mortgage rate", "", "%", 2, "level", 20, "A higher rate usually cools house sales and building."),
    ("fred:BAMLH0A0HYM2", "Interest rates and credit", "Extra interest risky US firms pay", "", " points", 2, "level", 12, "Rises when lenders worry that weaker companies won’t repay. It often jumps before or during recessions."),
    ("fred:M2SL", "Interest rates and credit", "US money supply, yearly change", "", "%", 1, "yoy", 75, "Fast growth can feed inflation later. A fall means less money moving around."),
    ("fred:CPIAUCSL", "Prices", "US inflation", "", "%", 1, "yoy", 75, "High inflation cuts what wages can buy, and usually leads central banks to keep rates high."),
    ("ons:economy/inflationandpriceindices/timeseries/d7g7/mm23", "Prices", "UK inflation", "", "%", 1, "level", 75, "The Bank of England aims for 2%."),
    ("fred:CP0000EZ19M086NEST", "Prices", "Eurozone inflation", "", "%", 1, "yoy", 75, "The European Central Bank aims for 2%."),
    ("fred:T5YIE", "Prices", "US inflation investors expect, next 5 years", "", "%", 2, "level", 12, "If people expect inflation, they ask for higher pay and prices, which can keep it going."),
    ("fred:PNRGINDEXM", "Prices", "World energy prices, yearly change", "", "%", 0, "yoy", 75, "Dearer energy raises costs almost everywhere. It hurts importers and helps exporters."),
    ("fred:PFOODINDEXM", "Prices", "World food prices, yearly change", "", "%", 0, "yoy", 75, "Hits poorer countries hardest, and sharp rises have come before unrest."),
    ("fred:UNRATE", "Jobs and spending", "US unemployment", "", "%", 1, "level", 75, "A quick rise from a low point has usually meant a recession is close or has started."),
    ("ons:employmentandlabourmarket/peoplenotinwork/unemployment/timeseries/mgsx/lms", "Jobs and spending", "UK unemployment", "", "%", 1, "level", 130, "More people out of work usually means weaker spending and slower pay growth."),
    ("fred:ICSA", "Jobs and spending", "New US unemployment claims a week", "", "", 0, "level", 20, "One of the earliest signs of layoffs, because it’s counted weekly."),
    ("fred:UMCSENT", "Jobs and spending", "US consumer confidence", "", "", 1, "level", 75, "Worried households tend to put off big purchases. People don’t always spend the way they say they feel."),
    ("fred:RSAFS", "Jobs and spending", "US shop sales, yearly change", "", "%", 1, "yoy", 75, "Household spending is about two thirds of the US economy. This isn’t adjusted for inflation."),
    ("fred:GDPNOW", "Output and housing", "US growth estimate, this quarter", "", "%", 1, "level", 100, "A running estimate by the Atlanta Fed from data so far, at a yearly rate."),
    ("ons:economy/grossdomesticproductgdp/timeseries/ihyq/pn2", "Output and housing", "UK growth, latest quarter", "", "%", 1, "level", 200, "Two falling quarters in a row is the usual definition of a UK recession."),
    ("fred:INDPRO", "Output and housing", "US factory, mine and power output, yearly change", "", "%", 1, "yoy", 75, "Factories tend to slow before the wider economy does."),
    ("fred:PERMIT", "Output and housing", "US homes given permits, thousands a year", "", "", 0, "level", 75, "Building is sensitive to interest rates, so it often turns early."),
    ("fred:CSUSHPINSA", "Output and housing", "US house prices, yearly change", "", "%", 1, "yoy", 110, "Rising prices make owners feel richer and spend more. Falls do the reverse."),
    ("gscpi", "Trade and supply", "Pressure on world supply chains", "", "", 1, "level", 75, "Zero is normal. Above it, goods take longer and cost more to move, which can push up prices."),
    ("fred:TSIFRGHT", "Trade and supply", "US freight moved, yearly change", "", "%", 1, "yoy", 130, "Less freight means fewer goods being made and sold."),
    ("fred:BOPGSTB", "Trade and supply", "US trade balance, monthly", "$", " billion", 0, "millions", 100, "Below zero, the US imports more than it exports, which supports factories elsewhere."),
    ("fred:B235RC1Q027SBEA", "Trade and supply", "US tariff income, yearly rate", "$", " billion", 0, "level", 200, "Tariffs raise the price of imports. Importers, shoppers and foreign sellers share the cost."),
    ("gpr", "Policy, conflict and climate", "Conflict risk in the news", "", "", 0, "level", 12, "Built from newspaper articles about war and terrorism. High readings tend to come with weaker investment and dearer oil."),
    ("fred:USEPUINDXD", "Policy, conflict and climate", "US policy uncertainty in the news", "", "", 0, "week", 12, "When firms can’t guess the rules, they tend to delay hiring and investment."),
    ("fred:GEPUCURRENT", "Policy, conflict and climate", "World policy uncertainty in the news", "", "", 0, "level", 75, "The same idea across about 20 countries."),
    ("fred:EPUTRADE", "Policy, conflict and climate", "US trade policy uncertainty in the news", "", "", 0, "level", 100, "High readings tend to hold back exporters and firms with long supply chains."),
    ("fred:GFDEGDQ188S", "Policy, conflict and climate", "US government debt, share of the economy", "", "%", 0, "level", 220, "More debt means more of the budget goes on interest, especially when rates are high."),
    ("oni", "Policy, conflict and climate", "El Niño, Pacific sea temperature against normal", "", "°C", 1, "level", 125, "Above 0.5 is El Niño and below −0.5 is La Niña. Both shift rainfall, which can hit crops, food prices and power from dams."),
]
SECTORS = {"XLK": "Technology", "XLF": "Banks and finance", "XLV": "Health care", "XLY": "Shops, cars and travel", "XLC": "Media and telecoms", "XLI": "Industry and transport", "XLP": "Food and household goods",
           "XLE": "Oil and gas", "XLU": "Electricity, gas and water", "XLRE": "Property", "XLB": "Materials and mining"}
RATES = {"AUS": "AU", "BRA": "BR", "CAN": "CA", "CHE": "CH", "CHL": "CL", "CHN": "CN", "COL": "CO", "CZE": "CZ", "DNK": "DK", "GBR": "GB", "HUN": "HU", "IDN": "ID", "IND": "IN", "ISL": "IS", "ISR": "IL", "JPN": "JP",
         "KOR": "KR", "MEX": "MX", "NOR": "NO", "NZL": "NZ", "POL": "PL", "RUS": "RU", "SWE": "SE", "TUR": "TR", "USA": "US", "ZAF": "ZA"}
DEPENDS = {"EG.IMP.CONS.ZS": "energy", "NE.TRD.GNFS.ZS": "trade", "FI.RES.TOTL.MO": "reserves", "BX.TRF.PWKR.DT.GD.ZS": "remittances"}


def fred(code: str, since: str = "2015-12-01") -> Series:
    rows = list(csv.reader(io.StringIO(get("https://fred.stlouisfed.org/graph/fredgraph.csv", id=code, cosd=since).text)))[1:]
    time.sleep(0.2)
    return [(d, float(v)) for d, v in rows if v not in ("", ".")]


def ons(path: str) -> Series:
    data = get(f"{ONS}{path}/data").json()
    rows = data.get("months") or data["quarters"]
    month = lambda text: MONTHS.index(text[:3].upper()) + 1 if text[:3].upper() in MONTHS else int(text[1]) * 3 - 2
    return [(date(int(r["date"][:4]), month(r["date"][5:]), 1).isoformat(), float(r["value"])) for r in rows if r["value"]]


def sheet(url: str) -> Any:
    return xlrd.open_workbook(file_contents=get(url).content)


def read(where: str) -> Series:
    kind, _, code = where.partition(":")
    if kind == "fred":
        return fred(code)
    if kind == "ons":
        return ons(code)
    if kind == "gscpi":
        s = sheet("https://www.newyorkfed.org/medialibrary/research/interactives/gscpi/downloads/gscpi_data.xlsx").sheet_by_name("GSCPI Monthly Data")
        return [(datetime.strptime(s.cell_value(i, 0), "%d-%b-%Y").date().isoformat(), float(s.cell_value(i, 1))) for i in range(1, s.nrows) if re.match(r"\d\d-", str(s.cell_value(i, 0)))]
    if kind == "gpr":
        s = sheet(GPR + "data_gpr_daily_recent.xls").sheets()[0]
        day, week = s.row_values(0).index("DAY"), s.row_values(0).index("GPRD_MA7")
        return [(f"{str(s.cell_value(i, day))[:4]}-{str(s.cell_value(i, day))[4:6]}-{str(s.cell_value(i, day))[6:8]}", float(s.cell_value(i, week))) for i in range(1, s.nrows) if s.cell_value(i, week) != ""]
    middle = {s: i + 1 for i, s in enumerate("DJF JFM FMA MAM AMJ MJJ JJA JAS ASO SON OND NDJ".split())}
    rows = [r.split() for r in get("https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt").text.splitlines()[1:] if r.strip()]
    return [(date(int(y), middle[s], 1).isoformat(), float(v)) for s, y, _, v in rows]


def reshape(rows: Series, how: str) -> Series:
    if how == "millions":
        return [(d, v / 1000) for d, v in rows]
    if how == "week":
        return [(rows[i][0], sum(v for _, v in rows[i - 6:i + 1]) / 7) for i in range(6, len(rows))]
    if how == "yoy":
        before = dict(rows)
        year_ago = lambda d: f"{int(d[:4]) - 1}{d[4:]}"
        return [(d, (v / before[year_ago(d)] - 1) * 100) for d, v in rows if before.get(year_ago(d))]
    return rows


def compare(rows: Series, stale: int, today: date) -> dict[str, Any] | None:
    """Latest reading, the one a year before, and where it sits in up to ten years of history. None if it's out of date."""
    rows = [r for r in rows if r[0] >= f"{today.year - 10}-01-01"]
    if len(rows) < 24 or (today - date.fromisoformat(rows[-1][0])).days > stale:
        return None
    now, value = date.fromisoformat(rows[-1][0]), rows[-1][1]
    year_ago = min(rows, key=lambda r: abs((now - timedelta(days=365) - date.fromisoformat(r[0])).days))
    past = [v for _, v in rows[:-1]]
    step = max(1, len(rows) // 120)
    return {"date": rows[-1][0], "value": round(value, 4), "year_ago": round(year_ago[1], 4), "above": round(100 * sum(v < value for v in past) / len(past)), "below": round(100 * sum(v > value for v in past) / len(past)),
            "since": int(rows[0][0][:4]), "history": [round(v, 3) for _, v in rows[::-1][::step]][::-1]}


def factors() -> list[dict[str, Any]]:
    today = datetime.now(timezone.utc).date()
    old = {r["name"]: r for r in json.loads(OUT.read_text()).get("factors", {}).get("rows", [])} if OUT.exists() else {}
    out, missing = [], []
    for where, group, name, before, after, digits, how, stale, usual in FACTORS:
        try:
            found = compare(reshape(read(where), how), stale, today)
        except (requests.RequestException, ValueError, KeyError, IndexError, xlrd.XLRDError):
            kept = old.get(name)
            found = {k: kept[k] for k in ("date", "value", "year_ago", "above", "below", "since", "history")} if kept and (today - date.fromisoformat(kept["date"])).days <= stale else None
        if found:
            out.append({"group": group, "name": name, "before": before, "after": after, "digits": digits, "usual": usual, **found})
        else:
            missing.append(name)
    if missing:
        print("not available or out of date:", ", ".join(missing))
    if len(out) < 15:
        raise ValueError("too few readings")
    return out


def sectors() -> list[dict[str, Any]]:
    """How each part of the US share market has moved with oil, rates and so on, once the whole market's move is taken out."""
    prices = weekly([*SECTORS, "^GSPC", *(d[0] for d in DRIVERS)])
    return [{"name": name, **found} for code, name in SECTORS.items() if (found := links(prices, code, ("^GSPC", "the S&P 500")))]


def depends() -> list[dict[str, Any]]:
    """What each country's economy leans on, and how its conflict risk compares with its own past."""
    today = datetime.now(timezone.utc).date()
    out: dict[str, dict[str, Any]] = {}
    for code, key in DEPENDS.items():
        for r in get(f"https://api.worldbank.org/v2/country/all/indicator/{code}", format="json", mrnev=1, per_page=400).json()[1]:
            if r["countryiso3code"] in shapes() and int(r["date"]) >= today.year - 5:
                out.setdefault(r["countryiso3code"], {"iso": r["countryiso3code"]})[key] = [round(r["value"], 1), int(r["date"])]
    for iso, code in RATES.items():
        try:
            rows = fred("FEDFUNDS" if iso == "USA" else f"IRSTCI01{code}M156N", f"{today.year - 2}-01-01")
        except requests.RequestException:
            continue
        if rows and (today - date.fromisoformat(rows[-1][0])).days <= 130 and len(rows) > 12:
            out.setdefault(iso, {"iso": iso})["rate"] = [round(rows[-1][1], 2), rows[-1][0], round(rows[-13][1], 2)]
    s = sheet(GPR + "data_gpr_export.xls").sheets()[0]
    head, last = s.row_values(0), s.nrows - 1
    month = xlrd.xldate_as_datetime(s.cell_value(last, 0), 0).date()
    if (today - month).days <= 100:
        for col, name in enumerate(head):
            if str(name).startswith("GPRC_"):
                past = [v for v in s.col_values(col, last - 120, last) if v != ""]
                if past and s.cell_value(last, col) != "":
                    out.setdefault(name[5:], {"iso": name[5:]})["risk"] = [round(100 * sum(v < s.cell_value(last, col) for v in past) / len(past)), month.isoformat()]
    return list(out.values())


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(OUT, {"factors": (factors, 350), "sectors": (sectors, 700), "depends": (depends, 10080)})
