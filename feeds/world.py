#!/usr/bin/env python3
"""Measured and official data for the brief. None of these sources need a key.

Each one is fetched separately. If it fails, its last real result is kept with its original time.
"""

from __future__ import annotations

import csv
import io
import json
import logging
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import collect, get

logger = logging.getLogger("atlas_intel.world")
OUT = Path(__file__).resolve().parent.parent / "dashboard" / "data" / "world_live.json"

MONEY = {  # FRED series: name, unit, whether to show the change in percent or in points
    "DCOILBRENTEU": ("Brent oil", "$ a barrel", "percent"),
    "DHHNGSP": ("US natural gas", "$ per million BTU", "percent"),
    "DTWEXBGS": ("US dollar index", "", "percent"),
    "DGS10": ("US 10-year borrowing cost", "%", "points"),
    "VIXCLS": ("Expected US share swings (VIX)", "", "points"),
}


def money() -> list[dict[str, Any]]:
    """Latest price, and how unusual its last move was compared with the past year."""
    out = []
    since = (datetime.now(timezone.utc) - timedelta(days=400)).date().isoformat()
    for code, (name, unit, kind) in MONEY.items():
        rows = [(d, float(v)) for d, v in list(csv.reader(io.StringIO(
            get("https://fred.stlouisfed.org/graph/fredgraph.csv", id=code, cosd=since).text)))[1:] if v not in ("", ".")]
        move = lambda i, n: (rows[i][1] / rows[i - n][1] - 1) * 100 if kind == "percent" else rows[i][1] - rows[i - n][1]
        past = [abs(move(i, 1)) for i in range(1, len(rows) - 1)]
        out.append({"name": name, "unit": unit, "kind": kind, "date": rows[-1][0], "value": rows[-1][1],
                    "day": round(move(-1, 1), 2), "week": round(move(-1, 5), 2),
                    "bigger_than": round(100 * mean(p < abs(move(-1, 1)) for p in past)),
                    "history": [[d, v] for d, v in rows[-90:]], "source": "FRED"})
    return out


def disasters() -> list[dict[str, Any]]:
    """Only orange and red alerts: events the UN and EU system expects to need outside help."""
    rows = get("https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP").json()["features"]
    kinds = {"EQ": "Earthquake", "TC": "Tropical cyclone", "FL": "Flood", "VO": "Volcano", "DR": "Drought", "WF": "Wildfire"}
    return [{"kind": kinds.get(p["eventtype"], p["eventtype"]), "level": p["alertlevel"], "name": p["name"], "country": p["country"],
             "lat": f["geometry"]["coordinates"][1], "lon": f["geometry"]["coordinates"][0], "from": p["fromdate"], "url": p["url"]["report"]}
            for f in rows if (p := f["properties"])["alertlevel"] in ("Orange", "Red") and p.get("iscurrent") == "true"]


def outages() -> list[dict[str, Any]]:
    """Countries where at least two independent measurements dropped in the last two days."""
    now = int(time.time())
    rows = get("https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events",
               **{"from": now - 172800, "until": now, "entityType": "country", "limit": 500}).json()["data"]
    seen: dict[str, dict[str, Any]] = {}
    for r in rows:
        if r["start"] < now - 172800:
            continue  # long-running, so not news
        o = seen.setdefault(r["location_name"], {"country": r["location_name"], "signals": set(), "start": r["start"], "hours": 0})
        o["signals"].add(r["datasource"])
        o["start"], o["hours"] = min(o["start"], r["start"]), max(o["hours"], round(r["duration"] / 3600, 1))
    return [{**o, "signals": sorted(o["signals"]), "start": datetime.fromtimestamp(o["start"], timezone.utc).isoformat()}
            for o in seen.values() if len(o["signals"]) >= 2]


def advisories() -> list[dict[str, Any]]:
    out = []
    for a in get("https://cadataapi.state.gov/api/TravelAdvisories").json():
        m = re.match(r"(.+?)\s*-\s*Level (\d)", a["Title"])
        if m:
            text = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", a["Summary"])).strip()
            out.append({"country": m[1].strip(), "level": int(m[2]), "updated": a["Updated"], "summary": text[:260], "url": a["Link"]})
    return out


def outbreaks() -> list[dict[str, Any]]:
    rows = get("https://www.who.int/api/news/diseaseoutbreaknews?$top=8&$orderby=PublicationDate%20desc").json()["value"]
    return [{"title": r["Title"], "published": r["PublicationDate"], "url": "https://www.who.int/emergencies/disease-outbreak-news/item" + r["ItemDefaultUrl"]} for r in rows]


def odds() -> list[dict[str, Any]]:
    """The most traded open question for each geopolitical event, skipping thin markets."""
    out, soon = [], datetime.now(timezone.utc) + timedelta(days=2)
    for e in get("https://gamma-api.polymarket.com/events", limit=100, closed="false", tag_slug="geopolitics", order="volume24hr", ascending="false").json():
        if (e.get("liquidity") or 0) < 50_000:
            continue
        rows = []
        for m in e["markets"]:
            if m.get("closed") or not m.get("outcomePrices") or not m.get("endDate") or json.loads(m["outcomes"])[0] != "Yes":
                continue
            if datetime.fromisoformat(m["endDate"].replace("Z", "+00:00")) > soon:
                rows.append((float(m.get("volume") or 0), m))
        if rows:
            m = max(rows, key=lambda r: r[0])[1]
            out.append({"id": m["id"], "question": m["question"], "chance": round(float(json.loads(m["outcomePrices"])[0]) * 100, 1),
                        "day": round((m.get("oneDayPriceChange") or 0) * 100, 1), "week": round((m.get("oneWeekPriceChange") or 0) * 100, 1),
                        "ends": m["endDate"], "traded": round(float(m.get("volume") or 0)), "url": f"https://polymarket.com/event/{e['slug']}"})
    return out


BETS = ["KXFEDDECISION", "KXCBDECISIONEU", "KXCBDECISIONENGLAND", "KXCBDECISIONJAPAN", "KXCBDECISIONCANADA", "KXRECSSNBER"]


def betting() -> list[dict[str, Any]]:
    """The next interest rate decisions, and US recession odds, on Kalshi, a regulated US exchange. Thin markets are skipped."""
    out = []
    for series in BETS:
        events = [e for e in get("https://api.elections.kalshi.com/trade-api/v2/events", series_ticker=series, status="open", with_nested_markets="true").json()["events"] if e.get("markets")]
        events.sort(key=lambda e: min(m["close_time"] for m in e["markets"]))
        for e in events[:1 if "DECISION" in series else 2]:
            if sum(float(m.get("open_interest_fp") or 0) for m in e["markets"]) < 20_000:
                continue
            top = max(e["markets"], key=lambda m: float(m.get("last_price_dollars") or 0))
            choice = (top.get("yes_sub_title") or "").strip()
            out.append({"id": top["ticker"], "question": f"{e['title'].rstrip('?')}: {choice[:1].lower() + choice[1:]}" if len(e["markets"]) > 1 else f"US recession in 20{top['ticker'][-2:]}", "chance": round(float(top["last_price_dollars"]) * 100, 1),
                        "ends": top["close_time"], "url": f"https://kalshi.com/markets/{series.lower()}"})
        time.sleep(0.3)
    if not out:
        raise ValueError("no odds returned")
    return out


def forecasts() -> list[dict[str, Any]]:
    """Expected deaths in fighting involving a state, averaged over the next three months (VIEWS)."""
    base = "https://api.viewsforecasting.org"
    runs = sorted(r for r in get(base + "/").json()["runs"] if re.fullmatch(r"fatalities003_\d{4}_\d\d_t01", r))[-2:]

    def load(run: str) -> dict[str, dict[str, Any]]:
        rows, page = [], 1
        while True:
            d = get(f"{base}/{run}/cm/sb", pagesize=1000, page=page).json()
            rows += d["data"]
            if page >= d["page_count"]:
                break
            page += 1
        got: dict[str, dict[str, Any]] = {}
        for r in rows:
            got.setdefault(r["isoab"], {"country": r["name"], "months": {}})["months"][r["month_id"]] = r["main_mean"]
        return got

    before, now = load(runs[0]), load(runs[1])
    out = []
    for iso, c in now.items():
        ids = sorted(c["months"])[1:4]  # the first month is already almost over
        old = [before[iso]["months"][i] for i in ids if iso in before and i in before[iso]["months"]]
        out.append({"iso": iso, "country": c["country"], "deaths": round(mean(c["months"][i] for i in ids), 1),
                    "before": round(mean(old), 1) if old else None, "run": runs[1]})
    return sorted(out, key=lambda r: r["deaths"], reverse=True)


def censorship() -> list[dict[str, Any]]:
    """Share of web tests that hit a confirmed block page over the last two days, by country (OONI volunteers)."""
    today = datetime.now(timezone.utc).date()
    rows = get("https://api.ooni.io/api/v1/aggregation", test_name="web_connectivity", since=(today - timedelta(days=2)).isoformat(), until=today.isoformat(), axis_x="probe_cc").json()["result"]
    return sorted(({"iso2": r["probe_cc"], "tests": r["measurement_count"], "blocked": round(100 * r["confirmed_count"] / r["measurement_count"], 1)}
                   for r in rows if r["measurement_count"] >= 500), key=lambda r: r["blocked"], reverse=True)


def sanctions() -> list[dict[str, Any]]:
    """Latest notices from the US Treasury's sanctions office."""
    rows = get("https://www.federalregister.gov/api/v1/documents.json", **{"per_page": 15, "order": "newest", "conditions[agencies][]": "foreign-assets-control-office"}).json()["results"]
    return [{"date": r["publication_date"], "title": r["title"], "summary": (r.get("abstract") or "")[:400], "url": r["html_url"]} for r in rows]


# How often each source is worth asking again, in minutes
SOURCES = {"money": (money, 180), "disasters": (disasters, 55), "outages": (outages, 55), "advisories": (advisories, 180), "outbreaks": (outbreaks, 360),
           "odds": (odds, 55), "betting": (betting, 175), "forecasts": (forecasts, 1440), "censorship": (censorship, 720), "sanctions": (sanctions, 180)}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(OUT, SOURCES)
