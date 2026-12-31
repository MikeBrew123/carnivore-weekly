"""Every Look A page takes its look from public/css/look-a.css and its menu and footer from
templates/look_a/. Run: python3 -m pytest tests/test_look_a_shell.py"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import sync_look_a_shell as shell  # noqa: E402

TEMPLATES = ["blog_index_template.html", "channels_template.html", "archive_template.html"]


def test_hand_kept_pages_match_the_shared_menu_and_footer():
    assert shell.sync(check=True) == [], "run python3 scripts/sync_look_a_shell.py"


def test_templates_include_the_shared_parts():
    for name in TEMPLATES:
        html = (ROOT / "templates" / name).read_text()
        for part in shell.PARTS:
            assert f'"look_a/{part}.html"' in html, (name, part)


def test_no_page_carries_its_own_styles():
    # calculator.html has its own rule in the next test
    kept = [p for p in shell.HAND_KEPT if p != "calculator.html"]
    paths = [f"public/{p}" for p in kept] + [f"templates/{t}" for t in TEMPLATES]
    for path in paths:
        html = (ROOT / path).read_text()
        assert "<style" not in html and "/css/global.css" not in html, path
        assert not re.search(r"<[a-z][^>]*\sstyle=", html), path


def test_calculator_page_styles_only_how_the_form_behaves():
    """Its one style block keeps the form in place (link landing, clipping, layers). Those rules
    must not reach other pages, so they stay here. Colours and type belong in look-a.css."""
    html = (ROOT / "public/calculator.html").read_text()
    blocks = re.findall(r"<style[^>]*>(.*?)</style>", html, re.S)
    assert len(blocks) == 1 and "/css/global.css" not in html
    rules = re.sub(r"/\*.*?\*/", "", blocks[0], flags=re.S)
    assert not re.search(r"(?<![-\w])(color|background|font|border|box-shadow)[-\w]*\s*:", rules)
    # Two parts start hidden and are shown by script
    inline = {
        s.replace(" ", "").rstrip(";") for s in re.findall(r"<[a-z][^>]*\sstyle=\"([^\"]*)\"", html)
    }
    assert inline == {"display:none"}
