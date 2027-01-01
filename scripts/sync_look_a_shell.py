#!/usr/bin/env python3
"""Copy the shared Look A menu, footer and stylesheet links into the hand-kept pages.

Generated pages (articles, home, blog list, Weekly Watch, archive) include
templates/look_a/ when they are built. The pages listed here are edited by hand in
public/, so the same three parts sit between markers and this script refreshes them:

    <!-- look-a:bar -->  ...do not edit here...  <!-- /look-a:bar -->

Change the menu or footer in templates/look_a/, then run this (generate_blog_pages.py
--site cw also runs it, so the daily publish keeps every page in step).

    python3 scripts/sync_look_a_shell.py          write any page that is out of date
    python3 scripts/sync_look_a_shell.py --check  only report, exit 1 if one is out of date
"""
import re
import sys
from pathlib import Path

from jinja2 import Environment, FileSystemLoader

ROOT = Path(__file__).resolve().parent.parent

# Page: settings for the shared parts. site_h1: the site name stays the main heading, as it
# was before Look A (search baseline of 2026-12-31).
HAND_KEPT = {
    "404.html": {},
    "about/index.html": {"site_h1": True},
    "bonus.html": {},
    "bride-protocol.html": {},
    "calculator.html": {"look_a_refund": True},
    "coach.html": {},
    "privacy.html": {"site_h1": True},
    "sample-report.html": {},
    "shop.html": {},
    "starter-plan.html": {},
    "terms.html": {"site_h1": True},
    "the-lab.html": {},
    "wiki/index.html": {},
}
PARTS = ("head", "bar", "foot")


def render_part(part, settings=None, env=None):
    env = env or Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=False)
    return env.get_template(f"look_a/{part}.html").render(**(settings or {})).strip("\n")


def sync(check=False, public=None):
    """Returns the pages that were (or, with check, would be) changed."""
    public = public or ROOT / "public"
    env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=False)
    changed = []
    for name, settings in HAND_KEPT.items():
        path = public / name
        old = html = path.read_text(encoding="utf-8")
        for part in PARTS:
            marked = re.compile(
                rf"(<!-- look-a:{part} -->\n).*?(\n[ \t]*<!-- /look-a:{part} -->)", re.DOTALL
            )
            body = render_part(part, settings, env)
            html, count = marked.subn(lambda m: m.group(1) + body + m.group(2), html)
            if count != 1:
                raise SystemExit(f"{name}: expected one look-a:{part} block, found {count}")
        if html != old:
            changed.append(name)
            if not check:
                path.write_text(html, encoding="utf-8")
    return changed


def main():
    check = "--check" in sys.argv[1:]
    changed = sync(check=check)
    for name in changed:
        print(("out of date: " if check else "updated: ") + name)
    print(f"Look A menu and footer: {len(HAND_KEPT)} hand-kept pages, {len(changed)} "
          + ("out of date" if check else "updated"))
    return 1 if check and changed else 0


if __name__ == "__main__":
    sys.exit(main())
