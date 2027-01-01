#!/usr/bin/env bash
# Serves the built page and its data, for scripts/share.sh. To work on Atlas itself, use scripts/dev.sh instead.
cd "$(dirname "$0")/.."
. scripts/env.sh
ulimit -n 8192  # the globe asks for hundreds of map images at once, and a Mac allows background programs only 256 files
export API_PORT="${API_PORT:-8010}"
PORT="$API_PORT" .venv/bin/python dashboard/server.py dev & server=$!
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port "${WEB_PORT:-5180}" --strictPort & web=$!
trap 'kill $server $web 2>/dev/null' EXIT; trap 'exit 0' INT TERM
# If either part stops, stop the other, so both start again together
while kill -0 $server 2>/dev/null && kill -0 $web 2>/dev/null; do sleep 2; done
exit 1
