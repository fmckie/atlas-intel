#!/usr/bin/env python3
"""Keeps every feed up to date while the app is running. Started by scripts/dev.sh.

Each interval respects the service's limits: OpenSky, for example, allows about 100 full requests a day.
A feed that fails keeps its last real data and is tried again at its next turn.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "dashboard" / "data"
MIN = 60
JOBS = {  # script: (file it writes, seconds between runs)
    "ship_tracker": ("vessel_live.json", 5 * MIN),
    "earthquake_tracker": ("earthquake_live.json", 5 * MIN),
    "military": ("military_watch.json", 5 * MIN),
    "flight_tracker": ("flight_live.json", 20 * MIN),
    "press": ("press_live.json", 20 * MIN),
    "news_tracker": ("news_live.json", 30 * MIN),
    "world": ("world_live.json", 60 * MIN),
    "places": ("places_live.json", 30 * MIN),
    "shares": ("shares_live.json", 30 * MIN),
    "sky": ("sky_live.json", 30 * MIN),
    "cameras": ("cameras_live.json", 720 * MIN),
    "economy": ("economy_live.json", 360 * MIN),
    "exposure": ("exposure_live.json", 60 * MIN),
    "index_parts": ("index_parts.json", 60 * MIN),
    "countries": ("countries_live.json", 120 * MIN),
    "cables": ("cables_live.json", 10080 * MIN),
    "ports": ("ports_live.json", 1440 * MIN),
    "wildfire_tracker": ("wildfire_live.json", 60 * MIN),
    "cyber_tracker": ("cyber_threats_live.json", 360 * MIN),
    "chokepoint_tracker": ("chokepoints_live.json", 720 * MIN),
    "radiation_tracker": ("radiation_live.json", 1440 * MIN),
}
BRIEF_NEEDS = {"exposure", "press", "world", "chokepoint_tracker", "ports", "places", "countries"}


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


def run(script: str) -> bool:
    try:
        done = subprocess.run([sys.executable, str(ROOT / "feeds" / f"{script}.py")], capture_output=True, text=True, timeout=900, cwd=ROOT)
    except subprocess.TimeoutExpired:
        print(f"[feeds] {script}: took too long, keeping the last real data", flush=True)
        return False
    ok = done.returncode == 0
    last = (done.stderr or done.stdout).strip().splitlines()[-1:] or [""]
    print(f"[feeds] {script}: {'updated' if ok else 'failed, keeping the last real data. ' + last[0][:140]}", flush=True)
    return ok


def main() -> None:
    tried: dict[str, float] = {}
    app = os.getppid()
    while os.getppid() == app:  # stop when the app that started this has gone
        changed = False
        for script, (name, every) in sorted(JOBS.items(), key=lambda j: j[1][1]):
            if os.getppid() != app:
                return
            path, now = DATA / name, time.time()
            age = now - fetched_at(path)
            if script not in tried and age >= every or script in tried and due(age, every, now - tried[script]):
                tried[script] = now
                changed |= run(script) and script in BRIEF_NEEDS
        if changed or not (DATA / "brief_live.json").exists():
            run("brief")
        time.sleep(20)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
