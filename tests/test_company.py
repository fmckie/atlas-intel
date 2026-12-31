"""What Atlas says about one company's move, and how far away it says things are."""

import math
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from feeds.company_why import explain, gives_reason, plain

PEERS = [{"symbol": "A", "name": "Sandisk", "alike": 0.7, "week": -8.0}, {"symbol": "B", "name": "Western Digital", "alike": 0.5, "week": -6.0}, {"symbol": "C", "name": "Seagate", "alike": 0.5, "week": 1.0}]
FELL = {"total": -10.0}


def test_opinion_and_other_companies_are_not_reasons():
    micron = "Micron Technology, Inc."
    assert not gives_reason("Netlist Has Ripped 669% in a Year as Samsung and Micron Pay Up: Is It Too Late to Buy?", micron, 1)
    assert not gives_reason("Micron Is Up 150% in 2026, and Its CEO Doesn’t “See When Supply Catches Up.”", micron, 1)
    assert not gives_reason("Palantir Technologies Inc. (PLTR) Gains As Market Dips: What You Should Know", "Palantir Technologies Inc.", 1)
    assert gives_reason("Micron falls after memory prices slide", micron, -1)
    assert not gives_reason("Micron falls after memory prices slide", micron, 1)  # it really rose, so this isn't about this week


def test_similar_companies_decide_whether_it_looks_wider():
    wide = explain("Micron Technology, Inc.", FELL, "own", "Micron Technology fell 10.0% this week.", PEERS, None)
    assert "Sandisk and Western Digital fell too" in wide and "wider than one company" in wide
    alone = explain("Micron Technology, Inc.", FELL, "own", "It fell.", [{**p, "week": 1.0} for p in PEERS], None)
    assert "particular to Micron Technology" in alone and "No headline Atlas found gives a clear reason" in alone
    assert "to compare" in explain("Meta Platforms, Inc.", FELL, "own", "It fell.", [], None)


def test_company_names_lose_their_legal_endings():
    assert plain("Micron Technology, Inc.") == "Micron Technology" and plain("Shell plc") == "Shell"


@pytest.mark.skipif(not (ROOT / "public/countries.geojson").exists(), reason="run scripts/setup.sh first")
def test_distance_to_a_country():
    from feeds.country import distance
    assert distance(23.1, -82.3, "CUB", 500) == 0
    assert 250 < distance(25.8, -80.2, "CUB", 500) < 400  # Miami
    assert distance(51.5, -0.1, "CUB", 500) == math.inf
    assert distance(52.0, -179.0, "RUS", 2000) < 2000  # Russia is just across the date line
