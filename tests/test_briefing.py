"""The briefing's rules, on small made-up cases. Nothing here uses the internet or the AI model."""

import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds import briefing, early
from feeds.press import parse_posts
from feeds.situations import DAY, plain

NOW = datetime(2027, 1, 1, 18, tzinfo=timezone.utc).timestamp()
iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat()
head = lambda title, outlet="A", ago=3600, **more: {"title": title, "url": f"https://x/{outlet}/{title}", "outlet": outlet, "country": "X", "published": iso(NOW - ago), "kept": NOW - ago, **more}


def test_a_sentence_with_a_name_or_number_its_sources_dont_have_is_dropped():
    cited = [head("Trump weighs new strikes on Iran", "BBC")]
    assert briefing.grounded("Trump is weighing strikes on Iranian sites.", cited, "")
    assert briefing.grounded("The United States struck a port.", [head("U.S. struck a port"), head("US strikes")], "")
    assert not briefing.grounded("Trump and Rubio are weighing strikes.", cited, "")
    assert not briefing.grounded("Trump is weighing 40 strikes.", cited, "")


def answer(monkeypatch, draft, checks):
    replies = iter([draft, {"checks": checks}])
    monkeypatch.setattr(briefing, "ask", lambda *a: next(replies))


def test_only_sentences_the_second_check_backs_are_kept(monkeypatch):
    news = [head(t) for t in ("Talks continue in Oman", "Strikes are expected soon")]
    given = briefing.chosen(news)
    n = {h["title"]: i for i, h in enumerate(given, 1)}
    draft = {"yes": [{"sentence": "Talks are continuing.", "sources": [n["Talks continue in Oman"]]}, {"sentence": "A deal is close.", "sources": [n["Talks continue in Oman"]]}],
             "no": [{"sentence": "Strikes are expected.", "sources": [n["Strikes are expected soon"], 99]}], "watch": [{"sentence": "Talks", "sources": [99]}]}
    answer(monkeypatch, draft, [{"sentence": 1, "supported_by": [n["Talks continue in Oman"]]}, {"sentence": 2, "supported_by": []}, {"sentence": 3, "supported_by": [n["Strikes are expected soon"]]}])
    case = briefing.write_cases({"ask": "?"}, news)
    assert [x["text"] for x in case["yes"]] == ["Talks are continuing."] and len(case["no"]) == 1 and "watch" not in case and case["dropped"] == 2


def test_one_side_is_never_shown_alone(monkeypatch):
    news = [head("Talks continue in Oman")]
    answer(monkeypatch, {"yes": [{"sentence": "Talks are continuing.", "sources": [1]}], "no": [{"sentence": "War is certain.", "sources": [1]}], "watch": []}, [{"sentence": 1, "supported_by": [1]}, {"sentence": 2, "supported_by": []}])
    with pytest.raises(ValueError):
        briefing.write_cases({"ask": "?"}, news)


def test_a_question_whose_rules_are_disputed_gives_way_to_one_whose_arent():
    bet = lambda i, traded, disputed=False, days=30: {"id": i, "theme": "", "question": "Will it?", "by": "", "url": "", "ends": NOW + days * DAY, "traded": traded, "settled": None, "disputed": disputed}
    assert briefing.question([bet("1", 900, True), bet("2", 100)], NOW)["market"] == "2"
    assert briefing.question([bet("1", 900, days=2)], NOW) is None  # too close to be worth asking


def test_bets_are_put_in_everyday_words():
    ask = lambda q: plain({"theme": "", "question": q})
    assert ask("US x Cuba effective ceasefire continues through January 15, 2027?") == "Will the ceasefire between the US and Cuba last until 15 January 2027?"
    assert ask("Russia x Ukraine ceasefire by March 31, 2027?") == "Will Russia and Ukraine agree a ceasefire by 31 March 2027?"
    assert ask("Israel withdraws from Lebanon by March 31, 2027?") == "Will Israel withdraw from Lebanon by 31 March 2027?"


def test_subjects_count_outlets_not_headlines():
    news = [head("Talks begin", "A"), head("Talks go on", "A", 1800), head("New talks planned", "B"), head("Cat show opens", "C")]
    found = briefing.themes(news, NOW)
    assert found[0]["latest"][0] == news[1]["url"] and news[1]["url"] not in found[0]["sources"]  # the newest leads, though it isn't its outlet's first
    assert [(t["id"], t["outlets"], t["before"]) for t in found] == [("talks", 2, None)]  # no comparison before Atlas was collecting


def post(text, ago=600):
    return {"text": text, "at": NOW - ago, "by": "someone", "url": "p"}


def test_an_early_post_is_matched_to_the_first_outlet_or_to_none():
    news = [head("Projectile lands near tanker off coast of Oman", "A", 300), head("Projectile lands near tanker off Oman", "B", 100), *[head(f"Filler number {i} about sport", f"F{i}") for i in range(30)]]
    hit, miss = post("An unidentified projectile hit the water near a tanker north of Sohar, Oman"), post("Air defence fire heard over Tehran tonight by several people")
    early.similar([hit, miss], news)
    assert hit["first"]["outlet"] == "A" and hit["outlets"] == 2
    assert miss["first"] is None and miss["outlets"] == 0


def test_a_post_passing_on_a_news_story_says_so():
    assert early.passed_on("BREAKING: Trump has decided, the New York Post reports") == "New York Post"
    assert early.passed_on("Troops seen in Cuba-WSJ") == "Wall Street Journal"
    assert early.passed_on("Explosions heard in the north") is None


def test_an_outlets_posts_use_the_articles_headline_and_skip_reposts():
    card = lambda who, **more: {"post": {"author": {"handle": who}, "record": {"text": "Look at this", "createdAt": iso(NOW - 60), "embed": {"external": {"title": "Ceasefire holds", "uri": "https://r/1"}}}}, **more}
    outlet, now = ("Reuters", "United Kingdom", "private", "bsky:reuters.com"), datetime.fromtimestamp(NOW, timezone.utc)
    assert [i["title"] for i in parse_posts([card("reuters.com"), card("other.com"), card("reuters.com", reason={})], outlet, now)] == ["Ceasefire holds"]
