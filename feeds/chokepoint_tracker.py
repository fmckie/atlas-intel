#!/usr/bin/env python3
"""Watch six shipping chokepoints for drops in traffic that the news also explains.

Two independent sources, neither needing a key:
- Ship counts: IMF PortWatch, daily, published about once a week.
- News coverage: GDELT, articles per day naming the chokepoint and a disruption.

A match needs BOTH to move away from what is normal for that chokepoint. A lot of
news about a place that is always in the news is not enough, and nor is a dip in
ships on its own. Results carry their evidence, not a confidence percentage.

Usage: python feeds/chokepoint_tracker.py
"""

from __future__ import annotations

import json
import logging
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from statistics import mean, median
from typing import Any

import requests

logger = logging.getLogger("atlas_intel.chokepoints")
DATA_DIR = Path(__file__).resolve().parent.parent / "dashboard" / "data"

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
    normal, best = median(before), 0.0
    for end in range(-NEWS_BEFORE + WEEK - 1, NEWS_AFTER + 1):
        days = [counts[d] for n in range(WEEK) if (d := first + timedelta(days=end - n)) in counts]
        if len(days) == WEEK:
            best = max(best, mean(days))
    return {"articles_week": round(best, 1), "articles_normal": round(normal, 1),
            "rose": best >= MIN_ARTICLES and best >= NEWS_RISE * max(normal, 1)}
