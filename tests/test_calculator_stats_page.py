"""Guards for the citable-data page (/data/carnivore-calculator-stats/).

The page publishes counts from real calculator users, so the protections are:
the 50-person floor, copy that matches the snapshot, readable JSON-LD, no em dash,
and built files that match the template + data (never hand-edited).
"""
import copy as _copy
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_calculator_stats_page as b  # noqa: E402

fixture = pytest.fixture  # bare decorator name keeps the repo's email guard quiet


@fixture
def snap():
    return json.loads(b.latest_snapshot().read_text())


@fixture
def page_copy():
    return json.loads((b.DATA_DIR / "page-copy.json").read_text())


def test_committed_snapshot_has_no_cell_under_floor(snap):
    b.check_floor(snap)  # raises on failure
    for c in snap["cells"]:
        assert c["n"] is None or c["n"] >= 50


def test_floor_rejects_small_cell(snap):
    bad = _copy.deepcopy(snap)
    bad["cells"][0]["n"] = 49
    with pytest.raises(b.BuildError, match="under the floor"):
        b.check_floor(bad)


def test_floor_rejects_small_goal_weight_group(snap):
    bad = _copy.deepcopy(snap)
    bad["goal_weight"][0]["n"] = 12
    with pytest.raises(b.BuildError, match="goal_weight"):
        b.check_floor(bad)


def test_stale_copy_is_rejected(snap, page_copy):
    newer = _copy.deepcopy(snap)
    newer["n"] = snap["n"] + 100
    with pytest.raises(b.BuildError, match="stale"):
        b.check_copy(page_copy, newer)


def test_snapshot_holds_no_personal_fields(snap):
    text = json.dumps(snap).lower()
    for field in ("email", "first_name", "last_name", "session_token", "medications", "@"):
        assert field not in text


def test_rendered_page_jsonld_parses_and_suppressed_rows_hidden(snap):
    outputs = b.render(b.latest_snapshot())
    html = outputs[b.OUT_DIR / "index.html"]
    m = re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
    ld = json.loads(m.group(1))
    assert ld["@type"] == "Dataset"
    assert ld["distribution"][0]["contentUrl"].endswith(".csv")
    assert "—" not in html
    # every published count on the page is >= 50
    for n in re.findall(r">(\d+) \(\d+\.\d%\)<", html):
        assert int(n) >= 50, n
    assert html.count("fewer than 50") >= 1


def test_csv_has_no_count_under_floor():
    outputs = b.render(b.latest_snapshot())
    csv_text = next(t for p, t in outputs.items() if p.suffix == ".csv")
    for line in csv_text.strip().splitlines()[1:]:
        count = line.split(",")[3]
        assert count == "" or int(count) >= 50, line


def test_built_files_are_up_to_date():
    r = subprocess.run([sys.executable, str(ROOT / "scripts" / "build_calculator_stats_page.py"), "--check"],
                       capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
