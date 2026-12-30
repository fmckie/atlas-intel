#!/usr/bin/env python3
"""Public street and road cameras: London (TfL) and Finland (Fintraffic). Only places and picture addresses are kept."""

from __future__ import annotations

import logging
import sys
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get


def london() -> list[dict[str, Any]]:
    out = []
    for c in get("https://api.tfl.gov.uk/Place/Type/JamCam").json():
        p = {a["key"]: a["value"] for a in c["additionalProperties"]}
        if p.get("available") == "true" and p.get("imageUrl"):
            out.append({"id": c["id"], "name": c["commonName"], "lat": c["lat"], "lon": c["lon"], "image": p["imageUrl"], "video": p.get("videoUrl"), "view": p.get("view") or None, "source": "Transport for London"})
    return out


def finland() -> list[dict[str, Any]]:
    out = []
    for f in get("https://tie.digitraffic.fi/api/weathercam/v1/stations").json()["features"]:
        p, spots = f["properties"], [v["id"] for v in f["properties"]["presets"] if v.get("inCollection")]
        if p.get("collectionStatus") == "GATHERING" and spots:
            road, _, place = p["name"].partition("_")
            out.append({"id": p["id"], "name": f"{place.replace('_', ' ') or p['name']}, road {road.lstrip('ktvs') or road}", "lat": f["geometry"]["coordinates"][1], "lon": f["geometry"]["coordinates"][0],
                        "image": f"https://weathercam.digitraffic.fi/{spots[0]}.jpg", "video": None, "view": None, "source": "Fintraffic / digitraffic.fi, CC BY 4.0"})
    return out


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "cameras_live.json", {"london": (london, 720), "finland": (finland, 720)})
