#!/usr/bin/env python3
"""Military activity from public sources, none needing a key.

- aircraft: military aircraft broadcasting their position now (adsb.lol). Many switch this off, so absence means nothing.
- fleet: US Navy groups by sea area (USNI News). Approximate, and only as recent as the date shown.
- conflict: individual violent events recorded by Uppsala University (UCDP). Preliminary, and weeks behind.
- gps: places where aircraft reported poor GPS accuracy yesterday (gpsjam.org), a common sign of jamming.
"""

from __future__ import annotations

import csv
import html
import io
import logging
import re
import sys
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import h3
import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get

AREAS = {
    "philippine sea": (20, 132), "south china sea": (14, 114), "east china sea": (29, 125), "sea of japan": (39, 134), "japan": (34.5, 139.5),
    "mediterranean": (35, 18), "eastern mediterranean": (34, 31), "red sea": (20, 38.5), "arabian sea": (17, 63), "gulf of oman": (24.8, 58.6),
    "persian gulf": (26.8, 51.8), "gulf of aden": (12.3, 47.5), "indian ocean": (-5, 75), "eastern pacific": (28, -122), "western pacific": (18, 145),
    "western atlantic": (33, -72), "north atlantic": (50, -30), "atlantic": (36, -45), "caribbean": (16, -74), "gulf of mexico": (25.5, -90),
    "gulf of america": (25.5, -90), "florida straits": (24, -81), "baltic": (57.5, 19.5), "north sea": (56, 3), "norwegian sea": (67, 4),
    "mayport": (30.4, -81.4), "norfolk": (36.95, -76.33), "san diego": (32.7, -117.2), "singapore": (1.3, 103.9), "guam": (13.45, 144.7), "hawaii": (21.35, -157.95),
}
SHIPS = {"CVN": "aircraft carrier", "LHA": "amphibious assault ship", "LHD": "amphibious assault ship", "LPD": "amphibious transport ship", "LSD": "dock landing ship",
         "DDG": "destroyer", "CG": "cruiser", "LCS": "littoral combat ship", "SSGN": "cruise missile submarine", "SSN": "attack submarine", "ESB": "sea base ship"}
VIOLENCE = {"1": "Fighting involving a state", "2": "Fighting between armed groups", "3": "Attack on civilians"}


def aircraft() -> list[dict[str, Any]]:
    out = []
    for a in get("https://api.adsb.lol/v2/mil").json()["ac"]:
        if "lat" not in a or a.get("seen_pos", 0) > 120:
            continue
        height = a.get("alt_baro")
        out.append({"icao24": a["hex"], "callsign": (a.get("flight") or "").strip() or None, "type": a.get("t"), "registration": a.get("r"),
                    "lat": a["lat"], "lon": a["lon"], "alt": round(height * 0.3048) if isinstance(height, (int, float)) else 0,
                    "on_ground": height == "ground", "speed": a.get("gs"), "heading": a.get("track"), "category": "military"})
    if not out:
        raise ValueError("no aircraft returned")
    return out


def fleet() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    feed = get("https://news.usni.org/category/fleet-tracker/feed").text
    item = next(i for i in re.findall(r"<item>.*?</item>", feed, re.S) if "Fleet and Marine Tracker" in i)
    published = parsedate_to_datetime(re.search(r"<pubDate>(.*?)</pubDate>", item)[1]).date().isoformat()
    link = re.search(r"<link>(.*?)</link>", item)[1]
    parts = re.split(r"<h[1-6][^>]*>(.*?)</h[1-6]>", html.unescape(re.search(r"<content:encoded>(.*?)</content:encoded>", item, re.S)[1]), flags=re.S)
    text = lambda t: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", t)).strip()
    groups: dict[str, dict[str, str]] = {}
    place = None
    for title, body in zip(parts[1::2], parts[2::2]):
        title = text(title)
        if title.lower().startswith("in "):
            place = re.sub(r"^In (the )?", "", title).strip(" .")
        if not place:
            continue
        body = re.sub(r"<figcaption.*?</figcaption>|<(p|div)[^>]*caption[^>]*>.*?</\1>", " ", body, flags=re.S)  # photo captions name ships elsewhere
        for name, code, number in re.findall(r"USS ([A-Z][\w .'’-]{2,34}?) ?\(([A-Z]{2,4})-(\d+)\)", text(body)):
            if code in SHIPS:
                groups.setdefault(place, {})[f"USS {name.strip()} ({code}-{number})"] = SHIPS[code]
    rows = []
    for place, ships in groups.items():
        key = max((k for k in AREAS if k in place.lower()), key=len, default=None)
        rows.append({"area": place, "ships": [{"name": n, "kind": k} for n, k in ships.items()], "carrier": "aircraft carrier" in ships.values(),
                     "lat": AREAS[key][0] if key else None, "lon": AREAS[key][1] if key else None})
    if not rows:
        raise ValueError("fleet page layout has changed")
    return rows, {"published": published, "url": link}


def conflict() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    now = datetime.now(timezone.utc)
    for back in range(4):
        month = (now.replace(day=15) - timedelta(days=30 * back))
        try:
            # The file is UTF-8 but the server doesn't say so, which would garble accents
            text = get(f"https://ucdp.uu.se/downloads/candidateged/GEDEvent_v{month:%y}_0_{month.month}.csv").content.decode("utf-8-sig", "replace")
        except requests.HTTPError:
            continue
        rows = [r for r in csv.DictReader(io.StringIO(text)) if r.get("latitude")]
        if rows:
            break
    else:
        raise ValueError("no recent UCDP file")
    known = lambda side: "an unidentified group" if side.startswith("XXX") else re.sub(r" \((?:Soviet Union|North Yemen|Zaire)\)", "", side)
    out = [{"id": r["id"], "country": re.sub(r" \(.*\)", "", r["country"]), "place": r["where_coordinates"], "lat": float(r["latitude"]), "lon": float(r["longitude"]),
            "date": r["date_start"][:10], "kind": VIOLENCE.get(r["type_of_violence"], "Violence"), "sides": [known(r["side_a"]), known(r["side_b"])],
            "deaths": int(r["best"] or 0), "headline": (r.get("source_headline") or "")[:200]} for r in rows]
    return out, {"from": min(r["date"] for r in out), "to": max(r["date"] for r in out)}


def gps() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    days = [r for r in csv.DictReader(io.StringIO(get("https://gpsjam.org/data/manifest.csv").text)) if r["suspect"] != "true"]
    day = days[-1]["date"]
    out = []
    for r in csv.DictReader(io.StringIO(get(f"https://gpsjam.org/data/{day}-h3_4.csv").text)):
        good, bad = int(r["count_good_aircraft"]), int(r["count_bad_aircraft"])
        if bad >= 3 and bad / (good + bad) > 0.1:  # gpsjam's own "high" level, ignoring one or two faulty aircraft
            lat, lon = h3.cell_to_latlng(r["hex"])
            out.append({"lat": round(lat, 3), "lon": round(lon, 3), "affected": bad, "aircraft": good + bad})
    return out, {"date": day}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "military_watch.json", {"aircraft": (aircraft, 4), "fleet": (fleet, 720), "conflict": (conflict, 1440), "gps": (gps, 360)})
