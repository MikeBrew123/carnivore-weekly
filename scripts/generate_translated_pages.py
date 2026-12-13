#!/usr/bin/env python3
"""XR-19 translation test: render translated copies of English CW posts.

Reads data/translated_posts.json, renders templates/blog_post_translated.html into
public/<lang>/blog/<slug>.html and adds each page to public/sitemap.xml.

Translated posts live OUTSIDE data/blog_posts.json on purpose, so the blog index,
homepage, RSS, related posts, wiki links, the XR-18 question block and every script
that reads blog_posts.json never see them. English pages are never touched.

Guards (the run fails, nothing is written, if any fails):
  - language has UI strings; slug is YYYY-MM-DD-words; a page goes live only when approved and its date arrives
  - at most 2 posts (English CW + translated) share any date (ISSUE-021)
  - the translated URL contains no word of the English slug except "carnivore",
    and no XR-18 test slug, so referrer/landing matches cannot count it
  - no em or en dashes in reader-facing text
Warns when the English post changed after the version that was translated.

Usage:
  python3 scripts/generate_translated_pages.py           # render + sitemap
  python3 scripts/generate_translated_pages.py --check   # guards only
"""
import argparse
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA = PROJECT_ROOT / "data" / "translated_posts.json"
BLOG_POSTS = PROJECT_ROOT / "data" / "blog_posts.json"
FIRST_QUESTION = PROJECT_ROOT / "data" / "first_question_cta.json"
PUBLIC = PROJECT_ROOT / "public"
SITEMAP = PUBLIC / "sitemap.xml"
AUTHOR_NAMES = {"sarah": "Sarah Whitfield", "chloe": "Chloe Navarro", "marcus": "Marcus Cole"}
DATE_FORMATS = {"de": "%d.%m.%Y", "es": "%d/%m/%Y", "fr": "%d/%m/%Y"}
DASHES = ("—", "–")


def image_dims(url):
    if not url:
        return None, None
    try:
        from PIL import Image
        with Image.open(PUBLIC / url.lstrip("/")) as im:
            return im.size
    except Exception:
        return None, None


def live(t, today):
    """A translated page goes live only when published, approved by Brew and its date has come."""
    return bool(t.get("published") and t.get("approved") and t.get("date", "9999") <= today)


def check(data, english, today):
    errors, warnings = [], []
    ui = data["ui"]
    by_slug = {p["slug"]: p for p in english}
    test_slugs = set()
    if FIRST_QUESTION.exists():
        fq = json.loads(FIRST_QUESTION.read_text())
        test_slugs = set(fq.get("posts", [])) | set(fq.get("stage_ab_posts", []))

    dates = Counter(p.get("date") for p in english if p.get("site", "cw") == "cw" and (p.get("published") or p.get("status") == "ready"))
    for t in data["posts"]:
        if t.get("published"):
            dates[t["date"]] += 1  # held pages count too, so a date never fills up later

    for t in data["posts"]:
        name = f"{t.get('lang')}/{t.get('slug')}"
        if t.get("lang") not in ui:
            errors.append(f"{name}: no UI strings for language")
        m = re.fullmatch(r"(\d{4}-\d{2}-\d{2})-[a-z0-9]+(?:-[a-z0-9]+)*", t.get("slug", ""))
        if not m or m.group(1) != t.get("date"):
            errors.append(f"{name}: slug must be <date>-<ascii words> and match date")
        if t.get("published") and dates[t["date"]] > 2:
            errors.append(f"{name}: {dates[t['date']]} posts share {t['date']} (max 2)")
        src = by_slug.get(t.get("source_slug"))
        if not src:
            errors.append(f"{name}: source_slug {t.get('source_slug')} not in blog_posts.json")
        else:
            src_words = set(t["source_slug"].split("-")[3:]) - {"carnivore"}
            own_words = set(t["slug"].split("-")[3:])
            clash = src_words & own_words
            if clash:
                errors.append(f"{name}: slug reuses English words {sorted(clash)}")
            changed = src.get("date_modified") or src.get("date")
            if changed and changed > t.get("source_version", ""):
                warnings.append(f"{name}: English post changed {changed}, translated from {t.get('source_version')}: update the translation")
        # Author gender in "I'm not a doctor" (Sarah and Chloe are women, Marcus is a man)
        author = t.get("author") or (src or {}).get("author")
        c = t.get("content", "")
        wrong = {"female": ["kein Arzt", "No soy médico", "no soy médico"],
                 "male": ["keine Ärztin", "No soy médica", "no soy médica"]}
        for w in wrong["female" if author in ("sarah", "chloe") else "male"]:
            if w in c:
                errors.append(f"{name}: '{w}' does not match author {author}")
        # Where the English calls something an emergency, the translation gives the number
        if src and "emergency" in src.get("content", "").lower() and "112" not in c:
            errors.append(f"{name}: English says emergency but no emergency number line")
        url = f"/{t.get('lang')}/blog/{t.get('slug')}.html"
        hits = [s for s in test_slugs if s in url]
        if hits:
            errors.append(f"{name}: URL contains XR-18 test slug {hits}")
        for field in ("title", "meta_description", "excerpt", "content"):
            if any(d in (t.get(field) or "") for d in DASHES):
                errors.append(f"{name}: dash in {field}")
        if len(t.get("title", "")) > 60:
            errors.append(f"{name}: title over 60 characters")
        n = len(t.get("meta_description", ""))
        if not 120 <= n <= 165:
            warnings.append(f"{name}: meta description {n} chars")
    for lang, strings in ui.items():
        for k, v in strings.items():
            if any(d in v for d in DASHES):
                errors.append(f"ui {lang}.{k}: dash")
    return errors, warnings


def add_to_sitemap(entries):
    import xml.etree.ElementTree as ET
    ns = "http://www.sitemaps.org/schemas/sitemap/0.9"
    ET.register_namespace("", ns)
    tree = ET.parse(SITEMAP)
    root = tree.getroot()
    have = {u.find(f"{{{ns}}}loc").text for u in root.findall(f"{{{ns}}}url")}
    added = 0
    for loc, lastmod in entries:
        if loc in have:
            continue
        u = ET.SubElement(root, f"{{{ns}}}url")
        ET.SubElement(u, f"{{{ns}}}loc").text = loc
        ET.SubElement(u, f"{{{ns}}}lastmod").text = lastmod
        ET.SubElement(u, f"{{{ns}}}changefreq").text = "monthly"
        ET.SubElement(u, f"{{{ns}}}priority").text = "0.6"
        added += 1
    if added:
        ET.indent(root, space="    ")
        with open(SITEMAP, "wb") as f:
            f.write(b'<?xml version="1.0" encoding="UTF-8"?>\n')
            tree.write(f, encoding="utf-8", xml_declaration=False)
    return added


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="run guards only")
    args = ap.parse_args()

    data = json.loads(DATA.read_text())
    english = json.loads(BLOG_POSTS.read_text())["blog_posts"]
    today = date.today().isoformat()
    errors, warnings = check(data, english, today)
    for w in warnings:
        print(f"⚠️  {w}")
    if errors:
        for e in errors:
            print(f"❌ {e}")
        sys.exit(1)
    if args.check:
        print(f"✅ {len(data['posts'])} translated posts pass, {sum(live(t, today) for t in data['posts'])} live today")
        return

    env = Environment(loader=FileSystemLoader(PROJECT_ROOT / "templates"),
                      autoescape=select_autoescape(["html"]))
    template = env.get_template("blog_post_translated.html")
    by_slug = {p["slug"]: p for p in english}
    entries = []
    for t in data["posts"]:
        if not live(t, today):
            if t.get("published"):
                print(f"⏸️  {t['lang']}/{t['slug']}: held ({'not approved' if not t.get('approved') else 'date ' + t['date']})")
            continue
        src = by_slug[t["source_slug"]]
        image = t.get("image", src.get("image"))
        w, h = image_dims(image)
        lang = t["lang"]
        html = template.render(
            lang=lang, ui=data["ui"][lang], english_medical_line=data["english_medical_line"],
            title=t["title"], meta_description=t["meta_description"], keywords=", ".join(t.get("tags", [])),
            slug=t["slug"], source_slug=t["source_slug"], calc_tag=t["calc_tag"],
            reaction_slug=f"{lang}/{t['slug']}",
            author=t.get("author", src.get("author")), author_title=t.get("author_title", src.get("author_title")),
            author_name=AUTHOR_NAMES.get(t.get("author", src.get("author")), "Carnivore Weekly"),
            publish_date=t["date"], date_modified=t.get("date_modified"),
            display_date=date.fromisoformat(t["date"]).strftime(DATE_FORMATS.get(lang, "%Y-%m-%d")),
            original_date=date.fromisoformat(src["date"]).strftime(DATE_FORMATS.get(lang, "%Y-%m-%d")),
            content=t["content"], post_image=image, post_image_width=w, post_image_height=h,
            sources=src.get("sources"), faq=None,
        )
        out = PUBLIC / lang / "blog" / f"{t['slug']}.html"
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, encoding="utf-8")
        entries.append((f"https://carnivoreweekly.com/{lang}/blog/{t['slug']}.html", t["date"]))
        print(f"✅ {lang}: {t['title']}")
    print(f"🗺️  sitemap: {add_to_sitemap(entries)} added")


if __name__ == "__main__":
    main()
