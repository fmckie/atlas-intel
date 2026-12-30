#!/usr/bin/env python3
"""Real stars for the sky behind the globe: position, brightness and colour, from the Yale Bright Star Catalogue."""
import json
import re
from pathlib import Path

import requests

SOURCE = "https://raw.githubusercontent.com/brettonw/YaleBrightStarCatalog/master/bsc5-short.json"
rows = []
for s in requests.get(SOURCE, timeout=60).json():
    if not s.get("RA") or not s.get("Dec") or not s.get("V"):
        continue
    h, m, sec = map(float, re.findall(r"[\d.]+", s["RA"]))
    d, dm, ds = map(float, re.findall(r"[\d.]+", s["Dec"]))
    sign = -1 if s["Dec"].startswith(("-", "−")) else 1
    rows.append([round((h + m / 60 + sec / 3600) * 15, 3), round(sign * (d + dm / 60 + ds / 3600), 3), float(s["V"]), int(s.get("K") or 6500)])
Path(__file__).resolve().parent.parent.joinpath("public/stars.json").write_text(json.dumps(rows, separators=(",", ":")))
print(len(rows), "stars, brightest", min(rows, key=lambda r: r[2]))
