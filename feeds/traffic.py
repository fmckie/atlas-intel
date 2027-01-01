"""What's moving in a city right now: buses, trams, trains and ferries, and how busy the roads are.

No free source gives the position of every car, so Atlas never draws cars. It draws two things that are published:
- Vehicles, from live arrival times or the timetable. Each one's place between two stops is worked out from the time.
- Roads, from sensors or traffic control centres, in the cities that publish them openly.
"""

from __future__ import annotations

import csv
import io
import json
import math
import re
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable

import requests

from feeds.common import HEADERS, get

AGO = "%Y-%m-%dT%H:%M:%SZ"
NICE = {"SUBWAY": "Underground", "TRAM": "Tram", "BUS": "Bus", "COACH": "Coach", "FERRY": "Ferry", "AIRPLANE": "", "FUNICULAR": "Funicular", "AERIAL_LIFT": "Cable car"}
_kept: dict[str, tuple[float, Any]] = {}
_streets: dict[tuple[int, int, int, int], list[list[float]]] = {}  # the way buses go between two stops, learned from timetables as they're read


def keep(key: str, seconds: float, make: Callable[[], Any]) -> Any:
    """One answer serves every open page until it's too old."""
    if key in _kept and time.time() - _kept[key][0] < seconds:
        return _kept[key][1]
    if len(_kept) > 300:
        _kept.clear()
    _kept[key] = (time.time(), make())
    return _kept[key][1]


# --- Vehicles ---------------------------------------------------------------------------------------------------------

def unpack(text: str) -> list[list[float]]:
    """A line in Google's compact form, as [longitude, latitude]."""
    out, i, at = [], 0, [0, 0]
    while i < len(text):
        for k in (0, 1):
            shift = value = 0
            while True:
                b = ord(text[i]) - 63
                i += 1
                value |= (b & 31) << shift
                shift += 5
                if b < 32:
                    break
            at[k] += ~(value >> 1) if value & 1 else value >> 1
        out.append([round(at[1] / 1e5, 5), round(at[0] / 1e5, 5)])
    return out


def transit(south: float, west: float, north: float, east: float) -> list[dict[str, Any]]:
    """Every public transport vehicle due to be between two stops here in the next three minutes (Transitous)."""
    now = datetime.now(timezone.utc)
    r = requests.get("https://api.transitous.org/api/v5/map/trips", timeout=25, headers=HEADERS,
                     params={"min": f"{south},{west}", "max": f"{north},{east}", "startTime": now.strftime(AGO), "endTime": (now + timedelta(minutes=3)).strftime(AGO), "zoom": 15})
    r.raise_for_status()
    out = []
    for t in r.json():
        kind = NICE.get(t["mode"], "Train")
        if not kind or not t.get("polyline"):
            continue
        line = (t.get("trips") or [{}])[0]
        out.append({"id": f"{line.get('tripId')}:{t['departure']}", "kind": kind, "line": line.get("displayName") or "", "from": t["from"]["name"], "to": t["to"]["name"], "start": stamp(t["departure"]), "end": stamp(t["arrival"]),
                    "live": bool(t.get("realTime")), "late": round((stamp(t["arrival"]) - stamp(t.get("scheduledArrival") or t["arrival"])) / 60), "color": f"#{t['routeColor']}" if re.fullmatch(r"[0-9a-fA-F]{6}", t.get("routeColor") or "") else None, "path": unpack(t["polyline"])})
    return out


def stamp(text: str) -> float:
    return datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp()


def london_buses(lat: float, lng: float, reach: int) -> list[list[Any]]:
    """Transport for London's live countdown to each stop. One row for each bus and stop."""
    text = get("https://countdown.api.tfl.gov.uk/interfaces/ura/instant_V1", Circle=f"{lat},{lng},{reach}",
               ReturnList="StopPointName,LineName,DestinationText,VehicleID,RegistrationNumber,EstimatedTime,Latitude,Longitude").text
    return [r for line in text.strip().splitlines() if (r := json.loads(line))[0] == 1]


def metres(a: list[float], b: list[float]) -> float:
    return math.hypot((a[0] - b[0]) * 111_320 * math.cos(math.radians(a[1])), (a[1] - b[1]) * 110_540)


def read_buses(rows: list[list[Any]], before: list[dict[str, Any]], streets: list[list[list[float]]], now: float) -> list[dict[str, Any]]:
    """The live feed only lists stops a bus hasn't reached yet, so the stop it has just left comes from the last answer.

    The first time a bus is seen, other buses on the same route show where it must have come from. `streets` are the lines
    buses follow on the timetable, used when one joins the same two stops. Otherwise it's a straight line.
    """
    buses: dict[str, list[list[Any]]] = defaultdict(list)
    for r in rows:  # [1, stop, lat, lng, line, destination, vehicle, registration, due]
        buses[f"{r[7]}:{r[4]}"].append(r)
    for stops in buses.values():
        stops.sort(key=lambda r: r[8])
    # Buses further back on the same route show which stop comes before which, and how long that stretch takes
    earlier: dict[tuple[str, str, str], tuple[list[Any], float]] = {}
    for stops in buses.values():
        for a, b in zip(stops, stops[1:]):
            if 0 < b[8] - a[8] < 6 * 60_000 and (a[2], a[3]) != (b[2], b[3]):
                earlier[(b[4], b[5], b[1])] = (a, b[8] - a[8])
    known = {v["bus"] for v in before if v.get("bus") and v["start"] <= now < v["end"] + 120}
    out = []
    for key, stops in buses.items():
        last = earlier.get((stops[0][4], stops[0][5], stops[0][1]))
        if last and key not in known and now < stops[0][8] / 1000 < now + last[1] / 1000:
            stops.insert(0, [*last[0][:6], *stops[0][6:8], stops[0][8] - last[1]])
        for a, b in zip(stops, stops[1:]):
            p, q = [a[3], a[2]], [b[3], b[2]]
            if a[8] < b[8] < a[8] + 15 * 60_000 and p != q and a[8] / 1000 < now + 240:
                street = next((s for s in streets if metres(s[0], p) < 80 and metres(s[-1], q) < 80), None)
                out.append({"id": f"{key}:{a[1]}", "bus": key, "kind": "Bus", "line": a[4], "from": a[1], "to": b[1], "towards": a[5], "number": a[7], "start": a[8] / 1000, "end": b[8] / 1000, "live": True, "late": None, "color": "#e1251b", "path": street or [p, q]})
    for v in before:
        if v.get("bus") and v["start"] <= now < v["end"] + 120:
            due = next((r[8] / 1000 for r in buses.get(v["bus"], []) if r[1] == v["to"]), None)
            if due and due > now:  # still on its way there, perhaps later than it was
                out = [o for o in out if o["id"] != v["id"]] + [{**v, "end": due}]
    return out


def vehicles(lat: float, lng: float) -> dict[str, Any]:
    """Squares of about 3 km, so people looking at the same streets share one request."""
    size = 0.03
    south, west = math.floor(lat / size) * size - 0.006, math.floor(lng / size) * size - 0.01
    key = f"v:{south:.3f}:{west:.3f}"

    def make() -> dict[str, Any]:
        found, sources = [], []
        london = 51.28 < lat < 51.69 and -0.51 < lng < 0.33
        try:
            found += transit(south, west, south + size + 0.012, west + size + 0.02)
            sources.append({"name": "Transitous", "url": "https://transitous.org/sources/"})
        except (requests.RequestException, ValueError, KeyError):
            if not london:
                raise
        if london:
            try:
                old = _kept.get(key, (0, {"vehicles": []}))[1]["vehicles"]
                rows = london_buses(south + size / 2, west + size / 2, 2200)
                if rows:
                    for v in found:
                        if v["kind"] == "Bus":
                            _streets[tuple(round(c * 5000) for c in (*v["path"][0], *v["path"][-1]))] = v["path"]
                    near = [s for s in _streets.values() if south - 0.02 < s[0][1] < south + size + 0.04 and west - 0.03 < s[0][0] < west + size + 0.05]
                    buses = read_buses(rows, old, near, time.time())
                    found = [v for v in found if v["kind"] != "Bus"] + buses
                    sources.append({"name": "Transport for London", "url": "https://tfl.gov.uk/info-for/open-data-users/"})
            except (requests.RequestException, ValueError, IndexError):
                pass  # the timetable is still there
        return {"at": time.time(), "vehicles": found[:1500], "sources": sources}
    return keep(key, 75, make)


# --- Roads ------------------------------------------------------------------------------------------------------------
# Every city is turned into the same four states, and keeps its own words in `says`.

def from_utm(x: float, y: float, zone: int) -> tuple[float, float]:
    """UTM metres, northern half, to latitude and longitude. Good to well under a metre."""
    a, e2, k0 = 6378137.0, 0.00669438, 0.9996
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    mu = y / k0 / (a * (1 - e2 / 4 - 3 * e2**2 / 64))
    p = mu + (1.5 * e1 - 27 * e1**3 / 32) * math.sin(2 * mu) + (21 * e1**2 / 16) * math.sin(4 * mu) + (151 * e1**3 / 96) * math.sin(6 * mu)
    ep = e2 / (1 - e2)
    c, t, n = ep * math.cos(p) ** 2, math.tan(p) ** 2, a / math.sqrt(1 - e2 * math.sin(p) ** 2)
    r, d = a * (1 - e2) / (1 - e2 * math.sin(p) ** 2) ** 1.5, (x - 500000) / (n * k0)
    lat = p - n * math.tan(p) / r * (d**2 / 2 - (5 + 3 * t + 10 * c - 4 * c**2 - 9 * ep) * d**4 / 24)
    lng = (d - (1 + 2 * t + c) * d**3 / 6) / math.cos(p)
    return round(math.degrees(lat), 6), round(math.degrees(lng) + zone * 6 - 183, 6)


def madrid() -> list[dict[str, Any]]:
    text = get("https://datos.madrid.es/egob/catalogo/202087-0-trafico-intensidad.xml").content.decode("utf-8-sig")
    at = re.search(r"<fecha_hora>(.*?)</fecha_hora>", text)[1]
    out = []
    for block in re.findall(r"<pm>(.*?)</pm>", text, re.S):
        v = dict(re.findall(r"<(\w+)>([^<]*)</\1>", block))
        level = v.get("nivelServicio")
        if level in ("0", "1", "2", "3") and v.get("error", "N") == "N":
            lat, lng = from_utm(float(v["st_x"].replace(",", ".")), float(v["st_y"].replace(",", ".")), 30)
            out.append({"state": ("clear", "slow", "slow", "jam")[int(level)], "name": v.get("descripcion", ""), "says": f"{int(v['intensidad']):,} vehicles an hour", "point": [lng, lat]})
    if not out:
        raise ValueError(f"no road readings at {at}")
    return out


def rennes() -> list[dict[str, Any]]:
    rows = get("https://data.rennesmetropole.fr/api/explore/v2.1/catalog/datasets/etat-du-trafic-en-temps-reel/exports/json").json()
    state = {"freeFlow": "clear", "heavy": "slow", "congested": "jam", "impossible": "closed"}
    return [{"state": state[r["trafficstatus"]], "name": r.get("denomination") or "", "says": f"{r['averagevehiclespeed']} km/h on average", "line": r["geo_shape"]["geometry"]["coordinates"]} for r in rows if r.get("trafficstatus") in state and r.get("geo_shape")]


def bordeaux() -> list[dict[str, Any]]:
    rows = get("https://opendata.bordeaux-metropole.fr/api/explore/v2.1/catalog/datasets/ci_trafi_l/exports/json").json()
    state = {"FLUIDE": "clear", "DENSE": "slow", "EMBOUTEILLE": "jam", "FERME": "closed"}
    return [{"state": state[r["etat"]], "name": r.get("commune") or "", "says": "", "line": r["geo_shape"]["geometry"]["coordinates"]} for r in rows if r.get("etat") in state and r.get("geo_shape")]


def hong_kong() -> list[dict[str, Any]]:
    places = {r["AID_ID_Number"]: r for r in csv.DictReader(io.StringIO(keep("hk-places", 86400, lambda: get("https://static.data.gov.hk/td/traffic-data-strategic-major-roads/info/traffic_speed_volume_occ_info.csv").content.decode("utf-8-sig"))))}
    text = get("https://resource.data.one.gov.hk/td/traffic-detectors/rawSpeedVol-all.xml").text
    out = []
    for block in re.findall(r"<detector>(.*?)</detector>", text, re.S):
        place = places.get((re.search(r"<detector_id>(.*?)</detector_id>", block) or [0, ""])[1])
        lanes = [(float(s), int(v)) for s, v in re.findall(r"<speed>([\d.]+)</speed>.*?<volume>(\d+)</volume>", block, re.S)]
        cars = sum(v for _, v in lanes)
        if place and cars:
            speed = sum(s * v for s, v in lanes) / cars
            out.append({"state": "clear" if speed >= 45 else "slow" if speed >= 20 else "jam", "name": place["Road_EN"].strip(), "says": f"{speed:.0f} km/h on average", "point": [float(place["Longitude"]), float(place["Latitude"])]})
    return out


def london() -> list[dict[str, Any]]:
    """London doesn't publish speeds, so these are the closures and delays its control room has reported."""
    now, out = datetime.now(timezone.utc), []
    for d in get("https://api.tfl.gov.uk/Road/all/Disruption", stripContent="false").json():
        if d.get("startDateTime") and stamp(d["startDateTime"]) > now.timestamp() or not d.get("point"):
            continue
        said = f"{d.get('currentUpdate') or ''} {d.get('comments') or ''}"
        shut = d.get("hasClosures") or re.search(r"\bclos(?:ed|ure)\b", said, re.I)
        out.append({"state": "closed" if shut else "jam" if d.get("severity") in ("Serious", "Severe") else "slow", "name": (d.get("location") or "").split(" (")[0].title(), "says": (d.get("currentUpdate") or d.get("comments") or "")[:220], "point": json.loads(d["point"])})
    return out


def finland() -> list[dict[str, Any]]:
    where = keep("fi-places", 86400, lambda: {f["properties"]["id"]: f for f in get("https://tie.digitraffic.fi/api/tms/v1/stations").json()["features"]})
    out = []
    for s in get("https://tie.digitraffic.fi/api/tms/v1/stations/data").json()["stations"]:
        v = {x["name"]: x["value"] for x in s["sensorValues"]}
        share = [v[k] for k in v if re.fullmatch(r"KESKINOPEUS_5MIN_KIINTEA_SUUNTA\d_VVAPAAS\d", k)]  # percent of free-flowing speed
        if share and s["id"] in where and stamp(s["dataUpdatedTime"]) > time.time() - 1800:
            worst = min(share)
            out.append({"state": "clear" if worst >= 75 else "slow" if worst >= 40 else "jam", "name": where[s["id"]]["properties"]["name"].replace("_", " "), "says": f"Traffic moving at {worst:.0f}% of its usual free-flowing speed", "point": where[s["id"]]["geometry"]["coordinates"][:2]})
    return out


CITIES: list[dict[str, Any]] = [
    {"name": "London", "box": (51.28, -0.51, 51.69, 0.33), "read": london, "by": "Transport for London", "url": "https://tfl.gov.uk/info-for/open-data-users/", "kind": "Closures and delays"},
    {"name": "Madrid", "box": (40.3, -3.85, 40.53, -3.52), "read": madrid, "by": "Ayuntamiento de Madrid", "url": "https://datos.madrid.es", "kind": "Road sensors"},
    {"name": "Rennes", "box": (47.95, -1.9, 48.3, -1.4), "read": rennes, "by": "Rennes Métropole (ODbL)", "url": "https://data.rennesmetropole.fr", "kind": "Road speeds"},
    {"name": "Bordeaux", "box": (44.7, -0.85, 45.05, -0.4), "read": bordeaux, "by": "Bordeaux Métropole", "url": "https://opendata.bordeaux-metropole.fr", "kind": "Road conditions"},
    {"name": "Hong Kong", "box": (22.15, 113.82, 22.57, 114.42), "read": hong_kong, "by": "Hong Kong Transport Department", "url": "https://data.gov.hk", "kind": "Road sensors"},
    {"name": "Finland", "box": (59.7, 20.5, 70.1, 31.6), "read": finland, "by": "Fintraffic (CC BY 4.0)", "url": "https://www.digitraffic.fi/en/", "kind": "Road sensors"},
]


def roads(lat: float, lng: float) -> dict[str, Any] | None:
    city = next((c for c in CITIES if c["box"][0] <= lat <= c["box"][2] and c["box"][1] <= lng <= c["box"][3]), None)
    if not city:
        return None
    return keep(f"r:{city['name']}", 240, lambda: {"at": time.time(), "city": city["name"], "kind": city["kind"], "by": city["by"], "url": city["url"], "roads": city["read"]()})


def around(lat: float, lng: float) -> dict[str, Any]:
    """Both halves, each on its own, so one source being down never hides the other."""
    out: dict[str, Any] = {"vehicles": None, "roads": None}
    for part, read in (("vehicles", vehicles), ("roads", roads)):
        try:
            out[part] = read(lat, lng)
        except (requests.RequestException, ValueError, KeyError, TypeError, IndexError) as exc:
            out[f"{part}_error"] = type(exc).__name__
    return out
