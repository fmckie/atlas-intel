"""Your own guesses against the betting market's, scored the same way.

You give a percentage before you see the market's. Both are saved at that moment and never changed, so neither side can
use what happened later. Once Polymarket settles the question, each gets a penalty: the gap between the guess and what
happened, squared, from 0 for certain and right to 100 for certain and wrong. Always saying 50% gets 25. Squaring means
that pretending to be surer than you are costs you in the long run. This is the Brier score, multiplied by 100.
"""

from __future__ import annotations

import json
import logging
import threading
import time
from pathlib import Path
from typing import Any

import requests

from feeds.common import DATA, get, save
from feeds.situations import DAY, when

OUT = DATA / "guesses.json"  # only ever added to. It's in dashboard/live, so it stays on your computer
ENOUGH = 20  # settled questions before the average says much
GAMMA = "https://gamma-api.polymarket.com/markets"
_lock = threading.Lock()
logger = logging.getLogger("atlas_intel.score")


def load() -> list[dict[str, Any]]:
    try:
        return json.loads(OUT.read_text(encoding="utf-8"))["guesses"]
    except FileNotFoundError:
        return []  # a damaged file is an error, never a fresh start, or saving would wipe your guesses


def write(guesses: list[dict[str, Any]]) -> None:
    if OUT.exists():
        OUT.with_suffix(".backup").write_bytes(OUT.read_bytes())
    save(OUT, {"guesses": guesses})


def penalty(guess: float, happened: bool) -> float:
    return round((guess / 100 - happened) ** 2 * 100, 1)


def result(market: dict[str, Any]) -> bool | str | None:
    """True or False once it's settled, "void" if it was split evenly, or None while it's open or in dispute."""
    if not market.get("closed") or market.get("umaResolutionStatus") not in (None, "resolved"):
        return None
    yes = float(json.loads(market["outcomePrices"])[0])
    return True if yes > 0.99 else False if yes < 0.01 else "void" if 0.4 < yes < 0.6 else None


def add(market_id: str, mine: float) -> dict[str, Any]:
    """Save a guess with the market's odds at the same moment, which are looked up now and not taken from the page."""
    if not market_id.isdigit() or not 1 <= mine <= 99:
        raise ValueError("A guess has to be between 1% and 99%")
    m = get(f"{GAMMA}/{market_id}").json()
    if m.get("closed") or m.get("umaResolutionStatus"):
        raise ValueError("This question is already being settled, so it’s too late to guess")
    now = time.time()
    with _lock:
        guesses = load()
        if any(g["market"] == market_id and now - g["at"] < DAY for g in guesses):
            raise ValueError("You’ve already guessed on this in the last day. You can update it tomorrow")
        event = (m.get("events") or [{}])[0].get("slug", "")
        new = {"market": market_id, "question": m["question"], "url": f"https://polymarket.com/event/{event}", "at": now, "ends": when(m["endDate"]), "mine": round(mine),
               "odds": round(float(json.loads(m["outcomePrices"])[0]) * 100, 1), "happened": None, "settled": None}
        write([*guesses, new])
    return new


def settle() -> int:
    """Look up every open question and mark the ones that have been settled."""
    with _lock:
        waiting = {g["market"] for g in load() if g["happened"] is None}
    found = {}
    for i in waiting:
        try:
            m = get(f"{GAMMA}/{i}").json()
            if (r := result(m)) is not None:
                found[i] = (r, when(m["closedTime"]) if m.get("closedTime") else time.time())
        except (requests.RequestException, ValueError, KeyError) as exc:
            logger.warning("%s couldn't be checked (%s)", i, type(exc).__name__)
    if found:
        with _lock:
            write([{**g, "happened": found[g["market"]][0], "settled": found[g["market"]][1]} if g["happened"] is None and g["market"] in found else g for g in load()])
    return len(found)


def summary(guesses: list[dict[str, Any]]) -> dict[str, Any]:
    """One score for each question: the average of every guess you made on it, each against the odds at that moment."""
    asked: dict[str, list[dict[str, Any]]] = {}
    for g in guesses:
        asked.setdefault(g["market"], []).append(g)
    done = []
    for gs in asked.values():
        if isinstance(gs[-1]["happened"], bool):
            mean = lambda k: sum(penalty(g[k], g["happened"]) for g in gs) / len(gs)
            done.append({"market": gs[-1]["market"], "question": gs[-1]["question"], "url": gs[-1]["url"], "happened": gs[-1]["happened"], "settled": gs[-1]["settled"], "mine": gs[-1]["mine"], "odds": gs[-1]["odds"],
                         "my_penalty": round(mean("mine"), 1), "market_penalty": round(mean("odds"), 1)})
    out: dict[str, Any] = {"settled": sorted(done, key=lambda d: -d["settled"]), "open": [gs[-1] | {"guesses": len(gs)} for gs in asked.values() if gs[-1]["happened"] is None],
                           "void": sum(gs[-1]["happened"] == "void" for gs in asked.values()), "enough": ENOUGH}
    if done:
        out |= {"my_average": round(sum(d["my_penalty"] for d in done) / len(done), 1), "market_average": round(sum(d["market_penalty"] for d in done) / len(done), 1),
                "closer": sum(d["my_penalty"] < d["market_penalty"] for d in done), "level": sum(d["my_penalty"] == d["market_penalty"] for d in done)}
    return out


def questions(now: float, most: int = 12) -> list[dict[str, Any]]:
    """What to guess on: the open bets Atlas already follows. The odds are left out on purpose."""
    def rows(name: str, part: str) -> list[dict[str, Any]]:
        try:
            return json.loads((DATA / name).read_text(encoding="utf-8")).get(part, {}).get("rows", [])
        except (OSError, ValueError):
            return []
    found = [("Iran and Hormuz", b) for b in rows("situations_live.json", "bets") if not b["settled"]] + [(s["name"], b) for s in rows("conflicts_live.json", "situations") for b in s["bets"]]
    usable = [{"market": b["id"], "question": b["question"], "url": b["url"], "ends": b["ends"], "about": name} for name, b in found if b["ends"] > now + 2 * DAY and not b["disputed"]]
    return sorted({q["market"]: q for q in usable}.values(), key=lambda q: q["ends"])[:most]


def page() -> dict[str, Any]:
    guesses, now = load(), time.time()
    recent = {g["market"] for g in guesses if now - g["at"] < DAY}
    return {**summary(guesses), "questions": [q for q in questions(now) if q["market"] not in recent]}
