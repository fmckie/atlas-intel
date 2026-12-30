#!/usr/bin/env bash
# Fetch the latest from every source that needs no key. If one fails, its last real data is kept.
cd "$(dirname "$0")/.."
py=.venv/bin/python
SSL_CERT_FILE=$($py -c "import certifi; print(certifi.where())"); export SSL_CERT_FILE
for feed in earthquake flight ship wildfire news radiation cyber chokepoint; do
  printf "%-12s" "$feed"
  if log=$($py "feeds/${feed}_tracker.py" 2>&1); then echo "updated"; else echo "failed, keeping the last real data"; echo "$log" | tail -1; fi
done
for step in sky cameras military ports shares index_parts economy exposure why places countries cables press world brief; do
  printf "%-12s" "$step"
  if log=$($py "feeds/${step}.py" 2>&1); then echo "updated"; else echo "failed, keeping the last real data"; echo "$log" | tail -1; fi
done
printf "%-12s" "clouds"
if curl -sfL https://clouds.matteason.co.uk/images/4096x2048/clouds.jpg -o public/textures/clouds.new; then mv public/textures/clouds.new public/textures/clouds.jpg; echo "updated"; else rm -f public/textures/clouds.new; echo "failed, keeping the last image"; fi
