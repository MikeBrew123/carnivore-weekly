#!/usr/bin/env python3
"""The one log of every picture and clip we own. LOOK HERE BEFORE MAKING A NEW ONE.

    media_log.py find pork chop        what do we already have? (works from any of our Macs)
    media_log.py update [--limit N]    log anything new (Mini only: a local model looks at it, free)
    media_log.py page                  rebuild the searchable page (Mini only)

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
import re
import subprocess
import sys
import urllib.request
from datetime import date
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
if not (REPO / "data" / "blog_posts.json").exists():
    REPO = Path.home() / "Developer" / "carnivore-weekly"
STUDIO = Path.home() / "CWYouTube-staging"
FULL_LOG = STUDIO / "data" / "media-log.json"
THUMBS = STUDIO / "data" / "media-thumbs"
MODEL = "gemma4:26b-a4b-it-q4_K_M"
PICS = {".jpg", ".jpeg", ".png", ".webp"}
SKIP = re.compile(r"(-(400|480|800|960|1600)w?$)|logo|icon|pixel|favicon|texture|(^|-)og-", re.I)
STOP = set("the and for with your you what how why when that this from are not carnivore diet keto week day "
           "after most does can its into than have about just more people".split())
ASK = ("This photo belongs to {who}. Brown crumbles are cooked ground beef, never granola, cereal or chocolate, and a "
       "small round browned piece is a steak or a patty, never a pastry. Describe the photo for a searchable photo "
       "library. JSON with keys: shows (max 18 words, the exact foods and setting), foods (list), non_carnivore_food "
       "(list of vegetables, fruit, bread, pasta or potatoes on show; leave out salt, herbs, coffee, water and house "
       "plants; may be empty), readable_text (bool, true if any writing, numbers or labels are visible), people (bool, "
       "true if any part of a person is visible), appetizing (1-5, how much the food makes you want to eat it, 0 if "
       "there is no food).")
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


def thumb(key, f):
    THUMBS.mkdir(parents=True, exist_ok=True)
    out = THUMBS / (hashlib.md5(key.encode()).hexdigest()[:16] + ".jpg")
    return out if out.exists() or frame(f, out, 480) else None


def look(pic, site):
    body = {"model": MODEL, "stream": False, "think": False, "format": "json",
            "options": {"temperature": 0, "num_ctx": 65536},
            "messages": [{"role": "user", "content": ASK.format(who=WHO[site]), "images": [base64.b64encode(pic.read_bytes()).decode()]}]}
    req = urllib.request.Request("http://127.0.0.1:11434/api/chat", json.dumps(body).encode(),
                                 {"Content-Type": "application/json"})
    d = json.loads(json.load(urllib.request.urlopen(req, timeout=180))["message"]["content"])
    return {"shows": str(d["shows"])[:200], "foods": [str(x) for x in d.get("foods") or []][:12],
            "plants": [str(x) for x in d.get("non_carnivore_food") or []][:12],
            "text": bool(d.get("readable_text", True)), "people": bool(d.get("people", True)),
            "look": int(d.get("appetizing") or 0)}


def pages_using():
    """(site, photo path without its extension) -> the web pages that show it."""
    seen = {}
    for site, root in (("cw", REPO / "public"), ("kd", REPO / "ketodial/public")):
        for f in root.rglob("*.html"):
            for p in set(re.findall(r"(/images/[A-Za-z0-9_./-]+?)(?:-\d+w)?\.(?:jpe?g|png|webp)", f.read_text(errors="ignore"))):
                seen.setdefault((site, p), set()).add(f.relative_to(root).with_suffix("").as_posix())
    return seen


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


def update(limit=None):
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
    pages = pages_using()
    old = {e["key"]: e for e in load(FULL_LOG)}
    rows, media, new, failed = everything(), [], 0, 0
    note = "Every picture and clip we own. Written by scripts/media_log.py. Look here before making a new one."
    for i, (key, kind, site, f, shown) in enumerate(rows):
        e = old.get(key)
        # a picture replaced under the same name gets looked at again
        stamp = f"{f.stat().st_size}"
        if e is None or e.get("stamp") != stamp:
            if limit is not None and new >= limit:
                if e:
                    media.append(e)
                continue
            if e:
                (THUMBS / (hashlib.md5(key.encode()).hexdigest()[:16] + ".jpg")).unlink(missing_ok=True)
            pic = thumb(key, f)
            big = STUDIO / "data" / "media-look.jpg"      # a sharper copy to look at, then thrown away
            try:
                if pic is None or not frame(f, big, 1024):
                    raise RuntimeError("no picture could be made from it")
                seen = look(big, site)
            except Exception as err:  # one bad picture must not stop the log; it is tried again next run
                print(f"could not look at {key}: {err}", flush=True)
                failed += 1
                continue
            e = {"key": key, "kind": kind, "site": site, "path": shown, "stamp": stamp, **seen,
                 "thumb": pic.name, "logged": date.today().isoformat()}
            new += 1
        e["used"] = where_used(kind, site, shown, posts, licences, pages)
        if kind.startswith("stock"):
            e["url"], e["licence"] = (licences.get(shown, {}).get(k, "") for k in ("url", "licence"))
        media.append(e)
        if new and new % 10 == 0:
            done = {m["key"] for m in media}
            save(FULL_LOG, media + [o for k, o in old.items() if k not in done], note)
    save(FULL_LOG, media, note)
    print(f"{len(media)} logged, {new} new, {failed} failed, {len(old.keys() - {r[0] for r in rows})} gone")


def find(terms):
    if not FULL_LOG.exists():
        r = subprocess.run(["ssh", "-o", "ConnectTimeout=8", "mini", "python3", "Developer/carnivore-weekly/scripts/media_log.py",
                            "find", *[re.sub(r"[^A-Za-z0-9-]", "", t) for t in terms]], text=True, capture_output=True)
        if r.returncode == 0:
            print(r.stdout, end="")
            return
        sys.exit("The Mini is not answering, and that is where the log lives. " + r.stderr.strip()[-200:])
    want = words(" ".join(terms))
    hits = []
    for e in load(FULL_LOG):
        n = len(want & (words(e["shows"]) | words(" ".join(e["foods"])) | words(re.sub(r"[-_/.]", " ", e["path"]))))
        if n:
            hits.append((-n, -e["look"], e["path"], e))
    hits.sort(key=lambda h: h[:3])
    full = sum(1 for h in hits if -h[0] == len(want))
    print(f"{len(hits)} matches, {full} match every word")
    for h in hits[:15]:
        e = h[3]
        flags = [w for w, on in (("has writing", e["text"]), ("has people", e["people"]), ("plants in shot", e["plants"])) if on]
        used = f"used {len(e['used'])}x" if e.get("used") else "not used"
        print(f"  {e['look']}/5  {e['site']} {e['kind']}: {e['path']}\n        {e['shows']} [{', '.join([used] + flags)}]")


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
</style><header><h1>Our photos and clips</h1><input id="q" type="search" placeholder="Search: pork chop, eggs, butcher" aria-label="Search">
<div id="f"></div><div id="n"></div></header><main id="m"></main><script>
const D=__DATA__,K={"All":e=>1,"Best food":e=>e.l>=4&&!e.t&&!e.h,"Carnivore only":e=>e.f&&!e.p,"Never used":e=>!e.u,"Carnivore Weekly":e=>e.s=="cw","KetoDial":e=>e.s=="kd","Shop":e=>e.s=="etsy","Stock":e=>e.s=="all"};
const on=new Set,q=document.getElementById("q"),f=document.getElementById("f"),m=document.getElementById("m");let show=120;
for(const k in K){const b=document.createElement("button");b.textContent=k;b.onclick=()=>{k=="All"?on.clear():on.has(k)?on.delete(k):on.add(k);show=120;draw()};f.append(b)}
function draw(){const w=q.value.toLowerCase().split(/\\s+/).filter(Boolean).map(x=>x.length>4?x.replace(/s$/,""):x);
const r=D.filter(e=>w.every(x=>e.x.includes(x))&&[...on].every(k=>K[k](e)));
[...f.children].forEach(b=>b.setAttribute("aria-pressed",b.textContent=="All"?!on.size:on.has(b.textContent)));
document.getElementById("n").textContent=r.length+" of "+D.length;m.replaceChildren(...r.slice(0,show).map(e=>{const a=document.createElement("a");a.href=e.o;a.target="_blank";a.rel="noopener";
const i=new Image;i.loading="lazy";i.src=e.i;i.alt=e.d;const p=document.createElement("p");p.textContent=e.d;const s=document.createElement("small");s.textContent=e.g+(e.u?" · used "+e.u+"x":" · not used");a.append(i,p,s);return a}));
if(r.length>show){const b=document.createElement("button");b.textContent="Show more";b.onclick=()=>{show+=240;draw()};m.append(b)}}
q.oninput=()=>{show=120;draw()};draw()</script></html>"""


def page():
    names = {"cw": "Carnivore Weekly", "kd": "KetoDial", "etsy": "Shop", "all": ""}
    base = {"cw": "https://carnivoreweekly.com", "kd": "https://ketodial.com"}
    data = []
    for e in sorted(load(FULL_LOG), key=lambda e: (-e["look"], e["text"], e["key"])):
        link = base[e["site"]] + e["path"] if e["path"].startswith("/images/") else (e.get("url") or e['thumb'])
        data.append({"i": e["thumb"], "d": e["shows"], "x": (" ".join([e["shows"], *e["foods"], e["path"]])).lower(),
                     "l": e["look"], "t": e["text"], "h": e["people"], "p": len(e["plants"]), "f": len(e["foods"]),
                     "s": e["site"], "g": f"{names[e['site']]} {e['kind']}".strip(), "u": len(e["used"]), "o": link})
    # served straight from the Mini by the review page (review.py), which finds the thumbnails itself
    (STUDIO / "data" / "media-page.html").write_text(PAGE.replace("__DATA__", json.dumps(data, ensure_ascii=False).replace("</", "<\\/")))
    print(f"page updated: {len(data)} items")


def main():
    a = sys.argv[1:]
    if not a or a[0] not in ("find", "update", "page") or (a[0] == "find" and len(a) < 2):
        sys.exit(__doc__)
    if a[0] == "find":
        find(a[1:])
    elif a[0] == "update":
        update(int(a[a.index("--limit") + 1]) if "--limit" in a else None)
    else:
        page()


if __name__ == "__main__":
    main()
