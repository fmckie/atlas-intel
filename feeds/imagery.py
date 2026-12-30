"""Open aerial photos, by country. Each is published for free reuse by a national mapping agency and needs no key.

Everywhere else, the closest imagery is Sentinel-2 at 10 metres a pixel.
"""

from __future__ import annotations

import math
import sys
from functools import lru_cache
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.country import shapes

# address, closest zoom, media type, credit, finest detail in the source in metres
AERIAL = {
    "FRA": ("https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}", 19, "image/jpeg", "IGN France", 0.2),
    "NLD": ("https://service.pdok.nl/hwh/luchtfotorgb/wmts/v1_0/Actueel_orthoHR/EPSG:3857/{z}/{x}/{y}.jpeg", 20, "image/jpeg", "PDOK, Beeldmateriaal Nederland (CC BY 4.0)", 0.08),
    "ESP": ("https://www.ign.es/wmts/pnoa-ma?service=WMTS&request=GetTile&version=1.0.0&layer=OI.OrthoimageCoverage&style=default&format=image/jpeg&tilematrixset=GoogleMapsCompatible&tilematrix={z}&tilerow={y}&tilecol={x}", 19, "image/jpeg", "PNOA, IGN Spain (CC BY 4.0)", 0.25),
    "CHE": ("https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg", 20, "image/jpeg", "swisstopo", 0.1),
    "JPN": ("https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg", 18, "image/jpeg", "Geospatial Information Authority of Japan", 0.5),
    "AUT": ("https://mapsneu.wien.gv.at/basemap/bmaporthofoto30cm/normal/google3857/{z}/{y}/{x}.jpeg", 19, "image/jpeg", "basemap.at (CC BY 4.0)", 0.3),
    "BEL": ("https://geo.api.vlaanderen.be/OMWRGBMRVL/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=omwrgbmrvl&STYLE=&FORMAT=image/png&TILEMATRIXSET=GoogleMapsVL&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}", 19, "image/png", "Digitaal Vlaanderen", 0.25),
    "TWN": ("https://wmts.nlsc.gov.tw/wmts/PHOTO2/default/GoogleMapsCompatible/{z}/{y}/{x}", 19, "image/jpeg", "NLSC Taiwan", 0.25),
    "USA": ("https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}", 16, "image/jpeg", "US Geological Survey", 1.0),
}
FIRST_ZOOM = 13
EMPTY = 3000  # bytes: these services send a tiny blank tile outside their area


def inside(lon: float, lat: float, ring: list) -> bool:
    hit, j = False, len(ring) - 1
    for i in range(len(ring)):
        (xi, yi), (xj, yj) = ring[i][:2], ring[j][:2]
        if (yi > lat) != (yj > lat) and lon < (xj - xi) * (lat - yi) / (yj - yi) + xi:
            hit = not hit
        j = i
    return hit


@lru_cache(maxsize=1)
def _boxes() -> list[tuple[str, tuple[float, float, float, float], list]]:
    out = []
    for iso in AERIAL:
        for ring in shapes().get(iso, {}).get("rings", []):
            xs, ys = [p[0] for p in ring], [p[1] for p in ring]
            out.append((iso, (min(xs), min(ys), max(xs), max(ys)), ring))
    return out


@lru_cache(maxsize=20000)
def _covered(lat: float, lon: float) -> str | None:
    return next((iso for iso, (a, b, c, d), ring in _boxes() if a <= lon <= c and b <= lat <= d and inside(lon, lat, ring)), None)


def aerial_at(lat: float, lon: float) -> str | None:
    """Country whose photos cover this point. Looks about 3 km around too, so harbours and coasts aren't missed."""
    lat, lon = round(lat, 2), round(lon, 2)
    near = [(0, 0), (0, .03), (0, -.03), (.03, 0), (-.03, 0), (.02, .02), (.02, -.02), (-.02, .02), (-.02, -.02)]
    return next((iso for dy, dx in near if (iso := _covered(round(lat + dy, 2), round(lon + dx, 2)))), None)


def tile_centre(z: int, x: int, y: int) -> tuple[float, float]:
    n = 2 ** z
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (y + .5) / n)))), (x + .5) / n * 360 - 180


def describe(lat: float, lon: float) -> dict:
    iso = aerial_at(lat, lon)
    if not iso:
        return {"source": "Sentinel-2, 2016", "metres": 10, "closest": 14}
    _, top, _, credit, finest = AERIAL[iso]
    return {"source": credit, "metres": round(max(finest, 156543 * math.cos(math.radians(lat)) / 2 ** top), 2), "closest": top}
