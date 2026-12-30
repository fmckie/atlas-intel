"""Which photo is used where."""

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from feeds import imagery

pytestmark = pytest.mark.skipif(not (ROOT / "public/countries.geojson").exists(), reason="run scripts/setup.sh first")


def test_aerial_photos_are_used_only_inside_their_own_country():
    assert imagery.aerial_at(48.8584, 2.2945) == "FRA"
    assert imagery.aerial_at(35.3628, 138.7308) == "JPN"
    assert imagery.aerial_at(51.5055, -0.0754) is None  # London has no free aerial photos


def test_detail_is_never_claimed_finer_than_the_photo():
    assert imagery.describe(51.5055, -0.0754)["metres"] == 10
    assert imagery.describe(40.7061, -74.0087)["metres"] >= 1
