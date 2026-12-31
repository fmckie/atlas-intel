#!/usr/bin/env python3
"""What moved, and why: the reasons market reporters give for each price move, checked against the price itself.

Fixed rules, no AI. A headline only counts as a reason if it is about this price, says it moved the way it really
did, and names a cause. If no headline does, Atlas says it doesn't know.
"""

from __future__ import annotations

import concurrent.futures
import html
import json
import logging
import re
import sys
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from statistics import mean
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, collect, get
from feeds.shares import closes, moves

OUT = DATA / "why_live.json"
FEEDS = {
    "Investing.com": ["https://www.investing.com/rss/news_11.rss", "https://www.investing.com/rss/news_25.rss", "https://www.investing.com/rss/news_14.rss", "https://www.investing.com/rss/news_1.rss"],
    "Rigzone": ["https://www.rigzone.com/news/rss/rigzone_latest.aspx"], "OilPrice.com": ["https://oilprice.com/rss/main"],
    "CNBC": ["https://www.cnbc.com/id/19836768/device/rss/rss.html", "https://www.cnbc.com/id/20910258/device/rss/rss.html", "https://www.cnbc.com/id/100003114/device/rss/rss.html"],
    "The Guardian": ["https://www.theguardian.com/business/oil/rss", "https://www.theguardian.com/uk/business/rss", "https://www.theguardian.com/business/stock-markets/rss"],
    "Financial Times": ["https://www.ft.com/markets?format=rss"], "MarketWatch": ["https://feeds.content.dowjones.io/public/rss/mw_topstories"],
    "New York Times": ["https://rss.nytimes.com/services/xml/rss/nyt/Business.xml"], "BBC": ["http://feeds.bbci.co.uk/news/business/rss.xml"],
    "FXStreet": ["https://www.fxstreet.com/rss/news"],
}
# id: name, price, fund that follows the same thing, unit, words for it, smallest weekly move worth explaining, goods entry in exposure.py
ASSETS = {
    "oil": ("Oil", "BZ=F", "BNO", "$ a barrel", r"oil|crude|brent|wti", 1.5, "oil"),
    "gas_eu": ("European gas", "TTF=F", None, "€ per megawatt hour", r"european gas|europe[’']s gas|eu gas|dutch gas|ttf", 3, "gas"),
    "gas_us": ("US natural gas", "NG=F", "UNG", "$ per million BTU", r"natural gas|natgas|us gas|u\.s\. gas|henry hub", 3, None),
    "gold": ("Gold", "GC=F", "GLD", "$ an ounce", r"gold|bullion", 1, None),
    "copper": ("Copper", "HG=F", "CPER", "$ a pound", r"copper", 1.5, "copper"),
    "wheat": ("Wheat", "ZW=F", "WEAT", "US cents a bushel", r"wheat|grains?", 1.5, "wheat"),
    "dollar": ("The US dollar", "DX-Y.NYB", None, "index", r"dollar|greenback", 0.4, None),
    "shares": ("US shares", "^GSPC", None, "S&P 500", r"stocks|wall street|s&p 500|nasdaq|dow", 0.7, None),
}
UP = r"rises?|rose|rising|gains?|gained|jumps?|jumped|surges?|surged|climbs?|climbed|rall(?:y|ies|ied)|rebounds?|rebounded|higher|soars?|soared|advances?|highest|record high"
DOWN = r"falls?|fell|falling|drops?|dropped|slides?|slid|slips?|slipped|sinks?|sank|tumbles?|tumbled|plunges?|plunged|lower|loss(?:es)?|losing|lowest|retreats?|eases?|eased|dips?|dipped|declines?|weakens?|down"
BECAUSE = r"\b(?:as|after|on|amid|following|because of|due to|with)\b"
AGAINST = r"\b(?:despite|overshadows?|outweighs?|offsets?|shrugs? off|even as)\b"
# What a cause is about, in plain words. The first match in a clause wins
CAUSES = [
    ("rising US stockpiles", r"(?:inventor\w+|stockpiles?|crude|storage)\s+(?:build|rise|rises|rose|surge|surges|jump|jumps|swell|climb)|inventory build|crude build"),
    ("falling US stockpiles", r"(?:inventor\w+|stockpiles?|storage)\s+(?:fall|falls|fell|drop|drops|draw|shrink|decline)|inventory draw|crude draw"),
    ("hopes of calm", r"cease-?fire|truce|peace|de-?escalat\w+|no immediate plans|talks|reopen\w*"),
    ("a strike by workers", r"walkouts?|unions?|(?:mine|port|rail|dock|smelter|workers?) strikes?|strikes? (?:at|by|hits?) [\w' ]*(?:mine|port|smelter|workers)"),
    ("attacks and the threat of war", r"attack\w*|strikes?|war|houthi\w*|missiles?|drones?|tanker\w*|hormuz|tensions?|invasion|explosions?|explode[sd]?"),
    ("expectations of more supply", r"surplus|glut|oversupply|flows? hold|output (?:rise|hike|boost)\w*|opec\+? (?:raises?|hikes?|boosts?)"),
    ("less supply", r"outages?|shutdowns?|halts?|disruption\w*|shortages?|sanctions?|output cuts?|curbs"),
    ("expectations of higher interest rates", r"hawkish|(?:rate|interest) (?:hikes?|rises?|increases?)|further rate rises|hike bets"),
    ("expectations of lower interest rates", r"dovish|rate cuts?|cut bets"),
    ("the US central bank", r"fed|federal reserve|powell|fomc"),
    ("the weather", r"mild|warm\w*|cold\w*|freez\w+|storms?|weather|drought|rains?|hurricane"),
    ("tariffs or trade rules", r"tariffs?|trade (?:war|deal|curbs)|chip curbs|export (?:ban|curbs)"),
    ("worries about demand", r"weak\w* (?:demand|growth|data)|demand (?:worries|fears|concerns)|slowdown|recession"),
    ("worries about AI and technology shares", r"ai|tech|chip\w*|nvidia"),
    ("company results", r"earnings|results|profits?"),
]
# Which way a cause normally pushes a price. A headline that names one pushing the other way isn't giving a reason for the move
PUSHES = {
    **{a: {"rising US stockpiles": -1, "falling US stockpiles": 1, "hopes of calm": -1, "attacks and the threat of war": 1, "expectations of more supply": -1, "less supply": 1, "a strike by workers": 1, "worries about demand": -1} for a in ("oil", "gas_eu", "gas_us")},
    "gold": {"expectations of higher interest rates": -1, "expectations of lower interest rates": 1, "attacks and the threat of war": 1, "hopes of calm": -1},
    "copper": {"less supply": 1, "a strike by workers": 1, "expectations of more supply": -1, "worries about demand": -1}, "wheat": {"less supply": 1, "expectations of more supply": -1},
    "dollar": {"expectations of higher interest rates": 1, "expectations of lower interest rates": -1},
    "shares": {"expectations of higher interest rates": -1, "expectations of lower interest rates": 1, "worries about demand": -1, "worries about AI and technology shares": -1, "attacks and the threat of war": -1, "hopes of calm": 1},
}
VAGUE = {"the US central bank", "company results"}  # ranked below a cause that says more
# A forecast isn't a move, and a company's shares aren't the thing it digs up
FORECAST = r"\b(?:likely|could|may|might|will|would|set to|expected to|poised|forecast to|outlook:|why|should)\b"
COMPANY = r"^(?: \w+)? (?:shares|stocks?|miners?|producers?|firms?|companies|company|majors|giants?|exports?|exporters?|output|production|field|refiners?)\b"
KEEP = timedelta(days=7)
RECENT = timedelta(hours=72)
JUMP = 3.0  # points a price can differ from its fund before the change of contract, not the market, is the likely cause


def fetch() -> list[dict[str, str]]:
    def one(job: tuple[str, str]) -> list[dict[str, str]]:
        name, url = job
        try:
            items = list(ET.fromstring(get(url).content).iter("item"))
        except (requests.RequestException, ET.ParseError):
            return []
        out = []
        for x in items:
            stamp = (x.findtext("pubDate") or "").strip()
            try:
                at = parsedate_to_datetime(stamp) if "," in stamp[:5] else datetime.fromisoformat(stamp)
            except (ValueError, TypeError):
                continue  # no readable date, so it can't be matched to a move
            at = at if at.tzinfo else at.replace(tzinfo=timezone.utc)
            out.append({"title": html.unescape(x.findtext("title") or "").strip(), "url": (x.findtext("link") or "").strip(), "by": name, "at": at.astimezone(timezone.utc).isoformat()})
        return out
    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        return [h for rows in pool.map(one, [(n, u) for n, urls in FEEDS.items() for u in urls]) for h in rows]


def read(title: str, words: str) -> dict[str, Any] | None:
    """Which way a headline says a price moved, and the causes it names for and against."""
    t = title.lower().replace("’", "'")
    subject = re.search(rf"(?<![\w-])(?:{words.replace('’', chr(39))})(?![\w-])", t)
    if not subject or subject.start() > 45:
        return None  # the price has to be what the headline is about
    if re.match(COMPANY, t[subject.end():]):
        return None
    split = re.search(BECAUSE, t[subject.end():])
    said = t[subject.end():subject.end() + split.start()] if split else t[subject.end():]
    way = next((s for s, p in ((1, UP), (-1, DOWN)) if (m := re.search(rf"\b(?:{p})\b", said)) and not re.search(rf"\b(?:{DOWN if s > 0 else UP})\b", said[:m.start()])), 0)
    if not way or not split or re.search(FORECAST, said):
        return None
    clause = t[subject.end() + split.end():]
    turn = re.search(AGAINST, clause)
    find = lambda text: next((label for label, p in CAUSES if re.search(rf"\b(?:{p})\b", text)), None)
    return {"way": way, "cause": find(clause[:turn.start()] if turn else clause), "against": find(clause[turn.end():]) if turn else None}


def reasons(headlines: list[dict[str, str]], asset: str, way: int, now: datetime) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    pro: dict[str, list[dict[str, str]]] = {}
    con: dict[str, list[dict[str, str]]] = {}
    for h in headlines:
        if now - datetime.fromisoformat(h["at"]) > RECENT:
            continue
        r = read(h["title"], ASSETS[asset][4])
        if r and r["way"] == way:
            for label in {r["cause"], r["against"]} - {None}:
                push = PUSHES[asset].get(label)
                into = con if push == -way or push is None and label == r["against"] else pro
                into.setdefault(label, []).append(h)
    rank = lambda d: sorted(({"cause": k, "outlets": sorted({h["by"] for h in v}), "headlines": sorted(v, key=lambda h: h["at"], reverse=True)[:3]} for k, v in d.items()), key=lambda r: (r["cause"] in VAGUE, -len(r["outlets"]), -len(r["headlines"])))
    return rank(pro)[:3], [c for c in rank(con) if c["cause"] not in pro][:2]


def read_storage(text: str) -> dict[str, str] | None:
    """The US government's weekly count of natural gas in storage."""
    find = lambda p: re.search(p, text)
    total, usual, change = find(r"Total \((\d+)/(\d+)/(\d+)\): ([\d,]+) Bcf"), find(r"% change from 5-year avg: (-?[\d.]+)"), find(r"Net change: (-?[\d,]+) Bcf")
    if not (total and usual and change):
        return None
    v, moved = float(usual[1]), int(change[1].replace(",", ""))
    return {"text": f"US gas in storage is {abs(v):.1f}% {'above' if v >= 0 else 'below'} its five-year average, after {'falling' if moved < 0 else 'rising'} by {abs(moved)} billion cubic feet in a week",
            "source": "US Energy Information Administration", "date": f"20{total[3]}-{int(total[1]):02d}-{int(total[2]):02d}"}


# Big cities that heat with gas: latitude, longitude, millions of people in and around them
CITIES = {"gas_us": ("the northern US", [(40.7, -74.0, 19), (41.9, -87.6, 9), (42.4, -71.1, 5), (42.3, -83.0, 4), (45.0, -93.3, 4), (40.0, -75.2, 6)]),
          "gas_eu": ("Europe", [(51.5, -0.1, 14), (48.9, 2.4, 12), (52.5, 13.4, 5), (52.4, 4.9, 3), (45.5, 9.2, 5), (52.2, 21.0, 3)])}
NOTICEABLE = 1.5  # degrees from usual before the weather is worth mentioning


def temperatures(url: str, spots: list[tuple[float, float, int]], start: str, end: str) -> float:
    """Average temperature over some days, counting bigger cities for more."""
    d = get(url, latitude=",".join(str(c[0]) for c in spots), longitude=",".join(str(c[1]) for c in spots), start_date=start, end_date=end, daily="temperature_2m_mean", timezone="GMT").json()
    means = [mean(t for t in c["daily"]["temperature_2m_mean"] if t is not None) for c in d]
    return sum(m * c[2] for m, c in zip(means, spots)) / sum(c[2] for c in spots)


def weather() -> list[dict[str, Any]]:
    """The next ten days against the same dates in the last ten years."""
    first = datetime.now(timezone.utc).date() + timedelta(days=1)
    last, out = first + timedelta(days=9), []
    for key, (place, spots) in CITIES.items():
        ahead = temperatures("https://api.open-meteo.com/v1/forecast", spots, first.isoformat(), last.isoformat())
        usual = mean(temperatures("https://archive-api.open-meteo.com/v1/archive", spots, (first - timedelta(days=round(365.25 * y))).isoformat(), (last - timedelta(days=round(365.25 * y))).isoformat()) for y in range(1, 11))
        out.append({"id": key, "place": place, "ahead": round(ahead, 1), "usual": round(usual, 1), "date": datetime.now(timezone.utc).date().isoformat()})
    return out


def heating(w: dict[str, Any]) -> dict[str, Any]:
    """What that means for gas in the cold months: warmer means less is burned."""
    gap = w["ahead"] - w["usual"]
    cold = w["usual"] < 14 and abs(gap) >= NOTICEABLE
    said = f"The next ten days in {w['place']} are forecast to be {abs(gap):.1f}°C {'warmer' if gap > 0 else 'colder'} than usual for the time of year" if abs(gap) >= 0.3 else f"The next ten days in {w['place']} are forecast to be about as warm as usual"
    return {"text": said + (f", so {'less' if gap > 0 else 'more'} gas is likely to be burned for heating" if cold else ""), "source": "Open-Meteo, against the last ten years", "date": w["date"], "push": (-1 if gap > 0 else 1) if cold else 0}


def measured() -> dict[str, list[dict[str, Any]]]:
    """Things that were counted, not reported. They sit beside the reasons without claiming to be one."""
    out: dict[str, list[dict[str, Any]]] = {}
    try:
        for w in json.loads(OUT.read_text(encoding="utf-8"))["weather"]["rows"]:
            out[w["id"]] = [heating(w)]
    except (OSError, ValueError, KeyError):
        pass
    try:
        gas = read_storage(get("https://ir.eia.gov/ngs/wngsr.txt").content.decode("latin-1"))
        if gas:
            out.setdefault("gas_us", []).append(gas)
    except requests.RequestException:
        pass
    try:
        for c in json.loads((DATA / "chokepoints_live.json").read_text(encoding="utf-8"))["chokepoints"]:
            if c["name"] == "Strait of Hormuz" and c.get("ships_year_ago"):
                fact = {"text": f"{c['ships_week']:.0f} ships a day are passing through the Strait of Hormuz, against {c['ships_year_ago']:.0f} a year ago. Ships with their signal off aren’t counted", "source": "IMF PortWatch", "date": c["as_of"]}
                for key in ("oil", "gas_eu"):
                    out.setdefault(key, []).append(fact)
    except (OSError, ValueError, KeyError):
        pass
    return out


def honest(price: dict[str, Any], fund: dict[str, Any] | None) -> tuple[float, float, str | None]:
    """Day and week moves. When a futures price switches to a new month it can jump on its own, so check it against a fund."""
    day, week = price["day"], price["week"]
    if fund and max(abs(day - fund["day"]), abs(week - fund["week"])) > JUMP:
        return fund["day"], fund["week"], f"The quoted price shows {week:+.1f}% this week, but it switched to a new monthly contract. The change shown is from a fund that follows the same price."
    return day, week, None


def sentence(name: str, day: float, week: float, small: float, why: list[dict[str, Any]], facts: list[dict[str, Any]] | None = None) -> str:
    verb = lambda v: "rose" if v > 0 else "fell"
    if abs(week) < small and abs(day) < small:
        return f"{name} has barely moved this week."
    use, when = (week, "this week") if abs(week) >= small else (day, "in the last day of trading")
    text = f"{name} {verb(use)} {abs(use):.1f}% {when}. "
    if not why:
        fits = next((f for f in facts or [] if f.get("push") == (1 if use > 0 else -1)), None)
        return text + (f"No headline Atlas follows says why, but the weather fits: {fits['text'][0].lower()}{fits['text'][1:]}." if fits else "None of the headlines Atlas follows gives a clear reason.")
    who = why[0]["outlets"]
    count = {2: "Two", 3: "Three", 4: "Four", 5: "Five"}.get(len(who), str(len(who)))
    return text + (f"{count} outlets put it down to {why[0]['cause']}." if len(who) > 1 else f"{who[0]} puts it down to {why[0]['cause']}.")


def explain() -> tuple[list[dict[str, Any]], dict[str, Any]]:
    now = datetime.now(timezone.utc)
    try:
        old = json.loads(OUT.read_text(encoding="utf-8"))["moves"]["headlines"]
    except (OSError, ValueError, KeyError):
        old = []
    seen = {h["url"]: h for h in [*old, *fetch()] if now - datetime.fromisoformat(h["at"]) < KEEP}
    headlines = sorted(seen.values(), key=lambda h: h["at"], reverse=True)
    if not headlines:
        raise ValueError("no market headlines returned")
    exposure = json.loads((DATA / "exposure_live.json").read_text(encoding="utf-8")) if (DATA / "exposure_live.json").exists() else {}
    part = lambda k: exposure.get(k, {}).get("rows", [])
    linked = {a: [c for c in part("companies") if c["good"] == v[6]] for a, v in ASSETS.items() if v[6]}
    prices = closes([*(v[1] for v in ASSETS.values()), *(v[2] for v in ASSETS.values() if v[2])], "3mo")
    shares: dict[str, Any] = {}
    wanted = sorted({c["symbol"] for rows in linked.values() for c in rows})
    for i in range(0, len(wanted), 20):
        shares.update(closes(wanted[i:i + 20]))
    facts, out = measured(), []
    for key, (name, symbol, fund, unit, _, small, good) in ASSETS.items():
        if symbol not in prices:
            continue
        p = moves(prices[symbol])
        day, week, note = honest(p, moves(prices[fund]) if fund in prices else None)
        # The chart has to show the same move as the figure, so it follows the fund too when the contract changed
        line = [x * p["price"] / prices[fund][-1] for x in prices[fund]] if note else prices[symbol]
        way = 1 if (week if abs(week) >= small else day) > 0 else -1
        why, against = reasons(headlines, key, way, now)
        trade = next((g for g in part("goods") if g["key"] == good), None)
        touched = [{"symbol": c["symbol"], "name": c["name"], "effect": c["effect"], "week": moves(shares[c["symbol"]])["week"]} for c in linked.get(key, []) if c["symbol"] in shares]
        out.append({"id": key, "name": name, "unit": unit, "price": p["price"], "day": round(day, 1), "week": round(week, 1), "quiet": max(abs(week), abs(day)) < small, "note": note,
                    "history": [round(x, 3) for x in line], "answer": sentence(name, day, week, small, why, facts.get(key)), "why": why, "against": against, "measured": facts.get(key, []),
                    "companies": sorted(touched, key=lambda c: -abs(c["effect"]))[:12], "sellers": trade["sellers"][:6] if trade else [], "buyers": trade["buyers"][:6] if trade else [], "trade_year": trade["year"] if trade else None})
    return out, {"headlines": headlines}


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    collect(OUT, {"weather": (weather, 360), "moves": (explain, 25)})
