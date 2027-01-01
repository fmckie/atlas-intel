"""Ships through the Strait of Hormuz, counted three ways, and attacks on ships nearby.

No single count is right. IMF PortWatch relies on ships' own signals, which are switched off or jammed there, so it
misses most of them. The UK's maritime agency (UKMTO) verifies ships week by week, and says its figure is a minimum.
An independent tracker counts crossings every day, also from signals. Each is shown with what it can't see.
"""

from __future__ import annotations

import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from feeds.common import get

TRACKER = "https://hormuz.data-tracking.net"
# Ships that carry goods. Tugs, yachts and work boats cross too, but say nothing about trade
CARRIES = r"tanker|cargo|carrier|container|ro-?ro|bulk"
AREA = (22.0, 30.5, 47.0, 60.5)  # the Gulf, the strait and the Gulf of Oman: south, north, west, east
MISSES = 3  # when the verified count is this many times PortWatch's, PortWatch can't be used as the headline figure


def verified() -> dict[str, Any]:
    """UKMTO's latest weekly count. Its own site can't be read by a program, so this comes through straits.live."""
    u = (get("https://straits.live/status").json().get("transits") or {}).get("ukmto") or {}
    start, end = (datetime.fromisoformat(u[k]).date() for k in ("weekStart", "weekEnd"))
    if (end - start).days != 6 or not isinstance(u["count"], int) or u["count"] <= 0:
        raise ValueError("the weekly count wasn't in the expected form")
    return {"from": start.isoformat(), "to": end.isoformat(), "week": u["count"], "day": round(u["count"] / 7, 1),
            "below": u.get("pctBelowPreWar"), "source": "UKMTO, through straits.live"}


def count_days(rows: list[dict[str, Any]], today: str) -> list[list[Any]]:
    """[day, ships carrying goods, of which tankers, of which going into the Gulf]. Today isn't over, so it's left out."""
    days: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0])
    for r in rows:
        if r["direction"] not in ("inbound", "outbound") or r["day"] >= today:
            continue
        kind = r["ship_category"] or ""
        days[r["day"]][0] += r["count"] if re.search(CARRIES, kind, re.I) else 0
        tankers = r["count"] if re.search("tanker", kind, re.I) else 0
        days[r["day"]][1] += tankers
        days[r["day"]][2] += tankers if r["direction"] == "inbound" else 0
    return [[d, *v] for d, v in sorted(days.items())]


def crossings() -> list[list[Any]]:
    out = count_days(get(f"{TRACKER}/api/crossings/daily/by_cat", days=30).json(), datetime.now(timezone.utc).date().isoformat())
    if not out:
        raise ValueError("no daily crossings returned")
    return out


def read_attacks(data: dict[str, Any], since: float, area: tuple[float, ...] = AREA) -> list[dict[str, Any]]:
    """Attacks UKMTO reported in and around the Gulf. The same attack can be filed again
    under a new number minutes later, so reports from one exact spot within three hours count as one."""
    table, text = data["t"], data["s"]
    out, seen = [], []
    for row in table["r"]:
        r = {c: text[v] if i in table["k"] and isinstance(v, int) else v for i, (c, v) in enumerate(zip(table["c"], row))}
        if r["type"] != "Attack" or r["lat"] is None or r["ts"] < since or not (area[0] <= r["lat"] <= area[1] and area[2] <= r["lon"] <= area[3]):
            continue
        if any((r["lat"], r["lon"]) == (a, b) and abs(r["ts"] - t) < 3 * 3600 for t, a, b in seen):
            continue
        seen.append((r["ts"], r["lat"], r["lon"]))
        # Every report opens and closes with the same advice to ships, which isn't about this attack
        said = re.split(r"\s*(?:Vessels are advised|UPDATE \d)", re.sub(r"^.*?UKMTO has received a (?:time-late )?report of an (?:incident|attack)\s*", "", r["text"] or "", flags=re.S))[0].strip()
        said = re.sub(r"(\d)\s?NM\b", r"\1 nautical miles", said)
        out.append({"id": r["id"], "at": r["ts"], "lat": round(r["lat"], 3), "lon": round(r["lon"], 3), "ship": r["vessel_type"] or "Ship", "place": r["place"], "text": said[:1].upper() + said[1:320]})
    return sorted(out, key=lambda a: -a["at"])


def attacks() -> list[dict[str, Any]]:
    return read_attacks(get(f"{TRACKER}/api/incidents").json(), (datetime.now(timezone.utc) - timedelta(days=45)).timestamp())


def sentence(route: dict[str, Any]) -> str | None:
    """How to describe traffic through Hormuz in one line, using the best count there is."""
    v = route.get("verified")
    if v:
        return f"Strait of Hormuz: at least {v['day']:.0f} ships a day" + (f", about {v['below']}% fewer than before the war" if v.get("below") else "")
    if route.get("ships_year_ago"):
        return f"Strait of Hormuz: {route['ships_week']:.0f} ships a day with their signal on, against {route['ships_year_ago']:.0f} a year ago. Others cross with it off"
    return None


def undercounted(route: dict[str, Any] | None) -> bool:
    v = (route or {}).get("verified")
    return bool(v and v["day"] >= MISSES * max(route["ships_week"], 0.1))
