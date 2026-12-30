"""Checks on ports, country files and military data."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds import common, military
from feeds.brief import port_changes


def test_port_changes_need_a_big_move_and_enough_ships():
    port = lambda iso, now, before: {"iso": iso, "ships": now, "ships_year_ago": before, "tankers": 0, "tankers_year_ago": 0}
    data = {"days": 28, "to": "2026-12-25", "rows": [port("AAA", 40, 100), port("BBB", 95, 100), port("CCC", 1, 4)]}
    isos = {"Fell": "AAA", "Steady": "BBB", "Tiny": "CCC"}
    assert [f["text"].split(":")[0] for f in port_changes(["Fell", "Steady", "Tiny"], isos, data)] == ["Fell"]


def test_ships_named_in_photo_captions_are_not_placed_there(monkeypatch):
    page = ("<item><title>USNI News Fleet and Marine Tracker: Dec. 7, 2026</title><link>https://example.org/a</link><pubDate>Mon, 07 Dec 2026 18:20:03 +0000</pubDate>"
            "<content:encoded><h2>In the Red Sea</h2><figcaption>USS Nimitz (CVN-68) at home</figcaption><p>USS Gonzalez (DDG-66) is here.</p></content:encoded></item>")
    monkeypatch.setattr(military, "get", lambda *a, **k: type("R", (), {"text": page})())
    rows, extra = military.fleet()
    assert [s["name"] for s in rows[0]["ships"]] == ["USS Gonzalez (DDG-66)"] and extra["published"] == "2026-12-07"


def test_one_failed_source_keeps_its_last_real_rows(tmp_path):
    out = tmp_path / "x.json"
    common.collect(out, {"a": (lambda: [1], 0), "b": (lambda: [2], 0)})

    def broken():
        raise ValueError("down")
    common.collect(out, {"a": (broken, 0), "b": (lambda: [3], 0)})
    import json
    data = json.loads(out.read_text())
    assert data["a"]["rows"] == [1] and data["b"]["rows"] == [3]
    with pytest.raises(SystemExit):
        common.collect(out, {"a": (broken, 0)})
