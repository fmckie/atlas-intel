#!/usr/bin/env python3
"""How busy the world's ports are now, against the same weeks a year ago (IMF PortWatch, from ship signals)."""

from __future__ import annotations

import json
import logging
import sys
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get

BASE = "https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services/"
DAYS = 28


def query(layer: str, **params: Any) -> list[dict[str, Any]]:
    """The service limits how much can be asked per minute, so wait and try again when told to."""
    rows: list[dict[str, Any]] = []
    while True:
        for _ in range(8):
            d = get(BASE + layer + "/FeatureServer/0/query", f="json", resultOffset=len(rows), **params).json()
            if "error" not in d:
                break
            time.sleep(35)
        else:
            raise ValueError(f"PortWatch: {d['error'].get('code')}")
        rows += [f["attributes"] for f in d["features"]]
        if "resultRecordCount" in params or not d.get("exceededTransferLimit") or not d["features"]:
            return rows


def ports() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    total = lambda field, name: {"statisticType": "sum", "onStatisticField": field, "outStatisticFieldName": name}
    last = query("Daily_Ports_Data", where="portid='port1114'", outFields="date", orderByFields="date DESC", resultRecordCount=1)[0]["date"]
    end = date.fromisoformat(last)

    def calls(until: date) -> dict[str, dict[str, Any]]:
        since = until - timedelta(days=DAYS - 1)
        return {r["portid"]: r for r in query("Daily_Ports_Data", where=f"date >= DATE '{since}' AND date <= DATE '{until}'", groupByFieldsForStatistics="portid",
                                              outStatistics=json.dumps([total("portcalls", "n"), total("portcalls_tanker", "t")]), orderByFields="portid")}

    now, before = calls(end), calls(end - timedelta(days=364))
    out = []
    for p in query("PortWatch_ports_database", where="1=1", returnGeometry="false", outFields="portid,portname,country,ISO3,lat,lon,industry_top1,industry_top2,share_country_maritime_import,share_country_maritime_export"):
        n, b = now.get(p["portid"]), before.get(p["portid"])
        if n and b and (b["n"] or 0) + (n["n"] or 0) > 0:
            out.append({"id": p["portid"], "name": p["portname"], "country": p["country"], "iso": p["ISO3"], "lat": round(p["lat"], 4), "lon": round(p["lon"], 4),
                        "ships": n["n"] or 0, "ships_year_ago": b["n"] or 0, "tankers": n["t"] or 0, "tankers_year_ago": b["t"] or 0,
                        "goods": [g for g in (p["industry_top1"], p["industry_top2"]) if g], "import_share": p["share_country_maritime_import"], "export_share": p["share_country_maritime_export"]})
    if len(out) < 500:
        raise ValueError(f"only {len(out)} ports returned")
    return out, {"to": last, "days": DAYS}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "ports_live.json", {"ports": (ports, 1440)})
