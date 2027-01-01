#!/usr/bin/env python3
"""The wars and stand-offs Atlas follows. The list changes by itself, by rules anyone can read.

A place is followed for any of three reasons:
- "news": fighting there is in headlines from at least 4 outlets in 3 places over the last three days
- "deadly": forecasters expect at least 100 deaths a month there, whether or not anyone is reporting it
- "bets": people are trading real money on a war starting there
It is dropped once none of these has been true for two weeks.

conflicts.json names the better-known ones, and what else to measure for each. Any other country is added by the same
rules, using its own name. Iran and Hormuz has its own file, situations.py, because more is published about it.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.brief import has, patterns
from feeds.common import DATA, HEADERS, get, save
from feeds.connect import wording
from feeds.hormuz import TRACKER, read_attacks
from feeds.situations import DAY, being_argued, disputes, history, plain, sharpest, span, when

OUT = DATA / "conflicts_live.json"
KNOWN = json.loads((Path(__file__).resolve().parent / "conflicts.json").read_text(encoding="utf-8"))
OUTLETS, PLACES, RECENT, DEADLY = 4, 3, 3 * DAY, 100
QUIET_FOR = 14 * DAY
TRADED, TRADED_TODAY = 5_000, 10_000  # dollars
JUMP = 12  # points in the odds
KEEP_NEWS, KEEP_DAYS = 120, 30
logger = logging.getLogger("atlas_intel.conflicts")

CALLED = {"Congo, DRC": "DR Congo"}  # VIEWS, UCDP and everyday English don't always use the same name
UCDP = {v: k for k, v in CALLED.items()}
# Words that take a side. "Strike" against "attack" says little, but these are a choice
LOADED = {"aggression", "massacre", "martyred", "murdered", "eliminated", "assassinated", "terrorist", "resistance", "invasion"}

FIGHTING = (r"(?<![\w-])(?:strikes?|airstrikes?|struck|attack\w*|missiles?|drones?|shell(?:ing|ed|s)|bomb(?:s|ed|ing|ings)?|killed|kills|troops|soldiers?|offensive|rebels?|militants?|insurgents?|jihadists?|gunmen|"
            r"ceasefire|truce|war|invasion|invade\w*|blockades?|front ?line|clashes|fighters|paramilitar\w*|militia\w*|coup|siege|hostages?|prisoners?|peace (?:deal|talks))(?![\w-])")
# Words that share a headline with "killed" or "strike" but have nothing to do with a war
NOT_WAR = r"(?<!\w)(?:avalanche|earthquake|quake|crash\w*|accident|trade war|flood\w*|landslide|storm|cyclone|fire kills|stampede|hunger strikes?|cricket|football|world cup|general strike|strike action)(?!\w)"
BET = r"ceasefire|invade|military action|strike|capture|recapture|\benters?\b|attack|peace deal|withdraws?|regime falls?|\bwar\b|target|blockade|airspace|closed"
NOT_BET = r"votes|sweep|\bsay\b|visit|meet|resolution|highest|which"
TAGS = ("ukraine", "russia", "cuba", "taiwan", "yemen", "lebanon", "gaza", "syria", "pakistan", "india", "north-korea", "venezuela", "military-action")


def load(name: str) -> dict[str, Any]:
    try:
        return json.loads((DATA / name).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def rows(name: str, part: str) -> list[dict[str, Any]]:
    return (load(name).get(part) or {}).get("rows", [])


# --- Headlines ------------------------------------------------------------------------------------------------------

def about(title: str, pattern: str) -> bool:
    """Names the place, and is about fighting or an end to it."""
    return bool(re.search(rf"(?<![\w-])(?:{pattern})(?![\w-])", title, re.I) and re.search(FIGHTING, title, re.I) and not re.search(NOT_WAR, title, re.I))


def press(news: list[dict[str, Any]], pattern: str, old: dict[str, Any], now: float) -> tuple[list[dict[str, Any]], list[list[float]]]:
    """Headlines kept so far, and how many there were in every six hours. Only the newest are kept in full."""
    had = {h["url"] for h in old.get("headlines", [])}
    fresh = [{**h, "kept": now} for h in news if h["url"] not in had and about(h["title"], pattern)]
    seen = sorted([*fresh, *old.get("headlines", [])], key=lambda h: h["published"], reverse=True)
    six = 6 * 3600
    counts = {int(t): n for t, n in old.get("blocks", [])}
    passed = set(old.get("counted", []))
    for h in fresh:
        if h["url"] not in passed:
            block = int(when(h["published"]) // six * six)
            counts[block] = counts.get(block, 0) + 1
    return [h for h in seen if now - when(h["published"]) < KEEP_DAYS * DAY][:KEEP_NEWS], sorted([t, n] for t, n in counts.items() if now - t < KEEP_DAYS * DAY)


def spread(headlines: list[dict[str, Any]], now: float) -> tuple[int, int]:
    """Outlets and places with a headline about it in the last three days."""
    late = [h for h in headlines if now - when(h["published"]) < RECENT]
    return len({h["outlet"] for h in late}), len({h["country"] for h in late})


# --- Bets -----------------------------------------------------------------------------------------------------------

def markets() -> list[dict[str, Any]]:
    """Every open bet about a conflict, once each, with the event it belongs to."""
    found: dict[str, dict[str, Any]] = {}
    for tag in TAGS:
        for e in get("https://gamma-api.polymarket.com/events", limit=50, closed="false", tag_slug=tag, order="volume24hr", ascending="false").json():
            for m in e["markets"]:
                if re.search(BET, m["question"], re.I) and not re.search(NOT_BET, m["question"], re.I) and m.get("endDate") and m.get("clobTokenIds"):
                    found[m["id"]] = {**m, "event": e["slug"], "busy": float(e.get("volume24hr") or 0)}
    return list(found.values())


def pick_bets(all_markets: list[dict[str, Any]], pattern: str, old: list[dict[str, Any]], now: float, most: int = 2) -> list[dict[str, Any]]:
    """The busiest questions about a place, one date from each. One already on the page stays while it's open, so a line never jumps to a new question."""
    mine = [m for m in all_markets if re.search(pattern, m["question"], re.I)]
    traded = lambda m: float(m.get("volume") or 0)
    usable = [m for m in mine if not m.get("closed") and m.get("umaResolutionStatus") is None and traded(m) >= TRADED and when(m["endDate"]) > now + 3 * DAY]
    events: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for m in usable:
        events[m["event"]].append(m)
    had, out = {b["id"] for b in old}, []
    for group in sorted(events.values(), key=lambda g: (-any(m["id"] in had for m in g), -g[0]["busy"], -max(map(traded, g)))):
        kept = [m for m in group if m["id"] in had]
        near = [m for m in group if now + 10 * DAY < when(m["endDate"]) < now + 200 * DAY]
        out.append(max(kept or near or group, key=traded))
    return out[:most]


def bet_rows(chosen: list[dict[str, Any]], old: list[dict[str, Any]], contested: set[str]) -> list[dict[str, Any]]:
    before = {b["id"]: b for b in old}
    out = []
    for m in chosen:
        try:
            line = history(m)
        except (requests.RequestException, ValueError, KeyError, IndexError) as exc:
            logger.warning("odds for %s failed (%s): keeping the last ones", m["id"], type(exc).__name__)
            line = before.get(m["id"], {}).get("history", [])
        if line:
            out.append({"id": m["id"], "theme": m["event"], "event": m["event"], "label": plain({"theme": "", "question": m["question"]}), "question": m["question"], "by": "", "ends": when(m["endDate"]), "traded": round(float(m.get("volume") or 0)),
                        "settled": None, "disputed": m["event"] in contested, "url": f"https://polymarket.com/event/{m['event']}", "history": line})
    return out


# --- Prices, ships and attacks --------------------------------------------------------------------------------------

def price(symbol: str) -> list[list[float]]:
    """Hour by hour. Yahoo labels each hour with its start, so an hour is added, as in situations.py."""
    r = get(f"https://query1.finance.yahoo.com/v8/finance/chart/{symbol}", range="1mo", interval="1h").json()["chart"]["result"][0]
    now = int(time.time())
    return [[min(t + 3600, now), round(c, 2)] for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c]


def ships(port: str) -> list[list[Any]]:
    from feeds.chokepoint_tracker import PORTWATCH
    since = (datetime.now(timezone.utc).date() - timedelta(days=45)).isoformat()
    found = get(PORTWATCH, where=f"portid='{port}' AND date >= DATE '{since}'", f="json", outFields="date,n_total,n_tanker", orderByFields="date ASC", resultRecordCount=100).json()["features"]
    return [[f["attributes"]["date"], f["attributes"]["n_total"], f["attributes"]["n_tanker"]] for f in found]


# --- What stands out ------------------------------------------------------------------------------------------------

def findings(s: dict[str, Any], of: int, now: float) -> list[dict[str, Any]]:
    out = []
    out += being_argued(s["disputes"])
    for b in s["bets"]:
        fall, rise = sharpest(b["history"], now - 3 * DAY), sharpest([[t, 100 - v] for t, v in b["history"]], now - 3 * DAY)
        up = bool(rise and (not fall or rise[2] - rise[3] > fall[2] - fall[3]))
        move = rise if up else fall
        if move and move[2] - move[3] >= JUMP:
            a, z = (100 - move[2], 100 - move[3]) if up else (move[2], move[3])
            out.append({"id": f"jump-{b['id']}", "at": move[1], "title": f"These odds {'jumped' if up else 'dropped'} suddenly", "links": [{"text": b["question"], "url": b["url"], "by": "Polymarket"}],
                        "text": f"{span(move[0], move[1])}, they went from {a:.0f}% to {z:.0f}%. {'A related bet is in dispute, so this may be about the rules and not the war.' if b['disputed'] else 'Check the headlines from around then. Atlas doesn’t know what caused it.'}"})
    deaths = s["forecast"]
    if deaths and deaths["deaths"] >= DEADLY and s["outlets"] < OUTLETS:
        said = f"only {s['outlets']} of the {of} outlets Atlas reads" if s["outlets"] else f"none of the {of} outlets Atlas reads"
        out.append({"id": "unreported", "at": now, "title": "Deadly, but barely in the headlines", "links": [],
                    "text": f"Forecasters expect about {deaths['deaths']:,.0f} deaths a month from fighting here over the next three months, but {said} had a headline about it in the last three days. They’re all in English, so the local press may be covering it."})
    late = [h for h in s["headlines"] if now - when(h["published"]) < RECENT]
    for w in [w for w in wording(late) if any(x["word"] in LOADED for x in w["words"])][:2]:
        words = [f"“{x['word']}” ({', '.join(list(dict.fromkeys(x['outlets']))[:3])})" for x in w["words"][:4]]
        if len({o for x in w["words"] for o in x["outlets"]}) >= 4:
            out.append({"id": f"words-{w['subject'][4:]}", "at": now, "title": f"Different words for {w['subject'].lower()}", "links": [], "text": f"In the last three days, headlines said {', '.join(words[:-1])} or {words[-1]}. They may not all be about the same event."})
    return out


def reasons(outlets: int, places: int, deaths: float, busy: float) -> list[str]:
    """Why a place is being followed now, most urgent first."""
    return [r for r, yes in (("news", outlets >= OUTLETS and places >= PLACES), ("deadly", deaths >= DEADLY), ("bets", busy >= TRADED_TODAY)) if yes]


def main() -> None:
    now, old = time.time(), {s["id"]: s for s in load("conflicts_live.json").get("situations", {}).get("rows", [])}
    news, forecasts = load("headlines_live.json").get("rows", []), rows("world_live.json", "forecasts")
    if not news:
        raise SystemExit("The headlines haven't been collected yet")
    of = len({h["outlet"] for h in news})
    expected = {f["country"]: f for f in forecasts}
    recorded: dict[str, int] = defaultdict(int)
    war = load("military_watch.json").get("conflict", {})
    for e in war.get("rows", []):
        recorded[UCDP.get(e["country"], e["country"])] += int(e.get("deaths") or 0)
    try:
        bets = markets()
    except (requests.RequestException, ValueError, KeyError) as exc:
        logger.warning("bets failed (%s): keeping the last ones", type(exc).__name__)
        bets = None
    covered = {c for k in KNOWN for c in k["covers"]} | {"Iran", "United States"}  # Iran has its own file, and the US is a side in many of these, not the place
    names = patterns(list(expected))
    extra = [{"id": re.sub(r"\W+", "-", c.lower()).strip("-"), "name": CALLED.get(c, c), "covers": [c], "news": names[c], "bets": rf"\b(?:{re.escape(c)})\b", "auto": True} for c in expected if c not in covered]
    out, step = [], 0
    jobs = [*KNOWN, *extra]
    for k in jobs:
        before = old.get(k["id"], {})
        headlines, blocks = press(news, k["news"], before, now)
        outlets, places_ = spread(headlines, now)
        deaths = sum(expected[c]["deaths"] for c in k["covers"] if c in expected)
        mine = [m for m in bets or [] if re.search(k["bets"], m["question"], re.I)]
        busy = sum({m["event"]: m["busy"] for m in mine if float(m.get("volume") or 0) >= TRADED}.values()) if bets is not None else before.get("busy", 0)
        why = reasons(outlets, places_, deaths, busy)
        last = now if why else before.get("last", 0)
        if not why and now - last > QUIET_FOR:
            continue
        step += 1
        print(f"@ {step} {len(jobs)}", flush=True)
        was = sum(expected[c].get("before") or 0 for c in k["covers"] if c in expected)
        arguing = before.get("disputes", []) if bets is None else disputes(bets, k["bets"], before.get("disputes", []), now)
        contested = {d["event"] for d in arguing if not d["to"]}
        s: dict[str, Any] = {
            "id": k["id"], "name": k["name"], "at": k.get("at") or middle(k["covers"][0], war.get("rows", [])) or before.get("at"), "auto": bool(k.get("auto")), "why": why, "last": last, "since": before.get("since", now),
            "outlets": outlets, "places": places_, "of": of, "busy": round(busy), "forecast": {"deaths": round(deaths), "before": round(was)} if deaths >= 1 else None,
            "recorded": {"deaths": sum(recorded[c] for c in k["covers"]), "from": war.get("from"), "to": war.get("to")} if any(recorded[c] for c in k["covers"]) else None,
            "headlines": headlines, "blocks": blocks, "disputes": arguing,
            "bets": before.get("bets", []) if bets is None else bet_rows(pick_bets(bets, k["bets"], before.get("bets", []), now), before.get("bets", []), contested)}
        for part, spec, run_ in (("price", k.get("price"), price), ("ships", k.get("ships"), ships)):
            if spec:
                try:
                    line = run_(spec["symbol"] if part == "price" else spec["port"])
                except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as exc:
                    logger.warning("%s for %s failed (%s): keeping the last ones", part, k["id"], type(exc).__name__)
                    line = before.get(part, {}).get("line", [])
                s[part] = {**spec, "line": line}
        if k.get("attacks"):
            try:
                s["attacks"] = read_attacks(get(f"{TRACKER}/api/incidents").json(), now - 45 * DAY, tuple(k["attacks"]))
            except (requests.RequestException, ValueError, KeyError) as exc:
                logger.warning("attacks for %s failed (%s): keeping the last ones", k["id"], type(exc).__name__)
                s["attacks"] = before.get("attacks", [])
        s["findings"] = findings(s, of, now)
        out.append(s)
    order = {"news": 0, "deadly": 1, "bets": 2}
    out.sort(key=lambda s: (order.get(s["why"][0], 3) if s["why"] else 3, -s["outlets"], -(s["forecast"] or {"deaths": 0})["deaths"]))
    stamp = datetime.now(timezone.utc).isoformat()
    save(OUT, {"generated_at": stamp, "situations": {"fetched": stamp, "rows": out}})
    from feeds.score import settle
    print(f"{settle()} of your guesses settled")
    for s in out:
        print(f"{s['name'][:26]:27} {','.join(s['why']) or 'quiet':18} {s['outlets']:2} outlets, forecast {(s['forecast'] or {}).get('deaths', 0):>5}, {len(s['bets'])} bets, {len(s['disputes'])} disputed, {[f['id'] for f in s['findings']]}")


def middle(country: str, events: list[dict[str, Any]]) -> list[float] | None:
    """Where most of the recorded fighting in a country has been, for the globe."""
    spots = [(e["lat"], e["lon"]) for e in events if UCDP.get(e["country"], e["country"]) == country]
    if not spots:
        return None
    mid = lambda v: sorted(v)[len(v) // 2]
    return [round(mid([a for a, _ in spots]), 2), round(mid([b for _, b in spots]), 2)]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    main()
