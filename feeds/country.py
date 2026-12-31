"""Everything Atlas knows about one country, put together when its file is opened."""

from __future__ import annotations

import json
import math
import time
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

import sys

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, get

SHAPES = DATA.parent.parent / "public" / "countries.geojson"
NEAR_KM = 500


@lru_cache(maxsize=1)
def shapes() -> dict[str, dict[str, Any]]:
    out = {}
    for f in json.loads(SHAPES.read_text())["features"]:
        p, g = f["properties"], f["geometry"]
        rings = [poly[0] for poly in (g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]])]
        out[p.get("ISO3166-1-Alpha-3") or p.get("ISO_A3")] = {"name": p.get("name") or p.get("ADMIN"), "iso2": p.get("ISO3166-1-Alpha-2") or p.get("ISO_A2"), "rings": rings}
    return out


OTHER_NAMES = {"united states": "USA", "united kingdom": "GBR", "russia": "RUS", "south korea": "KOR", "north korea": "PRK", "ivory coast": "CIV", "czech republic": "CZE", "turkey": "TUR", "palestine": "PSE",
               "democratic republic of the congo": "COD", "republic of the congo": "COG", "the gambia": "GMB", "gambia": "GMB", "the bahamas": "BHS", "bahamas": "BHS", "serbia": "SRB", "tanzania": "TZA", "syria": "SYR", "iran": "IRN", "east timor": "TLS"}


def iso_for(name: str) -> str | None:
    """Three-letter code for a country's everyday English name."""
    key = name.strip().lower()
    return OTHER_NAMES.get(key) or next((iso for iso, s in shapes().items() if s["name"].lower() == key), None)


@lru_cache(maxsize=256)
def uk_advice(name: str) -> dict[str, Any] | None:
    slug = name.lower().replace(",", "").replace("'", "").replace(" ", "-")
    details = get(f"https://www.gov.uk/api/content/foreign-travel-advice/{slug}").json()["details"]
    return {"alerts": [a.replace("_", " ") for a in details.get("alert_status") or []], "updated": details["updated_at"], "url": f"https://www.gov.uk/foreign-travel-advice/{slug}"}


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    return 12742 * math.asin(math.sqrt(math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2))


def inside(lat: float, lon: float, ring: list[list[float]]) -> bool:
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


@lru_cache(maxsize=16)
def boxes(iso: str) -> list[tuple[float, float, float, float]]:
    """The box around each piece of a country, so far-away points can be ruled out without checking its coastline."""
    return [(min(x for x, _ in r), min(y for _, y in r), max(x for x, _ in r), max(y for _, y in r)) for r in shapes()[iso]["rings"]]


def distance(lat: float, lon: float, iso: str, within: float = 0) -> float:
    """Kilometres to a country's border or coast, 0 inside it, or infinity if it is further than `within`."""
    up = within / 110
    side = up / max(math.cos(math.radians(min(abs(lat) + up, 85))), 0.08)
    best = math.inf
    for (a, b, c, d), ring in zip(boxes(iso), shapes()[iso]["rings"]):
        if not b - up <= lat <= d + up or not any(a - side <= x <= c + side for x in (lon, lon - 360, lon + 360)):
            continue
        if inside(lat, lon, ring):
            return 0
        if within:
            best = min(best, min(km((lat, lon), (y, x)) for x, y in ring[:: max(1, len(ring) // 400)]))
    return best if best <= within else math.inf


def read(name: str) -> dict[str, Any]:
    path = DATA / name
    return json.loads(path.read_text()) if path.exists() else {}


@lru_cache(maxsize=1)
def codes() -> tuple[dict[str, int], dict[int, str]]:
    rows = get("https://comtradeapi.un.org/files/v1/app/reference/Reporters.json").json()["results"]
    rows = [r for r in rows if not r.get("entryExpiredDate")]
    return {r["reporterCodeIsoAlpha3"]: r["reporterCode"] for r in rows}, {r["reporterCode"]: r["text"] for r in rows}


def slowly(url: str, **params: Any) -> Any:
    """The free trade service allows about one request a second."""
    for wait in (1.2, 3, 6):
        time.sleep(wait)
        try:
            return get(url, **params)
        except requests.HTTPError as exc:
            if exc.response.status_code != 429:
                raise
    raise ValueError("trade service is busy")


@lru_cache(maxsize=256)
def trade(iso: str) -> dict[str, Any] | None:
    """Main suppliers and customers, from what other countries report. That works even for places that report nothing."""
    number, names = codes()
    if iso not in number:
        return None
    for year in (datetime.now(timezone.utc).year - 1, datetime.now(timezone.utc).year - 2):
        out: dict[str, Any] = {"year": year}
        for key, flow in (("suppliers", "X"), ("customers", "M")):
            rows = slowly("https://comtradeapi.un.org/public/v1/preview/C/A/HS", partnerCode=number[iso], period=year, cmdCode="TOTAL", flowCode=flow, customsCode="C00", motCode=0, partner2Code=0).json()["data"]
            best: dict[int, float] = {}
            for r in rows:
                if r["reporterCode"] in names and r.get("primaryValue"):
                    best[r["reporterCode"]] = max(best.get(r["reporterCode"], 0), r["primaryValue"])
            total = sum(best.values())
            out[key] = [{"country": names[c], "value": round(v), "share": round(100 * v / total)} for c, v in sorted(best.items(), key=lambda x: -x[1])[:5]]
            out[key + "_reporting"] = len(best)
        if out["suppliers_reporting"] >= 60:
            return out
    return out


def build(iso: str) -> dict[str, Any] | None:
    shape = shapes().get(iso)
    if not shape:
        return None
    world, watch, ports = read("world_live.json"), read("military_watch.json"), read("ports_live.json").get("ports", {})
    rows = lambda d, k: d.get(k, {}).get("rows", [])
    forecast = next((f for f in rows(world, "forecasts") if f["iso"] == iso), None)
    name = forecast["country"] if forecast else shape["name"]
    names = {name.lower(), shape["name"].lower()}
    near = []
    for a in rows(watch, "aircraft"):
        d = distance(a["lat"], a["lon"], iso, NEAR_KM)
        if d <= NEAR_KM:
            near.append({**a, "km": round(d)})
    since = watch.get("conflict", {}).get("to")
    recent = [e for e in rows(watch, "conflict") if e["country"].lower() in names and since and e["date"] > (datetime.fromisoformat(since) - timedelta(days=30)).date().isoformat()]
    harbours = [p for p in ports.get("rows", []) if p["iso"] == iso]
    total = lambda k: sum(p[k] for p in harbours)
    advice = next((a for a in rows(world, "advisories") if a["country"].lower() in names), None)
    try:
        uk = uk_advice(shape["name"])
    except Exception:  # no page for this country, or the site is down
        uk = None
    facts, spots, prices = read("countries_live.json"), read("places_live.json"), read("shares_live.json")
    fact = lambda k: next(({**r, **{x: v for x, v in facts[k].items() if x not in ("rows", "fetched")}} for r in rows(facts, k) if r["iso"] == iso), None)
    month = (datetime.now(timezone.utc).date() - timedelta(days=30)).isoformat()
    moved: dict[str, int] = {}
    for d in rows(spots, "displaced"):
        if d["iso"] == iso and d["date"] >= month:
            moved[d["cause"]] = moved.get(d["cause"], 0) + d["people"]
    stations = sorted((s for s in read("power_stations.json").get("stations", []) if s["iso"] == iso), key=lambda s: -s["mw"])
    return {
        "economy": fact("economy"), "depends": next((r for r in rows(read("economy_live.json"), "depends") if r["iso"] == iso), None), "refugees": fact("refugees"), "hunger": fact("hunger"), "ransomware": fact("ransomware"), "uk_advice": uk, "displaced": moved,
        "elections": [e for e in rows(facts, "elections") if e["iso"] == iso][:3],
        "market": next((m for m in rows(prices, "indexes") if m["iso"] == iso), None), "currency": next((c for c in rows(prices, "currencies") if iso in c["isos"]), None),
        "power": [{k: s[k] for k in ("name", "mw", "fuel", "lat", "lon")} for s in stations[:4]],
        "borders": sorted((b for b in rows(spots, "borders") if b["border"] == iso or iso == "USA"), key=lambda b: -max(b["cars"] or 0, b["lorries"] or 0))[:4],
        "iso": iso, "name": name, "forecast": forecast, "advice": advice,
        "aircraft": {"near": sorted(near, key=lambda a: a["km"])[:12], "count": len(near), "within_km": NEAR_KM, "at": watch.get("aircraft", {}).get("fetched")},
        "conflict": {"events": len(recent), "deaths": sum(e["deaths"] for e in recent), "to": since, "worst": sorted(recent, key=lambda e: -e["deaths"])[:3]},
        "ports": {"count": len(harbours), "ships": total("ships"), "ships_year_ago": total("ships_year_ago"), "tankers": total("tankers"), "tankers_year_ago": total("tankers_year_ago"), "to": ports.get("to"), "days": ports.get("days")} if harbours else None,
        "blocked": next((c for c in rows(world, "censorship") if c["iso2"] == shape["iso2"]), None),
        "odds": [o for o in rows(world, "odds") if any(n in o["question"].lower() for n in names)][:4],
        "sanctions": [s for s in rows(world, "sanctions") if any(n in (s["title"] + s["summary"]).lower() for n in names)][:3],
        "companies": sorted({(s["company"], s["symbol"]) for s in read("company_sites.json").get("sites", []) if distance(s["lat"], s["lon"], iso) == 0})[:12],
    }
