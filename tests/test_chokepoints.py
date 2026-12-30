"""The shipping rule, checked against real IMF PortWatch counts and simple made-up cases."""

import json
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.chokepoint_tracker import assess, find_drops, news_rise

REAL = {k: [tuple(r) for r in v] for k, v in
        json.loads((Path(__file__).parent / "portwatch_sample.json").read_text()).items()}


def days(values, start=date(2025, 1, 1)):
    return [((start + timedelta(days=i)).isoformat(), v) for i, v in enumerate(values)]


def test_finds_the_ever_given_blockage():
    drop = find_drops(REAL["Suez Canal"])[0]
    assert drop["start"].startswith("2021-03") and round(drop["ships_week"]) == 16


def test_finds_the_red_sea_and_hormuz_drops():
    assert round(find_drops(REAL["Bab el-Mandeb Strait"])[0]["ships_week"]) == 32
    assert round(find_drops(REAL["Strait of Hormuz"])[0]["ships_week"]) == 1


def test_one_quiet_day_is_not_a_drop():
    assert find_drops(days([50] * 110 + [0] + [50] * 20)) == []


def test_constant_heavy_coverage_is_not_a_rise():
    assert news_rise(days([400] * 130), "2025-04-25")["rose"] is False


def test_a_drop_needs_news_to_be_a_match():
    ships = days([50] * 120 + [10] * 10)
    start = find_drops(ships)[-1]["start"]
    quiet, busy = days([2] * 130), days([2] * 118 + [60] * 12)
    assert news_rise(busy, start)["rose"] is True
    assert assess(ships, quiet)["status"] == "drop_only"
    assert assess(ships, busy)["status"] == "match"
    assert assess(ships, None)["status"] == "drop_news_unknown"
