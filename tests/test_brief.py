"""The brief's rules, on small made-up cases."""

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.brief import build, patterns, places, topic
from feeds.keep_fresh import due, fetched_at
from feeds.press import group, parse, rank

NOW = datetime(2026, 12, 30, 20, tzinfo=timezone.utc)
OUTLET = ("Test", "Nowhere", "private", "")
item = lambda title, outlet, country: {"title": title, "summary": "", "url": "https://x.test", "outlet": outlet, "country": country, "control": "private", "published": NOW.isoformat()}


def test_old_or_undated_headlines_never_count_as_new():
    feed = "<rss><channel>{}</channel></rss>".format("".join(f"<item><title>{t}</title><link>https://x.test</link>{d}</item>" for t, d in (
        ("Fresh", "<pubDate>Wed, 30 Dec 2026 18:00:00 GMT</pubDate>"), ("From 2018", "<pubDate>2018-01-24</pubDate>"), ("No date", ""))))
    assert [i["title"] for i in parse(feed.encode(), OUTLET, NOW)] == ["Fresh"]


def test_stories_rank_by_countries_not_by_number_of_outlets():
    items = [item("Volcano erupts near Naples airport", f"A{n}", "Italy") for n in range(4)] + [item("Peru signs copper export deal", "B", "Peru"), item("Peru copper export deal signed", "C", "Chile")]
    items += [item(f"Unrelated filler number{n} topic{n}", f"F{n}", "Fiji") for n in range(6)]
    assert [s["countries"] for s in rank(group(items))] == [["Chile", "Peru"]]


def test_places_and_topics():
    names = patterns(["Sudan", "South Sudan", "Russia"])
    assert places(["Moscow says talks will resume"], names) == ["Russia"]
    assert "Sudan" not in places(["South Sudan holds election"], names)
    assert topic(["Actor wins award", "Film star honoured"]) is None


def test_figures_are_only_attached_to_a_storys_own_countries():
    press = {"headlines": 2, "outlets": {"A": 1}, "generated_at": NOW.isoformat(), "stories": [
        {"title": "Yemen airstrike kills dozens", "countries": ["A", "B"], "outlets": 2, "terms": ["yemen", "airstrike"], "reports": [{"title": "Yemen airstrike kills dozens", "outlet": "A"}]}]}
    world = {"forecasts": {"fetched": "", "rows": [{"country": c, "iso": c[:3].upper(), "deaths": 100, "before": 50} for c in ("Yemen", "Mali")]}}
    route = lambda name: {"name": name, "status": "still_low", "ships_week": 5, "ships_year_ago": 50, "as_of": "2026-12-27", "lat": 0, "lon": 0}
    story = build(press, world, [route("Bab el-Mandeb Strait"), route("Panama Canal")], None, NOW)["stories"][0]
    assert [m["text"].split(":")[0] for m in story["measured"]] == ["Bab el-Mandeb Strait"]
    assert len(story["ahead"]) == 1 and story["ahead"][0]["text"].startswith("Yemen")
    assert story["new"] is None  # nothing to compare with yet, so it makes no claim


def test_a_failing_feed_is_not_retried_too_fast():
    assert due(age=9999, every=300, since_try=301) and not due(age=9999, every=300, since_try=60)


def test_data_age_comes_from_the_data_not_the_file(tmp_path):
    old = tmp_path / "old.json"
    old.write_text('{"generated_at": "2026-01-01T00:00:00Z"}')  # written just now, but fetched long ago
    assert fetched_at(old) == datetime(2026, 1, 1, tzinfo=timezone.utc).timestamp()
    assert fetched_at(tmp_path / "missing.json") == 0
