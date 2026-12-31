#!/usr/bin/env python3
"""
Generate blog HTML pages from templates and metadata.
Creates individual post pages and blog index.
"""

import argparse
import json
import os
import re
from pathlib import Path
from datetime import datetime
from jinja2 import Environment, FileSystemLoader, select_autoescape

try:
    from PIL import Image as PILImage
    HAS_PILLOW = True
except ImportError:
    HAS_PILLOW = False

# Auto-linking for wiki keywords
from auto_link_wiki_keywords import insert_wiki_links

# Content validator with auto-fix
from content_validator import ContentValidator

PROJECT_ROOT = Path(__file__).parent.parent
TEMPLATES_DIR = PROJECT_ROOT / "templates"
DATA_DIR = PROJECT_ROOT / "data"
PUBLIC_DIR = PROJECT_ROOT / "public"
BLOG_DIR = PUBLIC_DIR / "blog"

# Ensure blog directory exists
BLOG_DIR.mkdir(parents=True, exist_ok=True)

# Default OG-style ratio, used only when the real file can't be read
DEFAULT_POST_IMAGE_DIMS = (1200, 630)


EARLY_CTA_PATH = Path(__file__).resolve().parent.parent / "data" / "early_calc_cta.json"
GUIDE_LINKS = (
    ("/blog/2026-02-09-carnivore-food-list-complete.html", "complete carnivore food list"),
    ("/blog/2026-02-09-carnivore-meal-plan-complete-guide.html", "carnivore meal plan guide"),
)


def load_early_ctas():
    """Slug -> lead sentence for the early calculator line (data/early_calc_cta.json)."""
    try:
        with open(EARLY_CTA_PATH) as fh:
            return json.load(fh).get("posts", {})
    except FileNotFoundError:
        return {}


FIRST_QUESTION_PATH = Path(__file__).resolve().parent.parent / "data" / "first_question_cta.json"


def load_stage_ab_start():
    """ISO date the stage A/B starts showing (data/first_question_cta.json stage_ab_start)."""
    try:
        with open(FIRST_QUESTION_PATH) as fh:
            return json.load(fh).get("stage_ab_start", "2027-01-01")
    except FileNotFoundError:
        return "2027-01-01"


def load_first_question_posts(key="posts"):
    """Slugs from data/first_question_cta.json: "posts" show the goal question near the top,
    "stage_ab_posts" (a subset) also carry the stage question as a 50/50 A/B variant."""
    try:
        with open(FIRST_QUESTION_PATH) as fh:
            return set(json.load(fh).get(key, []))
    except FileNotFoundError:
        return set()


ORGAN_LINK = re.compile(
    r'<a href="/wiki/#organ-meats" class="wiki-link">(kidneys?|livers?|hearts?)</a>', re.I
)
ORGAN_FOOD = re.compile(
    r"\b(organs?|offal|beef|lamb|pork|chicken|bison|cod|suet|tallow|sweetbreads?|tongue|bone broth|"
    r"steaks?|ground|roast|eat(s|ing)?|ate|cook(s|ed|ing)?|ounces?|oz|grams?|servings?|recipe|pate|"
    r"butcher|nose[- ]to[- ]tail|fat|eggs|sardines|salmon|oysters|capsules|retinol|vitamin a|copper)\b",
    re.I,
)
ORGAN_BODY = re.compile(
    r"\b(disease|failure|function|problems?|condition|conditions|trouble|stones?|markers?|enzymes?|"
    r"diagnosis|impairment|damage|attack|rate|rhythm|rhythms|racing|doctor|medication|medicine|"
    r"blood pressure|transplant|palpitations?|symptoms|glycogen|ketones?|glucose|bile|muscles?|"
    r"kidney or|cardiologist|surgeons?|health|risk|injury|panel)\b",
    re.I,
)


ORGAN_OWNED = re.compile(
    r"(\b(your|their|her|his|my|the|fatty|racing|max|a|glycogen in the|muscles and)\s*$)|"
    r"\b(glycogen|ketone|diuretic|heart rate)\b",
    re.I,
)


def fix_organ_links(html):
    """The word kidney, liver or heart links to organ meats only where it means food. In the body
    sense, kidney goes to the kidney topic and the others lose the link (Brew, 2026-12-31)."""

    def swap(m):
        near = re.sub(r"<[^>]*>?", " ", html[max(0, m.start() - 90) : m.start()])[-60:]
        after = re.sub(r"<[^>]*>?", " ", html[m.end() : m.end() + 90])[:45]
        body_next = ORGAN_BODY.search(after[:28]) or ORGAN_OWNED.search(near)
        if not body_next and ORGAN_FOOD.search(near + " | " + after):
            return m[0]
        word = m[1]
        if word.lower().startswith("kidney"):
            return f'<a href="/wiki/#kidney-health" class="wiki-link">{word}</a>'
        return word

    return ORGAN_LINK.sub(swap, html)


# Brew 2026-12-31: "Yes, use Guide". Old stored titles still say coach; every page shows these.
GUIDE_TITLES = {"sarah": "Your Carnivore Guide", "marcus": "Your Training Guide"}


# Untouched until their Google ranking read on 2027-01-24
GUIDE_HELD = {"2026-06-07-two-meal-carnivore-day"}


def guide_title(author, stored):
    """Byline title for a CW post: a stored coach title becomes the guide title."""
    guide = GUIDE_TITLES.get((author or "").lower())
    return guide if guide and "coach" in (stored or "").lower() else stored


LOOK_A_PATH = Path(__file__).resolve().parent.parent / "data" / "look_a.json"


def load_look_a():
    """Look A switch (data/look_a.json) as (articles on, slugs that keep the old layout,
    slugs whose lead picture is cropped from the top)."""
    try:
        with open(LOOK_A_PATH) as fh:
            cfg = json.load(fh)
    except FileNotFoundError:
        return False, set(), set()
    held = set(cfg.get("hold_slugs", []))
    for key in cfg.get("hold_lists", []):
        held |= load_first_question_posts(key)
    return bool(cfg.get("articles")), held, set(cfg.get("top_pictures", []))


def look_a_content(content, title, image, dims, from_top=False):
    """Post body for Look A: ids on the h2s for the contents list, and the picture after
    the second opening paragraph (or before the first h2, if that comes sooner).
    Returns (html, [{"id", "text"}, ...])."""
    toc = []

    # Some stored posts close one div too many. Today's layout then ends the article
    # early; here it would end the text column and push the boxes below the text into
    # the contents column on wide screens. Drop closing divs that close nothing.
    depth, kept, last = 0, [], 0
    for tag in re.finditer(r"<(/?)div\b[^>]*>", content):
        if not tag.group(1):
            depth += 1
        elif depth:
            depth -= 1
        else:
            kept.append(content[last : tag.start()])
            last = tag.end()
    content = "".join(kept) + content[last:]

    def add_id(match):
        attrs, inner, close = match.group(1), match.group(2), match.group(3)
        own = re.search(r'\bid="([^"]+)"', attrs)
        anchor = own.group(1) if own else f"section-{len(toc) + 1}"
        toc.append({"id": anchor, "text": re.sub(r"<[^>]+>", "", inner).strip()})
        return match.group(0) if own else f'<h2 id="{anchor}"{attrs}>{inner}{close}'

    # A browser ends an h2 at any closing heading tag, so a stray </h3> after an h2
    # (one old post has that) must end the match too, or the next paragraph joins it.
    content = re.sub(r"<h2([^>]*)>(.*?)(</h[1-6]>)", add_id, content, flags=re.DOTALL)
    if image:
        alt = (title or "").replace('"', "&quot;")
        pic = (
            f'<img class="la-pic{" la-pic--top" if from_top else ""}" src="{image}" alt="{alt}" '
            f'width="{dims[0]}" height="{dims[1]}">'
        )
        first_h2 = content.find("<h2")
        opening = content if first_h2 == -1 else content[:first_h2]
        # Only paragraphs that are not inside a quote, list or box
        depth, seen, cut = 0, 0, None
        for tag in re.finditer(r"<(/?)(blockquote|ul|ol|div|table|p)\b[^>]*>", opening):
            closing, name = tag.group(1), tag.group(2)
            if name != "p":
                depth += -1 if closing else 1
            elif closing and depth == 0:
                seen += 1
                cut = tag.end()
                if seen == 2:
                    break
        if cut is None:
            cut = len(opening) if depth == 0 and first_h2 != -1 else 0
        content = content[:cut] + "\n" + pic + "\n" + content[cut:]
    return content, toc


def _insert_after_paragraph(html, n, snippet):
    """Insert snippet after the nth closing </p>; leave html unchanged if it has fewer."""
    pos = -1
    for _ in range(n):
        pos = html.find("</p>", pos + 1)
        if pos == -1:
            return html
    cut = pos + len("</p>")
    return html[:cut] + "\n" + snippet + html[cut:]


def insert_early_calculator_cta(content, slug, lead):
    """Early calculator line after paragraph 2, food list / meal plan guide line after paragraph 5.

    The buyer (55+, reading a post first) rarely scrolls to the end-of-post CTA on long
    symptom posts; the first calculator link sat 1,100 to 1,500 words down (analysis 2026-10-03).
    """
    calc = (
        '<p class="early-calc-cta" style="background:#f8f6f0;border-left:4px solid #2d5016;'
        'padding:14px 18px;border-radius:0;font-size:1.05rem;line-height:1.6;">'
        f'{lead} <a href="/calculator.html#calculator-start" style="color:#2d5016;font-weight:600;" '
        f"onclick=\"try{{gtag('event','calculator_cta_early',{{event_category:'engagement',post:'{slug}'}})}}catch(e){{}}\">"
        "Get your daily numbers</a>, free, in about two minutes.</p>"
    )
    content = _insert_after_paragraph(content, 2, calc)
    guides = [(href, text) for href, text in GUIDE_LINKS if slug not in href and href not in content]
    if guides:
        links = " and our ".join(f'<a href="{href}">{text}</a>' for href, text in guides)
        content = _insert_after_paragraph(content, 6, f"<p>New to carnivore? Start with our {links}.</p>")
    return content


def stage_question_block(slug):
    """Stage question, January A/B on symptom posts (Brew 2026-12-08). Hidden until the variant
    script picks it. Answers travel as ?stage= with src=blog-q1s-, recorded in landing_page only;
    the calculator does not use them, so the helper line promises nothing about them."""

    def button(value, label):
        return (
            f'<a href="/calculator.html?stage={value}&amp;src=blog-q1s-{slug}#calculator-start" '
            'style="text-align:center;padding:12px 8px;'
            "background:#2d5016;color:#fff !important;font-weight:600;font-size:1.05rem;text-decoration:none;"
            'border-radius:4px;" '
            f"onclick=\"try{{gtag('event','blog_first_question_click',{{event_category:'engagement',"
            f"post:'{slug}',answer:'{value}',variant:'stage'}})}}catch(e){{}}\">{label}</a>"
        )

    return (
        '<div class="stage-question-cta" style="display:none;background:#f8f6f0;border-left:4px solid #2d5016;'
        'padding:16px 18px;margin:24px 0;line-height:1.5;">'
        '<div style="font-size:0.8rem;letter-spacing:0.06em;text-transform:uppercase;color:#5a5a4a;">'
        "Free Carnivore Calculator</div>"
        '<div style="font-size:1.15rem;font-weight:600;margin:6px 0 12px;">'
        "How far in are you?</div>"
        '<div style="display:flex;flex-direction:column;gap:10px;max-width:340px;margin-bottom:12px;">'
        f'{button("week1", "First week")}{button("month1", "First month")}'
        f'{button("3mo", "3+ months")}{button("notyet", "Not started yet")}</div>'
        '<div style="font-size:0.9rem;color:#5a5a4a;">A few quick questions give you protein, fat and '
        "calorie targets for your age, weight and goal, plus a sample day of meals. Free, about two "
        "minutes. Email required.</div>"
        "</div>"
    )


STAGE_AB_SCRIPT = (
    "<script>(function(){if(Date.now()<Date.parse('__START__T00:00:00-08:00'))return;"
    "try{var k='cw_q1_variant',v=localStorage.getItem(k);"
    "if(v!=='goal'&&v!=='stage'){v=Math.random()<0.5?'goal':'stage';localStorage.setItem(k,v);}"
    "}catch(e){v='goal';}"
    "if(v==='stage'){var g=document.querySelector('.first-question-cta'),s=document.querySelector('.stage-question-cta');"
    "if(g&&s){g.style.display='none';s.style.display='block';}}"
    "try{gtag('event','blog_first_question_impression',{event_category:'engagement',variant:v,"
    "post:location.pathname});}catch(e){}})();</script>"
)


def insert_first_question_block(content, slug, stage_ab=False):
    """Calculator's goal question after paragraph 1. Test XR-18.

    The tapped answer travels to the calculator as ?goal=, which CalculatorApp preselects.
    Labels and values match the calculator's own "What's Your Goal?" question.
    Built from divs, never <p>, so it cannot shift the paragraph counts other inserts rely on.
    Promise only what is free (targets plus a sample day) and say an email is required.
    """

    def button(value, label):
        return (
            f'<a href="/calculator.html?goal={value}&amp;src=blog-q1-{slug}#calculator-start" '
            'style="text-align:center;padding:12px 8px;'
            "background:#2d5016;color:#fff !important;font-weight:600;font-size:1.05rem;text-decoration:none;"
            'border-radius:4px;" '
            f"onclick=\"try{{gtag('event','blog_first_question_click',{{event_category:'engagement',"
            f"post:'{slug}',answer:'{value}'}})}}catch(e){{}}\">{label}</a>"
        )

    block = (
        '<div class="first-question-cta" style="background:#f8f6f0;border-left:4px solid #2d5016;'
        'padding:16px 18px;margin:24px 0;line-height:1.5;">'
        '<div style="font-size:0.8rem;letter-spacing:0.06em;text-transform:uppercase;color:#5a5a4a;">'
        "Free Carnivore Calculator</div>"
        '<div style="font-size:1.15rem;font-weight:600;margin:6px 0 12px;">'
        "What's your goal?</div>"
        '<div style="display:flex;flex-direction:column;gap:10px;max-width:340px;margin-bottom:12px;">'
        f'{button("lose", "Fat Loss")}{button("maintain", "Maintenance")}{button("gain", "Muscle Gain")}</div>'
        '<div style="font-size:0.9rem;color:#5a5a4a;">Your answer carries over. A few more questions '
        "give you protein, fat and calorie targets for your age, weight and goal, plus a sample day "
        "of meals. Free, about two minutes. Email required.</div>"
        "</div>"
    )
    if stage_ab:
        block = block + stage_question_block(slug) + STAGE_AB_SCRIPT.replace("__START__", load_stage_ab_start())
    return _insert_after_paragraph(content, 1, block)


def get_post_image_dims(image_url):
    """Read the actual pixel dimensions of a post's hero image so the
    HTML width/height attributes match reality (prevents CLS — the CSS
    already fixes on-page display size, this only fixes the browser's
    pre-load space reservation)."""
    if not image_url or not HAS_PILLOW:
        return DEFAULT_POST_IMAGE_DIMS
    if not image_url.startswith("/"):
        return DEFAULT_POST_IMAGE_DIMS
    img_path = PUBLIC_DIR / image_url.lstrip("/")
    if not img_path.exists():
        return DEFAULT_POST_IMAGE_DIMS
    try:
        with PILImage.open(img_path) as im:
            return im.size
    except Exception:
        return DEFAULT_POST_IMAGE_DIMS


SITE_FILTER = "cw"  # Set by --site flag. Never "all": that rendered KD posts into CW (ISSUE-035)


def load_blog_posts():
    """Load blog posts from JSON, filtered by site if set."""
    blog_posts_file = DATA_DIR / "blog_posts.json"

    if not blog_posts_file.exists():
        print("❌ blog_posts.json not found")
        return []

    with open(blog_posts_file, "r") as f:
        data = json.load(f)

    posts = data.get("blog_posts", [])
    if SITE_FILTER:
        posts = [p for p in posts if p.get("site", "cw") == SITE_FILTER]
    return posts


def markdown_to_html(markdown_text):
    """
    Convert markdown to HTML.
    Handles common markdown syntax without external dependencies.
    """
    if not markdown_text:
        return ""

    html = markdown_text

    # Links FIRST (before other conversions): [text](url) → <a href="url">text</a>
    html = re.sub(r"\[([^\]]+)\]\(([^\)]+)\)", r'<a href="\2">\1</a>', html)

    # Headers (## Header → <h2>Header</h2>)
    html = re.sub(r"^### (.+)$", r"<h3>\1</h3>", html, flags=re.MULTILINE)
    html = re.sub(r"^## (.+)$", r"<h2>\1</h2>", html, flags=re.MULTILINE)
    html = re.sub(r"^# (.+)$", r"<h1>\1</h1>", html, flags=re.MULTILINE)

    # Bold (**text** → <strong>text</strong>)
    html = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", html)

    # Italic (*text* → <em>text</em>)
    html = re.sub(r"(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)", r"<em>\1</em>", html)

    # Unordered lists (- item → <li>item</li>, wrapped in <ul>)
    # First, find blocks of list items
    lines = html.split("\n")
    in_list = False
    result_lines = []

    for line in lines:
        if line.strip().startswith("- "):
            if not in_list:
                result_lines.append("<ul>")
                in_list = True
            # Remove the leading dash and wrap in <li>
            item_text = line.strip()[2:]
            result_lines.append(f"<li>{item_text}</li>")
        else:
            if in_list:
                result_lines.append("</ul>")
                in_list = False
            result_lines.append(line)

    if in_list:
        result_lines.append("</ul>")

    html = "\n".join(result_lines)

    # Paragraphs (wrap non-tag lines in <p>)
    lines = html.split("\n")
    result_lines = []

    for line in lines:
        stripped = line.strip()
        # Skip empty lines or lines that are already HTML tags
        if not stripped:
            result_lines.append("")
        elif stripped.startswith("<") and stripped.endswith(">"):
            result_lines.append(line)
        elif (
            stripped.startswith("<h")
            or stripped.startswith("<ul")
            or stripped.startswith("</ul")
            or stripped.startswith("<li")
        ):
            result_lines.append(line)
        else:
            # Wrap in paragraph if not already wrapped
            if not line.strip().startswith("<p>"):
                result_lines.append(f"<p>{line.strip()}</p>")
            else:
                result_lines.append(line)

    return "\n".join(result_lines)


def setup_jinja():
    """Set up Jinja2 environment."""
    env = Environment(
        loader=FileSystemLoader(TEMPLATES_DIR), autoescape=select_autoescape(["html", "xml"])
    )

    # Add custom filters
    env.filters["wordcount"] = lambda s: len(s.split())
    env.filters["format_date"] = lambda d: d.replace("-", " ").title() if d else "Unknown"
    env.filters["long_date"] = lambda d: (
        datetime.strptime(d, "%Y-%m-%d").strftime("%B %d, %Y").replace(" 0", " ") if d else ""
    )
    env.filters["rss_date"] = lambda date_str: (
        datetime.strptime(date_str, "%Y-%m-%d").strftime("%a, %d %b %Y 00:00:00 GMT")
        if date_str
        else ""
    )

    return env


def find_related_posts(current_post, all_posts, n=3):
    """Find n related posts by shared tags and category, excluding self."""
    slug = current_post.get("slug", "")
    tags = set(current_post.get("tags", []))
    category = current_post.get("category", "")

    scored = []
    for post in all_posts:
        if not post.get("published", False):
            continue
        if post.get("slug", "") == slug:
            continue
        shared_tags = tags & set(post.get("tags", []))
        score = len(shared_tags) * 2 + (1 if post.get("category") == category else 0)
        if score > 0:
            scored.append((score, post))

    scored.sort(key=lambda x: x[0], reverse=True)
    # Fill up to n with recent posts if not enough tag matches
    result = [p for _, p in scored[:n]]
    if len(result) < n:
        recent = [p for p in sorted(all_posts, key=lambda x: x.get("date", ""), reverse=True)
                  if p.get("published") and p.get("slug") != slug and p not in result]
        result += recent[:n - len(result)]
    return result[:n]


EARLY_CTAS = load_early_ctas()
FIRST_QUESTION_POSTS = load_first_question_posts()
STAGE_AB_POSTS = load_first_question_posts("stage_ab_posts") & FIRST_QUESTION_POSTS
LOOK_A_ARTICLES, LOOK_A_HELD, LOOK_A_TOP_PICTURES = load_look_a()


def generate_blog_posts(env, posts, validator=None):
    """Generate individual blog post HTML files."""
    template = env.get_template("blog_post_template_2026.html")
    published_posts = [p for p in posts if p.get("published", False)]

    print(f"\n📄 Generating {len(published_posts)} blog post pages...")

    # Use passed validator or create new one
    if validator is None:
        validator = ContentValidator()

    blocked_count = 0
    fixed_count = 0

    for post in published_posts:
        # Get content directly from post data
        content = post.get("content", "")

        # GUARD: Skip posts with empty or whitespace-only content
        if not content or content.strip() == "":
            slug = post.get("slug", "UNKNOWN")
            print(f"⚠️  SKIPPED: {post['title'][:60]} - empty content (slug: {slug})")
            print(
                f"   This post is marked published but has no content. Set published: false in blog_posts.json"
            )
            continue

        # Convert markdown to HTML if content contains markdown syntax
        # Check for common markdown patterns: ##, **, -
        if "##" in content or "**" in content or re.search(r"^\s*-\s", content, re.MULTILINE):
            print(f"   🔄 Converting markdown to HTML: {post['title'][:50]}...")
            content = markdown_to_html(content)

        # Convert H1 tags to H2 in content (prevent multiple H1s per page)
        content = re.sub(r"<h1([^>]*)>", r"<h2\1>", content)
        content = re.sub(r"</h1>", r"</h2>", content)

        # Apply auto-linking to blog content (max 5 links per post)
        content = insert_wiki_links(content, max_links=5)
        if SITE_FILTER != "cw" or post.get("slug") not in LOOK_A_HELD | GUIDE_HELD:
            content = fix_organ_links(content)

        # Early calculator line for posts whose readers match the buyer (data/early_calc_cta.json)
        early_lead = EARLY_CTAS.get(post.get("slug"))
        if early_lead:
            content = insert_early_calculator_cta(content, post.get("slug"), early_lead)

        # Calculator's goal question near the top, XR-18 test posts only (data/first_question_cta.json).
        # Runs after the early line so that line's paragraph positions are unchanged.
        if post.get("slug") in FIRST_QUESTION_POSTS:
            content = insert_first_question_block(
                content, post.get("slug"), stage_ab=post.get("slug") in STAGE_AB_POSTS
            )

        # Prepare SEO data
        seo = post.get("seo", {})
        meta_description = seo.get("meta_description", "")
        keywords = ", ".join(post.get("tags", []))

        # Prepare author name (full names from personas)
        author_slug = post.get("author", "marcus")
        author_full_names = {
            "sarah": "Sarah Whitfield",
            "chloe": "Chloe Navarro",
            "marcus": "Marcus Cole"
        }
        author_name = author_full_names.get(author_slug, author_slug.title())

        # Render the template with post data
        post_image_width, post_image_height = get_post_image_dims(post.get("image"))
        look_a = LOOK_A_ARTICLES and post.get("slug") not in LOOK_A_HELD
        toc = []
        if look_a:
            content, toc = look_a_content(
                content,
                post.get("image_alt") or post.get("title"),
                post.get("image"),
                (post_image_width, post_image_height),
                from_top=post.get("slug") in LOOK_A_TOP_PICTURES,
            )
        rendered = template.render(
            look_a=look_a,
            toc=toc,
            title=post.get("title"),
            author=post.get("author"),
            author_name=author_name,
            author_title=(
                post.get("author_title")
                if SITE_FILTER != "cw" or post.get("slug") in LOOK_A_HELD | GUIDE_HELD
                else guide_title(post.get("author"), post.get("author_title"))
            ),
            date=post.get("date"),
            publish_date=post.get("date"),
            slug=post.get("slug"),
            content=content,
            post_image=post.get("image"),
            image_alt=post.get("image_alt") or post.get("title"),
            post_image_width=post_image_width,
            post_image_height=post_image_height,
            tags=post.get("tags", []),
            keywords=keywords,
            meta_description=meta_description,
            related_posts=find_related_posts(post, posts),
            sponsor_callout=post.get("sponsor_callout"),
            comments_enabled=post.get("comments_enabled", True),
            seo=seo,
            # Optional per-post SEO extras: date_modified bumps the Article
            # schema on content updates; faq ([{q, a}, ...]) must mirror a
            # visible FAQ section in the post body (Google requirement)
            date_modified=post.get("date_modified"),
            faq=post.get("faq"),
            sources=post.get("sources"),
        )

        # Validate content (warn-only — template output is source of truth)
        filename = f"{post['slug']}.html"
        is_valid, log_messages, corrected_filename = validator.validate_only(rendered, filename)

        if not is_valid:
            # Content blocked — template vars, bad JSON-LD, or insufficient content
            print(f"❌ BLOCKED: {post['title']} (validation failed)")
            blocked_count += 1
            continue

        if log_messages:
            issues = len([m for m in log_messages if "[AUTO-FIX]" in m])
            if issues > 0:
                fixed_count += 1  # Count as "had issues" for reporting

        # Write TEMPLATE OUTPUT to disk (not validator-modified version)
        # Pipeline Lockdown: one-way flow — template → disk, validator only warns
        final_filename = Path(corrected_filename).name
        post_file = BLOG_DIR / final_filename
        with open(post_file, "w") as f:
            f.write(rendered)

        print(f"✅ {post['title']}")


def generate_blog_index(env, posts):
    """Generate blog index/listing page."""
    template = env.get_template("blog_index_template.html")
    published_posts = [p for p in posts if p.get("published", False)]

    # Sort by date, newest first
    published_posts.sort(key=lambda p: p.get("date", ""), reverse=True)

    # Copies, so the stored posts keep their own title
    published_posts = [
        {**p, "author_title": guide_title(p.get("author"), p.get("author_title"))}
        for p in published_posts
    ]

    rendered = template.render(blog_posts=published_posts, total_posts=len(published_posts))

    # Write blog index to directory structure (clean URLs)
    blog_dir = PUBLIC_DIR / "blog"
    blog_dir.mkdir(exist_ok=True)
    blog_index = blog_dir / "index.html"
    with open(blog_index, "w") as f:
        f.write(rendered)

    print(f"✅ Blog index page generated ({len(published_posts)} posts)")


def update_sitemap(posts):
    """Update sitemap.xml with blog post URLs and main page dates.

    Uses XML parsing with deduplication to prevent duplicate URLs.
    Keeps most recent lastmod date for duplicates.
    """
    import xml.etree.ElementTree as ET
    from collections import OrderedDict

    # Register namespace to prevent ns0: prefix in output
    ET.register_namespace("", "http://www.sitemaps.org/schemas/sitemap/0.9")

    published_posts = [p for p in posts if p.get("published", False)]
    sitemap_file = PUBLIC_DIR / "sitemap.xml"

    if not sitemap_file.exists():
        print("⚠️  sitemap.xml not found, skipping update")
        return

    # Parse existing sitemap
    tree = ET.parse(sitemap_file)
    root = tree.getroot()
    ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}

    # Extract all URLs with deduplication (keep most recent lastmod)
    url_data = OrderedDict()

    for url_elem in root.findall("sm:url", ns):
        loc = url_elem.find("sm:loc", ns).text
        lastmod = (
            url_elem.find("sm:lastmod", ns).text
            if url_elem.find("sm:lastmod", ns) is not None
            else "2026-01-01"
        )
        changefreq = url_elem.find("sm:changefreq", ns)
        changefreq_text = changefreq.text if changefreq is not None else "monthly"
        priority = url_elem.find("sm:priority", ns)
        priority_text = priority.text if priority is not None else "0.8"

        # Keep URL with most recent lastmod (deduplication)
        if loc in url_data:
            existing_date = url_data[loc]["lastmod"]
            if lastmod > existing_date:
                url_data[loc] = {
                    "lastmod": lastmod,
                    "changefreq": changefreq_text,
                    "priority": priority_text,
                }
        else:
            url_data[loc] = {
                "lastmod": lastmod,
                "changefreq": changefreq_text,
                "priority": priority_text,
            }

    # Auto-discover ALL non-blog pages from disk — never rely on manual lists
    # This ensures no page is ever missing from the sitemap after a regeneration
    SITEMAP_EXCLUDE = {
        "404.html",
        "index.html",
        "report.html",
        "questionnaire.html",
        "wiki.html",  # Redirect page — canonical is /wiki/
    }
    SITEMAP_EXCLUDE_DIRS = {"components", "includes", "assets"}

    main_pages = [
        ("https://carnivoreweekly.com/", "public/index.html"),
        ("https://carnivoreweekly.com/channels.html", "public/channels.html"),
        ("https://carnivoreweekly.com/wiki/", "public/wiki/index.html"),
        ("https://carnivoreweekly.com/calculator.html", "public/calculator.html"),
        ("https://carnivoreweekly.com/archive.html", "public/archive.html"),
        ("https://carnivoreweekly.com/about/", "public/about/index.html"),
        ("https://carnivoreweekly.com/blog/", "public/blog/index.html"),
        ("https://carnivoreweekly.com/privacy.html", "public/privacy.html"),
        ("https://carnivoreweekly.com/the-lab.html", "public/the-lab.html"),
    ]

    # Also scan public/ for any top-level HTML pages not in the list above
    known_urls = {url for url, _ in main_pages}
    public_dir = PROJECT_ROOT / "public"
    for html_file in public_dir.glob("*.html"):
        if html_file.name in SITEMAP_EXCLUDE:
            continue
        # Check it's a real page (has <head> tag)
        try:
            content = html_file.read_text(encoding="utf-8", errors="ignore")[:2000]
            if "<head" not in content:
                continue
            if 'http-equiv="refresh"' in content or "http-equiv='refresh'" in content:
                continue  # Redirect stub — GSC flags "Page with redirect"
            if 'name="robots"' in content and "noindex" in content:
                continue  # GSC flags "Excluded by 'noindex' tag"
        except Exception:
            continue
        candidate_url = f"https://carnivoreweekly.com/{html_file.name}"
        if candidate_url not in known_urls:
            main_pages.append((candidate_url, f"public/{html_file.name}"))

    for url, file_path in main_pages:
        full_path = PROJECT_ROOT / file_path
        if full_path.exists():
            # Get file modification time
            mtime = os.path.getmtime(full_path)
            lastmod = datetime.fromtimestamp(mtime).strftime("%Y-%m-%d")
            if url in url_data:
                # Never roll lastmod backward. Local mtime is unreliable — a fresh
                # clone, a checkout, or a page last edited on another machine all
                # give an mtime older than the date already committed in the
                # sitemap, and regenerating must not undo that.
                url_data[url]["lastmod"] = max(url_data[url]["lastmod"], lastmod)
            else:
                # Page exists on disk but missing from sitemap — ADD IT
                priority = "1.0" if url == "https://carnivoreweekly.com/" else "0.7"
                url_data[url] = {"lastmod": lastmod, "changefreq": "weekly", "priority": priority}

    # Update blog post URLs from published posts
    for post in published_posts:
        slug = post.get("slug", "")
        url = f"https://carnivoreweekly.com/blog/{slug}.html"

        # Extract date from slug (YYYY-MM-DD)
        date_match = re.match(r"(\d{4}-\d{2}-\d{2})", slug)
        lastmod = date_match.group(1) if date_match else post.get("date", "2026-01-01")

        # Add or update blog post URL. The slug date is the publish date, so it
        # is a floor, not the truth: a post edited after publication already has
        # a newer lastmod in the sitemap and keeps it.
        if url in url_data:
            url_data[url] = {
                "lastmod": max(url_data[url]["lastmod"], lastmod),
                "changefreq": "monthly",
                "priority": "0.8",
            }
        else:
            url_data[url] = {"lastmod": lastmod, "changefreq": "monthly", "priority": "0.8"}

    # Auto-discover orphan blog posts — HTML files on disk not in blog_posts.json
    # This prevents sitemap gaps when HTML files exist outside the normal pipeline
    blog_dir = PUBLIC_DIR / "blog"
    BLOG_SITEMAP_EXCLUDE = {"index.html"}
    if blog_dir.exists():
        for html_file in sorted(blog_dir.glob("*.html")):
            if html_file.name in BLOG_SITEMAP_EXCLUDE:
                continue
            candidate_url = f"https://carnivoreweekly.com/blog/{html_file.name}"
            if candidate_url not in url_data:
                try:
                    content = html_file.read_text(encoding="utf-8", errors="ignore")[:2000]
                    if "<head" not in content:
                        continue
                    if 'http-equiv="refresh"' in content or "http-equiv='refresh'" in content:
                        continue  # Skip redirect pages — GSC marks them as "Page with redirect"
                except Exception:
                    continue
                date_match = re.match(r"(\d{4}-\d{2}-\d{2})", html_file.name)
                lastmod = date_match.group(1) if date_match else "2026-01-01"
                url_data[candidate_url] = {"lastmod": lastmod, "changefreq": "monthly", "priority": "0.8"}
                print(f"  ℹ️  Orphan blog post added to sitemap: {html_file.name}")

    # Remove any URL whose on-disk file is a redirect stub or noindex page
    # (covers top-level pages AND blog posts — GSC flags both as sitemap errors)
    urls_to_remove = []
    site_prefix = "https://carnivoreweekly.com/"
    for url in url_data:
        if not url.startswith(site_prefix) or not url.endswith(".html"):
            continue
        filepath = PUBLIC_DIR / url[len(site_prefix):]
        if filepath.exists():
            try:
                snippet = filepath.read_text(encoding="utf-8", errors="ignore")[:2000]
                if 'http-equiv="refresh"' in snippet or "http-equiv='refresh'" in snippet:
                    urls_to_remove.append(url)
                elif 'name="robots"' in snippet and "noindex" in snippet:
                    urls_to_remove.append(url)
            except Exception:
                pass
    for url in urls_to_remove:
        del url_data[url]
    if urls_to_remove:
        print(f"  ℹ️  Removed {len(urls_to_remove)} redirect/noindex pages from sitemap")

    # Create new sitemap XML with deduplicated URLs
    new_root = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")

    for loc, data in url_data.items():
        url_elem = ET.SubElement(new_root, "url")
        ET.SubElement(url_elem, "loc").text = loc
        ET.SubElement(url_elem, "lastmod").text = data["lastmod"]
        ET.SubElement(url_elem, "changefreq").text = data["changefreq"]
        ET.SubElement(url_elem, "priority").text = data["priority"]

    # Format XML with indentation
    ET.indent(new_root, space="    ")
    new_tree = ET.ElementTree(new_root)

    # Write to file
    with open(sitemap_file, "wb") as f:
        f.write(b'<?xml version="1.0" encoding="UTF-8"?>\n')
        new_tree.write(f, encoding="utf-8", xml_declaration=False)

    # Count blog posts
    blog_count = len([url for url in url_data.keys() if "/blog/" in url])

    print(f"✅ Sitemap updated with {len(url_data)} unique URLs ({blog_count} blog posts)")
    print(f"   Deduplication: Prevented duplicate entries")


def generate_rss_feed(env, posts):
    """Generate RSS feed XML file."""
    template = env.get_template("feed_template.xml")
    published_posts = [p for p in posts if p.get("published", False)]

    # Sort by date, newest first
    published_posts.sort(key=lambda p: p.get("date", ""), reverse=True)

    # Use the most recent post date as build date
    build_date = (
        published_posts[0].get("date", "")
        if published_posts
        else datetime.now().strftime("%Y-%m-%d")
    )

    rendered = template.render(blog_posts=published_posts, build_date=build_date)

    # Write RSS feed
    feed_file = PUBLIC_DIR / "feed.xml"
    with open(feed_file, "w") as f:
        f.write(rendered)

    print(f"✅ RSS feed generated ({len(published_posts)} posts)")


def main():
    """Main execution."""
    global SITE_FILTER
    parser = argparse.ArgumentParser(description="Generate blog HTML pages")
    parser.add_argument("--site", choices=["cw", "kd"], default="cw",
                        help="Site to render (default: cw). PescoDial uses pescodial/scripts/generate_pd_site.py")
    args = parser.parse_args()
    SITE_FILTER = args.site

    site_label = args.site.upper()
    print("=" * 50)
    print(f"🚀 Generating Blog Pages [{site_label}]")
    print("=" * 50)

    # Load blog posts
    posts = load_blog_posts()
    if not posts:
        print("⚠️  No blog posts found")
        return

    # Set up Jinja2
    env = setup_jinja()

    # Initialize validator once for all operations
    validator = ContentValidator()

    # Generate individual post pages (with validation)
    generate_blog_posts(env, posts, validator)

    # Blog index, RSS, and sitemap are CW-specific (hardcoded carnivoreweekly.com paths).
    # Skip them for non-CW sites to prevent overwriting CW's live files.
    if SITE_FILTER and SITE_FILTER != "cw":
        print(f"\n⏭️  Skipping blog index/RSS/sitemap (site={SITE_FILTER}, CW-only assets)")
        print(f"   Use ketodial/scripts/generate_kd_blog.py for KD blog generation")
    else:
        generate_blog_index(env, posts)
        generate_rss_feed(env, posts)
        # Hand-kept pages (about, wiki, shop...) carry the same menu and footer
        import sync_look_a_shell

        sync_look_a_shell.main()
        update_sitemap(posts)

    print("\n" + "=" * 50)
    print("✅ Blog generation complete!")
    print("=" * 50)

    # Print validation summary and write logs
    if validator.log_messages:
        validator.print_summary()
        validator.write_log()


if __name__ == "__main__":
    main()
