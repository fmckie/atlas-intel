"""Checks on the feeds that read places, elections and listed events."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds import countries, places


def test_middle_of_a_shape_across_the_date_line():
    lat, lon = places.middle([(10, 178), (12, -178)])
    assert lat == 11 and abs(abs(lon) - 180) < 0.01


def test_elections_are_read_with_their_date_and_country(monkeypatch):
    monkeypatch.setattr(countries, "iso_for", lambda name: {"Nigeria": "NGA"}.get(name.strip()))
    text = "==January==\n* 16 January: [[Elections in Nigeria|Nigeria]], [[2027 Nigerian election|President]]<ref>x</ref>\n* Unknown date: [[Chad]], Parliament"
    assert countries.read_elections(text, 2027) == [{"date": "2027-01-16", "country": "Nigeria", "iso": "NGA", "what": "President"}]


def test_listed_events_keep_their_source_and_skip_headings():
    text = "'''Disasters and accidents'''\n*[[Topic only]]\n**A [[mine|coal mine]] collapses. [https://example.org/a (Reuters)]"
    rows = countries.read_events(text, "2026-12-30")
    assert len(rows) == 1 and rows[0]["text"] == "A coal mine collapses." and rows[0]["reporter"] == "Reuters" and rows[0]["topic"] == "Disasters and accidents"
