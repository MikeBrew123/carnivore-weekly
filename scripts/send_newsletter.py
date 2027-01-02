#!/usr/bin/env python3
"""
Send styled HTML newsletters via Resend Broadcasts.

Pulls subscriber emails from Supabase (`newsletter_subscribers`, scoped to the
site) and sends the fully-styled HTML newsletter through Resend so all inline
CSS and table layouts are preserved. Resend is the only sender: Beehiiv and
MailerLite were purged in 2026 and nothing here talks to them.

Usage:
    python3 scripts/send_newsletter.py                    # CW, latest newsletter
    python3 scripts/send_newsletter.py --date 2026-06-01  # CW, specific date
    python3 scripts/send_newsletter.py --site kd          # KetoDial newsletter
    python3 scripts/send_newsletter.py --site pd --date 2026-11-08  # PescoDial issue (JSON)
    python3 scripts/send_newsletter.py --test             # Send test to TEST_EMAILS only
    python3 scripts/send_newsletter.py --dry-run          # Show what would be sent, don't send
"""

if __name__ == "__main__":
    # First, before anything can print: no subscriber address reaches the
    # public Actions log (scripts/log_redaction.py).
    import log_redaction
    log_redaction.install()

import argparse
import json
import os
import sys
import time
from pathlib import Path

import re

import requests

PROJECT_ROOT = Path(__file__).parent.parent
SECRETS_PATH = PROJECT_ROOT / "secrets" / "api-keys.json"

sys.path.insert(0, str(Path(__file__).resolve().parent))
import send_guard  # noqa: E402
import resend_quota  # noqa: E402
import log_redaction  # noqa: E402
from log_redaction import redact  # noqa: E402
from subscriber_hygiene import filter_mailable  # noqa: E402
import unsubscribe_link  # noqa: E402
import pd_newsletter_checks  # noqa: E402

# email (lowercased) -> newsletter_subscribers.id, filled by get_subscribers().
# Only used to name the subscriber in a Resend quota refusal record.
SUBSCRIBER_IDS = {}

SITES = {
    "cw": {
        "name": "Carnivore Weekly",
        "from_email": "newsletter@carnivoreweekly.com",
        "from_name": "Carnivore Weekly",
        "reply_to": "newsletter@carnivoreweekly.com",
        "newsletter_dir": PROJECT_ROOT / "newsletters",
        "content_json": PROJECT_ROOT / "data" / "newsletter_content.json",
    },
    "kd": {
        "name": "KetoDial",
        "from_email": "ketodial@ketodial.com",
        "from_name": "KetoDial — The Weekly Dial-In",
        "reply_to": "newsletter@carnivoreweekly.com",
        "newsletter_dir": PROJECT_ROOT / "ketodial" / "public" / "newsletter",
        "content_json": None,
    },
    "kd_coach": {
        "name": "KetoDial Coach",
        "from_email": "coach@carnivoreweekly.com",
        "from_name": "Your KetoDial Coach",
        "reply_to": "newsletter@carnivoreweekly.com",
        "newsletter_dir": PROJECT_ROOT / "ketodial" / "coach-app" / "emails",
        "content_json": None,
    },
    # PescoDial (Brew, 2026-10-17). Issues are JSON (data/newsletters/pd/<date>.json)
    # rendered through Brew's design in pescodial/scripts/pd_email_shell.py.
    # Same sender and reply-to as the PD drip: pescodial.com has no inbound mail,
    # so replies land on the @carnivoreweekly.com catch-all the writer-inbox sweep reads.
    "pd": {
        "name": "PescoDial",
        "from_email": "sarah@pescodial.com",
        "from_name": "PescoDial",
        "reply_to": "pescodial@carnivoreweekly.com",
        "newsletter_dir": PROJECT_ROOT / "data" / "newsletters" / "pd",
        "content_json": None,
        "issue_json": True,
    },
}

TEST_EMAILS = ["support@carnivoreweekly.com","ketodial@carnivoreweekly.com"]


def who(email):
    """How a run log names a subscriber: row-id reference, never the address."""
    return log_redaction.ref(SUBSCRIBER_IDS.get((email or "").lower()), email)


def load_secrets():
    sb_url = os.environ.get("SUPABASE_URL")
    sb_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    resend_key = os.environ.get("RESEND_API_KEY")
    if sb_url and sb_key and resend_key:
        return {
            "supabase": {"url": sb_url, "service_role_key": sb_key},
            "resend": {"key": resend_key},
        }
    secrets = json.loads(SECRETS_PATH.read_text())
    if not secrets.get("resend", {}).get("key"):
        print("Error: resend.key missing from secrets/api-keys.json")
        sys.exit(1)
    return secrets


def get_subscribers(secrets, site):
    sb = secrets.get("supabase", {})
    url = sb.get("url", "").rstrip("/")
    key = sb.get("service_role_key") or sb.get("anon_key")
    if not url or not key:
        print("Error: supabase.url / supabase.service_role_key missing from secrets")
        sys.exit(1)

    resp = requests.get(
        f"{url}/rest/v1/newsletter_subscribers",
        headers={
            "apikey": key,
            "Authorization": f"Bearer {key}",
        },
        params={
            "select": "id,email",
            "site": f"eq.{site}",
            "status": "eq.active",
        },
    )
    resp.raise_for_status()
    rows = resp.json()
    emails = [row["email"] for row in rows]
    # Kept only so a Resend quota refusal can name the subscriber by id.
    SUBSCRIBER_IDS.update({row["email"].lower(): row.get("id") for row in rows})

    # Fixture guard (Brew, 2026-08-31, bounce review rule 2). Reserved and
    # fixture domains cannot belong to a real person, so mailing one is always
    # a mistake. Runs before every other filter so a fixture cannot slip
    # through a later branch.
    emails, blocked = filter_mailable(emails)
    if blocked:
        print(f"Blocked {len(blocked)} test fixture address(es) from the live send")

    # CW and KD: suppress anyone still working through the 30-day drip. The signup
    # endpoint adds calculator/homepage signups to BOTH lists immediately, but the
    # weekly newsletter must not stack on top of drip emails — send_drip.py
    # graduates them (completed=true) at day 28, after which they receive the
    # weekly automatically. KD joined this rule 2026-09-14; before that 42 of 75
    # active KD subscribers were getting the weekly on top of a drip email.
    #
    # The drip lookup is deliberately NOT filtered by site: both sequences mail
    # from carnivoreweekly.com, so being mid-drip anywhere is enough to hold the
    # weekly back. kd_coach has no drip and is not suppressed.
    # PD joined this rule at launch (Brew, 2026-10-17).
    if site in ("cw", "kd", "pd"):
        drip_resp = requests.get(
            f"{url}/rest/v1/drip_subscribers",
            headers={
                "apikey": key,
                "Authorization": f"Bearer {key}",
            },
            params={
                "select": "email",
                "completed": "eq.false",
                "or": "(unsubscribed.is.null,unsubscribed.eq.false)",
            },
        )
        drip_resp.raise_for_status()
        in_drip = {row["email"].lower() for row in drip_resp.json()}
        suppressed = [e for e in emails if e.lower() in in_drip]
        if suppressed:
            emails = [e for e in emails if e.lower() not in in_drip]
            print(f"Suppressed {len(suppressed)} subscriber(s) still in the 30-day drip")

    return emails


def load_newsletter_html(site_config, date=None):
    newsletter_dir = site_config["newsletter_dir"]
    if date:
        html_path = newsletter_dir / f"{date}.html"
    else:
        html_path = newsletter_dir / "latest.html"
        if not html_path.exists():
            htmls = sorted(newsletter_dir.glob("202*.html"), reverse=True)
            if htmls:
                html_path = htmls[0]

    if not html_path.exists():
        print(f"Error: {html_path} not found")
        sys.exit(1)

    html = html_path.read_text(encoding="utf-8")
    print(f"Loaded {html_path.name} ({len(html):,} bytes)")
    return html, html_path.stem


def load_subject(site_config):
    content_json = site_config.get("content_json")
    if content_json and content_json.exists():
        data = json.loads(content_json.read_text())
        return data.get("subject_line", f"{site_config['name']} Newsletter")
    return f"{site_config['name']} — The Weekly Dial-In"


def unsub_url_for(email, site, secret):
    # kd_coach has no unsubscribe handling of its own; the worker has always mapped
    # an unknown site to cw, so it is signed as cw to keep that behaviour exactly.
    return unsubscribe_link.unsubscribe_url(email, site if site in unsubscribe_link.SITES else "cw", secret)


def personalize_html(html, email, site, secret):
    unsub_url = unsub_url_for(email, site, secret)
    html = html.replace("{{unsubscribe_url}}", unsub_url)
    html = html.replace("{{ unsubscribe_link }}", unsub_url)
    return html


def validate_newsletter_links(html):
    """Check that blog post links in the newsletter resolve to real files."""
    urls = re.findall(r'href="(https://(?:carnivoreweekly|ketodial)\.com/blog/[^"]+)"', html)
    broken = []
    for url in urls:
        path = url.split(".com/", 1)[1].split("?")[0]
        if "carnivoreweekly.com" in url:
            local = PROJECT_ROOT / "public" / path
        else:
            local = PROJECT_ROOT / "ketodial" / "public" / path
        if not local.exists():
            broken.append(url)
    return broken


RESEND_SLEEP = 0.6        # stay under Resend's ~2 req/sec rate limit
RESEND_MAX_RETRIES = 4


def send_via_resend(resend_key, from_email, from_name, reply_to, to_emails, subject, html, site,
                    secrets=None, template=None):
    results = []
    # Raises before the first send if the secret is missing: no unsigned links go out.
    unsub_secret = unsubscribe_link.load_secret(secrets)
    for email in to_emails:
        # Choke point (scripts/send_guard.py). The dry-run path returns long
        # before this loop, so in a live run this changes nothing. It is here
        # so a future edit that reorders main() cannot mail anyone in a dry run.
        if not send_guard.allow(f"send \"{subject}\" to {who(email)}"):
            results.append((email, "blocked", "dry-run"))
            continue
        personalized = personalize_html(html, email, site, unsub_secret)
        # Same List-Unsubscribe the drip has always sent (send_drip.py). The
        # weekly went out without it: verified on a real delivered CW issue
        # (2026-09-06), whose DKIM h= list was
        #   From:To:Reply-To:Subject:Message-ID:Date:MIME-Version:Content-Type
        # with no List-Unsubscribe anywhere. Resend does not add one; the drip
        # has it only because we declare it. Without the header the mailbox
        # provider shows no unsubscribe button and readers reach for "report
        # spam" instead, which costs far more than an unsubscribe.
        #
        # Deliberately the SAME signed url personalize_html puts in the body, so
        # the header and the visible link resolve identically and carry the right
        # brand: &site=cw for CW, &site=kd for KD.
        # List-Unsubscribe-Post is RFC 8058 one-click: Gmail and Yahoo show their
        # own button and POST the same signed link (2027-01-02).
        unsub_url = unsub_url_for(email, site, unsub_secret)
        payload = {
            "from": f"{from_name} <{from_email}>",
            "to": [email],
            "reply_to": reply_to,
            "subject": subject,
            "html": personalized,
            "headers": {
                "List-Unsubscribe": f"<{unsub_url}>",
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
        }
        # Resend allows ~2 requests/second. Without the throttle below this loop
        # blew straight through it and every 429 was filed as "failed" and the
        # subscriber silently dropped: 2026-09-06 lost 113 of 225 that way.
        # send_coach_launch.py has had the same sleep since it was written.
        for attempt in range(RESEND_MAX_RETRIES):
            resp = requests.post(
                "https://api.resend.com/emails",
                headers={
                    "Authorization": f"Bearer {resend_key}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
            if resp.status_code == 429:
                # A quota refusal (daily/monthly cap) does not clear in
                # seconds. Stop retrying; it is recorded below.
                if resend_quota.quota_error_name(429, resend_quota.response_body(resp)):
                    break
                backoff = RESEND_SLEEP * (2 ** attempt) + 1.0
                print(f"  429 rate limited on {who(email)}, retrying in {backoff:.1f}s")
                time.sleep(backoff)
                continue
            break
        quota_name = resend_quota.quota_error_name(resp.status_code, resend_quota.response_body(resp))
        if resp.status_code == 200:
            results.append((email, "sent", resp.json().get("id", "")))
        elif quota_name:
            # Resend quota alarm (deck 920ebe5a): record for a hand re-send and
            # flag the run. Nothing retries a newsletter send on its own.
            resend_quota.record_refusal(
                secrets, site=site, list_name="newsletter",
                subscriber_id=SUBSCRIBER_IDS.get(email.lower()), email=email,
                template=template or "newsletter", subject=subject,
                error_name=quota_name, error_message=resp.text,
                notes="Newsletter send refused over quota. Not queued anywhere: re-send by hand if wanted, then set resent_at.",
            )
            results.append((email, "failed", resend_quota.QuotaRefused(quota_name)))
        elif resp.status_code == 429:
            results.append((email, "failed", f"429 rate limited after {RESEND_MAX_RETRIES} attempts"))
        else:
            results.append((email, "failed", f"{resp.status_code} {resp.text[:90]}"))
        time.sleep(RESEND_SLEEP)
    return results


def main():
    parser = argparse.ArgumentParser(description="Send newsletter via Resend")
    parser.add_argument("--site", choices=["cw", "kd", "kd_coach", "pd"], default="cw", help="Which site (default: cw)")
    parser.add_argument("--date", help="Specific newsletter date (YYYY-MM-DD)")
    parser.add_argument("--test", action="store_true", help="Send only to test email")
    parser.add_argument("--dry-run", action="store_true", help="Show what would be sent")
    args = parser.parse_args()
    send_guard.set_dry_run(args.dry_run)

    site = SITES[args.site]
    secrets = None

    if site.get("issue_json"):
        # PescoDial: the issue must name its date, so a re-run can never pick
        # up a different week's file by accident.
        if not args.date:
            print("Error: --site pd needs --date YYYY-MM-DD (the issue file's date)")
            sys.exit(1)
        issue, html, subject = pd_newsletter_checks.load_issue(site["newsletter_dir"], args.date)
        date_slug = args.date
        if not args.test and not args.dry_run and pd_newsletter_checks.already_sent(site["newsletter_dir"], args.date):
            print(f"ABORTING: the {args.date} PescoDial issue was already sent live. Not sending twice.")
            sys.exit(1)
        problems = pd_newsletter_checks.check_issue(issue, html)
        if problems:
            print(f"  ⚠️  {len(problems)} PescoDial check(s) failed:")
            for pr in problems:
                print(f"     {pr}")
            if not args.test:
                print("  ABORTING: a PescoDial issue that fails a check is skipped, never sent.")
                sys.exit(1)
            print("  (continuing in test mode so Brew can see it)")
    else:
        html, date_slug = load_newsletter_html(site, args.date)
        subject = load_subject(site)

    if args.dry_run:
        to_emails = TEST_EMAILS
    elif args.test:
        to_emails = TEST_EMAILS
        print(f"TEST MODE: sending to the {len(TEST_EMAILS)} test inboxes only")
    else:
        secrets = load_secrets()
        to_emails = get_subscribers(secrets, args.site)
        print(f"Found {len(to_emails)} active subscribers")

    print(f"\n{'=' * 60}")
    print(f"  Site:    {site['name']}")
    print(f"  From:    {site['from_name']} ({site['from_email'].rsplit('@', 1)[-1]})")
    print(f"  Subject: {subject}")
    print(f"  To:      {len(to_emails)} recipient(s)")
    print(f"  HTML:    {len(html):,} bytes")
    print(f"{'=' * 60}\n")

    # Validate blog post links before sending
    broken = validate_newsletter_links(html)
    if broken:
        print(f"  ⚠️  {len(broken)} broken blog link(s) found:")
        for url in broken:
            print(f"     404: {url}")
        if not args.test:
            print("  ABORTING: fix broken links before sending to subscribers.")
            sys.exit(1)
        else:
            print("  (continuing in test mode despite broken links)")

    if args.dry_run:
        print("DRY RUN — no emails sent")
        for email in to_emails:
            print(f"  Would send to: {who(email)}")
        return

    if not secrets:
        secrets = load_secrets()
    resend_key = secrets["resend"]["key"]
    try:
        unsubscribe_link.load_secret(secrets)
    except unsubscribe_link.MissingUnsubscribeSecret as exc:
        print(f"Error: {exc}")
        sys.exit(1)

    results = send_via_resend(
        resend_key, site["from_email"], site["from_name"],
        site["reply_to"], to_emails, subject, html, args.site,
        secrets=secrets, template=f"newsletter/{date_slug}",
    )

    sent = sum(1 for _, status, _ in results if status == "sent")
    failed = sum(1 for _, status, _ in results if status == "failed")

    print(f"\nResults: {sent} sent, {failed} failed")
    for email, status, detail in results:
        icon = "✅" if status == "sent" else "❌"
        print(f"  {icon} {who(email)} — {redact(detail)[:60]}")

    if site.get("issue_json") and not args.test and sent:
        pd_newsletter_checks.mark_sent(site["newsletter_dir"], args.date, sent=sent, failed=failed)

    if failed:
        pct = failed * 100 // max(len(results), 1)
        print("")
        print("=" * 62)
        print(f"  {failed} of {len(results)} SUBSCRIBERS DID NOT RECEIVE THIS ({pct}%)")
        print("  These addresses were skipped, not queued. Nothing retries them.")
        print("=" * 62)
        for email, status, detail in results:
            if status == "failed":
                print(f"  MISSED: {who(email)} — {redact(detail)[:70]}")
        sys.exit(1)


if __name__ == "__main__":
    main()
