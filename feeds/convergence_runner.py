#!/usr/bin/env python3
"""Combined scheduler for the geopolitical feed (every 15 min) and chokepoint tracker (every 6 hours)."""

import logging
import time
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from feeds.geopolitical_feed import run as run_geopolitical
from feeds.chokepoint_tracker import run as run_chokepoints

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(name)s %(levelname)s %(message)s",
)
logger = logging.getLogger("atlas_intel.convergence_runner")

CHOKEPOINT_INTERVAL = 21600  # 6 hours: the ship data is only published weekly
GEO_INTERVAL = 900          # 15 minutes


def main():
    logger.info("Convergence runner starting (chokepoints=%ds, geopolitical=%ds)",
                CHOKEPOINT_INTERVAL, GEO_INTERVAL)

    last_geo = 0
    last_corr = 0

    # Run both immediately on start
    try:
        logger.info("Initial geopolitical feed collection")
        run_geopolitical()
    except Exception as e:
        logger.error("Geopolitical feed error: %s", e, exc_info=True)
    last_geo = time.time()

    try:
        logger.info("Initial chokepoint run")
        run_chokepoints()
    except Exception as e:
        logger.error("Chokepoint error: %s", e, exc_info=True)
    last_corr = time.time()

    while True:
        time.sleep(30)  # Check every 30s
        now = time.time()

        if now - last_geo >= GEO_INTERVAL:
            try:
                run_geopolitical()
            except Exception as e:
                logger.error("Geopolitical feed error: %s", e, exc_info=True)
            last_geo = now

        if now - last_corr >= CHOKEPOINT_INTERVAL:
            try:
                run_chokepoints()
            except Exception as e:
                logger.error("Chokepoint error: %s", e, exc_info=True)
            last_corr = now


if __name__ == "__main__":
    main()
