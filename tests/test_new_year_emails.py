#!/usr/bin/env python3
"""CW New Year sends (scripts/send_new_year.py). No network, no email.

Run: python3 tests/test_new_year_emails.py
"""
import json
import os
import sys
import tempfile
from datetime import date
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
os.environ["UNSUBSCRIBE_SECRET"] = "test-secret"
import send_new_year as ny  # noqa: E402

FAILED = []
READERS = [f"reader{i}@example.com" for i in range(300)]


def check(name, ok):
    print(("PASS " if ok else "FAIL ") + name)
    if not ok:
        FAILED.append(name)


class Resp:
    def __init__(self, code=200, body=None):
        self.status_code, self._b = code, body or {"id": "x"}
        self.text = json.dumps(self._b)

    def json(self):
        return self._b


def run(day, tmp, readers=READERS, replies=None, argv=("--send",)):
    calls = []

    def post(url, headers=None, json=None, timeout=None):
        calls.append((json["to"][0], json["subject"], headers.get("Idempotency-Key"), json))
        r = replies(len(calls)) if replies else Resp()
        if isinstance(r, Exception):
            raise r
        return r

    with mock.patch.object(ny, "LEDGER", tmp / "l.jsonl"), \
         mock.patch.object(ny, "ETSY_SNAPSHOTS", tmp / "etsy.jsonl"), \
         mock.patch.object(ny, "today_pacific", lambda: day), \
         mock.patch.object(ny.time, "sleep", lambda s: None), \
         mock.patch.object(ny.send_newsletter, "load_secrets", lambda: {"resend": {"key": "k"}}), \
         mock.patch.object(ny.send_newsletter, "get_subscribers", lambda s, site: list(readers)), \
         mock.patch.object(ny.requests, "post", post):
        return ny.main(list(argv)), calls


def etsy(tmp, day, titles):
    (tmp / "etsy.jsonl").write_text(json.dumps({"date": day, "listings": [{"title": t} for t in titles]}) + "\n")


def main():
    for n in ny.SCHEDULE:
        subject, body = ny.load_email(n)
        check(f"email {n}: subject, unsubscribe slot, no em dash",
              bool(subject) and body.count('href="{{unsubscribe_url}}"') == 1 and "\u2014" not in body)
    check("reply-to is not a personal address", ny.REPLY_TO == "sarah@carnivoreweekly.com")
    check("ledger is gitignored",
          os.system(f"git -C {ROOT} check-ignore -q reports/new-year-2027-send-ledger.jsonl") == 0)

    with tempfile.TemporaryDirectory() as d:
        t = Path(d)
        for day in (date(2026, 12, 31), date(2027, 1, 2), date(2027, 1, 3), date(2028, 1, 1)):
            check(f"nothing goes out on {day}", run(day, t) == (0, []))
        check("dry run posts nothing", run(date(2027, 1, 1), t, argv=("--dry-run",)) == (0, []))

        rc, calls = run(date(2027, 1, 1), t)
        p = calls[0][3]
        check("Jan 1 sends email 1 to every reader once",
              rc == 0 and sorted(c[0] for c in calls) == sorted(READERS) and calls[0][1] == ny.load_email(1)[0])
        check("signed link in body and header", "{{" not in p["html"] and "sig=" in p["html"]
              and "sig=" in p["headers"]["List-Unsubscribe"])
        check("idempotency keys are unique and hold no address",
              len({c[2] for c in calls}) == 300 and not any("@" in c[2] for c in calls))
        check("second run the same day sends nobody again", run(date(2027, 1, 1), t) == (0, []))
        rc, calls = run(date(2027, 1, 4), t, readers=READERS[1:])
        check("Jan 4 sends email 2, and skips someone who unsubscribed",
              len(calls) == 299 and calls[0][1] == ny.load_email(2)[0] and READERS[0] not in [c[0] for c in calls])

    with tempfile.TemporaryDirectory() as d:
        t = Path(d)
        rc, calls = run(date(2027, 1, 6), t, replies=lambda i: Resp(422, {"name": "bad"}) if i == 5 else Resp())
        rc2, retry = run(date(2027, 1, 6), t)
        check("one refusal exits 1, and the next run retries only that reader",
              rc == 1 and len(calls) == 300 and rc2 == 0 and [c[0] for c in retry] == [calls[4][0]]
              and retry[0][2] == calls[4][2])
        rc, calls = run(date(2027, 1, 14), t, replies=lambda i: ny.requests.ConnectionError() if i == 1 else Resp())
        check("a dropped connection is retried with the same key", rc == 0 and calls[0][2] == calls[1][2])

    with tempfile.TemporaryDirectory() as d:
        t = Path(d)
        rc, calls = run(date(2027, 1, 1), t, replies=lambda i: Resp(429, {"name": "daily_quota_exceeded"}))
        check("quota refusal stops the run", rc == 1 and len(calls) == 1)
        for size in (0, 249, 501):
            check(f"refuses an audience of {size}",
                  run(date(2027, 1, 1), t, readers=[f"r{i}@example.com" for i in range(size)]) == (1, []))

        good = ["Carnivore Diet Food List Printable", "Carnivore Diet Starter Bundle"]
        jan11 = date(2027, 1, 11)
        check("email 4 held with no shop data", run(jan11, t) == (1, []))
        etsy(t, "2027-01-11", ["Keto Diet Food List"])
        check("email 4 held if the listings are gone", run(jan11, t) == (1, []))
        etsy(t, "2027-01-05", good)
        check("email 4 held on old shop data", run(jan11, t) == (1, []))
        etsy(t, "2027-01-11", good)
        check("email 4 goes out when the shop checks out", len(run(jan11, t)[1]) == 300)
        (t / "l.jsonl").write_text("{broken\n")
        try:
            run(date(2027, 1, 1), t)
            check("a damaged ledger stops the run", False)
        except ValueError:
            check("a damaged ledger stops the run", True)
    return 1 if FAILED else 0


if __name__ == "__main__":
    sys.exit(main())
