#!/usr/bin/env python3
"""Click the LIVE unsubscribe link for every brand and check the database saved it.

Runs daily (.github/workflows/unsubscribe-check.yml). Each run makes a throwaway
@example.com reader in both subscriber tables, unsubscribes it through the real
signed link (a normal click for the drip side, the one-click POST as well), reads
the rows back and deletes them. Exit 1 means real readers may not be able to get
off a list. No email is sent.
"""
import sys
import uuid

import requests

import unsubscribe_link
from send_drip import load_secrets
import json
import os
from pathlib import Path

TABLES = ("drip_subscribers", "newsletter_subscribers")


def main():
    secrets = load_secrets()
    local = Path(__file__).resolve().parent.parent / "secrets" / "api-keys.json"
    unsub_secret = unsubscribe_link.load_secret(
        json.loads(local.read_text()) if local.exists() and not os.environ.get("UNSUBSCRIBE_SECRET") else None)
    sb = secrets["supabase"]
    headers = {"apikey": sb["service_role_key"], "Authorization": f"Bearer {sb['service_role_key']}"}
    problems = []

    def rest(method, table, **kw):
        r = requests.request(method, f"{sb['url']}/rest/v1/{table}", headers=headers, timeout=30, **kw)
        r.raise_for_status()
        return r

    for site in unsubscribe_link.SITES:
        for method in ("GET", "POST"):
            email = f"unsub-check-{uuid.uuid4().hex[:12]}@example.com"
            only = {"email": f"eq.{email}"}
            try:
                rest("POST", "drip_subscribers", json={"email": email, "site": site, "current_day": 1,
                                                       "completed": True, "unsubscribed": False})
                rest("POST", "newsletter_subscribers", json={"email": email, "site": site, "status": "active"})
                url = unsubscribe_link.unsubscribe_url(email, site, unsub_secret)
                res = requests.request(method, url, timeout=30,
                                       data="List-Unsubscribe=One-Click" if method == "POST" else None)
                if res.status_code != 200:
                    problems.append(f"{site} {method}: link returned HTTP {res.status_code}")
                drip = rest("GET", "drip_subscribers", params={**only, "select": "unsubscribed"}).json()
                news = rest("GET", "newsletter_subscribers", params={**only, "select": "status"}).json()
                if not drip or drip[0]["unsubscribed"] is not True:
                    problems.append(f"{site} {method}: drip row was not unsubscribed")
                if not news or news[0]["status"] != "unsubscribed":
                    problems.append(f"{site} {method}: newsletter row was not unsubscribed")
            except Exception as e:  # noqa: BLE001 - any failure is a failed check
                problems.append(f"{site} {method}: {type(e).__name__}")
            finally:
                for table in TABLES:
                    try:
                        rest("DELETE", table, params=only)
                    except Exception:  # noqa: BLE001
                        problems.append(f"{site} {method}: could not delete the test row from {table}")

    for p in problems:
        print(f"FAIL {p}")
    print(f"unsubscribe check: {'FAILED' if problems else 'all brands OK'}")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
