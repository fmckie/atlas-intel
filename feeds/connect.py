"""Ties a news story to things that can be checked: a real event, the words each outlet chose, and what the countries supply.

The rules are deliberately strict. A shared country name is not enough to say a story is about an event.
"""

from __future__ import annotations

import re
from datetime import datetime, timedelta
from typing import Any

WORDS = {
    "The action": {"strike": "strike|strikes|struck", "attack": "attack|attacks|attacked", "aggression": "aggression", "raid": "raid|raids|raided", "bombing": "bombing|bombings|bombed", "invasion": "invasion|invaded", "massacre": "massacre|massacred"},
    "The deaths": {"killed": "killed|kills|kill|killing", "dead": "dead|dies|died|die", "assassinated": "assassinated|assassinating|assassination", "martyred": "martyred|martyrs|martyr", "murdered": "murdered|murder", "eliminated": "eliminated"},
    "The people": {"terrorist": "terrorist|terrorists", "militant": "militant|militants", "rebel": "rebel|rebels", "fighter": "fighter|fighters", "resistance": "resistance"},
}
ROUTE_GOODS = {"Strait of Hormuz": ["oil", "gas"], "Bab el-Mandeb Strait": ["oil"]}
BIG_SELLER = 3.0  # percent of world exports
HIDDEN = {("IRN", "oil"): "Iran’s own oil sales are missing from these figures, because buyers don’t report them"}


def said(text: str, pattern: str) -> bool:
    return re.search(rf"(?<!\w)(?:{pattern})(?!\w)", text) is not None


def wording(reports: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Where outlets picked different words in their headlines. Nothing is scored: the words are shown as printed."""
    out = []
    for subject, choices in WORDS.items():
        used = {w: [r["outlet"] for r in reports if said(r["title"].lower(), p)] for w, p in choices.items()}
        used = {w: o for w, o in used.items() if o}
        if len(used) > 1 and len({o for names in used.values() for o in names}) > 1:
            out.append({"subject": subject, "words": [{"word": w, "outlets": o} for w, o in sorted(used.items(), key=lambda x: -len(x[1]))]})
    return out


def events(reports: list[dict[str, Any]], isos: list[str], quakes: list[dict[str, Any]], volcanoes: list[dict[str, Any]], harbours: dict[str, Any], now: datetime) -> list[dict[str, Any]]:
    """Real things on the globe that the headlines name."""
    titles = " | ".join(r["title"] for r in reports)
    out = []
    if said(titles.lower(), "earthquake|earthquakes|quake|tremor|tremors|aftershock|aftershocks"):
        for q in sorted(quakes, key=lambda q: -q["magnitude"]):
            named = [w for w in re.findall(r"[A-Z]\w{4,}", q["place"].split(" of ", 1)[-1]) if said(titles, re.escape(w))]
            if q["magnitude"] >= 4.5 and named and now - datetime.fromisoformat(q["time"].replace("Z", "+00:00")) < timedelta(hours=72):
                out.append({"text": f"Magnitude {q['magnitude']:.1f} earthquake measured, {q['place']}", "source": "US Geological Survey", "date": q["time"][:10], "id": f"eq-{q['id']}"})
                break
    if said(titles.lower(), "volcano|volcanic|eruption|erupts|erupted|ash"):
        out += [{"text": f"{v['name']} volcano: {v['status'][:1].lower() + v['status'][1:]}", "source": "Smithsonian and USGS", "id": f"volcano-{v['name']}"} for v in volcanoes if said(titles, re.escape(v["name"]))]
    for p in harbours.get("rows", []):
        if p["iso"] in isos and len(p["name"]) > 3 and p["name"] != p["country"] and said(titles, re.escape(p["name"])):
            out.append({"text": f"{p['name']} port: {p['ships']:,} ship visits in {harbours['days']} days, against {p['ships_year_ago']:,} a year ago", "source": "IMF PortWatch, up to the date shown, so it may be from before this news", "date": harbours["to"], "id": f"port-{p['id']}"})
    return out[:4]


def supplies(focus: list[tuple[str, str]], routes: list[str], exposure: dict[str, Any]) -> list[dict[str, Any]]:
    """Goods the story's countries sell the world, with today's price, the main buyers and companies that have moved with it."""
    part = lambda k: exposure.get(k, {}).get("rows", [])
    price = {p["key"]: p for p in part("prices")}
    out = []
    for g in part("goods"):
        sold = [(name, next((s for s in g["sellers"] if s["iso"] == iso), None)) for name, iso in focus]
        why = [f"{name} sells {s['share']:.0f}% of the world’s exports" + (", going by what buyers report" if s["from_buyers"] else "") for name, s in sold if s and s["share"] >= BIG_SELLER]
        weight = sum(s["share"] for _, s in sold if s and s["share"] >= BIG_SELLER)
        why += [f"The {r} is one of its main shipping routes" for r in routes if g["key"] in ROUTE_GOODS.get(r, [])]
        if not why or g["key"] not in price:
            continue
        why += [HIDDEN[k] for _, iso in focus if (k := (iso, g["key"])) in HIDDEN]
        moved = [c for c in part("companies") if c["good"] == g["key"]]
        out.append({"good": g["name"], "year": g["year"], "why": why, "price": price[g["key"]], "buyers": [{"name": b["name"], "iso": b["iso"], "share": b["share"]} for b in g["buyers"][:4]],
                    "rose": [c for c in moved if c["effect"] > 0][:4], "fell": [c for c in moved if c["effect"] < 0][:4], "weight": weight})
    return sorted(out, key=lambda x: -x["weight"])[:2]
