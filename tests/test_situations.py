"""The situation page's rules, on small made-up cases."""

import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.brief import port_changes
from feeds.hormuz import count_days, read_attacks, sentence, undercounted
from feeds.keep_fresh import ALWAYS, BRIEF_NEEDS, JOBS, wanted
from feeds.situations import about, bets_and_oil, choose, settled_or_not, sharpest

H, NOW = 3600, datetime(2027, 1, 1, 18, tzinfo=timezone.utc).timestamp()
iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()
flat = lambda start, end, v: [[t, v] for t in range(int(start), int(end) + 1, H)]


def bet(history, settled=None, theme="us_iran", disputed=False):
    return {"theme": theme, "label": "US and Iran ceasefire holds", "question": "?", "by": "8 January", "url": "", "history": history, "settled": settled, "disputed": disputed}


def test_a_sudden_fall_is_timed_to_the_hour_it_happened():
    line = [[0, 64], [H, 62], [2 * H, 60], [3 * H, 17]]
    assert sharpest(line, 0) == (2 * H, 3 * H, 60, 17)  # not blurred by the slow slide before it
    assert sharpest(flat(0, 5 * H, 50), 0) is None


def test_odds_that_fall_before_oil_moves():
    t = NOW - 40 * H
    odds = flat(t - 9 * H, t, 60) + flat(t + H, NOW - 2 * H, 20)
    price = flat(t - 9 * H, t + H, 85.0) + flat(t + 2 * H, NOW - 2 * H, 89.0)
    (found,) = bets_and_oil([bet(odds)], price, NOW)
    assert found["id"] == "oil-late" and "fell from 60% to 20%" in found["text"] and "rose 4.7%" in found["text"]
    moved_together = flat(t - 9 * H, t, 85.0) + flat(t + H, NOW - 2 * H, 89.0)
    assert bets_and_oil([bet(odds)], moved_together, NOW) == []


def test_a_fall_over_a_bets_rules_is_never_read_as_a_warning_about_oil():
    t = NOW - 40 * H
    odds = flat(t - 9 * H, t, 60) + flat(t + H, NOW - 10 * H, 20)
    price = flat(t - 9 * H, t + H, 85.0) + flat(t + 2 * H, NOW - 2 * H, 89.0)
    contested = bet(odds, {"at": NOW - 5 * H, "yes": False}, disputed=True)
    calm = bet(flat(t - 9 * H, NOW, 60), theme="israel_iran")
    assert [f["id"] for f in bets_and_oil([contested, calm], price, NOW)] == ["alone"]
    both_fell = bet(flat(t - 9 * H, t, 60) + flat(t + H, NOW, 20), theme="israel_iran")
    assert "alone" not in [f["id"] for f in bets_and_oil([contested, both_fell], price, NOW)]


def test_a_fall_while_oil_is_shut_never_claims_what_oil_did():
    odds = flat(NOW - 30 * H, NOW - 2 * H, 60) + [[NOW - H, 30], [NOW, 30]]
    (found,) = bets_and_oil([bet(odds)], flat(NOW - 60 * H, NOW - 20 * H, 90.0), NOW)
    assert found["id"] == "oil-shut" and "fallen from 60% to 30%" in found["text"]
    recovered = flat(NOW - 30 * H, NOW - 10 * H, 60) + [[NOW - 9 * H, 20], [NOW, 58]]
    assert bets_and_oil([bet(recovered)], flat(NOW - 60 * H, NOW - 20 * H, 90.0), NOW) == []


def test_a_settled_bet_is_only_doubted_by_several_outlets():
    b = bet(flat(NOW - 50 * H, NOW - 20 * H, 50), {"at": NOW - 20 * H, "yes": False})
    say = lambda outlet, title, t=NOW - H: {"outlet": outlet, "title": title, "published": iso(t), "url": outlet}
    three = [say(o, "Trump weighs new strikes on Iran") for o in "ABC"]
    assert settled_or_not([b], three, NOW)["id"] == "settled"
    assert settled_or_not([b], [say("A", "Trump weighs new strikes on Iran")] * 5, NOW) is None  # one outlet, five times
    assert settled_or_not([b], [say(o, "US strikes hit Iran") for o in "ABC"], NOW) is None
    assert settled_or_not([b], [say(o, "Trump weighs new strikes on Iran", NOW - 30 * H) for o in "ABC"], NOW) is None  # from before


def test_the_bet_with_the_same_date_as_one_that_ended_early_is_followed():
    m = lambda i, end, traded, closed=None: {"id": i, "endDate": iso(NOW + end * 24 * H), "volume": traded, "closed": bool(closed), "closedTime": iso(closed) if closed else None}
    pick, ended = choose([m("old", 7, 800_000, NOW - 20 * H), m("same", 7, 15_000), m("busy", 6, 90_000), m("thin", 7, 50)], NOW)
    assert (pick["id"], ended["id"]) == ("same", "old")


def test_only_headlines_about_the_conflict_are_kept():
    rows = [{"url": t, "title": t, "published": iso(NOW - H)} for t in ("What's in Tehran art galleries", "Iran warns of new attack", "Houthis shell Taiz")]
    assert [r["title"] for r in about(rows, [], NOW)] == ["Iran warns of new attack"]


def test_ships_that_carry_goods_are_counted_and_today_is_left_out():
    row = lambda day, kind, n, way="inbound": {"day": day, "direction": way, "ship_category": kind, "count": n}
    rows = [row("2026-12-31", "Crude Oil Tanker", 4), row("2026-12-31", "Bulk Carrier", 3, "outbound"), row("2026-12-31", "Tug", 9), row("2026-12-31", "Crude Oil Tanker", 50, "in_strait"), row("2027-01-01", "Cargo", 5)]
    assert count_days(rows, "2027-01-01") == [["2026-12-31", 7, 4, 4]]


def test_an_attack_filed_twice_counts_once():
    table = {"t": {"c": ["id", "type", "lat", "lon", "ts", "vessel_type", "place", "text"], "k": [0, 1, 5, 6, 7], "r": [[0, 2, 25.1, 56.4, 100, 3, 4, 5], [1, 2, 25.1, 56.4, 100, 3, 4, 5], [0, 2, 17.2, 42.3, 100, 3, 4, 5]]},
             "s": ["A", "B", "Attack", "Tanker", "Gulf of Oman", "UKMTO has received a report of an incident 9NM north of Sohar. Hit. Vessels are advised to transit with caution."]}
    (only,) = read_attacks(table, 0)  # the third is in the Red Sea
    assert only["text"] == "9 nautical miles north of Sohar. Hit."
    table["t"]["r"] = [[0, 2, 25.1, 56.4, 100, 3, 4, 5], [1, 2, 25.1, 56.4, 1100, 3, 4, 5], [1, 2, 25.1, 56.4, 99_000, 3, 4, 5], [1, 2, 25.3, 56.4, 1100, 3, 4, 5]]
    assert len(read_attacks(table, 0)) == 3  # filed again 17 minutes later, then a later attack, then one elsewhere


def test_the_verified_count_replaces_one_that_misses_most_ships():
    route = {"ships_week": 2.4, "ships_year_ago": 60, "verified": {"day": 25.1, "below": 80}}
    assert undercounted(route) and "at least 25 ships a day" in sentence(route)
    assert not undercounted({"ships_week": 20, "verified": {"day": 25.1}}) and not undercounted(None)
    ports = {"to": "", "days": 28, "rows": [{"iso": "SAU", "ships": 20, "ships_year_ago": 80, "tankers": 0, "tankers_year_ago": 0}]}
    assert port_changes(["Saudi Arabia"], {"Saudi Arabia": "SAU"}, ports) and not port_changes(["Saudi Arabia"], {"Saudi Arabia": "SAU"}, ports, hidden=True)


def test_in_the_background_only_what_is_needed_runs_until_someone_looks():
    assert BRIEF_NEEDS <= ALWAYS <= set(JOBS)
    assert wanted("situations", True, 1e9) and not wanted("flight_tracker", True, 1e9)
    assert wanted("flight_tracker", True, 10) and wanted("flight_tracker", False, 1e9)


def test_a_new_bets_starting_price_isnt_a_move():
    from feeds.situations import once_trading
    line = [[NOW, 50.0], [NOW + 1 * H, 20.0], [NOW + 4 * H, 6.0], [NOW + 5 * H, 7.0]]
    assert once_trading(line) == line[2:] and once_trading(line[:2]) == line[:2]
