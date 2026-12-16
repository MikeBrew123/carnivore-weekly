#!/usr/bin/env python3
"""Build the CW citable-data page: /data/carnivore-calculator-stats/

Inputs (both committed, counts only, no personal data):
  data/citable-stats/cw-calculator-stats-<YYYY-MM>.json  snapshot from scripts/sql/cw_calculator_stats.sql
  data/citable-stats/page-copy.json                      page copy written by Sarah (writer agent)
Template:
  templates/calculator_stats_template.html
Outputs (never edit by hand, rerun this script):
  public/data/carnivore-calculator-stats/index.html
  public/data/carnivore-calculator-stats/carnivore-calculator-stats-<YYYY-MM>.csv
  public/sitemap.xml entry for the page (added once if missing)

Safety checks (the build fails rather than publishing):
  - any published count below the snapshot's floor (50) -> fail
  - copy whose n or date range does not match the snapshot -> fail (copy is stale, ask Sarah to refresh)
  - an em dash anywhere in the rendered page -> fail

Quarterly refresh: change the cutoff in the SQL, run it, save the JSON with the new month,
have Sarah update page-copy.json, run this script, open a PR.

Usage:
  python3 scripts/build_calculator_stats_page.py            # build
  python3 scripts/build_calculator_stats_page.py --check    # exit 1 if outputs are out of date
"""
import argparse
import csv
import io
import json
import sys
from datetime import date
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, select_autoescape

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data" / "citable-stats"
TEMPLATE_DIR = ROOT / "templates"
TEMPLATE = "calculator_stats_template.html"
OUT_DIR = ROOT / "public" / "data" / "carnivore-calculator-stats"
SITEMAP = ROOT / "public" / "sitemap.xml"
PAGE_URL = "https://carnivoreweekly.com/data/carnivore-calculator-stats/"

AGE_BANDS = ["18-34", "35-44", "45-54", "55-64", "65+"]
AGE_LABELS = {"18-34": "18 to 34", "35-44": "35 to 44", "45-54": "45 to 54", "55-64": "55 to 64", "65+": "65 and over"}
DIETS = [("carnivore", "Carnivore"), ("keto", "Keto"), ("lowcarb", "Low carb"), ("pescatarian", "Pescatarian")]
GOALS = [("lose", "Lose weight"), ("gain", "Gain weight"), ("maintain", "Maintain")]
DEFICITS = [("10", "10% cut"), ("15", "15% cut"), ("20", "20% cut"), ("25", "25% cut")]
SEX_LABELS = {"female": "Women", "male": "Men"}


class BuildError(Exception):
    pass


def latest_snapshot():
    snaps = sorted(DATA_DIR.glob("cw-calculator-stats-*.json"))
    if not snaps:
        raise BuildError(f"no snapshot in {DATA_DIR}")
    return snaps[-1]


def month_label(iso):
    d = date.fromisoformat(iso)
    return f"{d.strftime('%B')} {d.day}, {d.year}"


def pct(n, base):
    return round(n * 100.0 / base, 1)


def cell(snap, cut, k1, k2=None):
    for c in snap["cells"]:
        if c["cut"] == cut and c["k1"] == k1 and c["k2"] == k2:
            return c["n"]
    return None


def check_floor(snap):
    floor = snap["floor_n"]
    if floor < 50:
        raise BuildError(f"floor_n is {floor}; the published floor is 50")
    for c in snap["cells"]:
        if c["n"] is not None and c["n"] < floor:
            raise BuildError(f"cell {c['cut']}/{c['k1']}/{c['k2']} has n={c['n']} under the floor of {floor}")
    for g in snap["goal_weight"]:
        if g["n"] is not None and g["n"] < floor:
            raise BuildError(f"goal_weight/{g['sex']} has n={g['n']} under the floor of {floor}")


def check_copy(copy, snap):
    n = str(snap["n"])
    for key in ("h1", "cite_text", "title"):
        if n not in copy[key]:
            raise BuildError(f"page-copy.json '{key}' does not mention n = {n}; the copy is stale for this snapshot")
    first, last = month_label(snap["first_date"]), month_label(snap["last_date"])
    joined = " ".join(copy["lede"]) + " " + " ".join(copy["method"])
    for d in (first.rsplit(",", 1)[0], last.rsplit(",", 1)[0]):
        if d not in joined:
            raise BuildError(f"page-copy.json lede/method do not mention '{d}'; the copy is stale for this snapshot")


def bar_rows(snap, cut, keys, base):
    rows = []
    shown = [cell(snap, cut, k) for k, _ in keys]
    top = max(v for v in shown if v is not None)
    for (k, label), v in zip(keys, shown):
        if v is None:
            rows.append({"label": label, "hidden": True})
        else:
            rows.append({"label": label, "n": v, "pct": pct(v, base), "width": round(v * 100.0 / top, 1), "hidden": False})
    return rows


def fmt(v, base=None):
    if v is None:
        return "fewer than 50"
    return f"{v} ({pct(v, base)}%)" if base else str(v)


def build_context(snap, copy, csv_name):
    n, n_lose = snap["n"], snap["n_lose"]
    women, men = cell(snap, "sex", "female"), cell(snap, "sex", "male")
    period = f"{month_label(snap['first_date'])} to {month_label(snap['last_date'])}"

    age_split = {
        "header": ["Age", "Women", "Men"],
        "rows": [[AGE_LABELS[b], fmt(cell(snap, "sex_age", "female", b), women), fmt(cell(snap, "sex_age", "male", b), men)]
                 for b in AGE_BANDS] + [["All ages", fmt(women, n), fmt(men, n)]],
    }
    goal_split = {
        "header": ["Goal", "Women", "Men"],
        "rows": [[label, fmt(cell(snap, "goal_sex", k, "female"), women), fmt(cell(snap, "goal_sex", k, "male"), men)]
                 for k, label in GOALS],
    }
    figures = [
        {"id": "age", "heading": copy["charts"]["age"]["heading"], "n": n, "n_note": None,
         "rows": bar_rows(snap, "age", [(b, AGE_LABELS[b]) for b in AGE_BANDS], n),
         "split": age_split, "read": copy["charts"]["age"]["read"]},
        {"id": "diet", "heading": copy["charts"]["diet"]["heading"], "n": n, "n_note": None,
         "rows": bar_rows(snap, "diet", DIETS, n), "split": None, "read": copy["charts"]["diet"]["read"]},
        {"id": "goal", "heading": copy["charts"]["goal"]["heading"], "n": n, "n_note": None,
         "rows": bar_rows(snap, "goal", GOALS, n), "split": goal_split, "read": copy["charts"]["goal"]["read"]},
        {"id": "deficit", "heading": copy["charts"]["deficit"]["heading"], "n": n_lose,
         "n_note": "people who chose to lose weight",
         "rows": bar_rows(snap, "deficit", DEFICITS, n_lose), "split": None, "read": copy["charts"]["deficit"]["read"]},
    ]
    goal_weight = [dict(g, label=SEX_LABELS[g["sex"]]) for g in snap["goal_weight"] if g["n"] is not None]
    goal_weight_n = sum(g["n"] for g in goal_weight)

    csv_href = f"/data/carnivore-calculator-stats/{csv_name}"
    jsonld = {
        "@context": "https://schema.org",
        "@type": "Dataset",
        "name": copy["title"],
        "description": copy["meta_description"] + " Counts and percentages only; any group under 50 people is hidden. Self-reported calculator inputs, not a random sample.",
        "url": PAGE_URL,
        "sameAs": PAGE_URL,
        "identifier": PAGE_URL,
        "keywords": ["carnivore diet", "macro calculator", "keto", "low carb", "diet statistics", "weight loss goals"],
        "creator": {"@type": "Organization", "name": "Carnivore Weekly", "url": "https://carnivoreweekly.com/"},
        "publisher": {"@type": "Organization", "name": "Carnivore Weekly", "url": "https://carnivoreweekly.com/"},
        "license": "https://creativecommons.org/licenses/by/4.0/",
        "isAccessibleForFree": True,
        "temporalCoverage": f"{snap['first_date']}/{snap['last_date']}",
        "dateModified": snap["last_date"],
        "measurementTechnique": "Self-reported inputs to the free Carnivore Weekly macro calculator, aggregated; groups under 50 people suppressed",
        "variableMeasured": ["Sex", "Age band", "Diet chosen", "Goal", "Calorie cut chosen", "Weight to lose (goal weight)"],
        "citation": copy["cite_text"],
        "distribution": [{
            "@type": "DataDownload",
            "encodingFormat": "text/csv",
            "contentUrl": "https://carnivoreweekly.com" + csv_href,
        }],
    }
    return {
        "copy": copy,
        "page_url": PAGE_URL,
        "n": n,
        "floor_n": snap["floor_n"],
        "period_label": period,
        "updated_label": month_label(snap["last_date"]),
        "figures": figures,
        "goal_weight": goal_weight,
        "goal_weight_n": goal_weight_n,
        "csv_href": csv_href,
        "csv_name": csv_name,
        "dataset_jsonld": json.dumps(jsonld, indent=2, ensure_ascii=False).replace("</", "<\\/"),
    }


def build_csv(snap):
    n, n_lose = snap["n"], snap["n_lose"]
    women, men = cell(snap, "sex", "female"), cell(snap, "sex", "male")
    base_for = {"female": women, "male": men}
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\n")
    w.writerow(["section", "category", "subgroup", "count", "base_n", "percent", "value", "unit", "period_start", "period_end", "note"])
    p0, p1 = snap["first_date"], snap["last_date"]

    def row(section, cat, sub, v, base, note=""):
        if v is None:
            w.writerow([section, cat, sub, "", base, "", "", "", p0, p1, f"fewer than {snap['floor_n']} people, not shown"])
        else:
            w.writerow([section, cat, sub, v, base, pct(v, base), "", "", p0, p1, note])

    row("all", "all", "", n, n)
    for s in ("female", "male"):
        row("sex", SEX_LABELS[s].lower(), "", cell(snap, "sex", s), n)
    for b in AGE_BANDS:
        row("age", b, "", cell(snap, "age", b), n)
    for s in ("female", "male"):
        for b in AGE_BANDS:
            row("age_by_sex", b, SEX_LABELS[s].lower(), cell(snap, "sex_age", s, b), base_for[s])
    for k, label in DIETS:
        row("diet", label.lower(), "", cell(snap, "diet", k), n)
    for k, label in GOALS:
        row("goal", label.lower(), "", cell(snap, "goal", k), n)
    for k, label in GOALS:
        for s in ("female", "male"):
            row("goal_by_sex", label.lower(), SEX_LABELS[s].lower(), cell(snap, "goal_sex", k, s), base_for[s])
    for k, _ in DEFICITS:
        row("calorie_cut_if_losing", f"{k}%", "", cell(snap, "deficit", k), n_lose, "base is people who chose lose weight")
    for g in snap["goal_weight"]:
        label = SEX_LABELS[g["sex"]].lower()
        if g["n"] is None:
            w.writerow(["goal_weight_to_lose", label, "", "", "", "", "", "", p0, p1, f"fewer than {snap['floor_n']} people, not shown"])
            continue
        for metric, unit in (("median_lb", "lb"), ("p25_lb", "lb"), ("p75_lb", "lb"), ("median_pct", "% of body weight")):
            w.writerow(["goal_weight_to_lose", label, metric, g["n"], "", "", g[metric], unit, p0, p1,
                        "people who chose lose weight and gave a goal weight below current weight"])
    return out.getvalue()


def render(snapshot_path):
    snap = json.loads(snapshot_path.read_text())
    copy = json.loads((DATA_DIR / "page-copy.json").read_text())
    check_floor(snap)
    check_copy(copy, snap)
    month = snapshot_path.stem.rsplit("-", 2)[-2:]
    csv_name = f"carnivore-calculator-stats-{month[0]}-{month[1]}.csv"
    env = Environment(loader=FileSystemLoader(str(TEMPLATE_DIR)), autoescape=select_autoescape(["html"]))
    html = env.get_template(TEMPLATE).render(**build_context(snap, copy, csv_name))
    csv_text = build_csv(snap)
    for label, text in (("page", html), ("csv", csv_text)):
        if "—" in text:
            raise BuildError(f"em dash found in the rendered {label}; fix page-copy.json or the template")
    return {OUT_DIR / "index.html": html, OUT_DIR / csv_name: csv_text}


def sitemap_entry_missing():
    return SITEMAP.exists() and f"<loc>{PAGE_URL}</loc>" not in SITEMAP.read_text()


def add_sitemap_entry(lastmod):
    text = SITEMAP.read_text()
    entry = (f"    <url>\n        <loc>{PAGE_URL}</loc>\n        <lastmod>{lastmod}</lastmod>\n"
             f"        <changefreq>monthly</changefreq>\n        <priority>0.7</priority>\n    </url>\n")
    SITEMAP.write_text(text.replace("</urlset>", entry + "</urlset>", 1))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--snapshot", type=Path, help="snapshot JSON (default: latest in data/citable-stats/)")
    ap.add_argument("--check", action="store_true", help="exit 1 if the built files are out of date")
    args = ap.parse_args()
    try:
        outputs = render(args.snapshot or latest_snapshot())
    except BuildError as e:
        print(f"❌ {e}", file=sys.stderr)
        return 1
    if args.check:
        stale = [p for p, t in outputs.items() if not p.exists() or p.read_text() != t]
        if sitemap_entry_missing():
            stale.append(SITEMAP)
        for p in stale:
            print(f"❌ out of date: {p.relative_to(ROOT)}", file=sys.stderr)
        return 1 if stale else 0
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for p, t in outputs.items():
        p.write_text(t)
        print(f"✅ wrote {p.relative_to(ROOT)}")
    if sitemap_entry_missing():
        snap = json.loads((args.snapshot or latest_snapshot()).read_text())
        add_sitemap_entry(snap["last_date"])
        print("✅ added the page to public/sitemap.xml")
    return 0


if __name__ == "__main__":
    sys.exit(main())
