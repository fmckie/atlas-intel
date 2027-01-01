"""Betting odds for the big graphs: what can be opened, and one question's full history with the headlines around it.

Polymarket and Kalshi both publish every past price for free, so Atlas draws its own graphs. Polymarket has the wars.
Kalshi, a regulated US exchange, has none, but has interest rates and recessions.
"""

from __future__ import annotations

import json
import re
import threading
import time
from typing import Any

from feeds.briefing import load, stories
from feeds.common import get
from feeds.conflicts import KNOWN
from feeds.situations import DAY, once_trading, plain, when

KALSHI = "https://api.elections.kalshi.com/trade-api/v2"
FRESH = 120  # seconds one answer serves every open page
FINE = 3 * DAY  # the last three days are drawn every 15 minutes, and everything before that every hour
ECONOMY = r"\b(?:fed|federal reserve|interest rates?|rate (?:cut|hike|rise)s?|inflation|recession|central bank|ecb|bank of (?:england|japan|canada)|jobs report|unemployment)\b"
_kept: dict[str, tuple[float, dict[str, Any]]] = {}
_lock = threading.Lock()


def questions() -> list[dict[str, Any]]:
    """Everything that can be opened, in groups. The chance is left out of none of them: the page decides what to hide."""
    out, seen = [], set()

    def add(source: str, ident: str, ask: str, group: str, url: str, chance: float | None, traded: float, ends: float, about: str | None = None) -> None:
        if f"{source}:{ident}" not in seen:
            seen.add(f"{source}:{ident}")
            out.append({"source": source, "id": ident, "ask": ask, "group": group, "url": url, "chance": chance, "traded": traded, "ends": ends, "about": about})

    for s in stories():
        for b in s["bets"]:
            if not b["settled"]:
                add("polymarket", b["id"], plain(b), s["name"], b["url"], b["history"][-1][1], b["traded"], b["ends"], s["id"])
    world = load("world_live.json")
    for o in world.get("odds", {}).get("rows", []):
        add("polymarket", o["id"], plain({"theme": "", "question": o["question"]}), "Elsewhere in the world", o["url"], o["chance"], o["traded"], when(o["ends"]))
    for o in world.get("betting", {}).get("rows", []):
        add("kalshi", o["id"], f"{o['question'].rstrip('?')}?", "Interest rates and recession", o["url"], o["chance"], 0, when(o["ends"]))
    return out


def polymarket(ident: str) -> dict[str, Any]:
    m = get(f"https://gamma-api.polymarket.com/markets/{ident}").json()
    token, now = json.loads(m["clobTokenIds"])[0], int(time.time())
    read = lambda **q: [[r["timestamp"], round(r["price"] * 100, 1)] for r in get("https://data-api.polymarket.com/v2/prices-history", tokenId=token, limit=1000, **q).json()["data"]]
    fine = read(start=now - FINE, end=now, bucketSeconds=900)
    line = once_trading([*(p for p in read(interval="max", bucketSeconds=3600) if not fine or p[0] < fine[0][0]), *fine])
    settled = None
    if m.get("closed"):
        settled = {"at": when(m["closedTime"]) if m.get("closedTime") else when(m["endDate"]), "yes": float(json.loads(m["outcomePrices"])[0]) > 0.5}
    elif line:
        line = [*(p for p in line if p[0] < now - 60), [now, round(float(json.loads(m["outcomePrices"])[0]) * 100, 1)]]
    event = (m.get("events") or [{}])[0]
    return {"question": m["question"], "line": line, "traded": round(float(m.get("volume") or 0)), "ends": when(m["endDate"]), "settled": settled, "disputed": m.get("umaResolutionStatus") == "disputed",
            "url": f"https://polymarket.com/event/{event['slug']}" if event.get("slug") else f"https://polymarket.com/market/{m['slug']}", "by": "Polymarket"}


def kalshi(ticker: str) -> dict[str, Any]:
    m = get(f"{KALSHI}/markets/{ticker}").json()["market"]
    series, now, line = ticker.split("-")[0], int(time.time()), []
    for c in get(f"{KALSHI}/series/{series}/markets/{ticker}/candlesticks", start_ts=now - 60 * DAY, end_ts=now, period_interval=60).json()["candlesticks"]:
        p = c["price"].get("close_dollars") or c["price"].get("previous_dollars")
        if p:
            line.append([c["end_period_ts"], round(float(p) * 100, 1)])
    return {"question": m["title"], "line": line, "traded": round(float(m.get("volume_fp") or 0)), "ends": when(m["close_time"]), "settled": None, "disputed": False, "url": f"https://kalshi.com/markets/{series.lower()}", "by": "Kalshi"}


def headlines(q: dict[str, Any] | None, question: str) -> tuple[list[dict[str, Any]], float | None]:
    """Headlines that could go with a question, and when Atlas began saving them."""
    story = next((s for s in stories() if q and s["id"] == q["about"]), None)
    if not story:
        story = next((s for s in stories() for k in KNOWN if k["id"] == s["id"] and re.search(k["bets"], question, re.I)), None)
    if story:
        news = story["news"]
        return [{k: h[k] for k in ("title", "url", "outlet", "country", "published")} for h in news], min((h["kept"] for h in news if h.get("kept")), default=None)
    rows = load("headlines_live.json").get("rows", [])
    if re.search(ECONOMY, question, re.I):
        pattern = ECONOMY
    else:
        names = [w for w in re.findall(r"(?<=\s)[A-Z][a-z]{3,}", question) if w not in ("January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December", "Will")]
        if not names:
            return [], None
        pattern = rf"\b(?:{'|'.join(map(re.escape, names[:2]))})"
    found = [h for h in rows if re.search(pattern, h["title"], re.I)]
    return [{k: h[k] for k in ("title", "url", "outlet", "country", "published")} for h in found], min((when(h["published"]) for h in rows), default=None)


def graph(source: str, ident: str) -> dict[str, Any]:
    key = f"{source}:{ident}"
    with _lock:
        if key in _kept and time.time() - _kept[key][0] < FRESH:
            return _kept[key][1]
    q = next((x for x in questions() if x["source"] == source and x["id"] == ident), None)
    data = polymarket(ident) if source == "polymarket" else kalshi(ident)
    news, began = headlines(q, data["question"])
    asked = q["ask"] if q else plain({"theme": "", "question": data["question"]})
    out = {**data, "source": source, "id": ident, "ask": asked, "headlines": news, "began": began}
    with _lock:
        if len(_kept) > 200:
            _kept.clear()
        _kept[key] = (time.time(), out)
    return out
