#!/usr/bin/env bash
# One-off setup: Python and Node packages, plus the globe images.
set -e
cd "$(dirname "$0")/.."
python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
npm install --no-audit --no-fund
mkdir -p public/textures
img=https://unpkg.com/three-globe/example/img
nasa="https://wvs.earthdata.nasa.gov/api/v1/snapshot?REQUEST=GetSnapshot&BBOX=-90,-180,90,180&CRS=EPSG:4326&FORMAT=image/jpeg&WIDTH=8192&HEIGHT=4096&TIME=2016-01-01"
curl -sfL "$nasa&LAYERS=BlueMarble_ShadedRelief_Bathymetry" -o public/textures/earth-day.jpg
curl -sfL "$nasa&LAYERS=VIIRS_Black_Marble" -o public/textures/earth-night.jpg
curl -sfL https://clouds.matteason.co.uk/images/4096x2048/clouds.jpg -o public/textures/clouds.jpg
curl -sfL "$img/night-sky.png" -o public/textures/night-sky.png
curl -sfL https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson -o public/countries.geojson
echo "Ready. Next: bash scripts/refresh.sh"
