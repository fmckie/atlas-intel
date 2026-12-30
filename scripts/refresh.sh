#!/usr/bin/env bash
# Fetch the latest from every source that needs no key. If one fails, its last real data is kept.
cd "$(dirname "$0")/.."
py=.venv/bin/python
SSL_CERT_FILE=$($py -c "import certifi; print(certifi.where())"); export SSL_CERT_FILE
for feed in earthquake flight wildfire news radiation cyber chokepoint; do
  printf "%-12s" "$feed"
  if log=$($py "feeds/${feed}_tracker.py" 2>&1); then echo "updated"; else echo "failed, keeping the last real data"; echo "$log" | tail -1; fi
done
