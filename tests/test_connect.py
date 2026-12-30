"""The links between news and real things must be strict: a wrong link is worse than none."""

import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.connect import events, supplies, wording

NOW = datetime(2026, 12, 30, 12, tzinfo=timezone.utc)
QUAKE = [{"id": "x1", "magnitude": 7.1, "place": "120 km E of Hokkaido, Japan", "time": "2026-12-30T02:00:00Z"}]
PORTS = {"days": 28, "to": "2026-12-25", "rows": [{"id": "p1", "name": "Jeddah", "iso": "SAU", "country": "Saudi Arabia", "ships": 20, "ships_year_ago": 90}]}
say = lambda *titles: [{"title": t, "outlet": f"Outlet {i}"} for i, t in enumerate(titles)]


def test_a_shared_country_is_not_a_shared_event():
    assert events(say("Japan urges respect for law after Cuba strikes"), ["JPN"], QUAKE, [], PORTS, NOW) == []


def test_an_earthquake_story_finds_its_earthquake():
    assert events(say("Strong earthquake off Hokkaido"), ["JPN"], QUAKE, [], PORTS, NOW)[0]["id"] == "eq-x1"


def test_a_port_must_be_named_and_in_the_storys_country():
    assert events(say("Missile hits Jeddah"), ["SAU"], [], [], PORTS, NOW)[0]["id"] == "port-p1"
    assert events(say("Missile hits Jeddah"), ["YEM"], [], [], PORTS, NOW) == []


def test_words_show_only_when_outlets_differ():
    assert wording(say("US strikes Cuba", "US strike on Cuba")) == []
    found = wording(say("US strikes Cuba", "US aggression against Cuba"))
    assert {w["word"] for w in found[0]["words"]} == {"strike", "aggression"}


def test_small_sellers_are_not_linked_to_a_price():
    data = {"prices": {"rows": [{"key": "oil", "price": 88}]}, "companies": {"rows": []},
            "goods": {"rows": [{"key": "oil", "name": "Crude oil", "year": 2024, "buyers": [], "sellers": [{"iso": "SAU", "share": 18.8, "from_buyers": False}, {"iso": "CUB", "share": 0.1, "from_buyers": False}]}]}}
    assert len(supplies([("Saudi Arabia", "SAU")], [], data)) == 1
    assert supplies([("Cuba", "CUB")], [], data) == []
