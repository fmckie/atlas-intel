#!/usr/bin/env python3
"""Headlines from outlets in many countries, grouped into stories.

Each outlet is labelled with its country and who controls it, and stories are ranked by how many
different countries' press cover them. That doesn't remove bias, but it stops one country's media
deciding what matters and lets you see how the same story is told elsewhere.
"""

from __future__ import annotations

import concurrent.futures
import html
import json
import logging
import math
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA

logger = logging.getLogger("atlas_intel.press")
OUT = DATA / "press_live.json"
ALL = DATA / "headlines_live.json"  # every headline, for the situation pages
HEADERS = {"User-Agent": "atlas-intel (+https://github.com/fmckie/atlas-intel)"}

# name, country, control, feed. "exile" means run by journalists working from outside the country.
OUTLETS = [
    ("BBC", "United Kingdom", "public", "http://feeds.bbci.co.uk/news/world/rss.xml"),
    ("The Guardian", "United Kingdom", "private", "https://www.theguardian.com/world/rss"),
    ("New York Times", "United States", "private", "https://rss.nytimes.com/services/xml/rss/nyt/World.xml"),
    ("Fox News", "United States", "private", "https://moxie.foxnews.com/google-publisher/world.xml"),
    ("NPR", "United States", "public", "https://feeds.npr.org/1004/rss.xml"),
    ("France 24", "France", "public", "https://www.france24.com/en/rss"),
    ("Deutsche Welle", "Germany", "public", "https://rss.dw.com/rdf/rss-en-world"),
    ("Al Jazeera", "Qatar", "state-funded", "https://www.aljazeera.com/xml/rss/all.xml"),
    ("CGTN", "China", "state", "https://www.cgtn.com/subscribe/rss/section/world.xml"),
    ("South China Morning Post", "Hong Kong", "private", "https://www.scmp.com/rss/91/feed"),
    ("TASS", "Russia", "state", "https://tass.com/rss/v2.xml"),
    ("Meduza", "Russia", "exile", "https://meduza.io/rss/en/all"),
    ("Kyiv Independent", "Ukraine", "private", "https://kyivindependent.com/news-archive/rss/"),
    ("Tehran Times", "Iran", "state", "https://www.tehrantimes.com/rss"),
    ("Mehr News", "Iran", "state", "https://en.mehrnews.com/rss"),
    ("Iran International", "Iran", "exile", "https://www.iranintl.com/en/feed"),
    ("Haaretz", "Israel", "private", "https://www.haaretz.com/srv/haaretz-latest-headlines"),
    ("Jerusalem Post", "Israel", "private", "https://www.jpost.com/rss/rssfeedsfrontpage.aspx"),
    ("Anadolu", "Turkey", "state", "https://www.aa.com.tr/en/rss/default?cat=world"),
    ("The Hindu", "India", "private", "https://www.thehindu.com/news/international/feeder/default.rss"),
    ("Dawn", "Pakistan", "private", "https://www.dawn.com/feeds/home"),
    ("Yonhap", "South Korea", "public", "https://en.yna.co.kr/RSS/news.xml"),
    ("Japan Times", "Japan", "private", "https://www.japantimes.co.jp/feed/"),
    ("CNA", "Singapore", "state-funded", "https://www.channelnewsasia.com/api/v1/rss-outbound-feed?_format=xml&category=6311"),
    ("ABC News", "Australia", "public", "https://www.abc.net.au/news/feed/2942460/rss.xml"),
    ("El País", "Spain", "private", "https://feeds.elpais.com/mrss-s/pages/ep/site/english.elpais.com/portada"),
    ("Premium Times", "Nigeria", "private", "https://www.premiumtimesng.com/feed"),
    ("Daily Maverick", "South Africa", "private", "https://www.dailymaverick.co.za/dmrss/"),
    ("AllAfrica", "Pan-African", "private", "https://allafrica.com/tools/headlines/rdf/latest/headlines.rdf"),
    ("MercoPress", "Uruguay", "private", "https://en.mercopress.com/rss/"),
    ("Middle East Eye", "United Kingdom", "private", "https://www.middleeasteye.net/rss"),
    ("New York Post", "United States", "private", "https://nypost.com/world-news/feed/"),
    ("Axios", "United States", "private", "https://api.axios.com/feed/"),
    ("CBS News", "United States", "private", "https://www.cbsnews.com/latest/rss/world"),
    ("Washington Post", "United States", "private", "https://feeds.washingtonpost.com/rss/world"),
    ("Financial Times", "United Kingdom", "private", "https://www.ft.com/world?format=rss"),
    ("The Independent", "United Kingdom", "private", "https://www.independent.co.uk/news/world/rss"),
    # These have no open feed of their own, but post their headlines on Bluesky, whose public posts anyone can read
    ("Reuters", "United Kingdom", "private", "bsky:reuters.com"),
    ("Associated Press", "United States", "private", "bsky:apnews.com"),
    ("Times of Israel", "Israel", "private", "bsky:timesofisrael.com"),
]
POSTS = "https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed"
STOP = set("""a about after again against all also amid an and any are as at be been before being but by can could day days
did do does down during first for from had has have he her his how if in into is it its just last latest live may more most
new news no not now of off on one or our out over people said say says she should since so some still than that the their
them then there these they this to today two three under until up update updates us was we week were what when where which
while who why will with would year years you your report reports video watch world top key amid""".split())
MAX_AGE = timedelta(hours=36)
SAME_STORY = 0.30  # how alike two headlines must be to count as one story


def words(text: str) -> list[str]:
    found = re.findall(r"[a-z][a-z'’-]{2,}", text.lower())
    return [re.sub(r"(['’]s|s)$", "", w) for w in found if w not in STOP]


def parse(content: bytes, outlet: tuple[str, str, str, str], now: datetime) -> list[dict[str, Any]]:
    """Read RSS, RDF or Atom. Items with no readable date are skipped, never treated as new."""
    name, country, control, _ = outlet
    items = []
    for el in ET.fromstring(content).iter():
        if el.tag.rsplit("}", 1)[-1] not in ("item", "entry"):
            continue
        f: dict[str, str] = {}
        for child in el:
            tag = child.tag.rsplit("}", 1)[-1]
            f.setdefault(tag, (child.text or child.get("href") or "").strip())
        stamp = f.get("pubDate") or f.get("date") or f.get("published") or f.get("updated") or ""
        try:
            when = parsedate_to_datetime(stamp) if "," in stamp[:5] else datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        except (ValueError, TypeError):
            continue
        when = when if when.tzinfo else when.replace(tzinfo=timezone.utc)
        title = html.unescape(re.sub(r"<[^>]+>", "", f.get("title", ""))).strip()
        link = f.get("link", "")
        if not title or not link.startswith("http") or not timedelta(hours=-1) < now - when < MAX_AGE:
            continue
        text = html.unescape(re.sub(r"<[^>]+>", " ", f.get("description") or f.get("summary") or ""))
        items.append({"title": title, "summary": re.sub(r"\s+", " ", text)[:240].strip(), "url": link, "outlet": name,
                      "country": country, "control": control, "published": when.astimezone(timezone.utc).isoformat()})
    return items


def parse_posts(feed: list[dict[str, Any]], outlet: tuple[str, str, str, str], now: datetime) -> list[dict[str, Any]]:
    """An outlet's own posts that link to one of its articles. The article's headline is used, not the post's wording."""
    name, country, control, source = outlet
    items = []
    for row in feed:
        post = row["post"]
        card = (post["record"].get("embed") or {}).get("external") or {}
        if "reason" in row or post["author"]["handle"] != source[5:] or not card.get("title") or not card.get("uri", "").startswith("http"):
            continue
        when = datetime.fromisoformat(post["record"]["createdAt"].replace("Z", "+00:00"))
        if timedelta(hours=-1) < now - when < MAX_AGE:
            items.append({"title": html.unescape(card["title"]).strip(), "summary": re.sub(r"\s+", " ", card.get("description") or "")[:240].strip(), "url": card["uri"], "outlet": name,
                          "country": country, "control": control, "published": when.astimezone(timezone.utc).isoformat()})
    return list({i["url"]: i for i in items}.values())


def group(items: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Put headlines about the same event together, using the words they share. Rare words count for more."""
    bags = [Counter(words(i["title"]) * 2 + words(i["summary"])) for i in items]
    seen = Counter(w for b in bags for w in b)
    vectors = []
    for bag in bags:
        v = {w: (1 + math.log(c)) * math.log(len(items) / seen[w]) for w, c in bag.items() if seen[w] > 1}
        size = math.sqrt(sum(x * x for x in v.values())) or 1
        vectors.append({w: x / size for w, x in v.items()})
    alike = lambda a, b: sum(x * b.get(w, 0) for w, x in a.items())
    groups: list[list[int]] = []
    for i, v in enumerate(vectors):
        # Average over the whole group, so one loosely related headline can't chain two stories together
        scores = [(sum(alike(v, vectors[j]) for j in g) / len(g), n) for n, g in enumerate(groups)]
        best = max(scores, default=(0, -1))
        if best[0] >= SAME_STORY:
            groups[best[1]].append(i)
        else:
            groups.append([i])
    # Early headlines can start two groups for one story, so join groups that are alike on average
    merged: list[list[int]] = []
    for g in sorted(groups, key=len, reverse=True):
        for m in merged:
            if sum(alike(vectors[a], vectors[b]) for a in g for b in m) / (len(g) * len(m)) >= SAME_STORY * 0.75:
                m.extend(g)
                break
        else:
            merged.append(list(g))
    # Then drop any headline that doesn't belong with the rest
    clean = []
    for g in merged:
        near = {i: sum(alike(vectors[i], vectors[j]) for j in g if j != i) / max(len(g) - 1, 1) for i in g}
        clean.append([i for i in g if len(g) < 3 or near[i] >= SAME_STORY * 0.75])
    return [[items[i] for i in g] for g in clean if g]


def rank(groups: list[list[dict[str, Any]]]) -> list[dict[str, Any]]:
    stories = []
    for g in groups:
        g.sort(key=lambda i: i["published"], reverse=True)
        firsts = list({i["outlet"]: i for i in reversed(g)}.values())  # one headline per outlet
        countries = sorted({i["country"] for i in g})
        if len(countries) < 2:
            continue
        common = Counter(w for i in g for w in set(words(i["title"])))
        lead = max(firsts, key=lambda i: sum(common[w] for w in set(words(i["title"]))) / (len(words(i["title"])) or 1) ** 0.5)
        stories.append({"title": lead["title"], "countries": countries, "outlets": len(firsts), "latest": g[0]["published"],
                        "terms": [w for w, _ in common.most_common(8)], "reports": firsts})
    return sorted(stories, key=lambda s: (len(s["countries"]), s["outlets"], s["latest"]), reverse=True)


def main() -> None:
    now = datetime.now(timezone.utc)

    def fetch(outlet: tuple[str, str, str, str]) -> tuple[str, list[dict[str, Any]] | None]:
        try:
            if outlet[3].startswith("bsky:"):
                r = requests.get(POSTS, params={"actor": outlet[3][5:], "limit": 100, "filter": "posts_no_replies"}, headers=HEADERS, timeout=25)
                r.raise_for_status()
                return outlet[0], parse_posts(r.json()["feed"], outlet, now)
            r = requests.get(outlet[3], headers=HEADERS, timeout=25)
            r.raise_for_status()
            return outlet[0], parse(r.content, outlet, now)
        except (requests.RequestException, ET.ParseError, KeyError, ValueError) as exc:
            logger.warning("%s: %s", outlet[0], type(exc).__name__)
            return outlet[0], None

    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        results = dict(pool.map(fetch, OUTLETS))
    items = [i for rows in results.values() for i in rows or []]
    if not items:
        raise SystemExit("No outlet answered: keeping the last real data")
    stories = rank(group(items))
    OUT.write_text(json.dumps({"generated_at": now.isoformat(), "headlines": len(items), "times": [i["published"] for i in items], "stories": stories[:60],
                               "outlets": {n: (len(r) if r is not None else None) for n, r in results.items()}}, ensure_ascii=False))
    ALL.write_text(json.dumps({"generated_at": now.isoformat(), "rows": [{k: i[k] for k in ("title", "url", "outlet", "country", "control", "published")} for i in items]}, ensure_ascii=False), encoding="utf-8")
    print(f"{len(items)} headlines, {len(stories)} stories covered in two or more countries")
    print("no usable headlines from:", [n for n, r in results.items() if not r])


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    main()
