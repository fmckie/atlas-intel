#!/usr/bin/env python3
"""Watch six shipping chokepoints for drops in traffic that the news also explains.

Two independent sources, neither needing a key:
- Ship counts: IMF PortWatch, daily, published about once a week.
- News coverage: GDELT, articles per day naming the chokepoint and a disruption.

A match needs BOTH to move away from what is normal for that chokepoint. A lot of
news about a place that is always in the news is not enough, and nor is a dip in
ships on its own. Results carry their evidence, not a confidence percentage.

PortWatch reads ships' own signals, so it misses ships that switch them off. In the Strait
of Hormuz that is most of them, so its row also carries the UK maritime agency's count.

Usage: python feeds/chokepoint_tracker.py
"""

from __future__ import annotations

import json
import logging
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import mean, median
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA as DATA_DIR
from feeds.hormuz import verified

logger = logging.getLogger("atlas_intel.chokepoints")

PORTWATCH = (
    "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/"
    "Daily_Chokepoints_Data/FeatureServer/0/query"
)
GDELT = "https://api.gdeltproject.org/api/v2/doc/doc"
DISRUPTION = (
    "(attack OR blockade OR closure OR closed OR blocked OR disruption OR suspended "
    "OR grounded OR mines OR drought OR storm)"
)

CHOKEPOINTS: dict[str, dict[str, Any]] = {
    "chokepoint1": {"name": "Suez Canal", "lat": 30.6, "lon": 32.3, "query": '"Suez Canal"'},
    "chokepoint2": {"name": "Panama Canal", "lat": 9.1, "lon": -79.7, "query": '"Panama Canal"'},
    "chokepoint3": {"name": "Bosporus Strait", "lat": 41.1, "lon": 29.1,
                    "query": '(Bosphorus OR Bosporus OR "Turkish Straits")'},
    "chokepoint4": {"name": "Bab el-Mandeb Strait", "lat": 12.6, "lon": 43.3,
                    "query": '("Bab el-Mandeb" OR "Red Sea")'},
    "chokepoint5": {"name": "Malacca Strait", "lat": 2.5, "lon": 101.3,
                    "query": '("Strait of Malacca" OR "Malacca Strait")'},
    "chokepoint6": {"name": "Strait of Hormuz", "lat": 26.6, "lon": 56.3, "query": '"Strait of Hormuz"'},
}

# The rule. Fixed before it was tested against history: see tests/test_chokepoints.py.
WEEK = 7                # days averaged, so one quiet day can't trigger anything
BASELINE_DAYS = 90      # what "normal" is measured over
DROP = 0.70             # flag when the week is below 70% of normal
MIN_SHIPS = 15          # ignore chokepoints whose normal is too small to judge
JOIN_DAYS = 14          # dips closer together than this are one event
NEWS_BEFORE, NEWS_AFTER = 14, 7   # days either side of the drop to look for news
NEWS_RISE = 3.0         # coverage must reach three times its own normal
MIN_ARTICLES = 5        # and at least this many articles a day

Series = list[tuple[str, float]]  # [("2026-03-04", 58), ...], one row per day, oldest first


def find_drops(ships: Series) -> list[dict[str, Any]]:
    """Every period when a week's average fell below 70% of the previous 90 days."""
    drops: list[dict[str, Any]] = []
    for i in range(BASELINE_DAYS + WEEK - 1, len(ships)):
        week = mean(v for _, v in ships[i - WEEK + 1 : i + 1])
        normal = median(v for _, v in ships[i - WEEK + 1 - BASELINE_DAYS : i - WEEK + 1])
        if normal < MIN_SHIPS or week >= DROP * normal:
            continue
        day = ships[i][0]
        if drops and (date.fromisoformat(day) - date.fromisoformat(drops[-1]["end"])).days <= JOIN_DAYS:
            last = drops[-1]
            last["end"] = day
            if week / normal < last["ships_week"] / last["ships_normal"]:
                last.update(ships_week=round(week, 1), ships_normal=round(normal, 1), lowest=day)
        else:
            drops.append({"start": day, "end": day, "lowest": day,
                          "ships_week": round(week, 1), "ships_normal": round(normal, 1)})
    return drops


def news_rise(articles: Series, start: str) -> dict[str, Any] | None:
    """Did coverage of this chokepoint rise well above its own normal around `start`?"""
    first = date.fromisoformat(start)
    counts = {date.fromisoformat(d): v for d, v in articles}
    before = [counts[d] for n in range(NEWS_BEFORE + 1, NEWS_BEFORE + 1 + BASELINE_DAYS)
              if (d := first - timedelta(days=n)) in counts]
    if len(before) < BASELINE_DAYS // 2:
        return None  # not enough history to know what normal is
    normal, best = median(before), -1.0
    for end in range(-NEWS_BEFORE + WEEK - 1, NEWS_AFTER + 1):
        days = [counts[d] for n in range(WEEK) if (d := first + timedelta(days=end - n)) in counts]
        if len(days) == WEEK:
            best = max(best, mean(days))
    if best < 0:
        return None  # GDELT has gaps; an incomplete week proves nothing either way
    return {"articles_week": round(best, 1), "articles_normal": round(normal, 1),
            "rose": best >= MIN_ARTICLES and best >= NEWS_RISE * max(normal, 1)}


def assess(ships: Series, articles: Series | None) -> dict[str, Any]:
    """Where one chokepoint stands today: ships now, last year, and any current drop."""
    today = date.fromisoformat(ships[-1][0])
    counts = {date.fromisoformat(d): v for d, v in ships}
    year = [counts[d] for n in range(WEEK) if (d := today - timedelta(days=365 + n)) in counts]
    now, last_year = mean(v for _, v in ships[-WEEK:]), mean(year) if year else None
    out: dict[str, Any] = {"as_of": ships[-1][0], "ships_week": round(now, 1),
                           "ships_year_ago": round(last_year, 1) if last_year else None,
                           "weekly": [[ships[i][0], round(mean(v for _, v in ships[i - WEEK + 1 : i + 1]), 1)]
                                      for i in range(len(ships) - 1, WEEK - 2, -WEEK)][::-1],
                           "drop": None, "news": None}
    drops = find_drops(ships)
    if drops and (today - date.fromisoformat(drops[-1]["end"])).days <= JOIN_DAYS:
        out["drop"] = drops[-1]
        out["news"] = news_rise(articles, drops[-1]["start"]) if articles else None
    if out["drop"] and out["news"] and out["news"]["rose"]:
        out["status"] = "match"
    elif out["drop"]:
        out["status"] = "drop_only" if out["news"] else "drop_news_unknown"
    elif last_year and last_year >= MIN_SHIPS and now < DROP * last_year:
        out["status"] = "still_low"
    else:
        out["status"] = "normal"
    return out


def _get(url: str, params: dict[str, Any], tries: int = 6, wait: int = 40) -> dict[str, Any]:
    """Both services limit request rates, so wait and retry rather than give up."""
    for attempt in range(tries):
        try:
            data = requests.get(url, params=params, timeout=60).json()
            if "error" not in data:
                return data
            reason = data["error"].get("code")
        except (requests.RequestException, ValueError) as exc:
            reason = type(exc).__name__
        logger.info("Waiting to retry (%s, attempt %d)", reason, attempt + 1)
        if attempt < tries - 1:
            time.sleep(wait)
    raise RuntimeError(f"No usable answer from {url.split('/')[2]}")


def fetch_ships(port: str, days: int = 500) -> Series:
    since = (datetime.now(timezone.utc).date() - timedelta(days=days)).isoformat()
    data = _get(PORTWATCH, {"where": f"portid='{port}' AND date >= DATE '{since}'", "f": "json",
                            "outFields": "date,n_total", "orderByFields": "date ASC", "resultRecordCount": 2000})
    return [(f["attributes"]["date"], f["attributes"]["n_total"]) for f in data["features"]]


def fetch_news(query: str, start: str) -> Series:
    first = date.fromisoformat(start) - timedelta(days=NEWS_BEFORE + BASELINE_DAYS + 2)
    last = min(date.fromisoformat(start) + timedelta(days=NEWS_AFTER + 1), datetime.now(timezone.utc).date())
    data = _get(GDELT, {"query": f"{query} {DISRUPTION} sourcelang:english", "mode": "timelinevolraw", "format": "json",
                        "startdatetime": f"{first:%Y%m%d}000000", "enddatetime": f"{last:%Y%m%d}235959"}, wait=20)
    rows = data["timeline"][0]["data"] if data.get("timeline") else []
    return [(f"{r['date'][:4]}-{r['date'][4:6]}-{r['date'][6:8]}", r["value"]) for r in rows]


def last_verified() -> dict[str, Any] | None:
    """The newest verified count for Hormuz, or the last one fetched if it can't be reached now."""
    try:
        return verified()
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        logger.warning("Verified Hormuz count unavailable (%s): keeping the last one", type(exc).__name__)
    try:
        old = json.loads((DATA_DIR / "chokepoints_live.json").read_text(encoding="utf-8"))["chokepoints"]
        return next((c.get("verified") for c in old if c["name"] == "Strait of Hormuz"), None)
    except (OSError, ValueError, KeyError):
        return None


def run() -> bool:
    """Refresh chokepoints_live.json. Keeps the last real file if ship data fails."""
    results = []
    for port, info in CHOKEPOINTS.items():
        try:
            ships = fetch_ships(port)
            if len(ships) < BASELINE_DAYS + WEEK:
                raise RuntimeError("not enough ship history")
        except RuntimeError as exc:
            logger.error("%s: %s. Keeping the last real data", info["name"], exc)
            return False
        row = assess(ships, None)
        if row["drop"]:
            try:
                row = assess(ships, fetch_news(info["query"], row["drop"]["start"]))
            except RuntimeError as exc:
                logger.warning("%s: news check unavailable (%s)", info["name"], exc)
        if info["name"] == "Strait of Hormuz":
            row["verified"] = last_verified()
        results.append({"name": info["name"], "lat": info["lat"], "lon": info["lon"], **row})
        logger.info("%s: %s, %.0f ships a day", info["name"], row["status"], row["ships_week"])
        time.sleep(5)
    out = {"generated_at": datetime.now(timezone.utc).isoformat(), "chokepoints": results,
           "sources": {"ships": "IMF PortWatch", "verified": "UKMTO, through straits.live", "news": "GDELT"}}
    (DATA_DIR / "chokepoints_live.json").write_text(json.dumps(out, indent=2))
    return True


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    raise SystemExit(0 if run() else 1)
