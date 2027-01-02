#!/usr/bin/env python3
"""CW New Year 2027 emails: five dated sends, run by launchd on the Mac mini.

Wording approved by Brew 2026-12-19, dates and audience confirmed 2026-12-25.
Audience is exactly the weekly newsletter's (send_newsletter.get_subscribers):
active CW subscribers, minus anyone still in a 30-day drip, minus fixtures. It is
read fresh on every run, so an unsubscribe counts right up to the send.

  python3 scripts/send_new_year.py --dry-run --email 2   # counts only, sends nothing
  python3 scripts/send_new_year.py --test --email 2      # only Brew
  python3 scripts/send_new_year.py --send                # today's email, if today has one

Jan 6 has two versions (Brew, 2026-12-26). Carnivore non-buyers who want to lose
weight get email-3-offer.html (US$14.50 with DINNER50, which Stripe expires at the
end of Jan 11 Pacific) in place of email 3. Everyone else gets email 3. One ledger
number covers both, so nobody can get the two. If the code or the list cannot be
confirmed, nothing goes out and a later slot retries.
  python3 scripts/send_new_year.py --test --email 3 --offer   # the offer version, only Brew

--send takes no email number: it sends the one dated today (Pacific) and does
nothing on any other day, so a late or repeated run cannot send the wrong one.
Every attempt lands in reports/new-year-2027-send-ledger.jsonl (gitignored, holds
addresses) before the next recipient. A re-run skips everyone already sent, and
Resend's Idempotency-Key covers a send whose reply was lost.
"""
if __name__ == "__main__":
    import log_redaction
    log_redaction.install()

import argparse
import fcntl
import html as html_lib
import json
import os
import re
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))
import log_redaction  # noqa: E402
import resend_quota  # noqa: E402
import send_guard  # noqa: E402
import send_newsletter  # noqa: E402
import unsubscribe_link  # noqa: E402

SCHEDULE = {
    1: date(2027, 1, 1),
    2: date(2027, 1, 4),
    3: date(2027, 1, 6),
    4: date(2027, 1, 11),
    5: date(2027, 1, 14),
}
HTML_DIR = ROOT / "emails" / "new-year-2027"
LEDGER = ROOT / "reports" / "new-year-2027-send-ledger.jsonl"
ETSY_SNAPSHOTS = ROOT / "reports" / "etsy-snapshots" / "snapshots.jsonl"
FROM = "Sarah at Carnivore Weekly <newsletter@carnivoreweekly.com>"
REPLY_TO = "sarah@carnivoreweekly.com"
TEST_EMAILS = send_newsletter.TEST_EMAILS[:1]
# Brew approved about 362 readers. Far outside this, something is wrong with the list.
MIN_AUDIENCE, MAX_AUDIENCE = 250, 500
# The offer version of email 3.
OFFER_EMAIL = 3
OFFER_CODE = "DINNER50"
COUPON_CHECK_URL = "https://carnivore-report-api-production.iambrew.workers.dev/validate-coupon"
# The calculator page told people about more than "the free weekly email" only from
# 2026-09-10. Earlier signups keep the ordinary email 3.
OFFER_SIGNUP_SINCE = "2026-09-11"
OFFER_OPENED_DAYS = 60
# 178 matched every other rule on 2026-12-26. Far more than that means a filter broke.
MAX_OFFER = 200
SLEEP = 0.6
MAX_TRIES = 4


def today_pacific():
    return datetime.now(ZoneInfo("America/Vancouver")).date()


def email_due(day):
    return next((n for n, d in SCHEDULE.items() if d == day), None)


def load_email(n, offer=False):
    body = (HTML_DIR / f"email-{n}{'-offer' if offer else ''}.html").read_text(encoding="utf-8")
    subject = html_lib.unescape(re.search(r"<title>(.*?)</title>", body, re.S).group(1)).strip()
    return subject, body


def fetch_rows(s, table, params):
    """Every matching row, 1000 at a time. Raises on any failure: a short list
    of buyers would send buyers a discount."""
    sb = s["supabase"]
    key = sb["service_role_key"]
    rows = []
    while True:
        r = requests.get(f"{sb['url'].rstrip('/')}/rest/v1/{table}",
                         headers={"apikey": key, "Authorization": f"Bearer {key}"},
                         params={**params, "order": "id", "limit": 1000, "offset": len(rows)}, timeout=30)
        r.raise_for_status()
        page = r.json()
        rows += page
        if len(page) < 1000:
            return rows


def pick_offer(sessions, assessments, opened, graduated, audience):
    """Who gets the offer version: their latest results are carnivore and fat loss,
    they first signed up under the current wording, finished the starter emails,
    opened something lately, and never paid."""
    paid_words = ("paid", "completed")

    def addr(row):
        return (row.get("email") or "").strip().lower()

    buyers = {addr(x) for x in sessions if x.get("paid_at") or x.get("payment_status") in paid_words}
    buyers |= {addr(x) for x in assessments if x.get("payment_status") in paid_words}
    first, latest = {}, {}
    for x in sorted(sessions, key=lambda x: x["created_at"]):
        first.setdefault(addr(x), x["created_at"])
        if x.get("free_results_viewed_at"):
            latest[addr(x)] = x
    return {e for e in audience
            if e in latest and latest[e].get("diet_type") == "carnivore" and latest[e].get("goal") == "lose"
            and first[e] >= OFFER_SIGNUP_SINCE and e in opened and e in graduated and e not in buyers}


def offer_audience(s, audience):
    since = (datetime.now(timezone.utc) - timedelta(days=OFFER_OPENED_DAYS)).isoformat()
    sessions = fetch_rows(s, "calculator_sessions_v2", {
        "select": "id,email,created_at,diet_type,goal,free_results_viewed_at,paid_at,payment_status",
        "email": "not.is.null"})
    assessments = fetch_rows(s, "cw_assessment_sessions", {"select": "id,email,payment_status"})
    events = fetch_rows(s, "drip_events", {"select": "id,email", "site": "eq.cw",
                                           "event_type": "in.(opened,clicked)", "created_at": f"gte.{since}"})
    drip = fetch_rows(s, "drip_subscribers", {"select": "id,email", "site": "eq.cw", "completed": "eq.true"})
    return pick_offer(sessions, assessments, {(x["email"] or "").lower() for x in events},
                      {(x["email"] or "").lower() for x in drip}, audience)


def code_problem():
    """Why the emailed code would not give half off right now, or None."""
    try:
        r = requests.post(COUPON_CHECK_URL, json={"code": OFFER_CODE}, timeout=20)
        ok = r.status_code == 200 and r.json().get("percent") == 50
    except (requests.RequestException, ValueError) as exc:
        return type(exc).__name__
    return None if ok else f"checkout answered {r.status_code}"


def shop_problem(path, today):
    """Email 4 says the shop has a food list and starter printables. Return why
    that cannot be confirmed from the daily Etsy snapshot, or None if it can."""
    try:
        row = json.loads(path.read_text(encoding="utf-8").strip().splitlines()[-1])
        age = today - date.fromisoformat(row["date"])
        titles = [str(x.get("title", "")).lower() for x in row["listings"]]
    except (OSError, ValueError, KeyError, IndexError, TypeError, AttributeError) as exc:
        return f"Etsy snapshot unreadable ({type(exc).__name__})"
    if age > timedelta(days=2):
        return f"Etsy snapshot is {age.days} days old"
    if not any("carnivore" in t and "food list" in t for t in titles):
        return "no carnivore food list listing in the shop"
    if not any("carnivore" in t and "starter" in t for t in titles):
        return "no carnivore starter printable in the shop"
    return None


def read_sent(path, n):
    """Addresses the ledger records as sent for email n. A bad line stops the
    run: guessing around it could mail someone twice."""
    if not path.exists():
        return set()
    sent = set()
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.strip():
            rec = json.loads(line)
            if rec["n"] == n and rec["status"] == "sent":
                sent.add(rec["email"])
    return sent


def ledger_append(fh, n, email, status, detail):
    fh.write(json.dumps({
        "at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "n": n, "email": email, "status": status, "detail": detail}) + "\n")
    fh.flush()
    os.fsync(fh.fileno())


def send_one(key, n, email, subject, body, unsub_secret, idempotent=True):
    """Return (status, detail). status is sent, failed or quota."""
    url = unsubscribe_link.unsubscribe_url(email, "cw", unsub_secret)
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}
    if idempotent:
        headers["Idempotency-Key"] = f"cw-new-year-2027-{n}-{log_redaction.ref(email=email)}"
    payload = {"from": FROM, "to": [email], "reply_to": REPLY_TO, "subject": subject,
               "html": body.replace("{{unsubscribe_url}}", url),
               "headers": {"List-Unsubscribe": f"<{url}>"}}
    detail = ""
    for attempt in range(MAX_TRIES):
        try:
            r = requests.post("https://api.resend.com/emails", headers=headers, json=payload, timeout=30)
        except requests.RequestException as exc:
            detail = type(exc).__name__
        else:
            if r.status_code < 300:
                return "sent", (r.json() or {}).get("id", "")
            detail = f"{r.status_code} {log_redaction.redact(r.text)[:160]}"
            if resend_quota.quota_error_name(r.status_code, resend_quota.response_body(r)):
                return "quota", detail
            if r.status_code != 429 and r.status_code < 500:
                return "failed", detail
        time.sleep(SLEEP * 2 ** attempt + 1)
    return "failed", detail


def main(argv=None):
    ap = argparse.ArgumentParser()
    mode = ap.add_mutually_exclusive_group(required=True)
    mode.add_argument("--dry-run", action="store_true")
    mode.add_argument("--test", action="store_true")
    mode.add_argument("--send", action="store_true")
    ap.add_argument("--email", type=int, choices=sorted(SCHEDULE))
    ap.add_argument("--offer", action="store_true", help="with --test --email 3: the offer version")
    a = ap.parse_args(argv)
    if a.offer and not (a.test and a.email == OFFER_EMAIL):
        ap.error("--offer only goes with --test --email 3; a real send picks readers itself")
    send_guard.set_dry_run(a.dry_run)
    if a.send and a.email:
        ap.error("--send picks the email by today's date; it takes no --email")

    today = today_pacific()
    n = a.email or email_due(today)
    if not n:
        print(f"{today}: no New Year email is dated today. Nothing sent.")
        return 0
    subject, body = load_email(n, a.offer)
    print(f"{today} email {n}: {subject}")

    if n == 4 and not a.test:
        problem = shop_problem(ETSY_SNAPSHOTS, today)
        if problem:
            print(f"Email 4 shop check failed: {problem}.")
            if a.send:
                return 1

    s = send_newsletter.load_secrets()
    # log_redaction.ref() is keyed on this, which keeps idempotency keys stable
    # between runs and addresses out of them.
    unsub_secret = unsubscribe_link.load_secret(s)
    os.environ["UNSUBSCRIBE_SECRET"] = unsub_secret

    if a.test:
        for e in TEST_EMAILS:
            status, detail = send_one(s["resend"]["key"], n, e, subject, body, unsub_secret, idempotent=False)
            print(f"test copy: {status} {detail}")
            if status != "sent":
                return 1
        return 0

    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    with open(LEDGER.with_suffix(".lock"), "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("Another run is already sending. Nothing sent by this one.")
            return 0
        audience = sorted({e.strip().lower() for e in send_newsletter.get_subscribers(s, "cw")})
        if not MIN_AUDIENCE <= len(audience) <= MAX_AUDIENCE:
            print(f"Refusing: {len(audience)} readers is outside {MIN_AUDIENCE} to {MAX_AUDIENCE}.")
            return 1
        offer_to = set()
        if n == OFFER_EMAIL:
            problem = code_problem()
            if problem:
                print(f"Refusing: code {OFFER_CODE} is not working ({problem}).")
                return 1
            offer_to = offer_audience(s, audience)
            if not 0 < len(offer_to) <= MAX_OFFER:
                print(f"Refusing: {len(offer_to)} readers for the offer version is outside 1 to {MAX_OFFER}.")
                return 1
            offer_subject, offer_body = load_email(n, offer=True)
            print(f"offer version: {len(offer_to)} readers, {offer_subject}")
        already = read_sent(LEDGER, n)
        to = [e for e in audience if e not in already]
        print(f"readers {len(audience)}, already sent {len(audience) - len(to)}, to send {len(to)}")
        if a.dry_run:
            print("DRY RUN. Nothing sent.")
            return 0
        sent = failed = 0
        with LEDGER.open("a", encoding="utf-8") as fh:
            for e in to:
                if not send_guard.allow(f"send New Year email {n} to {log_redaction.ref(email=e)}"):
                    continue
                subj, text = (offer_subject, offer_body) if e in offer_to else (subject, body)
                status, detail = send_one(s["resend"]["key"], n, e, subj, text, unsub_secret)
                ledger_append(fh, n, e, status, detail)
                if status == "sent":
                    sent += 1
                else:
                    failed += 1
                    print(f"  {status} {log_redaction.ref(email=e)}: {detail}")
                if status == "quota":
                    print("Resend quota reached, stopping. A later run today picks up the rest.")
                    break
                time.sleep(SLEEP)
        print(f"RESULT email {n}: sent {sent}, failed {failed}, not reached {len(to) - sent - failed}")
        return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
