#!/usr/bin/env python3
"""Keeps every feed up to date, and says what it is doing. Started by scripts/dev.sh, or by scripts/background.sh.

In the background it runs all day, but only keeps up what the brief and the situation pages need. The rest, such as
aircraft, wait until someone has the page open. Only one of these can run at a time, so nothing is fetched twice.

Each interval respects the service's limits: OpenSky, for example, allows about 100 full requests a day.
A feed that fails keeps its last real data and is tried again at its next turn. Progress goes to
feed_status.json, which the server streams to the open page.
"""

from __future__ import annotations

import fcntl
import json
import os
import re
import signal
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from feeds.common import DATA

STATUS = DATA / "feed_status.json"
MIN = 60
JOBS = {  # script: (name on screen, file it writes, seconds between runs). Loaded in this order
    "flight_tracker": ("Aircraft", "flight_live.json", 20 * MIN),
    "ship_tracker": ("Ships", "vessel_live.json", 5 * MIN),
    "earthquake_tracker": ("Earthquakes", "earthquake_live.json", 5 * MIN),
    "press": ("Headlines", "press_live.json", 10 * MIN),
    "sky": ("Satellites and aurora", "sky_live.json", 30 * MIN),
    "military": ("Military activity", "military_watch.json", 5 * MIN),
    "world": ("Prices, odds and alerts", "world_live.json", 60 * MIN),
    "wildfire_tracker": ("Fires", "wildfire_live.json", 60 * MIN),
    "places": ("Displacement, volcanoes and traffic", "places_live.json", 30 * MIN),
    "situations": ("Iran and Hormuz", "situations_live.json", 10 * MIN),
    "conflicts": ("Conflicts", "conflicts_live.json", 10 * MIN),
    "early": ("Early posts", "early_live.json", 5 * MIN),
    "briefing": ("Briefing", "briefing_live.json", 10 * MIN),
    "shares": ("Share prices", "shares_live.json", 30 * MIN),
    "index_parts": ("S&P 500", "index_parts.json", 60 * MIN),
    "chokepoint_tracker": ("Shipping routes", "chokepoints_live.json", 720 * MIN),
    "cameras": ("Street cameras", "cameras_live.json", 720 * MIN),
    "countries": ("Country facts and elections", "countries_live.json", 120 * MIN),
    "economy": ("Economy", "economy_live.json", 360 * MIN),
    "exposure": ("Trade and linked companies", "exposure_live.json", 60 * MIN),
    "why": ("Why prices moved", "why_live.json", 25 * MIN),
    "ports": ("Ports", "ports_live.json", 1440 * MIN),
    "cables": ("Undersea cables", "cables_live.json", 10080 * MIN),
    "cyber_tracker": ("Botnet servers", "cyber_threats_live.json", 360 * MIN),
}
BRIEF = ("Today’s brief", "brief_live.json")
BRIEF_NEEDS = {"exposure", "press", "world", "chokepoint_tracker", "ports", "places", "countries"}
# Kept up all day in the background. The others only run while the page is open
ALWAYS = BRIEF_NEEDS | {"why", "index_parts", "situations", "conflicts", "military", "early", "briefing"}
WATCHING = DATA / "watching"  # the server touches this while a page is open
WATCHED_FOR = 120
# Feeds that ask the same service never run at the same time
LANES = {"shares": "yahoo", "index_parts": "yahoo", "economy": "yahoo", "exposure": "yahoo", "why": "yahoo", "situations": "yahoo", "conflicts": "yahoo", "chokepoint_tracker": "portwatch", "ports": "portwatch"}
AT_ONCE = 5
TOO_LONG = 900


def fetched_at(path: Path) -> float:
    """When the data was really fetched. The file's own date can't be trusted: downloading Atlas resets it."""
    try:
        found = re.findall(r'"(?:generated_at|lastUpdate|last_updated|updated_at)":\s*"([^"]+)"', path.read_text(encoding="utf-8"))
        when = datetime.fromisoformat(found[0].replace("Z", "+00:00"))
        return (when if when.tzinfo else when.replace(tzinfo=timezone.utc)).timestamp()
    except (OSError, IndexError, ValueError):
        return 0.0


def due(age: float, every: float, since_try: float) -> bool:
    """Run when the data is old enough, but never retry a failing feed faster than its normal pace."""
    return age >= every and since_try >= every


def pick(waiting: list[str], running: set[str]) -> list[str]:
    """Which waiting feeds can start now: a few at once, and only one for each service."""
    busy, out = {LANES.get(r, r) for r in running}, []
    for script in waiting:
        lane = LANES.get(script, script)
        if len(running) + len(out) < AT_ONCE and lane not in busy:
            busy.add(lane)
            out.append(script)
    return out


NEEDS = {"situations": "headlines_live.json", "conflicts": "headlines_live.json", "early": "headlines_live.json", "briefing": "conflicts_live.json"}  # waits for this file, which the headlines feed writes


def wanted(script: str, background: bool, watched: float) -> bool:
    """`watched` is how many seconds ago a page was last open."""
    return not background or script in ALWAYS or watched < WATCHED_FOR


def last_watched() -> float:
    try:
        return time.time() - WATCHING.stat().st_mtime
    except OSError:
        return float("inf")


def progress(line: str) -> tuple[int, int] | None:
    """Feeds with several sources print "@ 3 10" when three of the ten are done."""
    m = re.fullmatch(r"@ (\d+) (\d+)", line.strip())
    return (int(m[1]), int(m[2])) if m else None


class Updater:
    def __init__(self, background: bool = False) -> None:
        self.background = background
        self.lock = threading.RLock()
        self.running: dict[str, subprocess.Popen[str] | None] = {}
        self.tried: dict[str, float] = {}
        self.brief_due = not (DATA / BRIEF[1]).exists()
        now = time.time()
        self.jobs: dict[str, dict[str, Any]] = {}
        for script, (name, file, every) in {**JOBS, "brief": (*BRIEF, 0)}.items():
            at = fetched_at(DATA / file)
            self.jobs[script] = {"id": script, "name": name, "file": file, "every": every, "state": "fresh" if at else "waiting", "at": at or None, "done": 0, "total": 0, "note": None}
            if script != "brief" and now - at >= every:
                self.jobs[script]["state"] = "waiting"

    def tell(self, script: str | None = None, **change: Any) -> None:
        with self.lock:
            if script:
                self.jobs[script].update(change)
            part = STATUS.with_suffix(".part")
            part.write_text(json.dumps({"beat": time.time(), "jobs": list(self.jobs.values())}, ensure_ascii=False), encoding="utf-8")
            part.replace(STATUS)

    def start(self, script: str) -> None:
        with self.lock:
            self.running[script] = None
        self.tried[script] = time.time()
        self.tell(script, state="loading", done=0, total=0, note=None)
        threading.Thread(target=self.work, args=(script,), daemon=True).start()

    def work(self, script: str) -> None:
        last, ok = "", False
        try:
            task = subprocess.Popen([sys.executable, "-u", str(ROOT / "feeds" / f"{script}.py")], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, encoding="utf-8", errors="replace", cwd=ROOT)
            with self.lock:
                self.running[script] = task
            alarm = threading.Timer(TOO_LONG, task.kill)
            alarm.start()
            for line in task.stdout or []:
                step = progress(line)
                if step:
                    self.tell(script, done=step[0], total=step[1])
                elif line.strip():
                    last = line.strip()
            ok = task.wait() == 0
            alarm.cancel()
        except OSError as exc:
            last = str(exc)
        name, file = self.jobs[script]["name"], self.jobs[script]["file"]
        print(f"[feeds] {name}: {'updated' if ok else 'failed, keeping the last real data. ' + last[:140]}", flush=True)
        with self.lock:
            self.running.pop(script, None)
            if ok and script in BRIEF_NEEDS:
                self.brief_due = True
        self.tell(script, state="fresh" if ok else "failed", at=fetched_at(DATA / file) or None, note=None if ok else last[:140])

    def step(self) -> None:
        now, waiting, watched = time.time(), [], last_watched()
        for script, (_, _, every) in JOBS.items():
            job = self.jobs[script]
            if script not in self.running and wanted(script, self.background, watched) and (script not in NEEDS or (DATA / NEEDS[script]).exists()) and due(now - (job["at"] or 0), every, now - self.tried.get(script, 0)):
                waiting.append(script)
                if job["state"] != "waiting":
                    self.tell(script, state="waiting")
        for script in pick(waiting, set(self.running) - {"brief"}):
            self.start(script)
        ready = all((DATA / f).exists() for f in ("press_live.json", "world_live.json", "chokepoints_live.json"))
        if self.brief_due and ready and "brief" not in self.running and now - self.tried.get("brief", 0) >= 5:
            self.brief_due = False
            self.start("brief")

    def stop(self) -> None:
        with self.lock:
            for task in self.running.values():
                if task:
                    task.terminate()
        STATUS.unlink(missing_ok=True)


def running() -> bool:
    try:
        with open(DATA / "collector.lock", "a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return False
    except OSError:
        return (DATA / "collector.lock").exists()


def report() -> None:
    print("Collecting now" if running() else "Not collecting")
    for script, (name, file, every) in {**JOBS, "brief": (*BRIEF, 0)}.items():
        at = fetched_at(DATA / file)
        age = f"{(time.time() - at) / 60:,.0f} minutes old" if at else "nothing yet"
        print(f"  {name:36} {age}{'' if script in ALWAYS or script == 'brief' else ', only updates while Atlas is open'}")


def main() -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    alone = open(DATA / "collector.lock", "w")  # held until this stops
    try:
        fcntl.flock(alone, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        raise SystemExit("Another collector is already running")
    updater, app, beat = Updater("--background" in sys.argv), os.getppid(), 0.0
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        while os.getppid() == app:  # stop when the app that started this has gone
            updater.step()
            if time.time() - beat >= 10:
                beat = time.time()
                updater.tell()
            time.sleep(0.5)
    finally:
        updater.stop()


if __name__ == "__main__":
    if "--running" in sys.argv:
        raise SystemExit(0 if running() else 1)
    if "--status" in sys.argv:
        raise SystemExit(report())
    try:
        main()
    except KeyboardInterrupt:
        pass
