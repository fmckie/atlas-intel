"""A wrong reason is worse than none, so the rules for reading a headline are strict."""

import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.stock import fit, verdict
from feeds.tv import read_page
from feeds.why import ASSETS, heating, honest, read, read_storage, reasons, sentence

OIL, GOLD = ASSETS["oil"][4], ASSETS["gold"][4]
NOW = datetime(2026, 12, 30, 23, tzinfo=timezone.utc)


def test_real_headlines_are_read_correctly():
    assert read("Oil posts five-day losing streak after biggest U.S. inventory build since August", OIL) == {"way": -1, "cause": "rising US stockpiles", "against": None}
    assert read("Oil Prices Slip as Massive U.S. Crude Build Overshadows Houthi Attacks", OIL) == {"way": -1, "cause": "rising US stockpiles", "against": "attacks and the threat of war"}
    assert read("Gold holds losses after Fed minutes show more interest rate hikes likely", GOLD)["cause"] == "expectations of higher interest rates"


def test_headlines_that_only_mention_a_price_are_ignored():
    assert read("Western oil firms’ profits likely to top $200bn this year amid Iran war", OIL) is None
    assert read("How Trump is wielding Venezuela's oil to push for regime change in Cuba", OIL) is None


def test_a_reason_must_match_the_way_the_price_really_went():
    h = [{"title": "Oil jumps as tanker attacks spread", "url": "u", "by": "A", "at": NOW.isoformat()}]
    assert reasons(h, "oil", -1, NOW)[0] == []
    assert reasons(h, "oil", 1, NOW)[0][0]["cause"] == "attacks and the threat of war"


def test_it_says_so_when_it_does_not_know():
    assert "None of the headlines" in sentence("Copper", 0.2, 4.0, 1.5, [])
    assert "barely moved" in sentence("Copper", 0.2, 0.4, 1.5, [])


def test_a_change_of_contract_is_not_reported_as_a_fall():
    day, week, note = honest({"day": -5.6, "week": -10.1}, {"day": -1.9, "week": -4.0})
    assert (day, week) == (-1.9, -4.0) and "new monthly contract" in note
    assert honest({"day": -1.0, "week": -4.0}, {"day": -1.2, "week": -3.8})[2] is None


def test_effects_are_separated():
    market, oil = [1, -2, 3, 0, 2, -1, 4], [2, 1, -1, 3, 0, -2, 1]
    got = fit([0.5 * m + 0.3 * o for m, o in zip(market, oil)], [market, oil])
    assert [round(g, 6) for g in got] == [0.5, 0.3]


def test_only_streams_that_are_live_and_allowed_are_shown():
    page = '<link rel="canonical" href="https://www.youtube.com/watch?v=abcdefghijk"><meta name="title" content="News &amp; more">"isLive":true,"playableInEmbed":true'
    assert read_page(page) == {"video": "abcdefghijk", "title": "News & more"}
    assert read_page(page.replace('"isLive":true', "")) is None
    assert read_page(page.replace('InEmbed":true', 'InEmbed":false')) is None


def test_war_is_never_given_as_a_reason_oil_fell():
    h = [{"title": "Oil prices fall as Hormuz risks clash with 2027 supply surplus outlook", "url": "u", "by": "A", "at": NOW.isoformat()}]
    pro, con = reasons(h, "oil", -1, NOW)
    assert "attacks and the threat of war" not in [r["cause"] for r in pro] and con[0]["cause"] == "attacks and the threat of war"


def test_gas_storage_is_read_from_the_official_file():
    text = "Total (12/18/26): 3,655 Bcf \nNet change: -101 Bcf \n% change from 5-year avg: 6.6 %"
    got = read_storage(text)
    assert "6.6% above" in got["text"] and "falling by 101" in got["text"] and got["date"] == "2026-12-18"
    assert read_storage("the page has changed") is None


def test_forecasts_companies_and_lookalike_words_are_not_reasons():
    copper = ASSETS["copper"][4]
    assert read("Copper Price Likely To Rise As A Fresh Outage Trims Supply", copper) is None
    assert read("Lion Copper Shares Plunge as Exploration Uncertainty and Financing Risks Weigh", copper) is None
    assert read("Copper rises as strike at Chile mine enters second week", copper)["cause"] == "a strike by workers"
    assert read("U.S. Natural Gas Sinks as Weather Outlook Hits Expected Demand", ASSETS["gas_us"][4]) == {"way": -1, "cause": "the weather", "against": None}


def test_weather_is_only_offered_when_it_fits_the_move():
    mild = heating({"place": "the northern US", "ahead": 6.0, "usual": 1.0, "date": "2026-12-30"})
    assert "5.0°C warmer" in mild["text"] and mild["push"] == -1
    assert "the weather fits" in sentence("US natural gas", -1, -12.8, 3, [], [mild])
    assert "the weather fits" not in sentence("US natural gas", 1, 12.8, 3, [], [mild])
    assert heating({"place": "Europe", "ahead": 24.0, "usual": 20.0, "date": "2026-07-01"})["push"] == 0


def test_a_big_pull_that_was_mostly_cancelled_is_not_called_the_explanation():
    part = lambda name, moved, share: {"name": name, "moved": moved, "share": share, "points": False}
    said = verdict("Sasol", -1.5, [part("the S&P 500", 0.2, 0.1), part("oil", -9.0, -6.6)], 5.0, None)
    assert "Most of that" not in said and "pulled it down about 6.6%" in said and "something else worked in its favour" in said
    assert "Most of that is what you’d expect from oil falling" in verdict("A", -5.0, [part("oil", -9.0, -4.0)], -1.0, None)
    exxon = verdict("Exxon", 2.0, [part("the S&P 500", 0.2, 0.0), part("oil", -9.0, -3.8)], 5.8, {"name": "energy companies", "week": 2.0})
    assert "despite oil falling" in exxon and "Other energy companies rose too" in exxon
