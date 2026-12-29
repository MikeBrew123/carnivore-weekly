"""
Posts that have not gone live yet: every affiliate link is labelled
rel="sponsored" (content minder, 2026-08-08). A markdown link cannot carry a
label, so it fails too.

No disclaimer requirement here on purpose (Brew, 2026-12-28): each site has
its own disclaimer, and articles only carry one where it fits.

Forward looking on purpose: published posts are left alone. Run by
validate_before_commit.py (Gate 13).
"""

import json
import re
from pathlib import Path

QUEUED = ("ready", "draft", "scheduled")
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
    return found
