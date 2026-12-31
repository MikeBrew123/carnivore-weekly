#!/usr/bin/env python3
"""Compare every built page with a copy saved before a page builder ran.

Page builders have emptied or dropped pages before (ISSUE-010, 026, 034, 035), so:
  1. cp -R public /tmp/before
  2. python3 scripts/generate_blog_pages.py --site cw   (and generate.py)
  3. python3 scripts/check_page_safety.py /tmp/before public
  4. Run the builders again; `--same` must report no changes at all.

Fails (exit 1) on: a page that disappeared, an empty or much shorter page, article words
that went missing, fewer cards on the blog list, a picture file that does not exist, or a
KetoDial or PescoDial post in the Carnivore Weekly folder.
"""
import argparse
import hashlib
import json
import re
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from bs4 import BeautifulSoup

ROOT = Path(__file__).resolve().parent.parent
# Text that belongs to the shell, not to a page's content
SHELL = "script, style, header, footer, nav, noscript, template"


def words(text):
    return re.findall(r"[a-z0-9$%]+", text.lower())


def read_page(path):
    html = path.read_text(encoding="utf-8", errors="replace")
    soup = BeautifulSoup(html, "lxml")
    pics = [i.get("src", "") for i in soup.find_all("img")]
    post = soup.select_one(".post-content")
    article = words(post.get_text(" ")) if post else []
    cards = len(soup.select("[data-author]")) if path.parts[-2:] == ("blog", "index.html") else None
    refresh = bool(soup.find("meta", attrs={"http-equiv": re.compile("refresh", re.I)}))
    for tag in soup.select(SHELL):
        tag.decompose()
    body = soup.body.get_text(" ") if soup.body else ""
    return {
        "hash": hashlib.sha256(html.encode()).hexdigest(),
        "words": words(body),
        "article": article,
        "pics": pics,
        "cards": cards,
        "stub": refresh,
    }


def load(root):
    files = sorted(p for p in root.rglob("*.html"))
    with ProcessPoolExecutor() as pool:
        return dict(zip((str(p.relative_to(root)) for p in files), pool.map(read_page, files, chunksize=8)))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("before", type=Path)
    ap.add_argument("after", type=Path)
    ap.add_argument("--same", action="store_true", help="fail on any byte that changed")
    ap.add_argument("--shorter", type=float, default=0.8, help="a page under this share of its old words fails")
    ap.add_argument("--allow-shorter", nargs="*", default=[], help="pages shortened on purpose")
    args = ap.parse_args()

    if args.same:
        def digest(root):
            return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest()
                    for p in root.rglob("*") if p.is_file()}
        a, b = digest(args.before), digest(args.after)
        changed = sorted(k for k in a.keys() | b.keys() if a.get(k) != b.get(k))
        print(f"files {len(a)} before, {len(b)} after, {len(changed)} changed")
        for k in changed[:40]:
            print("  changed:", k)
        return 1 if changed else 0

    before, after = load(args.before), load(args.after)
    fails = []
    for page in sorted(before.keys() - after.keys()):
        fails.append(f"{page}: page is gone")
    for page in sorted(after.keys() - before.keys()):
        fails.append(f"{page}: page is new")
    for page in sorted(before.keys() & after.keys()):
        old, new = before[page], after[page]
        if new["stub"] and old["stub"]:
            continue
        # Articles are judged word by word below, so boxes around them may change
        kept = not old["article"] and page not in args.allow_shorter
        if kept and len(new["words"]) < args.shorter * len(old["words"]):
            fails.append(f"{page}: {len(new['words'])} words, was {len(old['words'])}")
        if old["words"] and not new["words"]:
            fails.append(f"{page}: empty")
        if old["article"]:
            # The whole page counts: the disclosure line sits above the article now
            gone = Counter(old["article"]) - Counter(new["words"])
            if gone:
                fails.append(f"{page}: article words missing: {dict(gone.most_common(8))}")
        if old["cards"] is not None and old["cards"] != new["cards"]:
            fails.append(f"{page}: {new['cards']} cards, was {old['cards']}")
        for src in new["pics"]:
            if src.startswith(("http", "data:", "//")) or not src:
                continue
            clean = src.split("?")[0]
            f = args.after / clean.lstrip("/") if clean.startswith("/") else (args.after / page).parent / clean
            if not f.exists() and src not in old["pics"]:
                fails.append(f"{page}: picture missing {src}")

    posts = json.loads((ROOT / "data" / "blog_posts.json").read_text())["blog_posts"]
    cw = {p["slug"] for p in posts if p.get("site", "cw") == "cw"}
    other = {p["slug"] for p in posts if p.get("site", "cw") != "cw"} - cw
    for page in after:
        if page.startswith("blog/") and Path(page).stem in other:
            fails.append(f"{page}: belongs to another site")
    listing = args.after / "blog" / "index.html"
    if listing.exists():
        text = listing.read_text(encoding="utf-8")
        for slug in other:
            if f"/blog/{slug}.html" in text:
                fails.append(f"blog/index.html: links to another site's post {slug}")
        live = {p["slug"] for p in posts if p.get("site", "cw") == "cw" and p.get("published")}
        cards = after["blog/index.html"]["cards"]
        if cards != len(live):
            fails.append(f"blog/index.html: {cards} cards for {len(live)} published posts")
    print(f"pages {len(before)} before, {len(after)} after; blog cards "
          f"{(before.get('blog/index.html') or {}).get('cards')} before, "
          f"{(after.get('blog/index.html') or {}).get('cards')} after")
    for f in fails:
        print("FAIL", f)
    print("PASS" if not fails else f"{len(fails)} problems")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
