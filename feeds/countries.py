#!/usr/bin/env python3
"""Slow-moving facts and coming events for each country. No keys needed.

- economy: growth, inflation and government debt (IMF, partly estimates)
- refugees: people who have fled each country, and those displaced inside it (UNHCR)
- hunger: worst food crisis level in each country's latest assessment (FEWS NET)
- elections: national elections in the months ahead (Wikipedia)
- recorded: yesterday's events as listed by Wikipedia's editors
- ransomware: how many organisations criminal groups claimed to have hit lately (ransomware.live)
"""

from __future__ import annotations

import logging
import re
import sys
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get
from feeds.country import iso_for, shapes

PHASES = {1: "Minimal", 2: "Stressed", 3: "Crisis", 4: "Emergency", 5: "Famine"}
MONTHS = "January February March April May June July August September October November December".split()


def economy() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    year = datetime.now(timezone.utc).year
    found: dict[str, dict[str, Any]] = {}
    for code, key in (("NGDP_RPCH", "growth"), ("PCPIPCH", "inflation"), ("GGXWDG_NGDP", "debt")):
        for iso, values in get(f"https://www.imf.org/external/datamapper/api/v1/{code}").json()["values"][code].items():
            if iso in shapes() and values.get(str(year)) is not None:
                found.setdefault(iso, {"iso": iso})[key] = values[str(year)]
                if values.get(str(year + 1)) is not None:
                    found[iso][key + "_next"] = values[str(year + 1)]
    return list(found.values()), {"year": year}


def refugees() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    number = lambda v: int(v) if str(v).isdigit() else 0
    for year in range(datetime.now(timezone.utc).year, 2022, -1):
        items = get("https://api.unhcr.org/population/v1/population/", limit=300, year=year, coo_all="true").json()["items"]
        if items:
            return [{"iso": i["coo_iso"], "abroad": number(i["refugees"]) + number(i["asylum_seekers"]), "inside": number(i["idps"])} for i in items], {"year": year}
    raise ValueError("no recent figures")


def hunger() -> list[dict[str, Any]]:
    since = (datetime.now(timezone.utc).date() - timedelta(days=240)).isoformat()
    rows = get("https://fdw.fews.net/api/ipcphase/", format="json", fields="simple", scenario="CS", start_date=since).json()
    rows = rows if isinstance(rows, list) else rows["results"]
    by_iso2 = {s["iso2"]: iso for iso, s in shapes().items()}
    latest: dict[str, str] = {}
    for r in rows:
        if r.get("value"):
            latest[r["country_code"]] = max(latest.get(r["country_code"], ""), r["reporting_date"])
    worst: Counter[str] = Counter()
    for r in rows:
        if r.get("value") and r["reporting_date"] == latest[r["country_code"]] and r["value"] <= 5:
            worst[r["country_code"]] = max(worst[r["country_code"]], int(r["value"]))
    return [{"iso": by_iso2[c], "phase": p, "name": PHASES[p], "date": latest[c]} for c, p in worst.items() if c in by_iso2]


def plain(wiki: str) -> str:
    """Wiki markup to plain text."""
    wiki = re.sub(r"<ref[^>/]*/>|<ref.*?</ref>|<!--.*?-->|\{\{[^{}]*\}\}", "", wiki, flags=re.S)
    wiki = re.sub(r"\[\[(?:[^\]|]*\|)?([^\]]*)\]\]", r"\1", wiki)
    wiki = re.sub(r"\[https?://\S+ [^\]]*\]", "", wiki)
    return re.sub(r"\s+", " ", wiki.replace("'''", "").replace("''", "")).strip()


def page(title: str) -> str:
    return get("https://en.wikipedia.org/w/api.php", action="parse", page=title, prop="wikitext", format="json", redirects=1).json()["parse"]["wikitext"]["*"]


def read_elections(text: str, year: int) -> list[dict[str, Any]]:
    out = []
    for line in text.splitlines():
        m = re.match(r"\*+\s*(\d{1,2})(?:[–-]\d{1,2})? (" + "|".join(MONTHS) + r")\s*:\s*(.+)", plain(line))
        if m:
            country, _, what = m[3].partition(",")
            out.append({"date": date(year, MONTHS.index(m[2]) + 1, int(m[1])).isoformat(), "country": country.strip(), "iso": iso_for(country), "what": what.strip() or "Election"})
    return out


def elections() -> list[dict[str, Any]]:
    today = datetime.now(timezone.utc).date()
    rows = [e for y in (today.year, today.year + 1) for e in read_elections(page(f"{y} national electoral calendar"), y)]
    return sorted((e for e in rows if today.isoformat() <= e["date"] <= (today + timedelta(days=240)).isoformat()), key=lambda e: e["date"])


def read_events(text: str, day: str) -> list[dict[str, Any]]:
    out, topic = [], None
    for line in text.splitlines():
        if line.startswith("'''"):
            topic = plain(line)
        links = re.findall(r"\[(https?://\S+) \(?([^\])]*)\)?\]", line)
        if line.startswith("*") and links and topic:
            out.append({"date": day, "topic": topic, "text": plain(line.lstrip("*")), "url": links[0][0], "reporter": links[0][1].replace("''", "").strip()})
    return out


def recorded() -> list[dict[str, Any]]:
    out = []
    for back in (0, 1):
        day = datetime.now(timezone.utc).date() - timedelta(days=back)
        try:
            out += read_events(page(f"Portal:Current events/{day:%Y %B} {day.day}"), day.isoformat())
        except KeyError:
            continue  # today's page may not exist yet
    if not out:
        raise ValueError("no events listed")
    return out


def ransomware() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    rows = get("https://api.ransomware.live/v2/recentvictims").json()
    by_iso2 = {s["iso2"]: iso for iso, s in shapes().items()}
    count = Counter(by_iso2[r["country"]] for r in rows if r.get("country") in by_iso2)
    return [{"iso": iso, "claims": n} for iso, n in count.most_common()], {"from": min(r["attackdate"] for r in rows)[:10], "total": len(rows)}


SOURCES = {"economy": (economy, 10080), "refugees": (refugees, 10080), "hunger": (hunger, 1440), "elections": (elections, 1440), "recorded": (recorded, 120), "ransomware": (ransomware, 360)}

if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(DATA / "countries_live.json", SOURCES)
