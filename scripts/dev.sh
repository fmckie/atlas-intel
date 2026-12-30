#!/usr/bin/env bash
# Start the data server and the web app on this computer.
cd "$(dirname "$0")/.."
.venv/bin/python dashboard/server.py dev & server=$!
npx vite --port "${WEB_PORT:-5173}" --strictPort & web=$!
trap 'kill $server $web 2>/dev/null' EXIT
wait
