"""Why one company's shares moved: checked against similar companies, and against headlines that name a cause.

Fixed rules, no AI. Most company headlines are opinion, so one only counts if it is about this company, says the
shares moved the way they really did this week, and gives a cause. Otherwise Atlas says it found no clear reason.
"""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta, timezone
from typing import Any

from feeds.common import DATA
from feeds.why import BECAUSE, DOWN, FORECAST, UP

# Yahoo's sector names against the ones used for the S&P 500
SECTOR = {"Technology": "Information Technology", "Financial Services": "Financials", "Healthcare": "Health Care", "Consumer Cyclical": "Consumer Discretionary", "Consumer Defensive": "Consumer Staples", "Basic Materials": "Materials"}
CLOSE = 0.45  # how alike two companies' weekly moves must be, from 0 to 1, with the market's own move taken out
MOST = 5
FRESH = 7  # days a headline can be old and still be about this week's move
LEGAL = r",?\s+(?:Inc|Incorporated|Corp|Corporation|Company|Co|Ltd|Limited|plc|PLC|N\.?V|SE|ASA|S\.?A|A/S|AG|AB|Holdings?|Group|Common Stock|\(publ\))\.?$"
PLAIN_WORDS = {"general", "american", "united", "first", "national", "international", "southern", "northern", "western", "eastern", "royal", "bank", "public", "consolidated", "standard", "global", "new", "best", "old", "norfolk", "texas", "west", "air", "electronic", "target", "gap", "block", "match", "visa"}
LONG_AGO = r"\b(?:year|years|ytd|month|months|decade|quarter|20\d\d|since|all-time)\b"
NOT_A_CAUSE = r"^\W*(?:the |broader |wider )?(?:markets?|wall street|stocks|indexe?s|s&p|nasdaq|dow|investors|traders|monday|tuesday|wednesday|thursday|friday|today|heavy volume|higher volume)\b"


def plain(name: str) -> str:
    """"Micron Technology, Inc." is "Micron Technology"."""
    while (cut := re.sub(LEGAL, "", name.strip())) != name.strip() and cut:
        name = cut
    return name.strip()


def words_for(name: str) -> str:
    """What headlines call a company: its full plain name, or its first word if that isn't an everyday one."""
    full = plain(name).lower()
    first = re.split(r"[\s,.]+", full)[0]
    return "|".join(re.escape(w) for w in dict.fromkeys([full, *([first] if len(first) > 3 and first not in PLAIN_WORDS else [])]))


def gives_reason(title: str, name: str, way: int) -> bool:
    t = title.lower().replace("’", "'")
    subject = re.search(rf"(?<![\w-])(?:{words_for(name)})(?![\w-])", t)
    if "?" in t or not subject or subject.start() > 12:
        return False
    rest = t[subject.end():]
    split = re.search(BECAUSE, rest)
    if not split:
        return False
    said, cause = rest[:split.start()], rest[split.end():].strip()
    if re.search(FORECAST, said) or re.search(LONG_AGO, said) or re.search(NOT_A_CAUSE, cause) or len(cause) < 8:
        return False
    up, down = re.search(rf"\b(?:{UP})\b", said), re.search(rf"\b(?:{DOWN})\b", said)
    return bool(up and not down) if way > 0 else bool(down and not up)


def headline(news: list[dict[str, str]], name: str, way: int, now: datetime) -> dict[str, str] | None:
    """The newest one from the last week that gives a reason."""
    fresh = [n for n in news if now - datetime.fromisoformat(n["at"]) < timedelta(days=FRESH) and gives_reason(n["title"], name, way)]
    return max(fresh, key=lambda n: n["at"], default=None)


def candidates(symbol: str, sector: str | None) -> list[dict[str, Any]]:
    """S&P 500 companies in the same sector."""
    try:
        rows = json.loads((DATA / "index_parts.json").read_text(encoding="utf-8"))["sp500"]["rows"]
    except (OSError, ValueError, KeyError):
        return []
    return [r for r in rows if r["sector"] == SECTOR.get(sector or "", sector) and r["symbol"] != symbol]


def alike(symbol: str, sector: str | None, own: dict[Any, float], market: dict[Any, float]) -> list[dict[str, Any]]:
    """The companies whose shares have moved most like this one over two years."""
    from feeds.stock import rest, slope, weekly
    others = candidates(symbol, sector)
    codes, prices = ["^GSPC", *(r["symbol"] for r in others)], {}
    for i in range(0, len(codes), 20):
        prices.update(weekly(codes[i:i + 20]))
    us, found = prices.get("^GSPC", {}), []
    for r in others:
        p = prices.get(r["symbol"], {})
        weeks = sorted(set(own) & set(market) & set(p) & set(us))
        if len(weeks) < 70:
            continue
        change = lambda s: [(s[b] / s[a] - 1) * 100 for a, b in zip(weeks, weeks[1:])]
        same = slope(rest(change(market), change(own)), rest(change(us), change(p)))[1]
        if same >= CLOSE:
            found.append({"symbol": r["symbol"], "name": plain(r["name"]), "alike": round(same, 2), "week": round(r["week"], 1)})
    seen: set[str] = set()
    ranked = sorted(found, key=lambda r: -r["alike"])
    return [r for r in ranked if not (r["name"].split(" (")[0] in seen or seen.add(r["name"].split(" (")[0]))][:MOST]


def names(rows: list[dict[str, Any]]) -> str:
    n = [r["name"] for r in rows[:3]]
    return n[0] if len(n) == 1 else f"{', '.join(n[:-1])} and {n[-1]}"


def explain(name: str, week: dict[str, Any], kind: str, base: str, peers: list[dict[str, Any]], story: dict[str, str] | None) -> str:
    """Plain sentences, strongest evidence first."""
    if kind == "still":
        return base
    total, way, short = week["total"], 1 if week["total"] > 0 else -1, plain(name)
    said = [base]
    if kind in ("own", "mixed") and peers:
        same = [p for p in peers if p["week"] * way >= max(0.7, abs(total) * 0.35)]
        if len(same) * 2 >= len(peers):
            said.append(f"{names(same)} {'rose' if way > 0 else 'fell'} too, and {'its' if len(same) == 1 else 'their'} shares usually move like {short}’{'' if short.endswith('s') else 's'}, so this looks wider than one company.")
        else:
            said.append(f"The companies whose shares usually move most like it didn’t follow, so this looks particular to {short}.")
    elif kind == "own":
        said.append("No S&P 500 company moves closely enough with it to compare.")
    if story:
        said.append("One headline gives a reason, shown below.")
    elif kind in ("own", "mixed"):
        said.append("No headline Atlas found gives a clear reason.")
    return " ".join(said)
