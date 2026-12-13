#!/usr/bin/env python3
"""Build the PescoDial calculator bonus insert for the pescatarian Etsy listings.

Brew, 2026-12-12: "Build a PD card". The three pescatarian printables carried the
KetoDial card; PescoDial now has its own calculator and $29 plan, so pescatarian
buyers get a PescoDial card instead. Same job and structure as
build_calculator_insert.py (the CW card). Every number and claim was read out of
the code or the live site, not written from memory:

  * The example tile is the real PescoDial engine (pescodial/public/js/pd-macros.js,
    calculateMacrosCanonical, parity-tested against the worker by
    tests/pd-macros-bundle.test.mjs), called the way pescodial/public/js/calculator.js
    calls it: female, 57, 5 ft 4 in (162.56 cm), 168 lb, moderate, lose toward
    150 lb, pesco-mediterranean -> 1652 kcal, 82 g protein, 64 g fat, 187 g carbs,
    TDEE 2065. Fiber is the page's own rule for Mediterranean (14 g per 1,000 kcal
    -> 23 g). "About 5 fish meals a week" is the page's STYLES.med fish line.
    Recompute with --verify if the engine changes.
  * Free tier really shows those numbers, the fish line and a sample day, after a
    required email step whose text promises a short welcome series
    (pescodial/public/calculator/index.html). The card says so.
  * $29 USD one-time and the 30-day refund are the calculator page's own upgrade
    panel; the server prices PescoDial orders at PD_PLAN_PRICE_CENTS
    (api/calculator-api.js). The six bullets are that panel's list.
  * ETSY50 is in stripeCouponMap (api/calculator-api.js) as its own Stripe coupon
    (50% off once) and applies to PescoDial orders through the same coupon branch
    as CW orders. The PescoDial page reads ?coupon= into its "Have a gift or
    discount code?" box (calculator.js), so the card says the code is filled in
    for a scan or click, with the printed code as the typed fallback.
  * Link uses www.pescodial.com: the apex forward drops the path.
  * QR made locally with the python qrcode package (error correction M, 4-module
    quiet zone, dark on white), never an AI image.

Copy by Sarah, 2026-12-12.

Usage (needs playwright + qrcode):
  uv run --with playwright --with qrcode --with pillow python3 build_pd_calculator_insert.py            -> DRAFT
  uv run --with playwright --with qrcode --with pillow python3 build_pd_calculator_insert.py --code ETSY50
  ... --verify   re-run the example through the engine and fail if the tile is stale
"""
import argparse
import base64
import io
import json
import subprocess
import sys
from html import escape as html_escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
OUT_DIR = ROOT / "etsy" / "products" / "pdfs"

CODES = {"ETSY50": dict(code="ETSY50", off="50% off", was="$29", now="$14.50")}
PLACEHOLDER = dict(code="XXXXXX", off="XX% off", was="$29", now="$XX.XX")

LINK = ("https://www.pescodial.com/calculator/?coupon={code}"
        "&utm_source=etsy&utm_medium=print&utm_campaign=pd_coupon_card")

# PescoDial palette, from pescodial/public/css (--sea, --sea-tint, --paper, --ink, --muted, --terra).
PALETTE = dict(BG="#fffbf4", INK="#1f2328", SOFT="#4a4f55", ACCENT="#1d3a57",
               BOXBG="#e3ebf1", WARM="#b04f2c")

EXAMPLE_INPUT = dict(diet="pesco-mediterranean", sex="female", age=57, weight=168,
                     heightCm=162.56, lifestyle="moderate", goal="lose", goalWeight=150)
EXAMPLE = dict(profile=("Example: woman, 57, 5 ft 4 in, 168 lb, moderately active, "
                        "working toward 150 lb, Pescatarian Mediterranean"),
               calories=1652, protein=82, fat=64, carbs=187, fiber=23, fish="5")

C = {
    "kicker": "Free with your Carnivore Weekly order",
    "headline": "Your own numbers, fish meals included, in about two minutes",
    "lede": ("The printable you just bought gives you the structure. PescoDial, our pescatarian "
             "sister site, gives you the amounts. Pick one of four eating styles, answer a few "
             "questions about your age, height, weight, activity and goal, and the free calculator "
             "hands back your own version of this:"),
    "results_head": "Your daily numbers",
    "caption": "Real calculator output for this example. Your numbers will be your own.",
    "free_line": ("That part is free. It asks for your email, not your card, and a short welcome "
                  "series comes with it to explain what your numbers mean. Unsubscribe anytime."),
    "health_line": ("The calculator is made for generally healthy adults. If you take medicine or "
                    "have a health condition, check with your doctor first."),
    "paid_heading": "Then, if you want the whole week planned",
    "paid_lede": ("Your full 7-day plan is built on the numbers you just got, so it fits you, "
                  "not someone else."),
    "bullets": [
        "**A 7-day meal plan** sized to your numbers",
        "**A grocery list** for the whole week",
        "**Recipes to cook from**, built on your numbers",
        "**A weekly fish plan** to build your week around",
        "**An eating-out guide** for meals away from home",
        "**Questions for your doctor** to take to your next visit",
    ],
    "price_line": ("**$29 USD once.** No subscription. If it isn't useful, email us within 30 days "
                   "for a full refund."),
    "url_box_label": "Or type this in",
    "url_box_sub": "Free to start, no card",
    "code_box_label": "Your code",
    "code_box_sub": "{OFF}: {WAS} becomes {NOW}",
    "how_line": ("Scan the QR code or use the link, and {CODE} goes into the \"Have a gift or "
                 "discount code?\" box on the calculator page for you. You can also type it in "
                 "that box yourself before you reach checkout."),
    "foot": "Enjoy your printable, and enjoy the fish.",
}


def bold(s):
    """**x** -> <strong>x</strong>, everything else escaped."""
    parts = s.split("**")
    return "".join(f"<strong>{html_escape(p)}</strong>" if i % 2 else html_escape(p)
                   for i, p in enumerate(parts))


def qr_data_uri(url):
    import qrcode
    qr = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=20, border=4)
    qr.add_data(url)
    qr.make(fit=True)
    buf = io.BytesIO()
    qr.make_image(fill_color="black", back_color="white").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def verify():
    """Run the example through the live PescoDial bundle with node; fail if the tile is stale."""
    js = f"""
const vm = require('vm'), fs = require('fs');
const sb = {{ window: {{}} }}; vm.createContext(sb);
vm.runInContext(fs.readFileSync({json.dumps(str(ROOT / 'pescodial/public/js/pd-macros.js'))}, 'utf8') + ';window.PDMacros = PDMacros;', sb);
const m = sb.window.PDMacros.calculateMacrosCanonical({json.dumps(EXAMPLE_INPUT)});
console.log(JSON.stringify({{ calories: m.calories, protein: m.protein, fat: m.fat, carbs: m.carbs, tdee: m.tdee, s: !!m.targetSuppressed }}));
"""
    got = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    want = dict(calories=EXAMPLE["calories"], protein=EXAMPLE["protein"], fat=EXAMPLE["fat"],
                carbs=EXAMPLE["carbs"])
    fiber = round(got["calories"] / 1000 * 14)
    bad = {k: (v, got[k]) for k, v in want.items() if got[k] != v}
    if fiber != EXAMPLE["fiber"]:
        bad["fiber"] = (EXAMPLE["fiber"], fiber)
    if got["s"]:
        bad["suppressed"] = (False, True)
    if bad:
        print("STALE example tile (card, engine):", bad)
        return False
    print("example tile matches the engine:", got)
    return True


PAGE = """<!DOCTYPE html>
<html><head><meta charset="UTF-8">
<link href="https://fonts.googleapis.com/css2?family=DM+Serif+Display&family=Atkinson+Hyperlegible:wght@400;700&display=swap" rel="stylesheet">
<style>
  @page {{ size: letter; margin: 0; }}
  * {{ margin: 0; padding: 0; box-sizing: border-box; }}
  body {{ -webkit-print-color-adjust: exact; print-color-adjust: exact;
    width: 8.5in; height: 11in; background: {BG}; color: {INK};
    font-family: 'Atkinson Hyperlegible', Helvetica, sans-serif;
    display: flex; align-items: center; justify-content: center; position: relative; }}
  .card {{ width: 6.9in; }}
  a {{ color: inherit; text-decoration: none; }}
  .kicker {{ color: {WARM}; font-weight: 700; letter-spacing: 2.5px; font-size: 9.5pt;
    text-transform: uppercase; text-align: center; margin-bottom: 9px; }}
  h1 {{ font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; font-size: 24pt;
    line-height: 1.12; text-align: center; color: {ACCENT}; margin-bottom: 10px; }}
  .lede {{ font-size: 10.5pt; line-height: 1.5; color: {SOFT}; text-align: center; margin-bottom: 13px; }}
  .results {{ border: 2px solid {ACCENT}; border-radius: 12px; overflow: hidden; }}
  .results-head {{ background: {ACCENT}; color: {BG}; padding: 7px 14px; font-size: 9pt;
    letter-spacing: 1.4px; text-transform: uppercase; font-weight: 700;
    display: flex; justify-content: space-between; }}
  .results-body {{ background: {BOXBG}; padding: 10px 14px; }}
  .profile {{ font-size: 9pt; color: {SOFT}; text-align: center; padding-bottom: 9px;
    margin-bottom: 10px; border-bottom: 1px solid rgba(29,58,87,0.22); }}
  .tiles {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }}
  .tile {{ background: #ffffff; border: 1px solid rgba(29,58,87,0.2); border-radius: 8px;
    padding: 6px 6px; text-align: center; }}
  .tile .lab {{ font-size: 7.5pt; letter-spacing: 0.9px; text-transform: uppercase; color: {SOFT}; margin-bottom: 3px; }}
  .tile .num {{ font-family: 'DM Serif Display', Georgia, serif; font-size: 20pt; color: {ACCENT}; line-height: 1.05; }}
  .tile .unit {{ font-size: 7.5pt; color: {SOFT}; margin-top: 2px; }}
  .caption {{ font-size: 8.5pt; color: {SOFT}; text-align: center; margin-top: 9px; font-style: italic; }}
  .freeline {{ font-size: 10pt; line-height: 1.5; color: {SOFT}; text-align: center; margin: 11px 0 6px; }}
  .freeline strong {{ color: {INK}; }}
  .health {{ font-size: 8.5pt; line-height: 1.4; color: {SOFT}; text-align: center; margin-bottom: 12px; }}
  .rule {{ height: 1px; background: rgba(29,58,87,0.28); margin: 0 0 12px; }}
  h2 {{ font-family: 'DM Serif Display', Georgia, serif; font-weight: 400; font-size: 16pt;
    text-align: center; color: {ACCENT}; margin-bottom: 7px; }}
  .paid-lede {{ font-size: 10pt; line-height: 1.5; color: {SOFT}; text-align: center; margin-bottom: 9px; }}
  ul {{ list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 5px 18px; margin-bottom: 9px; }}
  li {{ font-size: 9.5pt; line-height: 1.4; color: {SOFT}; padding-left: 14px; position: relative; }}
  li:before {{ content: "\\2022"; color: {WARM}; font-weight: 700; position: absolute; left: 2px; }}
  li strong {{ color: {INK}; }}
  .price {{ text-align: center; font-size: 10pt; color: {SOFT}; margin-bottom: 12px; }}
  .price strong {{ color: {INK}; font-size: 11.5pt; }}
  .cta {{ display: flex; gap: 12px; align-items: stretch; }}
  .qr {{ background: #ffffff; border: 2.5px solid {ACCENT}; border-radius: 12px; padding: 6px 6px 5px;
    text-align: center; flex: 0 0 auto; }}
  .qr img {{ display: block; width: 1.25in; height: 1.25in; image-rendering: pixelated; }}
  .qr .go {{ font-size: 8pt; letter-spacing: 1.2px; text-transform: uppercase; color: {SOFT}; margin-top: 3px; }}
  .stack {{ flex: 1; display: flex; gap: 12px; }}
  .box {{ background: {BOXBG}; border: 2.5px solid {ACCENT}; border-radius: 12px; padding: 9px 10px;
    text-align: center; display: flex; flex-direction: column; justify-content: center; }}
  .box-url {{ flex: 1.75; }}
  .box-code {{ flex: 1; border-color: {WARM}; background: #f6e2d6; }}
  .box .go {{ font-size: 8.5pt; letter-spacing: 1.4px; text-transform: uppercase; color: {SOFT}; margin-bottom: 3px; }}
  .box .big {{ font-family: 'DM Serif Display', Georgia, serif; font-size: 11.5pt; color: {ACCENT}; white-space: nowrap; }}
  .box-code .big {{ font-size: 17pt; color: {WARM}; letter-spacing: 1.5px; }}
  .box .sub {{ font-size: 8.5pt; color: {SOFT}; margin-top: 3px; }}
  .how {{ font-size: 9pt; line-height: 1.45; color: {SOFT}; text-align: center; margin-top: 9px; }}
  .how strong {{ color: {INK}; }}
  .foot {{ font-size: 9.5pt; color: {SOFT}; margin-top: 11px; text-align: center; font-style: italic; }}
  .draftbar {{ position: absolute; top: 50%; left: 0; right: 0; transform: translateY(-50%) rotate(-32deg);
    text-align: center; color: rgba(29,58,87,0.18); font-size: 46pt; font-weight: 700; letter-spacing: 5px; }}
</style></head>
<body>
  {DRAFTBAR}
  <div class="card">
    <div class="kicker">{kicker}</div>
    <h1>{headline}</h1>
    <p class="lede">{lede}</p>
    <div class="results">
      <div class="results-head"><span>{results_head}</span><span>Free</span></div>
      <div class="results-body">
        <div class="profile">{profile}</div>
        <div class="tiles">
          <div class="tile"><div class="lab">Daily calories</div><div class="num">{calories}</div><div class="unit">kcal</div></div>
          <div class="tile"><div class="lab">Protein</div><div class="num">{protein}</div><div class="unit">grams</div></div>
          <div class="tile"><div class="lab">Fat</div><div class="num">{fat}</div><div class="unit">grams</div></div>
          <div class="tile"><div class="lab">Carbs</div><div class="num">{carbs}</div><div class="unit">grams</div></div>
          <div class="tile"><div class="lab">Fiber</div><div class="num">{fiber}</div><div class="unit">grams</div></div>
          <div class="tile"><div class="lab">Fish meals</div><div class="num">{fish}</div><div class="unit">a week</div></div>
        </div>
        <div class="caption">{caption}</div>
      </div>
    </div>
    <p class="freeline">{free_line}</p>
    <p class="health">{health_line}</p>
    <div class="rule"></div>
    <h2>{paid_heading}</h2>
    <p class="paid-lede">{paid_lede}</p>
    <ul>{bullets}</ul>
    <p class="price">{price_line}</p>
    <div class="cta">
      <a class="qr" href="{LINK}"><img src="{QR}" alt="QR code"><div class="go">Scan me</div></a>
      <div class="stack">
        <a class="box box-url" href="{LINK}">
          <div class="go">{url_box_label}</div>
          <div class="big">www.pescodial.com/calculator</div>
          <div class="sub">{url_box_sub}</div>
        </a>
        <div class="box box-code">
          <div class="go">{code_box_label}</div>
          <div class="big">{CODE}</div>
          <div class="sub">{code_box_sub}</div>
        </div>
      </div>
    </div>
    <p class="how">{how_line}</p>
    <p class="foot">{foot}</p>
  </div>
</body></html>"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--code", choices=sorted(CODES), help="omit for a DRAFT that cannot ship")
    ap.add_argument("--verify", action="store_true", help="check the example tile against the engine")
    a = ap.parse_args()
    if not verify():
        return 1
    if a.verify:
        return 0

    d = CODES.get(a.code) or PLACEHOLDER
    fill = lambda s: s.replace("{CODE}", d["code"]).replace("{OFF}", d["off"]).replace(
        "{WAS}", d["was"]).replace("{NOW}", d["now"])
    copy = {k: bold(fill(v)) for k, v in C.items() if k != "bullets"}
    link = LINK.format(code=d["code"])
    fmt = lambda n: f"{n:,}" if isinstance(n, int) else n
    html = PAGE.format(
        DRAFTBAR="" if a.code else '<div class="draftbar">DRAFT, CODE NOT SET</div>',
        CODE=d["code"], LINK=html_escape(link), QR=qr_data_uri(link),
        bullets="".join(f"<li>{bold(b)}</li>" for b in C["bullets"]),
        **copy, **{k: fmt(v) for k, v in EXAMPLE.items()}, **PALETTE)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / ("bonus-insert-pd-calculator.pdf" if a.code else "bonus-insert-pd-calculator-DRAFT.pdf")
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        pg = b.new_page()
        pg.set_content(html, wait_until="networkidle")
        pg.emulate_media(media="print")
        pg.pdf(path=str(out), width="8.5in", height="11in", print_background=True,
               margin={"top": "0", "right": "0", "bottom": "0", "left": "0"})
        b.close()
    print("built", out.relative_to(ROOT))
    print("link", link)
    return 0


if __name__ == "__main__":
    sys.exit(main())
