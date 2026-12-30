#!/usr/bin/env python3
"""What is overhead: orbits of working satellites (CelesTrak) and where the aurora is now (NOAA). No keys needed.

The orbits let the app work out where each satellite is at any second. They drift out of date over days, not minutes,
and CelesTrak asks people not to download them more often than they change.
"""

from __future__ import annotations

import csv
import io
import logging
import sys
import time
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get

# CelesTrak's own groups. A satellite in two groups keeps the first
GROUPS = [("stations", "Space station"), ("gps-ops", "Navigation"), ("glo-ops", "Navigation"), ("galileo", "Navigation"), ("beidou", "Navigation"), ("military", "Military"),
          ("weather", "Weather"), ("resource", "Earth observation"), ("planet", "Earth observation"), ("spire", "Earth observation"), ("sar", "Earth observation"), ("science", "Science"),
          ("starlink", "Internet"), ("oneweb", "Internet"), ("kuiper", "Internet"), ("qianfan", "Internet"), ("iridium-NEXT", "Communications"), ("globalstar", "Communications"), ("orbcomm", "Communications"),
          ("intelsat", "Communications"), ("ses", "Communications"), ("geo", "Communications")]
KEEP = ["OBJECT_NAME", "OBJECT_ID", "EPOCH", "MEAN_MOTION", "ECCENTRICITY", "INCLINATION", "RA_OF_ASC_NODE", "ARG_OF_PERICENTER", "MEAN_ANOMALY", "NORAD_CAT_ID", "BSTAR", "MEAN_MOTION_DOT", "MEAN_MOTION_DDOT"]


def satellites() -> tuple[list[list[Any]], dict[str, Any]]:
    out: dict[str, list[Any]] = {}
    for group, kind in GROUPS:
        try:
            text = get("https://celestrak.org/NORAD/elements/gp.php", GROUP=group, FORMAT="csv").text
        except requests.RequestException:
            continue  # CelesTrak refuses a repeat download until the data changes
        for r in csv.DictReader(io.StringIO(text)):
            if r.get("NORAD_CAT_ID") and r.get("MEAN_MOTION"):
                out.setdefault(r["NORAD_CAT_ID"], [r["OBJECT_NAME"], r["OBJECT_ID"], r["EPOCH"], *(float(r[k]) for k in KEEP[3:]), kind])
        time.sleep(1)
    if len(out) < 500:
        raise ValueError("too few satellites returned")
    return list(out.values()), {"fields": [*KEEP, "KIND"]}


def aurora() -> tuple[list[list[int]], dict[str, Any]]:
    d = get("https://services.swpc.noaa.gov/json/ovation_aurora_latest.json").json()
    return [c for c in d["coordinates"] if c[2] >= 4], {"for": d["Forecast Time"]}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "sky_live.json", {"satellites": (satellites, 720), "aurora": (aurora, 25)})
