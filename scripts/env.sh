# Shared by the other scripts. Live data goes in dashboard/live, starting from the data that comes with Atlas.
SSL_CERT_FILE=$(.venv/bin/python -c "import certifi; print(certifi.where())"); export SSL_CERT_FILE
export ATLAS_DATA="${ATLAS_DATA:-$PWD/dashboard/live}"
if [ ! -d "$ATLAS_DATA" ]; then mkdir -p "$ATLAS_DATA" && cp -R dashboard/data/. "$ATLAS_DATA/"; fi
