#!/usr/bin/env python3
"""Builds dashboard/data/company_sites.json: refineries, mines, power stations and factories, with the listed company behind each.

Sites and owners come from Wikidata (CC0). A share price is only linked after checking that the ticker's
own company name matches the owner's, because tickers get reused. Run it every few months.
"""

import json
import re
import time
from pathlib import Path

import requests

OUT = Path(__file__).resolve().parent.parent / "dashboard" / "data" / "company_sites.json"
UA = {"User-Agent": "atlas-intel (+https://github.com/fmckie/atlas-intel)"}
KINDS = {"Q12353044": ("Refinery", "refinery"), "Q820477": ("Mine", "mine"), "Q159719": ("Power station", "power"), "Q83405": ("Factory", "factory")}
SUFFIX = {"new york stock exchange": "", "nasdaq": "", "london stock exchange": ".L", "euronext paris": ".PA", "euronext amsterdam": ".AS", "euronext brussels": ".BR",
          "frankfurt stock exchange": ".DE", "xetra": ".DE", "tokyo stock exchange": ".T", "toronto stock exchange": ".TO", "australian securities exchange": ".AX", "hong kong stock exchange": ".HK",
          "national stock exchange of india": ".NS", "bombay stock exchange": ".BO", "borsa italiana": ".MI", "bolsa de madrid": ".MC", "oslo stock exchange": ".OL", "nasdaq stockholm": ".ST",
          "nasdaq helsinki": ".HE", "nasdaq copenhagen": ".CO", "six swiss exchange": ".SW", "saudi exchange": ".SR", "tadawul": ".SR", "shanghai stock exchange": ".SS", "b3": ".SA",
          "johannesburg stock exchange": ".JO", "korea exchange": ".KS", "borsa istanbul": ".IS"}
VAGUE = set("the and of group company corporation corp inc limited ltd plc holdings holding energy power resources electric international global industries sa ag nv se co national oil gas mining steel motor motors".split())


def sites(kind: str) -> list[dict]:
    q = f"""SELECT DISTINCT ?p ?pLabel ?c ?o ?oLabel ?t ?eLabel WHERE {{ ?p wdt:P31/wdt:P279* wd:{kind}; wdt:P625 ?c; wdt:P127|wdt:P137 ?o.
      ?o p:P414 ?s. ?s ps:P414 ?e; pq:P249 ?t. FILTER NOT EXISTS {{ ?s pq:P582 [] }} FILTER NOT EXISTS {{ ?p wdt:P576 [] }} FILTER NOT EXISTS {{ ?p wdt:P3999 [] }}
      SERVICE wikibase:label {{ bd:serviceParam wikibase:language "en" }} }}"""
    for wait in (5, 20, 60, 0):
        r = requests.get("https://query.wikidata.org/sparql", params={"query": q, "format": "json"}, headers=UA, timeout=120)
        try:
            return r.json()["results"]["bindings"]
        except ValueError:
            time.sleep(wait)
    raise SystemExit(f"Wikidata did not answer for {kind}")


def main() -> None:
    labels = requests.get("https://www.wikidata.org/w/api.php", params={"action": "wbgetentities", "ids": "|".join(KINDS), "props": "labels", "languages": "en", "format": "json"}, headers=UA, timeout=60).json()["entities"]
    for q, (_, word) in KINDS.items():
        assert word in labels[q]["labels"]["en"]["value"], (q, labels[q]["labels"]["en"]["value"])
    found, options = {}, {}
    for q, (kind, _) in KINDS.items():
        for b in sites(q):
            v = {k: x["value"] for k, x in b.items()}
            if not v["c"].startswith("Point(") or "/genid/" in v["o"]:
                continue  # Wikidata records the value as unknown
            if re.fullmatch(r"Q\d+", v["pLabel"]) or re.fullmatch(r"Q\d+", v["oLabel"]):
                continue
            lon, lat = map(float, re.findall(r"-?[\d.]+", v["c"])[:2])
            found.setdefault(v["p"], {"id": v["p"].rsplit("/", 1)[1], "name": v["pLabel"], "kind": kind, "lat": round(lat, 4), "lon": round(lon, 4), "owners": set()})["owners"].add(v["oLabel"])
            end = next((s for e, s in SUFFIX.items() if e in v["eLabel"].lower()), None)
            if end is not None:
                t = v["t"].strip().upper().split(":")[-1].strip()
                options.setdefault(v["oLabel"], set()).add((t.zfill(4) if end == ".HK" else t.replace(" ", "-").replace(".", "-")) + end)
        print(kind, "sites so far", len(found), flush=True)
    words = lambda s: {w for w in re.findall(r"[a-z0-9&]{2,}", s.lower()) if w not in VAGUE}
    checked, rejected = {}, []
    for owner, symbols in sorted(options.items()):
        for symbol in sorted(symbols, key=lambda s: ("." in s, len(s))):  # prefer a US listing, then the shortest
            r = requests.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}", params={"range": "5d", "interval": "1d"}, headers=UA, timeout=30)
            time.sleep(0.25)
            meta = ((r.json().get("chart") or {}).get("result") or [{}])[0].get("meta", {}) if r.headers.get("content-type", "").startswith("application/json") else {}
            name = f"{meta.get('longName') or ''} {meta.get('shortName') or ''}"
            if words(owner) & words(name) and time.time() - meta.get("regularMarketTime", 0) < 10 * 86400:
                checked[owner] = {"symbol": symbol, "currency": meta.get("currency"), "exchange": meta.get("fullExchangeName")}
                break
            rejected.append((owner, symbol, name.strip()))
    rows = [{**s, "company": o, **checked[o], "owners": None} for s in found.values() for o in [next((o for o in sorted(s["owners"]) if o in checked), None)] if o]
    for r in rows:
        r.pop("owners")
    OUT.write_text(json.dumps({"built": time.strftime("%Y-%m-%d"), "source": "Wikidata (CC0)", "sites": rows}, ensure_ascii=False))
    print(len(rows), "sites,", len(checked), "companies checked; rejected", len(rejected), rejected[:14])


if __name__ == "__main__":
    main()
