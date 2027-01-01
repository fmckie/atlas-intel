#!/usr/bin/env python3
"""Live ships in the northern Baltic, from Fintraffic's open AIS service.

No key needed. Data: Fintraffic / digitraffic.fi, licence CC BY 4.0.
Usage: python feeds/ship_tracker.py
"""

from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA

OUT = DATA / "vessel_live.json"
API = "https://meri.digitraffic.fi/api/ais/v1"
HEADERS = {"Digitraffic-User": "fmckie/atlas-intel", "Accept-Encoding": "gzip"}
MAX_AGE = 3600  # seconds: ignore ships not heard from in the last hour

EXACT = {30: "Fishing boat", 31: "Tug", 32: "Tug", 33: "Dredger", 34: "Diving vessel", 35: "Military vessel",
         36: "Sailing boat", 37: "Pleasure boat", 50: "Pilot boat", 51: "Search and rescue", 52: "Tug",
         53: "Port tender", 55: "Law enforcement"}
GROUP = {4: "High-speed craft", 6: "Passenger ship", 7: "Cargo ship", 8: "Tanker"}
STATUS = {0: "Under way", 1: "At anchor", 2: "Not under command", 3: "Restricted movement", 4: "Limited by depth",
          5: "Moored", 6: "Aground", 7: "Fishing", 8: "Under sail"}
# First three digits of a ship's MMSI number give the country it is registered in
FLAGS = {"Denmark": "219 220", "Finland": "230", "Sweden": "265 266", "Estonia": "276", "Latvia": "275",
         "Lithuania": "277", "Russia": "273", "Poland": "261", "Germany": "211 218", "Netherlands": "244 245 246",
         "Norway": "257 258 259", "Liberia": "636 637", "Marshall Islands": "538", "Hong Kong": "477",
         "Panama": "351 352 353 354 355 356 357 370 371 372 373 374", "Malta": "215 229 248 249 256",
         "Cyprus": "209 210 212", "Antigua and Barbuda": "304 305", "Singapore": "563 564 565 566",
         "United Kingdom": "232 233 234 235", "Greece": "237 239 240 241", "Portugal": "255 263",
         "Bahamas": "308 309 311", "Belgium": "205", "France": "226 227 228", "Italy": "247", "Gibraltar": "236",
         "China": "412 413 414"}
FLAG = {mid: name for name, mids in FLAGS.items() for mid in mids.split()}


def eta(packed: int | None) -> str | None:
    """AIS packs an arrival time into 20 bits: month, day, hour, minute."""
    if not packed:
        return None
    month, day, hour, minute = packed >> 16 & 15, packed >> 11 & 31, packed >> 6 & 31, packed & 63
    if not (1 <= month <= 12 and 1 <= day <= 31 and hour < 24 and minute < 60):
        return None
    return f"{day} {'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()[month - 1]}, {hour:02d}:{minute:02d} UTC"


def build(locations: list[dict[str, Any]], details: list[dict[str, Any]], now: float) -> list[dict[str, Any]]:
    known, ships = {d["mmsi"]: d for d in details}, []
    for item in locations:
        p, d = item["properties"], known.get(item["mmsi"])
        seen = p["timestampExternal"] / 1000
        if not d or not (d.get("name") or "").strip() or now - seen > MAX_AGE:
            continue
        kind, lon_lat = d.get("shipType") or 0, item["geometry"]["coordinates"]
        length = (d.get("referencePointA") or 0) + (d.get("referencePointB") or 0)
        width = (d.get("referencePointC") or 0) + (d.get("referencePointD") or 0)
        heading = p["heading"] if p["heading"] < 360 else p["cog"] if p["cog"] < 360 else None
        ships.append({
            "mmsi": item["mmsi"], "imo": d.get("imo") or None, "name": d["name"].strip(),
            "callsign": (d.get("callSign") or "").strip() or None, "flag": FLAG.get(str(item["mmsi"])[:3]),
            "lat": lon_lat[1], "lon": lon_lat[0], "type": EXACT.get(kind) or GROUP.get(kind // 10) or "Other vessel",
            "speed": p["sog"] if p["sog"] < 102 else None, "heading": heading, "status": STATUS.get(p["navStat"]),
            "destination": (d.get("destination") or "").strip() or None, "eta": eta(d.get("eta")),
            "draught": d["draught"] / 10 if d.get("draught") else None, "length": length or None, "width": width or None,
            "last_seen": datetime.fromtimestamp(seen, timezone.utc).isoformat(),
        })
    return ships


def main() -> None:
    get = lambda path: requests.get(f"{API}/{path}", headers=HEADERS, timeout=40)
    try:
        spots, details = get("locations"), get("vessels")
        spots.raise_for_status(), details.raise_for_status()
        ships = build(spots.json()["features"], details.json(), time.time())
    except (requests.RequestException, ValueError, KeyError) as exc:
        raise SystemExit(f"Ship data unavailable ({type(exc).__name__}): keeping the last real data")
    if not ships:
        raise SystemExit("No ships returned: keeping the last real data")
    OUT.write_text(json.dumps({"generated_at": datetime.now(timezone.utc).isoformat(), "area": "Northern Baltic Sea",
                               "source": "Fintraffic / digitraffic.fi, CC BY 4.0", "count": len(ships), "vessels": ships}))
    print(f"Saved {len(ships)} ships")


if __name__ == "__main__":
    main()
