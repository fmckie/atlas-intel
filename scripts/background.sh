#!/usr/bin/env bash
# Keep collecting when Atlas is closed, on a Mac. It starts again by itself when you log in.
#   bash scripts/background.sh on      start it
#   bash scripts/background.sh off     stop it and remove it
#   bash scripts/background.sh status  is it running, and how old is each feed
cd "$(dirname "$0")/.."
name=com.atlas-intel.collector; plist="$HOME/Library/LaunchAgents/$name.plist"; me="gui/$(id -u)"
case "$1" in
  on)
    . scripts/env.sh
    mkdir -p logs "$HOME/Library/LaunchAgents"
    ATLAS_ROOT="$PWD" ATLAS_NAME="$name" .venv/bin/python - "$plist" <<'PY'
import os, plistlib, sys
root = os.environ["ATLAS_ROOT"]
with open(sys.argv[1], "wb") as f:
    plistlib.dump({"Label": os.environ["ATLAS_NAME"], "ProgramArguments": [f"{root}/.venv/bin/python", "-u", f"{root}/feeds/keep_fresh.py", "--background"],
                   "WorkingDirectory": root, "EnvironmentVariables": {"ATLAS_DATA": os.environ["ATLAS_DATA"], "SSL_CERT_FILE": os.environ["SSL_CERT_FILE"]},
                   "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 30, "ProcessType": "Background", "LowPriorityIO": True,
                   "StandardOutPath": f"{root}/logs/collector.log", "StandardErrorPath": f"{root}/logs/collector.log"}, f)
PY
    launchctl bootout "$me/$name" 2>/dev/null
    for _ in 1 2 3 4 5; do launchctl bootstrap "$me" "$plist" 2>/dev/null && break; sleep 1; done
    launchctl print "$me/$name" >/dev/null 2>&1 && echo "Collecting in the background. To stop it: bash scripts/background.sh off" || { echo "It didn't start. See logs/collector.log"; exit 1; } ;;
  off) launchctl bootout "$me/$name" 2>/dev/null; rm -f "$plist"; echo "Stopped. Your saved history is still in dashboard/live." ;;
  status)
    . scripts/env.sh
    .venv/bin/python feeds/keep_fresh.py --status ;;
  *) echo "Use: bash scripts/background.sh on, off or status"; exit 1 ;;
esac
