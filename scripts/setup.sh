#!/usr/bin/env bash
# One-off setup: Python and Node packages, plus the globe images.
set -e
cd "$(dirname "$0")/.."
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
npm install --no-audit --no-fund
mkdir -p public/textures
img=https://unpkg.com/three-globe/example/img
curl -sfL "$img/earth-blue-marble.jpg" -o public/textures/earth-topo.jpg
curl -sfL "$img/earth-water.png" -o public/textures/earth-water.png
curl -sfL "$img/night-sky.png" -o public/textures/night-sky.png
curl -sfL https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson -o public/countries.geojson
echo "Ready. Next: bash scripts/refresh.sh"
