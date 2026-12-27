#!/usr/bin/env python3
"""
Article pictures: ours first, then a new one that must pass a look.

No network, no keys, no money: every paid call is faked and everything runs in
a temp folder.   Run: python3 tests/test_post_images.py
"""

import contextlib
import io
import json
import shutil
import sys
import tempfile
import urllib.error
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import generate_post_images as g  # noqa: E402
import photo_check  # noqa: E402
from image_budget import ImageBudget  # noqa: E402

FAILED = []


def check(name, ok, detail=""):
    print(f"  {'PASS' if ok else 'FAIL'}  {name} {'' if ok else detail}")
    if not ok:
        FAILED.append(name)


class World:
    def __init__(self, posts, photos=(), cap=1.0, picks=(), looks=()):
        self.dir = Path(tempfile.mkdtemp(prefix="postimg-"))
        self.picks, self.looks = list(picks), list(looks)
        self.made = self.looked = self.asked = 0
        self.faults = []
        self.refuse = False
        for d in ("public/images/blog", "ketodial/public/images/blog", "data"):
            (self.dir / d).mkdir(parents=True)
        for p in photos:
            f = self.dir / ("ketodial/public" if p["site"] == "kd" else "public") / p["path"].lstrip("/")
            f.write_bytes(b"ours")
        (self.dir / "data/good.json").write_text(json.dumps({"rest_days": 120, "photos": list(photos)}))
        (self.dir / "data/posts.json").write_text(json.dumps({"blog_posts": posts}))
        (self.dir / "data/budget.json").write_text(json.dumps({
            "enabled": True, "daily_cap_usd": cap, "timezone": "America/Vancouver",
            "unit_costs_usd": {g.IMAGE_MODEL: 0.139, g.PROMPT_MODEL: 0.0006, g.CHECK_MODEL: 0.01}}))

    def run(self, *args):
        def pick(key, post, photos, strict=True):
            self.asked += 1
            n = self.picks.pop(0) if self.picks else 0
            return photos[n - 1] if n else None

        def picture(token, prompt):
            if self.refuse:
                raise urllib.error.HTTPError("x", 403, "Forbidden", None, None)
            self.made += 1
            return f"new{self.made}"

        def look(key, jpg, title=""):
            self.looked += 1
            return self.looks.pop(0) if self.looks else (True, "fine")

        def prompt(*a, last_fault="", **k):
            self.faults.append(last_fault)
            return "scene"

        fakes = {
            "BASE_DIR": self.dir, "POSTS_FILE": self.dir / "data/posts.json",
            "GOOD_PHOTOS_FILE": self.dir / "data/good.json",
            "CW_IMAGES_DIR": self.dir / "public/images/blog",
            "KD_IMAGES_DIR": self.dir / "ketodial/public/images/blog",
            "load_secrets": lambda: {"anthropic": {"key": "x"}, "replicate": {"api_token": "x"}},
            "ImageBudget": lambda **k: ImageBudget(
                config_file=self.dir / "data/budget.json", ledger_file=self.dir / "data/ledger.jsonl", **k),
            "today_str": lambda tz=None: "2027-01-10",
            "pick_our_photo": pick, "order_picture": picture, "download": lambda url: url.encode(), "look_at_photo": look,
            "build_image_prompt": prompt,
        }
        old = {k: getattr(g, k) for k in fakes}
        argv, run = sys.argv, g.subprocess.run
        out = io.StringIO()
        try:
            for k, v in fakes.items():
                setattr(g, k, v)
            g.subprocess.run = lambda *a, **k: None
            sys.argv = ["x", *args]
            with contextlib.redirect_stdout(out):
                g.main()
        finally:
            for k, v in old.items():
                setattr(g, k, v)
            g.subprocess.run, sys.argv = run, argv
        self.out = out.getvalue()
        return {p["slug"]: p.get("image") for p in json.loads((self.dir / "data/posts.json").read_text())["blog_posts"]}


def post(slug, site="cw", day="2027-01-12", **kw):
    return {"slug": slug, "title": slug, "site": site, "status": "ready", "publish_date": day, **kw}


def ours(name, site="cw", folder="/images/blog/"):
    return {"path": folder + name, "site": site, "shows": name}


BAD = (False, "twenty tiny eggs")

w = World([post("a")], [ours("steak.jpg")], picks=[1])
check("a photo we own is used first", w.run()["a"] == "/images/blog/steak.jpg" and w.made == 0)

w = World([post("a"), post("b")], [ours("steak.jpg")], picks=[1, 1])
r = w.run()
check("two posts in one run never share a photo", r["b"] == "/images/blog/b.jpg", r)

w = World([post("old", day="2026-10-01", image="/images/blog/steak.jpg"), post("a")], [ours("steak.jpg")], picks=[1])
check("a photo used in the last 120 days rests", w.run()["a"] == "/images/blog/a.jpg" and w.asked == 0)

w = World([post("old", day="2026-08-01", image="/images/blog/steak.jpg"), post("a")], [ours("steak.jpg")], picks=[1])
check("a rested photo can come back", w.run()["a"] == "/images/blog/steak.jpg")

w = World([post("a")], [ours("roundup-2027-01-03.jpg", folder="/images/")], picks=[1])
check("a recent roundup photo rests too", w.run()["a"] == "/images/blog/a.jpg")

w = World([post("a")], [ours("salad.jpg", "kd")], picks=[1])
check("KetoDial photos never land on Carnivore Weekly", w.run()["a"] == "/images/blog/a.jpg" and w.asked == 0)

w = World([post("2027-01-12-k", "kd")], [ours("steak.jpg")], picks=[1])
r = w.run("--site", "kd")
check("a CW photo used on KetoDial is copied there",
      r["2027-01-12-k"] == "/images/blog/steak.jpg" and (w.dir / "ketodial/public/images/blog/steak.jpg").exists(), r)

w = World([post("a")], looks=[BAD, (True, "ok")])
r = w.run()
check("a bad new picture is thrown away and the second kept",
      r["a"] and (w.dir / "public/images/blog/a.jpg").read_bytes() == b"new2" and w.faults == ["", "twenty tiny eggs"], r)

w = World([post("a")], looks=[BAD, BAD, (True, "never reached")])
r = w.run()
check("two bad pictures stop it: no loop, nothing published",
      r["a"] is None and w.made == 2 and not (w.dir / "public/images/blog/a.jpg").exists(), (r, w.made))

w = World([post("a")], [ours("steak.jpg")], picks=[0, 1], looks=[BAD, BAD])
check("after two bad pictures it falls back to ours", w.run()["a"] == "/images/blog/steak.jpg")

w = World([post("a")], cap=0.145)
check("no picture is bought if the look cannot be paid for", w.run()["a"] is None and w.made == 0)

w = World([post("a")], [ours("steak.jpg")], picks=[0, 1])
w.refuse = True
r = w.run()
rows = (w.dir / "data/ledger.jsonl").read_text()
check("a refused order costs nothing and falls back to ours", r["a"] == "/images/blog/steak.jpg" and g.IMAGE_MODEL not in rows)

w = World([post("a")])
w.run("--dry-run")
check("a dry run calls nothing and saves nothing",
      w.made + w.looked + w.asked == 0 and not (w.dir / "data/ledger.jsonl").exists())


def queued(looks, **kw):
    live = {**post("live", image="/images/blog/live.jpg"), "status": "published"}
    w = World([post("a", image="/images/blog/a.jpg"), live], looks=looks, **kw)
    for n in ("a", "live"):
        (w.dir / f"public/images/blog/{n}.jpg").write_bytes(b"first")
    return w


w = queued([(True, "fine")])
w.run("--recheck")
check("recheck keeps a good queued picture and skips live posts",
      w.looked == 1 and w.made == 0 and (w.dir / "public/images/blog/a.jpg").read_bytes() == b"first")

w = queued([BAD, (True, "ok")])
w.run("--recheck")
check("recheck replaces a bad queued picture", (w.dir / "public/images/blog/a.jpg").read_bytes() == b"new1")

w = queued([BAD, BAD, BAD])
r = w.run("--recheck")
check("recheck with no replacement leaves the post as it was", r["a"] == "/images/blog/a.jpg" and w.made == 2)

yes = {k: True for k in photo_check.QUESTIONS}
check("six yeses pass", photo_check.parse_reply(json.dumps({**yes, "sees": "steak"}))[0])
for k in yes:
    check(f"a no on {k} fails", not photo_check.parse_reply(json.dumps({**yes, k: False}))[0])
check("a missing answer fails", not photo_check.parse_reply('{"sees": "steak"}')[0])
check("an unreadable answer fails", not photo_check.parse_reply("Looks great!")[0])
check("'true' as text does not count as a yes", not photo_check.parse_reply(json.dumps({**yes, "appetizing": "true"}))[0])

book = json.loads((ROOT / "data" / "good_photos.json").read_text())
check("every approved CW photo exists",
      all((ROOT / "public" / p["path"].lstrip("/")).exists() for p in book["photos"] if p["site"] == "cw"))
costs = json.loads((ROOT / "config" / "image-budget.json").read_text())["unit_costs_usd"]
check("every model used has a price", all(m in costs for m in (g.IMAGE_MODEL, g.PROMPT_MODEL, g.CHECK_MODEL)))

print(f"\n{len(FAILED)} failed")
sys.exit(1 if FAILED else 0)
