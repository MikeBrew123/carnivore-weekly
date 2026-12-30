#!/usr/bin/env python3
"""
Generate a weekly roundup hero image via Replicate (nano-banana-pro).

Reads the weekly summary, uses Claude to write a cinematic photo prompt,
calls Replicate to generate the image, saves to public/images/roundup-YYYY-MM-DD.webp.

Prints the relative image path on stdout so callers can capture it.
Usage:
    python3 scripts/generate_roundup_image.py
    python3 scripts/generate_roundup_image.py --dry-run
"""

import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from image_budget import BudgetBlocked, ImageBudget  # noqa: E402
from photo_check import CHECK_MODEL, look_at_photo  # noqa: E402
import media_log  # noqa: E402

BASE_DIR = Path(__file__).parent.parent
SECRETS_FILE = BASE_DIR / "secrets" / "api-keys.json"

PROMPT_MODEL = "claude-haiku-4-5-20251001"
IMAGE_MODEL = "google/nano-banana-pro"
# Replicate answers 403 "error code: 1010" to Python's default name (2026-12-27).
USER_AGENT = "article-images/1.0"
ANALYZED_CONTENT = BASE_DIR / "data" / "analyzed_content.json"
IMAGES_DIR = BASE_DIR / "public" / "images"

BRAND_SUFFIX = (
    "warm natural light, rich earthy tones, shallow depth of field, "
    "high detail, photorealistic, no text, no people"
)


def load_secrets():
    # The scheduled site refresh has no secrets file, only environment variables.
    # Reading the file unguarded crashed there, so no roundup picture was made.
    secrets = json.loads(SECRETS_FILE.read_text()) if SECRETS_FILE.exists() else {}
    if os.environ.get("ANTHROPIC_API_KEY"):
        secrets.setdefault("anthropic", {})["key"] = os.environ["ANTHROPIC_API_KEY"]
    env_token = os.environ.get("REPLICATE_API_TOKEN", "")
    if env_token:
        secrets.setdefault("replicate", {})["api_token"] = env_token
    return secrets


def get_weekly_summary():
    try:
        data = json.loads(ANALYZED_CONTENT.read_text())
        return data.get("weekly_summary", "")
    except Exception:
        return ""


def build_image_prompt_via_claude(api_key, summary):
    """Ask Claude to distill the summary into a vivid scene for image generation."""
    if not summary:
        return "A sunlit farmers market meat counter with cuts of grass-fed beef and pasture-raised eggs, " + BRAND_SUFFIX

    user_prompt = f"""Based on this carnivore community weekly summary, write a single vivid scene description for a photorealistic lifestyle image. Output only the scene description — no explanation, no quotes.

Rules:
- Reflect the ACTUAL theme or mood of this week — not just "steak on a board"
- If the week is about food policy/politics: think farmers market, grocery store, family dinner table
- If the week is about community/people: think someone cooking at home, meal prep, a kitchen scene
- If the week is about science/health: think close-up ingredients, a simple meal, organ meats
- Only default to a hero steak shot if the week genuinely has no other dominant theme
- Be specific and visual — one concrete scene, not a list of foods
- Keep it simple: ordinary cooked food on a plate, board or table. No appliances or gadgets
  (dehydrators, grinders, air fryers), they come out looking fake
- If the week's subject is jerky or another dried or ground food, show a familiar hot meal
  instead (steak, eggs, roast), because dried and raw ground food looks wrong in pictures
- No text in the image, no people

Weekly summary:
{summary[:600]}

Output format: one sentence describing the scene, ending with a comma."""

    payload = json.dumps({
        "model": PROMPT_MODEL,
        "max_tokens": 120,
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
    """Submit prediction to Replicate and poll until complete."""
    model = IMAGE_MODEL

    # Create prediction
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
        f"https://api.replicate.com/v1/models/{model}/predictions",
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

    # Poll if not immediately done
    for _ in range(30):
        status = prediction.get("status")
        if status == "succeeded":
            output = prediction.get("output")
            return output if isinstance(output, str) else output[0]
        if status in ("failed", "canceled"):
            raise RuntimeError(f"Replicate prediction {status}: {prediction.get('error')}")

        poll_url = prediction["urls"]["get"]
        req = urllib.request.Request(
            poll_url,
            headers={"Authorization": f"Bearer {api_token}", "User-Agent": USER_AGENT},
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            prediction = json.loads(resp.read())
        time.sleep(3)

    raise TimeoutError("Replicate prediction timed out")


def download_image(url):
    with urllib.request.urlopen(url, timeout=60) as resp:
        return resp.read()


FALLBACK_IMAGE = "/images/lifestyle-cooking-1200w.webp"


def main():
    dry_run = "--dry-run" in sys.argv

    budget = ImageBudget(dry_run=dry_run)
    date_str = budget.today if budget.available else datetime.now().strftime("%Y-%m-%d")
    dest = IMAGES_DIR / f"roundup-{date_str}.jpg"

    # This script used to call Claude and Replicate unconditionally on every
    # invocation, so an incidental `generate.py --type pages` bought a new hero
    # image nobody asked for. If today's already exists, reuse it for free.
    if dest.exists() and not dry_run:
        print(f"   Roundup image for {date_str} already exists, reusing", file=sys.stderr)
        print(f"/images/roundup-{date_str}.jpg")
        return

    if not budget.available:
        print(f"   IMAGE BUDGET UNAVAILABLE: {budget.blocked_reason}", file=sys.stderr)
        print("   Skipping generation (fail closed), using fallback image", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return

    ok, why = budget.check_pair(PROMPT_MODEL, IMAGE_MODEL)
    if not ok:
        print(f"   SKIPPED (budget): {why}", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return

    secrets = load_secrets()
    anthropic_key = secrets.get("anthropic", {}).get("key", "")
    replicate_token = secrets.get("replicate", {}).get("api_token", "")

    if not anthropic_key:
        print("ERROR: No Anthropic key", file=sys.stderr)
        sys.exit(1)
    if not replicate_token:
        print("ERROR: No Replicate token", file=sys.stderr)
        sys.exit(1)

    summary = get_weekly_summary()
    print(f"   Summary: {summary[:80]}...", file=sys.stderr)

    if dry_run:
        # Bail before the Claude call: a dry run must not cost anything.
        cost = budget.unit_cost(PROMPT_MODEL) + budget.unit_cost(IMAGE_MODEL)
        print(f"   [DRY RUN] would generate {dest.name} for ~${cost:.4f}", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return

    prompt = build_image_prompt_via_claude(anthropic_key, summary)
    try:
        budget.record(
            site="cw", post="weekly-roundup", image="", model=PROMPT_MODEL,
            note="roundup scene prompt",
        )
    except BudgetBlocked as e:
        print(f"   LEDGER WRITE FAILED: {e}", file=sys.stderr)
        print("   Skipping generation (fail closed)", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return
    print(f"   Prompt: {prompt[:100]}...", file=sys.stderr)

    ok, why = budget.check(IMAGE_MODEL)
    if not ok:
        print(f"   SKIPPED (budget): {why}", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return

    image_url = generate_image_replicate(replicate_token, prompt)
    print(f"   Generated: {image_url}", file=sys.stderr)

    budget.record(
        site="cw", post="weekly-roundup",
        image=f"/images/roundup-{date_str}.jpg", model=IMAGE_MODEL,
    )
    picture = download_image(image_url)

    # Same look every article picture gets. A fake-looking one never goes on the homepage.
    ok, why = budget.check(CHECK_MODEL)
    if not ok:
        print(f"   Not used, cannot afford to look at it: {why}", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return
    budget.record(site="cw", post="weekly-roundup", image="", model=CHECK_MODEL, note="picture check")
    good, why = look_at_photo(anthropic_key, picture, "")
    if not good:
        print(f"   Thrown away: {why}", file=sys.stderr)
        try:
            media_log.reject(f"thrown away: {dest.name}", "cw homepage roundup", why, "photo check",
                             path=media_log.PHOTO_REJECTS, size=len(picture))
        except Exception as e:
            print(f"   Could not record the rejection: {e}", file=sys.stderr)
        print(FALLBACK_IMAGE)
        return
    dest.write_bytes(picture)
    print(
        f"   Saved: {dest}  (${budget.spent_today:.4f} of ${budget.cap:.2f} today)",
        file=sys.stderr,
    )

    subprocess.run(["git", "add", str(dest)], cwd=str(BASE_DIR), capture_output=True)
    subprocess.run(
        ["git", "add", str(budget.ledger_file)], cwd=str(BASE_DIR), capture_output=True
    )
    print(f"   Staged for git: {dest.name} + spend ledger", file=sys.stderr)

    # Print relative path for caller to capture
    print(f"/images/roundup-{date_str}.jpg")


if __name__ == "__main__":
    main()
