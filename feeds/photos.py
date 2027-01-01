"""A photo of one aircraft, ship or satellite, with the photographer's name and a link to the original.

Atlas looks for a photo of that exact one first. If there isn't one, it can show a typical one, and `exact` says which.
Only the web address of each photo is kept, never the photo itself.
"""

from __future__ import annotations

import html
import re
import time
from typing import Any

import requests

from feeds.common import get

COMMONS = "https://commons.wikimedia.org/w/api.php"
WIKIDATA = "https://www.wikidata.org/w/api.php"
_found: dict[str, tuple[float, dict[str, Any] | None]] = {}
KEEP = 12 * 3600

# Satellites launched in large numbers: what the name starts with, the Wikimedia Commons file, and what it shows
FAMILIES = [
    (r"STARLINK", "Starlink Mission (47926144123).jpg", "60 Starlink satellites stacked for launch in 2019. Newer ones are larger"),
    (r"ONEWEB", "OneWeb satellite manufacturing facility, Merritt Island, Florida, 2019 01.jpg", "The factory where OneWeb satellites are made"),
    (r"(?:FLOCK|DOVE)", "Planet Labs satellite launch from ISS.jpg", "Two satellites from the same Planet series, released from the space station"),
    (r"IRIDIUM", "Iridium satellite.jpg", "A model of a first-generation Iridium satellite. Most in orbit now are newer"),
    (r"BEIDOU", "Beidou-3 Satellite Mockup.jpg", "A model of a BeiDou-3 satellite"),
    (r"(?:GPS|NAVSTAR)", "GPS Block IIIA.jpg", "A drawing of a GPS III satellite, the newest kind"),
    (r"COSMOS", "Glonass K model at Cebit 2011 Satellite, sideview 1.jpg", "A model of a GLONASS-K navigation satellite"),
    (r"METEOSAT", "EUMETSAT – Model of MTG-S.jpg", "A model of a third-generation Meteosat satellite"),
    (r"GOES", "GOES-R SPACECRAFT.jpg", "A drawing of a GOES-R series satellite"),
    (r"SENTINEL-2", "Sentinel 2-IMG 5873-white (crop).jpg", "A model of a Sentinel-2 satellite"),
    (r"(?:TIANHE|WENTIAN|MENGTIAN|CSS|TIANZHOU|SHENZHOU)", "Chinese Tiangong Space Station.jpg", "The Tiangong space station"),
    (r"(?:ISS|POISK|NAUKA|ZVEZDA|ZARYA|UNITY|DESTINY|PROGRESS|SOYUZ|CYGNUS|CREW DRAGON|DRAGON)", "International Space Station after undocking of STS-132.jpg", "The International Space Station in 2010"),
]
PLANE = "This aircraft, though it may have had other colours then"
# What the official type code starts with, and the Wikipedia article whose main photo shows one
TYPES = [
    (r"B3[789]M|B3XM", "Boeing 737 MAX"), (r"B73[6789]", "Boeing 737 Next Generation"), (r"B74", "Boeing 747"), (r"B75", "Boeing 757"), (r"B76", "Boeing 767"), (r"B77", "Boeing 777"), (r"B78", "Boeing 787 Dreamliner"),
    (r"A19N|A20N|A21N", "Airbus A320neo family"), (r"A318|A319|A320|A321", "Airbus A320 family"), (r"A33", "Airbus A330"), (r"A34", "Airbus A340"), (r"A35", "Airbus A350"), (r"A38", "Airbus A380"), (r"BCS", "Airbus A220"),
    (r"E17|E75", "Embraer E-Jet family"), (r"E19|E29", "Embraer E-Jet family"), (r"CRJ", "Bombardier CRJ700 series"), (r"AT[47]", "ATR 72"), (r"DH8", "De Havilland Canada Dash 8"),
    (r"C17[02]|C72R", "Cessna 172"), (r"C182", "Cessna 182 Skylane"), (r"C208", "Cessna 208 Caravan"), (r"C5[56]", "Cessna Citation family"), (r"C68|C700", "Cessna Citation family"), (r"P28|P32", "Piper PA-28 Cherokee"),
    (r"PC12", "Pilatus PC-12"), (r"PC24", "Pilatus PC-24"), (r"SR2", "Cirrus SR22"), (r"BE20|B350", "Beechcraft Super King Air"), (r"GLF|G[4567]\d0|GA[4567]", "Gulfstream G650"), (r"GL[57]T|GLEX", "Bombardier Global Express"), (r"CL[36]", "Bombardier Challenger 600 series"),
    (r"F2TH|F900|FA[78]", "Dassault Falcon 7X"), (r"LJ", "Learjet 45"), (r"C130|C30J", "Lockheed C-130 Hercules"), (r"C17$", "Boeing C-17 Globemaster III"), (r"K35", "Boeing KC-135 Stratotanker"), (r"EC35|H135", "Eurocopter EC135"), (r"A139", "AgustaWestland AW139"),
]
SHIP = "This ship, though it may have had another name or colours then"
SHIPS = {
    "Tanker": ("Supertanker AbQaiq.jpg", "A large oil tanker"), "Cargo ship": ("BF Fortaleza (IMO 9130432) River Thames 2020.jpg", "A small container ship"),
    "Passenger ship": ("Silja Europa 2005.jpg", "A Baltic passenger ferry"), "Tug": ("Svitzer Tyr - Ystad-2018.jpg", "A harbour tug"),
    "Pilot boat": ("Pilot Boat Marjaniemi Hailuoto 20160803 01.jpg", "A Finnish pilot boat"), "Dredger": ("Geopotes 14.jpg", "A dredger"),
}


def plain(text: str | None) -> str:
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", text or ""))).strip()


def commons(page: dict[str, Any], shows: str, exact: bool) -> dict[str, Any] | None:
    info = (page.get("imageinfo") or [{}])[0]
    if not info.get("thumburl"):
        return None
    meta = info.get("extmetadata", {})
    return {"src": info["thumburl"], "link": info["descriptionurl"], "by": plain(meta.get("Artist", {}).get("value"))[:60] or "Unknown", "licence": plain(meta.get("LicenseShortName", {}).get("value")), "site": "Wikimedia Commons", "shows": shows, "exact": exact}


ASK = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata", "iiurlwidth": 640}


def commons_file(name: str, shows: str, exact: bool) -> dict[str, Any] | None:
    pages = get(COMMONS, **ASK, titles=f"File:{name}").json().get("query", {}).get("pages", {})
    return next((p for page in pages.values() if (p := commons(page, shows, exact))), None)


def wikidata_photo(prop: str, value: str, name: str) -> dict[str, Any] | None:
    """The main photo of the item with this exact catalogue number."""
    hits = get(WIKIDATA, action="query", format="json", list="search", srsearch=f"haswbstatement:{prop}={value}").json()["query"]["search"]
    for hit in hits[:3]:
        claims = get(WIKIDATA, action="wbgetclaims", format="json", entity=hit["title"], property="P18").json().get("claims", {}).get("P18", [])
        if claims:
            return commons_file(claims[0]["mainsnak"]["datavalue"]["value"], name, True)
    return None


def wide_photo(category: str) -> dict[str, Any] | None:
    """The first landscape photo in a Commons category."""
    pages = get(COMMONS, **ASK, generator="categorymembers", gcmtitle=category, gcmtype="file", gcmlimit=12).json().get("query", {}).get("pages", {})
    return next((p for p in pages.values() if (i := (p.get("imageinfo") or [{}])[0]).get("mime") == "image/jpeg" and i["width"] > i["height"] * 1.15), None)


def aircraft(hex_: str) -> dict[str, Any] | None:
    """Commons files aircraft by registration, the number painted on the tail. Otherwise, one of the same type."""
    try:
        a = get(f"https://api.adsbdb.com/v0/aircraft/{hex_}").json()["response"]["aircraft"]
    except (requests.HTTPError, TypeError, KeyError):
        return None  # nobody has listed this aircraft
    if page := wide_photo(f"Category:{a['registration']} (aircraft)"):
        return commons(page, PLANE, True)
    article = next((name for start, name in TYPES if re.match(start, a["icao_type"] or "")), None)
    if not article:
        return None
    pages = get("https://en.wikipedia.org/w/api.php", action="query", format="json", prop="pageimages", piprop="name", redirects=1, titles=article).json()["query"]["pages"]
    file = next(iter(pages.values())).get("pageimage")
    return commons_file(file, f"Another {article}", False) if file else None


def ship(imo: str, kind: str) -> dict[str, Any] | None:
    """Commons files ships by IMO number, a number that stays with a ship for life, even when its name changes."""
    if re.fullmatch(r"\d{7}", imo):
        if p := wikidata_photo("P458", imo, SHIP):
            return p
        subs = get(COMMONS, action="query", format="json", list="categorymembers", cmtitle=f"Category:IMO {imo}", cmtype="subcat|file", cmlimit=20).json()["query"]["categorymembers"]
        for cat in [f"Category:IMO {imo}", *(s["title"] for s in subs if s["ns"] == 14)][:4]:
            if page := wide_photo(cat):
                return commons(page, SHIP, True)
    return commons_file(*SHIPS[kind], False) if kind in SHIPS else None


def satellite(norad: str, name: str) -> dict[str, Any] | None:
    family = next(((file, shows) for start, file, shows in FAMILIES if re.match(rf"{start}\b", name)), None)
    # Thousands of Starlinks look the same, and none has its own photo, so don't ask about each one
    own = None if name.startswith(("STARLINK", "ONEWEB", "FLOCK")) else wikidata_photo("P377", norad, "This satellite")
    return own or (commons_file(*family, False) if family else None)


def find(kind: str, id_: str, extra: str) -> dict[str, Any] | None:
    key = f"{kind}:{id_}:{extra}"
    if key in _found and time.time() - _found[key][0] < KEEP:
        return _found[key][1]
    try:
        out = aircraft(id_) if kind == "aircraft" else ship(id_, extra) if kind == "ship" else satellite(id_, extra)
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError):
        return None  # not kept, so it's asked again next time
    if len(_found) > 4000:
        _found.clear()
    _found[key] = (time.time(), out)
    return out
