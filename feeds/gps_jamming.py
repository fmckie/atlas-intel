#!/usr/bin/env python3
"""
GPS Jamming Monitor Feed - Atlas Intel
Monitors GPS interference zones based on known hotspots and patterns
"""

from pathlib import Path
import json
import logging
import time
from datetime import datetime, timezone
from typing import Dict, List, Any
from urllib.request import urlopen, Request
from urllib.error import URLError, HTTPError

# Configuration
GPSJAM_API = "https://gpsjam.org/api/data"  # May not be available
OUTPUT_PATH = str(Path(__file__).resolve().parent.parent / "dashboard/data/gps_jamming_live.json")

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s [GPS-JAM] %(levelname)s: %(message)s'
)
logger = logging.getLogger(__name__)


# Known GPS jamming hotspots (based on public reports and conflict zones)
KNOWN_HOTSPOTS = [
    {
        "lat": 48.5,
        "lon": 37.5,
        "level": "high",
        "region": "Eastern Ukraine",
        "description": "Active electronic warfare zone near Donetsk/Luhansk",
        "radius_km": 250
    },
    {
        "lat": 50.4,
        "lon": 30.5,
        "level": "medium",
        "region": "Kyiv Oblast",
        "description": "Intermittent GPS disruption",
        "radius_km": 100
    },
    {
        "lat": 55.8,
        "lon": 37.6,
        "level": "medium",
        "region": "Moscow Region",
        "description": "GPS interference around strategic sites",
        "radius_km": 150
    },
    {
        "lat": 59.9,
        "lon": 30.3,
        "level": "medium",
        "region": "St. Petersburg",
        "description": "Electronic countermeasures",
        "radius_km": 80
    },
    {
        "lat": 39.0,
        "lon": 35.3,
        "level": "medium",
        "region": "Central Turkey",
        "description": "Military EW systems",
        "radius_km": 120
    },
    {
        "lat": 33.3,
        "lon": 44.4,
        "level": "medium",
        "region": "Baghdad, Iraq",
        "description": "Persistent GPS jamming",
        "radius_km": 100
    },
    {
        "lat": 32.0,
        "lon": 35.0,
        "level": "high",
        "region": "Israel/Lebanon Border",
        "description": "Active jamming zone",
        "radius_km": 180
    },
    {
        "lat": 33.5,
        "lon": 36.3,
        "level": "medium",
        "region": "Damascus, Syria",
        "description": "Electronic warfare activity",
        "radius_km": 150
    },
    {
        "lat": 35.7,
        "lon": 51.4,
        "level": "medium",
        "region": "Tehran, Iran",
        "description": "GPS disruption near military sites",
        "radius_km": 120
    },
    {
        "lat": 24.5,
        "lon": 54.4,
        "level": "medium",
        "region": "UAE/Gulf Region",
        "description": "Intermittent interference",
        "radius_km": 90
    },
    {
        "lat": 39.9,
        "lon": 116.4,
        "level": "medium",
        "region": "Beijing, China",
        "description": "GPS restrictions near sensitive areas",
        "radius_km": 100
    },
    {
        "lat": 25.0,
        "lon": 121.5,
        "level": "medium",
        "region": "Taiwan Strait",
        "description": "Electronic warfare exercises",
        "radius_km": 140
    },
    {
        "lat": 38.0,
        "lon": 127.0,
        "level": "medium",
        "region": "Korean DMZ",
        "description": "GPS jamming from North Korea",
        "radius_km": 110
    },
    {
        "lat": 54.7,
        "lon": 20.5,
        "level": "high",
        "region": "Kaliningrad",
        "description": "Extensive electronic warfare systems",
        "radius_km": 300
    },
    {
        "lat": 44.6,
        "lon": 33.5,
        "level": "high",
        "region": "Crimea",
        "description": "GPS denial zone",
        "radius_km": 200
    }
]


def fetch_json(url: str, timeout: int = 15) -> Any:
    """Fetch JSON from URL with error handling"""
    try:
        req = Request(url, headers={'User-Agent': 'Atlas-Intel/1.0'})
        with urlopen(req, timeout=timeout) as response:
            return json.loads(response.read().decode('utf-8'))
    except (HTTPError, URLError) as e:
        logger.warning(f"Failed to fetch {url}: {e}")
        return None
    except Exception as e:
        logger.warning(f"Unexpected error fetching {url}: {e}")
        return None


def try_gpsjam_api() -> List[Dict[str, Any]]:
    """Attempt to fetch real GPS jamming data from gpsjam.org API"""
    data = fetch_json(GPSJAM_API)
    
    if not data:
        return []
    
    zones = []
    try:
        # Parse whatever structure the API returns
        # This is speculative since the API structure is unknown
        if isinstance(data, dict) and 'zones' in data:
            for zone in data['zones']:
                zones.append({
                    "lat": float(zone.get('lat', 0)),
                    "lon": float(zone.get('lon', 0)),
                    "level": zone.get('level', 'medium'),
                    "region": zone.get('region', 'Unknown'),
                    "description": zone.get('description', 'GPS interference detected'),
                    "radius_km": int(zone.get('radius_km', 100))
                })
    except Exception as e:
        logger.debug(f"Failed to parse GPSJam API response: {e}")
    
    return zones


def fetch_gps_jamming() -> Dict[str, Any]:
    """Fetch GPS jamming data from API or use known hotspots"""
    logger.info("Checking GPS jamming data...")
    
    # Try to fetch from GPSJam API first
    zones = try_gpsjam_api()
    
    # Fall back to a fixed list of known hotspots, and say so
    live = bool(zones)
    if not zones:
        logger.info("Using known hotspot data")
        zones = KNOWN_HOTSPOTS.copy()
    
    # Calculate statistics
    high_count = sum(1 for z in zones if z['level'] == 'high')
    medium_count = sum(1 for z in zones if z['level'] == 'medium')
    
    return {
        "status": "ONLINE" if live else "ESTIMATE",
        "lastUpdate": datetime.now(timezone.utc).isoformat(),
        "stats": {
            "total_zones": len(zones),
            "high_count": high_count,
            "medium_count": medium_count
        },
        "zones": zones
    }


def fetch_and_save():
    """Main fetch and save routine"""
    output = fetch_gps_jamming()
    
    # Ensure output size is reasonable
    output_json = json.dumps(output, indent=2)
    if len(output_json) > 2 * 1024 * 1024:  # 2MB limit
        logger.warning("Output exceeds 2MB, truncating zones")
        output["zones"] = output["zones"][:100]
        output_json = json.dumps(output, indent=2)
    
    # Write to file
    try:
        with open(OUTPUT_PATH, 'w') as f:
            f.write(output_json)
        logger.info(f"Saved {len(output['zones'])} GPS jamming zones to {OUTPUT_PATH}")
        logger.info(f"Stats: {output['stats']}")
    except IOError as e:
        logger.error(f"Failed to write output file: {e}")


def run_continuous(interval: int = 1800):
    """Run continuously with specified interval (default 30 minutes)"""
    logger.info(f"Starting continuous mode with {interval}s interval")
    
    while True:
        try:
            fetch_and_save()
        except Exception as e:
            logger.error(f"Error in fetch cycle: {e}", exc_info=True)
        
        logger.info(f"Sleeping for {interval} seconds...")
        time.sleep(interval)


if __name__ == "__main__":
    import sys
    
    if len(sys.argv) > 1 and sys.argv[1] == "daemon":
        interval = int(sys.argv[2]) if len(sys.argv) > 2 else 1800
        run_continuous(interval)
    else:
        fetch_and_save()
