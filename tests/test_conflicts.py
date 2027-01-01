"""The conflict list, disputes, scores, photos and traffic, on small made-up cases. Nothing here uses the internet."""

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds import photos, score, traffic
from feeds.conflicts import KNOWN, about, pick_bets, press, reasons
from feeds.situations import DAY, being_argued, disputes, with_now

NOW = datetime(2027, 1, 1, 18, tzinfo=timezone.utc).timestamp()
iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()


def market(i, question="Will it happen?", status=None, event="e", volume=50_000, days=40, **more):
    return {"id": i, "question": question, "event": event, "umaResolutionStatus": status, "volume": volume, "endDate": iso(NOW + days * DAY), "closed": False, "busy": 1, "outcomePrices": '["0.3", "0.7"]', **more}


def test_a_place_is_followed_for_any_one_of_three_reasons():
    assert reasons(4, 3, 0, 0) == ["news"]
    assert reasons(0, 0, 100, 0) == ["deadly"]  # even when nobody is writing about it
    assert reasons(0, 0, 0, 10_000) == ["bets"]
    assert reasons(9, 2, 99, 9_999) == []  # nine outlets in two places isn't enough


def test_headlines_have_to_be_about_the_fighting():
    ukraine = next(k for k in KNOWN if k["id"] == "ukraine")["news"]
    assert about("Ukraine says drones struck a port overnight", ukraine)
    assert not about("Ukraine wins song contest", ukraine)
    assert not about("Avalanche kills four in Ukraine", ukraine)


def test_a_headline_is_counted_once_however_often_it_is_seen():
    h = {"title": "Drones struck Kyiv", "url": "u", "outlet": "A", "country": "X", "control": "", "published": iso(NOW - 3600)}
    kept, blocks = press([h], "kyiv", {}, NOW)
    again, same = press([h], "kyiv", {"headlines": kept, "blocks": blocks}, NOW + 60)
    assert len(again) == 1 and same == blocks and sum(n for _, n in same) == 1


def test_a_bet_already_on_the_page_stays_there():
    bets = [market("1", volume=6_000), market("2", volume=90_000)]
    assert [b["id"] for b in pick_bets(bets, "happen", [], NOW)] == ["2"]
    assert [b["id"] for b in pick_bets(bets, "happen", [{"id": "1"}], NOW)] == ["1"]


def test_the_price_right_now_ends_the_line():
    assert with_now([[NOW - 1800, 74.0]], market("1"), NOW) == [[NOW - 1800, 74.0], [round(NOW), 30.0]]
    assert with_now([[NOW - 1800, 74.0]], market("1", closed=True), NOW) == [[NOW - 1800, 74.0]]


def test_a_dispute_is_timed_from_when_it_was_first_seen_and_then_ends():
    argued, calm = [market("1", status="disputed")], [market("1")]
    first = disputes(argued, "happen", [], NOW)
    assert first[0]["early"] and being_argued(first)[0]["id"] == "disputed"
    later = disputes(argued, "happen", first, NOW + DAY)
    assert later[0]["from"] == NOW and later[0]["to"] is None
    over = disputes(calm, "happen", later, NOW + 2 * DAY)
    assert over[0]["to"] == NOW + 2 * DAY and being_argued(over) == []


def test_both_sides_are_scored_the_same_way():
    assert score.penalty(100, True) == 0 and score.penalty(100, False) == 100 and score.penalty(50, True) == 25
    g = {"market": "1", "question": "?", "url": "", "at": 1, "ends": 2, "mine": 80, "odds": 60, "happened": True, "settled": 3}
    s = score.summary([g, {**g, "market": "2", "happened": None}, {**g, "market": "3", "happened": "void"}])
    assert (s["my_average"], s["market_average"], s["closer"], len(s["open"]), s["void"]) == (4.0, 16.0, 1, 1, 1)


def test_a_question_in_dispute_isnt_settled_yet():
    done = {"closed": True, "outcomePrices": '["1", "0"]'}
    assert score.result({**done, "umaResolutionStatus": "disputed"}) is None
    assert score.result({**done, "umaResolutionStatus": "resolved"}) is True
    assert score.result({**done, "outcomePrices": '["0.5", "0.5"]', "umaResolutionStatus": "resolved"}) == "void"


def test_a_saved_guess_cant_be_changed_and_a_damaged_file_is_never_overwritten(tmp_path, monkeypatch):
    monkeypatch.setattr(score, "OUT", tmp_path / "guesses.json")
    monkeypatch.setattr(score, "get", lambda *a, **k: type("R", (), {"json": lambda self: market("7", slug="s")})())
    saved = score.add("7", 64)
    assert saved["odds"] == 30.0 and saved["url"].endswith("/market/s")
    with pytest.raises(ValueError):
        score.add("7", 10)
    with pytest.raises(ValueError):
        score.add("8", 100)
    assert [g["mine"] for g in score.load()] == [64]
    score.OUT.write_text("{broken")
    with pytest.raises(json.JSONDecodeError):
        score.add("9", 50)
    assert score.OUT.read_text() == "{broken"


def test_a_typical_photo_is_never_passed_off_as_the_real_one(monkeypatch):
    monkeypatch.setattr(photos, "commons_file", lambda name, shows, exact: {"shows": shows, "exact": exact})
    monkeypatch.setattr(photos, "wikidata_photo", lambda *a: None)
    assert photos.satellite("44713", "STARLINK-1007")["exact"] is False
    assert photos.satellite("1", "UNHEARD OF 1") is None


def test_a_bus_is_placed_between_the_stop_it_left_and_the_next():
    ms = lambda s: (NOW + s) * 1000
    row = lambda stop, lng, due: [1, stop, 51.5, lng, "12", "Dulwich", "v1", "AB12", ms(due)]
    first = traffic.read_buses([row("A", -0.10, 20), row("B", -0.11, 90)], [], [], NOW)
    assert [(b["from"], b["to"]) for b in first] == [("A", "B")]
    # A has gone from the feed, because the bus has left it. It's still shown on its way to B, now running later
    moving = traffic.read_buses([row("B", -0.11, 120)], first, [], NOW + 30)
    assert [(b["from"], b["to"], b["end"]) for b in moving] == [("A", "B", NOW + 120)]
