#!/usr/bin/env python3
"""A reader is only marked finished once they are really on the weekly list.

No network. Run: python3 tests/test_drip_graduation.py
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
os.environ.setdefault("UNSUBSCRIBE_SECRET", "test-unsubscribe-secret")

import requests  # noqa: E402
import send_drip  # noqa: E402


class _Resp:
    def __init__(self, status):
        self.status_code = status
        self.text = "body"


def _boom(*args, **kwargs):
    raise requests.ConnectionError("down")


def main():
    failed = 0
    cases = [("saved", lambda *a: _Resp(201), True),
             ("already on the list", lambda *a: _Resp(409), True),
             ("refused", lambda *a: _Resp(400), False),
             ("server error", lambda *a: _Resp(500), False),
             ("network down", _boom, False)]
    send_drip.CFG = {"newsletter_site": "cw"}
    for name, insert, want in cases:
        send_drip.supabase_insert = insert
        got = send_drip.join_weekly_list({}, "reader@example.com")
        print(f"  {'PASS' if got is want else 'FAIL'}  {name}")
        failed += got is not want

    # The order matters: the insert result is checked before completed is written.
    src = Path(send_drip.__file__).read_text()
    block = src[src.index("if next_day > FINAL_DAY:"):src.index("completed drip, added to")]
    ordered = block.index("if not join_weekly_list") < block.index('"completed": True')
    print(f"  {'PASS' if ordered else 'FAIL'}  list join is checked before the drip is closed")
    failed += not ordered

    print(f"\n{failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
