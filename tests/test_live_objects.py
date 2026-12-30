"""Checks on the details shown when an object is clicked."""

import importlib.util
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from feeds.flight_tracker import AircraftTracker
from feeds.ship_tracker import build, eta

spec = importlib.util.spec_from_file_location("server", ROOT / "dashboard" / "server.py")
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

SFO, LAS = {"latitude": 37.62, "longitude": -122.38}, {"latitude": 36.08, "longitude": -115.15}
ROUTE = {"origin": SFO, "destination": LAS}


def test_route_is_dropped_when_the_aircraft_is_somewhere_else():
    assert not server.route_fits(ROUTE, [[32.0, -80.0, 9000], [32.8, -77.9, 11582]])
    assert server.route_fits(ROUTE, [[37.6, -122.3, 100], [37.0, -119.0, 9000]])
    assert not server.route_fits(None, [[37.0, -119.0, 9000]])


def test_airliners_are_not_called_military():
    kind = lambda call, icao, country: AircraftTracker.categorize_aircraft(None, call, icao, country)[0]
    assert kind("TVF22DP", "39de4f", "France") == "commercial"
    assert kind("RCH171", "ae1234", "United States") == "military"


def test_ship_details_come_from_the_source_or_stay_empty():
    assert eta(12 << 16 | 31 << 11 | 15 << 6 | 0) == "31 Dec, 15:00 UTC"
    assert eta(0) is None
    spot = {"mmsi": 230000001, "geometry": {"coordinates": [25.0, 60.0]},
            "properties": {"sog": 12.0, "cog": 90.0, "heading": 511, "navStat": 0, "timestampExternal": 1_000_000}}
    ship = build([spot], [{"mmsi": 230000001, "name": "TEST ", "shipType": 80}], now=1100)[0]
    assert (ship["type"], ship["flag"], ship["heading"], ship["destination"]) == ("Tanker", "Finland", 90.0, None)
    assert build([spot], [], now=1100) == []
