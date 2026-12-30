#!/usr/bin/env python3
"""
Give each blog post without a picture a good one (Brew, 2026-12-27).

For each post with status "ready" or "published" that has no image field:
  1. Use a photo we already own when one shows the right food. Only photos in
     data/good_photos.json count: each was looked at and judged good and real.
     A photo rests 120 days per site before it is used again.
  2. Otherwise make a new one (nano-banana-pro), then look at it with
     scripts/photo_check.py. Food that looks fake, odd or unappetizing is
     thrown away. Two tries at most, never a loop.
  3. If both tries fail, or the day's money is spent, use the nearest photo we
     own that does not mislead. If there is none, the post goes without.

The image model was flux-schnell from 2026-06-05 to 2026-12-27. It is what made
the fake-looking food. Do not switch back to save pennies.

Every paid call is gated by the SHARED CW+KD daily spend cap in
scripts/image_budget.py ($1.00/day across both sites). The cap fails closed:
if the ledger or config cannot be read, no images are generated.

This script is FORWARD LOOKING by default. It only touches posts publishing
today or later, so a stale backlog can never be swept in one run. Use
--include-backlog deliberately if you actually want old posts filled in.

Usage:
    python3 scripts/generate_post_images.py              # Upcoming CW posts missing images
    python3 scripts/generate_post_images.py --site kd    # Same for KetoDial
    python3 scripts/generate_post_images.py --slug some-slug   # One specific post
    python3 scripts/generate_post_images.py --dry-run    # Plan and price it, zero API calls
    python3 scripts/generate_post_images.py --max-images 3
    python3 scripts/generate_post_images.py --include-backlog  # opt in to old posts
    python3 scripts/generate_post_images.py --new        # skip our own photos, make new ones
    python3 scripts/generate_post_images.py --recheck    # look again at pictures on posts not
                                                         # yet published, and replace bad ones
"""

import json
import os
import re
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from image_budget import BudgetBlocked, ImageBudget, today_str  # noqa: E402
from photo_check import CHECK_MODEL, ask_claude, look_at_photo  # noqa: E402
import media_log  # noqa: E402

BASE_DIR = Path(__file__).parent.parent

PROMPT_MODEL = "claude-haiku-4-5-20251001"
IMAGE_MODEL = "google/nano-banana-pro"
# Replicate answers 403 "error code: 1010" to Python's default name (2026-12-27).
USER_AGENT = "article-images/1.0"
MAX_TRIES = 2  # new pictures per post, counting rejected ones

# Safety rail independent of the dollar cap: even a cheap model should never
# fire hundreds of times in one unattended run.
DEFAULT_MAX_IMAGES = 10
SECRETS_FILE = BASE_DIR / "secrets" / "api-keys.json"
POSTS_FILE = BASE_DIR / "data" / "blog_posts.json"
GOOD_PHOTOS_FILE = BASE_DIR / "data" / "good_photos.json"
CW_IMAGES_DIR = BASE_DIR / "public" / "images" / "blog"
KD_IMAGES_DIR = BASE_DIR / "ketodial" / "public" / "images" / "blog"

BRAND_SUFFIX = (
    "warm natural light, rich earthy tones, shallow depth of field, "
    "high detail, photorealistic, no text, no people"
)


def load_secrets():
    if SECRETS_FILE.exists():
        secrets = json.loads(SECRETS_FILE.read_text())
    else:
        secrets = {}
    env_token = os.environ.get("REPLICATE_API_TOKEN", "")
    if env_token:
        secrets.setdefault("replicate", {})["api_token"] = env_token
    env_anthropic = os.environ.get("ANTHROPIC_API_KEY", "")
    if env_anthropic:
        secrets.setdefault("anthropic", {})["key"] = env_anthropic
    return secrets


def build_image_prompt(api_key, title, excerpt, author, content="", last_fault=""):
    """Claude reads the actual post content and writes a relevant scene — not just steak."""
    # Strip HTML tags from content for context
    clean_content = re.sub(r"<[^>]+>", " ", content)
    clean_content = re.sub(r"\s+", " ", clean_content).strip()[:800]

    fault = (f"- The last picture was thrown away: {last_fault[:200]}. Choose a simpler scene that avoids this\n"
             if last_fault else "")
    user_prompt = f"""A blog post needs a small float-right in-article image. Read the post and write a single vivid scene for a photorealistic lifestyle photo that reflects what the post is actually about.

Post title: {title}
Author: {author}
Excerpt: {excerpt[:200]}
Post content (first 800 chars): {clean_content}

Rules:
- Read the content carefully — what is the post really about? Match that.
- Examples: histamine post → simple fresh beef, no cured/aged foods; dental post → someone carefully plating a clean meal; air fryer post → a modern kitchen counter with an air fryer; social settings post → a restaurant table with simple meat dish; early weight gain → a scale or meal prep; SIBO/gut post → bone broth or simple protein; fat thirst → a glass of water beside fatty meat
- Do NOT default to a hero steak shot unless steak is the literal subject
- One concrete, specific scene — not a list of foods
- One ordinary dish an ordinary person eats, in a normal portion for one or two people. Never novelty food (no quail eggs, no towers, no piles, no giant platters)
- Cooked food on plates. Raw meat only on a cutting board or in a pan, and only when the post is about buying or cutting meat
- Leave out phones, screens, scales, dials, labels, packets, books and paper: they come out garbled
- No text, no people, no hands, no faces
{fault}
Output: one sentence describing the scene, ending with a comma."""

    payload = json.dumps({
        "model": PROMPT_MODEL,
        "max_tokens": 150,
        "messages": [{"role": "user", "content": user_prompt}]
    }).encode()

    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=payload,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        scene = json.loads(resp.read())["content"][0]["text"].strip()

    return f"{scene} {BRAND_SUFFIX}"


def generate_image_replicate(api_token, prompt):
    payload = json.dumps({
        "input": {
            "prompt": prompt,
            "aspect_ratio": "4:3",
            "output_format": "jpg",
            "resolution": "1K",
            "image_input": [],
            "safety_filter_level": "block_only_high",
            "allow_fallback_model": False,
        }
    }).encode()

    req = urllib.request.Request(
        f"https://api.replicate.com/v1/models/{IMAGE_MODEL}/predictions",
        data=payload,
        headers={
            "Authorization": f"Bearer {api_token}",
            "User-Agent": USER_AGENT,
            "Content-Type": "application/json",
            "Prefer": "wait",
        },
        method="POST"
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        prediction = json.loads(resp.read())

    for _ in range(30):
        status = prediction.get("status")
        if status == "succeeded":
            output = prediction.get("output")
            return output if isinstance(output, str) else output[0]
        if status in ("failed", "canceled"):
            raise RuntimeError(f"Replicate {status}: {prediction.get('error')}")
        poll_url = prediction["urls"]["get"]
        req = urllib.request.Request(poll_url, headers={"Authorization": f"Bearer {api_token}", "User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=30) as resp:
            prediction = json.loads(resp.read())
        time.sleep(3)

    raise TimeoutError("Replicate timed out")


def strip_date_prefix(slug: str) -> str:
    return re.sub(r"^\d{4}-\d{2}-\d{2}-", "", slug)


def web_file(path, site):
    """Where a /images/... path lives on disk for this site."""
    root = BASE_DIR / ("ketodial/public" if site == "kd" else "public")
    return root / str(path).lstrip("/")


_FACTS = None


def library_facts():
    """What the media library knows (rejected, used too much, which site). Asked once per run."""
    global _FACTS
    if _FACTS is None:
        try:
            _FACTS = media_log.picker_facts()
        except Exception as e:  # the library is a help, never a reason to stop publishing
            print(f"  Media library not reachable: {e}")
            _FACTS = {}
    return _FACTS


def note_rejection(item, site, slug, why, picture=None):
    """Keep what the photo check threw away, so it can be learned from and not used again."""
    try:
        media_log.reject(item, f"{site} article {slug}", why, "photo check", path=media_log.PHOTO_REJECTS,
                         size=len(picture) if picture else None)
    except Exception as e:
        print(f"  Could not record the rejection: {e}")


def rested_photos(posts, site, today, taken=()):
    """Good photos this site may use today, longest-rested first."""
    try:
        book = json.loads(GOOD_PHOTOS_FILE.read_text())
        rest = int(book["rest_days"])
        photos = book["photos"]
    except (OSError, ValueError, KeyError, TypeError) as e:
        print(f"  Our own photo list could not be read ({e}); making new ones")
        return []

    # Matched on file name, because a CW photo keeps its name when copied to KD.
    last_used = {}
    for p in posts:
        if p.get("site", "cw") == site and p.get("image"):
            name = Path(p["image"]).name
            last_used[name] = max(last_used.get(name, ""), str(p.get("publish_date") or ""))

    cutoff = (date.fromisoformat(today) - timedelta(days=rest)).isoformat()
    ready = []
    for photo in photos:
        if photo["site"] not in ("cw", site):
            continue
        name = Path(photo["path"]).name
        dated = re.search(r"roundup-(\d{4}-\d{2}-\d{2})", name)
        used = max(last_used.get(name, ""), dated.group(1) if dated and site == "cw" else "")
        file = web_file(photo["path"], photo["site"])
        if name in taken or used > cutoff or not file.exists():
            continue
        row = {"kind": "blog", "site": photo["site"], "path": photo["path"], "stamp": str(file.stat().st_size)}
        known = library_facts().get((photo["site"], photo["path"]), {})
        if any(r["kind"] == "always bad" and media_log.rules.same_item(row, r) for r in media_log.rejections()):
            continue
        if known.get("bad") or known.get("over") or (known.get("v") == 2 and site not in known.get("sites", [])):
            continue
        ready.append((known.get("uses", 0), used, photo))
    # least used first, then longest rested
    return [photo for *_, photo in sorted(ready, key=lambda r: (r[0], r[1], r[2]["path"]))]


def pick_our_photo(api_key, post, photos, strict=True):
    """The photo that suits the post, or None. Paid: gate on CHECK_MODEL first."""
    rule = (
        "Pick one only if its main food or scene is what this article is really about. The food "
        "must be the same food, never a different cut, animal or dish. For an article about a "
        "habit or a symptom, a plain meal photo suits only if nothing in it goes against the advice."
        if strict else
        "Pick the nearest one that would not mislead: nothing in it may be a food the article "
        "warns about or a different food from the one it is about. A plain general meal is fine."
    )
    listing = "\n".join(f"{n}. {p['shows']}" for n, p in enumerate(photos, 1))
    body = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", post.get("content", ""))).strip()[:1200]
    diet = "keto (low carb, vegetables fine)" if post.get("site") == "kd" else "carnivore (meat, eggs, dairy)"
    text, _ = ask_claude(api_key, [{"type": "text", "text": f"""Choose a photo for an article on a {diet} website.

Title: {post.get('title', '')}
Summary: {post.get('excerpt', '')[:300]}
Start of the article: {body}

Photos:
{listing}

{rule}
Many articles have no match here. Then answer 0.
Reply with the number only."""}])
    found = re.fullmatch(r"\D*(\d+)\D*", text.strip())
    n = int(found.group(1)) if found else 0
    return photos[n - 1] if 1 <= n <= len(photos) else None


def use_our_photo(photo, site):
    """Path to put on the post, copying the file over when it lives on the other site."""
    if photo["site"] == site:
        return photo["path"]
    images_dir = KD_IMAGES_DIR if site == "kd" else CW_IMAGES_DIR
    dest = images_dir / Path(photo["path"]).name
    if not dest.exists():
        shutil.copyfile(web_file(photo["path"], photo["site"]), dest)
    return f"/images/blog/{dest.name}"


def try_our_photos(api_key, budget, post, posts, site, today, taken, strict=True):
    """Image path from our own photos, or None. BudgetBlocked if the ledger fails."""
    photos = rested_photos(posts, site, today, taken)
    if media_log.rules.strict_topic(f"{post.get('title', '')} {post.get('excerpt', '')}"):
        # a strict carnivore piece gets no vegetables, whatever we are otherwise allowed to show
        photos = [p for p in photos
                  if not media_log.rules.plants_showing(library_facts().get((p["site"], p["path"]), p))]
    if not photos:
        return None
    ok, why = budget.check(CHECK_MODEL)
    if not ok:
        print(f"  Cannot look through our photos (budget): {why}")
        return None
    budget.record(site=site, post=post["slug"], image="", model=CHECK_MODEL, note="look through our photos")
    try:
        photo = pick_our_photo(api_key, post, photos, strict)
    except Exception as e:
        print(f"  Could not look through our photos: {e}")
        return None
    if not photo:
        return None
    taken.add(Path(photo["path"]).name)
    print(f"  Using one of ours: {photo['shows']}")
    return use_our_photo(photo, site)


def order_picture(token, prompt):
    """URL of one new picture. Waits and asks again only when told to slow down."""
    for attempt in range(3):
        try:
            return generate_image_replicate(token, prompt)
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 2:
                raise
            time.sleep(10 * (attempt + 1))


def download(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return r.read()


def make_new_photo(api_key, token, budget, post, site, dest):
    """Make, look, keep or throw away. True only if a picture passed the look."""
    fault = ""
    for attempt in range(1, MAX_TRIES + 1):
        # Price the whole try up front: never buy a picture nobody can afford to look at.
        for models in ((PROMPT_MODEL, IMAGE_MODEL), (IMAGE_MODEL, CHECK_MODEL)):
            ok, why = budget.check_pair(*models)
            if not ok:
                print(f"  No new picture (budget): {why}")
                return False
        budget.record(site=site, post=post["slug"], image="", model=PROMPT_MODEL, note="scene prompt")
        prompt = build_image_prompt(
            api_key, post.get("title", ""), post.get("excerpt", ""), post.get("author", ""),
            post.get("content", ""), last_fault=fault)
        print(f"  Try {attempt}: {prompt[:100]}...")
        refused = False
        try:
            url = order_picture(token, prompt)
        except urllib.error.HTTPError:
            refused = True  # turned away at the door: nothing made, nothing billed
            raise
        finally:
            # A timeout or a failed run may still be billed, so it counts.
            if not refused:
                budget.record(site=site, post=post["slug"], image=f"/images/blog/{dest.name}", model=IMAGE_MODEL)
        picture = download(url)
        budget.record(site=site, post=post["slug"], image="", model=CHECK_MODEL, note="picture check")
        good, why = look_at_photo(api_key, picture, post.get("title", ""))
        if good:
            dest.write_bytes(picture)
            print(f"  Passed the look: {why}")
            return True
        fault = why
        print(f"  Thrown away: {why}")
        note_rejection(f"thrown away: {dest.name}", site, post["slug"], why, picture)
    return False


def recheck_queue(api_key, budget, posts, site, images_dir, dry_run):
    """Look again at pictures made for posts nobody has seen yet. Bad ones come off."""
    dropped = set()
    for post in posts:
        own = images_dir / f"{strip_date_prefix(post['slug']) if site == 'kd' else post['slug']}.jpg"
        if (post.get("site", "cw") != site or post.get("status") != "ready"
                or post.get("image") != f"/images/blog/{own.name}" or not own.exists()):
            continue
        if dry_run:
            print(f"  [DRY RUN] would look again at {own.name}")
            continue
        ok, why = budget.check(CHECK_MODEL)
        if not ok:
            print(f"  Stopped looking (budget): {why}")
            break
        budget.record(site=site, post=post["slug"], image="", model=CHECK_MODEL, note="recheck")
        try:
            good, why = look_at_photo(api_key, own.read_bytes(), post.get("title", ""))
        except Exception as e:
            print(f"  Could not look at {own.name}, leaving it: {e}")
            continue
        print(f"  {'keep   ' if good else 'replace'} {own.name}: {why}")
        if not good:
            dropped.add(post["slug"])
            note_rejection(post["image"], site, post["slug"], why, own.read_bytes())
    return dropped


def main():
    dry_run = "--dry-run" in sys.argv
    include_backlog = "--include-backlog" in sys.argv
    skip_ours = "--new" in sys.argv
    recheck = "--recheck" in sys.argv
    target_slug = None
    site_filter = "cw"
    max_images = DEFAULT_MAX_IMAGES

    if "--slug" in sys.argv:
        idx = sys.argv.index("--slug")
        target_slug = sys.argv[idx + 1]
    if "--site" in sys.argv:
        idx = sys.argv.index("--site")
        site_filter = sys.argv[idx + 1]
    if "--max-images" in sys.argv:
        idx = sys.argv.index("--max-images")
        max_images = int(sys.argv[idx + 1])

    images_dir = KD_IMAGES_DIR if site_filter == "kd" else CW_IMAGES_DIR

    budget = ImageBudget(dry_run=dry_run)
    if not budget.available:
        print(f"IMAGE BUDGET UNAVAILABLE: {budget.blocked_reason}")
        print("Skipping all image generation (fail closed). No API calls made.")
        return
    print(
        f"Image budget: ${budget.spent_today:.4f} spent of ${budget.cap:.2f} today "
        f"(shared CW+KD), ${budget.remaining:.4f} remaining"
    )

    secrets = load_secrets()
    api_key = secrets.get("anthropic", {}).get("key", "")
    replicate_token = secrets.get("replicate", {}).get("api_token", "")

    if not api_key:
        print("ERROR: No Anthropic key", file=sys.stderr)
        sys.exit(1)
    if not replicate_token and not dry_run:
        print("ERROR: No Replicate token", file=sys.stderr)
        sys.exit(1)

    images_dir.mkdir(parents=True, exist_ok=True)

    data = json.loads(POSTS_FILE.read_text())
    posts = data["blog_posts"]

    # A rejected picture stays on its post until a better one is ready, so a run
    # that dies halfway never leaves a post worse off than it was.
    rejected = recheck_queue(api_key, budget, posts, site_filter, images_dir, dry_run) if recheck else set()

    targets = [
        p for p in posts
        if p.get("status") in ("ready", "published")
        and (p["slug"] in rejected if recheck else not p.get("image"))
        and p.get("site", "cw") == site_filter
        and (not target_slug or p.get("slug") == target_slug)
    ]

    # Forward looking only. An unattended run must never sweep the archive:
    # that is how a $1 cap turns into a surprise. An explicit --slug or
    # --include-backlog is a human saying yes on purpose.
    if not target_slug and not include_backlog:
        cutoff = today_str(budget.tz_name)
        skipped_old = [p for p in targets if str(p.get("publish_date", "")) < cutoff]
        targets = [p for p in targets if str(p.get("publish_date", "")) >= cutoff]
        if skipped_old:
            print(
                f"Skipping {len(skipped_old)} backlog {site_filter.upper()} post(s) "
                f"published before {cutoff} (use --include-backlog to fill them in)"
            )

    if not targets:
        print(f"No {site_filter.upper()} posts need images.")
        return

    if len(targets) > max_images:
        print(f"Capping this run at {max_images} of {len(targets)} eligible posts")
        targets = targets[:max_images]

    print(f"Finding images for {len(targets)} {site_filter.upper()} posts...")
    changed = False
    taken = set()
    today = today_str(budget.tz_name)

    for post in targets:
        slug = post["slug"]
        file_slug = strip_date_prefix(slug) if site_filter == "kd" else slug
        dest = images_dir / f"{file_slug}.jpg"
        image_path = f"/images/blog/{file_slug}.jpg"

        print(f"\n-> {slug[:60]}")

        # Free path first: an existing file costs nothing.
        image_ready = dest.exists() and slug not in rejected
        if image_ready:
            print("  Image already exists, skipping generation")
            if dry_run:
                # This branch used to write blog_posts.json during a dry run
                # (found in the 2026-09-06 dry-run audit). Costs nothing and
                # harms nobody, but a dry run that edits a tracked file is
                # exactly the surprise the flag is supposed to remove.
                print(f"  [DRY RUN] would point {slug} at the existing {dest.name}")
                continue
            post["image"] = image_path
            changed = True
            POSTS_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
            continue

        # Budget gate lives in try_our_photos and make_new_photo, per call.
        if dry_run:
            cost = sum(budget.unit_cost(m) or 0 for m in (CHECK_MODEL, PROMPT_MODEL, IMAGE_MODEL, CHECK_MODEL))
            budget.record(
                site=site_filter, post=slug, image=image_path,
                model=IMAGE_MODEL, cost_usd=cost, note="dry run, not charged",
            )
            print(f"  [DRY RUN] one of ours if it suits, otherwise a new {dest.name} for ~${cost:.4f}")
            continue

        found = None
        try:
            if not skip_ours:
                found = try_our_photos(api_key, budget, post, posts, site_filter, today, taken)
            if not found:
                try:
                    if make_new_photo(api_key, replicate_token, budget, post, site_filter, dest):
                        found = image_path
                except BudgetBlocked:
                    raise
                except Exception as e:
                    print(f"  No new picture: {e}")
            if not found:
                found = try_our_photos(
                    api_key, budget, post, posts, site_filter, today, taken, strict=False)
        except BudgetBlocked as e:
            print(f"  LEDGER WRITE FAILED: {e}")
            print("  Stopping here (fail closed).")
            break

        if not found:
            print("  No good picture. Leaving this post as it is.")
            continue
        post["image"] = found
        changed = True
        POSTS_FILE.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        if slug in rejected and found != image_path:
            dest.unlink(missing_ok=True)  # the thrown-away picture; git keeps the old copy

    print(
        f"\nImage spend today: ${budget.spent_today:.4f} of ${budget.cap:.2f} "
        f"(shared CW+KD), ${budget.remaining:.4f} left"
    )

    if changed and not dry_run:
        print(f"\n Updated blog_posts.json with image paths")
        subprocess.run(["git", "add", str(images_dir)], cwd=str(BASE_DIR), capture_output=True)
        # The ledger is the only record of what was spent. Stage it with the
        # images so a run's cost cannot silently disappear.
        subprocess.run(
            ["git", "add", str(budget.ledger_file)], cwd=str(BASE_DIR), capture_output=True
        )
        print(f" Staged generated images and spend ledger for git")


if __name__ == "__main__":
    main()
