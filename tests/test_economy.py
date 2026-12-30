"""Checks on the economy readings: comparisons, yearly changes and stale data."""

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.economy import compare, reshape

MONTHLY = [(f"{y}-{m:02d}-01", 100 + (y - 2022) * 10 + m / 10) for y in range(2022, 2027) for m in range(1, 13)][:59]


def test_yearly_change_uses_the_same_month_a_year_before():
    rows = dict(reshape(MONTHLY, "yoy"))
    assert "2022-12-01" not in rows and round(rows["2023-01-01"], 2) == round((110.1 / 100.1 - 1) * 100, 2)


def test_old_readings_are_dropped_not_shown():
    assert compare(MONTHLY, 75, date(2026, 12, 30))["date"] == "2026-11-01"
    assert compare(MONTHLY, 75, date(2027, 6, 1)) is None


def test_a_record_high_is_reported_as_one():
    r = compare(MONTHLY, 75, date(2026, 12, 30))
    assert r["above"] == 100 and r["below"] == 0 and round(r["year_ago"], 1) == 131.1
