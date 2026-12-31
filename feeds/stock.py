"""One company's file: where its money goes, what its share price has moved with, and where its sites are.

Built when a company is opened. Accounts, prices and headlines are Yahoo Finance's public data, for personal use.
"""

from __future__ import annotations

import json
import math
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from statistics import mean
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, get
from feeds.company_why import alike, explain, headline, plain
from feeds.country import km
from feeds.shares import closes

YAHOO = "https://query1.finance.yahoo.com"
MARKETS = {"": ("^GSPC", "the S&P 500"), "L": ("^FTSE", "the FTSE 100"), "PA": ("^FCHI", "the CAC 40"), "DE": ("^GDAXI", "the DAX"), "MC": ("^IBEX", "the IBEX 35"), "MI": ("FTSEMIB.MI", "the FTSE MIB"),
           "T": ("^N225", "the Nikkei 225"), "HK": ("^HSI", "the Hang Seng"), "SS": ("000001.SS", "the SSE Composite"), "NS": ("^NSEI", "the Nifty 50"), "BO": ("^NSEI", "the Nifty 50"), "KS": ("^KS11", "the KOSPI"),
           "TW": ("^TWII", "the TAIEX"), "AX": ("^AXJO", "the ASX 200"), "TO": ("^GSPTSE", "the TSX Composite"), "SA": ("^BVSP", "the Bovespa"), "IS": ("XU100.IS", "the BIST 100"), "JO": ("^JN0U.JO", "the JSE Top 40")}
EUROPE = ("^STOXX", "Europe’s STOXX 600")
# What else might move it: symbol, name, size of move to describe, and whether it's a rate measured in points
DRIVERS = [("BZ=F", "oil", 10, False), ("NG=F", "US natural gas", 10, False), ("GC=F", "gold", 5, False), ("HG=F", "copper", 5, False), ("DX-Y.NYB", "the US dollar", 1, False), ("^TNX", "US 10-year interest rates", 0.25, True)]
SURE = 2.6  # how many standard errors from zero a link must be. Stricter than usual, because six are tested at once
ITEMS = ["OperatingRevenue", "CostOfRevenue", "GrossProfit", "OperatingIncome", "NetIncome", "ResearchAndDevelopment", "CapitalExpenditure", "CashDividendsPaid", "TotalDebt", "CashAndCashEquivalents"]


def search(text: str) -> list[dict[str, Any]]:
    rows = get(f"{YAHOO}/v1/finance/search", q=text, quotesCount=10, newsCount=0).json()["quotes"]
    return [{"symbol": r["symbol"], "name": r.get("longname") or r.get("shortname") or r["symbol"], "exchange": r.get("exchDisp"), "sector": r.get("sector"), "business": r.get("industry")}
            for r in rows if r.get("quoteType") == "EQUITY"]


def accounts(symbol: str) -> list[dict[str, Any]]:
    """Yearly accounts, oldest first."""
    now, years = int(time.time()), {}
    for r in get(f"{YAHOO}/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}", type=",".join("annual" + i for i in ITEMS), period1=now - 6 * 31536000, period2=now).json()["timeseries"]["result"]:
        key = r["meta"]["type"][0]
        for v in filter(None, r.get(key, [])):
            years.setdefault(v["asOfDate"], {"to": v["asOfDate"], "currency": v["currencyCode"]})[key[6:]] = v["reportedValue"]["raw"]
    return [years[y] for y in sorted(years) if "OperatingRevenue" in years[y]]


def quarter(symbol: str) -> dict[str, Any] | None:
    """Profit in the latest reported quarter and the same one a year before. The source doesn't say when it was announced."""
    now = int(time.time())
    rows = get(f"{YAHOO}/ws/fundamentals-timeseries/v1/finance/timeseries/{symbol}", type="quarterlyNetIncome", period1=now - 2 * 31536000, period2=now).json()["timeseries"]["result"]
    seen = sorted((v["asOfDate"], v["reportedValue"]["raw"], v["currencyCode"]) for r in rows for v in r.get("quarterlyNetIncome", []) if v)
    if not seen:
        return None
    to, profit, currency = seen[-1]
    before = next((p for d, p, c in seen if c == currency and abs((datetime.fromisoformat(to) - datetime.fromisoformat(d)).days - 365) <= 20), None)
    return {"to": to, "profit": profit, "year_ago": before, "currency": currency}


def split(year: dict[str, Any]) -> list[dict[str, Any]] | None:
    """Where each 100 of sales went. None if the accounts don't divide up cleanly, as with banks or a loss-making year."""
    try:
        sales = year["OperatingRevenue"]
        parts = [("Making or buying what it sells", year["CostOfRevenue"]), ("Running the business", year["GrossProfit"] - year["OperatingIncome"]),
                 ("Interest, tax and other items", year["OperatingIncome"] - year["NetIncome"]), ("Profit", year["NetIncome"])]
    except KeyError:
        return None
    if sales <= 0 or any(v < 0 for _, v in parts) or abs(sum(v for _, v in parts) / sales - 1) > 0.03:
        return None
    if parts[1][1] == 0:  # some accounts put every running cost in the first line
        parts = [("All running costs", parts[0][1]), *parts[2:]]
    return [{"name": n, "of_100": round(100 * v / sales, 1)} for n, v in parts]


def weekly(symbols: list[str]) -> dict[str, dict[tuple[int, int], float]]:
    data = get(f"{YAHOO}/v8/finance/spark", symbols=",".join(symbols), range="2y", interval="1wk").json()
    # Half a day is added so that Asian markets' Mondays, which start on Sunday in UTC, fall in the right week
    week = lambda t: tuple((datetime.fromtimestamp(t, timezone.utc) + timedelta(hours=12)).isocalendar()[:2])
    return {s: {week(t): c for t, c in zip(v.get("timestamp") or [], v.get("close") or []) if c} for s, v in data.items()}


def slope(x: list[float], y: list[float]) -> tuple[float, float]:
    """Best-fit slope of y on x, and their correlation."""
    mx, my = mean(x), mean(y)
    sxx, syy, sxy = sum((a - mx) ** 2 for a in x), sum((b - my) ** 2 for b in y), sum((a - mx) * (b - my) for a, b in zip(x, y))
    return (sxy / sxx, sxy / math.sqrt(sxx * syy)) if sxx and syy else (0.0, 0.0)


def rest(x: list[float], y: list[float]) -> list[float]:
    """What is left of y once its link with x is taken out."""
    b, _ = slope(x, y)
    mx, my = mean(x), mean(y)
    return [v - my - b * (u - mx) for u, v in zip(x, y)]


def links(prices: dict[str, dict[Any, float]], symbol: str, market: tuple[str, str]) -> dict[str, Any] | None:
    """How the share has moved with its market, and with other prices once the market's own move is taken out."""
    weeks = sorted(set(prices.get(symbol, {})) & set(prices.get(market[0], {})))
    if len(weeks) < 60:
        return None
    pairs = list(zip(weeks, weeks[1:]))
    change = lambda s, points=False: {b: (prices[s][b] - prices[s][a]) if points else (prices[s][b] / prices[s][a] - 1) * 100 for a, b in pairs if a in prices[s] and b in prices[s]}
    share, index = change(symbol), change(market[0])
    beta, r = slope([index[w] for w in share], list(share.values()))
    found, none = [], []
    for code, name, size, points in DRIVERS:
        if not prices.get(code):
            continue
        other = change(code, points)
        common = [w for w in share if w in other]
        if len(common) < 60:
            continue
        m = [index[w] for w in common]
        b, link = slope(rest(m, [other[w] for w in common]), rest(m, [share[w] for w in common]))
        certainty = abs(link) * math.sqrt((len(common) - 3) / max(1 - link ** 2, 1e-9))
        if certainty >= SURE:
            found.append({"name": name, "size": size, "points": points, "effect": round(b * size, 1), "strength": "strong" if abs(link) >= 0.5 else "moderate" if abs(link) >= 0.35 else "weak"})
        else:
            none.append(name)
    return {"weeks": len(pairs), "market": market[1], "per_market_1": round(beta, 1), "market_share": round(100 * r * r), "found": sorted(found, key=lambda f: {"strong": 0, "moderate": 1, "weak": 2}[f["strength"]]), "none": none}


def fit(ys: list[float], columns: list[list[float]]) -> list[float]:
    """Best-fit effect of several things at once on ys, by least squares."""
    centre = lambda v: [x - mean(v) for x in v]
    y, xs = centre(ys), [centre(c) for c in columns]
    a = [[sum(p * q for p, q in zip(i, j)) for j in xs] + [sum(p * q for p, q in zip(i, y))] for i in xs]
    n = len(a)
    for i in range(n):
        best = max(range(i, n), key=lambda r: abs(a[r][i]))
        a[i], a[best] = a[best], a[i]
        if abs(a[i][i]) < 1e-12:
            raise ValueError("can't be separated")
        for r in range(n):
            if r != i:
                k = a[r][i] / a[i][i]
                a[r] = [u - k * v for u, v in zip(a[r], a[i])]
    return [a[i][n] / a[i][i] for i in range(n)]


def kind_of(total: float, parts: list[dict[str, Any]], own: float) -> str:
    """What sort of move it was: "still", "over" (something should have moved it further), "lead", "mixed" or "own"."""
    if abs(total) < 0.5:
        return "still"
    way = 1 if total > 0 else -1
    lead = max(p["share"] * way for p in parts)
    if lead > max(abs(total) * 1.5, abs(total) + 1):
        return "over"
    if lead >= abs(total) * 0.5 and lead >= own * way:
        return "lead"
    return "mixed" if own * way < abs(total) * 0.5 else "own"


def verdict(name: str, total: float, parts: list[dict[str, Any]], own: float) -> str:
    """One or two plain sentences on what the split shows."""
    kind = kind_of(total, parts, own)
    if kind == "still":
        return f"{name} has barely moved this week."
    way, verb = (1, "rose") if total > 0 else (-1, "fell")
    said = f"{name} {verb} {abs(total):.1f}% this week. "
    moving = lambda p: f"{p['name']} {'falling' if p['moved'] < 0 else 'rising'}"
    pull = lambda p: f"{'pushed it up' if p['share'] > 0 else 'pulled it down'} about {abs(p['share']):.1f}%"
    lead = max(parts, key=lambda p: p["share"] * way)
    if kind == "over":
        start = moving(lead)
        return said + f"{start[0].upper()}{start[1:]} would normally have {pull(lead)}, so something else {'held it back' if way > 0 else 'worked in its favour'}."
    if kind == "lead":
        return said + f"Most of that is what you’d expect from {moving(lead)}."
    if kind == "mixed":
        return said + "No single thing explains most of it."
    against = min(parts, key=lambda p: p["share"] * way)
    if against["share"] * way <= -max(1, abs(total) * 0.4):
        return said + f"That’s despite {moving(against)}, which would normally have {pull(against)}."
    return said + f"It isn’t explained by {' or '.join(p['name'] for p in parts)}."


def this_week(name: str, symbol: str, market: tuple[str, str], prices: dict[str, dict[Any, float]], found: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Splits this week's share price move into the market's part, the part that matches a price it usually follows, and the rest."""
    known = {d[1]: d for d in DRIVERS}
    use = [known[f["name"]] for f in found if f["strength"] != "weak"][:2]
    codes = [market[0], *(d[0] for d in use)]
    weeks = sorted(set.intersection(*(set(prices.get(c, {})) for c in [symbol, *codes])))
    points = {d[0]: d[3] for d in use}
    change = lambda c: [(prices[c][b] - prices[c][a]) if points.get(c) else (prices[c][b] / prices[c][a] - 1) * 100 for a, b in zip(weeks, weeks[1:])]
    if len(weeks) < 60:
        return None
    effect = fit(change(symbol), [change(c) for c in codes])
    now = closes([symbol, *codes], "1mo")
    if any(c not in now or len(now[c]) < 6 for c in [symbol, *codes]):
        return None
    last = lambda c: (now[c][-1] - now[c][-6]) if points.get(c) else (now[c][-1] / now[c][-6] - 1) * 100
    total = last(symbol)
    parts = [{"name": n, "moved": round(last(c), 2), "points": bool(points.get(c)), "share": round(k * last(c), 1)} for n, c, k in zip([market[1], *(d[1] for d in use)], codes, effect)]
    own = round(total - sum(p["share"] for p in parts), 1)
    return {"total": round(total, 1), "parts": parts, "own": own, "kind": kind_of(total, parts, own), "answer": verdict(plain(name), total, parts, own)}


def about(name: str) -> dict[str, str] | None:
    """The opening of its Wikipedia page. Only used if the page has exactly this company's name, so it can't describe another one."""
    p = next(iter(get("https://en.wikipedia.org/w/api.php", action="query", prop="extracts", exintro=1, explaintext=1, exsentences=2, titles=name, redirects=1, format="json").json()["query"]["pages"].values()))
    text = re.sub(r"\s*\([^()]*\)", "", p.get("extract") or "").strip()
    return {"text": text[:420], "url": f"https://en.wikipedia.org/wiki/{p['title'].replace(' ', '_')}"} if len(text) > 60 and "may refer to" not in text else None


def nearby(sites: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Recent events close to any of the company's sites."""
    read = lambda f: json.loads((DATA / f).read_text()) if (DATA / f).exists() else {}
    kinds = [("conflict event", 100, read("military_watch.json").get("conflict", {}).get("rows", []), lambda e: e.get("deaths", 0) > 0),
             ("fire", 10, read("wildfire_live.json").get("fires", []), lambda e: True), ("earthquake of magnitude 5 or more", 200, read("earthquake_live.json").get("earthquakes", []), lambda e: (e.get("magnitude") or 0) >= 5)]
    out = []
    for name, reach, events, keep in kinds:
        spots = [(e["lat"], e.get("lon", e.get("lng"))) for e in events if keep(e) and e.get("lat") is not None]
        for s in sites:
            count = sum(1 for lat, lon in spots if abs(lat - s["lat"]) < reach / 100 and km((lat, lon), (s["lat"], s["lon"])) <= reach)
            if count:
                out.append({"site": s["name"], "id": s["id"], "count": count, "kind": name, "within_km": reach})
    return sorted(out, key=lambda o: -o["count"])[:8]


def core(name: str) -> str:
    """A company's name without its legal endings, so its listings on different exchanges can be matched."""
    return re.sub(r"\b(plc|p l c|inc|incorporated|corp|corporation|co|company|ltd|limited|group|holdings?|sa|ag|se|asa|ab|nv|n v|a s|the)\b", " ", re.sub(r"[^a-z0-9 ]", " ", name.lower())).strip()


def attempt(job: Any, fallback: Any) -> Any:
    """One missing part shouldn't stop the rest of the file from opening."""
    try:
        return job()
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError, StopIteration):
        return fallback


def stories(symbol: str, name: str) -> list[dict[str, str]]:
    """Recent headlines about the company, newest first. Foreign listings are often only found by name."""
    found: dict[str, dict[str, str]] = {}
    for q in (symbol, plain(name)):
        for n in attempt(lambda: get(f"{YAHOO}/v1/finance/search", q=q, quotesCount=1, newsCount=20).json()["news"], []):
            if symbol in (n.get("relatedTickers") or [])[:4] or core(name).split(" ")[0] in n["title"].lower():
                found[n["link"]] = {"title": n["title"], "by": n["publisher"], "at": datetime.fromtimestamp(n["providerPublishTime"], timezone.utc).isoformat(), "url": n["link"]}
    return sorted(found.values(), key=lambda n: n["at"], reverse=True)


def build(symbol: str) -> dict[str, Any] | None:
    who = next((r for r in search(symbol) if r["symbol"] == symbol), None)
    if not who:
        return None
    suffix = symbol.rsplit(".", 1)[1] if "." in symbol else ""
    market = MARKETS.get(suffix, EUROPE)
    with ThreadPoolExecutor(5) as pool:
        jobs = {"years": pool.submit(attempt, lambda: accounts(symbol), []), "news": pool.submit(stories, symbol, who["name"]), "about": pool.submit(attempt, lambda: about(who["name"]), None), "quarter": pool.submit(attempt, lambda: quarter(symbol), None)}
        prices = attempt(lambda: weekly([symbol, market[0], *(d[0] for d in DRIVERS)]), {})
        linked = links(prices, symbol, market) if prices else None
        jobs["peers"] = pool.submit(attempt, lambda: alike(symbol, who.get("sector"), prices[symbol], prices[market[0]]), [])
        week = attempt(lambda: this_week(who["name"], symbol, market, prices, linked["found"]), None) if linked else None
        years, news, told, peers, latest = (jobs[k].result() for k in ("years", "news", "about", "peers", "quarter"))
    sites = [s for s in json.loads((DATA / "company_sites.json").read_text())["sites"] if s["symbol"] == symbol or core(s["company"]) == core(who["name"])]
    parts = json.loads((DATA / "index_parts.json").read_text())["sp500"]["rows"] if (DATA / "index_parts.json").exists() else []
    ranked = [p["symbol"] for p in sorted(parts, key=lambda p: -p["weight"])]
    now = datetime.now(timezone.utc)
    story = None
    if week and week["kind"] != "still":
        story = headline(news, who["name"], 1 if week["total"] > 0 else -1, now)
        week["answer"] = explain(who["name"], week, week["kind"], week["answer"], peers, story)
    return {**who, "about": told, "history": [round(v, 4) for v in prices.get(symbol, {}).values()], "accounts": years[-4:], "split": split(years[-1]) if years else None,
            "links": linked, "week": week, "peers": peers, "quarter": latest, "reason": story, "sites": sites, "nearby": nearby(sites),
            "index": {"weight": next(p["weight"] for p in parts if p["symbol"] == symbol), "rank": ranked.index(symbol) + 1, "of": len(ranked)} if symbol in ranked else None, "news": news[:5]}
