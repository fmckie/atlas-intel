#!/usr/bin/env bash
# Open Atlas from your other devices, using Tailscale. Only devices signed in to your own Tailscale network can reach it.
#   bash scripts/share.sh on      build the page, keep it running and share it. Run it again after changing the code
#   bash scripts/share.sh off     stop sharing it and remove it
#   bash scripts/share.sh status  is it running, and what is its address
cd "$(dirname "$0")/.."
name=com.atlas-intel.page; plist="$HOME/Library/LaunchAgents/$name.plist"; me="gui/$(id -u)"; port="${WEB_PORT:-5180}"
ts=$(command -v tailscale || echo /Applications/Tailscale.app/Contents/MacOS/Tailscale)
host=$("$ts" status --json 2>/dev/null | python3 -c "import json,sys; print(json.load(sys.stdin)['Self']['DNSName'].rstrip('.'))" 2>/dev/null)
case "$1" in
  on)
    [ -n "$host" ] || { echo "Tailscale isn't running on this computer. Start it, then try again."; exit 1; }
    npx vite build --logLevel error || exit 1
    mkdir -p logs "$HOME/Library/LaunchAgents"
    A_ROOT="$PWD" A_NAME="$name" A_HOST="$host" A_PORT="$port" A_NODE="$(dirname "$(command -v node)")" python3 - "$plist" <<'PY'
import os, plistlib, sys
e = os.environ
with open(sys.argv[1], "wb") as f:
    plistlib.dump({"Label": e["A_NAME"], "ProgramArguments": ["/bin/bash", f"{e['A_ROOT']}/scripts/page.sh"], "WorkingDirectory": e["A_ROOT"],
                   "EnvironmentVariables": {"PATH": f"{e['A_NODE']}:/usr/bin:/bin:/usr/sbin:/sbin", "ATLAS_HOST": e["A_HOST"], "WEB_PORT": e["A_PORT"]},
                   "RunAtLoad": True, "KeepAlive": True, "ThrottleInterval": 15,
                   "StandardOutPath": f"{e['A_ROOT']}/logs/page.log", "StandardErrorPath": f"{e['A_ROOT']}/logs/page.log"}, f)
PY
    launchctl bootout "$me/$name" 2>/dev/null
    for _ in 1 2 3 4 5; do launchctl bootstrap "$me" "$plist" 2>/dev/null && break; sleep 1; done
    for _ in $(seq 1 20); do curl -sf -o /dev/null "http://127.0.0.1:$port/" && up=1 && break; sleep 1; done
    [ -n "$up" ] || { echo "The page didn't start. See logs/page.log"; exit 1; }
    "$ts" serve --bg --https="$port" "http://127.0.0.1:$port" >/dev/null || exit 1
    echo "On your other devices: https://$host:$port" ;;
  off)
    "$ts" serve --https="$port" off 2>/dev/null
    launchctl bootout "$me/$name" 2>/dev/null; rm -f "$plist"; echo "Atlas is no longer shared." ;;
  status)
    launchctl print "$me/$name" >/dev/null 2>&1 && echo "Running: https://$host:$port" || echo "Not shared" ;;
  *) echo "Use: bash scripts/share.sh on, off or status"; exit 1 ;;
esac
