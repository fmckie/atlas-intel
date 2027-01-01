#!/usr/bin/env python3
"""One situation on one page: bets, oil, ships, attacks and headlines about Iran and Hormuz, on the same clock.

Each source is kept with its own past, so the page can work out what changed since you last looked. Then three fixed
rules look for places where the sources disagree. Atlas never picks a winner. The rules word everything except the
notes in situation_notes.json, which explain an unusual event, are drafted with AI from a linked article, and say so.
"""

from __future__ import annotations

import json
import logging
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get
from feeds.hormuz import attacks, crossings, undercounted, verified

OUT = DATA / "situations_live.json"
NOTES = Path(__file__).resolve().parent / "situation_notes.json"  # added one at a time, each from a linked article
DAY = 86400
KEEP_DAYS = 30
MIN_TRADED = 10_000  # dollars. Below this, a few people can set the odds

# theme: how the question is worded, and a short name for what "yes" means
BETS = {
    "us_iran": (r"^US x Iran effective ceasefire continues through ", "US and Iran ceasefire holds"),
    "israel_iran": (r"^Israel x Iran ceasefire continues through ", "Israel and Iran ceasefire holds"),
    "normal": (r"^Strait of Hormuz traffic returns to normal by ", "Hormuz traffic back to normal"),
    "blockade": (r"^US announces end of Iranian blockade by ", "US ends its blockade of Iran"),
    "leadership": (r"^Iran leadership change by ", "Iran’s leadership changes"),
    "meeting": (r"^Next US-Iran senior diplomatic meeting by ", "US and Iran hold senior talks"),
}
CEASEFIRES = ("us_iran", "israel_iran")
SIDES = {"us_iran": ("It holds", "It breaks"), "israel_iran": ("It holds", "It breaks")}
BIG = 12  # points the odds must move to be worth comparing with oil
ABOUT = r"\b(?:iran|iranian|tehran|hormuz|irgc|araghchi|khamenei|bandar abbas|qeshm|isfahan|persian gulf)\b"
# and is about the conflict, shipping or oil, not everything else that happens in Iran
TOPIC = r"\b(?:war|strikes?|struck|attack\w*|missiles?|drones?|bomb\w*|explosions?|blasts?|military|navy|naval|centcom|troops|ceasefire|truce|talks|deal|summit|negotiat\w*|diplomat\w*|nuclear|enrichment|sanctions?|blockade|siege|hormuz|ships?|shipping|tankers?|vessels?|mines?|oil|crude|escalat\w*|threat\w*|retaliat\w*|revenge|imminent|trump|witkoff|regime)\b"
# A headline that says an attack is being considered, denied or not close, so hasn't clearly happened
NOT_YET = r"nothing imminent|no imminent|not imminent|weigh(?:s|ing)?|mulls?|considers?|considering|den(?:y|ies|ied)|no (?:us|u\.s\.|american) strikes?|undecided|no decision"
STRIKES = r"\b(?:strikes?|attacks?|war|struck)\b"


def when(text: str) -> float:
    return datetime.fromisoformat(re.sub(r"\+00$", "+00:00", text.strip()).replace("Z", "+00:00").replace(" ", "T")).timestamp()


def old_rows(name: str) -> list[Any]:
    try:
        return json.loads(OUT.read_text(encoding="utf-8"))[name]["rows"]
    except (OSError, ValueError, KeyError):
        return []


# --- Bets -----------------------------------------------------------------------------------------------------------

def choose(markets: list[dict[str, Any]], now: float) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """The open question to follow, and the last one that ended before its own date.

    A question with the same date as one that ended early comes first, because then the two can be compared.
    """
    traded = lambda m: float(m.get("volume") or 0)
    early = [m for m in markets if m.get("closed") and m.get("closedTime") and when(m["closedTime"]) < when(m["endDate"]) - DAY and now - when(m["closedTime"]) < 14 * DAY]
    ended = max(early, key=traded, default=None)
    live = [m for m in markets if not m.get("closed") and m.get("umaResolutionStatus") is None and traded(m) >= MIN_TRADED and when(m["endDate"]) > now + 3 * DAY]
    same = [m for m in live if ended and m["endDate"] == ended["endDate"]]
    near = [m for m in live if when(m["endDate"]) < now + 45 * DAY]
    return max(same or near or live, key=traded, default=None), ended


def once_trading(line: list[list[float]]) -> list[list[float]]:
    """Leave out a bet's first three hours. Its price starts near 50% until people trade, which would look like a big move."""
    later = [p for p in line if p[0] >= line[0][0] + 3 * 3600] if line else []
    return later if len(later) > 1 else line


def history(market: dict[str, Any]) -> list[list[float]]:
    token = json.loads(market["clobTokenIds"])[0]
    rows = get("https://data-api.polymarket.com/v2/prices-history", tokenId=token, interval="max", bucketSeconds=3600, limit=1000).json()["data"]
    since, line = time.time() - KEEP_DAYS * DAY, once_trading([[r["timestamp"], round(r["price"] * 100, 1)] for r in rows])
    return with_now([p for p in line if p[0] >= since], market, time.time())


def with_now(line: list[list[float]], market: dict[str, Any], now: float) -> list[list[float]]:
    """Odds can move a long way within the hour, so the price right now goes on the end."""
    if not line or market.get("closed") or not market.get("outcomePrices"):
        return line
    return [*(p for p in line if p[0] < now - 60), [round(now), round(float(json.loads(market["outcomePrices"])[0]) * 100, 1)]]


@lru_cache(maxsize=1)  # bets and disputes both need these
def iran_events() -> list[dict[str, Any]]:
    return get("https://gamma-api.polymarket.com/events", limit=100, closed="false", tag_slug="iran", order="volume24hr", ascending="false").json()


def bets() -> list[dict[str, Any]]:
    events = iran_events()
    now, out = time.time(), []
    for theme, (pattern, label) in BETS.items():
        found = {m["id"]: {**m, "slug_": e["slug"]} for e in events for m in e["markets"] if re.match(pattern, m["question"]) and m.get("endDate") and m.get("clobTokenIds")}
        pick, ended = choose(list(found.values()), now)
        disputed = any(m.get("umaResolutionStatus") == "disputed" for m in found.values())
        for m in filter(None, (pick, ended)):
            line = history(m)
            if not line:
                continue
            settled = None
            if m is ended:
                settled = {"at": when(m["closedTime"]), "yes": float(json.loads(m["outcomePrices"])[0]) > 0.5}
                line = [p for p in line if p[0] <= settled["at"]]
            out.append({"id": m["id"], "theme": theme, "label": label, "question": m["question"], "by": plain_date(re.sub(pattern, "", m["question"])), "ends": when(m["endDate"]),
                        "traded": round(float(m.get("volume") or 0)), "settled": settled, "disputed": disputed, "event": m["slug_"], "url": f"https://polymarket.com/event/{m['slug_']}", "history": line})
    if not out:
        raise ValueError("no open bets found")
    return out


# Questions whose own wording is too short to make sense alone
ASKS = {"leadership": "Will Iran’s supreme leader lose power by {}?", "meeting": "Will senior US and Iranian officials meet by {}?", "normal": "Will shipping through Hormuz be back to normal by {}?", "blockade": "Will the US end its blockade of Iran by {}?"}


def plain(b: dict[str, Any]) -> str:
    """The bet's question in everyday words."""
    if b["theme"] in SIDES:
        who = "the US and Iran" if b["theme"] == "us_iran" else "Israel and Iran"
        return f"Will the ceasefire between {who} last until {b['by']}?"
    if b["theme"] in ASKS:
        return ASKS[b["theme"]].format(b["by"])
    q = re.sub(r"\b([A-Z]\w+) x ([A-Z]\w+) ", r"\1 and \2 ", b["question"].strip().rstrip("?"))
    q = re.sub(r"(January|February|March|April|May|June|July|August|September|October|November|December) (\d+), (\d{4})", r"\2 \1 \3", q)
    q = re.sub(r"(\w+ and \w+) effective ceasefire continues through (.+)", r"Will the ceasefire between \1 last until \2", q)
    q = re.sub(r"^(\w+ and \w+) ceasefire by (.+)", r"Will \1 agree a ceasefire by \2", q)
    q = re.sub(r"^(Cuban|Iranian) regime falls by (.+)", r"Will the \1 government fall by \2", q)
    q = re.sub(r"^(Israel|Russia|China|Iran|Hezbollah|Hamas|Ukraine|Turkey|India|Pakistan|Venezuela|Trump|Putin) (\w+)s (?=\w)", r"Will \1 \2 ", q)
    q = re.sub(r"^(?:The )?(Houthis) (?=\w)", r"Will the \1 ", q)
    return f"{re.sub(r'between US and', 'between the US and', q)}?"


def disputes(all_markets: list[dict[str, Any]], pattern: str, old: list[dict[str, Any]], now: float) -> list[dict[str, Any]]:
    """Bets whose ruling is being argued over. Polymarket publishes that, but not when it began or why.

    So `from` is when Atlas first saw it. `early` means it was already going on then.
    """
    had = {d["id"]: d for d in old}
    live = {m["id"]: m for m in all_markets if m.get("umaResolutionStatus") == "disputed" and re.search(pattern, m["question"], re.I)}
    out = [had.get(i) or {"id": i, "question": m["question"], "event": m["event"], "url": f"https://polymarket.com/event/{m['event']}", "from": now, "to": None, "early": not old} for i, m in live.items()]
    out += [{**d, "to": d["to"] or now} for i, d in had.items() if i not in live]
    return [d for d in out if not d["to"] or now - d["to"] < KEEP_DAYS * DAY]


def being_argued(all_disputes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    now_ = [d for d in all_disputes if not d["to"]]
    if not now_:
        return []
    many = len(now_) > 1
    began = "They were already in dispute when Atlas first looked. " if many else "It was already in dispute when Atlas first looked. "
    return [{"id": "disputed", "at": max(d["from"] for d in now_), "title": f"{len(now_)} bets’ results are being argued over" if many else "A bet’s result is being argued over",
             "links": [{"text": d["question"], "url": d["url"], "by": "Polymarket"} for d in now_[:4]],
             "text": f"Polymarket lists {'these' if many else 'this'} as in dispute, which means people disagree about what happened or what the rules say. {began if all(d['early'] for d in now_) else ''}"
                     "Atlas can see the dispute but not the reason. Be careful with the odds on related questions until it’s settled."}]


def arguing() -> list[dict[str, Any]]:
    found = [{**m, "event": e["slug"]} for e in iran_events() for m in e["markets"]]
    return disputes(found, r"iran|hormuz", old_rows("disputes"), time.time())


# --- Oil and headlines ----------------------------------------------------------------------------------------------

def oil() -> list[list[float]]:
    """Brent, hour by hour. Hours when the market was shut are left out, never filled in.

    Yahoo gives the last price in each hour but labels it with the start, so an hour is added to line up with the odds.
    """
    r = get("https://query1.finance.yahoo.com/v8/finance/chart/BZ=F", range="1mo", interval="1h").json()["chart"]["result"][0]
    now = int(time.time())
    rows = [[min(t + 3600, now), round(c, 2)] for t, c in zip(r["timestamp"], r["indicators"]["quote"][0]["close"]) if c]
    if len(rows) < 24:
        raise ValueError("too few oil prices returned")
    return rows


def about(rows: list[dict[str, Any]], kept: list[dict[str, Any]], now: float) -> list[dict[str, Any]]:
    """Headlines that name this situation, added to the ones already kept. Outlets drop theirs after a day or two."""
    # `kept` is when Atlas first saved it, so the page can show where its own record begins
    had = {h["url"] for h in kept}
    seen = {h["url"]: h for h in [*({**r, "kept": now} for r in rows if r["url"] not in had), *kept] if now - when(h["published"]) < KEEP_DAYS * DAY and re.search(ABOUT, h["title"], re.I) and re.search(TOPIC, h["title"], re.I)}
    return sorted(seen.values(), key=lambda h: h["published"], reverse=True)


def headlines() -> list[dict[str, Any]]:
    if not (DATA / "headlines_live.json").exists():
        raise ValueError("headlines haven't been collected yet")
    return about(json.loads((DATA / "headlines_live.json").read_text(encoding="utf-8"))["rows"], old_rows("headlines"), time.time())


def weekly() -> list[dict[str, Any]]:
    """The verified weekly counts, newest first. `seen` is when Atlas first had it, as it's published days later."""
    new, old = verified(), old_rows("verified")
    same = next((v for v in old if v["to"] == new["to"]), None)
    return [{**new, "seen": same["seen"] if same else time.time()}, *(v for v in old if v["to"] != new["to"])][:12]


# --- Where the sources disagree -------------------------------------------------------------------------------------

def at(line: list[list[float]], t: float) -> float | None:
    """The last value at or before a moment."""
    past = [v for s, v in line if s <= t]
    return past[-1] if past else None


def clock(t: float) -> str:
    d = datetime.fromtimestamp(t, timezone.utc)
    return f"{d:%H:%M} on {d.day} {d:%B}"


def span(t0: float, t1: float) -> str:
    a, b = clock(t0), clock(t1)
    return f"Between {a.split(' on ')[0]} and {b} UTC" if a.split(" on ")[1] == b.split(" on ")[1] else f"Between {a} and {b} UTC"


def plain_date(text: str) -> str:
    """'January 8, 2027' as '8 January'."""
    m = re.match(r"([A-Z][a-z]+) (\d+)", text)
    return f"{m[2]} {m[1]}" if m else text


def sharpest(line: list[list[float]], since: float, hours: int = 2) -> tuple[float, float, float, float] | None:
    """The biggest fall within a couple of hours: when it began and ended, and the odds before and after.

    The shortest stretch holding nearly all of the fall is used, so a slow slide beforehand doesn't blur when it happened.
    """
    falls = [(t0, t1, v0, v1) for i, (t1, v1) in enumerate(line) if t1 >= since for t0, v0 in line[:i] if 0 < t1 - t0 <= hours * 3600 and v0 > v1]
    if not falls:
        return None
    most = max(v0 - v1 for _, _, v0, v1 in falls)
    return min((f for f in falls if f[2] - f[3] >= 0.9 * most), key=lambda f: (f[1] - f[0], f[3] - f[2]))


def bets_and_oil(all_bets: list[dict[str, Any]], price: list[list[float]], now: float) -> list[dict[str, Any]]:
    if not price:
        return []
    odds = [b for b in all_bets if b["theme"] in CEASEFIRES]
    return [f for f in (while_shut(odds, price[-1][0], now), one_alone(odds, now), before_oil(odds, price, now)) if f]


def name(b: dict[str, Any]) -> str:
    return f"{b['label'].replace(' holds', '')} lasting to {b['by']}"


def source(b: dict[str, Any]) -> list[dict[str, str]]:
    return [{"text": b["question"], "url": b["url"], "by": "Polymarket"}]


def while_shut(odds: list[dict[str, Any]], last: float, now: float) -> dict[str, Any] | None:
    """How far the odds are from where they stood when oil last traded. Ups and downs in between aren't counted."""
    if now - last < 3 * 3600:
        return None
    moved = [(then - b["history"][-1][1], then, b) for b in odds if not b["settled"] and (then := at(b["history"], last)) is not None]
    fall, then, b = max(moved, key=lambda x: abs(x[0]), default=(0, 0, None))
    if not b or abs(fall) < BIG:
        return None
    way = "fallen" if fall > 0 else "risen"
    return {"id": "oil-shut", "at": b["history"][-1][0], "title": f"The odds have {way} while oil isn’t trading", "links": source(b),
            "text": f"Oil last traded at about {clock(last)} UTC. Since then, the odds of the {name(b)} have {way} from {then:.0f}% to {b['history'][-1][1]:.0f}%. Oil’s price can’t show that until trading starts again."}


def one_alone(odds: list[dict[str, Any]], now: float) -> dict[str, Any] | None:
    """A ceasefire bet whose ruling is contested fell sharply, but the other ceasefire bet didn't follow."""
    for b in (b for b in odds if b["disputed"] and b["settled"]):
        fall = sharpest([p for p in b["history"] if p[0] < b["settled"]["at"] - 3 * 3600], now - 3 * DAY)
        other = next((o for o in odds if o["theme"] != b["theme"] and not o["settled"]), None)
        if not fall or not other or fall[2] - fall[3] < BIG:
            continue
        before, after = at(other["history"], fall[0]), at(other["history"], fall[1])
        if before is None or after is None or abs(before - after) > BIG / 3:
            continue
        return {"id": "alone", "at": fall[1], "title": "One ceasefire bet plunged. The other barely moved", "links": source(b) + source(other),
                "text": f"{span(fall[0], fall[1])}, the odds of the {name(b)} fell from {fall[2]:.0f}% to {fall[3]:.0f}%. The {name(other)} went from {before:.0f}% to {after:.0f}%. A matching US bet is in dispute, so the plunge may be about the bet’s rules, not news from the ground."}
    return None


def before_oil(odds: list[dict[str, Any]], price: list[list[float]], now: float) -> dict[str, Any] | None:
    """The sharpest fall in the odds over the last three days of trading, if oil hardly moved at the time."""
    last, falls = price[-1][0], []
    # A bet that ended early, or whose ruling is contested, can fall because of its rules. That says nothing about oil
    for b in (b for b in odds if not b["settled"] and not b["disputed"]):
        fall = sharpest([p for p in b["history"] if p[0] <= last], now - 3 * DAY)
        if fall and fall[2] - fall[3] >= BIG:
            falls.append((fall, b))
    if not falls:
        return None
    (t0, t1, v0, v1), b = max(falls, key=lambda x: x[0][2] - x[0][3])
    before, after = at(price, t0), at(price, t1)
    if before is None or after is None or abs(after / before - 1) >= 0.015:
        return None
    later = at(price, t1 + 12 * 3600)
    move, change = (later / after - 1) * 100, (after / before - 1) * 100
    then = f" Over the next 12 hours it {'rose' if move > 0 else 'fell'} {abs(move):.1f}%." if t1 + 12 * 3600 <= last and abs(move) >= 1 else ""
    still = f"moved only {abs(change):.1f}%" if abs(change) >= 0.1 else "barely moved"
    return {"id": "oil-late", "at": t1, "title": "The odds fell before oil moved" if then and move > 0 else "The odds fell and oil didn’t react", "links": source(b),
            "text": f"{span(t0, t1)}, the odds of the {name(b)} fell from {v0:.0f}% to {v1:.0f}%. Oil {still} in that time.{then} Once isn’t a pattern, so don’t assume the odds always lead."}


def settled_or_not(all_bets: list[dict[str, Any]], news: list[dict[str, Any]], now: float) -> dict[str, Any] | None:
    """A bet has ruled that a ceasefire broke, but headlines since still say an attack is only being considered."""
    b = next((b for b in all_bets if b["theme"] in CEASEFIRES and b["settled"] and not b["settled"]["yes"] and now - b["settled"]["at"] < 7 * DAY), None)
    if not b:
        return None
    since = [h for h in news if when(h["published"]) > b["settled"]["at"] and re.search(STRIKES, h["title"], re.I) and re.search(r"\bu\.?s\.?\b|trump|washington|centcom|america", h["title"], re.I)]
    doubt = [h for h in since if re.search(rf"\b(?:{NOT_YET})\b", h["title"], re.I)]
    firsts = list({h["outlet"]: h for h in reversed(doubt)}.values())
    if len(firsts) < 3:
        return None
    text = (f"At {clock(b['settled']['at'])} UTC, Polymarket settled its bet on the {name(b)} as no. Since then, {len(firsts)} outlets have run headlines saying new US strikes are being considered, denied or not close. "
            f"The bet counts any US air or missile strike on Iran since it opened, so the ruling may be about earlier strikes, not a new one.")
    return {"id": "settled", "at": b["settled"]["at"], "title": "A bet says the ceasefire broke. Headlines are about possible new strikes", "text": text,
            "links": [{"text": h["title"], "url": h["url"], "by": h["outlet"]} for h in sorted(firsts, key=lambda h: h["published"], reverse=True)[:3]] + source(b)}


def ship_counts(route: dict[str, Any] | None, weeks: list[dict[str, Any]], days: list[list[Any]]) -> dict[str, Any] | None:
    if not route or not weeks or not undercounted({**route, "verified": weeks[0]}):
        return None
    v, same = weeks[0], [d[1] for d in days if weeks[0]["from"] <= d[0] <= weeks[0]["to"]]
    third = f" An independent tracker counted {sum(same) / len(same):.0f} a day carrying goods in the same week." if len(same) == 7 else ""
    return {"id": "ships", "at": v["seen"], "title": "One ship count is far too low", "text": f"IMF PortWatch shows {route['ships_week']:.0f} ships a day, because it relies on ships’ own signals, and many are switched off or jammed. The UK’s maritime agency verified at least {v['day']:.0f} a day.{third} Atlas uses the verified figure.", "links": []}


def findings() -> list[dict[str, Any]]:
    d = json.loads(OUT.read_text(encoding="utf-8"))
    part, now = (lambda k: d.get(k, {}).get("rows", [])), time.time()
    try:
        routes = json.loads((DATA / "chokepoints_live.json").read_text(encoding="utf-8"))["chokepoints"]
    except (OSError, ValueError, KeyError):
        routes = []
    route = next((r for r in routes if r["name"] == "Strait of Hormuz"), None)
    return [f for f in (*being_argued(part("disputes")), settled_or_not(part("bets"), part("headlines"), now), *bets_and_oil(part("bets"), part("oil"), now), ship_counts(route, part("verified"), part("crossings"))) if f]


def notes() -> list[dict[str, Any]]:
    return [{**n, "from": when(n["from"]), "to": when(n["to"])} for n in json.loads(NOTES.read_text(encoding="utf-8"))]


def days() -> list[list[Any]]:
    """The tracker only offers 30 days, so keep the earlier ones."""
    new = crossings()
    return sorted([*(r for r in old_rows("crossings") if r[0] < new[0][0]), *new])[-180:]


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(OUT, {"verified": (weekly, 350), "crossings": (days, 55), "attacks": (attacks, 25), "bets": (bets, 9), "disputes": (arguing, 9), "oil": (oil, 14), "headlines": (headlines, 9), "notes": (notes, 0), "findings": (findings, 0)})
