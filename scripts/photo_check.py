#!/usr/bin/env python3
"""
Looks at an article photo the way a hungry reader would, and says yes or no.

Why this exists (Brew, 2026-12-27): "some of the AI photos are not good, so we
need to make sure they look good and look real." An omelet with about 20 quail
eggs reached the site because nothing ever looked at a finished picture.

The caller pays for the call: gate on image_budget.py with CHECK_MODEL first.

    ok, why = look_at_photo(api_key, jpg_bytes, title="Steak and eggs")

It fails closed. A reply it cannot read is a "no".
"""

import base64
import json
import re
import urllib.request

CHECK_MODEL = "claude-sonnet-5-6"

QUESTIONS = {
    "normal_food": "Is every food here something an ordinary North American home cook "
                   "or restaurant would really serve, in a normal amount and cooked or raw "
                   "in a normal way? Say false for odd combinations, raw meat or egg yolks "
                   "plated like a finished meal, absurd portions (twenty tiny eggs), or meat "
                   "piled with a heap of salt. Raw meat on a cutting board is fine.",
    "food_looks_right": "Can you name every main food at a glance, with the right shape, "
                        "colour and texture? Say false for meat in a colour meat never is (hot pink, magenta, flat grey), a whole steak burnt black, melted or "
                        "plastic-looking food, eggs that are not shaped like eggs, bones in "
                        "impossible places, or a food you have to guess at.",
    "real_objects": "Are the plates, cutlery, scales, gadgets, packets, hands and rooms "
                    "possible in real life? Say false for a mug with two handles, food "
                    "sitting on an open book, dials or screens with nonsense numbers, extra "
                    "fingers, or things floating or merging. Clear glasses that bend what is behind them are normal.",
    "no_garbled_writing": "Is it free of misspelled or meaningless writing you can actually "
                          "read? Blurred background writing nobody could read is fine.",
    "appetizing": "If there is food, does it look good enough that most people would want to "
                  "eat it? If there is no food, is it still a pleasant picture?",
    "suits_article": "Is the MAIN food right for the article title below? Say false only when "
                     "the main food is plainly the wrong one (pork for a beef article, pasta "
                     "as the reader's own plate in a carnivore article). Side dishes, bread or "
                     "salad elsewhere on the table are fine, and so is a general food picture "
                     "for a general topic. If there is no title, answer true.",
}

PROMPT = """You are the picture editor of a food website. Readers are mostly women aged 45 to 70. \
Look closely at this picture before it goes on an article. Be strict: a picture that makes a \
reader think "that looks weird" or "that's fake" must not run. But a plain, normal photo of \
normal food should pass, so do not invent faults.

Article title: {title}

First describe to yourself exactly what is on each plate and board, counting anything odd. \
Then answer each question true or false:
{questions}

Reply with only a JSON object: {{"sees": "<what is in the picture, one short sentence>", \
{keys}, "why": "<the worst fault in a few words, or empty>"}}"""


def parse_reply(text):
    """(ok, why). Anything but six clear yeses is a no."""
    match = re.search(r"\{.*\}", text or "", re.S)
    if not match:
        return False, "the checker gave no readable answer"
    try:
        answer = json.loads(match.group(0))
    except ValueError:
        return False, "the checker gave no readable answer"
    failed = [k for k in QUESTIONS if answer.get(k) is not True]
    if failed:
        return False, f"{str(answer.get('why') or 'not good enough')[:160]} ({', '.join(failed)})"
    return True, str(answer.get("sees") or "")[:160]


def ask_claude(api_key, content, max_tokens=2000):
    payload = json.dumps({
        "model": CHECK_MODEL,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": content}],
    }).encode()
    req = urllib.request.Request(
        "https://api.anthropic.com/v1/messages",
        data=payload,
        headers={
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=90) as resp:
        reply = json.loads(resp.read())
    return "".join(b.get("text", "") for b in reply.get("content", []) if b.get("type") == "text"), reply.get("usage", {})


def look_at_photo(api_key, jpg_bytes, title=""):
    kind = "image/png" if jpg_bytes[:4] == b"\x89PNG" else "image/jpeg"
    prompt = PROMPT.format(
        title=title or "(none)",
        questions="\n".join(f"- {k}: {q}" for k, q in QUESTIONS.items()),
        keys=", ".join(f'"{k}": true or false' for k in QUESTIONS),
    )
    text, _ = ask_claude(api_key, [
        {"type": "image", "source": {"type": "base64", "media_type": kind,
                                     "data": base64.b64encode(jpg_bytes).decode()}},
        {"type": "text", "text": prompt},
    ])
    return parse_reply(text)
