#!/bin/bash
# Run the vessel tracker daemon
cd "$(dirname "$0")/.."
source .venv/bin/activate
exec python3 feeds/vessel_tracker.py
