"""
Two checks on posts that have not gone live yet (content minder, 2026-08-08):

  1. The health disclaimer is in the article body (CW and KD). PescoDial adds its
     own in pescodial/templates/post.html, so that template is checked instead.
  2. Every affiliate link is labelled rel="sponsored". A markdown link cannot
     carry a label, so it fails too.

Forward looking on purpose: published posts are left alone. Run by
validate_before_commit.py (Gate 13).
"""

import json
import re
from pathlib import Path

QUEUED = ("ready", "draft", "scheduled")
DISCLAIMER = re.compile(r"not\s+a\s+doctor|not\s+medical\s+advice", re.I)
AFFILIATE = re.compile(
    r"https?://(?:www\.)?(?:amzn\.to/|amazon\.[a-z.]+/[^\s\"')]*tag=|"
    r"butcherbox\.pxf\.io|elementallabs\.refr\.cc)[^\s\"')]*",
    re.I,
)
ANCHOR = re.compile(r"<a\b[^>]*>", re.I)
SPONSORED = re.compile(r"\brel\s*=\s*([\"'])[^\"']*\bsponsored\b", re.I)
MARKDOWN_LINK = re.compile(r"\]\(\s*(https?://[^)\s]+)")


def post_problems(post):
    """Plain-English problems with one queued post. Empty list means fine."""
    content = post.get("content", "") or ""
    problems = []
    if post.get("site", "cw") != "pd" and not DISCLAIMER.search(content):
        problems.append("no health disclaimer (\"I'm not a doctor\" / \"not medical advice\")")
    for tag in ANCHOR.findall(content):
        if AFFILIATE.search(tag) and not SPONSORED.search(tag):
            problems.append(f'affiliate link without rel="sponsored": {AFFILIATE.search(tag).group(0)}')
    for url in MARKDOWN_LINK.findall(content):
        if AFFILIATE.match(url):
            problems.append(f'affiliate link written as markdown, so it cannot be labelled sponsored: {url}')
    return problems


def find_problems(project_root):
    """[(where, message)] across the publishing queue."""
    root = Path(project_root)
    data = json.loads((root / "data" / "blog_posts.json").read_text(encoding="utf-8"))
    posts = data if isinstance(data, list) else data.get("blog_posts", [])
    found = []
    for post in posts:
        if post.get("status") not in QUEUED:
            continue
        for problem in post_problems(post):
            found.append(("data/blog_posts.json", f"{post.get('slug', '(no slug)')}: {problem}"))
    pd_template = root / "pescodial" / "templates" / "post.html"
    if pd_template.exists() and not DISCLAIMER.search(pd_template.read_text(encoding="utf-8")):
        found.append(("pescodial/templates/post.html", "the PescoDial post template lost its health disclaimer"))
    return found
