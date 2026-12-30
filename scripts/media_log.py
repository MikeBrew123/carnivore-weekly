#!/usr/bin/env python3
"""The one log of every picture and clip we own. LOOK HERE BEFORE MAKING A NEW ONE.

    media_log.py find pork chop [--site cw|kd|pd] [--strict] [--all]   what do we already have? (from any of our Macs)
    media_log.py check <pexels link, number or file>         is it blocked? ask before downloading or remaking
    media_log.py reject <item> --for WHERE --why REASON      put a picture rejection on record
    media_log.py cleanup [--hold]      what the rules would delete or replace (--hold: only with Brew's yes)
    media_log.py update [--limit N] [--minutes M]   log new items, re-check rejected ones, re-describe old ones
    media_log.py page                  rebuild the searchable page (Mini only)

The rules live in media_rules.py. Full note: docs/media-manager.md.

The log lives on the Mini (~/CWYouTube-staging/data/media-log.json): website photos (CW, KD), shop
pictures, stock clips, stock photos, Facebook pictures and ad artwork. Runs nightly there (com.cwyt.medialog).
The page: https://minibrew.tail4bb545.ts.net:8448/pages/media/ (our own devices only). Where a photo is used is
worked out from blog_posts.json and licenses.csv each time, never typed in.
"""
import base64
import csv
import fcntl
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.request
from datetime import date, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import media_rules as rules  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
if not (REPO / "data" / "blog_posts.json").exists():
    REPO = Path.home() / "Developer" / "carnivore-weekly"
STUDIO = Path(os.environ.get("MEDIA_STUDIO") or Path.home() / "CWYouTube-staging")    # MEDIA_STUDIO: tests
FULL_LOG = STUDIO / "data" / "media-log.json"
THUMBS = STUDIO / "data" / "media-thumbs"
REJECTS = STUDIO / "data" / "media-rejections.jsonl"      # video checker and by hand
PHOTO_REJECTS = REPO / "data" / "photo_rejections.jsonl"  # article photo check (in git: it runs off the Mini)
GONE = STUDIO / "data" / "media-gone.jsonl"               # one line for everything the rules removed
MINUTES = 90                                              # nightly time allowed for re-describing old items
MODEL = "gemma4:26b-a4b-it-q4_K_M"
PICS = {".jpg", ".jpeg", ".png", ".webp"}
SKIP = re.compile(r"(-(400|480|800|960|1600)w?$)|logo|icon|pixel|favicon|texture|(^|-)og-", re.I)
STOP = set("the and for with your you what how why when that this from are not carnivore diet keto week day "
           "after most does can its into than have about just more people".split())
ASK = ("This {what} belongs to {who}. Brown crumbles are cooked ground beef, never granola, cereal or chocolate, and a "
       "small round browned piece is a steak or a patty, never a pastry. Look hard before naming a meat: salmon or fish "
       "cakes look like beef patties, and a tied raw roast is meat, not a knife on a board. {hint}Describe it for a "
       "searchable library. JSON with keys: shows (max 18 words, the exact foods and setting{motion}), foods (list), "
       "non_carnivore_food (list of vegetables, fruit, bread, pasta or potatoes on show; leave out salt, herbs, coffee, "
       "water and house plants; may be empty), high_carb_food (list of bread, pasta, rice, potatoes, sweets, sugary "
       "drinks, grains, beans or sweet fruit on show; may be empty), meat_or_poultry (list of any meat or bird on show, "
       "including bacon, sausage and broth; fish and eggs are not meat; may be empty), cooked (one of: raw, cooked, "
       "both, no food), readable_text (bool, true if any writing, numbers or labels are visible), people (bool, true "
       "if any part of a person is visible), age_group (child, young adult, middle aged, senior, or empty if no face "
       "or body to judge by), mood (one word such as happy, worried, tired, calm, or empty), appetizing (1-5, how much "
       "the food makes you want to eat it, 0 if there is no food).")
WHO = {"cw": "a meat and eggs diet website", "kd": "a low carb keto website", "etsy": "a low carb recipe shop",
       "all": "a meat and eggs diet video channel"}


def words(text):
    out = set()
    for w in re.findall(r"[a-z]{3,}", re.sub(r"<[^>]+>", " ", text or "").lower()):
        if w not in STOP:
            out.add(w[:-1] if w.endswith("s") and len(w) > 4 else w)
    return out


def load(path):
    return json.loads(path.read_text())["media"] if path.exists() else []


def save(path, media, note):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({"note": note, "media": media}, indent=1, ensure_ascii=False) + "\n")
    tmp.replace(path)


# ---------- Mini side ----------
def everything():
    """(key, kind, site, file, shown path) for each picture or clip we own, one row per picture."""
    rows = []

    def add(kind, site, folder, shown, deep=False):
        if not folder.is_dir():
            return
        files = sorted(f for f in (folder.rglob("*") if deep else folder.glob("*"))
                       if f.suffix.lower() in PICS and not SKIP.search(f.stem))
        # .jpg before .webp/.png, so a picture saved twice is logged once
        files.sort(key=lambda f: (f.with_suffix("").as_posix(), [".jpg", ".jpeg", ".png", ".webp"].index(f.suffix.lower())))
        stems = set()
        for f in files:
            s = f.with_suffix("").as_posix()
            if s in stems:
                continue
            stems.add(s)
            rel = f.relative_to(folder).as_posix()
            rows.append((f"{kind}:{site}:{rel}", kind, site, f, f"{shown}/{rel}"))

    cw, kd, shop = REPO / "public/images", REPO / "ketodial/public/images", REPO / "etsy/products"
    add("blog", "cw", cw / "blog", "/images/blog")
    add("site", "cw", cw, "/images")
    add("blog", "kd", kd / "blog", "/images/blog")
    add("site", "kd", kd, "/images")
    add("recipe", "kd", kd / "recipes", "/images/recipes")
    for sub in ("product-images", "mockups", "food-pyramids", "listing-images", "keto-dessert-cards/food-photos"):
        add("shop", "etsy", shop / sub, f"etsy/products/{sub}", deep=True)
    for f in sorted((STUDIO / "assets/stock/image").glob("*")):
        if f.suffix.lower() in PICS:
            rows.append((f"stock:{f.name}", "stock photo", "all", f, f"assets/stock/image/{f.name}"))
    for f in sorted((STUDIO / "assets/stock/video").glob("*.mp4")):
        rows.append((f"stock:{f.name}", "stock clip", "all", f, f"assets/stock/video/{f.name}"))
    # one folder a week, named by post date, so new weeks are picked up on their own
    for f in sorted((STUDIO / "assets/facebook").glob("*/*")):
        if f.suffix.lower() in PICS:
            rel = f"{f.parent.name}/{f.name}"
            rows.append((f"facebook:{rel}", "Facebook picture", "cw", f, f"assets/facebook/{rel}"))
    for f in sorted((STUDIO / "assets/ads").glob("*")):
        if f.suffix.lower() in PICS or f.suffix == ".mp4":
            rows.append((f"ad:{f.name}", "ad artwork", "cw", f, f"assets/ads/{f.name}"))
    return rows


def frame(f, out, size):
    """A picture of the item (two seconds in, for a clip), at most size pixels a side."""
    out.unlink(missing_ok=True)
    for seek in ((["-ss", "2"] if f.suffix == ".mp4" else []), []):
        subprocess.run(["/opt/homebrew/bin/ffmpeg", "-v", "error", "-y", *seek, "-i", str(f), "-frames:v", "1", "-vf",
                        f"scale='min({size},iw)':'min({size},ih)':force_original_aspect_ratio=decrease", "-q:v", "4", str(out)],
                       stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        if out.exists():
            return True
    return False


def sha_of(f):
    h = hashlib.sha1()
    with open(f, "rb") as fh:
        for block in iter(lambda: fh.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()[:16]


def replaced(e, size, sha):
    """Is this a different file from the one described? Same name and even same size do not prove it is not."""
    return e.get("stamp") != size or bool(e.get("sha")) and e["sha"] != sha


def drop_thumb(key):
    (THUMBS / (hashlib.md5(key.encode()).hexdigest()[:16] + ".jpg")).unlink(missing_ok=True)


def thumb(key, f):
    THUMBS.mkdir(parents=True, exist_ok=True)
    out = THUMBS / (hashlib.md5(key.encode()).hexdigest()[:16] + ".jpg")
    return out if out.exists() or frame(f, out, 480) else None


def moments(f):
    """Where in a clip to look: start, middle and end. A still has one."""
    if f.suffix != ".mp4":
        return [None]
    p = subprocess.run(["/opt/homebrew/bin/ffprobe", "-v", "error", "-show_entries", "format=duration", "-of",
                        "csv=p=0", str(f)], capture_output=True, text=True, timeout=60)
    try:
        d = float(p.stdout.strip())
    except ValueError:
        return [None]
    return [min(0.4, d / 4), d / 2, max(d - 0.6, d * 0.75)]


def frames(f):
    """Sharp copies to look at, thrown away afterwards."""
    out = []
    for i, at in enumerate(moments(f)):
        pic = STUDIO / "data" / f"media-look-{i}.jpg"
        pic.unlink(missing_ok=True)
        subprocess.run(["/opt/homebrew/bin/ffmpeg", "-v", "error", "-y", *(["-ss", f"{at:.2f}"] if at is not None else []),
                        "-i", str(f), "-frames:v", "1", "-vf",
                        "scale='min(896,iw)':'min(896,ih)':force_original_aspect_ratio=decrease", "-q:v", "4", str(pic)],
                       stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
        if pic.exists():
            out.append(pic)
    return out


def look(pics, site, hint=""):
    clip = len(pics) > 1
    ask = ASK.format(who=WHO[site], what=f"video clip (shown as {len(pics)} frames: start, middle, end)" if clip else "photo",
                     motion=", and what happens" if clip else "",
                     hint=f"A careful checker who saw it said: \"{hint[:400]}\". Check that against what you see. " if hint else "")
    body = {"model": MODEL, "stream": False, "think": False, "format": "json",
            "options": {"temperature": 0, "num_ctx": 65536},
            "messages": [{"role": "user", "content": ask,
                          "images": [base64.b64encode(p.read_bytes()).decode() for p in pics]}]}
    req = urllib.request.Request("http://127.0.0.1:11434/api/chat", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    d = json.loads(json.load(urllib.request.urlopen(req, timeout=240))["message"]["content"])

    def listed(k):
        v = d.get(k) or []
        return [str(x) for x in (v if isinstance(v, list) else [v])][:12]

    people = bool(d.get("people", True))
    return {"v": 2, "shows": str(d["shows"])[:200], "foods": listed("foods"), "plants": listed("non_carnivore_food"),
            "carbs": listed("high_carb_food"), "meat": listed("meat_or_poultry"), "cooked": str(d.get("cooked") or "")[:12],
            "text": bool(d.get("readable_text", True)), "people": people,
            "age": str(d.get("age_group") or "")[:20] if people else "", "mood": str(d.get("mood") or "")[:20] if people else "",
            "look": int(d.get("appetizing") or 0)}


def fingerprint(pic):
    """A 64 bit picture hash, so the same photo saved twice (CW and KD copies, a Facebook crop) counts as one."""
    p = subprocess.run(["/opt/homebrew/bin/ffmpeg", "-v", "error", "-i", str(pic), "-vf", "scale=9:8,format=gray",
                        "-frames:v", "1", "-f", "rawvideo", "-"], stdin=subprocess.DEVNULL, capture_output=True, timeout=60)
    b = p.stdout
    if len(b) < 72:
        return ""
    return "%016x" % sum(1 << (y * 8 + x) for y in range(8) for x in range(8) if b[y * 9 + x] > b[y * 9 + x + 1])


def pages_using(cards=True):
    """(site, photo path without its extension) -> the web pages that show it. cards=False leaves out pictures
    that are only a link to another page (related article thumbnails), which are not a fresh use."""
    seen = {}
    for site, root in (("cw", REPO / "public"), ("kd", REPO / "ketodial/public")):
        for f in root.rglob("*.html"):
            html = f.read_text(errors="ignore")
            if not cards:
                html = re.sub(r"<a\b[^>]*>.*?</a>", " ", html, flags=re.S | re.I)
            for p in set(re.findall(r"(/images/[A-Za-z0-9_./-]+?)(?:-\d+w)?\.(?:jpe?g|png|webp)", html)):
                seen.setdefault((site, p), set()).add(f.relative_to(root).with_suffix("").as_posix())
    return seen


def video_uses():
    """stock file -> the videos that use it. A long video and the Shorts cut from it count once."""
    out = {}
    db = STUDIO / "data" / "ledger.sqlite"
    if not db.exists():
        return out
    con = sqlite3.connect(f"file:{db}?mode=ro", uri=True)
    for path, vid, parent in con.execute("SELECT a.asset_path, a.video_id, v.parent_id FROM assets_used a "
                                         "LEFT JOIN videos v ON v.id = a.video_id"):
        if not vid.startswith(("test-", "dryrun")):
            out.setdefault(path, set()).add(parent or vid)
    con.close()
    return out


def where_used(kind, site, shown, posts, licences, pages):
    if kind in ("blog", "site", "recipe"):
        queued = {"blog/" + p["slug"] for p in posts if p.get("image") == shown and p.get("site", "cw") == site
                  and p.get("status") == "ready"}
        # the index pages list every article, so they only count when nothing else shows the photo
        on = pages.get((site, shown.rsplit(".", 1)[0]), set())
        return sorted(({p for p in on if not p.endswith("index")} or on) | queued)
    if kind == "Facebook picture":
        return ["Facebook " + Path(shown).stem]
    if kind == "ad artwork":
        return ["made for ads"]      # so it is never picked as a fresh, unused picture
    if kind.startswith("stock"):
        return [u for u in licences.get(shown, {}).get("used", "").split(";") if u.strip()]
    return []


def rows_of(path):
    out = []
    for line in path.read_text().splitlines() if path.exists() else []:
        try:
            out.append(json.loads(line))
        except ValueError:
            continue
    return out


def rejections():
    return rows_of(REJECTS) + rows_of(PHOTO_REJECTS)


def reject(item, meant_for, why, by, shows="", path=None, size=None):
    """Put one rejection on record. The same item, place and reason is only written once."""
    path = path or REJECTS
    row = {"at": datetime.now().isoformat(timespec="seconds"), "item": item, "for": meant_for, "why": why[:200],
           "kind": rules.kind_of(why), "by": by, "shows": shows[:400], **({"size": size} if size else {})}
    if any((r["item"], r["for"], r["why"]) == (item, meant_for, row["why"]) for r in rows_of(path)):
        return None
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a") as fh:
        fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    return row


def mark(media, rows):
    """Put each item's rejections on it."""
    for e in media:
        mine = [r for r in rows if rules.same_item(e, r)]
        e["rejected"] = [{k: r.get(k, "") for k in ("at", "for", "why", "kind", "by")} for r in mine]
        e["bad"] = any(r["kind"] == "always bad" for r in mine)


def counts(media, placed):
    """uses, limit, protected and overused for every item. Twins (the same picture saved twice) are counted together."""
    for e in media:
        e["protected"] = rules.protected(e)
    stills = [(int(e["hash"], 16), e) for e in media if e.get("hash")]
    for e in media:
        mine = set(placed.get(e["key"], ()))
        if e.get("hash"):
            h = int(e["hash"], 16)
            for other, o in stills:
                if o is not e and bin(h ^ other).count("1") <= 3:
                    mine |= set(placed.get(o["key"], ()))
        e["uses"] = len(mine)
        e["limit"] = None if e["protected"] else rules.LIMITS.get(e["kind"])
        e["over"] = bool(e["limit"]) and e["uses"] > e["limit"]
        e["sites"] = rules.sites(e)


def update(limit=None, minutes=MINUTES):
    if not (STUDIO / "data").is_dir():
        sys.exit("Run this on the Mini: that is where the log and the stock clips live.")
    lock = open(STUDIO / "data" / "media-log.lock", "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        print("already running")
        return
    posts = json.loads((REPO / "data/blog_posts.json").read_text())["blog_posts"]
    licences = {}
    with open(STUDIO / "assets/licenses.csv", newline="") as fh:
        for r in csv.DictReader(fh):
            licences[r["file"]] = {"url": r.get("source_url") or "", "used": r.get("used_in") or "",
                                   "licence": r.get("licence") or ""}
    pages, shown_on, videos, rejected = pages_using(), pages_using(cards=False), video_uses(), rejections()
    facebook = set()
    try:
        con = sqlite3.connect(f"file:{STUDIO / 'data' / 'ledger.sqlite'}?mode=ro", uri=True)
        facebook = {r[0] for r in con.execute("SELECT date FROM facebook_photos")}
        con.close()
    except sqlite3.Error:
        pass
    old = {e["key"]: e for e in load(FULL_LOG)}
    rows, media, new, failed, redone, placed = everything(), [], 0, 0, 0, {}
    started = time.monotonic()
    note = "Every picture and clip we own. Written by scripts/media_log.py. Look here before making a new one."
    def finish():
        done = {m["key"] for m in media}
        all_rows = media + [o for k, o in old.items() if k not in done and k in live]
        mark(all_rows, rejected)
        counts(all_rows, placed)
        save(FULL_LOG, all_rows, note)

    def describe(e, key, site, f, hint=""):
        pics = frames(f)
        if not pics:
            raise RuntimeError("no picture could be made from it")
        e.update(look(pics, site, hint))
        e["described"] = date.today().isoformat()

    live, saved = {r[0] for r in rows}, 0
    for key, kind, site, f, shown in rows:
        e = old.get(key)
        # a picture replaced under the same name gets looked at again
        stamp, sha = f"{f.stat().st_size}", sha_of(f)
        fresh = e is None or replaced(e, stamp, sha)
        # A small picture left from an earlier file of the same name must never stand in for this one. Entries from
        # before we kept the file's fingerprint cannot prove theirs is current, so it is made again.
        if fresh or "sha" not in e:
            drop_thumb(key)
            if e:
                e.pop("hash", None)
                if not thumb(key, f):
                    print(f"no small picture for {key}", flush=True)
        mine = [r for r in rejected if rules.same_item({"kind": kind, "site": site, "path": shown}, r)]
        # a rejection means the description is checked first, with what the checker saw as a lead
        recheck = not fresh and len(mine) > e.get("rechecked", 0)
        stale = not fresh and e.get("v") != 2 and time.monotonic() - started < minutes * 60
        if fresh or recheck or stale:
            if fresh and limit is not None and new >= limit:
                if e:
                    media.append(e)
                continue
            pic = thumb(key, f)
            try:
                if pic is None:
                    raise RuntimeError("no picture could be made from it")
                if fresh:
                    e = {"key": key, "kind": kind, "site": site, "path": shown, "stamp": stamp, "sha": sha,
                         "thumb": pic.name, "logged": date.today().isoformat()}
                describe(e, key, site, f, " / ".join(r["shows"] or r["why"] for r in mine))
                e["rechecked"] = len(mine)
                new, redone = new + fresh, redone + (not fresh)
            except Exception as err:  # one bad picture must not stop the log; it is tried again next run
                print(f"could not look at {key}: {err}", flush=True)
                failed += 1
                if fresh:
                    continue
        e["sha"] = sha
        if "hash" not in e and f.suffix != ".mp4" and (pic := thumb(key, f)):
            e["hash"] = fingerprint(pic)
        e["used"] = where_used(kind, site, shown, posts, licences, pages)
        spots = where_used(kind, site, shown, posts, licences, shown_on)
        if kind.startswith("stock"):
            e["url"], e["licence"] = (licences.get(shown, {}).get(k, "") for k in ("url", "licence"))
            in_video = videos.get(shown, set())
            e["used"] = sorted(set(e["used"]) | in_video)
            spots = e["used"] if not in_video else sorted(in_video)
        if kind == "Facebook picture" and Path(shown).stem not in facebook:
            e["used"], spots = [], []
        placed[key] = [f"{site}:{u}" if kind in ("blog", "site", "recipe") else str(u) for u in spots]
        media.append(e)
        if (new + redone) >= saved + 10:
            saved = new + redone
            finish()
    finish()
    left = sum(1 for e in media if e.get("v") != 2)
    print(f"{len(media)} logged, {new} new, {redone} re-described, {left} still to re-describe, {failed} failed, "
          f"{len(old.keys() - live)} gone")


def picker_facts():
    """(site, path) -> what a picture chooser needs. Reaches the Mini when run elsewhere; {} if it cannot."""
    if not FULL_LOG.exists():
        r = subprocess.run(["ssh", "-o", "ConnectTimeout=8", "mini", "python3",
                            "Developer/carnivore-weekly/scripts/media_log.py", "facts"], text=True, capture_output=True)
        try:
            rows = json.loads(r.stdout)
        except ValueError:
            return {}
    else:
        rows = [{k: e.get(k) for k in ("site", "path", "v", "bad", "over", "uses", "sites", "stamp", "plants", "carbs", "foods", "shows")}
                for e in load(FULL_LOG)]
    return {(e["site"], e["path"]): e for e in rows}


def check(what):
    """True when this item must not be downloaded, made or used again."""
    hits = [r for r in rejections() + rows_of(GONE)
            if rules.same_name(what, r["item"]) and r.get("kind", "always bad") == "always bad"]
    for r in hits[:5]:
        print(f"BLOCKED: {r['item']} ({r.get('why', 'removed')})")
    if not hits:
        other = [r for r in rejections() if rules.same_name(what, r["item"])]
        print("not blocked" + "".join(f"\n  wrong spot before: {r['for']}: {r['why']}" for r in other[:5]))
    return bool(hits)


def cleanup_lists(media):
    """(would delete, live so replace first). Wrong-spot items are kept; protected and shop ones are never listed."""
    bad = [e for e in media if e.get("bad") and not e.get("protected") and e["kind"] != "shop"]
    return [e for e in bad if not e["used"]], [e for e in bad if e["used"]]


def cleanup(hold):
    if not FULL_LOG.exists():
        sys.exit("Run this on the Mini: that is where the log lives.")
    delete, replace = cleanup_lists(load(FULL_LOG))
    print(f"would delete: {len(delete)}")
    for e in delete:
        print(f"  {e['path']}: {e['rejected'][0]['why'] if e['rejected'] else ''}")
    print(f"live, needs replacing first: {len(replace)}")
    for e in replace:
        print(f"  {e['path']} (in {', '.join(e['used'][:4])})")
    if not hold:
        return
    # Only unused stock files are moved by hand here: they sit on the Mini, and tidy.py empties holding after
    # 14 days, first putting back anything a video now names. Website pictures are removed through a pull request.
    with GONE.open("a") as log:
        for e in delete:
            f = STUDIO / e["path"]
            if e["kind"].startswith("stock") and f.is_file():
                to = STUDIO / "_holding" / f"{date.today()}" / e["path"]
                to.parent.mkdir(parents=True, exist_ok=True)
                f.rename(to)
                log.write(json.dumps({"at": date.today().isoformat(), "item": e["path"], "url": e.get("url", ""),
                                      "kind": "always bad", "why": e["rejected"][0]["why"] if e["rejected"] else ""}) + "\n")
                print("held:", e["path"])


def find(terms, site="", everything_=False, strict=False):
    if not FULL_LOG.exists():
        r = subprocess.run(["ssh", "-o", "ConnectTimeout=8", "mini", "python3", "Developer/carnivore-weekly/scripts/media_log.py",
                            "find", *[re.sub(r"[^A-Za-z0-9-]", "", t) for t in terms], *(["--site", site] if site else []),
                            *(["--all"] if everything_ else []), *(["--strict"] if strict else [])],
                           text=True, capture_output=True)
        if r.returncode == 0:
            print(r.stdout, end="")
            return
        sys.exit("The Mini is not answering, and that is where the log lives. " + r.stderr.strip()[-200:])
    want = words(" ".join(terms))
    hits, hidden = [], 0
    for e in load(FULL_LOG):
        if site and site not in e.get("sites", []) or strict and rules.plants_showing(e):
            continue
        n = len(want & (words(e["shows"]) | words(" ".join(e["foods"])) | words(re.sub(r"[-_/.]", " ", e["path"]))))
        if n and not everything_ and (e.get("bad") or e.get("over")):
            hidden += 1
        elif n:
            hits.append((-n, e.get("uses", 0), -e["look"], e["path"], e))
    hits.sort(key=lambda h: h[:4])      # best match first, then least used
    full = sum(1 for h in hits if -h[0] == len(want))
    print(f"{len(hits)} matches, {full} match every word" + (f", {hidden} hidden (rejected or overused)" if hidden else ""))
    for h in hits[:15]:
        e = h[4]
        flags = [w for w, on in (("has writing", e["text"]), ("has people", e["people"]), ("plants in shot", e["plants"]),
                                  (e.get("cooked"), e.get("cooked") in ("raw", "both")),
                                  (f"{e.get('age')} {e.get('mood')}".strip(), e.get("age") or e.get("mood"))) if on]
        flags += [f"wrong for: {r['why'][:60]}" for r in e.get("rejected", [])[:2]]
        used = f"used {e.get('uses', 0)}x" if e.get("uses") else "not used"
        print(f"  {e['look']}/5  {'/'.join(e.get('sites', [])) or 'no site tag'}  {e['kind']}: {e['path']}\n        {e['shows']} [{', '.join([used] + flags)}]")


PAGE = """<!DOCTYPE html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Our photos and clips</title><style>
body{margin:0;background:#f4f1ec;color:#231c18;font:16px/1.4 -apple-system,system-ui,sans-serif}
header{position:sticky;top:0;background:#f4f1ec;padding:14px 14px 10px;border-bottom:1px solid #d9d2c7;z-index:1}
h1{font-size:22px;margin:0 0 8px}#q{width:100%;box-sizing:border-box;font-size:17px;padding:11px 13px;border:1px solid #b9ae9f;border-radius:9px;background:#fff}
#f{display:flex;gap:8px;overflow-x:auto;margin-top:9px;padding-bottom:3px}button{flex:none;font:inherit;font-size:14px;padding:7px 12px;min-height:36px;border-radius:18px;border:1px solid #b9ae9f;background:#fff;color:#231c18}
button[aria-pressed=true]{background:#6b1010;color:#fff;border-color:#6b1010}#n{margin:9px 0 0;font-size:14px;color:#5d534a}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(165px,1fr));gap:12px;padding:14px}
a{color:inherit;text-decoration:none;background:#fff;border-radius:9px;overflow:hidden;display:block}
img{width:100%;aspect-ratio:1;object-fit:cover;display:block;background:#ddd}p{margin:8px 9px 3px;font-size:14px}small{display:block;margin:0 9px 9px;color:#5d534a;font-size:12.5px}
small.bad{color:#8a1212}details{margin-top:8px;font-size:14px}details p{margin:6px 0}
</style><header><h1>Our photos and clips</h1><input id="q" type="search" placeholder="Search: pork chop, eggs, butcher" aria-label="Search">
<div id="f"></div><div id="n"></div></header><main id="m"></main><script>
const P=__DATA__,D=P.items,K={"All":e=>1,"Best food":e=>e.l>=4&&!e.t&&!e.h,"Carnivore only":e=>e.f&&!e.p,"OK for CW":e=>e.w.includes("cw"),"OK for KetoDial":e=>e.w.includes("kd"),"OK for PescoDial":e=>e.w.includes("pd"),"Never used":e=>!e.u,"Rejected":e=>e.r.length,"Used too much":e=>e.v,"Protected":e=>e.z,"Would delete":e=>e.del,"Live, replace first":e=>e.rep,"Shop":e=>e.s=="etsy","Stock":e=>e.s=="all"};
const on=new Set,q=document.getElementById("q"),f=document.getElementById("f"),m=document.getElementById("m");let show=120;
for(const k in K){const b=document.createElement("button");b.textContent=k;b.onclick=()=>{k=="All"?on.clear():on.has(k)?on.delete(k):on.add(k);show=120;draw()};f.append(b)}
function draw(){const w=q.value.toLowerCase().split(/\\s+/).filter(Boolean).map(x=>x.length>4?x.replace(/s$/,""):x);
const r=D.filter(e=>w.every(x=>e.x.includes(x))&&[...on].every(k=>K[k](e)));
[...f.children].forEach(b=>b.setAttribute("aria-pressed",b.textContent=="All"?!on.size:on.has(b.textContent)));
document.getElementById("n").textContent=r.length+" of "+D.length;m.replaceChildren(...r.slice(0,show).map(e=>{const a=document.createElement("a");a.href=e.o;a.target="_blank";a.rel="noopener";
const i=new Image;i.loading="lazy";i.src=e.i;i.alt=e.d;const p=document.createElement("p");p.textContent=e.d;const s=document.createElement("small");s.textContent=e.g+(e.u?" · used "+e.u+"x":" · not used")+(e.w.length?" · "+e.w.join(" ").toUpperCase():" · no site tag")+(e.z?" · protected":"");a.append(i,p,s);
for(const x of e.r){const t=document.createElement("small");t.className="bad";t.textContent=x;a.append(t)}return a}));
if(r.length>show){const b=document.createElement("button");b.textContent="Show more";b.onclick=()=>{show+=240;draw()};m.append(b)}}
q.oninput=()=>{show=120;draw()};
const h=decodeURIComponent(location.hash.slice(1)).replace(/-/g," ").toLowerCase();for(const k in K)if(k.toLowerCase().replace(/,/g,"")==h)on.add(k);
if(P.rules.length){const d=document.createElement("details");const s=document.createElement("summary");s.textContent=P.rules.length+" rule(s) to consider";d.append(s);for(const r of P.rules){const t=document.createElement("p");t.textContent=r;d.append(t)}document.querySelector("header").append(d)}
draw()</script></html>"""


def page():
    names = {"cw": "Carnivore Weekly", "kd": "KetoDial", "etsy": "Shop", "all": ""}
    base = {"cw": "https://carnivoreweekly.com", "kd": "https://ketodial.com"}
    media = load(FULL_LOG)
    delete, replace = ({e["key"] for e in x} for x in cleanup_lists(media))
    data = []
    for e in sorted(media, key=lambda e: (-e["look"], e["text"], e["key"])):
        link = base[e["site"]] + e["path"] if e["path"].startswith("/images/") else (e.get("url") or e['thumb'])
        data.append({"i": e["thumb"], "d": e["shows"], "x": (" ".join([e["shows"], *e["foods"], e["path"]])).lower(),
                     "l": e["look"], "t": e["text"], "h": e["people"], "p": len(e["plants"]), "f": len(e["foods"]),
                     "s": e["site"], "g": f"{names[e['site']]} {e['kind']}".strip(), "u": e.get("uses", 0), "o": link,
                     "w": e.get("sites", []), "v": e.get("over", False), "z": e.get("protected", False),
                     "r": [f"{r['kind']}: {r['why']} (for {r['for']})" for r in e.get("rejected", [])],
                     "del": e["key"] in delete, "rep": e["key"] in replace})
    out = {"items": data, "rules": rules.proposals(rejections())}
    # served straight from the Mini by the review page (review.py), which finds the thumbnails itself
    (STUDIO / "data" / "media-page.html").write_text(PAGE.replace("__DATA__", json.dumps(out, ensure_ascii=False).replace("</", "<\\/")))
    print(f"page updated: {len(data)} items")


def opt(a, name, default=None):
    """Take --name VALUE out of the arguments."""
    if name not in a:
        return default
    i = a.index(name)
    if i + 1 >= len(a):
        sys.exit(__doc__)
    v = a[i + 1]
    del a[i:i + 2]
    return v


def main():
    a = sys.argv[1:]
    cmd = a.pop(0) if a else ""
    if cmd == "find":
        site, everything_, strict = opt(a, "--site", ""), "--all" in a, "--strict" in a
        a = [t for t in a if t not in ("--all", "--strict")]
        if not a or site not in ("", "cw", "kd", "pd"):
            sys.exit(__doc__)
        find(a, site, everything_, strict)
    elif cmd == "check" and len(a) == 1:
        if not FULL_LOG.exists():
            sys.exit(subprocess.run(["ssh", "-o", "ConnectTimeout=8", "mini", "python3",
                                     "Developer/carnivore-weekly/scripts/media_log.py", "check",
                                     re.sub(r"[^A-Za-z0-9_./:-]", "", a[0])]).returncode)
        sys.exit(1 if check(a[0]) else 0)
    elif cmd == "reject":
        meant, why, by = opt(a, "--for"), opt(a, "--why"), opt(a, "--by", "by hand")
        if len(a) != 1 or not meant or not why:
            sys.exit(__doc__)
        where = REJECTS if FULL_LOG.exists() else PHOTO_REJECTS
        print(reject(a[0], meant, why, by, path=where) or "already on record")
    elif cmd == "cleanup":
        cleanup("--hold" in a)
    elif cmd == "facts":
        print(json.dumps(list(picker_facts().values())))
    elif cmd == "update":
        limit = opt(a, "--limit")
        update(int(limit) if limit else None, float(opt(a, "--minutes", MINUTES)))
    elif cmd == "page":
        page()
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
