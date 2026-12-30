"""Checks on the company file: the money split, and what counts as a link."""

import random
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds.index_parts import read_sectors
from feeds.stock import links, split


def series(changes):
    price, out = 100.0, {}
    for i, c in enumerate(changes):
        price *= 1 + c / 100
        out[(2025 + i // 52, i % 52 + 1)] = price
    return out


def test_split_adds_up_and_refuses_a_loss_or_a_gap():
    year = {"OperatingRevenue": 200, "CostOfRevenue": 120, "GrossProfit": 80, "OperatingIncome": 50, "NetIncome": 30}
    assert [p["of_100"] for p in split(year)] == [60, 15, 10, 15]
    assert split({**year, "NetIncome": -5}) is None or all(p["of_100"] >= 0 for p in split({**year, "NetIncome": -5}))
    assert split({"OperatingRevenue": 200, "NetIncome": 30}) is None


def test_a_real_link_is_found_and_random_ones_are_not():
    rng = random.Random(7)
    market, oil, gold = ([rng.gauss(0, 2) for _ in range(104)] for _ in range(3))
    share = [1.2 * m + 0.5 * o + rng.gauss(0, 1) for m, o in zip(market, oil)]
    found = links({"X": series(share), "^GSPC": series(market), "BZ=F": series(oil), "GC=F": series(gold)}, "X", ("^GSPC", "the S&P 500"))
    assert [f["name"] for f in found["found"]] == ["oil"] and found["none"] == ["gold"]
    assert 4 < found["found"][0]["effect"] < 6 and 1 < found["per_market_1"] < 1.4


def test_no_links_are_claimed_from_a_short_history():
    assert links({"X": series([1] * 20), "^GSPC": series([1] * 20)}, "X", ("^GSPC", "")) is None


def test_sectors_are_read_from_the_table():
    wiki = '{| id="constituents"\n|-\n! head\n|-\n|| {{NyseSymbol|MMM}}\n|| [[3M]]\n|| Industrials\n|| [[Conglomerate (company)|Conglomerates]]\n|| Minnesota\n|}'
    assert read_sectors(wiki) == {"MMM": ("3M", "Industrials", "Conglomerates")}
