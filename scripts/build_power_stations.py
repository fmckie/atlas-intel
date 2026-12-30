#!/usr/bin/env python3
"""Builds dashboard/data/power_stations.json: every power station of 500 megawatts or more.

Source: Global Power Plant Database v1.3 (World Resources Institute, CC BY 4.0). It stopped being updated in 2021.
"""

import csv
import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, get

rows = csv.DictReader(io.StringIO(get("https://raw.githubusercontent.com/wri/global-power-plant-database/master/output_database/global_power_plant_database.csv").text))
out = [{"id": r["gppd_idnr"], "name": r["name"], "iso": r["country"], "country": r["country_long"], "mw": round(float(r["capacity_mw"])), "fuel": r["primary_fuel"], "owner": r["owner"] or None,
        "lat": round(float(r["latitude"]), 4), "lon": round(float(r["longitude"]), 4)} for r in rows if float(r["capacity_mw"]) >= 500]
(DATA / "power_stations.json").write_text(json.dumps({"source": "Global Power Plant Database v1.3, WRI, CC BY 4.0", "to": 2021, "stations": out}, ensure_ascii=False))
print(len(out), "power stations")
