#!/usr/bin/env bash
# Start Atlas on this computer: the data server, the web app, and automatic updates for every feed.
cd "$(dirname "$0")/.."
SSL_CERT_FILE=$(.venv/bin/python -c "import certifi; print(certifi.where())"); export SSL_CERT_FILE
.venv/bin/python dashboard/server.py dev & server=$!
npx vite --port "${WEB_PORT:-5173}" --strictPort & web=$!
.venv/bin/python feeds/keep_fresh.py & feeds=$!
stop() { trap - EXIT INT TERM; kill $server $web $feeds 2>/dev/null; }
trap stop EXIT; trap 'stop; exit 0' INT TERM
# If any part stops, stop the rest, so nothing is left running in the background
while kill -0 $server 2>/dev/null && kill -0 $web 2>/dev/null && kill -0 $feeds 2>/dev/null; do sleep 1; done
