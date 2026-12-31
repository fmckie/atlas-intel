"""Live news channels. Each broadcaster's own YouTube stream, looked up when asked because the address changes."""

from __future__ import annotations

import html
import re

# handle, name, country, control: the same labels as the headlines
CHANNELS = [("SkyNews", "Sky News", "United Kingdom", "private"), ("aljazeeraenglish", "Al Jazeera", "Qatar", "state-funded"), ("markets", "Bloomberg", "United States", "private"), ("dwnews", "DW News", "Germany", "public"),
            ("France24_en", "France 24", "France", "public"), ("euronews", "Euronews", "Europe", "private"), ("NBCNews", "NBC News", "United States", "private"), ("ABCNews", "ABC News", "United States", "private"),
            ("livenowfox", "LiveNOW from Fox", "United States", "private"), ("trtworld", "TRT World", "Turkey", "state"), ("WION", "WION", "India", "private"), ("NHKWORLDJAPAN", "NHK World", "Japan", "public"),
            ("abcnewsaustralia", "ABC News Australia", "Australia", "public"), ("africanews", "Africanews", "Congo", "private")]
# The cookie declines tracking. Without it YouTube answers with a cookie notice instead of the page
HEADERS = {"User-Agent": "atlas-intel (+https://github.com/fmckie/atlas-intel)", "Accept-Language": "en-GB,en", "Cookie": "SOCS=CAI"}


def read_page(page: str) -> dict[str, str] | None:
    """The stream on now, if there is one and its owner allows it to be shown on other sites."""
    video = re.search(r'<link rel="canonical" href="https://www\.youtube\.com/watch\?v=([\w-]{11})"', page)
    if not video or '"isLive":true' not in page and '"isLiveNow":true' not in page or '"playableInEmbed":false' in page:
        return None
    title = re.search(r'<meta name="title" content="([^"]*)"', page)
    return {"video": video[1], "title": html.unescape(title[1]) if title else ""}
