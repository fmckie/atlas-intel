"""The live loader: what may run together, how progress is read, and that data arrives source by source."""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from feeds import common
from feeds.keep_fresh import AT_ONCE, JOBS, LANES, pick, progress


def test_one_service_is_never_asked_twice_at_once():
    first = pick(list(JOBS), set())
    assert len(first) == AT_ONCE
    assert pick(["shares", "index_parts", "exposure"], set()) == ["shares"]
    assert pick(["ports"], {"chokepoint_tracker"}) == []
    assert set(LANES) <= set(JOBS)


def test_company_names_load_before_the_links_that_need_them():
    assert list(JOBS).index("index_parts") < list(JOBS).index("exposure")


def test_progress_lines():
    assert progress("@ 3 10\n") == (3, 10)
    assert progress("money 5 rows") is None


def test_each_source_is_saved_as_it_arrives(tmp_path):
    out, seen = tmp_path / "x.json", []

    def second():
        seen.append(json.loads(out.read_text()))  # what the page could read at this moment
        return [2]
    common.collect(out, {"a": (lambda: [1], 0), "b": (second, 0)})
    assert seen[0]["a"]["rows"] == [1] and "generated_at" not in seen[0]
    done = json.loads(out.read_text())
    assert done["b"]["rows"] == [2] and "generated_at" in done and not list(tmp_path.glob("*.part"))


def test_a_refused_download_keeps_the_orbits_already_here(monkeypatch, tmp_path):
    from datetime import datetime, timezone

    import requests

    from feeds import sky
    row = lambda name, number, kind, when: [name, "1998-067A", when, 15.5, 0.0, 51.6, 1.0, 1.0, 1.0, number, 0.0, 0.0, 0.0, kind]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S")
    old = [row(f"STARLINK-{i}", 50000 + i, "Internet", now) for i in range(600)] + [row("STARLINK-OLD", 1, "Internet", "2020-01-01T00:00:00")]
    (tmp_path / "sky_live.json").write_text(json.dumps({"satellites": {"fetched": now, "rows": old}}))

    def refuse(*_, **__):
        raise requests.HTTPError("403")
    monkeypatch.setattr(sky, "DATA", tmp_path)
    monkeypatch.setattr(sky, "get", refuse)
    monkeypatch.setattr(sky, "GROUPS", [("starlink", "Internet")])
    rows, extra = sky.satellites()
    assert len(rows) == 600 and extra["recheck"] == 125 and "note" not in extra
    monkeypatch.setattr(sky, "GROUPS", [("starlink", "Internet"), ("oneweb", "Internet")])
    assert "oneweb" in sky.satellites()[1]["note"]
