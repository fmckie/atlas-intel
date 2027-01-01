#!/usr/bin/env python3
"""Lists Japan's textured 3D city models and the area each one covers, for public/japan3d.json. Run it about once a year.

Source: Project PLATEAU, Ministry of Land, Infrastructure, Transport and Tourism (CC BY 4.0).
"""

import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import get

OUT = Path(__file__).resolve().parent.parent / "public" / "japan3d.json"


def main() -> None:
    best: dict = {}
    for x in get("https://api.plateauview.mlit.go.jp/datacatalog/plateau-datasets").json()["datasets"]:
        if x.get("type_en") == "bldg" and x.get("format") == "3D Tiles" and x.get("texture") and x["lod"] == "2":
            k = (x["city_code"], x.get("ward_code"))
            if k not in best or x["year"] > best[k]["year"]:
                best[k] = x

    def area(x: dict) -> dict | None:
        try:
            w, s, e, n = get(x["url"]).json()["root"]["boundingVolume"]["region"][:4]
            return {"url": x["url"], "box": [round(math.degrees(v), 4) for v in (w, s, e, n)], "year": x["year"]}
        except Exception as exc:
            print("left out", x["city"], type(exc).__name__)
            return None

    with ThreadPoolExecutor(8) as pool:
        rows = [r for r in pool.map(area, best.values()) if r]
    OUT.write_text(json.dumps(rows, separators=(",", ":")) + "\n", encoding="utf-8")
    print(len(rows), "areas,", OUT.stat().st_size // 1024, "KB")


if __name__ == "__main__":
    main()
