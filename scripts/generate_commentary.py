#!/usr/bin/env python3
"""
Generate Editorial Commentary for Content of the Week
Assigns videos to writers (Sarah, Marcus, Chloe) and generates humanized commentary.
Uses writer memory from Supabase and local context for cross-referencing.
"""

import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timedelta
from pathlib import Path
from dotenv import load_dotenv
from anthropic import Anthropic

# Load environment variables from project root
PROJECT_ROOT = Path(__file__).parent.parent
load_dotenv(PROJECT_ROOT / ".env", override=True)

# Add scripts/ to path for fetch_writer_context import
sys.path.insert(0, str(PROJECT_ROOT / "scripts"))

# Initialize Claude
client = Anthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))

# Project paths
YOUTUBE_DATA_PATH = PROJECT_ROOT / "data" / "youtube_data.json"
OUTPUT_PATH = PROJECT_ROOT / "data" / "content-of-the-week.json"
SEEN_IDS_PATH = PROJECT_ROOT / "data" / "seen_video_ids.json"
SEEN_IDS_MAX_AGE_DAYS = 28  # Forget videos older than this so they can resurface eventually

# Video selection — editorial model requires community signal
MIN_COMMENTS_FOR_SELECTION = 5

# Creator diversity — stop the homepage from becoming one creator's highlight reel.
# The mega-channels (Steak and Butter Gal, Shawn Baker, etc.) dominate engagement,
# so without a cap they take most of the 6 slots. These constraints spread the
# picks across distinct voices and deliberately surface smaller channels.
MAX_VIDEOS_PER_CREATOR = 1   # each creator gets at most this many of the 6 slots
RESERVED_MIDTIER_SLOTS = 2   # slots held for creators OUTSIDE the top-N by weekly views
MIDTIER_RANK_THRESHOLD = 10  # "mega-channel" = ranked in the top 10 by weekly views

# Import channel blocklist for selection-time filtering
try:
    from youtube_collector import is_blocked_channel
except ImportError:

    def is_blocked_channel(name):
        return False, None


# Writer personas
WRITERS = {
    "Sarah": "Evidence-based researcher. Focuses on science, mechanisms, metabolic health.",
    "Marcus": "Performance coach. Direct, action-oriented, practical advice.",
    "Chloe": "Community voice. Casual tone, reads trends, understands social dynamics.",
}


def load_writer_context(writer_name):
    """Load writer context from Supabase (memories, past articles, team articles).
    Falls back to local-only context if Supabase is unavailable.
    Uses signal-based timeout to prevent hanging on Supabase connection."""
    import signal

    def _timeout_handler(signum, frame):
        raise TimeoutError("Supabase connection timed out")

    try:
        # Set 10s timeout — import triggers module-level create_client()
        old_handler = signal.signal(signal.SIGALRM, _timeout_handler)
        signal.alarm(10)

        from fetch_writer_context import (
            fetch_writer_context,
            format_context_for_prompt,
        )

        context = fetch_writer_context(writer_name.lower())
        signal.alarm(0)  # Cancel timeout
        signal.signal(signal.SIGALRM, old_handler)

        if "error" not in context:
            formatted = format_context_for_prompt(context)
            # Append wiki topics (not included in fetch_writer_context)
            formatted += _build_wiki_context()
            print(f"   ✓ Loaded {writer_name} memory from Supabase")
            return formatted
        else:
            print(f"   ⚠ Supabase returned error for {writer_name}: {context.get('error')}")
    except Exception as e:
        signal.alarm(0)  # Cancel any pending alarm
        print(f"   ⚠ Could not load {writer_name} memory from Supabase: {e}")

    # Fallback: minimal local-only context
    return build_local_context(writer_name)


def build_local_context(writer_name):
    """Build minimal writer context from local JSON files when Supabase is unavailable."""
    context = f"\n# CONTEXT FOR {writer_name.upper()}\n\n"

    # Load published blog posts for linking
    blog_path = PROJECT_ROOT / "data" / "blog_posts.json"
    if blog_path.exists():
        blog_data = json.loads(blog_path.read_text())
        posts = [p for p in blog_data.get("blog_posts", [])[:30] if p.get("published")]
        # Show this writer's recent posts
        own_posts = [p for p in posts if p.get("author", "").lower() == writer_name.lower()]
        if own_posts:
            context += "## Your Recent Articles\n"
            for p in own_posts[:5]:
                context += f"- /blog/{p['slug']}.html — {p['title']}\n"
        # Show team posts
        team_posts = [p for p in posts if p.get("author", "").lower() != writer_name.lower()]
        if team_posts:
            context += "\n## Teammate Articles (cross-reference these)\n"
            for p in team_posts[:10]:
                author = p.get("author", "").title()
                context += f"- /blog/{p['slug']}.html — {p['title']} (by {author})\n"

    # Add wiki topics
    context += _build_wiki_context()

    return context


def _build_wiki_context():
    """Build wiki topics section from wiki-keywords.json."""
    wiki_path = PROJECT_ROOT / "data" / "wiki-keywords.json"
    if not wiki_path.exists():
        return ""

    wiki_data = json.loads(wiki_path.read_text())
    keywords = wiki_data.get("keyword_map", {})

    # Get unique wiki pages (deduplicate by URL)
    seen = set()
    wiki_topics = []
    for kw, url in keywords.items():
        if url not in seen and len(kw) > 3:
            seen.add(url)
            wiki_topics.append(f"- {url} — {kw}")

    if not wiki_topics:
        return ""

    result = "\n## Wiki Topics (link when relevant)\n"
    result += "\n".join(wiki_topics[:15]) + "\n"
    return result


def store_commentary_memory(writer_name, video_title, commentary):
    """Store generated commentary as a new memory for the writer.
    Non-critical: never blocks commentary generation."""
    try:
        from supabase import create_client

        supabase_url = os.environ.get("SUPABASE_URL")
        supabase_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
        if not supabase_url or not supabase_key:
            return

        sb = create_client(supabase_url, supabase_key)

        # Get writer_id
        writer_result = sb.table("writers").select("id").eq("slug", writer_name.lower()).execute()
        if not writer_result.data:
            return

        writer_id = writer_result.data[0]["id"]

        sb.table("writer_memory_log").insert(
            {
                "writer_id": writer_id,
                "memory_type": "pattern_identified",
                "title": f"Commentary: {video_title[:80]}",
                "description": commentary[:300],
                "content": commentary[:300],
                "source": "direct_learning",
                "tags": ["commentary", "video-reaction", "weekly"],
                "relevance_score": 0.70,
                "impact_category": "engagement_boost",
                "implementation_status": "implemented",
            }
        ).execute()
        print(f"   ✓ Stored memory for {writer_name}")
    except Exception as e:
        print(f"   ⚠ Could not store memory for {writer_name}: {e}")


def load_seen_video_ids():
    """Load previously featured video IDs, pruning entries older than SEEN_IDS_MAX_AGE_DAYS."""
    if not SEEN_IDS_PATH.exists():
        return set()
    try:
        data = json.loads(SEEN_IDS_PATH.read_text())
        cutoff = (datetime.now() - timedelta(days=SEEN_IDS_MAX_AGE_DAYS)).strftime("%Y-%m-%d")
        return {entry["video_id"] for entry in data if entry.get("featured_on", "") >= cutoff}
    except Exception:
        return set()


def save_seen_video_ids(newly_featured):
    """Append newly featured video IDs to the seen log."""
    existing = []
    if SEEN_IDS_PATH.exists():
        try:
            existing = json.loads(SEEN_IDS_PATH.read_text())
        except Exception:
            existing = []
    today = datetime.now().strftime("%Y-%m-%d")
    existing_ids = {e["video_id"] for e in existing}
    for video_id in newly_featured:
        if video_id not in existing_ids:
            existing.append({"video_id": video_id, "featured_on": today})
    SEEN_IDS_PATH.write_text(json.dumps(existing, indent=2))


def load_youtube_data():
    """Load current YouTube data"""
    with open(YOUTUBE_DATA_PATH, "r") as f:
        return json.load(f)


# Function words that are strong signals of a non-English (but Latin-script)
# language — Portuguese, Spanish, French, German, Italian. We only drop a video
# when several of these appear, so an English title with one loanword survives.
_NON_ENGLISH_MARKERS = {
    "que", "não", "nao", "para", "com", "você", "voce", "só", "muito", "isso",
    "está", "esta", "também", "tambem", "dos", "das", "uma", "seu", "sua",
    "el", "los", "las", "una", "por", "más", "mas", "este", "cómo", "qué",
    "pour", "avec", "être", "dans", "très", "vous", "cette", "sans", "leur",
    "und", "ich", "nicht", "für", "fur", "mit", "über", "uber", "auch", "sehr",
    "che", "per", "sono", "questo", "come", "anche", "della", "sono",
}

# Unicode ranges that never appear in English — any hit means non-English.
_NON_LATIN_RANGES = (
    (0x0400, 0x04FF),  # Cyrillic
    (0x0600, 0x06FF),  # Arabic
    (0x0590, 0x05FF),  # Hebrew
    (0x0E00, 0x0E7F),  # Thai
    (0x0900, 0x097F),  # Devanagari
    (0x3040, 0x30FF),  # Hiragana + Katakana
    (0x4E00, 0x9FFF),  # CJK
    (0xAC00, 0xD7AF),  # Hangul
)


def _is_english(text):
    """Conservative English check on a video's title + description.

    Returns False only when we're fairly confident the content is non-English:
    any non-Latin script, OR two-plus non-English function words, OR a heavy
    accent load paired with at least one foreign marker. This keeps the
    homepage English-only without dropping legitimate English titles that
    happen to include an accented name or a single loanword.
    """
    if not text:
        return True  # nothing to judge — don't discard on absence of signal

    for ch in text:
        code = ord(ch)
        for lo, hi in _NON_LATIN_RANGES:
            if lo <= code <= hi:
                return False

    lowered = text.lower()

    # These characters effectively never appear in English — one is enough.
    # (ã/õ Portuguese, ñ Spanish, ¿¡ Spanish punctuation.)
    if any(c in "ãõñ¿¡" for c in lowered):
        return False

    words = re.findall(r"[a-zà-öø-ÿ]+", lowered)
    marker_hits = sum(1 for w in words if w in _NON_ENGLISH_MARKERS)
    if marker_hits >= 2:
        return False

    # Softer accents (á é í ó ú ê ç …) do show up in English loanwords and
    # names, so a couple alone shouldn't disqualify. But two-plus accents
    # alongside a foreign function word, or an accent-saturated string, is
    # non-English. "Café" / "naïve" (accents, no marker) stay English.
    letters = [c for c in lowered if c.isalpha()]
    if letters:
        accented = sum(1 for c in letters if c in "àáâäåçèéêëìíîïòóôöùúûüýÿ")
        ratio = accented / len(letters)
        if accented >= 2 and marker_hits >= 1:
            return False
        if ratio > 0.12:
            return False

    return True


def _select_diverse(qualified, target=6):
    """Pick `target` videos from engagement-ranked `qualified` while spreading
    them across creators.

    Two constraints, applied in order:
      1. Reserve RESERVED_MIDTIER_SLOTS for creators ranked outside the top
         MIDTIER_RANK_THRESHOLD by weekly views (surfaces smaller channels).
      2. No creator gets more than MAX_VIDEOS_PER_CREATOR slots.

    `qualified` is assumed already sorted by engagement (highest first), so
    within each pass we keep that ordering and just skip anything that would
    violate a constraint.
    """
    selected = []
    used = Counter()

    def _take(video):
        selected.append(video)
        used[video["creator"]] += 1

    # Pass 1 — fill the reserved mid-tier slots with the top-engagement videos
    # from smaller creators (rank outside the top N).
    midtier_taken = 0
    for v in qualified:
        if midtier_taken >= RESERVED_MIDTIER_SLOTS or len(selected) >= target:
            break
        if v["creator_rank"] > MIDTIER_RANK_THRESHOLD and used[v["creator"]] < MAX_VIDEOS_PER_CREATOR:
            _take(v)
            midtier_taken += 1

    # Pass 2 — fill remaining slots by engagement, honoring the per-creator cap.
    for v in qualified:
        if len(selected) >= target:
            break
        if v in selected:
            continue
        if used[v["creator"]] < MAX_VIDEOS_PER_CREATOR:
            _take(v)

    # Pass 3 — if the cap left us short (few creators available this week),
    # relax it and fill by engagement so we still ship a full lineup.
    if len(selected) < target:
        for v in qualified:
            if len(selected) >= target:
                break
            if v not in selected:
                _take(v)

    return selected


def get_top_6_videos(data):
    """Select top 6 videos ranked by engagement, requiring minimum comment count.

    Videos with fewer than MIN_COMMENTS_FOR_SELECTION comments are deprioritized
    because the editorial model depends on community reactions. Engagement score
    weights comments highest (editorial value), then likes, then views.
    """
    # Flatten all videos from all creators
    all_videos = []
    # top_creators is pre-sorted by weekly views, so the index is the creator's rank
    # (rank 1 = biggest channel). We use it to hold slots for smaller creators below.
    for creator_rank, creator in enumerate(data.get("top_creators", []), start=1):
        for video in creator.get("videos", []):
            stats = video.get("statistics", {})
            comment_count = stats.get("comment_count", 0)
            like_count = stats.get("like_count", 0)
            view_count = stats.get("view_count", 0)
            all_videos.append(
                {
                    "video_id": video["video_id"],
                    "title": video["title"],
                    "creator": creator["channel_name"],
                    "creator_rank": creator_rank,
                    "views": view_count,
                    "comment_count": comment_count,
                    "duration_seconds": video.get("duration_seconds", 0),
                    "description": video.get("description", "")[:300],
                    "comments_sample": [
                        {"text": c["text"], "likes": c.get("likes", 0)}
                        for c in video.get("top_comments", [])[:10]
                    ],
                    "_engagement": comment_count * 2 + like_count + (view_count / 1000),
                }
            )

    # Filter out blocked channels (safety net — collector should catch these upstream)
    pre_filter = len(all_videos)
    all_videos = [v for v in all_videos if not is_blocked_channel(v["creator"])[0]]
    if len(all_videos) < pre_filter:
        print(f"   ✗ Filtered {pre_filter - len(all_videos)} videos from blocklisted channels")

    # Filter out previously featured videos
    seen_ids = load_seen_video_ids()
    pre_seen = len(all_videos)
    all_videos = [v for v in all_videos if v["video_id"] not in seen_ids]
    if len(all_videos) < pre_seen:
        print(f"   ✗ Filtered {pre_seen - len(all_videos)} already-featured videos")

    # Filter shorts — require minimum 5 minutes (300 seconds)
    # Videos with duration_seconds=0 are unknown length; filter those too if title looks like a Short
    pre_dur = len(all_videos)

    def _is_short(v):
        dur = v.get("duration_seconds", 0)
        if dur > 0 and dur < 300:
            return True
        # Hashtag-heavy titles with no duration stored → likely a Short
        title = v.get("title", "")
        hashtag_count = title.count("#")
        if dur == 0 and hashtag_count >= 3:
            return True
        return False
    all_videos = [v for v in all_videos if not _is_short(v)]
    if len(all_videos) < pre_dur:
        print(f"   ✗ Filtered {pre_dur - len(all_videos)} shorts/short-form videos (< 5 min)")

    # Filter non-English videos — the homepage and blogs are English-only
    pre_lang = len(all_videos)
    all_videos = [
        v for v in all_videos
        if _is_english(f"{v.get('title', '')} {v.get('description', '')}")
    ]
    if len(all_videos) < pre_lang:
        print(f"   ✗ Filtered {pre_lang - len(all_videos)} non-English videos")

    # Split by comment threshold
    qualified = [v for v in all_videos if v["comment_count"] >= MIN_COMMENTS_FOR_SELECTION]
    unqualified = [v for v in all_videos if v["comment_count"] < MIN_COMMENTS_FOR_SELECTION]

    # Rank qualified by engagement score (comments weighted highest)
    qualified.sort(key=lambda v: v["_engagement"], reverse=True)

    selected = _select_diverse(qualified, target=6)

    # Backfill if the diversity pass couldn't find 6 qualified videos
    if len(selected) < 6:
        shortfall = 6 - len(selected)
        unqualified.sort(key=lambda v: v["views"], reverse=True)
        # Backfill also respects the per-creator cap so a single creator can't
        # sneak extra slots in through the low-comment pool.
        used = Counter(v["creator"] for v in selected)
        backfill = []
        for v in unqualified:
            if len(backfill) >= shortfall:
                break
            if used[v["creator"]] < MAX_VIDEOS_PER_CREATOR:
                backfill.append(v)
                used[v["creator"]] += 1
        print(
            f"   ⚠ Only {len(qualified)} videos had {MIN_COMMENTS_FOR_SELECTION}+ comments, "
            f"filling {len(backfill)} slots from lower-comment videos"
        )
        selected.extend(backfill)

    # Clean up internal scoring field
    for v in selected:
        v.pop("_engagement", None)

    return selected


def assign_writer(index):
    """Rotate writers across videos"""
    writer_list = ["Chloe", "Sarah", "Chloe", "Sarah", "Marcus", "Sarah"]
    return writer_list[index % 6]


def assign_heat_badge(views, index):
    """Assign heat badge based on views and position"""
    if views > 100000:
        return "🔥🔥 Trending"
    elif views > 40000:
        return "🔥 Science"
    elif index == 3:
        return "🔥🔥 Mental Health"
    elif index == 4:
        return "🔥 Motivation"
    elif index == 5:
        return "🔥 Recipe"
    else:
        return "🔥 Success Story"


def markdown_links_to_html(text):
    """Convert any markdown [text](url) links to HTML <a> tags."""
    import re

    return re.sub(r"\[([^\]]+)\]\(([^)]+)\)", r'<a href="\2">\1</a>', text)


def humanize_text(text):
    """Apply humanization rules to remove AI tells"""
    import re

    # Convert any stray markdown links to HTML
    text = markdown_links_to_html(text)

    replacements = {
        # AI tell phrases
        "utilize": "use",
        "Utilize": "Use",
        "leverage": "use",
        "Leverage": "Use",
        "facilitate": "help",
        "Facilitate": "Help",
        "robust": "solid",
        "Robust": "Solid",
        "comprehensive": "complete",
        "Comprehensive": "Complete",
        "delve into": "explore",
        "Delve into": "Explore",
        "navigate": "handle",
        "Navigate": "Handle",
        "landscape": "scene",
        "Landscape": "Scene",
        # Remove excessive formality
        "in order to": "to",
        "In order to": "To",
        "prior to": "before",
        "Prior to": "Before",
        "subsequent to": "after",
        "Subsequent to": "After",
    }

    for old, new in replacements.items():
        text = text.replace(old, new)

    # Remove em-dashes. A comma reads right mid-sentence; a period left broken
    # sentences with lowercase starts on the home page (fixed 2026-12-31)
    text = re.sub(r"\s*—\s*", ", ", text)

    # Markdown emphasis shows up as literal asterisks in the page
    text = re.sub(r"\*+([^*\n]+)\*+", r"\1", text)

    # Fix double periods
    while ".." in text:
        text = text.replace("..", ".")

    # Fix spacing issues
    text = text.replace(".  ", ". ")

    return text


# Sarah is a guide, never a coach, and no writer has clients (Brew, 2026-10-20)
COACH_CLAIM = r"\b(coaching|my clients?|clients? (of mine|I)|(I|I've|I have) coach(ed)?|as a coach)\b"


def shorten_take(text, limit=2):
    """Drop sentences that claim coaching or clients, then keep the first two."""
    import re

    parts = re.split(r"(?<=[.!?])\s+(?=[A-Z\"'<])", " ".join(text.split()))
    return " ".join([p for p in parts if not re.search(COACH_CLAIM, p, re.I)][:limit])


def generate_commentary(video, writer, previous_commentaries=None):
    """Generate editorial commentary using Claude with humanization and memory"""
    writer_persona = WRITERS[writer]

    # Load full writer context (memories + articles + wiki)
    writer_context = load_writer_context(writer)

    prompt = f"""You are {writer}, a writer for Carnivore Weekly. {writer_persona}

{writer_context}

Write exactly 2 short sentences (45 words at most) of editorial commentary for this video.
Never mention coaching, clients or people you have coached.

HUMANIZATION REQUIREMENTS (CRITICAL):
- NO AI tells: "delve", "landscape", "robust", "utilize", "facilitate", "leverage"
- NO formal jargon: "comprehensive", "holistic", "synergy", "paradigm"
- NO em-dashes (use periods or commas instead)
- Sound like talking to a friend, not writing an essay
- Use contractions where natural (it's, don't, can't)
- Be direct and specific (not vague generalizations)

VARIETY REQUIREMENTS (CRITICAL):
- Vary your opening. Never start two commentaries the same way.
- Mix it up: start with a question, a bold claim, a community observation, a personal reference.
- Don't reuse sentence structures or framing patterns from previous commentary.

SOFT-CONVERSION APPROACH:
- If mentioning products/supplements, use natural context (not sales pitches)
- Share what works, don't pressure
- "Some people find X helpful" > "You need to buy X"
- Trust the reader to make their own decisions

CONTENT REQUIREMENTS:
- React to what the COMMUNITY is saying in the comments (if available)
- Quote or paraphrase specific comments when interesting
- Reference your own past writing if the topic connects ("I covered this in...")
- Mention teammates' articles when relevant ("Marcus had a great take on...")
- Naturally mention wiki topics when the video touches on them
- Explain why this video matters to the carnivore world
- Use short sentences (vary length for rhythm)

LINKING RULES:
- You may reference blog posts or wiki topics from the context above
- CRITICAL: Write links as HTML, NOT markdown. Commentary is inserted into HTML templates.
  CORRECT: <a href="/blog/2026-02-08-strength-gains.html">strength gains</a>
  WRONG:   [strength gains](/blog/2026-02-08-strength-gains.html)
- Use natural phrasing: "check out our <a href="...">dairy guide</a>"
- Only reference content that genuinely relates to the video topic
- Don't force links, only include if they add real value
- Keep it to 0-1 references max (this is short commentary, not an article)

Video Details:
Title: {video['title']}
Creator: {video['creator']}
Views: {video['views']:,}
Description: {video['description']}
"""

    # Add comments section only if there are comments
    comments = video.get("comments_sample", [])
    if comments:
        comments_text = chr(10).join(
            f"- [{c.get('likes', 0)} likes] {c['text']}" for c in comments[:10]
        )
        prompt += f"""
Top Community Comments (react to these):
{comments_text}
"""
    else:
        prompt += """
(No community comments available yet — focus on the video content itself)
"""

    # Add previous commentaries from this batch to prevent repetition
    if previous_commentaries:
        prev_text = chr(10).join(
            f"- \"{c[:120]}...\"" for c in previous_commentaries
        )
        prompt += f"""
You already wrote this commentary earlier in this batch. Do NOT repeat your opening structure, framing,
or sentence patterns:
{prev_text}
"""

    prompt += """Write ONLY the commentary text (no labels, no intro). Make it sound human."""

    response = client.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=300,
        messages=[{"role": "user", "content": prompt}],
    )

    commentary = response.content[0].text.strip()

    # Post-processing humanization pass
    commentary = shorten_take(humanize_text(commentary))

    return commentary


def create_editorial_title(original_title):
    """Simplify video title for editorial purposes"""
    # Remove extra dots, clean up formatting
    title = original_title.replace("..", "").strip()

    # If title is already good, return it
    if len(title) < 60 and not title.endswith("..."):
        return title

    # Otherwise keep original
    return original_title


def main():
    print("🎨 Generating Editorial Commentary...")

    # Load data
    youtube_data = load_youtube_data()
    videos = get_top_6_videos(youtube_data)

    print(f"   Found {len(videos)} videos")

    # Generate commentary for each video
    featured_videos = []
    writer_batch_history = {}  # Track previous commentaries per writer

    for i, video in enumerate(videos):
        writer = assign_writer(i)
        print(f"   {i+1}. {video['title'][:50]}... (assigned to {writer})")

        # Pass previous commentaries from this writer to avoid repetition
        prev = writer_batch_history.get(writer, [])
        commentary = generate_commentary(video, writer, previous_commentaries=prev if prev else None)

        # Track this writer's output for future calls in this batch
        writer_batch_history.setdefault(writer, []).append(commentary)

        # Store commentary as memory for future runs
        store_commentary_memory(writer, video["title"], commentary)

        # Create editorial title
        editorial_title = create_editorial_title(video["title"])

        # Assign heat badge
        heat_badge = assign_heat_badge(video["views"], i)

        featured_videos.append(
            {
                "video_id": video["video_id"],
                "title": video.get("title", editorial_title),
                "creator": video.get("creator", ""),
                "thumbnail_url": video.get(
                    "thumbnail_url",
                    f"https://i.ytimg.com/vi/{video['video_id']}/mqdefault.jpg",
                ),
                "views": video.get("views", 0),
                "editorial_title": editorial_title,
                "heat_badge": heat_badge,
                "commentary": commentary,
                "curator": writer,
            }
        )

    # Create output
    output = {
        "week": datetime.now().strftime("%Y-%m-%d"),
        "updated_by": "Agent System (Sarah, Marcus, Chloe)",
        "featured_videos": featured_videos,
    }

    # Save
    with open(OUTPUT_PATH, "w") as f:
        json.dump(output, f, indent=2)

    # Record featured video IDs so they won't repeat next run
    save_seen_video_ids([v["video_id"] for v in featured_videos])
    print(f"   ✓ Saved to {OUTPUT_PATH}")
    print("")


if __name__ == "__main__":
    main()
