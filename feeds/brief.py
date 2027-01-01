#!/usr/bin/env python3
"""The morning brief: a few stories, each with what was measured and what others think comes next.

Everything here is chosen by fixed rules that anyone can read, with no AI writing or opinion:
- A story's rank is the number of countries whose press covers it.
- Context is attached only when it is about a country named in the story's headlines.
- Odds and forecasts are other people's, always shown with their source.
"""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import sys

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA
from feeds.connect import events, supplies, wording
from feeds.hormuz import sentence, undercounted
from feeds.news_tracker import LOCATION_MAP
from feeds.press import words

HISTORY = DATA / "history"
STORIES = 5

# A story must be about at least one of these, so celebrity and sport stories don't fill the brief
TOPICS = {
    "Conflict": "strike|strikes|struck|attack|war|missile|drone|troops|killed|ceasefire|truce|military|army|bomb|nuclear|hostage|prisoner|pow|invasion|airstrike|weapons|navy|houthi|hezbollah|hamas",
    "Politics": "election|vote|president|minister|parliament|government|protest|coup|summit|talks|treaty|sanctions|resolution|congress|kremlin|diplomat|un|security council|court|law",
    "Economy": "economy|oil|gas|inflation|bank|tariff|trade|market|currency|debt|shipping|export|import|prices|rates|port|central bank",
    "Disaster": "earthquake|storm|flood|hurricane|cyclone|wildfire|eruption|drought|collapse|explosion|outbreak|virus|famine|landslide",
}
# Other names a headline uses for a country. Capitals count, because "Moscow says" is about Russia.
ALIASES = {
    "United States": "u.s.|us|usa|america|american|americans|washington|trump|pentagon|white house",
    "United Kingdom": "uk|britain|british|london", "Russia": "russian|russians|moscow|kremlin|putin", "China": "chinese|beijing|xi jinping",
    "Ukraine": "ukrainian|ukrainians|kyiv|zelensky|zelenskyy", "Iran": "iranian|tehran", "Israel": "israeli|idf|netanyahu|jerusalem",
    "Palestine": "palestinian|palestinians|gaza|west bank|hamas", "Lebanon": "lebanese|beirut|hezbollah", "Yemen": "yemeni|houthi|houthis|sanaa|hodeidah",
    "Saudi Arabia": "saudi|riyadh", "Turkey": "turkiye|türkiye|turkish|ankara|erdogan", "North Korea": "north korean|pyongyang|kim jong un|kim jong-un",
    "South Korea": "south korean|seoul", "Japan": "japanese|tokyo", "India": "indian|delhi|modi", "Pakistan": "pakistani|islamabad", "Taiwan": "taiwanese|taipei",
    "Cuba": "cuban|havana", "Venezuela": "venezuelan|caracas", "Syria": "syrian|damascus", "Iraq": "iraqi|baghdad", "Egypt": "egyptian|cairo",
    "Germany": "german|berlin", "France": "french|paris", "Sudan": "sudanese|khartoum", "Ethiopia": "ethiopian|addis ababa", "Nigeria": "nigerian|abuja",
    "Congo, DRC": "dr congo|drc|congolese|kinshasa", "Serbia": "serbian|belgrade", "United Arab Emirates": "uae|emirati|dubai|abu dhabi", "Afghanistan": "afghan|kabul|taliban",
}
# Routes whose traffic matters to a story about these countries
ROUTES = {"Strait of Hormuz": ["Iran", "Oman", "United Arab Emirates"], "Bab el-Mandeb Strait": ["Yemen", "Djibouti", "Eritrea"],
          "Suez Canal": ["Egypt"], "Bosporus Strait": ["Turkey"], "Panama Canal": ["Panama"], "Malacca Strait": ["Malaysia", "Singapore", "Indonesia"]}

# While ships hide their signal around Hormuz, counts of visits to these countries' ports are far too low to quote
GULF_PORTS = {"IRN", "IRQ", "KWT", "BHR", "QAT", "ARE", "SAU", "OMN"}


def has(text: str, names: str) -> bool:
    return re.search(rf"(?<![\w-])(?:{names})(?![\w-])", text) is not None


def patterns(countries: list[str]) -> dict[str, str]:
    out = {c: re.escape(c.lower()) for c in countries}
    for c, names in ALIASES.items():
        out[c] = "|".join(filter(None, [re.escape(c.lower()), *(re.escape(n) for n in names.split("|"))]))
    return out


def places(texts: list[str], names: dict[str, str]) -> list[str]:
    """Countries named in at least a third of a story's headlines, most mentioned first."""
    count = Counter(c for t in texts for c, p in names.items() if has(t.lower().replace("south korea" if c == "Korea" else "\0", ""), p))
    if "Sudan" in count and all("south sudan" in t.lower() for t in texts if "sudan" in t.lower()):
        del count["Sudan"]
    return [c for c, n in count.most_common() if n >= max(1, len(texts) / 3)]


def topic(texts: list[str]) -> str | None:
    score = {k: sum(has(t.lower(), p) for t in texts) for k, p in TOPICS.items()}
    best = max(score, key=lambda k: score[k])
    return best if score[best] >= len(texts) / 2 else None


def similar(a: dict[str, Any], b: dict[str, Any]) -> bool:
    x, y = set(a["terms"]), set(b["terms"])
    return len(x & y) / len(x | y) >= 0.33 if x | y else False


def rows(world: dict[str, Any], key: str) -> list[dict[str, Any]]:
    return world.get(key, {}).get("rows", [])


def context(where: list[str], terms: list[str], world: dict[str, Any], routes: list[dict[str, Any]], names: dict[str, str], now: datetime) -> tuple[list, list]:
    measured, ahead = [], []
    # The US appears in most world news, so its own figures are only shown when it is the main subject
    # Only a story's two main countries count: a passing mention isn't a reason to attach figures
    focus = ([c for c in where if c != "United States"] or where)[:2]
    for r in routes:
        if any(c in ROUTES.get(r["name"], []) for c in focus) and r["status"] != "normal" and r.get("ships_year_ago"):
            if r["name"] == "Strait of Hormuz":
                v = r.get("verified")
                measured.append({"text": sentence(r), "source": f"{v['source']}, a verified minimum" if v else "IMF PortWatch", "date": v["to"] if v else r["as_of"], "lat": r["lat"], "lon": r["lon"]})
                continue
            measured.append({"text": f"{r['name']}: {r['ships_week']:.0f} ships a day, against {r['ships_year_ago']:.0f} a year ago", "source": "IMF PortWatch", "date": r["as_of"], "lat": r["lat"], "lon": r["lon"]})
    for o in rows(world, "outages"):
        if o["country"] in focus:
            measured.append({"text": f"{o['country']}: internet connections dropped on {len(o['signals'])} separate measurements", "source": "IODA", "date": o["start"][:10]})
    for a in rows(world, "advisories"):
        if a["country"] in focus and now - datetime.fromisoformat(a["updated"]) < timedelta(days=7):
            measured.append({"text": f"US travel advice for {a['country']} updated: now level {a['level']} of 4", "source": "US State Department", "date": a["updated"][:10], "url": a["url"]})
    for f in rows(world, "forecasts"):
        if f["country"] in focus and f["deaths"] >= 10 and f["before"]:
            change = "up from" if f["deaths"] > f["before"] * 1.1 else "down from" if f["deaths"] < f["before"] * 0.9 else "little changed from"
            ahead.append({"text": f"{f['country']}: about {f['deaths']:,.0f} deaths a month forecast in fighting involving a government, {change} {f['before']:,.0f} in the last forecast", "source": "VIEWS (Uppsala and PRIO)"})
    found = []
    for o in rows(world, "odds"):
        q = o["question"].lower()
        named = [c for c in where if has(q, names[c])]
        shared = [t for t in terms if len(t) > 3 and t in q and not any(has(t, names[c]) for c in named)]
        if len(named) >= 2 or (named and named[0] != "United States" and shared):
            found.append((len(named) + len(shared), o["traded"], o))
    for _, _, o in sorted(found, key=lambda x: x[:2], reverse=True)[:2]:
        ahead.append({"text": o["question"], "chance": o["chance"], "week": o["week"], "source": "Polymarket", "url": o["url"]})
    return measured, ahead


def newly_displaced(where: list[str], isos: dict[str, str], spots: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Countries where at least a thousand people were reported displaced by conflict in the last 30 days."""
    since, out = (now - timedelta(days=30)).date().isoformat(), []
    for c in where:
        people = sum(d["people"] for d in rows(spots, "displaced") if d["iso"] == isos.get(c) and d["cause"] == "Conflict" and d["date"] >= since)
        if people >= 1000:
            out.append({"text": f"{c}: about {people:,} people displaced by conflict in 30 days", "source": "IDMC, provisional", "date": now.date().isoformat()})
    return out


def also_recorded(events: list[dict[str, Any]], stories: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Events listed by Wikipedia's editors that the five stories don't cover, at most two from each topic."""
    covered = [set(words(" ".join([s["title"], *(r["title"] for r in s["reports"])]))) for s in stories]
    out: list[dict[str, Any]] = []
    for e in events:
        mine = set(words(e["text"]))
        if e["topic"] == "Sports" or sum(o["topic"] == e["topic"] for o in out) >= 2 or any(len(mine & c) >= 4 for c in covered):
            continue
        out.append(e)
    return out[:8]


def port_changes(where: list[str], isos: dict[str, str], harbours: dict[str, Any], hidden: bool = False) -> list[dict[str, Any]]:
    """Countries whose ports are at least a third quieter or busier than the same weeks last year."""
    out = []
    for c in where:
        if hidden and isos.get(c) in GULF_PORTS:
            continue
        ports = [p for p in harbours.get("rows", []) if p["iso"] == isos.get(c)]
        for key, what in (("ships", "ship"), ("tankers", "tanker")):
            now, before = sum(p[key] for p in ports), sum(p[key + "_year_ago"] for p in ports)
            if before >= 12 and abs(now / before - 1) >= 0.33:
                out.append({"text": f"{c}: {now:,} {what} visits to its ports in {harbours['days']} days, against {before:,} a year ago", "source": "IMF PortWatch, ships with their signal off aren't counted", "date": harbours["to"]})
    return out


def notable(world: dict[str, Any], routes: list[dict[str, Any]], now: datetime) -> list[dict[str, Any]]:
    """Things that were measured or officially announced, whether or not the press noticed."""
    out = []
    for m in rows(world, "money"):
        if m["bigger_than"] >= 90:
            size = f"{abs(m['day']):.1f}%" if m["kind"] == "percent" else f"{abs(m['day']):.2f} points"
            out.append({"text": f"{m['name']} {'rose' if m['day'] > 0 else 'fell'} {size}, a bigger daily move than {m['bigger_than']}% of the past year", "source": "FRED", "date": m["date"]})
    for d in rows(world, "disasters"):
        out.append({"text": f"{d['level']} alert: {d['name']}", "source": "GDACS", "date": d["from"][:10], "url": d["url"], "lat": d["lat"], "lon": d["lon"]})
    for o in rows(world, "outages"):
        out.append({"text": f"Internet connections dropped in {o['country']}", "source": "IODA", "date": o["start"][:10]})
    for a in rows(world, "advisories"):
        if a["level"] >= 3 and now - datetime.fromisoformat(a["updated"]) < timedelta(days=4):
            out.append({"text": f"US travel advice updated for {a['country']}: level {a['level']} of 4", "source": "US State Department", "date": a["updated"][:10], "url": a["url"]})
    for b in rows(world, "outbreaks"):
        if now - datetime.fromisoformat(b["published"].replace("Z", "+00:00")) < timedelta(days=4):
            out.append({"text": f"Disease outbreak notice: {b['title']}", "source": "WHO", "date": b["published"][:10], "url": b["url"]})
    for r in routes:
        if r["status"] in ("match", "drop_only", "drop_news_unknown"):
            out.append({"text": f"{r['name']}: ship traffic has just fallen well below normal", "source": "IMF PortWatch", "date": r["as_of"], "lat": r["lat"], "lon": r["lon"]})
    return out


def build(press: dict[str, Any], world: dict[str, Any], routes: list[dict[str, Any]], last: dict[str, Any] | None, now: datetime, harbours: dict[str, Any] | None = None, facts: dict[str, Any] | None = None, spots: dict[str, Any] | None = None, exposure: dict[str, Any] | None = None, quakes: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    names = patterns([f["country"] for f in rows(world, "forecasts")])
    isos = {f["country"]: f["iso"] for f in rows(world, "forecasts")}
    hidden = undercounted(next((r for r in routes if r["name"] == "Strait of Hormuz"), None))
    stories: list[dict[str, Any]] = []
    for s in press["stories"]:
        texts = [r["title"] for r in s["reports"]]
        kind = topic(texts)
        if not kind or any(similar(s, t) for t in stories):
            continue
        where = places(texts, names)
        focus = [c for c in where if c != "United States"][:2] or where[:1]
        measured, ahead = context(where, s["terms"], world, routes, names, now)
        measured += newly_displaced([c for c in where if c != "United States"][:2] or where[:1], isos, spots or {}, now)
        measured += port_changes([c for c in where if c != "United States"][:2] or where[:1], isos, harbours or {}, hidden)
        centre = next((c for c in sorted(where, key=lambda c: c == "United States") if c.lower() in LOCATION_MAP), None)
        spot = LOCATION_MAP[centre.lower()] if centre else None
        stories.append({**s, "topic": kind, "places": where, "files": [[c, isos[c]] for c in where[:3] if c in isos], "from": [[c, isos[c]] for c in s["countries"] if c in isos], "spot": centre, "lat": spot and spot[0], "lon": spot and spot[1], "measured": measured, "ahead": ahead,
                        "events": events(s["reports"], [isos[c] for c in where if c in isos], quakes or [], rows(spots or {}, "volcanoes"), harbours or {}, now),
                        "wording": wording(s["reports"]) if kind == "Conflict" else [],
                        "supplies": supplies([(c, isos[c]) for c in focus if c in isos], [r for r, near in ROUTES.items() if any(c in near for c in focus)], exposure or {}),
                        "new": not any(similar(s, t) for t in last["stories"]) if last else None})
        if len(stories) == STORIES:
            break
    moved = sorted((o for o in rows(world, "odds") if abs(o["week"]) >= 5), key=lambda o: abs(o["week"]), reverse=True)[:4]
    rising = sorted((f for f in rows(world, "forecasts") if f["before"] and f["deaths"] >= 25 and f["deaths"] > f["before"] * 1.25), key=lambda f: f["deaths"] - f["before"], reverse=True)[:4]
    return {"generated_at": now.isoformat(), "date": now.date().isoformat(), "compared_with": last["date"] if last else None, "stories": stories,
            "notable": notable(world, routes, now), "recorded": also_recorded(rows(facts or {}, "recorded"), stories),
            "elections": [e for e in rows(facts or {}, "elections") if e["date"] <= (now + timedelta(days=45)).date().isoformat()], "odds_moved": moved, "forecasts_rising": rising,
            "money": [{k: v for k, v in m.items() if k != "history"} for m in rows(world, "money")],
            "press": {"headlines": press["headlines"], "answered": sum(bool(v) for v in press["outlets"].values()), "outlets": len(press["outlets"]), "at": press["generated_at"]},
            "ages": {k: v["fetched"] for k, v in world.items() if isinstance(v, dict)}}


def main() -> None:
    read = lambda name: json.loads((DATA / name).read_text())
    maybe = lambda name: read(name) if (DATA / name).exists() else {}
    now = datetime.now(timezone.utc)
    HISTORY.mkdir(exist_ok=True)
    older = sorted(p for p in HISTORY.glob("*.json") if p.stem < now.date().isoformat())
    last = json.loads(older[-1].read_text()) if older else None
    world = read("world_live.json")
    brief = build(read("press_live.json"), world, read("chokepoints_live.json")["chokepoints"], last, now, maybe("ports_live.json").get("ports"), maybe("countries_live.json"), maybe("places_live.json"), maybe("exposure_live.json"), maybe("earthquake_live.json").get("earthquakes"))
    text = json.dumps(brief, ensure_ascii=False)
    (DATA / "brief_live.json").write_text(text)
    # Kept every day, with every forecast shown, so each source can be scored later
    (HISTORY / f"{brief['date']}.json").write_text(json.dumps({**brief, "all_odds": rows(world, "odds"), "all_forecasts": rows(world, "forecasts")}, ensure_ascii=False))
    print(f"{len(brief['stories'])} stories, {len(brief['notable'])} notable changes")


if __name__ == "__main__":
    main()
