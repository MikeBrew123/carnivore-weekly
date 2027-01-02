#!/usr/bin/env python3
"""Render getketodial.com from src/ into public/. Static files only; the calculator,
sign-up and reports use the existing KetoDial workers with site 'kd'."""
import pathlib, shutil, re

ROOT = pathlib.Path(__file__).resolve().parent
SRC, OUT = ROOT / 'src', ROOT / 'public'
BASE = 'https://getketodial.com'
GA = 'G-0Y79FB48EG'          # existing KetoDial property; separate by hostname
UPDATED = '2027-01-02'

PAGES = [  # slug, copy file
    ('', 'home'),
    ('keto-calculator', 'keto-calculator'),
    ('how-to-calculate-keto-macros', 'how-to-calculate-keto-macros'),
    ('net-carbs-on-keto', 'net-carbs-on-keto'),
    ('keto-calories-for-weight-loss', 'keto-calories-for-weight-loss'),
    ('about', 'about'), ('contact', 'contact'), ('privacy', 'privacy'), ('terms', 'terms'),
]
HEALTH = {'', 'keto-calculator', 'how-to-calculate-keto-macros', 'net-carbs-on-keto',
          'keto-calories-for-weight-loss', 'about', 'terms'}

def read(p):
    return (SRC / p).read_text()

def copy_of(name):
    head, body = read(f'copy/{name}.txt').split('\n---\n', 1)
    meta = dict(line.split(': ', 1) for line in head.strip().split('\n'))
    return meta, body.strip()

MARK = read('mark.svg')
BRAND = f'<a class="brand" href="/">{MARK}<span class="word">Keto<b>Dial</b></span></a>'

NAV = f'''<a href="#main-content" class="skip-nav">Skip to content</a>
<header class="nav"><div class="wrap nav-inner">{BRAND}
<nav class="nav-links"><a href="/keto-calculator/">Calculator</a><a href="/how-to-calculate-keto-macros/">Macros by hand</a><a href="/net-carbs-on-keto/">Net carbs</a><a href="/keto-calories-for-weight-loss/">Calories</a><a href="/about/">About</a></nav>
<div class="nav-cta"><a class="btn-pill" href="/keto-calculator/">Get my numbers</a></div>
</div></header>'''

def footer(refund):
    r = '<a href="#" data-open-refund-modal>Request a Refund</a>' if refund else '<a href="/keto-calculator/">Calculator</a>'
    return f'''<footer class="gk-foot"><div class="wrap">
<p><a href="/about/">About</a><a href="/contact/">Contact</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a>{r}</p>
<p>&copy; 2027 KetoDial</p></div></footer>'''

NOTE = '<blockquote class="not-dr"><strong>Not a Doctor.</strong> KetoDial gives general estimates, not medical advice. If you have a health condition, take medicine, or are pregnant or breastfeeding, talk to your doctor before changing how you eat.</blockquote>'

# gtag() always exists so the calculator's events never throw; the tag itself only
# loads on the real domain, so previews and local tests send nothing.
ANALYTICS = f'''<script>
window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}
if(/^(www\\.)?getketodial\\.com$/.test(location.hostname)){{
var s=document.createElement('script');s.async=true;s.src='https://www.googletagmanager.com/gtag/js?id={GA}';document.head.appendChild(s);
gtag('js',new Date());gtag('config','{GA}');}}
</script>'''

# Stripe returns, email resume and gift links arrive on "/"; the calculator handles them.
FORWARD = '''<script>(function(){var q=new URLSearchParams(location.search);
if(['r','success','finish','gift','promo'].some(function(k){return q.has(k);}))location.replace('/keto-calculator/'+location.search+location.hash);})();</script>'''

def page(slug, meta, main, *, early='', tail='', refund=False, robots=''):
    url = f'{BASE}/{slug}/' if slug else f'{BASE}/'
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
{early}
<title>{meta['TITLE']}</title>
<meta name="description" content="{meta['DESCRIPTION'].replace('"', '&quot;')}">
{robots or f'<link rel="canonical" href="{url}">'}
<meta property="og:type" content="website">
<meta property="og:url" content="{url}">
<meta property="og:title" content="{meta['TITLE']}">
<meta property="og:description" content="{meta['DESCRIPTION'].replace('"', '&quot;')}">
<meta property="og:site_name" content="KetoDial">
<meta property="og:image" content="{BASE}/images/og-image.jpg">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
{read('fonts.html')}<link rel="stylesheet" href="/site.css">
{ANALYTICS}
</head>
<body>
{NAV}
{main}
{footer(refund)}
{tail}
<script src="/js/mobile-nav.js" defer></script>
<script src="/js/feedback.js" data-site="kd" defer></script>
</body>
</html>
'''

def dial():
    rows = ''.join(f'<li><i style="background:var(--{c})"></i>{n}<b>{g}</b></li>'
                   for n, g, c in (('Fat', '115 g', 'fat'), ('Protein', '93 g', 'protein'), ('Net carbs', '19 g', 'carbs')))
    return f'''<figure class="gk-dial">
<svg viewBox="0 0 300 214" role="img" aria-label="Example result: 1480 calories a day">
<path d="M30 160 A120 120 0 0 1 270 160" fill="none" stroke="#1e3a52" stroke-width="14" stroke-linecap="round"/>
<path d="M30 160 A120 120 0 0 1 101 50" fill="none" stroke="#38bdf8" stroke-width="14" stroke-linecap="round"/>
<line x1="150" y1="160" x2="113" y2="77" stroke="#e2eef7" stroke-width="3" stroke-linecap="round"/><circle cx="150" cy="160" r="7" fill="#0b1620" stroke="#38bdf8" stroke-width="2.5"/>
<text x="150" y="192" text-anchor="middle" fill="#e2eef7" font-size="34" font-weight="800">1480</text><text x="150" y="212" text-anchor="middle" fill="#9fb8c9" font-size="12">calories a day</text>
</svg><ul>{rows}</ul>
<figcaption>Example: a woman of 55, 165 cm, 75 kg, lightly active, aiming to lose weight.</figcaption></figure>'''

def build():
    if OUT.exists():
        shutil.rmtree(OUT)
    shutil.copytree(SRC / 'assets', OUT)
    (OUT / 'site.css').write_text(read('base.css') + read('site.css'))
    for slug, name in PAGES:
        meta, body = copy_of(name)
        note = NOTE if slug in HEALTH else ''
        early, tail, refund = '', '', False
        head = f'<h1>{meta["H1"]}</h1><p class="lede">{meta["INTRO"]}</p>'
        if slug == '':
            early = FORWARD
            main = f'''<main id="main-content"><div class="wrap gk-hero"><div>{head}
<p><a class="gk-go" href="/keto-calculator/">Use the keto macro calculator</a></p></div>{dial()}</div>
<article class="doc">{re.sub(r"<p><strong><a href=./keto-calculator/.>.*?</p>", "", body)}{note}</article></main>'''
        elif slug == 'keto-calculator':
            early = read('resume.html')
            calc = read('calculator.html').replace('{{H1}}', meta['H1']).replace('{{INTRO}}', meta['INTRO'])
            main = f'<main>{calc}\n<article class="doc">{body}{note}</article></main>'
            tail = (read('overlays.html') + '''
<script src="https://js.stripe.com/v3/" async></script>
<script src="/ketodial.js"></script>
<script>fetch('/components/refund-modal.html').then(function(r){return r.text();}).then(function(h){var d=document.createElement('div');d.innerHTML=h;document.body.appendChild(d);var s=document.createElement('script');s.src='/js/refund-modal.js';document.body.appendChild(s);});</script>''')
            refund = True
        else:
            main = f'<main id="main-content"><article class="doc">{head}{body}{note}</article></main>'
        dest = OUT / slug / 'index.html'
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(page(slug, meta, main, early=early, tail=tail, refund=refund))
    nf = {'TITLE': 'Page not found | KetoDial', 'DESCRIPTION': 'That page is not here.'}
    (OUT / '404.html').write_text(page('404', nf, '<main id="main-content"><article class="doc"><h1>That page is not here</h1><p><a href="/">Go to the home page</a> or <a href="/keto-calculator/">use the calculator</a>.</p></article></main>',
                                       robots='<meta name="robots" content="noindex">'))
    locs = ''.join(f'<url><loc>{BASE}/{s + "/" if s else ""}</loc><lastmod>{UPDATED}</lastmod></url>\n' for s, _ in PAGES)
    (OUT / 'sitemap.xml').write_text(f'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{locs}</urlset>\n')
    (OUT / 'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n')
    # Keep every pages.dev address out of Google; only the custom domain is indexable.
    (OUT / '_headers').write_text('https://getketodial.pages.dev/*\n  X-Robots-Tag: noindex\n\nhttps://:version.getketodial.pages.dev/*\n  X-Robots-Tag: noindex\n')
    print(f'built {len(PAGES)} pages -> {OUT}')

if __name__ == '__main__':
    build()
