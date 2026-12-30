#!/usr/bin/env python3
"""Things with a position that change from day to day. No keys needed.

- displaced: people forced from their homes in the last 90 days (IDMC)
- volcanoes: this week's activity reports (Smithsonian and USGS)
- airspace: hazards reported to pilots worldwide, and US flight restrictions
- launches: the next rocket launches
- airports, borders, roads: delays now at US airports, US land borders and on London's main roads
"""

from __future__ import annotations

import html
import logging
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get

HAZARDS = {"VA": "Volcanic ash", "TC": "Tropical cyclone", "TS": "Thunderstorms", "TURB": "Severe turbulence", "ICE": "Severe icing", "MTW": "Mountain waves", "DS": "Dust storm", "SS": "Sandstorm"}
DAYS = 90


def middle(points: list[tuple[float, float]]) -> tuple[float, float]:
    """Middle of a small shape given as (lat, lon). Handles shapes that cross the date line."""
    lons = [lon for _, lon in points]
    if max(lons) - min(lons) > 180:
        lons = [lon + 360 if lon < 0 else lon for lon in lons]
    lon = (min(lons) + max(lons)) / 2
    lats = [lat for lat, _ in points]
    return round((min(lats) + max(lats)) / 2, 3), round(lon - 360 if lon > 180 else lon, 3)


def displaced() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    since = (datetime.now(timezone.utc).date() - timedelta(days=DAYS)).isoformat()
    rows = get("https://helix-tools-api.idmcdb.org/external-api/idus/last-180-days/", client_id="IDMCWSHSOLO009", format="json").json()
    out = [{"id": r["id"], "place": (r.get("locations_name") or r["country"]).split(";")[0].strip(), "country": r["country"], "iso": r["iso3"], "people": r["figure"],
            "cause": r["displacement_type"], "type": r.get("subtype") or r.get("type"), "date": r["displacement_date"], "event": r.get("event_name"), "source": r.get("sources"),
            "lat": r["latitude"], "lon": r["longitude"]}
           for r in rows if r["role"] == "Recommended figure" and r["displacement_date"] >= since and (r["figure"] or 0) >= 1 and r["latitude"] is not None]
    return out, {"days": DAYS}


def volcanoes() -> list[dict[str, Any]]:
    out = []
    for item in ET.fromstring(get("https://volcano.si.edu/news/WeeklyVolcanoRSS.xml").content).iter("item"):
        title = re.match(r"(.+?) \((.+?)\) - Report for (.+?)(?: - (.+))?$", item.findtext("title", "").strip())
        point = item.findtext("{http://www.georss.org/georss}point")
        if title and point:
            lat, lon = map(float, point.split())
            text = html.unescape(re.sub(r"<[^>]+>", " ", item.findtext("description", "")))
            out.append({"name": title[1], "country": title[2], "week": title[3], "status": title[4] or "Continuing activity", "lat": lat, "lon": lon,
                        "report": re.sub(r"\s+", " ", text).strip()[:420], "url": item.findtext("link")})
    return out


def airspace() -> list[dict[str, Any]]:
    out = []
    for r in get("https://aviationweather.gov/api/data/isigmet", format="json").json():
        shape = r.get("coords") or []
        shape = shape[0] if shape and isinstance(shape[0], list) else shape
        points = [(p["lat"], p["lon"]) for p in shape if p.get("lat") is not None]
        if points:
            lat, lon = middle(points)
            out.append({"kind": HAZARDS.get(r["hazard"], "Hazard"), "detail": r.get("qualifier"), "area": re.sub(r"^\w{4} ", "", r["firName"]).title(), "top": r.get("top"), "lat": lat, "lon": lon,
                        "until": datetime.fromtimestamp(r["validTimeTo"], timezone.utc).isoformat(), "source": "US Aviation Weather Center"})
    for f in get("https://tfr.faa.gov/geoserver/TFR/ows", service="WFS", version="1.1.0", request="GetFeature", typeName="TFR:V_TFR_LOC", outputFormat="application/json", srsname="EPSG:4326").json()["features"]:
        g, p = f["geometry"], f["properties"]
        ring = g["coordinates"][0] if g["type"] == "Polygon" else g["coordinates"][0][0]
        lat, lon = middle([(y, x) for x, y, *_ in ring])
        out.append({"kind": "US flight restriction", "detail": (p.get("LEGAL") or "").capitalize() or None, "area": p["TITLE"], "top": None, "lat": lat, "lon": lon, "until": None, "source": "US Federal Aviation Administration"})
    return out


def launches() -> list[dict[str, Any]]:
    return [{"name": r["name"], "when": r["net"], "purpose": (r.get("mission") or {}).get("type"), "by": (r.get("launch_service_provider") or {}).get("name"), "site": r["pad"]["name"],
             "place": (r["pad"].get("location") or {}).get("name"), "lat": float(r["pad"]["latitude"]), "lon": float(r["pad"]["longitude"])}
            for r in get("https://ll.thespacedevs.com/2.3.0/launches/upcoming/", limit=20).json()["results"] if r["pad"].get("latitude") is not None]


def airports() -> list[dict[str, Any]]:
    root, out = ET.fromstring(get("https://nasstatus.faa.gov/api/airport-status-information").content), []
    for group in root.iter("Delay_type"):
        kind = group.findtext("Name", "").replace(" Programs", "").replace(" Info", "")
        for el in group.iter():
            if el.find("ARPT") is not None:
                wait = el.findtext("Avg") or el.findtext("Arrival_Departure/Max") or el.findtext("End_Time") or el.findtext("Reopen")
                out.append({"airport": el.findtext("ARPT"), "kind": kind, "reason": el.findtext("Reason"), "wait": wait})
    return out


def borders() -> list[dict[str, Any]]:
    out = []
    for r in get("https://bwt.cbp.gov/api/bwtnew").json():
        wait = lambda lanes: int(v) if (v := r[lanes]["standard_lanes"].get("delay_minutes") or "").isdigit() else None
        cars, lorries = wait("passenger_vehicle_lanes"), wait("commercial_vehicle_lanes")
        if cars is not None or lorries is not None:
            out.append({"port": r["port_name"], "crossing": r["crossing_name"], "border": "CAN" if "Canad" in r["border"] else "MEX", "cars": cars, "lorries": lorries})
    return out


def roads() -> list[dict[str, Any]]:
    rows = get("https://api.tfl.gov.uk/Road/all/Disruption").json()
    return [{"place": r.get("location"), "severity": r["severity"], "kind": r.get("category"), "detail": (r.get("comments") or "")[:260]} for r in rows if r.get("severity") in ("Severe", "Serious")]


SOURCES = {"displaced": (displaced, 360), "volcanoes": (volcanoes, 720), "airspace": (airspace, 25), "launches": (launches, 180), "airports": (airports, 25), "borders": (borders, 55), "roads": (roads, 25)}

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "places_live.json", SOURCES)
