#!/usr/bin/env python3
"""Early posts: what people who watch conflicts are saying before, or just after, an outlet reports it.

Only named accounts are read, each labelled with what it is. Nothing here is treated as confirmed. Atlas looks for an
outlet with a similar headline and says which came first, or that it hasn't found one. Similar means they share several
unusual words, which doesn't prove that they're about the same thing, or that either is right.

The posts are public ones on Bluesky, and President Trump's own on Truth Social, from a public archive. X charges for
each post read and bans collecting them any other way. Telegram bans collecting them too.
"""

from __future__ import annotations

import html
import json
import logging
import math
import re
import sys
import time
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.common import DATA, get, save
from feeds.press import POSTS, words

OUT = DATA / "early_live.json"
KEEP = 72 * 3600
SHARED = 3  # words a headline must share with the post
COVERED, ALIKE = 0.5, 0.25  # how much of the headline those words make up, and how close the two are overall. Rare words count for more
NAMES = {"Bloomberg", "Reuters", "Axios", "CNN", "Politico", "Kan News", "Channel 12", "Channel 14", "Wall Street Journal", "Fox News", "CBS News", "NBC News", "ABC News", "Associated Press", "New York Post", "New York Times", "Washington Post", "Financial Times", "Times of Israel", "Jerusalem Post", "Sky News", "Tasnim", "Fars", "IRNA", "Al Jazeera", "BBC"}
SHORT = {"WSJ": "Wall Street Journal", "NYT": "New York Times", "NYP": "New York Post", "AP": "Associated Press", "FT": "Financial Times"}
ADVERT = r"^RT @|\bdiscord\b|subscribe|follow (?:us|the latest)|donat|patreon|giveaway"
BEFORE, AFTER = 12 * 3600, 24 * 3600  # a headline this long before or after a post can be about the same thing
logger = logging.getLogger("atlas_intel.early")

# account: name, and what it is
ACCOUNTS = {
    "faytuksnetwork.bsky.social": ("Faytuks Network", "Independent news watchers"),
    "noelreports.com": ("NOELREPORTS", "Independent, follows the war in Ukraine"),
    "warmonitor.net": ("The War Monitor", "Independent news watcher"),
    "osint-mirrors.bsky.social": ("OSINT Mirrors", "Copies posts by conflict watchers on X"),
    "geoconfirmed.org": ("GeoConfirmed", "Volunteers who work out where footage was filmed"),
    "netblocks.org": ("NetBlocks", "Measures internet shutdowns"),
    "bellingcat.com": ("Bellingcat", "Investigative journalists"),
}
TRUTH = "https://www.trumpstruth.org/feed"


def tidy(text: str) -> str:
    text = re.sub(r"https?://\S+|\b(?:x|twitter)\.com/\S+", "", html.unescape(re.sub(r"<[^>]+>", " ", text)))
    return re.sub(r"\s+", " ", re.sub(r"[\U0001F1E6-\U0001F1FF\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F\u200D]", "", text)).strip(" -–—|•")


def shorten(text: str, most: int = 280) -> str:
    return text if len(text) <= most else text[:most].rsplit(" ", 1)[0] + "…"


def passed_on(text: str) -> str | None:
    """The outlet a post says it got this from, so a copy of a news story isn't mistaken for a new one."""
    found = [(m.start(), SHORT.get(n, n)) for n in [*NAMES, *SHORT] if (m := re.search(rf"(?<!\w){re.escape(n)}(?!\w)", text))]
    return min(found)[1] if found else None


def bluesky(handle: str) -> list[dict[str, Any]]:
    name, kind = ACCOUNTS[handle]
    out = []
    for row in get(POSTS, actor=handle, limit=50, filter="posts_no_replies").json()["feed"]:
        post = row["post"]
        text = tidy(post["record"].get("text", ""))
        by, mirrored = name, re.match(r"Source: @(\w+) on X\s*(.+)", text, re.S)
        if mirrored:
            by, text = f"@{mirrored[1]} on X", mirrored[2].strip()
        if "reason" in row or post["author"]["handle"] != handle or len(text) < 25 or re.search(ADVERT, text, re.I):
            continue
        out.append({"id": post["uri"].rsplit("/", 1)[-1], "at": datetime.fromisoformat(post["record"]["createdAt"].replace("Z", "+00:00")).timestamp(), "by": by, "kind": "Copied to Bluesky by OSINT Mirrors" if mirrored else kind, "site": "Bluesky",
                    "text": shorten(text), "url": f"https://bsky.app/profile/{handle}/post/{post['uri'].rsplit('/', 1)[-1]}"})
    return out


def truth_social() -> list[dict[str, Any]]:
    out = []
    for item in ET.fromstring(get(TRUTH).content).iter("item"):
        field = lambda k: (item.findtext(k) or "").strip()
        text = tidy(field("description") or field("title"))
        if len(text) < 40 or text.startswith("Video post"):
            continue
        out.append({"id": field("link").rstrip("/").rsplit("/", 1)[-1], "at": parsedate_to_datetime(field("pubDate")).timestamp(), "by": "Donald Trump", "kind": "His own post", "site": "Truth Social, from the Trump’s Truth archive", "text": shorten(text), "url": field("link")})
    return out


def similar(posts: list[dict[str, Any]], headlines: list[dict[str, Any]]) -> None:
    """Give each post the first headline like it, and how many outlets ran one."""
    bags = [set(words(h["title"])) for h in headlines]
    seen = Counter(w for b in bags for w in b)
    worth = lambda w: math.log((len(bags) + 1) / (seen[w] + 0.5))
    size = lambda b: math.sqrt(sum(worth(w) ** 2 for w in b)) or 1
    times = [datetime.fromisoformat(h["published"]).timestamp() for h in headlines]
    for p in posts:
        mine, found = set(words(p["text"])), []
        p["from"] = passed_on(p["text"])
        for h, b, t in zip(headlines, bags, times):
            shared = mine & b
            if len(shared) >= SHARED and -BEFORE < t - p["at"] < AFTER:
                both = sum(worth(w) ** 2 for w in shared)
                if both / size(b) ** 2 >= COVERED and both / (size(mine) * size(b)) >= ALIKE:
                    found.append((t, h))
        found.sort(key=lambda f: f[0])
        p["first"] = {"outlet": found[0][1]["outlet"], "title": found[0][1]["title"], "url": found[0][1]["url"], "at": found[0][0]} if found else None
        p["outlets"] = len({h["outlet"] for _, h in found})


def main() -> None:
    now = time.time()
    try:
        old = {p["url"]: p for p in json.loads(OUT.read_text(encoding="utf-8"))["rows"]}
    except (OSError, ValueError, KeyError):
        old = {}
    posts, good = dict(old), 0
    for job, name in [*((lambda h=h: bluesky(h), h) for h in ACCOUNTS), (truth_social, "Truth Social")]:
        try:
            posts |= {p["url"]: p for p in job()}
            good += 1
        except (requests.RequestException, ET.ParseError, KeyError, ValueError, TypeError) as exc:
            logger.warning("%s: %s", name, type(exc).__name__)
    if not good:
        raise SystemExit("No account answered: keeping the last real posts")
    rows = sorted((p for p in posts.values() if 0 <= now - p["at"] < KEEP), key=lambda p: -p["at"])
    try:
        headlines = json.loads((DATA / "headlines_live.json").read_text(encoding="utf-8"))["rows"]
    except (OSError, ValueError, KeyError):
        headlines = []
    similar(rows, headlines)
    save(OUT, {"generated_at": datetime.now(timezone.utc).isoformat(), "rows": rows})
    print(f"{len(rows)} posts from {len({p['by'] for p in rows})} accounts, {sum(bool(p['first']) for p in rows)} with a similar headline")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    main()
