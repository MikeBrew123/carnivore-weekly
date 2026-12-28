#!/usr/bin/env python3
"""Run: python3 tests/test_post_labels.py"""

import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
from check_post_labels import find_problems, post_problems  # noqa: E402

OK = "<blockquote>I'm not a doctor.</blockquote>"
CASES = [
    ("no disclaimer needed", {"content": "<p>x</p>"}, 0),
    ("labelled affiliate link", {"content": OK + '<a href="https://amzn.to/abc" rel="noopener sponsored">x</a>'}, 0),
    ("unlabelled affiliate link", {"content": OK + '<a href="https://amzn.to/abc" rel="noopener">x</a>'}, 1),
    ("unlabelled butcherbox", {"content": OK + "<a href='https://butcherbox.pxf.io/x'>x</a>"}, 1),
    ("amazon with a tag", {"content": OK + '<a href="https://www.amazon.com/dp/1?tag=cw-20">x</a>'}, 1),
    ("markdown affiliate link", {"content": OK + "[x](https://amzn.to/abc)"}, 1),
    ("ordinary link", {"content": OK + '<a href="https://www.cdc.gov/">x</a>'}, 0),
]


def main():
    failed = 0
    for name, post, want in CASES:
        got = len(post_problems(post))
        print(f"  {'PASS' if got == want else 'FAIL'}  {name}")
        failed += got != want

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / "data").mkdir()
        bad = '<a href="https://amzn.to/abc">x</a>'
        posts = [{"slug": "queued", "status": "ready", "content": bad},
                 {"slug": "old", "status": "published", "content": bad}]
        (root / "data" / "blog_posts.json").write_text(json.dumps({"blog_posts": posts}))
        found = [m for _, m in find_problems(root)]
        ok = len(found) == 1 and found[0].startswith("queued:")
        print(f"  {'PASS' if ok else 'FAIL'}  queue only")
        failed += not ok

    print(f"\n{failed} failed")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
