#!/usr/bin/env python3
"""Command Center — the one dashboard Brew always refers to.

Command Centre 2.0 (2026-09-13): an executive decision layer on top of the
existing monitoring report. The page now answers, in about 60 seconds, how CW
and KD are doing, what changed, why it might have changed, and whether anything
needs doing. Every original section is still here, moved into the collapsible
"Forensic detail" region underneath.

The layer is built on one rule, and the rule is enforced in code, not by habit:

    FACT            what the measurement says          (fetchers, unchanged)
    INTERPRETATION  what it probably means             (command_center_exec.py)
    ACTION          what, if anything, Brew should do  (needs_attention only)

Specifically:
  - A percentage is never printed on a base too small to carry it. "1 sale → 3
    sales" shows "+2, low sample — directional only", never "+200%".
  - Observed and decision-useful traffic are separate numbers. The crawler-spike
    detector already existed; its output is now shown rather than only used.
  - A failed API renders as "data unavailable", never as zero.
  - Gross, collected-after-refunds and net profit are three different
    quantities. The $1k/month target is NET PROFIT; no cost feed exists, so
    profit is reported as NOT MEASURED and progress toward the target as
    UNAVAILABLE. Collected revenue is never divided by the profit target.
  - The de-spiked traffic figure is called "cleaned trend sessions", not
    "human-like sessions": the method drops whole flagged days, and nothing
    identifies a bot at the session level.
  - An experiment's sample floor is a MINIMUM REVIEW THRESHOLD. Reaching it
    unlocks a review, never a verdict, and purchases are always shown beside
    engagement so a good-looking rate on zero sales cannot read as success.
  - The paid funnel is built from GA4 SESSIONS containing each event, not event
    fires, and every stage is tagged measured / inferred / unavailable. Stages
    that are not sequential (CTA paths into the payment modal) are drawn as
    contributors, not as a stage above it.
  - A metric being down is not, by itself, "needs attention".

Email metrics are NOT redefined anywhere in this file or in the executive layer.
They are produced by compute_email_metrics() below to the definitions repaired
on 2026-09-13 (attempts = delivered + bounced over distinct resend_id; delivery
and bounce over attempts; complaint and both unique rates over delivered;
fixtures excluded from the whole cohort before anything is counted).

Pulls every data source into a single self-contained HTML page + JSON:
  - GA4 traffic (CW + KD + PD properties, incl. realtime active users)
  - GA4 paid-funnel events (step1 → free results → offer → modal → checkout)
  - Google Search Console (both sites, week-over-week)
  - Bing Webmaster Tools (when secrets/api-keys.json has bing.api_key)
  - Calculator states, drip, newsletter, coach
  - Calculator demographics per site (CW + KD, from calculator_sessions_v2)
  - Feedback (content_feedback) and inbound mail (Resend receiving + drip_events)
  - Email engagement (the repaired metrics above)
  - Stripe revenue: gross, collected after refunds, purchases, AOV
  - Project-change timeline from docs/project-log + git, for correlation

Outputs:
  dashboard/command-center-data.json   (machine-readable, for future model runs)
  dashboard/command-center.html        (open this — self-contained, no server)

Run:            python3 dashboard/generate_command_center.py
Skip AI review: python3 dashboard/generate_command_center.py --no-model
Tests:          python3 dashboard/test_command_center.py
Automated:      .github/workflows/dashboard-update.yml (daily 10:17 UTC, emails)
                Mac crontab 03:40 PT runs --nas --email (publishes to the NAS)

Maintenance notes for future (small-model) sessions:
  - Every fetcher degrades gracefully: on error it returns {'error': ...} and
    the HTML renders "data unavailable" instead of a zero or a crash.
  - To add a section: write fetch_x() -> dict, add to collect(), add a render
    block in render_html(), and (optionally) a rule in build_insights().
  - To add an executive rule: put the LOGIC in command_center_exec.py (pure,
    testable) and only the markup here. Add a test in test_command_center.py.
  - To declare a live experiment: edit dashboard/experiments.json. Delete the
    entry when it concludes.
  - This dashboard is READ-ONLY. It must never send email to subscribers,
    change Stripe, modify Supabase customer records, deploy, or publish.
  - Do NOT print or embed secret values anywhere in the JSON/HTML.
  - Customer email contents and addresses are never sent to the model; only the
    aggregated counts in mail['signal_7d'] are.
"""

import argparse
import hashlib
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import command_center_exec as X  # noqa: E402  (pure logic for the executive layer)

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CREDS_PATH = os.path.join(SCRIPT_DIR, 'ga4-credentials.json')
SECRETS_PATH = os.path.join(PROJECT_ROOT, 'secrets', 'api-keys.json')
DATA_OUT = os.path.join(SCRIPT_DIR, 'command-center-data.json')
HTML_OUT = os.path.join(SCRIPT_DIR, 'command-center.html')

# NAS deck (BobLoblaw). Tailscale IP so the link works off the LAN too; the
# report holds subscriber emails and revenue, so it never leaves Brew's network.
NAS_HOST = 'mbrew@100.117.74.5'
NAS_ROOT = '/volume1/docker/artifacts-site'
NAS_BASE_URL = 'http://100.117.74.5:8087'

SUPABASE_PROJECT_ID = 'kwtdpvnjewtahuxjyltn'
CW_GA4 = 'properties/517632328'
KD_GA4 = 'properties/539655784'
PD_GA4 = 'properties/557125657'  # PescoDial, launched 2026-10-03 21:42 PDT
GSC_CW = 'sc-domain:carnivoreweekly.com'
GSC_KD = 'https://ketodial.com/'
GSC_PD = 'sc-domain:pescodial.com'
BING_CW = 'https://carnivoreweekly.com'
BING_KD = 'https://ketodial.com'
BING_PD = 'https://www.pescodial.com'
PD_LAUNCH = '2026-10-03'
# My Little Shadow (mylittleshadow.com, whistlerbrew-demos repo). Sales share the
# CW Stripe account and are told apart by Checkout metadata.app.
MLS_GA4 = 'properties/561753960'
MLS_APPS = {'rainbow-bridge': 'Rainbow Bridge reading', 'what-theyd-tell-you': "What they'd tell you"}
MLS_USAGE_URL = 'https://mylittleshadow.com/api/bridge/usage?days=14'
# List prices, USD, checked 2026-11-01. Claude Sonnet 5.5 per token; OpenAI
# gpt-4o-mini-tts about $0.015 a spoken minute (~900 characters), so per character;
# gpt-4o-mini-transcribe $0.003 a minute, or per token when it reports tokens.
MLS_PRICES = {'claude_in': 2.00e-6, 'claude_out': 10.00e-6, 'claude_cache_read': 0.20e-6,
              'claude_cache_write': 2.50e-6, 'tts_chars': 0.015 / 900,
              'stt_seconds': 0.003 / 60, 'stt_in': 1.25e-6, 'stt_out': 5.00e-6}
NET_TARGET_MONTHLY = 1000.0  # CW goal: $1k/month NET profit
CW_DEMO_BASELINE = {'45_plus_share': 66, 'female_share': 53, 'weight_loss_share': 84}

TODAY = date.today()
NOW_STR = datetime.now().strftime('%Y-%m-%d %H:%M')

# Internal / test accounts filtered out of people-level data.
# NOTE: never filter on '+' alone — real readers use plus-addressing
# (see memory feedback-plus-addressing-not-junk).
TEST_EMAIL_MARKERS = ('iambrew@', 'iambrew+', '@test.ketodial.com', '@example.com',
                      'mbrew@telus', 'shoptest@', 'qa+hermes@', 'm@e.',
                      'brew+calctest@', 'mctestface', '@test123.com', '@test.com',
                      'qa-checkout-probe@')

# Our own sending addresses. Mail FROM these is our own send looping back
# through the inbound catch-all (e.g. newsletter to a subscriber address on
# this domain) — never reader mail.
OWN_SENDER_MARKERS = ('newsletter@carnivoreweekly.com', 'ketodial@carnivoreweekly.com',
                      'ketodial@ketodial.com',
                      'coach@carnivoreweekly.com')

# Server-side equivalents for supa_count()/PostgREST, since those counts never
# pass through is_test_email(). '+' must be %2B in the URL or PostgREST reads a
# space. CALC variant keeps email-less rows (started-but-no-email is real data).
CALC_TEST_FILTER = ('or=(email.is.null,and(email.not.ilike.iambrew@*,'
                    'email.not.ilike.iambrew%2B*,email.not.ilike.*@test.ketodial.com,'
                    'email.not.ilike.*@example.com))')
def _test_email_filter():
    """PostgREST clauses excluding every TEST_EMAIL_MARKERS address.

    Generated from the marker tuple so the SQL-side filter and the Python-side
    is_test_email() can never drift apart — that drift is what let a test
    signup show up as a real name in the coach waitlist count (2026-09-14).
    """
    return '&'.join(
        'email=not.ilike.*{}*'.format(m.replace('%', '%25').replace('+', '%2B'))
        for m in TEST_EMAIL_MARKERS
    )


SUBSCRIBER_TEST_FILTER = _test_email_filter()
TEST_TEXT_MARKERS = ('please ignore', 'this is only a test', 'test feedback')


def is_test_email(email):
    e = (email or '').lower()
    return any(m in e for m in TEST_EMAIL_MARKERS)


MAIL_SCRIPT = r'''
<script>
/* Mail & Feedback: which reader threads Brew has already handled.
   State lives on the deck server so it survives every regeneration of this
   file. If the API is unreachable (page opened outside the tailnet, or the
   deck is down) every thread simply stays visible, which is the safe failure:
   showing a handled thread again is an annoyance, hiding an unanswered reader
   is a lost customer. A thread reappears on its own when the person writes
   back, because a new message carries a new id. */
(function () {
  var API = '/api/mail-handled';
  var open_ = document.querySelector('#mail-open tbody');
  var done = document.getElementById('mail-done');
  var wrap = document.getElementById('mail-done-wrap');
  var count = document.getElementById('mail-done-count');
  var empty = document.getElementById('mail-empty');
  if (!open_ || !done) return;

  function refresh() {
    var n = done.children.length;
    if (count) count.textContent = n;
    if (wrap) wrap.hidden = n === 0;
    if (empty) empty.hidden = open_.children.length !== 0;
  }

  function button(row, handled) {
    var cell = row.querySelector('td.mailact');
    if (!cell) return;
    cell.innerHTML = '';
    var b = document.createElement('button');
    b.className = handled ? 'mundo' : 'mdone';
    b.textContent = handled ? 'Reopen' : 'Done';
    b.addEventListener('click', function () { set(row, !handled, b); });
    cell.appendChild(b);
  }

  function move(row, handled) {
    (handled ? done : open_).appendChild(row);
    button(row, handled);
    refresh();
  }

  function set(row, handled, b) {
    b.disabled = true;
    fetch(API, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        id: row.dataset.mid,
        handled: handled,
        sender: row.dataset.sender || '',
        subject: row.dataset.subject || ''
      })
    }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      move(row, handled);
    }).catch(function () {
      b.disabled = false;
      b.textContent = 'retry';
    });
  }

  Array.prototype.forEach.call(open_.querySelectorAll('tr'), function (row) {
    button(row, false);
  });

  fetch(API).then(function (r) { return r.json(); }).then(function (d) {
    var h = (d && d.handled) || {};
    Array.prototype.forEach.call(open_.querySelectorAll('tr'), function (row) {
      if (h[row.dataset.mid]) move(row, true);
    });
    refresh();
  }).catch(function () { refresh(); });

  refresh();
})();
</script>
'''


def mail_id(created_at, sender, subject):
    """Stable id for one inbound message.

    Resend's own id is used when present. The drip_events fallback has no id, so
    this hashes the three fields that identify a message. It must stay stable
    across regenerations: an id that changes daily would un-handle every thread
    Brew has already cleared.
    """
    blob = f'{created_at or ""}|{sender or ""}|{subject or ""}'
    return 'h' + hashlib.sha1(blob.encode()).hexdigest()[:15]


def is_test_feedback(row):
    text = (row.get('request_text') or '').lower()
    return is_test_email(row.get('email')) or any(m in text for m in TEST_TEXT_MARKERS)


def load_secrets():
    try:
        with open(SECRETS_PATH) as f:
            return json.load(f)
    except Exception:
        return {}


SECRETS = load_secrets()
# Where the daily email goes: a private setting, because this repo is public.
OWNER_ALERT_EMAIL = SECRETS.get('owner_alert_email') or 'support@carnivoreweekly.com'


def get_service_role_key():
    key = os.environ.get('SUPABASE_SERVICE_ROLE_KEY', '')
    if not key:
        env_path = os.path.join(PROJECT_ROOT, '.env')
        if os.path.exists(env_path):
            with open(env_path) as f:
                for line in f:
                    if line.startswith('SUPABASE_SERVICE_ROLE_KEY='):
                        key = line.split('=', 1)[1].strip().strip('"').strip("'")
    return key


def pct_change(cur, prev):
    if not prev:
        return None
    return round(((cur - prev) / prev) * 100, 1)


def http_json(url, headers=None, timeout=20):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read())


# ── GA4 ──────────────────────────────────────────────────────────────

_ga4_client = None


def ga4_client():
    global _ga4_client
    if _ga4_client is None:
        from google.analytics.data_v1beta import BetaAnalyticsDataClient
        from google.oauth2 import service_account
        creds = service_account.Credentials.from_service_account_file(
            CREDS_PATH, scopes=['https://www.googleapis.com/auth/analytics.readonly'])
        _ga4_client = BetaAnalyticsDataClient(credentials=creds)
    return _ga4_client


def ga4_run(property_id, dimensions, metrics, date_ranges, limit=25, order_desc_metric=True):
    from google.analytics.data_v1beta.types import (
        DateRange, Dimension, Metric, OrderBy, RunReportRequest)
    order_bys = []
    if dimensions and not order_desc_metric:
        order_bys = [OrderBy(dimension=OrderBy.DimensionOrderBy(dimension_name=dimensions[0]))]
    elif dimensions:
        order_bys = [OrderBy(metric=OrderBy.MetricOrderBy(metric_name=metrics[0]), desc=True)]
    resp = ga4_client().run_report(RunReportRequest(
        property=property_id,
        date_ranges=[DateRange(start_date=s, end_date=e) for s, e in date_ranges],
        dimensions=[Dimension(name=d) for d in dimensions],
        metrics=[Metric(name=m) for m in metrics],
        order_bys=order_bys, limit=limit,
    ))
    return resp


def range_values(resp, n_metrics, as_int=False):
    """{0: [...], 1: [...]} metric values per date range, matched by GA4's
    dateRange name. GA4 does not return ranges in request order: on 2026-11-11 it
    sent date_range_1 first, so reading rows[0] as "this week" swapped the weeks
    (CW showed +10% when it was down 9%)."""
    out = {}
    for i, r in enumerate(resp.rows):
        name = r.dimension_values[-1].value if r.dimension_values else f'date_range_{i}'
        if name.startswith('date_range_'):
            cast = (lambda v: int(float(v))) if as_int else float
            out[int(name.rsplit('_', 1)[1])] = [cast(v.value) for v in r.metric_values]
    return {k: out.get(k, [0] * n_metrics) for k in (0, 1)}


def fetch_traffic(property_id):
    """Traffic block for one site. Week-over-week, today, realtime, 28d daily, sources, pages."""
    out = {}
    metrics = ['sessions', 'totalUsers', 'newUsers', 'screenPageViews', 'engagedSessions', 'bounceRate']
    # Windows END YESTERDAY. The old ('7daysAgo','today') compared a partial
    # current day against a complete prior week, which understates every
    # current-week figure for most of the day. Today is reported separately as
    # "today so far" and never enters a comparison.
    resp = ga4_run(property_id, [], metrics,
                   [('7daysAgo', 'yesterday'), ('14daysAgo', '8daysAgo')], order_desc_metric=False)
    rv = range_values(resp, 6)
    cur, prev = rv[0], rv[1]
    out['week'] = {m: {'current': c, 'previous': p, 'change_pct': pct_change(c, p)}
                   for m, c, p in zip(metrics, cur, prev)}

    resp = ga4_run(property_id, [], ['sessions', 'totalUsers', 'screenPageViews'],
                   [('today', 'today')], order_desc_metric=False)
    tv = [int(float(v.value)) for v in resp.rows[0].metric_values] if resp.rows else [0, 0, 0]
    out['today'] = {'sessions': tv[0], 'users': tv[1], 'pageviews': tv[2]}

    try:
        from google.analytics.data_v1beta.types import Metric, RunRealtimeReportRequest
        rt = ga4_client().run_realtime_report(RunRealtimeReportRequest(
            property=property_id, metrics=[Metric(name='activeUsers')]))
        out['active_now'] = int(rt.rows[0].metric_values[0].value) if rt.rows else 0
    except Exception:
        out['active_now'] = None

    resp = ga4_run(property_id, ['date'], ['sessions', 'totalUsers'],
                   [('28daysAgo', 'today')], limit=40, order_desc_metric=False)
    out['daily'] = sorted([
        {'date': f"{r.dimension_values[0].value[:4]}-{r.dimension_values[0].value[4:6]}-{r.dimension_values[0].value[6:]}",
         'sessions': int(r.metric_values[0].value), 'users': int(r.metric_values[1].value)}
        for r in resp.rows], key=lambda x: x['date'])

    # Bot-burst guard (bead yb7q): a single day >3x the 28d median is almost
    # always the direct/desktop/NY crawler burst (2026-08-01 verdict: Jul 14 hit
    # 71 sessions and Jul 28 hit 56 vs a ~15 median), not readers. Flag those
    # days and compute a week-over-week with them excluded, so one burst can't
    # fake a surge — or, by landing in the comparison week, fake a crash.
    daily = out['daily']
    med = sorted(x['sessions'] for x in daily)[len(daily) // 2] if daily else 0
    out['daily_median_28d'] = med
    out['spike_days'] = [x for x in daily if med >= 5 and x['sessions'] > 3 * med]
    spike_dates = {x['date'] for x in out['spike_days']}
    # Complete days only: the 28-day list runs to today, so daily[-7:] held a
    # partial today and pushed a full day into the prior week (2026-11-11: -37%
    # shown for a -9% week).
    full = [x for x in daily if x['date'] < TODAY.isoformat()]
    if len(full) >= 14:
        cur_days = [x for x in full[-7:] if x['date'] not in spike_dates]
        prev_days = [x for x in full[-14:-7] if x['date'] not in spike_dates]
        cur_s = sum(x['sessions'] for x in cur_days)
        prev_s = sum(x['sessions'] for x in prev_days)
        out['week_ex_spike'] = {
            'current': cur_s, 'previous': prev_s, 'change_pct': pct_change(cur_s, prev_s),
            'excluded': sorted(spike_dates & {x['date'] for x in full[-14:]})}

    resp = ga4_run(property_id, ['sessionSourceMedium'], ['sessions'], [('7daysAgo', 'today')], limit=10)
    out['sources_7d'] = [{'source': r.dimension_values[0].value, 'sessions': int(r.metric_values[0].value)}
                         for r in resp.rows]

    resp = ga4_run(property_id, ['pagePath'], ['screenPageViews'], [('7daysAgo', 'today')], limit=10)
    out['top_pages_7d'] = [{'page': r.dimension_values[0].value, 'views': int(r.metric_values[0].value)}
                           for r in resp.rows]

    resp = ga4_run(property_id, ['deviceCategory'], ['sessions'], [('7daysAgo', 'today')], limit=5)
    out['devices_7d'] = [{'device': r.dimension_values[0].value, 'sessions': int(r.metric_values[0].value)}
                         for r in resp.rows]

    # Country mix over 90d, not 7d: this is a slow-moving structural fact used for
    # pricing and shipping calls (USD pricing, ButcherBox not shipping to Canada), and
    # a single week of ~100 sessions is far too noisy to decide either on.
    # users is kept alongside sessions so crawler traffic stays visible: real readers
    # come back, so ~1 session per user at volume is the bot signature.
    resp = ga4_run(property_id, ['country'], ['sessions', 'totalUsers'],
                   [('90daysAgo', 'today')], limit=12)
    out['geo_90d'] = [{'country': r.dimension_values[0].value,
                       'sessions': int(r.metric_values[0].value),
                       'users': int(r.metric_values[1].value)}
                      for r in resp.rows]
    return out



# Events behind the CW paid funnel. Verified present in the property on
# 2026-09-13 (first-fired dates from dashboard/ga4_event_history.py):
# step1_viewed 2026-07-10, free_results 2026-01-06, offer_impression 2026-08-01,
# bridge_cta_click 2026-05-29, payment_modal_opened 2026-01-09,
# begin_checkout 2026-05-29, purchase 2026-01-01. step1_engaged added 2026-10-02.
FUNNEL_EVENTS = ('calculator_step1_viewed', 'calculator_step1_engaged', 'calculator_free_results',
                 'calculator_offer_impression', 'calculator_bridge_cta_click',
                 'calculator_payment_modal_opened', 'begin_checkout', 'purchase',
                 # 2026-09-27: fires only on arrival from the abandoned-checkout
                 # recovery email. Split out by split_recovery, never an organic stage.
                 X.RECOVERY_LANDING_EVENT,
                 # 2026-11-11: the honest blog calculator button experiment (XR-07)
                 # reads these; without them its counts were None since 11-03.
                 'blog_calculator_cta_impression', 'blog_calculator_cta_click')


def fetch_offer_events(property_id, days=28):
    """Daily sessions-containing-event and raw event counts for the paid funnel.

    SESSIONS is the funnel denominator, not eventCount. On 2026-09-13 the
    bridge CTA showed 31 events from 7 sessions — quoting the event count would
    have claimed four times the people who actually engaged.
    """
    from google.analytics.data_v1beta.types import (
        DateRange, Dimension, Filter, FilterExpression, FilterExpressionList, Metric,
        RunReportRequest)
    f = FilterExpression(filter=Filter(field_name='eventName', string_filter=Filter.StringFilter(
        match_type=Filter.StringFilter.MatchType.FULL_REGEXP, value='|'.join(FUNNEL_EVENTS))))
    resp = ga4_client().run_report(RunReportRequest(
        property=property_id,
        dimensions=[Dimension(name='date'), Dimension(name='eventName')],
        metrics=[Metric(name='eventCount'), Metric(name='sessions')],
        date_ranges=[DateRange(start_date=f'{days}daysAgo', end_date='yesterday')],
        dimension_filter=f, limit=20000))
    by = {}
    for r in resp.rows:
        raw = r.dimension_values[0].value
        day = f'{raw[:4]}-{raw[4:6]}-{raw[6:]}'
        name = r.dimension_values[1].value
        rec = by.setdefault(name, {'events': 0, 'sessions': 0, 'daily': []})
        ev, se = int(r.metric_values[0].value), int(r.metric_values[1].value)
        rec['events'] += ev
        rec['sessions'] += se
        rec['daily'].append({'date': day, 'events': ev, 'sessions': se})
    for rec in by.values():
        rec['daily'].sort(key=lambda x: x['date'])
    out = {'window_days': days, 'by_event': by,
           'metric_note': 'sessions = GA4 sessions containing the event; events = raw fires'}
    # The same events, restricted to sessions from the abandoned-checkout recovery
    # email (built-in sessionCampaignName, no custom dimension needed). A failure is
    # recorded, not zeroed: split_recovery then reports the split as unavailable.
    try:
        rf = FilterExpression(and_group=FilterExpressionList(expressions=[
            f,
            FilterExpression(filter=Filter(field_name='sessionCampaignName',
                                           string_filter=Filter.StringFilter(
                                               match_type=Filter.StringFilter.MatchType.EXACT,
                                               value=X.RECOVERY_CAMPAIGN))),
        ]))
        rresp = ga4_client().run_report(RunReportRequest(
            property=property_id,
            dimensions=[Dimension(name='date'), Dimension(name='eventName')],
            metrics=[Metric(name='eventCount'), Metric(name='sessions')],
            date_ranges=[DateRange(start_date=f'{days}daysAgo', end_date='yesterday')],
            dimension_filter=rf, limit=20000))
        rby = {}
        for r in rresp.rows:
            raw = r.dimension_values[0].value
            day = f'{raw[:4]}-{raw[4:6]}-{raw[6:]}'
            rec = rby.setdefault(r.dimension_values[1].value, {'events': 0, 'sessions': 0, 'daily': []})
            ev, se = int(r.metric_values[0].value), int(r.metric_values[1].value)
            rec['events'] += ev
            rec['sessions'] += se
            rec['daily'].append({'date': day, 'events': ev, 'sessions': se})
        out['recovery_by_event'] = rby
    except Exception as e:
        out['recovery_error'] = f'recovery split query failed: {str(e)[:160]}'
    return out


# PescoDial calculator runs client-side, so it writes no calculator_sessions_v2
# row until checkout. GA4 events are its funnel (pescodial/public/js/calculator.js).
PD_EVENTS = (('calc_style_chosen', 'Picked a style'), ('calc_numbers_entered', 'Entered numbers'),
             ('calc_results_viewed', 'Saw free results'), ('generate_lead', 'Gave email'),
             ('upgrade_click', 'Clicked $29 plan'), ('begin_checkout', 'Began checkout'),
             ('payment_returned', 'Paid and returned'), ('plan_viewed', 'Opened plan'))


def fetch_pescodial():
    """PescoDial since launch: GA4 calculator events (sessions containing each
    event) plus paid PD orders. Traffic, search and email live in their own blocks."""
    from google.analytics.data_v1beta.types import (
        DateRange, Dimension, Filter, FilterExpression, Metric, RunReportRequest)
    names = [e for e, _ in PD_EVENTS]
    f = FilterExpression(filter=Filter(field_name='eventName', string_filter=Filter.StringFilter(
        match_type=Filter.StringFilter.MatchType.FULL_REGEXP, value='|'.join(names))))
    resp = ga4_client().run_report(RunReportRequest(
        property=PD_GA4, dimensions=[Dimension(name='eventName')],
        metrics=[Metric(name='sessions'), Metric(name='eventCount')],
        date_ranges=[DateRange(start_date=PD_LAUNCH, end_date='today')], dimension_filter=f))
    got = {r.dimension_values[0].value: int(r.metric_values[0].value) for r in resp.rows}
    # PD checkouts are written to cw_assessment_sessions (form_data.diet = pesco-*),
    # never to calculator_sessions_v2, which is why this card read 0 sales until
    # 2026-10-23. That table has no amount column; money comes from Stripe
    # (by_product_30d 'PD 7-day plan').
    paid = supa_fetch('cw_assessment_sessions', select='email',
                      filters=f'form_data->>diet=ilike.pesco*&payment_status=eq.completed'
                              f'&created_at=gte.{PD_LAUNCH}', limit=500)
    hidden = sum(1 for r in paid if is_test_email(r.get('email')))
    paid = [r for r in paid if not is_test_email(r.get('email'))]
    return {'since': PD_LAUNCH,
            'events': [{'name': n, 'label': l, 'sessions': got.get(n, 0)} for n, l in PD_EVENTS],
            'paid_orders': len(paid),
            'paid_test_hidden': hidden,
            'note': 'GA4 sessions containing each event since launch; launch-night QA visits are in here.'}


# ── Google Search Console ────────────────────────────────────────────

_gsc_api = None


def gsc_api():
    global _gsc_api
    if _gsc_api is None:
        from google.oauth2 import service_account
        from googleapiclient.discovery import build
        creds = service_account.Credentials.from_service_account_file(
            CREDS_PATH, scopes=['https://www.googleapis.com/auth/webmasters.readonly'])
        _gsc_api = build('searchconsole', 'v1', credentials=creds)
    return _gsc_api


def gsc_totals(site_url, start, end):
    resp = gsc_api().searchanalytics().query(siteUrl=site_url, body={
        'startDate': str(start), 'endDate': str(end)}).execute()
    rows = resp.get('rows', [])
    if not rows:
        return {'clicks': 0, 'impressions': 0, 'ctr': 0, 'position': 0}
    r = rows[0]
    return {'clicks': r['clicks'], 'impressions': r['impressions'],
            'ctr': round(r['ctr'] * 100, 2), 'position': round(r['position'], 1)}


def fetch_gsc(site_url):
    # GSC data lags ~2 days; compare the freshest full week to the prior week
    end = TODAY - timedelta(days=2)
    start = end - timedelta(days=6)
    prev_end = start - timedelta(days=1)
    prev_start = prev_end - timedelta(days=6)
    out = {'window': f'{start} → {end}',
           'current': gsc_totals(site_url, start, end),
           'previous': gsc_totals(site_url, prev_start, prev_end)}
    for dim, key in [('query', 'top_queries'), ('page', 'top_pages')]:
        resp = gsc_api().searchanalytics().query(siteUrl=site_url, body={
            'startDate': str(start), 'endDate': str(end),
            'dimensions': [dim], 'rowLimit': 12}).execute()
        out[key] = [{'key': r['keys'][0], 'clicks': r['clicks'], 'impressions': r['impressions'],
                     'ctr': round(r['ctr'] * 100, 1), 'position': round(r['position'], 1)}
                    for r in resp.get('rows', [])]
    return out


# ── Bing Webmaster Tools ─────────────────────────────────────────────

def ga4_bing_sessions(property_id):
    """Bing organic sessions from GA4 — fallback when no Bing Webmaster API key."""
    from google.analytics.data_v1beta.types import (
        DateRange, Filter, FilterExpression, Metric, RunReportRequest)
    resp = ga4_client().run_report(RunReportRequest(
        property=property_id,
        date_ranges=[DateRange(start_date='7daysAgo', end_date='yesterday'),
                     DateRange(start_date='14daysAgo', end_date='8daysAgo')],
        metrics=[Metric(name='sessions')],
        dimension_filter=FilterExpression(filter=Filter(
            field_name='sessionSource',
            string_filter=Filter.StringFilter(
                value='bing', match_type=Filter.StringFilter.MatchType.CONTAINS))),
    ))
    rv = range_values(resp, 1, as_int=True)
    cur, prev = rv[0][0], rv[1][0]
    return cur, prev


def fetch_bing(site_url, ga4_property=None):
    """Bing Webmaster JSON API. Needs bing.api_key in secrets/api-keys.json
    (Bing Webmaster Tools → gear icon → API access → generate key; both sites
    must be verified in BWT first). Without a key, falls back to Bing organic
    sessions measured by GA4."""
    api_key = (SECRETS.get('bing') or {}).get('api_key', '')
    if not api_key:
        out = {'configured': False,
               'note': 'Bing sessions below come from GA4. For impressions/queries/position, '
                       'add bing.api_key to secrets/api-keys.json (Bing Webmaster Tools → Settings → API access).'}
        if ga4_property:
            try:
                cur, prev = ga4_bing_sessions(ga4_property)
                out['ga4_sessions_7d'] = cur
                out['ga4_sessions_prev_7d'] = prev
            except Exception as e:
                out['error'] = str(e)[:200]
        return out
    base = 'https://ssl.bing.com/webmaster/api.svc/json'
    out = {'configured': True}
    stats = http_json(f'{base}/GetRankAndTrafficStats?siteUrl={urllib.request.quote(site_url)}&apikey={api_key}')
    rows = stats.get('d', []) or []
    recent = rows[-7:]
    prior = rows[-14:-7]
    out['clicks_7d'] = sum(r.get('Clicks', 0) for r in recent)
    out['impressions_7d'] = sum(r.get('Impressions', 0) for r in recent)
    out['clicks_prev_7d'] = sum(r.get('Clicks', 0) for r in prior)
    out['impressions_prev_7d'] = sum(r.get('Impressions', 0) for r in prior)
    try:
        q = http_json(f'{base}/GetQueryStats?siteUrl={urllib.request.quote(site_url)}&apikey={api_key}')
        out['top_queries'] = [{'key': r.get('Query'), 'clicks': r.get('Clicks', 0),
                               'impressions': r.get('Impressions', 0)}
                              for r in (q.get('d') or [])[:12]]
    except Exception:
        out['top_queries'] = []
    return out


# ── Supabase (REST, service role) ────────────────────────────────────

def supa_headers():
    key = get_service_role_key()
    return {'apikey': key, 'Authorization': f'Bearer {key}', 'Content-Type': 'application/json'}


def supa_fetch(table, select='*', filters='', limit=100, order=''):
    url = f'https://{SUPABASE_PROJECT_ID}.supabase.co/rest/v1/{table}?select={select}&limit={limit}'
    if filters:
        url += f'&{filters}'
    if order:
        url += f'&order={order}'
    return http_json(url, headers=supa_headers())


def supa_count(table, filters=''):
    url = f'https://{SUPABASE_PROJECT_ID}.supabase.co/rest/v1/{table}?select=id&{filters}&limit=1'
    headers = dict(supa_headers())
    headers['Prefer'] = 'count=exact'
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=15) as resp:
        total = resp.headers.get('content-range', '').split('/')[-1]
        return int(total) if total and total != '*' else 0


def iso_days_ago(n):
    return (TODAY - timedelta(days=n)).isoformat()


def drip_stall_limit_days(site, active):
    """Days of silence before a drip counts as stalled.

    A big list always has someone due, so 2 days is a stall. A small list can
    all sit inside one scheduled gap (PD day 14 -> 21), so there the limit is
    the longest gap in that site's sequence + 1 day.
    """
    ddir = os.path.join(PROJECT_ROOT, 'data', 'drip-emails', site)
    if not os.path.isdir(ddir):  # CW's sequence sits at the top level
        ddir = os.path.dirname(ddir)
    if (active or 0) < 10 and os.path.isdir(ddir):
        days = sorted(int(n[4:-5]) for n in os.listdir(ddir)
                      if re.fullmatch(r'day-\d+\.html', n))
        if len(days) > 1:
            return max(2, max(b - a for a, b in zip(days, days[1:])) + 1)
    return 2


def fetch_funnels():
    d7, d8, d14, d30 = iso_days_ago(7), iso_days_ago(8), iso_days_ago(14), iso_days_ago(30)
    out = {}

    # Calculator funnel per site (30d): started → email captured → completed → premium → paid
    for label, src in [('cw', 'cw'), ('kd', 'ketodial')]:
        base = f'source=eq.{src}&created_at=gte.{d30}&{CALC_TEST_FILTER}'
        started = supa_count('calculator_sessions_v2', base)
        email = supa_count('calculator_sessions_v2', f'{base}&email=not.is.null')
        # step 3 is the final form step (the dead completed_at column was
        # dropped 2026-08-01; free_results_viewed_at now marks results views)
        completed = supa_count('calculator_sessions_v2', f'{base}&step_completed=gte.3')
        premium = supa_count('calculator_sessions_v2', f'{base}&is_premium=eq.true')
        paid = supa_count('calculator_sessions_v2', f'{base}&amount_paid_cents=gt.0')
        wk = supa_count('calculator_sessions_v2', f'source=eq.{src}&created_at=gte.{d7}&{CALC_TEST_FILTER}')
        wk_prev = supa_count('calculator_sessions_v2',
                             f'source=eq.{src}&created_at=gte.{d14}&created_at=lt.{d8}&{CALC_TEST_FILTER}')
        # These are NOT sequential stages and must never be drawn as a funnel.
        # Email is captured at step 1 (mandatory since 2026-06-29), so "email
        # captured" routinely exceeds "reached step 3" — the old rendering
        # produced 120 → 148 = 123%, a transition that cannot happen. They are
        # states a session can be in, each shown against sessions started.
        out[f'calculator_{label}'] = {
            'window': 'last 30 days',
            'sequential': False,
            'denominator': started,
            'note': ('Parallel states, not funnel stages: email is captured at step 1, '
                     'so it is not downstream of step 3. Each share is of sessions started.'),
            'stages': [
                {'name': 'Sessions started', 'count': started},
                {'name': 'Reached step 3', 'count': completed},
                {'name': 'Email captured', 'count': email},
                {'name': 'Premium unlocked', 'count': premium},
                {'name': 'Paid', 'count': paid},
            ],
            'week': {'current': wk, 'previous': wk_prev, 'change_pct': pct_change(wk, wk_prev)},
        }

    # Drip funnels, one per site (CW 30-day Carnivore Starter, KD 30-day Keto Starter)
    for site in ['cw', 'kd', 'pd']:
        s = f'site=eq.{site}&{SUBSCRIBER_TEST_FILTER}'
        last_sent = supa_fetch('drip_subscribers', select='last_sent_at',
                               filters=f'{s}&unsubscribed=eq.false&completed=eq.false&last_sent_at=not.is.null',
                               order='last_sent_at.desc', limit=1)
        out[f'drip_{site}'] = {
            'total': supa_count('drip_subscribers', s),
            'active': supa_count('drip_subscribers', f'{s}&unsubscribed=eq.false&completed=eq.false'),
            'completed': supa_count('drip_subscribers', f'{s}&completed=eq.true'),
            'unsubscribed': supa_count('drip_subscribers', f'{s}&unsubscribed=eq.true'),
            'new_7d': supa_count('drip_subscribers', f'{s}&subscribed_at=gte.{d7}'),
            'last_send': last_sent[0]['last_sent_at'] if last_sent else None,
        }
        # WHY a drip is silent: newest 'blocked' event in the last 3 days
        # (send_drip.py log_block). Empty list = no known block.
        # 'Z', not isoformat()'s '+00:00': an unencoded '+' in a query string
        # is read as a space and PostgREST 400s the whole funnels fetch.
        since = (datetime.now(timezone.utc) - timedelta(days=3)).strftime('%Y-%m-%dT%H:%M:%SZ')
        blk = supa_fetch('drip_events', select='subject,created_at',
                         filters=f"site=eq.{site}&event_type=eq.blocked&created_at=gte.{since}",
                         order='created_at.desc', limit=1)
        out[f'drip_{site}']['blocked_reason'] = blk[0]['subject'] if blk else None
        try:
            ls = out[f'drip_{site}']['last_send']
            out[f'drip_{site}']['stalled_days'] = round(
                (datetime.now(timezone.utc)
                 - datetime.fromisoformat(ls.replace('Z', '+00:00'))).total_seconds() / 86400, 1
            ) if ls else None
        except Exception:
            out[f'drip_{site}']['stalled_days'] = None
        out[f'drip_{site}']['stall_limit_days'] = drip_stall_limit_days(
            site, out[f'drip_{site}']['active'])

    # Newsletter per site
    for site in ['cw', 'kd', 'pd']:
        ns = f'site=eq.{site}&{SUBSCRIBER_TEST_FILTER}'
        out[f'newsletter_{site}'] = {
            'active': supa_count('newsletter_subscribers', f'{ns}&unsubscribed_at=is.null'),
            'new_7d': supa_count('newsletter_subscribers', f'{ns}&created_at=gte.{d7}'),
            'new_prev_7d': supa_count('newsletter_subscribers',
                                      f'{ns}&created_at=gte.{d14}&created_at=lt.{d8}'),
            'unsub_7d': supa_count('newsletter_subscribers',
                                   f'{ns}&unsubscribed_at=gte.{d7}'),
        }

    # Coach (KD Coach app + waitlist)
    # Test/internal signups land in these tables too — filter them out or the
    # waitlist reads as real demand that nobody actually signed up for.
    tf = SUBSCRIBER_TEST_FILTER
    out['coach'] = {
        'waitlist_total': supa_count('coach_waitlist', tf),
        'waitlist_7d': supa_count('coach_waitlist', f'created_at=gte.{d7}&{tf}'),
        'members_active': supa_count('coach_members', f'status=eq.active&{tf}'),
        'members_total': supa_count('coach_members', tf),
    }
    return out


AGE_BUCKETS = [(0, 24, '18–24'), (25, 34, '25–34'), (35, 44, '35–44'),
               (45, 54, '45–54'), (55, 64, '55–64'), (65, 200, '65+')]


def _bucketize(rows, field):
    counts = {}
    for r in rows:
        v = r.get(field)
        v = str(v).strip().lower() if v not in (None, '') else '(not given)'
        counts[v] = counts.get(v, 0) + 1
    total = sum(counts.values()) or 1
    return [{'value': k, 'count': c, 'pct': round(c * 100 / total, 1)}
            for k, c in sorted(counts.items(), key=lambda x: -x[1])]


def fetch_demographics():
    """Per-calculator demographics from calculator_sessions_v2, last 90 days."""
    d90 = iso_days_ago(90)
    out = {}
    for label, src in [('cw', 'cw'), ('kd', 'ketodial')]:
        rows = supa_fetch(
            'calculator_sessions_v2',
            select='sex,age,goal,diet_type,device_type,email,created_at',
            filters=f'source=eq.{src}&created_at=gte.{d90}',
            order='created_at.desc', limit=1000)
        rows = [r for r in rows if not is_test_email(r.get('email'))]
        n = len(rows)
        ages = {}
        known_age = 0
        over45 = 0
        for r in rows:
            try:
                a = int(r.get('age'))
            except (TypeError, ValueError):
                continue
            known_age += 1
            if a >= 45:
                over45 += 1
            for lo, hi, name in AGE_BUCKETS:
                if lo <= a <= hi:
                    ages[name] = ages.get(name, 0) + 1
                    break
        email_captured = sum(1 for r in rows if r.get('email'))
        out[label] = {
            'window': 'last 90 days', 'sessions': n,
            'age_buckets': [{'value': name, 'count': ages.get(name, 0),
                             'pct': round(ages.get(name, 0) * 100 / known_age, 1) if known_age else 0}
                            for _, _, name in AGE_BUCKETS],
            'share_45_plus': round(over45 * 100 / known_age, 1) if known_age else None,
            'sex': _bucketize(rows, 'sex'),
            'goal': _bucketize(rows, 'goal'),
            'diet_type': _bucketize(rows, 'diet_type'),
            'device': _bucketize(rows, 'device_type'),
            'email_capture_pct': round(email_captured * 100 / n, 1) if n else None,
        }
    return out



def _supa_paged(table, select, filters, order):
    rows, offset = [], 0
    while True:
        batch = supa_fetch(table, select=select, filters=f'{filters}&offset={offset}',
                           order=order, limit=1000)
        rows.extend(batch or [])
        if not batch or len(batch) < 1000 or offset > 20000:
            return rows
        offset += 1000


def fetch_voice():
    """Raw rows for X.build_voice: calculator answers and drip check-in answers, 70 days.

    70 days covers the 8 weekly bars and two full 30-day windows. Test addresses are
    removed here with the same is_test_email() the demographics card uses; check-in
    answers are dropped when their linked subscriber is a test address. Anonymous
    check-in answers (no subscriber) cannot be screened and are kept.
    """
    d70 = iso_days_ago(70)
    calc = []
    for label, src in (('cw', 'cw'), ('kd', 'ketodial')):
        for r in _supa_paged('calculator_sessions_v2',
                             'created_at,step_completed,sex,age,goal,diet_type,email,'
                             'weight_value,weight_unit,goal_weight_lb',
                             f'source=eq.{src}&created_at=gte.{d70}', 'created_at.asc'):
            if not is_test_email(r.get('email')):
                r.pop('email', None)
                r['site'] = label
                calc.append(r)
    surveys = _supa_paged('drip_survey_responses',
                          'id,site,day,question_id,option_id,subscriber_id,fingerprint,'
                          'submitted_at,answered_via',
                          f'submitted_at=gte.{d70}', 'submitted_at.asc')
    sub_ids = sorted({r['subscriber_id'] for r in surveys if r.get('subscriber_id')})
    test_subs = set()
    for i in range(0, len(sub_ids), 100):
        chunk = ','.join(sub_ids[i:i + 100])
        for sr in supa_fetch('drip_subscribers', select='id,email',
                             filters=f'id=in.({chunk})', limit=100):
            if is_test_email(sr.get('email')):
                test_subs.add(sr['id'])
    hidden = sum(1 for r in surveys if r.get('subscriber_id') in test_subs)
    surveys = [r for r in surveys if r.get('subscriber_id') not in test_subs]
    views = _supa_paged('drip_survey_views', 'site,fingerprint,created_at',
                        f'created_at=gte.{d70}', 'created_at.asc')
    questions = supa_fetch('drip_survey_questions',
                           select='id,site,day,question_key,question_text,active', limit=1000)
    options = supa_fetch('drip_survey_options', select='id,question_id,option_text,display_order',
                         limit=5000)
    out = X.build_voice(calc, surveys, views, questions, options, TODAY)
    out['hidden_test_answers'] = hidden
    return out


def fetch_feedback():
    """Counts computed in Python (not supa_count) so test entries can be excluded."""
    rows = supa_fetch('content_feedback',
                      select='request_text,email,submitted_at,status',
                      order='submitted_at.desc', limit=200)
    real = [r for r in rows if not is_test_feedback(r)]
    hidden = len(rows) - len(real)
    d7, d30 = iso_days_ago(7), iso_days_ago(30)
    return {
        'total': len(real),
        'new_7d': sum(1 for r in real if (r.get('submitted_at') or '') >= d7),
        'new_30d': sum(1 for r in real if (r.get('submitted_at') or '') >= d30),
        'unreviewed': sum(1 for r in real if r.get('status') == 'new'),
        'hidden_test': hidden,
        'recent': [{'text': (r.get('request_text') or '')[:280],
                    'email': r.get('email') or '(anonymous)',
                    'date': (r.get('submitted_at') or '')[:16],
                    'status': r.get('status')} for r in real[:20]],
    }


def fetch_mail():
    """Inbound mail: Resend receiving API (authoritative, has sender) with
    drip_events email.received as fallback. api.resend.com blocks urllib (CF 1010),
    so this uses `requests`."""
    out = {'inbound': [], 'source': None}
    resend_key = (SECRETS.get('resend') or {}).get('key', '')
    if resend_key:
        try:
            import requests
            resp = requests.get('https://api.resend.com/emails/receiving',
                                headers={'Authorization': f'Bearer {resend_key}'},
                                params={'limit': 25}, timeout=20)
            resp.raise_for_status()
            items = resp.json().get('data', [])
            out['inbound'] = [{
                'id': i.get('id') or mail_id(i.get('created_at'), i.get('from'),
                                            i.get('subject')),
                'from': i.get('from'), 'to': ', '.join(i.get('to') or []),
                'subject': i.get('subject'), 'date': (i.get('created_at') or '')[:16],
            } for i in items]
            out['source'] = 'resend_api'
        except Exception as e:
            out['resend_error'] = str(e)[:200]
    if not out['inbound']:
        rows = supa_fetch('drip_events', select='email,subject,created_at,metadata',
                          filters='event_type=eq.email.received',
                          order='created_at.desc', limit=25)
        out['inbound'] = [{'id': mail_id(r.get('created_at'),
                                         (r.get('metadata') or {}).get('from'),
                                         r.get('subject')),
                           'from': (r.get('metadata') or {}).get('from', '(unknown sender)'),
                           'to': r.get('email'), 'subject': r.get('subject'),
                           'date': (r.get('created_at') or '')[:16]} for r in rows]
        out['source'] = out['source'] or 'drip_events'
    def is_report(m):
        blob = f"{m.get('from', '')} {m.get('to', '')} {m.get('subject', '')}".lower()
        return ('dmarc' in blob or 'report domain' in blob or 'postmaster' in blob
                or 'mailer-daemon' in blob)

    def is_internal(m):
        frm = (m.get('from') or '').lower()
        return (is_test_email(m.get('from')) or is_test_email(m.get('to'))
                or any(a in frm for a in OWN_SENDER_MARKERS))

    out['human'] = [m for m in out['inbound'] if not is_report(m) and not is_internal(m)]
    out['internal'] = [m for m in out['inbound'] if not is_report(m) and is_internal(m)]
    out['reports'] = [m for m in out['inbound'] if is_report(m)]
    d7 = iso_days_ago(7)
    out['inbound_7d'] = supa_count('drip_events', f'event_type=eq.email.received&created_at=gte.{d7}')
    out['human_7d'] = sum(1 for m in out['human'] if (m.get('date') or '') >= d7)
    # Executive-level signal: counts and a coarse category from the SUBJECT LINE
    # only. No sender address and no message body leaves this dict, so the
    # summary can sit above the fold and can be handed to the model digest,
    # while the addressed table stays in the forensic drill-down.
    CATEGORY_HINTS = (
        ('report issue', ('wrong', 'error', 'mistake', 'not match', 'issue', 'problem',
                          'broken', 'missing', 'refund')),
        ('product question', ('question', 'how do', 'how to', 'can i', 'does it', '?')),
        ('positive feedback', ('thank', 'thanks', 'love', 'great', 'awesome', 'helped')),
    )

    def categorise(m):
        subj = (m.get('subject') or '').lower()
        for name, hints in CATEGORY_HINTS:
            if any(h in subj for h in hints):
                return name
        return 'support'

    cats = {}
    for m in out['human']:
        if (m.get('date') or '') >= d7:
            c = categorise(m)
            cats[c] = cats.get(c, 0) + 1
    out['signal_7d'] = {'replies': out['human_7d'], 'categories': cats,
                        'basis': 'category inferred from subject line only; '
                                 'no address or message body is summarised here'}
    return out


# ---------------------------------------------------------------------------
# EMAIL METRICS
# ---------------------------------------------------------------------------
# Rewritten 2026-09-13. The old version divided by the local 'sent' event and
# counted raw engagement events as if they were rates, which produced figures
# that could not be true: CW 7d showed 339 delivered / 215 sent = 158% delivery.
#
# Why 'sent' was wrong: only send_drip.py writes a local 'sent' row, while the
# Resend webhook writes 'delivered' for EVERY send path (newsletter, worker
# transactional, coach). Over 30 days local 'sent' was 1,184 against Resend's
# real 1,622, a 27% undercount, so it can never be a valid denominator.
#
# What replaces it: ATTEMPTS = delivered + bounced, counted over distinct
# resend_id. Both come from the webhook, so both cover every send path.
# Verified against Resend's native metrics API on 2026-09-13: attempts
# reproduced Resend's `sent` EXACTLY at both 7d (459) and 30d (1,622), as did
# delivered, bounced, complained, unique opens and unique clicks.
#
# 'Attempts' is deliberately NOT relabelled 'Sent' in the UI. It is a resolved
# count of messages Resend reached a verdict on, not the number the API
# accepted, and those differ while a message is still in flight.
#
# Denominators, and why they differ:
#   delivery rate   = delivered / attempts   (share of attempts that landed)
#   bounce rate     = bounced   / attempts   (share of attempts that failed)
#   complaint rate  = complained / delivered (industry convention, matching
#                     Google Postmaster and SES: only a message that actually
#                     landed can be reported as spam, so bounces must not
#                     dilute the denominator)
#   unique open rate  = distinct resend_id with an 'opened'  event / delivered
#   unique click rate = distinct resend_id with a 'clicked' event / delivered
#
# Opens and clicks MUST be de-duplicated by resend_id. One reader opening one
# message four times is one opened message, not four. Raw event totals are
# still exposed as opened_events / clicked_events for curiosity, but they are
# never used as a rate.
FIXTURE_EXCLUDED_NOTE = 'fixture/test addresses excluded (scripts/subscriber_hygiene.py)'


def _load_fixture_filter():
    """Reuse the project's single fixture rule. Never define a second list here.

    subscriber_hygiene.is_undeliverable_fixture is the same function the live
    send paths use to refuse a test address, so the dashboard cohort and the
    mailable cohort can never drift apart. If the import fails the dashboard
    still renders, but it says so rather than quietly reporting contaminated
    numbers.
    """
    try:
        scripts_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scripts')
        if scripts_dir not in sys.path:
            sys.path.insert(0, scripts_dir)
        from subscriber_hygiene import is_undeliverable_fixture
        return is_undeliverable_fixture, True
    except Exception as e:
        print(f'  [email-metrics] WARNING: fixture filter unavailable ({e}); '
              f'metrics will include test traffic')
        return (lambda _e: False), False


def _fetch_events(start_iso, end_iso=None):
    """Every drip_events row in a window, paged. select is narrow on purpose."""
    rows, offset, page = [], 0, 1000
    while True:
        filters = f'created_at=gte.{start_iso}'
        if end_iso:
            filters += f'&created_at=lt.{end_iso}'
        filters += f'&offset={offset}'
        batch = supa_fetch('drip_events', select='email,event_type,resend_id,site',
                           filters=filters, limit=page)
        if not batch:
            break
        rows.extend(batch)
        if len(batch) < page:
            break
        offset += page
        if offset > 50000:   # runaway guard
            break
    return rows


def compute_email_metrics(rows, is_fixture):
    """Per-site production email metrics from raw drip_events rows.

    The fixture filter is applied ONCE, to the whole cohort, before anything is
    counted. Dropping fixture bounces while leaving their delivered and opened
    events in the denominators would flatter every rate on the page.
    """
    out = {}
    for site in ('cw', 'kd', 'pd'):
        site_rows = [r for r in rows if r.get('site') == site]
        prod = [r for r in site_rows if not is_fixture(r.get('email'))]

        def uniq(event):
            return len({r['resend_id'] for r in prod
                        if r.get('event_type') == event and r.get('resend_id')})

        delivered = uniq('delivered')
        bounced = uniq('bounced')
        complained = uniq('complained')
        attempts = delivered + bounced
        opened_msgs = uniq('opened')
        clicked_msgs = uniq('clicked')

        def pct(n, d):
            return round(n * 100 / d, 2) if d else None

        out[site] = {
            'attempts': attempts,
            'delivered': delivered,
            'bounced': bounced,
            'complained': complained,
            'unique_opened_messages': opened_msgs,
            'unique_clicked_messages': clicked_msgs,
            # Raw totals, kept visible but never used as a rate.
            'opened_events': sum(1 for r in prod if r.get('event_type') == 'opened'),
            'clicked_events': sum(1 for r in prod if r.get('event_type') == 'clicked'),
            'fixture_events_excluded': len(site_rows) - len(prod),
            'delivery_rate_pct': pct(delivered, attempts),
            'bounce_rate_pct': pct(bounced, attempts),
            'complaint_rate_pct': pct(complained, delivered),
            'unique_open_rate_pct': pct(opened_msgs, delivered),
            'unique_click_rate_pct': pct(clicked_msgs, delivered),
        }
    return out


REPEAT_BOUNCE_MIN = 3          # bounced messages in 14 days, with none delivered
REPEAT_BOUNCE_DOMAIN_ALERT = 2  # readers on one domain before it is a pattern


def compute_repeat_bouncers(rows, is_fixture):
    """Readers whose mail bounced 3+ times in the window and never arrived.

    Brew, 2026-12-11 (Deck 8a8de32b): one Optus reader's drip mail bounced
    every time; drop that reader, but track it in case more readers hit it.
    Two or more such readers on one domain points at the template, not the
    reader. Reports counts and domains only, never addresses.
    """
    out = {}
    for site in ('cw', 'kd', 'pd'):
        per = {}
        for r in rows:
            em = (r.get('email') or '').strip().lower()
            if r.get('site') != site or not em or is_fixture(em) or not r.get('resend_id'):
                continue
            ev = r.get('event_type')
            if ev in ('bounced', 'delivered'):
                per.setdefault(em, {'bounced': set(), 'delivered': set()})[ev].add(r['resend_id'])
        domains = {}
        for em, s in per.items():
            if len(s['bounced']) >= REPEAT_BOUNCE_MIN and not s['delivered']:
                dom = em.rsplit('@', 1)[-1]
                domains[dom] = domains.get(dom, 0) + 1
        out[site] = {'readers': sum(domains.values()), 'domains': domains}
    return out


def fetch_email_engagement():
    d7, d8, d14 = iso_days_ago(7), iso_days_ago(8), iso_days_ago(14)
    is_fixture, fixture_ok = _load_fixture_filter()

    cur = compute_email_metrics(_fetch_events(d7), is_fixture)
    prev = compute_email_metrics(_fetch_events(d14, d8), is_fixture)
    repeat = compute_repeat_bouncers(_fetch_events(d14), is_fixture)

    out = {'fixture_filter_active': fixture_ok, 'fixture_note': FIXTURE_EXCLUDED_NOTE}
    for site in ('cw', 'kd', 'pd'):
        s = dict(cur[site])
        s['previous_7d'] = prev[site]
        s['repeat_bouncers'] = repeat[site]
        out[site] = s
    return out


def fetch_revenue():
    stripe_key = (SECRETS.get('stripe') or {}).get('secret_key_live', '')
    if not stripe_key:
        return {'configured': False}
    now_ts = int(time.time())
    charges = http_json(
        f'https://api.stripe.com/v1/charges?limit=100&created[gte]={now_ts - 30 * 86400}',
        headers={'Authorization': f'Bearer {stripe_key}'}).get('data', [])
    ok = [c for c in charges if c.get('status') == 'succeeded']
    month_start = datetime(TODAY.year, TODAY.month, 1, tzinfo=timezone.utc).timestamp()

    def window(cs):
        gross = sum(c['amount'] for c in cs) / 100
        refunds = sum(c.get('amount_refunded', 0) for c in cs) / 100
        return {'gross': round(gross, 2), 'refunds': round(refunds, 2),
                'net': round(gross - refunds, 2), 'charges': len(cs)}

    mtd = [c for c in ok if c['created'] >= month_start]
    days_elapsed = TODAY.day
    days_in_month = (date(TODAY.year + (TODAY.month == 12), (TODAY.month % 12) + 1, 1)
                     - date(TODAY.year, TODAY.month, 1)).days
    mtd_net = window(mtd)['net']
    pace = round(mtd_net / days_elapsed * days_in_month, 2) if days_elapsed else 0

    # Attribute charges to products via their Checkout Session metadata. Charge
    # descriptions are empty for Checkout payments, which is how a KD protocol
    # sale (2026-07-31, $10.99) sat invisible in every report (bead d0r2):
    # assessment_session_id = CW calculator report, items / kd_ session token =
    # KD protocol, shop_product = shop item.
    pi_label = {}
    recovery_pis = set()
    try:
        sessions = http_json(
            f'https://api.stripe.com/v1/checkout/sessions?limit=100&created[gte]={now_ts - 30 * 86400}',
            headers={'Authorization': f'Bearer {stripe_key}'}).get('data', [])
        for s in sessions:
            md = s.get('metadata') or {}
            surl = s.get('success_url') or ''
            # PD plans share the CW checkout (same assessment_session_id metadata);
            # only the return URL says PescoDial.
            if md.get('assessment_session_id') and ('pescodial' in surl
                                                    or '/calculator/?payment=' in surl):
                label = 'PD 7-day plan'
            elif md.get('assessment_session_id'):
                # 2026-09-27: a report bought from the abandoned-checkout recovery
                # email is its own revenue line, not part of the organic report sales.
                if md.get('acquisition_source') == X.RECOVERY_CAMPAIGN:
                    label = 'CW calculator report (abandon recovery)'
                    if s.get('payment_intent'):
                        recovery_pis.add(s['payment_intent'])
                else:
                    label = 'CW calculator report'
            elif md.get('items') or str(md.get('session_token', '')).startswith('kd_'):
                label = f"KD {md.get('items') or 'protocol'}"
            elif md.get('app') in MLS_APPS:
                label = f"MLS {MLS_APPS[md['app']]}"
            elif md.get('shop_product'):
                label = f"{(md.get('site') or 'cw').upper()} shop: {md['shop_product']}"
            else:
                label = None
            if s.get('payment_intent') and label:
                pi_label[s['payment_intent']] = label
    except Exception as e:
        print(f'  (checkout-session attribution unavailable: {e})')

    def charge_label(c):
        return pi_label.get(c.get('payment_intent')) or (c.get('description') or c['id'])[:60]

    by_product = {}
    for c in ok:
        lbl = pi_label.get(c.get('payment_intent')) or c.get('description') or 'unattributed'
        by_product[lbl] = round(by_product.get(lbl, 0) + (c['amount'] - c.get('amount_refunded', 0)) / 100, 2)

    today_start = datetime(TODAY.year, TODAY.month, TODAY.day, tzinfo=timezone.utc).timestamp()
    # Comparable windows, both complete: the 7 days ending last midnight against
    # the 7 before those, and yesterday against the day before. Computed from the
    # same 30-day charge list, so no extra API call and no estimation.
    return {
        'configured': True,
        'yesterday': window([c for c in ok
                             if today_start - 86400 <= c['created'] < today_start]),
        'day_before': window([c for c in ok
                              if today_start - 2 * 86400 <= c['created'] < today_start - 86400]),
        'last_7d': window([c for c in ok if c['created'] >= now_ts - 7 * 86400]),
        'prev_7d': window([c for c in ok if now_ts - 14 * 86400 <= c['created']
                           < now_ts - 7 * 86400]),
        'last_30d': window(ok),
        'recovery_30d': window([c for c in ok if c.get('payment_intent') in recovery_pis]),
        'mtd': window(mtd),
        'days_left_in_month': days_in_month - days_elapsed,
        'month_pace': pace,
        'target': NET_TARGET_MONTHLY,
        'by_product_30d': by_product,
        'mls_7d': window([c for c in ok if c['created'] >= now_ts - 7 * 86400
                          and str(pi_label.get(c.get('payment_intent'), '')).startswith('MLS ')]),
        'mls_30d': window([c for c in ok if str(pi_label.get(c.get('payment_intent'), '')).startswith('MLS ')]),
        'recent': [{'desc': charge_label(c),
                    'amount': round(c['amount'] / 100, 2),
                    'date': datetime.fromtimestamp(c['created']).strftime('%Y-%m-%d'),
                    'refunded': bool(c.get('refunded'))} for c in ok[:10]],
    }


def _env_value(name):
    if os.environ.get(name):
        return os.environ[name]
    for path in (os.path.join(PROJECT_ROOT, '.env'), os.path.join(SCRIPT_DIR, '.env')):
        try:
            for line in open(path):
                if line.startswith(name + '='):
                    return line.split('=', 1)[1].strip().strip('"\'')
        except OSError:
            pass
    return ''


def fetch_mls_cost():
    """My Little Shadow API spend, priced here from the site's daily raw usage
    (Claude tokens, voice characters, transcription). An estimate from list prices."""
    key = _env_value('MLS_USAGE_KEY')
    if not key:
        return {'configured': False}
    days = http_json(MLS_USAGE_URL, headers={'x-usage-key': key, 'User-Agent': 'command-center'}).get('days') or {}
    today_start = TODAY.isoformat()

    def cost(rows):
        return round(sum(v * MLS_PRICES.get(k, 0) for r in rows for k, v in r.items()), 2)

    last7 = [r for d, r in days.items() if d >= (TODAY - timedelta(days=7)).isoformat() and d < today_start]
    prev7 = [r for d, r in days.items() if (TODAY - timedelta(days=14)).isoformat() <= d
             < (TODAY - timedelta(days=7)).isoformat()]
    return {'configured': True, 'cost_7d': cost(last7), 'cost_prev_7d': cost(prev7),
            'claude_calls_7d': int(sum(r.get('claude_calls', 0) for r in last7)),
            'voice_calls_7d': int(sum(r.get('tts_calls', 0) + r.get('stt_calls', 0) for r in last7)),
            'days_logged': len(days), 'since': min(days) if days else None}


# ── Insights (rule-based; always runs) ───────────────────────────────

def fetch_etsy():
    """Read the local Etsy daily-snapshot log (reports/etsy-snapshots/snapshots.jsonl,
    written by the etsy-daily-snapshot task). Intentionally NO live Etsy call — reading
    the file avoids sharing/rotating the Etsy OAuth token with the snapshot task."""
    path = os.path.join(PROJECT_ROOT, 'reports', 'etsy-snapshots', 'snapshots.jsonl')
    if not os.path.exists(path):
        return {'absent': True}
    snaps = []
    try:
        with open(path) as f:
            for line in f:
                line = line.strip()
                if line:
                    snaps.append(json.loads(line))
    except Exception as ex:
        return {'error': str(ex)}
    if not snaps:
        return {'absent': True}
    latest = snaps[-1]
    lt = latest.get('ts', 0)
    older = [s for s in snaps[:-1] if lt - s.get('ts', 0) >= 6 * 86400]
    prior = older[-1] if older else (snaps[0] if len(snaps) > 1 else None)
    shop = latest.get('shop', {})
    listings = latest.get('listings', [])

    def delta(key):
        if not prior:
            return None
        pv, cv = prior.get('shop', {}).get(key), shop.get(key)
        return (cv - pv) if (pv is not None and cv is not None) else None

    # Day-over-day: latest snapshot vs the one before it (snapshots are daily).
    prev = snaps[-2] if len(snaps) > 1 else None
    yesterday = None
    if prev:
        pv = sum(l.get('views', 0) for l in prev.get('listings', []))
        cv = sum(l.get('views', 0) for l in listings)
        ps = prev.get('shop', {}).get('sales_lifetime')
        cs = shop.get('sales_lifetime')
        yesterday = {'since': prev.get('date'), 'views_delta': cv - pv,
                     'sales_delta': (cs - ps) if (ps is not None and cs is not None) else None}

    ranked = sorted(listings, key=lambda l: (l.get('units_90d', 0), l.get('views', 0)), reverse=True)
    top = [{'title': l.get('title', '')[:40], 'units': l.get('units_90d', 0),
            'views': l.get('views', 0),
            'proxy': (l.get('units_90d', 0) / l['views'] * 100) if l.get('views') else 0}
           for l in ranked[:6]]
    return {
        'date': latest.get('date'),
        'reviews': shop.get('reviews'), 'review_avg': shop.get('review_avg'),
        'sales_lifetime': shop.get('sales_lifetime'), 'active_listings': shop.get('active_listings'),
        'total_views': sum(l.get('views', 0) for l in listings),
        'reviews_delta': delta('reviews'), 'sales_delta': delta('sales_lifetime'),
        'snapshots': len(snaps), 'baseline_date': (prior or latest).get('date'),
        'yesterday': yesterday,
        'top': top,
    }


GITHUB_REPO = 'MikeBrew123/carnivore-weekly'
# workflow file -> (label, max age in days before it counts as stale; None = event-driven)
HEALTH_WORKFLOWS = {
    'daily-publish.yml': ('Daily publish', 2),
    'weekly-update.yml': ('Weekly update + newsletter', 8),
    'dashboard-update.yml': ('Dashboard report', 2),
    'deploy.yml': ('Site deploy', None),
}


def fetch_automation_health():
    """Latest completed run per key GitHub workflow. The repo is public so
    unauthenticated API calls work in CI; GITHUB_TOKEN is used when present.
    Catches the silent-failure class (poster stops, publish stalls) that has
    bitten before without any visible alarm."""
    headers = {'Accept': 'application/vnd.github+json', 'User-Agent': 'command-center'}
    tok = os.environ.get('GITHUB_TOKEN', '')
    if tok:
        headers['Authorization'] = f'Bearer {tok}'
    out = {'workflows': []}
    for wf, (label, max_age) in HEALTH_WORKFLOWS.items():
        try:
            # Unfiltered and sorted here, not ?status=completed&per_page=1: on
            # 2026-09-16 03:40 the filtered query returned the 09-04 run while
            # 09-05..09-15 had all succeeded, raising a false 12-day stall.
            runs = http_json(
                f'https://api.github.com/repos/{GITHUB_REPO}/actions/workflows/{wf}/runs'
                f'?per_page=20', headers=headers).get('workflow_runs', [])
            runs = sorted((x for x in runs if x.get('status') == 'completed'),
                          key=lambda x: x.get('run_started_at') or x.get('updated_at') or '',
                          reverse=True)
            if not runs:
                out['workflows'].append({'label': label, 'state': 'never-ran'})
                continue
            r = runs[0]
            ran = (r.get('run_started_at') or r.get('updated_at') or '')
            days = (TODAY - date.fromisoformat(ran[:10])).days if ran else None
            state = r.get('conclusion') or 'unknown'
            if state == 'success' and max_age is not None and days is not None and days > max_age:
                state = 'stale'
            out['workflows'].append({'label': label, 'state': state,
                                     'ran': ran[:16].replace('T', ' '), 'days_ago': days})
        except Exception as e:
            out['workflows'].append({'label': label, 'state': 'api-error', 'error': str(e)[:80]})
    return out


def fetch_queues():
    """Content queue depths from repo files — a drained queue is the classic
    silent failure here (a queue once sat at 0 for days unnoticed)."""
    out = {}
    try:
        with open(os.path.join(PROJECT_ROOT, 'data', 'blog_posts.json')) as fh:
            bp = json.load(fh)
        posts = bp.get('blog_posts', bp) if isinstance(bp, dict) else bp
        cutoff = iso_days_ago(28)[:10]
        for site in ('cw', 'kd', 'pd'):
            sp = [p for p in posts if p.get('site', 'cw') == site]
            pub = sorted(p.get('publish_date', '') for p in sp
                         if (p.get('status') == 'published' or p.get('published'))
                         and p.get('publish_date', '') <= TODAY.isoformat())
            ready = sum(1 for p in sp if p.get('status') == 'ready')
            # Runway only means something if we know the cadence. Measure it from
            # the last 28 days of actual publications; if nothing published in
            # that window, report the count and say the cadence is unknown.
            recent = [d for d in pub if d >= cutoff]
            per_day = len(recent) / 28 if recent else 0
            out[site] = {'ready': ready,
                         'last_published': pub[-1] if pub else None,
                         'published_28d': len(recent),
                         'cadence_per_week': round(per_day * 7, 1) if per_day else None,
                         'runway_days': int(ready / per_day) if per_day else None}
    except Exception as e:
        out['error'] = str(e)[:200]
    return out


def fetch_yesterday():
    """Small counts that genuinely change day to day, unlike the week-over-week
    blocks — these keep the daily email different every morning."""
    y, t = iso_days_ago(1), TODAY.isoformat()
    day = f'created_at=gte.{y}&created_at=lt.{t}'
    out = {'date': y}
    for label, src in [('cw', 'cw'), ('kd', 'ketodial')]:
        base = f'source=eq.{src}&{day}&{CALC_TEST_FILTER}'
        out[f'calc_sessions_{label}'] = supa_count('calculator_sessions_v2', base)
        out[f'calc_emails_{label}'] = supa_count('calculator_sessions_v2',
                                                 f'{base}&email=not.is.null')
    for site in ('cw', 'kd', 'pd'):
        s = f'site=eq.{site}&{SUBSCRIBER_TEST_FILTER}'
        out[f'newsletter_signups_{site}'] = supa_count('newsletter_subscribers', f'{s}&{day}')
        out[f'drip_signups_{site}'] = supa_count(
            'drip_subscribers', f'{s}&subscribed_at=gte.{y}&subscribed_at=lt.{t}')
    return out


def load_open_decisions():
    """dashboard/open-decisions.json — decisions waiting on Brew. Sessions add
    {title, opened} when one is raised and delete it when decided; the email
    nudges once a week (Monday) with the oldest."""
    try:
        with open(os.path.join(SCRIPT_DIR, 'open-decisions.json')) as fh:
            decisions = json.load(fh).get('decisions', [])
    except Exception:
        return {'decisions': [], 'oldest': None}
    for item in decisions:
        try:
            item['age_days'] = (TODAY - date.fromisoformat(item['opened'])).days
        except Exception:
            item['age_days'] = None
    aged = [i for i in decisions if i.get('age_days') is not None]
    oldest = max(aged, key=lambda i: i['age_days']) if aged else None
    return {'decisions': decisions, 'oldest': oldest}


def load_experiments():
    """dashboard/experiments.json — what is currently being measured.

    Deliberately tiny and declarative. Prose in decisions.md cannot say which
    GA4 event is the denominator, so that pair is declared here; everything
    else about the change already lives in the project log and is picked up by
    parse_timeline(). Delete an entry when the experiment concludes.
    """
    try:
        with open(os.path.join(SCRIPT_DIR, 'experiments.json')) as fh:
            return json.load(fh).get('experiments', [])
    except Exception:
        return []


def _wow(block, key='sessions'):
    w = (block or {}).get('week', {}).get(key, {})
    return w.get('current', 0), w.get('previous', 0), w.get('change_pct')


def build_insights(d):
    """Deterministic watch-list. Severities: good / info / watch / alert."""
    ins = []

    def add(sev, text):
        ins.append({'severity': sev, 'text': text})

    for site, label in [('cw', 'Carnivore Weekly'), ('kd', 'KetoDial'), ('pd', 'PescoDial')]:
        t = d['traffic'].get(site)
        if not t or t.get('error'):
            add('watch', f'{label} traffic data unavailable this run — GA4 fetch failed.')
            continue

        # Bot-resistant trend read (bead yb7q). Raw GA4 sessions produced both the
        # phantom "checkout surge" and the phantom "43% crash" of Jul 2026 (bot
        # burst + utm session-splitting). Trend numbers exclude flagged spike
        # days, and a GA4-only drop can no longer escalate past 'watch' unless
        # Google clicks or calculator sessions corroborate it.
        med = t.get('daily_median_28d', 0)
        for sd in t.get('spike_days', []):
            add('watch', f'{label}: {sd["date"]} spiked to {sd["sessions"]} sessions '
                         f'({sd["users"]} users) vs a {med}/day 28d median — matches the '
                         f'direct/desktop crawler burst; excluded from trend numbers below.')

        cur, prev, chg = _wow(t)
        ex = t.get('week_ex_spike') or {}
        use_chg = ex.get('change_pct', chg)
        use_cur = ex.get('current', cur)
        use_prev = ex.get('previous', prev)
        excluded = ex.get('excluded') or []
        suffix = f' (excluding {len(excluded)} spike day(s))' if excluded else ''

        gsc_wk = d['search'].get(site) or {}
        gsc_chg = pct_change(gsc_wk.get('current', {}).get('clicks', 0),
                             gsc_wk.get('previous', {}).get('clicks', 0)) if gsc_wk.get('current') else None
        calc_chg = ((d.get('funnels') or {}).get(f'calculator_{site}') or {}).get('week', {}).get('change_pct')
        corroborated = (gsc_chg is not None and gsc_chg <= -25) or (calc_chg is not None and calc_chg <= -30)

        if use_chg is not None:
            if use_chg <= -30 and corroborated:
                add('alert', f'{label} sessions dropped {abs(use_chg):.0f}% week-over-week '
                             f'({use_prev:.0f} → {use_cur:.0f}){suffix}, corroborated by '
                             f'Google clicks/calculator sessions. Check GSC indexing and recent deploys.')
            elif use_chg <= -30:
                add('watch', f'{label} GA4 sessions down {abs(use_chg):.0f}% WoW '
                             f'({use_prev:.0f} → {use_cur:.0f}){suffix}, but Google clicks and '
                             f'calculator sessions are steady — likely measurement noise, not lost readers.')
            elif use_chg <= -15:
                add('watch', f'{label} sessions down {abs(use_chg):.0f}% vs last week '
                             f'({use_prev:.0f} → {use_cur:.0f}){suffix}.')
            elif use_chg >= 15:
                add('good', f'{label} sessions up {use_chg:.0f}% week-over-week '
                            f'({use_prev:.0f} → {use_cur:.0f}){suffix}.')

    # Calculator sessions are the bot-resistant demand metric (server-side rows,
    # test accounts excluded) — they get their own alert tier.
    for site, label in [('cw', 'CW'), ('kd', 'KD')]:
        wk = ((d.get('funnels') or {}).get(f'calculator_{site}') or {}).get('week') or {}
        c, p, chg = wk.get('current', 0), wk.get('previous', 0), wk.get('change_pct')
        if chg is None or (c + p) < 10:
            continue  # too few sessions for a percentage to mean anything
        if chg <= -40:
            add('alert', f'{label} calculator sessions dropped {abs(chg):.0f}% WoW ({p} → {c}) — '
                         f'this metric is bot-resistant, so treat as a real demand drop.')
        elif chg >= 40:
            add('good', f'{label} calculator sessions up {chg:.0f}% WoW ({p} → {c}).')

    # Where readers actually are. Drives the USD-pricing and affiliate-shipping calls,
    # and separates real audience from crawler traffic inflating the totals.
    for site, label in [('cw', 'Carnivore Weekly'), ('kd', 'KetoDial'), ('pd', 'PescoDial')]:
        t = d['traffic'].get(site)
        if not t or t.get('error'):
            continue
        geo = t.get('geo_90d') or []
        geo_total = sum(g['sessions'] for g in geo)
        if geo_total < 100:
            continue  # too little data over 90d for a country split to mean anything
        ca_pct = sum(g['sessions'] for g in geo if g['country'] == 'Canada') / geo_total * 100
        if ca_pct >= 15:
            add('info', f'{label}: Canada is {ca_pct:.0f}% of sessions over 90d. Affiliate offers '
                        f'that do not ship to Canada (ButcherBox) dead-end that share of readers.')
        for g in geo:
            if g['country'] in ('United States', 'Canada') or g['users'] < 50:
                continue
            share = g['sessions'] / geo_total * 100
            if share >= 10 and g['sessions'] <= g['users'] * 1.1:
                add('watch', f'{label}: {g["country"]} is {share:.0f}% of 90d sessions '
                             f'({g["sessions"]} sessions from {g["users"]} users, about one visit each). '
                             f'That is the crawler signature, not readers, so treat totals as inflated.')

    for site, label in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
        g = d['search'].get(site)
        if not g or g.get('error'):
            continue
        c, p = g['current'], g['previous']
        chg = pct_change(c['clicks'], p['clicks'])
        # Clicks are bot-resistant, so a big drop here is a real alert (window
        # already lags 2 days for GSC's late-arriving data).
        if chg is not None and chg <= -40 and p['clicks'] >= 25:
            add('alert', f'{label} Google clicks down {abs(chg):.0f}% ({p["clicks"]} → {c["clicks"]}) — '
                         f'bot-resistant metric, treat as real. Check GSC indexing and recent deploys.')
        elif chg is not None and chg <= -25:
            add('watch', f'{label} Google clicks down {abs(chg):.0f}% ({p["clicks"]} → {c["clicks"]}).')
        elif chg is not None and chg >= 25:
            add('good', f'{label} Google clicks up {chg:.0f}% ({p["clicks"]} → {c["clicks"]}).')
        if p['position'] and c['position'] - p['position'] >= 2:
            add('watch', f'{label} average Google position slipped from {p["position"]} to {c["position"]}.')

    bing = d['search'].get('bing_cw', {})
    if not bing.get('configured'):
        ga4_b = bing.get('ga4_sessions_7d')
        suffix = (f' Meanwhile GA4 shows {ga4_b} Bing session(s) on CW this week.'
                  if ga4_b is not None else '')
        add('info', 'Bing Webmaster API not connected — no key exists on this machine; Brew must '
                    'generate one (Bing Webmaster Tools → Settings → API access) and save it as '
                    f'bing.api_key in secrets/api-keys.json.{suffix}')
    elif not bing.get('error'):
        b_cur, b_prev = bing.get('clicks_7d', 0), bing.get('clicks_prev_7d', 0)
        chg = pct_change(b_cur, b_prev)
        g_clicks = (d['search'].get('cw') or {}).get('current', {}).get('clicks', 0)
        if g_clicks and b_cur >= g_clicks * 0.8:
            add('info', f'Bing is a real channel for CW: {b_cur} clicks this week vs {g_clicks} '
                        f'from Google. Keep Bing Webmaster sitemaps/indexing healthy — do not '
                        f'optimize for Google alone.')
        if chg is not None and chg <= -30:
            add('watch', f'CW Bing clicks dropped {abs(chg):.0f}% ({b_prev} → {b_cur}).')
        elif chg is not None and chg >= 30 and b_cur >= 20:
            add('good', f'CW Bing clicks up {chg:.0f}% week-over-week ({b_prev} → {b_cur}).')

    f = d.get('funnels', {})
    calc = f.get('calculator_cw', {})
    if calc and not calc.get('error'):
        stages = {s['name']: s['count'] for s in calc['stages']}
        started = stages.get('Sessions started', 0)
        if started:
            cap = stages.get('Email captured', 0) * 100 / started
            if cap < 50:
                add('watch', f'CW calculator email capture is {cap:.0f}% of sessions — '
                             f'below expectations since the mandatory email step (launched Jun 29).')
        wk = calc.get('week', {})
        if wk.get('change_pct') is not None and wk['change_pct'] <= -30:
            add('watch', f'CW calculator sessions fell {abs(wk["change_pct"]):.0f}% this week '
                         f'({wk["previous"]} → {wk["current"]}).')

    for dsite, dlabel in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
        drip = f.get(f'drip_{dsite}', {})
        if drip and not drip.get('error') and drip.get('active', 0) > 0 and drip.get('last_send'):
            try:
                last = datetime.fromisoformat(drip['last_send'].replace('Z', '+00:00'))
                hours = (datetime.now(timezone.utc) - last).total_seconds() / 3600
                limit = 24 * drip_stall_limit_days(dsite, drip['active'])
                if hours > limit:
                    why = drip.get('blocked_reason')
                    add('alert', f'{dlabel} drip pipeline looks stalled — {drip["active"]} active '
                                 f'subscribers but no send in {hours / 24:.1f} days. '
                                 + (f'CAUSE: BLOCKED BY SAFETY CAP, {why} (anti-flood guard, not a double-send guard). '
                                    if why else 'Cause not logged. ')
                                 + f'Check daily-publish.yml / send_drip.py --site {dsite}.')
            except Exception:
                pass

    for site, label in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
        nl = f.get(f'newsletter_{site}', {})
        if nl and not nl.get('error'):
            if nl.get('new_7d', 0) == 0:
                add('watch', f'{label} newsletter gained zero subscribers in the last 7 days.')
            if nl.get('unsub_7d', 0) >= 3:
                add('watch', f'{label} newsletter had {nl["unsub_7d"]} unsubscribes this week.')

    coach = f.get('coach', {})
    if coach and coach.get('waitlist_total', 0) >= 5 and coach.get('members_active', 0) == 0:
        add('alert', f'Coach waitlist has {coach["waitlist_total"]} signups — that hits the 5+ gate. '
                     f'Time to decide on launching the 12-week program.')

    demo = d.get('demographics', {}).get('cw', {})
    if demo and not demo.get('error') and demo.get('share_45_plus') is not None:
        base = CW_DEMO_BASELINE['45_plus_share']
        if abs(demo['share_45_plus'] - base) >= 10:
            add('info', f'CW calculator age mix shifted: {demo["share_45_plus"]:.0f}% are 45+ '
                        f'(baseline {base}%). Content tone may need a look.')

    fb = d.get('feedback', {})
    if fb and not fb.get('error'):
        if fb.get('unreviewed', 0) > 0:
            add('info', f'{fb["unreviewed"]} feedback submission(s) waiting for review.')
        if fb.get('new_7d', 0) > 0:
            add('good', f'{fb["new_7d"]} new feedback submission(s) this week — readers are talking.')

    mail = d.get('mail', {})
    if mail and mail.get('human_7d', 0) > 0:
        add('info', f'{mail["human_7d"]} real inbound email(s) to @carnivoreweekly.com this week '
                    f'(automated DMARC/postmaster reports excluded) — listed below in Mail.')

    # Consumes the corrected per-site email block verbatim (attempts =
    # delivered + bounced over distinct resend_id; complaint and both unique
    # rates over delivered; fixtures excluded from the whole cohort first).
    # These rules previously read eng['complained']['current_7d'], a shape that
    # no longer exists, so none of them could fire.
    eng = d.get('email_engagement', {}) or {}
    for site, label in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
        e = eng.get(site) or {}
        if not e or e.get('error'):
            continue
        attempts = e.get('attempts', 0)
        # One complaint is a watch item (the reader is auto-suppressed on the first
        # hit); two or more, or 0.3% (Google's hard line), is an alert.
        n_c = e.get('complained', 0)
        if n_c >= 2 or (n_c and (e.get('complaint_rate_pct') or 0) >= 0.3):
            add('alert', f'{label}: {n_c} spam complaints this week '
                         f'({e.get("complaint_rate_pct")}% of delivered). Protect sender '
                         f'reputation, review list quality.')
        elif n_c == 1:
            add('watch', f'{label}: 1 spam complaint this week '
                         f'({e.get("complaint_rate_pct")}% of delivered), reader auto-suppressed.')
        if attempts >= 100 and (e.get('bounce_rate_pct') or 0) >= 5:
            add('watch', f'{label} bounce rate {e["bounce_rate_pct"]}% of {attempts} attempts.')
        if attempts >= 100 and e.get('unique_open_rate_pct') is not None \
                and e['unique_open_rate_pct'] < 25:
            add('watch', f'{label} unique open rate is {e["unique_open_rate_pct"]}% of '
                         f'{e.get("delivered", 0)} delivered — below the ~40% norm for this list.')
    if eng and eng.get('fixture_filter_active') is False:
        add('watch', 'Email metrics ran WITHOUT the fixture filter — subscriber_hygiene could not '
                     'be imported, so test traffic is inside these numbers.')

    rev = d.get('revenue', {})
    if rev.get('configured') and not rev.get('error'):
        # The $1k target is NET PROFIT and no cost feed exists, so a gross or a
        # collected pace can never be described as "on track" against it. This
        # rule used to do exactly that.
        mtd = rev.get('mtd', {})
        add('info', f'Revenue MTD: ${mtd.get("gross", 0):.2f} gross, '
                    f'${mtd.get("net", 0):.2f} collected after refunds. Progress toward the '
                    f'$1,000/mo NET PROFIT target is unavailable — profit is not measured, '
                    f'because processor fees and COGS are not fed into this dashboard.')

    q = d.get('queues') or {}
    for site, label in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
        s = q.get(site) or {}
        if s and s.get('ready') == 0:
            add('alert', f'{label} blog queue is EMPTY — publishing stalls unless the next '
                         f'generation run refills it.')
        elif s and s.get('ready', 99) <= 2:
            add('watch', f'{label} blog queue is down to {s["ready"]} ready post(s).')

    for w in (d.get('automation') or {}).get('workflows', []):
        if w.get('state') == 'failure':
            add('alert', f'GitHub workflow "{w["label"]}" FAILED its last run ({w.get("ran", "?")}).')
        elif w.get('state') == 'stale':
            add('alert', f'GitHub workflow "{w["label"]}" hasn\'t run in {w.get("days_ago", "?")} '
                         f'days — silent stall, check the Actions tab.')

    order = {'alert': 0, 'watch': 1, 'good': 2, 'info': 3}
    ins.sort(key=lambda i: order.get(i['severity'], 9))
    return ins


# ── Optional model narrative (small model keeps this fresh) ──────────

# The weekly data moves too slowly for a full review to read differently each
# morning, so each weekday deep-dives one area; Sunday keeps the week-in-review.
DAILY_FOCUS = {
    0: ('Search & rankings',
        'Google and Bing — positions, clicks, impressions, which queries moved and why'),
    1: ('Traffic quality',
        'bounce rate, engaged sessions, pages per session — are the new readers the right readers'),
    2: ('Email & newsletter',
        'opens, clicks, bounces, inbound mail — is the list getting healthier or tired'),
    3: ('Funnels & conversion',
        'calculator -> email capture -> completion -> paid, plus drip and coach — where readers drop off'),
    4: ('Revenue & the $1k target',
        'Stripe and Etsy against the $1k/month net goal — what is actually selling'),
    5: ('Audience & feedback',
        'calculator demographics vs baseline and reader feedback — who is showing up and what they say'),
}


def daily_focus():
    return DAILY_FOCUS.get(TODAY.weekday(), ('Week in review', None))


NARRATIVE_MODEL = 'claude-sonnet-5'
NARRATIVE_TABLE = 'command_center_narratives'


def fetch_narrative_history(limit=21):
    """Past Daily Focus narratives (Supabase), newest first. [] on any failure."""
    try:
        # Exclude today's own row so a same-day re-run reads like the first run.
        return supa_fetch(NARRATIVE_TABLE, select='run_date,focus,narrative',
                          filters=f'run_date=lt.{TODAY.isoformat()}',
                          limit=limit, order='run_date.desc') or []
    except Exception as e:
        print(f'  narrative history unavailable: {e}')
        return []


def save_narrative(narrative, focus, model):
    """Upsert today's narrative so future runs remember what was already said."""
    try:
        import requests
        headers = dict(supa_headers())
        headers['Prefer'] = 'resolution=merge-duplicates'
        resp = requests.post(
            f'https://{SUPABASE_PROJECT_ID}.supabase.co/rest/v1/{NARRATIVE_TABLE}'
            '?on_conflict=run_date',
            headers=headers,
            json={'run_date': TODAY.isoformat(), 'focus': daily_focus()[0],
                  'narrative': narrative, 'model': model},
            timeout=15)
        resp.raise_for_status()
    except Exception as e:
        print(f'  narrative history save failed: {e}')


def model_narrative(data, model=NARRATIVE_MODEL):
    api_key = os.environ.get('ANTHROPIC_API_KEY') or (SECRETS.get('anthropic') or {}).get('key', '')
    if not api_key:
        return None
    digest = {
        'traffic_week': {s: data['traffic'].get(s, {}).get('week') for s in ('cw', 'kd', 'pd')},
        'search_google': {s: {'current': data['search'].get(s, {}).get('current'),
                              'previous': data['search'].get(s, {}).get('previous')}
                          for s in ('cw', 'kd', 'pd')},
        'search_bing': {s: {k: v for k, v in (data['search'].get(f'bing_{s}') or {}).items()
                            if k != 'top_queries'} for s in ('cw', 'kd', 'pd')},
        'pescodial': data.get('pescodial'),
        'funnels': data.get('funnels'),
        'demographics_cw': {k: v for k, v in (data.get('demographics', {}).get('cw') or {}).items()
                            if k in ('sessions', 'share_45_plus', 'email_capture_pct', 'sex', 'goal')},
        'demographics_kd': {k: v for k, v in (data.get('demographics', {}).get('kd') or {}).items()
                            if k in ('sessions', 'share_45_plus', 'email_capture_pct', 'sex', 'goal')},
        'feedback': {k: v for k, v in (data.get('feedback') or {}).items() if k != 'recent'},
        'inbound_mail_7d': (data.get('mail') or {}).get('inbound_7d'),
        'email_engagement': data.get('email_engagement'),
        'revenue': {k: v for k, v in (data.get('revenue') or {}).items() if k != 'recent'},
        'yesterday': data.get('yesterday'),
        'content_queues': data.get('queues'),
        'automation_health': data.get('automation'),
        'rule_based_flags': data.get('insights'),
        # Command Centre 2.0: the deterministic layer is computed BEFORE this
        # call and is what Brew reads first. Passing it in stops the model
        # repeating the brief and lets it add only what rules cannot infer.
        'paid_funnel_28d': data.get('paid_funnel'),
        'deterministic_brief': (data.get('executive') or {}).get('brief'),
        'needs_attention': data.get('needs_attention'),
        'dont_overreact': data.get('dont_overreact'),
        'project_changes_45d': [{'date': e['date'], 'title': e['title']}
                                for e in (data.get('timeline') or [])[:12]],
        'experiments': data.get('experiments'),
        'customer_signal_7d': (data.get('mail') or {}).get('signal_7d'),
        # Which sources failed this run, so the review cannot narrate a failed
        # read as a quiet day.
        'failed_sources': [{'source': srcs['label'], 'why': srcs['detail']}
                           for srcs in ((data.get('data_quality') or {}).get('sources') or [])
                           if srcs.get('state') == 'failed'],
    }
    focus_name, focus_scope = daily_focus()
    if focus_scope:
        angle = (
            f"Today's focus is {focus_name}: {focus_scope}.\n"
            "Open with ONE sentence on how the week is going overall, then spend everything "
            "else on today's focus area only: what its numbers say, the most likely reason, "
            "and 1-2 concrete things worth doing or watching there. Do not tour the other "
            "areas — each gets its own day this week."
        )
    else:
        angle = (
            "It's the weekly review day. Write 2-3 short paragraphs: (1) how the week went "
            "overall, (2) what changed or stands out, (3) the 1-3 things worth watching or "
            "acting on."
        )

    # Memory: what past runs already told him. Without this the same slow-moving
    # data produces the same review every week (the exact problem Brew flagged
    # 2026-08-24) — the model must know what's already been said to say only
    # what's new.
    history = fetch_narrative_history()
    history_block = ''
    if history:
        parts = []
        for h in history:
            tag = f"[{h.get('run_date')} · {h.get('focus') or 'general'}]"
            parts.append(f"{tag}\n{(h.get('narrative') or '').strip()}")
        history_block = (
            "\n\nYOUR PREVIOUS REVIEWS (newest first — Brew has read all of these):\n"
            + "\n---\n".join(parts) + "\n\n"
            "MEMORY RULES (these outrank everything below):\n"
            "1. Say only what is NEW since the last review of today's focus area. Compare "
            "today's numbers against what that review described and lead with what changed.\n"
            "2. If nothing in the focus area materially changed since it was last covered, say "
            "so in 2-3 sentences and stop. A short honest 'no real change since last "
            f"{focus_name} review' is a SUCCESS, not a failure — never pad it.\n"
            "3. Never repeat a recommendation that appears in any review above unless you name "
            "what changed since it was given (e.g. 'suggested X on the 17th; clicks still flat, "
            "so either do it or drop it'). If a repeated suggestion was clearly never acted on "
            "twice, say that once and let it go.\n"
            "4. Standing facts he already knows (Bing rivals Google on CW, China crawler "
            "inflation, revenue far below the $1k pace, KD and PD are tiny) get at most a clause, and "
            "only if today's point depends on them. Never re-explain them.\n"
            "5. If a previous review said 'watch X this week', today is the day to close that "
            "loop: report what X did.\n"
        )

    prompt = (
        "You are writing the morning plain-English review for Brew, the solo operator of "
        "Carnivore Weekly (CW), KetoDial (KD) and PescoDial (PD, very new and tiny: quote counts, "
        "not percentages). He hates fluff and wants to know what's "
        "actually happening and what to look out for. Business context: goal is $1k/month NET "
        "profit; CW calculator audience baseline is ~66% aged 45+, ~53% female, ~84% weight loss."
        f"{history_block}\n"
        f"Today's data (JSON):\n{json.dumps(digest, default=str)}\n\n"
        "A deterministic brief, an attention list and a do-not-overreact list have ALREADY "
        "been computed and are shown above yours on the page. Do not repeat them; add only "
        "what a rule cannot infer. Never present an inference as a measurement.\n"
        "Any block containing an 'error' key, and anything named in failed_sources, was NOT "
        "MEASURED. Never describe it as zero, flat, quiet or stalled; say the source could not "
        "be read and move on.\n"
        "Note: in search data, LOWER average position is better (position 1 = top of Google). "
        "Sanity-check metrics before citing them: an open rate over 100% means multiple opens "
        "per send, not a healthy list signal — flag oddities instead of quoting them straight.\n"
        f"{angle}\n"
        "Plain prose only — no markdown, no headers, no bullet lists, no hype, no restating raw "
        "numbers he can see in the tables — interpret them. Under 220 words, shorter when "
        "little changed."
    )
    try:
        import requests
        resp = requests.post(
            'https://api.anthropic.com/v1/messages',
            headers={'x-api-key': api_key, 'anthropic-version': '2023-06-01',
                     'content-type': 'application/json'},
            # WHAT CHANGED AND WHY (2026-09-13). Two things, both narrow:
            #
            # 1. max_tokens 700 -> 3000. max_tokens is a CAP on output, not a
            #    purchase. claude-sonnet-5 emits a thinking block before its
            #    text, and that block was consuming the whole 700-token budget,
            #    so the call returned a single thinking block and no text at
            #    all. The review itself is capped at 220 words by the prompt and
            #    has never exceeded ~300 output tokens; the headroom is for the
            #    thinking block, and unused headroom costs nothing. Billing is
            #    per token actually produced. Measured cost per run (sonnet-5,
            #    $3/Mtok in, $15/Mtok out): input ~11k tokens = $0.033, output
            #    ~700 tokens including thinking = $0.011. About $0.044 a run,
            #    ~$1.35 a month at one run a day. Before the fix a run cost
            #    roughly the same and produced nothing, so this is a fix to
            #    waste, not an increase in spend.
            #
            # 2. Parsing was NOT loosened. It still takes only type == 'text'
            #    blocks, deliberately: a thinking block is not the review and
            #    must never be shown as one. What was added is an explicit
            #    empty-result branch that logs stop_reason and the block types
            #    instead of returning None silently, which is how this hid.
            #
            # The narrative is OPTIONAL. Everything Brew reads first — the
            # status verdict, the brief, what changed, needs attention, do not
            # overreact — is computed by command_center_exec.py before this
            # function is called and does not depend on it. If this returns
            # None the page and the email are fully usable and simply carry no
            # model opinion. Guarded by the --no-model test path.
            json={'model': model, 'max_tokens': 3000,
                  'messages': [{'role': 'user', 'content': prompt}]},
            timeout=180)
        resp.raise_for_status()
        payload = resp.json()
        parts = payload.get('content', [])
        text = ' '.join(p.get('text', '') for p in parts if p.get('type') == 'text').strip()
        if not text:
            print(f'  Model narrative empty (stop_reason='
                  f'{payload.get("stop_reason")}, blocks='
                  f'{[p.get("type") for p in parts]}) — falling back to rules.')
            return None
        lines = [ln for ln in text.splitlines() if not ln.strip().startswith('#')]
        return '\n'.join(lines).replace('**', '').strip() or None
    except Exception as e:
        print(f'  Model narrative skipped: {e}')
        return None


# ── Collect everything ───────────────────────────────────────────────

# A transient network failure and a genuine zero are the same picture to a
# reader, so a read is retried before it is allowed to blank a section. On
# 2026-09-18 the 03:42 run lost Supabase to a read timeout and GA4 to a 503 in
# the same pass; both sections rendered as zeros and were reported as missing
# data. Auth and schema errors are NOT retried: they will not fix themselves,
# and three attempts at a bad key only spends the run's time budget.
RETRY_BACKOFF = (2, 5)          # seconds to wait before attempt 2 and attempt 3
RETRY_ATTEMPTS = 3

_TRANSIENT_CODES = {408, 425, 429, 500, 502, 503, 504}
_TRANSIENT_HINTS = ('timed out', 'timeout', 'connection reset', 'connection aborted',
                    'connection refused', 'broken pipe', 'remote end closed',
                    'temporarily unavailable', 'service unavailable', 'deadline exceeded',
                    'bad gateway', 'gateway timeout', 'name resolution', 'eof occurred',
                    'try again', 'too many requests', 'unavailable')
# Checked first: a message may carry both words (a 403 body can say "try
# again"), and a permanent failure must never be retried on that account.
_PERMANENT_HINTS = ('unauthorized', 'forbidden', 'permission denied', 'invalid api key',
                    'invalid authentication', 'jwt', 'signature', 'credential',
                    'does not exist', 'not found', 'no such', 'undefined column',
                    'undefined table', 'invalid input syntax', 'pgrst', 'schema cache',
                    'bad request', 'unprocessable')


def is_transient(e):
    """True when retrying the same call could plausibly succeed."""
    if isinstance(e, urllib.error.HTTPError):
        return e.code in _TRANSIENT_CODES
    code = getattr(e, 'code', None)          # google.api_core carries an int code too
    if isinstance(code, int):
        return code in _TRANSIENT_CODES
    if isinstance(e, (socket.timeout, TimeoutError, ConnectionError)):
        return True
    msg = str(e).lower()
    if any(h in msg for h in _PERMANENT_HINTS):
        return False
    if isinstance(e, urllib.error.URLError):
        return True
    return any(h in msg for h in _TRANSIENT_HINTS)


def guarded(name, fn, *args, attempts=RETRY_ATTEMPTS):
    last = None
    for i in range(attempts):
        try:
            return fn(*args)
        except Exception as e:
            last = e
            if i == attempts - 1 or not is_transient(e):
                break
            wait = RETRY_BACKOFF[min(i, len(RETRY_BACKOFF) - 1)]
            print(f'  {name} transient failure ({e}): attempt {i + 1} of {attempts}, '
                  f'retrying in {wait}s')
            time.sleep(wait)
    tried = min(i + 1, attempts)
    kind = 'transient' if is_transient(last) else 'permanent'
    print(f'  {name} failed after {tried} attempt(s) [{kind}]: {last}')
    # 'unreadable' is what the renderers key on to say "not read" instead of
    # drawing a zero. Keep it on every failure path.
    return {'error': str(last)[:200], 'error_kind': kind,
            'attempts': tried, 'unreadable': True}


def collect(use_model=True):
    print(f'Command Center — collecting data at {NOW_STR}')
    data = {'meta': {'generated_at': NOW_STR, 'generated_date': str(TODAY), 'version': 1}}

    print('  GA4 traffic...')
    data['traffic'] = {'cw': guarded('GA4 CW', fetch_traffic, CW_GA4),
                       'kd': guarded('GA4 KD', fetch_traffic, KD_GA4),
                       'pd': guarded('GA4 PD', fetch_traffic, PD_GA4),
                       'mls': guarded('GA4 MLS', fetch_traffic, MLS_GA4)}
    print('  Search Console...')
    data['search'] = {'cw': guarded('GSC CW', fetch_gsc, GSC_CW),
                      'kd': guarded('GSC KD', fetch_gsc, GSC_KD),
                      'bing_cw': guarded('Bing CW', fetch_bing, BING_CW, CW_GA4),
                      'bing_kd': guarded('Bing KD', fetch_bing, BING_KD, KD_GA4),
                      'pd': guarded('GSC PD', fetch_gsc, GSC_PD),
                      'bing_pd': guarded('Bing PD', fetch_bing, BING_PD, PD_GA4)}
    print('  Funnels...')
    data['funnels'] = guarded('Funnels', fetch_funnels)
    print('  Demographics...')
    data['demographics'] = guarded('Demographics', fetch_demographics)
    print('  Voice (calculator + check-in answers)...')
    data['voice'] = guarded('Voice', fetch_voice)
    print('  Feedback...')
    data['feedback'] = guarded('Feedback', fetch_feedback)
    print('  Mail...')
    data['mail'] = guarded('Mail', fetch_mail)
    print('  Email engagement...')
    data['email_engagement'] = guarded('Engagement', fetch_email_engagement)
    print('  Revenue...')
    data['revenue'] = guarded('Revenue', fetch_revenue)
    print('  Etsy snapshot...')
    data['etsy'] = guarded('Etsy', fetch_etsy)
    print('  Queues...')
    data['queues'] = guarded('Queues', fetch_queues)
    print('  Automation health...')
    data['automation'] = guarded('Automation', fetch_automation_health)
    print('  Yesterday...')
    data['yesterday'] = guarded('Yesterday', fetch_yesterday)
    print('  Paid-funnel events (GA4)...')
    data['offer_events'] = guarded('Offer events', fetch_offer_events, CW_GA4)
    print('  PescoDial...')
    data['pescodial'] = guarded('PescoDial', fetch_pescodial)
    print('  My Little Shadow API cost...')
    data['mls_cost'] = guarded('MLS cost', fetch_mls_cost)
    data['decisions'] = load_open_decisions()

    # ── Executive layer (deterministic; see dashboard/command_center_exec.py) ──
    today_iso = TODAY.isoformat()
    data['data_quality'] = X.build_data_quality(data, NOW_STR)
    data['timeline'] = X.parse_timeline(PROJECT_ROOT, days=45, today=TODAY)
    # Recovery-email sessions come out of the funnel and the bridge experiment and
    # are shown on their own line (2026-09-27).
    offer_organic, offer_recovery = X.split_recovery(data['offer_events'])
    data['paid_funnel'] = X.build_funnel(
        offer_organic,
        stripe_purchases=((data.get('revenue') or {}).get('last_30d') or {}).get('charges'),
        recovery=offer_recovery,
        stripe_recovery=(data.get('revenue') or {}).get('recovery_30d'))
    data['revenue_exec'] = X.build_revenue(data.get('revenue'), NET_TARGET_MONTHLY, TODAY)
    data['changes'] = X.build_changes(data, TODAY)
    data['signal'] = {s: X.clean_traffic((data.get('traffic') or {}).get(s), today_iso)
                      for s in ('cw', 'kd', 'pd')}
    data['experiments'] = X.build_experiments(load_experiments(), offer_organic, TODAY)
    data['needs_attention'] = X.build_needs_attention(data, data['changes'], TODAY)
    data['dont_overreact'] = X.build_dont_overreact(data, data['changes'],
                                                    data['paid_funnel'], today_iso)
    data['correlations'] = X.correlate(data['timeline'], data['changes'], TODAY)
    data['executive'] = X.build_executive(data, data['changes'], data['paid_funnel'],
                                          data['revenue_exec'], data['needs_attention'],
                                          today_iso)
    data['what_matters'] = X.build_what_matters(data, data['changes'], data['paid_funnel'],
                                                data['revenue_exec'], data['needs_attention'],
                                                data['experiments'], today_iso)

    data['insights'] = build_insights(data)
    data['analysis'] = {'narrative': None, 'generated_by': 'rules', 'focus': daily_focus()[0]}
    if use_model:
        print('  Plain-language review (model)...')
        text = model_narrative(data)
        if text:
            data['analysis'] = {'narrative': text, 'generated_by': NARRATIVE_MODEL,
                                'focus': daily_focus()[0]}
            save_narrative(text, daily_focus()[0], NARRATIVE_MODEL)
    return data


# ── HTML rendering ───────────────────────────────────────────────────

def esc(s):
    return (str(s).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
            if s is not None else '')


def trend_html(chg, invert=False):
    if chg is None:
        return '<span class="trend flat">—</span>'
    shown = -chg if invert else chg
    cls = 'up' if shown > 3 else ('down' if shown < -3 else 'flat')
    arrow_ch = '▲' if chg > 0 else ('▼' if chg < 0 else '—')
    return f'<span class="trend {cls}">{arrow_ch} {abs(chg):.0f}%</span>'


def sparkline(daily, color):
    if not daily:
        return ''
    vals = [d['sessions'] for d in daily]
    mx = max(vals) or 1
    w, h = 260, 48
    step = w / max(len(vals) - 1, 1)
    pts = ' '.join(f'{i * step:.1f},{h - (v / mx) * (h - 6) - 3:.1f}' for i, v in enumerate(vals))
    return (f'<svg class="spark" viewBox="0 0 {w} {h}" preserveAspectRatio="none">'
            f'<polyline points="{pts}" fill="none" stroke="{color}" stroke-width="2"/></svg>')


def err_note(block, label):
    if isinstance(block, dict) and block.get('error'):
        return f'<p class="err">⚠️ {esc(label)} unavailable this run: {esc(block["error"])}</p>'
    return None


def unreadable_html(label, block=None, what='number'):
    """The card for a source that did not answer.

    A blank funnel and a funnel with no traffic look identical, and on
    2026-09-18 that cost a morning: a Supabase read timeout and a GA4 503 blanked
    the calculator states and the bridge experiment, and both were read as real
    zeros. The banner at the top of the page was not enough, because the card
    itself still said 0. So the card says it, in the card, in place of the
    number it would otherwise have drawn.
    """
    err = (block or {}).get('error') if isinstance(block, dict) else None
    kind = (block or {}).get('error_kind') if isinstance(block, dict) else None
    tries = (block or {}).get('attempts') if isinstance(block, dict) else None
    detail = esc(str(err)[:160]) if err else 'the source was not collected this run'
    tail = ''
    if tries:
        tail = f' after {tries} attempt{"s" if tries != 1 else ""}'
        if kind == 'transient':
            tail += '; a later run will probably succeed'
    return (f'<div class="unreadable">'
            f'<p class="ur-head">⚠ {esc(label)} could not be read</p>'
            f'<p class="ur-body">This is <b>not zero</b>. The data source did not answer{tail}, '
            f'so no {esc(what)} is shown. Re-run the build once it recovers.</p>'
            f'<p class="ur-why">{detail}</p></div>')


def funnel_html(f, accent):
    """Renders the calculator block. When the block declares sequential=False
    this draws STATES, each against sessions started, and prints no
    stage-to-stage conversion at all — "120 reached step 3 → 148 email
    captured = 123%" was a transition that cannot happen, because email is
    captured at step 1 and is not downstream of step 3.
    """
    if not f or f.get('error'):
        return unreadable_html('Calculator states', f, what='stage count')
    stages = f['stages']
    sequential = f.get('sequential', True)
    top = max(s['count'] for s in stages) or 1
    first = f.get('denominator') or stages[0]['count'] or 1
    rows = []
    prev_count = None
    for s in stages:
        width = max(s['count'] * 100 / top, 1.5)
        of_top = s['count'] * 100 / first
        if sequential and prev_count:
            detail = f'{of_top:.0f}% · {s["count"] * 100 / prev_count:.0f}% of prev'
        else:
            detail = f'{of_top:.0f}% of sessions started'
        rows.append(
            f'<div class="fstage"><div class="frow"><span class="fname">{esc(s["name"])}</span>'
            f'<span class="fnum">{s["count"]:,} <span class="muted">({detail})</span></span></div>'
            f'<div class="fbarwrap"><div class="fbar" style="width:{width:.1f}%;background:{accent}"></div></div></div>')
        prev_count = s['count'] if s['count'] else prev_count
    note = f'<p class="col-sub">{esc(f["note"])}</p>' if f.get('note') else ''
    wk = f.get('week', {})
    wk_html = ''
    if wk:
        wk_html = (f'<p class="muted small">This week: {wk.get("current", 0)} sessions vs '
                   f'{wk.get("previous", 0)} last week {trend_html(wk.get("change_pct"))}</p>')
    return f'{note}<div class="funnel-legacy">{"".join(rows)}</div>{wk_html}'


def bar_list(items, key='value', accent='#4ade80', max_items=6):
    if not items:
        return '<p class="muted">No data.</p>'
    # scale to the largest shown item — age buckets arrive in age order, not count order
    top = max(it['count'] for it in items[:max_items]) or 1
    out = []
    for it in items[:max_items]:
        w = max(it['count'] * 100 / top, 2)
        out.append(f'<div class="bl"><span class="bl-label">{esc(it[key])}</span>'
                   f'<span class="bl-bar"><i style="width:{w:.0f}%;background:{accent}"></i></span>'
                   f'<span class="bl-num">{it["count"]} ({it["pct"]}%)</span></div>')
    return ''.join(out)


def table(headers, rows):
    # class="data" scopes the forensic tables away from the cockpit's own type.
    th = ''.join(f'<th>{esc(h)}</th>' for h in headers)
    trs = ''.join('<tr>' + ''.join(f'<td>{c}</td>' for c in r) + '</tr>' for r in rows)
    return f'<table class="data"><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table>'


def traffic_card(label, t, accent):
    if not t or t.get('error'):
        return f'<div class="card"><h3>{esc(label)}</h3>{err_note(t, "GA4")}</div>'
    w = t['week']
    sess = w['sessions']
    active = t.get('active_now')
    active_html = (f'<span class="live">● {active} active now</span>' if active is not None else '')
    rows = ''
    for key, name in [('sessions', 'Sessions'), ('totalUsers', 'Users'), ('newUsers', 'New users'),
                      ('screenPageViews', 'Pageviews'), ('engagedSessions', 'Engaged')]:
        m = w[key]
        rows += (f'<tr><td>{name}</td><td>{m["current"]:.0f}</td><td class="muted">{m["previous"]:.0f}</td>'
                 f'<td>{trend_html(m["change_pct"])}</td></tr>')
    br = w['bounceRate']
    rows += (f'<tr><td>Bounce rate</td><td>{br["current"] * 100:.0f}%</td>'
             f'<td class="muted">{br["previous"] * 100:.0f}%</td>'
             f'<td>{trend_html(br["change_pct"], invert=True)}</td></tr>')
    today = t['today']
    src = ''.join(f'<div class="kv"><span>{esc(s["source"])}</span><b>{s["sessions"]}</b></div>'
                  for s in t['sources_7d'][:5])
    pages = ''.join(f'<div class="kv"><span>{esc(p["page"])}</span><b>{p["views"]}</b></div>'
                    for p in t['top_pages_7d'][:5])

    geo = t.get('geo_90d') or []
    geo_total = sum(g['sessions'] for g in geo)
    geo_line = ''
    if geo_total:
        def _share(name):
            return sum(g['sessions'] for g in geo if g['country'] == name) / geo_total * 100
        geo_line = (f'<p class="muted small">Last 90d: US {_share("United States"):.0f}% · '
                    f'Canada {_share("Canada"):.0f}% of {geo_total} sessions</p>')
    geo_rows = ''.join(
        f'<div class="kv"><span>{esc(g["country"])}</span>'
        f'<b>{g["sessions"]} <span class="muted">/ {g["users"]}u</span></b></div>'
        for g in geo[:10])
    geo_block = (f'<h4>Countries (90d, sessions / users)</h4>{geo_rows}' if geo_rows else '')
    return f'''<div class="card">
      <h3 style="border-color:{accent}">{esc(label)} {active_html}</h3>
      <div class="bignum">{sess["current"]:.0f} <span class="muted small">sessions / 7d</span> {trend_html(sess["change_pct"])}</div>
      {sparkline(t.get('daily', []), accent)}
      <p class="muted small">Today so far: {today["sessions"]} sessions · {today["users"]} users · {today["pageviews"]} pageviews</p>
      {geo_line}
      <table><thead><tr><th>Metric</th><th>7d</th><th>Prior</th><th></th></tr></thead><tbody>{rows}</tbody></table>
      <details><summary>Top sources, pages & countries</summary>
        <h4>Sources (7d)</h4>{src}<h4>Pages (7d)</h4>{pages}{geo_block}</details>
    </div>'''


def search_card(label, g, accent):
    if not g or g.get('error'):
        return f'<div class="card"><h3>{esc(label)}</h3>{err_note(g, "Search Console")}</div>'
    c, p = g['current'], g['previous']
    q_rows = [[esc(q['key']), q['clicks'], q['impressions'], f'{q["ctr"]}%', q['position']]
              for q in g.get('top_queries', [])[:8]]
    return f'''<div class="card">
      <h3 style="border-color:{accent}">{esc(label)} <span class="muted small">({esc(g["window"])})</span></h3>
      <div class="statrow">
        <div class="stat"><b>{c["clicks"]}</b><span>clicks</span>{trend_html(pct_change(c["clicks"], p["clicks"]))}</div>
        <div class="stat"><b>{c["impressions"]:,}</b><span>impressions</span>{trend_html(pct_change(c["impressions"], p["impressions"]))}</div>
        <div class="stat"><b>{c["ctr"]}%</b><span>CTR</span></div>
        <div class="stat"><b>{c["position"]}</b><span>avg pos</span>{trend_html(pct_change(c["position"], p["position"]), invert=True)}</div>
      </div>
      <details><summary>Top queries</summary>
      {table(['Query', 'Clicks', 'Impr', 'CTR', 'Pos'], q_rows)}</details>
    </div>'''


def bing_card(label, b):
    if not b:
        return ''
    if not b.get('configured'):
        stats = ''
        if b.get('ga4_sessions_7d') is not None:
            stats = (f'<div class="statrow"><div class="stat"><b>{b["ga4_sessions_7d"]}</b>'
                     f'<span>sessions 7d (GA4)</span>'
                     f'{trend_html(pct_change(b["ga4_sessions_7d"], b.get("ga4_sessions_prev_7d", 0)))}'
                     f'</div></div>')
        return (f'<div class="card"><h3>{esc(label)}</h3>{stats}'
                f'<p class="muted small">{esc(b.get("note", ""))}</p></div>')
    if b.get('error'):
        return f'<div class="card"><h3>{esc(label)}</h3>{err_note(b, "Bing")}</div>'
    return f'''<div class="card"><h3>{esc(label)}</h3>
      <div class="statrow">
        <div class="stat"><b>{b["clicks_7d"]}</b><span>clicks 7d</span>{trend_html(pct_change(b["clicks_7d"], b["clicks_prev_7d"]))}</div>
        <div class="stat"><b>{b["impressions_7d"]:,}</b><span>impressions 7d</span>{trend_html(pct_change(b["impressions_7d"], b["impressions_prev_7d"]))}</div>
      </div></div>'''


def demo_card(label, dm, accent):
    if not dm or dm.get('error'):
        return f'<div class="card"><h3>{esc(label)}</h3>{err_note(dm, "Demographics")}</div>'
    ages = bar_list(dm['age_buckets'], accent=accent, max_items=6) if dm.get('age_buckets') else ''
    return f'''<div class="card">
      <h3 style="border-color:{accent}">{esc(label)} <span class="muted small">({dm["sessions"]} sessions, 90d)</span></h3>
      <p class="small">Email capture: <b>{dm["email_capture_pct"] if dm["email_capture_pct"] is not None else "—"}%</b>
      &nbsp;·&nbsp; 45+: <b>{dm["share_45_plus"] if dm["share_45_plus"] is not None else "—"}%</b></p>
      <h4>Age</h4>{ages}
      <h4>Sex</h4>{bar_list(dm["sex"], accent=accent, max_items=4)}
      <h4>Goal</h4>{bar_list(dm["goal"], accent=accent, max_items=5)}
      <details><summary>Diet type & device</summary>
      <h4>Diet</h4>{bar_list(dm["diet_type"], accent=accent, max_items=5)}
      <h4>Device</h4>{bar_list(dm["device"], accent=accent, max_items=4)}</details>
    </div>'''


SEV_META = {'alert': ('🔴', 'Act on this'), 'watch': ('🟡', 'Keep an eye on'),
            'good': ('🟢', 'Going well'), 'info': ('🔵', 'Worth knowing')}


def etsy_delta(n):
    if n is None or n == 0:
        return ''
    cls = 'up' if n > 0 else 'down'
    return f' <span class="trend {cls}">{"+" if n > 0 else ""}{n}</span>'


def etsy_card(e):
    if not e or e.get('absent'):
        return ('<div class="card"><h3>Etsy — CarnivoreWeekly</h3>'
                '<p class="muted">No snapshot data on this run. The <code>etsy-daily-snapshot</code> task '
                'writes reports/etsy-snapshots/ on the Mac; this panel fills in where that log lives.</p></div>')
    if e.get('error'):
        return f'<div class="card"><h3>Etsy — CarnivoreWeekly</h3>{err_note(e, "Etsy") or ""}</div>'
    top_rows = [[esc(t['title']), t['units'], f"{t['views']:,}", f"{t['proxy']:.2f}%"] for t in e['top']]
    return f'''<div class="card"><h3 style="border-color:var(--green)">Etsy — CarnivoreWeekly <span class="muted small">(snapshot {esc(e['date'])})</span></h3>
      <div class="statrow wrap">
        <div class="stat"><b>{esc(e['reviews'])}</b><span>reviews</span>{etsy_delta(e['reviews_delta'])}</div>
        <div class="stat"><b>{esc(e['review_avg'])}</b><span>avg rating</span></div>
        <div class="stat"><b>{esc(e['sales_lifetime'])}</b><span>lifetime sales</span>{etsy_delta(e['sales_delta'])}</div>
        <div class="stat"><b>{esc(e['active_listings'])}</b><span>active listings</span></div>
        <div class="stat"><b>{e['total_views']:,}</b><span>total views</span></div>
      </div>
      <p class="muted small">B2 target: 10+ reviews by Sept 15 · {e['snapshots']} snapshot(s) since {esc(e['baseline_date'])}</p>
      <p class="muted small" style="margin-top:8px">Top listings by 90-day units. <b>proxy%</b> = units / lifetime views (a sell-through proxy, not true conversion):</p>
      {table(['Listing', 'units 90d', 'views', 'proxy%'], top_rows)}
    </div>'''



# ── Cockpit rendering ────────────────────────────────────────────────
# Design brief (2026-09-13). This is an operator's cockpit, not a report.
#
# The organising idea is that these numbers are SMALL — 3 purchases, 29
# impressions, 190 sessions — and the page's job is to stop a small number
# being read as a big signal. So sample weight is drawn, not footnoted: every
# figure carries a three-segment evidence mark, and a thin-evidence figure is
# rendered dimmed with its percentage withheld. The page goes quiet where it
# does not know.
#
# Type carries the same rule. MONO IS MEASUREMENT, SANS IS INTERPRETATION:
# anything measured is set in the mono face, anything inferred is set in the
# prose face, so a reader can tell fact from inference before reading a word.
#
# CW is identified by an ember rule, KD by a teal one, used only as 2px marks
# and labels — never as a card fill, because colour here means state.
#
# Nothing decorative renders. In particular there is no bar for a funnel's
# first stage, which is 100% by definition and can never change.

STATE_WORD = {'green': 'Healthy', 'blue': 'Watching',
              'amber': 'Needs attention', 'red': 'Action required'}
STATE_CLASS = {'green': 'ok', 'blue': 'info', 'amber': 'warn', 'red': 'crit'}
ITEM_CLASS = {'good': 'ok', 'watch': 'warn', 'action': 'crit'}
ITEM_WORD = {'good': 'Clear', 'watch': 'Watch', 'action': 'Act'}


def ev_mark(tier, title=''):
    """The signature element: three segments, filled to the evidence tier."""
    fills = {'thin': 1, 'usable': 2, 'solid': 3}.get(tier, 1)
    segs = ''.join(f'<i class="{"on" if k < fills else ""}"></i>' for k in range(3))
    label = title or {'thin': 'Thin sample — direction only',
                      'usable': 'Sample large enough to read',
                      'solid': 'Solid sample'}.get(tier, '')
    return f'<span class="ev ev-{tier}" title="{esc(label)}">{segs}</span>'


def num(value, unit='count', tier='usable'):
    """A measured figure. Dimmed when the evidence behind it is thin."""
    if value is None:
        return '<span class="n na">unavailable</span>'
    if unit == 'money':
        text = f'${value:,.2f}'
    elif unit == 'pct':
        text = f'{value:.1f}%'
    else:
        text = f'{value:,.0f}' if isinstance(value, (int, float)) else str(value)
    return f'<span class="n {"faint" if tier == "thin" else ""}">{esc(text)}</span>'


def delta_cell(c):
    """Direction + percentage, or direction + absolute when the base is thin."""
    if not c:
        return '<span class="d flat">—</span>'
    arrow = {'up': '↑', 'down': '↓', 'flat': '→'}[c['direction']]
    if c['pct'] is None:
        return (f'<span class="d {c["direction"]} faint" title="Sample too small for a '
                f'percentage">{arrow} {esc(c["abs_fmt"])}</span>')
    return f'<span class="d {c["direction"]}">{arrow} {c["pct"]:+.0f}%</span>'


# ── Top strip: business state ────────────────────────────────────────

def statebar_html(d):
    ex = d.get('executive') or {}
    r = d.get('revenue_exec') or {}
    ops = sum(1 for i in (d.get('needs_attention') or []) if i['severity'] == 'red')
    exps = d.get('experiments') or []
    cls = STATE_CLASS.get(ex.get('status', 'blue'), 'info')

    def cell(label, value, sub='', extra=''):
        sub_html = f'<span class="sb-sub">{sub}</span>' if sub else ''
        return (f'<div class="sb-cell {extra}"><span class="sb-label">{esc(label)}</span>'
                f'<span class="sb-val">{value}</span>{sub_html}</div>')

    if r.get('unavailable'):
        money = (cell('Yesterday', '<span class="n na">unavailable</span>')
                 + cell('7 days', '<span class="n na">unavailable</span>')
                 + cell('30 days', '<span class="n na">unavailable</span>')
                 + cell('Purchases', '<span class="n na">unavailable</span>'))
    else:
        money = (cell('Yesterday', num(r['yesterday'].get('net', 0), 'money'), 'collected')
                 + cell('7 days', num(r['last_7d'].get('net', 0), 'money'), 'collected')
                 + cell('30 days', num(r['last_30d'].get('net', 0), 'money'), 'collected')
                 + cell('Purchases', num(r['purchases_30d'], 'count',
                                         X.evidence(r['purchases_30d'], 'purchases')), '30 days'))
    if exps:
        e = exps[0]
        if e.get('not_started'):
            exp_cell = cell('Measuring', '<span class="n na">not started</span>',
                            f'opens {esc(e["started"])}', 'sb-exp pending')
        else:
            locked = 'KEEP MEASURING' in e['status']
            exp_cell = cell('Measuring',
                            f'<span class="n">{e["denominator"]}<span class="of">'
                            f'/{e["min_sample"]}</span></span>',
                            'review threshold' if locked else 'review eligible',
                            'sb-exp' + (' locked' if locked else ''))
    else:
        exp_cell = cell('Measuring', '<span class="n na">none</span>')
    ops_cell = cell('Operations',
                    f'<span class="n {"bad" if ops else ""}">{ops}</span>',
                    'failing' if ops else 'all green', 'sb-ops' + (' bad' if ops else ''))

    return (f'<div class="statebar {cls}">'
            f'<div class="sb-state"><span class="dot"></span>'
            f'<span class="sb-state-word">{esc(STATE_WORD.get(ex.get("status", "blue")))}</span>'
            f'<span class="sb-state-sub">Business state</span></div>'
            f'<div class="sb-cells">{money}{exp_cell}{ops_cell}</div></div>')


# ── What matters today ───────────────────────────────────────────────

def matters_html(d):
    items = d.get('what_matters') or []
    out = ''
    for it in items:
        cls = ITEM_CLASS.get(it['state'], 'info')
        noact = 'noact' if it['action'].lower().startswith('no action') else ''
        out += (f'<article class="matter {cls}">'
                f'<header><span class="chip {cls}">{esc(ITEM_WORD.get(it["state"], ""))}</span>'
                f'<h3 class="fact">{esc(it["fact"])}</h3></header>'
                f'<p class="interp">{esc(it["interpretation"])}</p>'
                f'<p class="act {noact}">{esc(it["action"])}</p></article>')
    return out


# ── Scorecards ───────────────────────────────────────────────────────

SCORE_GROUPS = ('Traffic', 'Audience', 'Buying intent', 'Revenue', 'Email')


def pescodial_html(d):
    """PescoDial launch card: one place for its traffic, calculator, email and money."""
    pd = d.get('pescodial') or {}
    t = (d.get('traffic') or {}).get('pd') or {}
    f = d.get('funnels') or {}
    if pd.get('error') and (not t or t.get('error')):
        return f'<section class="card site-pd"><h2>PescoDial</h2>{err_note(pd, "PescoDial")}</section>'
    stats = []
    if t and not t.get('error'):
        w = t['week']
        stats += [(f'{w["sessions"]["current"]:.0f}', 'sessions 7d'),
                  (f'{w["totalUsers"]["current"]:.0f}', 'users 7d'),
                  (f'{w["engagedSessions"]["current"]:.0f}', 'engaged 7d'),
                  (f'{t.get("active_now", 0) or 0}', 'active now')]
    drip, nl = f.get('drip_pd') or {}, f.get('newsletter_pd') or {}
    if drip and not f.get('error'):
        stats += [(drip.get('active', 0), 'in drip'), (nl.get('new_7d', 0), 'signups 7d')]
    # A failed read must never render as zero sales.
    if 'paid_orders' in pd:
        stats += [(pd['paid_orders'], 'paid plans')]
    else:
        stats += [('n/a', 'paid plans (read failed)')]
    rev = d.get('revenue') or {}
    if rev.get('configured') and not rev.get('error'):
        usd = (rev.get('by_product_30d') or {}).get('PD 7-day plan', 0)
        stats += [(f'${usd:,.2f}', 'collected 30d')]
    srow = ''.join(f'<div class="stat"><b>{esc(v)}</b><span>{esc(k)}</span></div>' for v, k in stats)
    ev = pd.get('events') or []
    top = max([e['sessions'] for e in ev] + [1])
    bars = ''.join(
        f'<div class="kv"><span>{esc(e["label"])}</span><b>{e["sessions"]}</b></div>'
        f'<div class="pdbar"><i style="width:{e["sessions"] / top * 100:.0f}%;background:var(--pd)"></i></div>'
        for e in ev)
    src = ''.join(f'<div class="kv"><span>{esc(s["source"])}</span><b>{s["sessions"]}</b></div>'
                  for s in (t.get('sources_7d') or [])[:5]) if t and not t.get('error') else ''
    g = (d.get('search') or {}).get('pd') or {}
    gl = ''
    if g and not g.get('error'):
        c = g.get('current') or {}
        gl = (f'<p class="muted small">Google: {c.get("clicks", 0)} clicks, {c.get("impressions", 0)} '
              f'impressions ({esc(g.get("window", ""))}). Search data lags about 3 days.</p>')
    return (f'<section class="card site-pd" id="pescodial"><h2>PescoDial'
            f'<span class="h2sub">since launch {esc(pd.get("since", PD_LAUNCH))}</span></h2>'
            f'<div class="statrow">{srow}</div>'
            f'<div class="fgrid"><div><h3>Calculator <span class="muted small">(GA4 sessions)</span></h3>{bars}</div>'
            f'<div><h3>Top sources <span class="muted small">(7d)</span></h3>{src or "<p class=muted>none yet</p>"}</div></div>'
            f'{gl}<p class="muted small">{esc(pd.get("note", ""))}</p></section>')


def scorecard_html(d, site, label, ident):
    rows = []

    def add(group, name, cur, prev=None, unit='count', base='generic', chg=None, note=None):
        c = chg if chg is not None else (
            X.delta(name, prev, cur, unit=unit, base=base) if prev is not None else None)
        tier = X.evidence(cur if unit != 'pct' else (prev or 0) and cur, base)
        if unit == 'pct':
            tier = 'usable'
        rows.append({'group': group, 'name': name, 'cur': cur, 'prev': prev, 'unit': unit,
                     'chg': c, 'tier': tier, 'note': note})

    sig = (d.get('signal') or {}).get(site)
    if sig:
        add('Traffic', 'Cleaned trend sessions', sig['clean_7d'], sig['clean_prev_7d'],
            base='sessions')
    g = (d.get('search') or {}).get(site) or {}
    if g.get('current'):
        add('Traffic', 'Organic search clicks', g['current'].get('clicks'),
            g['previous'].get('clicks'), base='clicks')
    fw = ((d.get('funnels') or {}).get(f'calculator_{site}') or {}).get('week') or {}
    if fw:
        add('Audience', 'Calculator starts', fw.get('current'), fw.get('previous'),
            base='calculator')
    nl = (d.get('funnels') or {}).get(f'newsletter_{site}') or {}
    if nl and not nl.get('error'):
        add('Audience', 'Newsletter signups', nl.get('new_7d'), nl.get('new_prev_7d'))
        add('Audience', 'List size', nl.get('active'), base='sessions')
    if site == 'cw':
        pf = d.get('paid_funnel') or {}
        st = {x['name']: x for x in pf.get('stages', [])} if not pf.get('error') else {}
        for nm, key, bs in (('Paid offer seen', 'Paid offer seen', 'sessions'),
                            ('Payment modal opened', 'Payment modal opened', 'purchases'),
                            ('Checkouts started', 'Checkout started', 'purchases')):
            if key in st and st[key]['sessions'] is not None:
                add('Buying intent', f'{nm} (28d)', st[key]['sessions'], base=bs,
                    note='single window — no comparable prior period fetched')
    if site == 'pd':
        pdd = d.get('pescodial') or {}
        ev = {e['name']: e['sessions'] for e in pdd.get('events') or []}
        for nm, key in (('Saw free results', 'calc_results_viewed'),
                        ('Clicked $29 plan', 'upgrade_click'),
                        ('Checkouts started', 'begin_checkout')):
            if key in ev:
                add('Buying intent', f'{nm} (since launch)', ev[key], base='purchases',
                    note='GA4 sessions, single window')
        if 'paid_orders' in pdd:
            add('Revenue', 'Paid plans (since launch)', pdd['paid_orders'], base='purchases',
                note='single window')
        rv = d.get('revenue') or {}
        if rv.get('configured') and not rv.get('error'):
            add('Revenue', 'Collected (30d)', (rv.get('by_product_30d') or {}).get('PD 7-day plan', 0),
                unit='money', base='revenue', note='single window')
    r = d.get('revenue_exec') or {}
    if site == 'cw' and not r.get('unavailable'):
        add('Revenue', 'Purchases (30d)', r['purchases_30d'], base='purchases',
            note='single window')
        add('Revenue', 'Collected after refunds (30d)', r['last_30d'].get('net'),
            unit='money', base='revenue', note='single window')
    e = (d.get('email_engagement') or {}).get(site) or {}
    if e.get('attempts'):
        p = e.get('previous_7d') or {}
        add('Email', 'Delivery rate', e.get('delivery_rate_pct'), unit='pct',
            note=f'{e["attempts"]} attempts')
        add('Email', 'Bounce rate', e.get('bounce_rate_pct'), unit='pct',
            chg=X.delta('Bounce rate', p.get('bounce_rate_pct'), e.get('bounce_rate_pct'),
                        unit='pct', base='email', invert=True))
        add('Email', 'Unique open rate', e.get('unique_open_rate_pct'), unit='pct',
            chg=X.delta('Unique open rate', p.get('unique_open_rate_pct'),
                        e.get('unique_open_rate_pct'), unit='pct', base='email'))
        add('Email', 'Unique click rate', e.get('unique_click_rate_pct'), unit='pct',
            chg=X.delta('Unique click rate', p.get('unique_click_rate_pct'),
                        e.get('unique_click_rate_pct'), unit='pct', base='email'))

    body = ''
    for group in SCORE_GROUPS:
        grows = [r_ for r_ in rows if r_['group'] == group]
        if not grows:
            continue
        body += f'<tr class="grp"><th colspan="4">{esc(group)}</th></tr>'
        for r_ in grows:
            prev = ('—' if r_['prev'] is None else
                    (f'{r_["prev"]:.1f}%' if r_['unit'] == 'pct' else f'{r_["prev"]:,.0f}'))
            note = f'<span class="rnote">{esc(r_["note"])}</span>' if r_.get('note') else ''
            body += (f'<tr><td class="mname">{esc(r_["name"])}{note}</td>'
                     f'<td class="mnow">{num(r_["cur"], r_["unit"], r_["tier"])}</td>'
                     f'<td class="mprev">{prev}</td>'
                     f'<td class="mtrend">{delta_cell(r_["chg"])}'
                     f'{ev_mark(r_["chg"]["evidence"] if r_["chg"] else r_["tier"])}</td></tr>')
    return (f'<section class="card score site-{ident}">'
            f'<h2 class="site-title"><span class="rule"></span>{esc(label)}</h2>'
            f'<table><thead><tr><th>Metric</th><th class="mnow">Now</th>'
            f'<th class="mprev">Prior</th><th class="mtrend">Change</th></tr></thead>'
            f'<tbody>{body}</tbody></table>'
            f'<p class="foot">Weekly rows compare 7 complete days with the 7 before. '
            f'Rows marked single-window have no comparable prior period.</p></section>')


# ── Paid funnel: the drops are the information ───────────────────────

STAGE_TAG = {'measured': ('m', 'measured'), 'inferred': ('i', 'inferred'),
             'unavailable': ('u', 'unavailable'), 'partial': ('u', 'partial window')}


def paid_funnel_html(d):
    pf = d.get('paid_funnel') or {}
    if pf.get('error'):
        return (f'<section class="card"><h2>Paid funnel</h2>'
                + unreadable_html('Paid funnel event data', pf, what='stage')
                + '</section>')
    stages = pf.get('stages', [])
    leak_to = (pf.get('biggest_leak') or {}).get('to')
    rows, prev = '', None
    for idx, st in enumerate(stages):
        cls, word = STAGE_TAG.get(st['status'], ('u', st['status']))
        n = st['sessions']
        # An inferred stage equals the one above it BY DEFINITION, so "−0 lost ·
        # 100% carried" there is not a measurement and can never change. It is
        # not drawn; the stage's own note explains the equality.
        definitional = st['status'] == 'inferred'
        # A partial stage counts only part of the window, so a drop drawn to or
        # from it would be missing days, not lost people. No row, and the stage
        # below it measures from the last full stage.
        partial = st['status'] == 'partial'
        # The drop BETWEEN stages is what a reader acts on, so it is drawn as
        # its own row. A proportional bar per stage would collapse to nothing by
        # the bottom of this funnel and would say less than the numbers do; the
        # first stage's bar would also be 100% by definition and never move.
        if prev is not None and n is not None and not definitional and not partial:
            lost = prev - n
            kept = (n / prev * 100) if prev else 0
            hot = ' hot' if st['name'] == leak_to else ''
            text = (f'−{lost:,} lost · {kept:.0f}% carried' if lost
                    else 'no loss · everyone carried through')
            rows += (f'<div class="drop{hot}"><span class="dline"></span>'
                     f'<span class="dtext">{text}</span></div>')
        elif definitional:
            rows += ('<div class="drop def"><span class="dline"></span>'
                     '<span class="dtext">equal by definition</span></div>')
        note = f'<p class="snote">{esc(st["note"])}</p>' if st.get('note') else ''
        rep = ''
        if st.get('repeat_ratio') and st['repeat_ratio'] >= 1.5:
            rep = (f'<span class="rnote">{st["events"]} fires from {n} sessions '
                   f'({st["repeat_ratio"]}× repeat)</span>')
        rows += (f'<div class="stage s-{cls}">'
                 f'<div class="srow"><span class="sname">{esc(st["name"])}'
                 f'<span class="tag t-{cls}">{word}</span></span>'
                 f'<span class="sval">{num(n, "count", X.evidence(n, "sessions"))}</span></div>'
                 f'{rep}{note}</div>')
        if n is not None and not partial:
            prev = n
    br = ''
    for b in pf.get('branches', []):
        n = b['sessions']
        amount = 'unavailable' if n is None else f'{n:,} sessions'
        if b.get('events'):
            amount += ' · ' + f'{b["events"]:,}' + ' clicks'
        br += (f'<div class="branch"><span>{esc(b["name"])}</span>'
               f'<span class="n {"faint" if n is None else ""}">{amount}</span></div>')
    xc = pf.get('purchase_crosscheck') or {}
    xc_html = ''
    if xc:
        xc_html = (f'<p class="foot">Purchase stage vs Stripe: GA4 {xc["ga4_sessions"]} sessions, '
                   f'Stripe {xc["stripe_charges"]} charges. Windows differ '
                   f'({pf.get("window_days")}d GA4, 30d Stripe), so exact agreement is not '
                   f'expected.</p>')
    rc = pf.get('recovery') or {}
    rc_html = ''
    if rc.get('status') == 'measured':
        money = ('' if rc.get('stripe_charges') is None else
                 f' Stripe (30d): {rc["stripe_charges"]} charges, ${rc.get("stripe_gross") or 0:,.2f}.')
        rc_html = (f'<h3 class="sub">Recovery email (own line, not in the stages above)</h3>'
                   f'<div class="branches">'
                   f'<div class="branch"><span>Arrived from the email</span>'
                   f'<span class="n">{rc["landings"]:,} sessions</span></div>'
                   + (f'<div class="branch"><span>Payment modal opened</span>'
                      f'<span class="n">{rc["modal_opened"]:,} sessions</span></div>'
                      if rc.get('modal_opened') else '')
                   + f'<div class="branch"><span>Checkout started</span>'
                   f'<span class="n">{rc["checkouts"]:,} sessions</span></div>'
                   f'<div class="branch"><span>Purchase</span>'
                   f'<span class="n">{rc["purchases_ga4"]:,} sessions</span></div></div>'
                   f'<p class="foot tight">{esc(rc["note"])}{esc(money)}</p>')
    elif rc.get('status') == 'unavailable':
        rc_html = (f'<h3 class="sub">Recovery email</h3>'
                   f'<p class="na-msg">Split unavailable ({esc(rc.get("reason", ""))}). '
                   f'{esc(rc["note"])}</p>')
    return (f'<section class="card funnel"><h2>Paid funnel'
            f'<span class="h2sub">{pf.get("window_days")} days · sessions containing each event'
            f'</span></h2>'
            f'<div class="stages">{rows}</div>'
            f'<h3 class="sub">Ways into the payment modal</h3>'
            f'<p class="foot tight">These overlap and are not summed. The modal has more than '
            f'one entry control, so they are intent signals, not a stage above it.</p>'
            f'<div class="branches">{br}</div>{rc_html}{xc_html}'
            f'<p class="foot">Sessions, not event fires: one reader clicking a CTA four times '
            f'is one engaged session. Every stage says how it is known.</p></section>')


# ── Currently measuring ──────────────────────────────────────────────

def experiments_html(d):
    """Shows the two experiment events, then the same-window checkout and
    purchase counts BELOW a divider that names them as unattributed. They are
    never placed in the same row group as the impressions, because adjacency
    alone would imply an attribution the instrumentation cannot support.
    """
    exps = d.get('experiments') or []
    if not exps:
        return ('<section class="card exp"><h2>Currently measuring</h2>'
                '<p class="na-msg">No experiment declared in dashboard/experiments.json.</p>'
                '</section>')
    body = ''
    for e in exps:
        if e.get('unreadable'):
            # No threshold bar, no counts: there is nothing to draw a bar from,
            # and a bar at 0% is exactly the picture that misled.
            body += (f'<div class="exp-item unread">'
                     f'<div class="exp-head"><b>{esc(e["name"])}</b>'
                     f'<span class="rnote">counted from {esc(e["started"])}</span></div>'
                     + unreadable_html(e['name'],
                                       {'error': e.get('source_error'),
                                        'error_kind': e.get('source_error_kind'),
                                        'attempts': e.get('source_attempts')},
                                       what='session count')
                     + f'<p class="interp">{esc(e["verdict"])}</p></div>')
            continue
        pending = e.get('not_started')
        locked = 'KEEP MEASURING' in e['status']
        state = 'pending' if pending else ('locked' if locked else 'eligible')
        den, floor = e['denominator'] or 0, e['min_sample']
        pct = min(100, den * 100 / floor) if floor else 0
        shipped = (e.get('shipped') or '')[:10]
        when = (f'shipped {shipped} · counted from {esc(e["started"])}' if shipped
                else f'counted from {esc(e["started"])}')
        day_line = ('window not open yet' if pending else f'day {e["days"]}')
        thr = ('' if pending else
               f'<div class="thr"><div class="thr-bar"><i style="width:{pct:.0f}%"></i></div>'
               f'<span class="rnote">{den:,} of {floor:,} minimum review threshold</span></div>')
        rationale = (f'<p class="foot">{esc(e["start_rationale"])}</p>'
                     if e.get('start_rationale') else '')
        body += (f'<div class="exp-item {state}">'
                 f'<div class="exp-head"><b>{esc(e["name"])}</b>'
                 f'<span class="rnote">{when} · {day_line}</span></div>'
                 f'<div class="exp-grid two">'
                 f'<div><span class="k">{esc(e["denominator_label"])}</span>'
                 f'<span class="n big">{den:,}</span><span class="rnote">sessions</span></div>'
                 f'<div><span class="k">{esc(e["numerator_label"])}</span>'
                 f'<span class="n big">{e["numerator"] if e["numerator"] is not None else "—"}'
                 f'</span><span class="rnote">sessions</span></div>'
                 f'</div>{thr}'
                 f'<p class="exp-status">{esc(e["status"])}</p>'
                 f'<p class="interp">{esc(e["verdict"])}</p>'
                 f'{rationale}'
                 f'<div class="exp-unattr"><span class="k">Same window, not attributed</span>'
                 f'<div class="exp-grid two">'
                 f'<div><span class="kk">{esc(e["checkout_label"])}</span>'
                 f'<span class="n">{e["checkouts"] if e["checkouts"] is not None else "—"}</span></div>'
                 f'<div><span class="kk">{esc(e["outcome_label"])}</span>'
                 f'<span class="n">{e["outcome"] if e["outcome"] is not None else "—"}</span></div>'
                 f'</div>'
                 f'<p class="caveat">{esc(e["attribution"])}</p></div>'
                 f'<p class="foot">{esc(e["threshold_meaning"])}</p>'
                 + (f'<p class="foot">{esc(e["notes"])}</p>' if e.get('notes') else '')
                 + '</div>')
    return f'<section class="card exp"><h2>Currently measuring</h2>{body}</section>'


# ── Signal vs noise ──────────────────────────────────────────────────

def signal_html(d):
    sig = d.get('signal') or {}
    rows = ''
    for site, label, ident in (('cw', 'Carnivore Weekly', 'cw'), ('kd', 'KetoDial', 'kd'),
                               ('pd', 'PescoDial', 'pd')):
        s = sig.get(site)
        if not s:
            rows += (f'<div class="sig site-{ident}"><h3><span class="rule"></span>'
                     f'{esc(label)}</h3>'
                     f'<p class="na-msg">Traffic unavailable — not zero traffic.</p></div>')
            continue
        reason = ('' if not s['contaminated'] else
                  f'<p class="reason">{len(s["excluded_days"])} spike day(s) removed: '
                  f'{esc(", ".join(s["excluded_days"]))}. Above 3× the 28-day median, which is '
                  f'the crawler-burst signature.</p>')
        gap = s['observed_7d'] - s['clean_7d']
        rows += (f'<div class="sig site-{ident}"><h3><span class="rule"></span>{esc(label)}</h3>'
                 f'<div class="sig-pair">'
                 f'<div><span class="k">Observed (GA4 as reported)</span>'
                 f'<span class="n big {"faint" if gap else ""}">{s["observed_7d"]:,}</span></div>'
                 f'<div><span class="k">Excluding flagged spike days</span>'
                 f'<span class="n big">{s["clean_7d"]:,}</span></div>'
                 f'<div><span class="k">28-day daily median × 7</span>'
                 f'<span class="n">{s["baseline_28d_7d"] or "—"}</span></div>'
                 f'<div><span class="k">Today so far — not comparable</span>'
                 f'<span class="n faint">{s["today_so_far"] if s["today_so_far"] is not None else "—"}</span></div>'
                 f'</div>{reason}'
                 f'<p class="foot">{esc(s.get("method", ""))}</p></div>')
    return (f'<section class="card"><h2>Signal vs noise</h2><div class="sigs">{rows}</div>'
            f'</section>')


# ── Do not overreact / needs attention ───────────────────────────────

def dont_overreact_html(d):
    items = d.get('dont_overreact') or []
    if not items:
        return ''
    lis = ''.join(f'<li>{esc(i)}</li>' for i in items[:3])
    return (f'<section class="card dno"><h2>Do not overreact to</h2>'
            f'<ul>{lis}</ul></section>')


def attention_html(d):
    items = d.get('needs_attention') or []
    if not items:
        return ('<section class="card att clear"><h2>Needs attention</h2>'
                '<p class="clear-msg">Nothing is broken.</p>'
                '<p class="foot">A metric being down does not appear here. Only operational '
                'problems do.</p></section>')
    lis = ''
    for it in items:
        cls = 'crit' if it['severity'] == 'red' else 'warn'
        why = f'<span class="interp">{esc(it["why"])}</span>' if it.get('why') else ''
        lis += f'<li class="{cls}"><span class="chip {cls}"></span>{esc(it["text"])}{why}</li>'
    return (f'<section class="card att"><h2>Needs attention<span class="h2sub">'
            f'{len(items)} item(s)</span></h2><ul>{lis}</ul></section>')


# ── Change timeline ──────────────────────────────────────────────────

def timeline_html(d):
    tl = d.get('timeline') or []
    cors = d.get('correlations') or []
    body = ''
    for c in cors:
        src = {'decision': 'recorded decision', 'status': 'recorded status entry'}.get(
            c.get('kind'), 'commit subject — a weaker signal than a recorded decision')
        movs = ''.join(f'<li><span class="tl-metric">{esc(m["metric"])}</span>'
                       f'<span class="n">{esc(m["movement"])}</span></li>'
                       for m in c['movements'])
        others = (f'<span class="rnote">{c["other_candidates"]} other change(s) sit in this '
                  f'window</span>' if c.get('other_candidates') else '')
        body += (f'<div class="tl-event"><div class="tl-date">{esc(c["change_date"])}'
                 f'<span class="rnote">{c["days_before"]}d ago</span></div>'
                 f'<div class="tl-body"><b>{esc(c["change"])}</b>'
                 f'<span class="rnote">{src}</span>{others}'
                 f'<ul class="tl-moves">{movs}</ul>'
                 f'<p class="caveat">{esc(c["caveat"])}</p></div></div>')
    if not body:
        body = ('<p class="na-msg">No metric moved enough, reliably enough, to pair with a '
                'project change this run. Nothing is asserted rather than pairing something '
                'weak.</p>')
    rows = ''.join(
        f'<li><span class="tl-d">{esc(e["date"])}</span>'
        f'<span class="tag t-{e["kind"]}">{e["kind"]}</span> {esc(e["title"])}</li>'
        for e in tl[:20])
    return (f'<section class="card"><h2>Change timeline<span class="h2sub">45 days</span></h2>'
            f'{body}'
            f'<details class="tl-all"><summary>{len(tl)} logged change(s)</summary>'
            f'<ul class="tl-list">{rows}</ul></details>'
            f'<p class="foot">Sourced from docs/project-log/decisions.md, current-status.md and '
            f'git subjects. A change must be at least 2 days old to be paired with a weekly '
            f'movement.</p></section>')


# ── Revenue ──────────────────────────────────────────────────────────

def revenue_html(d):
    r = d.get('revenue_exec') or {}
    if r.get('unavailable'):
        return (f'<section class="card"><h2>Revenue</h2>'
                f'<p class="na-msg">Unavailable — {esc(r.get("reason"))}. '
                f'This is not zero revenue.</p></section>')
    aov = (f'${r["aov_30d"]:.2f}' if r.get('aov_30d') else '—')
    prods = ''.join(f'<li><span>{esc(k)}</span><span class="n">${v:,.2f}</span></li>'
                    for k, v in sorted((r.get('by_product_30d') or {}).items(),
                                       key=lambda x: -x[1]))
    return (f'<section class="card rev"><h2>Revenue<span class="h2sub">month to date</span></h2>'
            f'<ul class="rev-lines">'
            f'<li><span>Gross charged</span><span class="n">${r["mtd_gross"]:,.2f}</span></li>'
            f'<li><span>Refunds</span><span class="n">−${r["mtd_refunds"]:,.2f}</span></li>'
            f'<li class="strong"><span>Collected after refunds</span>'
            f'<span class="n">${r["mtd_collected"]:,.2f}</span></li>'
            f'<li><span>Net profit</span><span class="n na">not measured</span></li>'
            f'<li><span>Target</span><span class="n">${r["target_net_profit"]:,.0f}/mo net profit'
            f'</span></li>'
            f'<li><span>Progress toward target</span>'
            f'<span class="n na">unavailable</span></li></ul>'
            f'<p class="caveat">{esc(r["target_note"])}</p>'
            f'<div class="rev-side"><div><span class="k">Average order</span>'
            f'<span class="n big">{aov}</span>'
            f'<span class="rnote">{r["purchases_30d"]} sales in 30 days'
            f'{"" if r["aov_reliable"] else " — too few to be stable"}</span></div></div>'
            f'<h3 class="sub">By product, 30 days collected</h3><ul class="rev-lines">{prods}</ul>'
            f'<p class="foot">{esc(r["collected_basis"])}</p></section>')


# ── Customer signal / data health ────────────────────────────────────

def customer_signal_html(d):
    mail = d.get('mail') or {}
    sig = mail.get('signal_7d') or {}
    fb = d.get('feedback') or {}
    if mail.get('error'):
        return ('<section class="card"><h2>Customer signal</h2>'
                '<p class="na-msg">Inbound mail unavailable — not zero replies.</p></section>')
    cats = ''.join(f'<li><span>{esc(k)}</span><span class="n">{v}</span></li>'
                   for k, v in sorted((sig.get('categories') or {}).items(), key=lambda x: -x[1]))
    return (f'<section class="card"><h2>Customer signal<span class="h2sub">7 days</span></h2>'
            f'<div class="cs-nums">'
            f'<div><span class="k">Replies from readers</span>'
            f'<span class="n big">{sig.get("replies", 0)}</span></div>'
            f'<div><span class="k">Site feedback</span>'
            f'<span class="n big">{fb.get("new_7d", 0)}</span></div>'
            f'<div><span class="k">Unreviewed</span>'
            f'<span class="n big">{fb.get("unreviewed", 0)}</span></div></div>'
            f'<ul class="rev-lines">{cats}</ul>'
            f'<p class="foot">Senders and message text stay in Forensic detail. Neither is sent '
            f'to the model.</p></section>')



# ── What people are telling us ───────────────────────────────────────

def _voice_bars(weekly, key, accent):
    vals = [w[key] for w in weekly]
    mx = max(vals) or 1
    cols = ''
    for w, v in zip(weekly, vals):
        h = max(round(v * 100 / mx), 2 if v else 0)
        label = datetime.strptime(w['week_start'], '%Y-%m-%d').strftime('%b %-d')
        tip = f'Week of {label}: {v}' + (' (week in progress)' if w['partial'] else '')
        cols += (f'<div class="vb{" partial" if w["partial"] else ""}" title="{esc(tip)}">'
                 f'<span class="vb-n">{v}</span>'
                 f'<span class="vb-bar" style="height:{h}%;background:{accent}"></span>'
                 f'<span class="vb-l">{esc(label)}</span></div>')
    return f'<div class="vbars">{cols}</div>'


def _voice_trend_cell(c):
    if not c:
        return '<span class="muted">—</span>'
    return f'{c["cur"]:,} <span class="muted small">vs {c["prev"]:,}</span> {delta_cell(c)}'


def _voice_mix_table(label, m):
    if not m['n_cur'] and not m['n_prev']:
        return ''
    note = ('' if m['reliable'] else
            ' <span class="thin-tag">too few to call</span>')
    rows = []
    for v in m['values'][:6]:
        cur = f'{v["cur_pct"]:.0f}%' if v['cur_pct'] is not None else '—'
        prev = f'{v["prev_pct"]:.0f}%' if v['prev_pct'] is not None else '—'
        if v['pts'] is None:
            chg = '<span class="muted">—</span>'
        else:
            cls = 'up' if v['pts'] > 0 else ('down' if v['pts'] < 0 else 'flat')
            chg = f'<span class="d {cls} neutral">{v["pts"]:+.0f} pts</span>'
        rows.append([esc(v['value']), f'{cur} <span class="muted small">({v["cur_n"]})</span>',
                     f'{prev} <span class="muted small">({v["prev_n"]})</span>', chg])
    return (f'<div class="vmix"><h4>{esc(label)} <span class="muted small">'
            f'{m["n_cur"]} vs {m["n_prev"]} answers</span>{note}</h4>'
            f'{table(["Answer", "Last 30d", "Prior 30d", "Shift"], rows)}</div>')


def voice_html(d):
    v = d.get('voice') or {}
    head = ('<h2>What people are telling us<span class="h2sub">calculator answers &middot; '
            'email check-in answers &middot; all three sites</span></h2>')
    if v.get('error') or not v.get('cw'):
        return (f'<section class="card voice" id="voice">{head}<p class="na-msg">'
                f'Answer data unavailable — not zero answers.</p></section>')
    blocks = ''
    for site, name, accent in (('cw', 'Carnivore Weekly', 'var(--cw)'),
                               ('kd', 'KetoDial', 'var(--kd)'),
                               ('pd', 'PescoDial', 'var(--pd)')):
        s = v.get(site) or {}
        tr = s.get('trends') or {}
        trend_rows = [[esc(w['label']), _voice_trend_cell(w), _voice_trend_cell(m)]
                      for w, m in zip(tr.get('wow') or [], tr.get('mom') or []) if w and m]
        mix = ''.join(_voice_mix_table(label, m) for label, m in (s.get('mix') or {}).items())
        q_rows, quiet = [], []
        for q in s.get('questions') or []:
            if not q['respondents_30d']:
                quiet.append(f'Day {q["day"]}: {esc(q["text"])} ({q["respondents_prev_30d"]} prior)')
                continue
            top = ', '.join(f'{esc(a["answer"])} ({a["count"]})' for a in q['top_answers']) or '—'
            tag = ' <span class="thin-tag">too few to call</span>' if q['thin'] else ''
            off = '' if q['active'] else ' <span class="muted small">(retired)</span>'
            q_rows.append([f'Day {q["day"]}', esc(q['text']) + off + tag,
                           str(q['respondents_30d']), str(q['respondents_prev_30d']), top])
        q_html = (table(['Email', 'Question', 'People 30d', 'Prior 30d', 'Top answers (30d)'],
                        q_rows) if q_rows else
                  '<p class="muted small">No check-in answers in the last 30 days.</p>')
        if quiet:
            q_html += (f'<details class="inner"><summary>{len(quiet)} question(s) with no answers '
                       f'in the last 30 days</summary><ul class="small muted vquiet">'
                       + ''.join(f'<li>{x}</li>' for x in quiet) + '</ul></details>')
        g = s.get('goal_weight') or {}
        if g.get('mismatched_30d'):
            mm = (f'<span class="gw-flag">{g["mismatched_30d"]} contradict their goal</span> '
                  f'<span class="muted small">({g["gain_below_current"]} chose gain with a lower '
                  f'goal weight, {g["lose_above_current"]} chose lose with a higher one; likely '
                  f'picked the wrong goal)</span>')
        else:
            mm = '<span class="muted">none contradict their goal</span>'
        gw_html = (f'<p class="small gw-line"><b>Goal weight:</b> given by {g.get("given_30d", 0)} of '
                   f'{g.get("asked_30d", 0)} lose/gain readers since recording began '
                   f'({esc(g.get("recording_since", ""))}, rolling 30 days) &middot; {mm}</p>')
        checkins = f'''<h4 class="vsub">Email check-in answers <span class="muted small">(one person counted once per email, however many boxes they tick)</span></h4>
{q_html}'''
        if site == 'pd':
            blocks += f'''<div class="voice-site site-pd">
<h3><span class="rule" style="background:{accent}"></span>{name}</h3>
<p class="muted small">Calculator answers are not stored for PescoDial, so only email check-ins appear here.</p>
<div class="vcharts">
<div><span class="k">People answering email check-ins per week</span>{_voice_bars(s.get("weekly") or [], "poll_respondents", accent)}</div>
</div>
{table(["", "Last 7 days vs prior 7", "Last 30 days vs prior 30"], trend_rows)}
{checkins}
</div>'''
            continue
        blocks += f'''<div class="voice-site site-{site}">
<h3><span class="rule" style="background:{accent}"></span>{name}</h3>
<div class="vcharts">
<div><span class="k">Calculators completed per week</span>{_voice_bars(s["weekly"], "calc_completed", accent)}</div>
<div><span class="k">People answering email check-ins per week</span>{_voice_bars(s["weekly"], "poll_respondents", accent)}</div>
</div>
{table(["", "Last 7 days vs prior 7", "Last 30 days vs prior 30"], trend_rows)}
<h4 class="vsub">Calculator answers <span class="muted small">(completed calculators, last 30 days vs the 30 before)</span></h4>
{gw_html}
<div class="vmixes">{mix or '<p class="muted small">No completed calculators in 60 days.</p>'}</div>
{checkins}
</div>'''
    hidden = v.get('hidden_test_answers') or 0
    return (f'<section class="card voice" id="voice">{head}{blocks}'
            f'<p class="foot">Weeks start Monday; the faded bar is the week in progress. '
            f'Percent changes are only shown when the sample can carry them, and answer-mix '
            f'shifts need at least {X.MIN_SAMPLE["generic"]} answers in both periods. '
            f'Test accounts removed ({hidden} test check-in answer(s) hidden); anonymous '
            f'check-in answers cannot be screened.</p></section>')


DQ_WORD = {'ok': ('ok', 'current'), 'failed': ('crit', 'error'),
           'missing': ('warn', 'unavailable'), 'not-configured': ('off', 'not configured')}


def data_health_html(d):
    dq = d.get('data_quality') or {}
    items = ''
    for s in dq.get('sources', []):
        cls, word = DQ_WORD.get(s['state'], ('warn', s['state']))
        detail = f' <span class="rnote">{esc(s["detail"])}</span>' if s.get('detail') else ''
        items += (f'<li class="{cls}"><span class="dot"></span>{esc(s["label"])}'
                  f'<span class="dq-state">{word}</span>{detail}</li>')
    failed = dq.get('failed', 0)
    banner = (f'<p class="caveat">{failed} source(s) failed. Their numbers are absent, '
              f'not zero.</p>' if failed else '')
    return (f'<footer class="datahealth"><h2>Data health<span class="h2sub">'
            f'last refresh {esc(dq.get("generated_at"))} PT</span></h2>'
            f'{banner}<ul>{items}</ul></footer>')


def render_html(d):
    ins_html = ''
    for i in d.get('insights', []):
        icon, _ = SEV_META.get(i['severity'], ('•', ''))
        ins_html += f'<li class="ins {i["severity"]}">{icon} {esc(i["text"])}</li>'

    # Daily Pulse — the strip of things that actually change every day
    STATE_DOT = {'success': ('var(--green)', 'ok'), 'failure': ('var(--red)', 'FAILED'),
                 'stale': ('var(--red)', 'stale'), 'never-ran': ('var(--muted)', 'never ran'),
                 'api-error': ('var(--amber)', 'api error'), 'unknown': ('var(--amber)', '?')}
    auto_html = ''
    for w in (d.get('automation') or {}).get('workflows', []):
        color, word = STATE_DOT.get(w.get('state'), ('var(--amber)', w.get('state', '?')))
        age = f' · {w["days_ago"]}d ago' if w.get('days_ago') is not None else ''
        auto_html += (f'<span class="pulse-item"><i style="background:{color}"></i>'
                      f'{esc(w["label"])} <span class="muted">({word}{age})</span></span>')

    q = d.get('queues') or {}
    queue_html = ''
    if q and not q.get('error'):
        parts = []
        for site, label in [('cw', 'CW posts'), ('kd', 'KD posts'), ('pd', 'PD posts')]:
            s = q.get(site) or {}
            if s:
                warn = ' style="color:var(--red)"' if s.get('ready', 0) == 0 else ''
                parts.append(f'<span{warn}><b>{s.get("ready", "?")}</b> {label} ready'
                             f' <span class="muted">(last pub {esc(s.get("last_published") or "—")})</span></span>')
        queue_html = ' · '.join(parts)

    ydata = d.get('yesterday') or {}
    y_html = ''
    if ydata and not ydata.get('error'):
        rev_y = (d.get('revenue') or {}).get('yesterday') or {}
        etsy_y = (d.get('etsy') or {}).get('yesterday') or {}
        ystats = [
            (ydata.get('calc_sessions_cw', 0), 'CW calc sessions'),
            (ydata.get('calc_sessions_kd', 0), 'KD calc sessions'),
            (ydata.get('calc_emails_cw', 0) + ydata.get('calc_emails_kd', 0), 'emails captured'),
            (ydata.get('newsletter_signups_cw', 0) + ydata.get('newsletter_signups_kd', 0)
             + ydata.get('newsletter_signups_pd', 0), 'newsletter signups'),
            (ydata.get('drip_signups_cw', 0) + ydata.get('drip_signups_kd', 0)
             + ydata.get('drip_signups_pd', 0), 'drip signups'),
        ]
        if rev_y:
            ystats.append((f'${rev_y.get("net", 0):.2f}', 'revenue'))
        if etsy_y and etsy_y.get('views_delta') is not None:
            ystats.append((f'{etsy_y["views_delta"]:+d}', 'Etsy views'))
        y_html = '<div class="statrow wrap">' + ''.join(
            f'<div class="stat"><b>{v}</b><span>{lbl}</span></div>' for v, lbl in ystats) + '</div>'

    dec = d.get('decisions') or {}
    dec_html = ''
    if dec.get('oldest'):
        o = dec['oldest']
        dec_html = (f'<p class="small muted">Oldest open decision: <b>{esc(o["title"])}</b> '
                    f'— waiting {o["age_days"]} days ({len(dec["decisions"])} open total)</p>')

    narrative = (d.get('analysis') or {}).get('narrative')
    gen_by = (d.get('analysis') or {}).get('generated_by', 'rules')
    focus = (d.get('analysis') or {}).get('focus')
    # An absent narrative is stated, not left as a silent gap: the model is an
    # optional opinion and the deterministic executive layer above is complete
    # without it. A blank space here used to look like a rendering fault.
    narrative_html = ('<div class="narrative" style="border-left-color:var(--muted)">'
                      '<p class="muted">No AI review this run — the model was skipped '
                      '(--no-model) or returned nothing. Nothing above depends on it: the '
                      'status, brief, what-changed, attention and do-not-overreact panels are '
                      'computed deterministically from the metrics.</p></div>')
    if narrative:
        focus_tag = f'<p class="focus-label">Daily focus · {esc(focus)}</p>' if focus else ''
        paras = ''.join(f'<p>{esc(p.strip())}</p>' for p in narrative.split('\n') if p.strip())
        narrative_html = f'<div class="narrative">{focus_tag}{paras}<p class="muted small">— written by {esc(gen_by)}</p></div>'

    f = d.get('funnels', {})
    # One string, reused by every card that Supabase feeds. Empty when the read
    # succeeded, so the normal path is untouched.
    funnels_unreadable = (unreadable_html('Supabase funnel data', f)
                          if f.get('error') else '')
    coach = f.get('coach', {}) if not f.get('error') else {}
    drip_cw = f.get('drip_cw', {}) if not f.get('error') else {}
    drip_kd = f.get('drip_kd', {}) if not f.get('error') else {}
    drip_pd = f.get('drip_pd', {}) if not f.get('error') else {}
    nl_cw = f.get('newsletter_cw', {})
    nl_kd = f.get('newsletter_kd', {})
    nl_pd = f.get('newsletter_pd', {})

    fb = d.get('feedback', {})
    fb_recent = fb.get('recent', []) if not fb.get('error') else []
    # Open items get the table; handled ones collapse so they stop resurfacing
    # every day, and then fall off entirely after 30 days (Brew, 2026-08-14:
    # "completed messages older than 30 days fall off the view").
    # 'declined' belongs here too: a declined item is handled, and leaving it out
    # of this tuple rendered it as open forever.
    _fb_done = ('completed', 'done', 'closed', 'resolved', 'declined')
    _fb_cutoff = iso_days_ago(30)[:16]

    def _fb_row(r):
        return [esc(r['date']), esc(r['email']), esc(r['text']), esc(r['status'])]

    def _is_done(r):
        return (r.get('status') or '').lower() in _fb_done

    fb_open_rows = [_fb_row(r) for r in fb_recent if not _is_done(r)]
    fb_done_recent = [r for r in fb_recent
                      if _is_done(r) and (r.get('date') or '') >= _fb_cutoff]
    fb_done_rows = [_fb_row(r) for r in fb_done_recent]
    fb_aged_off = sum(1 for r in fb_recent if _is_done(r)) - len(fb_done_rows)

    completed_fb_html = ''
    if fb_done_rows:
        completed_fb_html = ('<details class="inner"><summary>' + str(len(fb_done_rows))
                             + ' completed item(s), last 30 days</summary>'
                             + table(['Date', 'From', 'Message', 'Status'], fb_done_rows)
                             + '</details>')
    aged_fb_html = ''
    if fb_aged_off > 0:
        aged_fb_html = ('<p class="muted small">' + str(fb_aged_off)
                        + ' older completed item(s) aged off this view.</p>')


    mail = d.get('mail', {})
    # Reader mail rows carry a stable id and a Done control. Handled state lives
    # on the deck server (/api/mail-handled), NOT in this file, so it survives
    # every regeneration; the script at the bottom of the page moves handled
    # threads into the collapsed section on load.
    #
    # Why this is a button and not automatic reply-detection: Brew answers
    # readers from his own mail client, so nothing about a reply reaches Resend.
    # Checked 2026-09-07 against the last 100 sent emails, and every one is an
    # automated drip or newsletter send. Inferring "replied" from Resend would
    # have marked a reader handled because the drip mailed them afterwards,
    # which hides real mail. One tap is honest; a wrong guess is not.
    def _mail_row(m):
        mid = esc(m.get('id') or '')
        return (f'<tr data-mid="{mid}" data-sender="{esc(m.get("from") or "")}" '
                f'data-subject="{esc(m.get("subject") or "")}">'
                f'<td>{esc(m["date"])}</td><td>{esc(m["from"])}</td>'
                f'<td>{esc(m["to"])}</td><td>{esc(m["subject"])}</td>'
                f'<td class="mailact"><button class="mdone" data-mid="{mid}">Done</button></td>'
                f'</tr>')

    human = mail.get('human', [])
    report_rows = [[esc(m['date']), esc(m['from']), esc(m['subject'])]
                   for m in mail.get('reports', [])]
    internal_rows = [[esc(m['date']), esc(m['from']), esc(m['to']), esc(m['subject'])]
                     for m in mail.get('internal', [])]
    if human:
        _head = ('<thead><tr><th>Date</th><th>From</th><th>To</th><th>Subject</th>'
                 '<th></th></tr></thead>')
        mail_html = (f'<table id="mail-open">{_head}<tbody>'
                     + ''.join(_mail_row(m) for m in human) + '</tbody></table>'
                     + '<p class="muted small" id="mail-empty" hidden>'
                       'No open reader mail — inbox is clear.</p>'
                     + '<details id="mail-done-wrap" hidden><summary>'
                       '<span id="mail-done-count">0</span> handled</summary>'
                       f'<table>{_head}<tbody id="mail-done"></tbody></table></details>')
    else:
        mail_html = '<p class="muted">No reader mail — inbox is clear.</p>'
    if internal_rows:
        mail_html += (f'<details><summary>{len(internal_rows)} internal / test email(s)</summary>'
                      f'{table(["Date", "From", "To", "Subject"], internal_rows)}</details>')
    if report_rows:
        mail_html += (f'<details><summary>{len(report_rows)} automated report(s) '
                      f'(DMARC / postmaster)</summary>'
                      f'{table(["Date", "From", "Subject"], report_rows)}</details>')

    eng = d.get('email_engagement', {})
    eng_html = ''
    if eng and not eng.get('error'):
        for esite, elabel in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
            se = eng.get(esite, {})
            if not se:
                continue
            # 'Attempts' replaces the old 'Sent' tile. It is delivered + bounced
            # over distinct resend_id, not the count the Resend API accepted.
            # Opened/Clicked tiles now show UNIQUE MESSAGES, which is what the
            # rates below divide by; the raw event totals sit in the footnote so
            # the two can never be mistaken for each other again.
            prev7 = se.get('previous_7d', {})
            cells = ''
            for key, name in [('attempts', 'Attempts'), ('delivered', 'Delivered'),
                              ('unique_opened_messages', 'Opened (uniq)'),
                              ('unique_clicked_messages', 'Clicked (uniq)'),
                              ('bounced', 'Bounced'), ('complained', 'Complaints')]:
                curv = se.get(key, 0) or 0
                prevv = prev7.get(key, 0) or 0
                cells += (f'<div class="stat"><b>{curv}</b><span>{name} 7d</span>'
                          f'{trend_html(pct_change(curv, prevv))}</div>')
            fmt = lambda v: f'{v}%' if v is not None else '—'
            rates = (f'<p class="small muted">{elabel}: '
                     f'Delivery {fmt(se.get("delivery_rate_pct"))} · '
                     f'Bounce {fmt(se.get("bounce_rate_pct"))} · '
                     f'Complaints {fmt(se.get("complaint_rate_pct"))} · '
                     f'Unique open {fmt(se.get("unique_open_rate_pct"))} · '
                     f'Unique click {fmt(se.get("unique_click_rate_pct"))}</p>'
                     f'<p class="small muted">Attempts = delivered + bounced (distinct message ids). '
                     f'Delivery and bounce over attempts; complaints and unique rates over delivered. '
                     f'Raw events: {se.get("opened_events", 0)} opens, {se.get("clicked_events", 0)} clicks '
                     f'(not used as rates). {se.get("fixture_events_excluded", 0)} fixture events excluded.</p>')
            eng_html += f'<p class="small muted"><b>{elabel}</b></p><div class="statrow wrap">{cells}</div>{rates}'

    rev = d.get('revenue', {})
    rev_html = '<p class="muted">Stripe not configured.</p>'
    if rev.get('configured') and not rev.get('error'):
        # No progress bar here either. "pace vs $1k/mo net-profit target (gross
        # shown; costs not subtracted)" drew a bar whose numerator and
        # denominator were different quantities, which is the thing this page
        # is not allowed to do.
        rev_rows = [[esc(r['desc']), f'${r["amount"]:.2f}', esc(r['date']),
                     'refunded' if r['refunded'] else 'paid'] for r in rev.get('recent', [])]
        rev_html = f"""
        <div class="statrow">
          <div class="stat"><b>${rev["last_7d"]["net"]:.2f}</b><span>collected 7d</span></div>
          <div class="stat"><b>${rev["last_30d"]["net"]:.2f}</b><span>collected 30d</span></div>
          <div class="stat"><b>${rev["mtd"]["gross"]:.2f}</b><span>gross MTD</span></div>
          <div class="stat"><b>${rev["mtd"]["net"]:.2f}</b><span>collected MTD</span></div>
        </div>
        <p class="caveat">Collected = gross minus refunds. It is NOT profit: processor fees,
        COGS and operating costs are not fed into this dashboard. The $1,000/month target is
        NET PROFIT, so progress toward it is <b>unavailable</b> and no pace against it is shown.</p>
        {'<p class="small">By product (30d collected): ' + ' · '.join(f'{esc(k)} <b>${v:.2f}</b>' for k, v in sorted(rev.get('by_product_30d', {}).items(), key=lambda kv: -kv[1])) + '</p>' if rev.get('by_product_30d') else ''}
        <details><summary>Recent charges</summary>{table(['Charge', 'Amount', 'Date', 'Status'], rev_rows)}</details>"""
    elif rev.get('error'):
        rev_html = err_note(rev, 'Stripe')

    coach_html = ''
    if coach:
        coach_html = (f'<div class="statrow"><div class="stat"><b>{coach.get("waitlist_total", 0)}</b>'
                      f'<span>waitlist total</span></div>'
                      f'<div class="stat"><b>{coach.get("waitlist_7d", 0)}</b><span>waitlist 7d</span></div>'
                      f'<div class="stat"><b>{coach.get("members_active", 0)}</b><span>active members</span></div></div>')

    def drip_block(drip):
        if not drip:
            return ''
        return (f'<div class="statrow"><div class="stat"><b>{drip.get("active", 0)}</b><span>active</span></div>'
                f'<div class="stat"><b>{drip.get("new_7d", 0)}</b><span>new 7d</span></div>'
                f'<div class="stat"><b>{drip.get("completed", 0)}</b><span>completed</span></div>'
                f'<div class="stat"><b>{drip.get("unsubscribed", 0)}</b><span>unsubbed</span></div></div>'
                f'<p class="muted small">Last drip send: {esc(drip.get("last_send") or "never")[:16]}</p>')

    drip_cw_html = drip_block(drip_cw)
    drip_kd_html = drip_block(drip_kd)
    drip_pd_html = drip_block(drip_pd)

    def nl_block(nl):
        if not nl:
            return ''
        # The card header already names the site, so the stat says just "active".
        return (f'<div class="stat"><b>{nl.get("active", 0)}</b><span>active</span></div>'
                f'<div class="stat"><b>{nl.get("new_7d", 0)}</b><span>new 7d</span>'
                f'{trend_html(pct_change(nl.get("new_7d", 0), nl.get("new_prev_7d", 0)))}</div>')

    css = '''
    /* ── Command Centre cockpit ──────────────────────────────────────
       Palette: a deep slate ground rather than black, so state colour has
       somewhere quiet to sit. CW ember / KD teal are IDENTITY, used as 2px
       rules and labels only. Green/amber/red are STATE and appear nowhere
       decorative.
       Type: mono is measurement, sans is interpretation. The split is load-
       bearing — it tells a reader which lines are facts.                  */
    :root{
      --ink:#14161c; --surface:#1b1e26; --raised:#23262f; --line:#2c303a;
      --line-soft:#22252d;
      --text:#e9ecf2; --dim:#8d95a6; --faint:#5d6474;
      --ok:#5ec97f; --warn:#e5a93c; --crit:#e5594f; --info:#7aa2f7;
      --cw:#e8833a; --kd:#46b3a4; --pd:#c9734f;
      --mono:ui-monospace,"SF Mono",SFMono-Regular,"JetBrains Mono",Menlo,Consolas,monospace;
      --sans:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Roboto,sans-serif;
      --gap:14px;
    }
    *{box-sizing:border-box;margin:0;padding:0}
    html{scroll-behavior:smooth}
    body{background:var(--ink);color:var(--text);font:14px/1.55 var(--sans);
      -webkit-font-smoothing:antialiased;padding-bottom:40px}
    a{color:inherit}
    :focus-visible{outline:2px solid var(--info);outline-offset:2px}
    @media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}

    /* Measurement is mono. */
    .n,.sb-val,.mnow,.mprev,.d,.sval,.dtext,.tl-d,td.mprev{font-family:var(--mono);
      font-variant-numeric:tabular-nums;letter-spacing:-.01em}
    .n.big{font-size:24px;font-weight:600;letter-spacing:-.02em;display:block}
    .n.faint{color:var(--faint)}
    .n.na{color:var(--warn);font-style:italic;font-size:.86em}
    .n.bad{color:var(--crit)}
    .n .of{color:var(--faint);font-size:.72em}
    .k{display:block;font:10.5px/1.4 var(--mono);text-transform:uppercase;
      letter-spacing:.09em;color:var(--dim);margin-bottom:3px}
    .rnote{display:block;font:10.5px/1.45 var(--mono);color:var(--faint);
      letter-spacing:.02em;margin-top:2px}
    .foot{font:11.5px/1.5 var(--sans);color:var(--faint);margin-top:10px}
    .foot.tight{margin-top:2px;margin-bottom:8px}
    .interp{font:13px/1.55 var(--sans);color:var(--dim)}
    .caveat{font:11.5px/1.5 var(--sans);color:var(--warn);margin-top:8px}
    .na-msg{font:13px/1.55 var(--sans);color:var(--warn)}
    /* A read that failed must not be able to pass for a measured zero, so it
       gets a bordered, hatched block in place of the number, not a grey line
       of small print under one. */
    .unreadable{border:1px solid var(--crit);border-left:4px solid var(--crit);
      border-radius:6px;padding:12px 14px;margin:10px 0;
      background:repeating-linear-gradient(135deg,rgba(229,89,79,.10) 0 10px,
      rgba(229,89,79,.04) 10px 20px)}
    .unreadable .ur-head{font:700 13px/1.4 var(--sans);color:var(--crit);
      letter-spacing:.02em;margin:0 0 6px;text-transform:uppercase}
    .unreadable .ur-body{font:13px/1.6 var(--sans);color:var(--text);margin:0 0 6px}
    .unreadable .ur-body b{color:var(--crit)}
    .unreadable .ur-why{font:11px/1.5 var(--mono);color:var(--dim);margin:0;
      word-break:break-word}
    .exp-item.unread{border-color:var(--crit)}

    /* The signature: three segments, filled to the evidence tier. */
    .ev{display:inline-flex;gap:1.5px;margin-left:7px;vertical-align:2px}
    .ev i{width:4px;height:9px;border-radius:1px;background:var(--line);display:block}
    .ev i.on{background:var(--dim)}
    .ev-solid i.on{background:var(--ok)}
    .ev-thin i.on{background:var(--faint)}

    header.top{position:sticky;top:0;z-index:20;background:rgba(20,22,28,.94);
      backdrop-filter:blur(10px);border-bottom:1px solid var(--line);
      padding:10px 22px;display:flex;align-items:center;gap:18px;flex-wrap:wrap}
    header.top h1{font:600 14px/1 var(--mono);letter-spacing:.14em;text-transform:uppercase}
    header.top .when{font:11px/1 var(--mono);color:var(--faint);margin-left:auto}
    nav{display:flex;gap:14px;flex-wrap:wrap}
    nav a{font:11px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;
      color:var(--dim);text-decoration:none;padding:3px 0;border-bottom:1px solid transparent}
    nav a:hover{color:var(--text);border-bottom-color:var(--line)}

    main{max-width:1560px;margin:0 auto;padding:20px 22px}

    /* ── Top strip ── */
    .statebar{display:flex;align-items:stretch;gap:0;border:1px solid var(--line);
      border-radius:10px;background:var(--surface);overflow:hidden;margin-bottom:22px}
    .sb-state{display:flex;flex-direction:column;justify-content:center;gap:2px;
      padding:14px 20px;min-width:210px;border-right:1px solid var(--line);position:relative}
    .sb-state::before{content:'';position:absolute;left:0;top:0;bottom:0;width:3px}
    .statebar.ok .sb-state::before{background:var(--ok)}
    .statebar.info .sb-state::before{background:var(--info)}
    .statebar.warn .sb-state::before{background:var(--warn)}
    .statebar.crit .sb-state::before{background:var(--crit)}
    .sb-state .dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:7px}
    .statebar.ok .dot{background:var(--ok)} .statebar.info .dot{background:var(--info)}
    .statebar.warn .dot{background:var(--warn)} .statebar.crit .dot{background:var(--crit)}
    .sb-state-word{font:600 17px/1.2 var(--sans);letter-spacing:-.01em}
    .statebar.ok .sb-state-word{color:var(--ok)} .statebar.info .sb-state-word{color:var(--info)}
    .statebar.warn .sb-state-word{color:var(--warn)} .statebar.crit .sb-state-word{color:var(--crit)}
    .sb-state-sub{font:10px/1 var(--mono);text-transform:uppercase;letter-spacing:.1em;
      color:var(--faint)}
    .sb-cells{display:flex;flex:1;flex-wrap:wrap}
    .sb-cell{flex:1;min-width:118px;padding:14px 18px;border-right:1px solid var(--line-soft);
      display:flex;flex-direction:column;gap:2px}
    .sb-cell:last-child{border-right:none}
    .sb-label{font:10px/1 var(--mono);text-transform:uppercase;letter-spacing:.1em;
      color:var(--dim)}
    .sb-val{font-size:19px;font-weight:600;letter-spacing:-.02em}
    .sb-sub{font:10px/1 var(--mono);color:var(--faint);text-transform:uppercase;
      letter-spacing:.07em}
    .sb-exp.locked .sb-sub{color:var(--warn)}
    .sb-ops.bad{background:rgba(229,89,79,.08)}
    .sb-ops.bad .sb-sub{color:var(--crit)}

    /* ── Layout ── */
    .cockpit{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);
      gap:var(--gap);align-items:start;margin-bottom:var(--gap)}
    .row2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:var(--gap);
      margin-bottom:var(--gap)}
    .row3{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) minmax(0,1fr);
      gap:var(--gap);margin-bottom:var(--gap);align-items:start}
    .stack{display:flex;flex-direction:column;gap:var(--gap)}

    .card{background:var(--surface);border:1px solid var(--line);border-radius:10px;
      padding:16px 18px}
    .card h2{font:11px/1 var(--mono);text-transform:uppercase;letter-spacing:.12em;
      color:var(--dim);margin-bottom:14px;display:flex;align-items:baseline;gap:10px}
    .card h2 .h2sub{font-size:10px;color:var(--faint);letter-spacing:.06em;
      text-transform:none;margin-left:auto}
    h3.sub{font:10.5px/1 var(--mono);text-transform:uppercase;letter-spacing:.1em;
      color:var(--dim);margin:16px 0 6px}

    /* ── What matters ── */
    .matters{display:flex;flex-direction:column;gap:10px}
    .matter{border:1px solid var(--line);border-left:3px solid var(--line);
      border-radius:8px;padding:13px 15px;background:var(--raised)}
    .matter.crit{border-left-color:var(--crit)}
    .matter.warn{border-left-color:var(--warn)}
    .matter.ok{border-left-color:var(--ok)}
    .matter header{display:flex;gap:10px;align-items:flex-start;margin-bottom:6px}
    .chip{font:10px/1 var(--mono);text-transform:uppercase;letter-spacing:.1em;
      padding:4px 7px;border-radius:4px;flex:none;margin-top:1px}
    .chip.crit{background:rgba(229,89,79,.14);color:var(--crit)}
    .chip.warn{background:rgba(229,169,60,.14);color:var(--warn)}
    .chip.ok{background:rgba(94,201,127,.14);color:var(--ok)}
    .fact{font:500 14px/1.5 var(--mono);letter-spacing:-.015em;color:var(--text)}
    .matter .interp{margin-bottom:8px}
    .act{font:12.5px/1.45 var(--sans);color:var(--text);padding-left:14px;position:relative}
    .act::before{content:'▸';position:absolute;left:0;color:var(--ok)}
    .act.noact{color:var(--faint)}
    .act.noact::before{content:'·';color:var(--faint)}

    /* ── Scorecards ── */
    .site-title{display:flex;align-items:center;gap:9px;font:600 13px/1 var(--sans)!important;
      text-transform:none!important;letter-spacing:-.01em!important;color:var(--text)!important}
    .site-title .rule{width:3px;height:15px;border-radius:2px;display:block}
    .site-cw .rule{background:var(--cw)} .site-kd .rule{background:var(--kd)} .site-pd .rule{background:var(--pd)}
    .site-pd{border-top:2px solid var(--pd)} .sig.site-pd{border-top:none}
    #scorecards.row2{grid-template-columns:repeat(3,minmax(0,1fr))}
    .score table{width:100%;border-collapse:collapse}
    .score th{font:10px/1 var(--mono);text-transform:uppercase;letter-spacing:.09em;
      color:var(--faint);text-align:left;padding:0 0 7px;font-weight:400;
      border-bottom:1px solid var(--line)}
    .score tr.grp th{padding:14px 0 5px;color:var(--dim);letter-spacing:.12em;
      border-bottom:none;font-size:9.5px}
    .score tr.grp:first-child th{padding-top:6px}
    .score td{padding:5px 0;border-bottom:1px solid var(--line-soft);vertical-align:top}
    .score tbody tr:last-child td{border-bottom:none}
    td.mname{font-size:12.5px;color:var(--text);padding-right:10px}
    th.mnow,td.mnow,th.mprev,td.mprev,th.mtrend,td.mtrend{text-align:right;white-space:nowrap}
    th.mnow{padding-left:12px} th.mprev{padding-left:12px} th.mtrend{padding-left:14px}
    td.mnow{font-weight:600;width:1%;padding-left:10px}
    td.mprev{color:var(--faint);width:1%;padding-left:12px;font-size:12px}
    td.mtrend{width:1%;padding-left:14px}
    .d{font-size:12px;font-weight:600}
    .d.up{color:var(--ok)} .d.down{color:var(--crit)} .d.flat{color:var(--faint)}
    .d.faint{color:var(--faint)!important;font-weight:400}

    /* ── Funnel: the drops are the information ── */
    .stages{display:flex;flex-direction:column}
    .stage{padding:6px 0}
    .srow{display:flex;justify-content:space-between;align-items:baseline;gap:12px}
    .sname{font:13px/1.3 var(--sans);display:flex;align-items:center;gap:8px}
    .sval{font-size:19px;font-weight:600}
    .tag{font:9px/1 var(--mono);text-transform:uppercase;letter-spacing:.09em;
      padding:3px 5px;border-radius:3px;border:1px solid var(--line);color:var(--dim)}
    .tag.t-m{color:var(--ok);border-color:rgba(94,201,127,.3)}
    .tag.t-i{color:var(--warn);border-color:rgba(229,169,60,.3)}
    .tag.t-u{color:var(--faint)}
    .tag.t-decision{color:var(--info);border-color:rgba(122,162,247,.3)}
    .tag.t-status{color:var(--ok);border-color:rgba(94,201,127,.3)}
    .tag.t-commit{color:var(--faint)}
    .snote{font:11.5px/1.45 var(--sans);color:var(--faint);margin-top:2px;max-width:58ch}
    .drop{display:flex;align-items:center;gap:10px;padding:2px 0 2px 2px}
    .drop .dline{width:1px;height:16px;background:var(--line);display:block;margin-left:5px}
    .drop .dtext{font-size:11px;color:var(--faint);letter-spacing:.02em}
    .drop.hot .dline{background:var(--crit);width:2px}
    .drop.hot .dtext{color:var(--crit)}
    .drop.def .dline{background:repeating-linear-gradient(var(--line) 0 2px,transparent 2px 4px)}
    .drop.def .dtext{color:var(--faint);font-style:italic}
    .branches{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}
    .branch{display:flex;flex-direction:column;gap:2px;font-size:12px;padding:8px 10px;
      background:var(--raised);border-radius:6px;border:1px solid var(--line-soft)}
    .branch>span:first-child{color:var(--dim);font-size:11px}

    /* ── Experiment ── */
    .exp-item{border:1px solid var(--line);border-radius:8px;padding:14px 15px;
      background:var(--raised);border-top:2px solid var(--line)}
    .exp-item.locked{border-top-color:var(--warn)}
    .exp-item.eligible{border-top-color:var(--info)}
    .exp-item.pending{border-top-color:var(--dim)}
    .pending .exp-status{color:var(--dim)}
    .exp-head{display:flex;flex-direction:column;margin-bottom:12px}
    .exp-head b{font-size:14px}
    .exp-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}
    .exp-grid.two{grid-template-columns:repeat(2,1fr)}
    .exp-unattr{margin-top:14px;padding-top:11px;border-top:1px dashed var(--line)}
    .exp-unattr .exp-grid{margin:6px 0 0}
    .exp-unattr .n{font-size:16px;font-weight:600;display:block}
    .kk{display:block;font:11px/1.35 var(--sans);color:var(--dim);margin-bottom:2px}
    .thr-bar{height:5px;background:var(--line);border-radius:3px;overflow:hidden;margin-bottom:4px}
    .thr-bar i{display:block;height:100%;background:var(--warn);border-radius:3px}
    .eligible .thr-bar i{background:var(--info)}
    .exp-status{font:600 12px/1.3 var(--mono);letter-spacing:.06em;margin:12px 0 5px}
    .locked .exp-status{color:var(--warn)} .eligible .exp-status{color:var(--info)}

    /* ── Signal ── */
    .sigs{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px}
    .sig h3{display:flex;align-items:center;gap:9px;font:600 13px/1 var(--sans);margin-bottom:10px}
    .sig h3 .rule{width:3px;height:14px;border-radius:2px;display:block}
    .sig-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}
    .reason{font:11.5px/1.45 var(--sans);color:var(--warn);margin-top:10px}

    /* ── Lists ── */
    .dno ul,.att ul{list-style:none;display:flex;flex-direction:column;gap:9px}
    .dno li{font:12.5px/1.5 var(--sans);color:var(--dim);padding-left:15px;position:relative}
    .dno li::before{content:'';position:absolute;left:0;top:7px;width:6px;height:6px;
      border-radius:1px;background:var(--warn);opacity:.6}
    .att li{font:12.5px/1.5 var(--sans);display:flex;gap:9px;align-items:flex-start;
      flex-wrap:wrap}
    .att li .chip{width:8px;height:8px;padding:0;border-radius:50%;margin-top:5px}
    .att li .interp{flex-basis:100%;padding-left:17px;font-size:11.5px}
    .att.clear .clear-msg{font:500 15px/1.4 var(--sans);color:var(--ok)}
    .rev-lines{list-style:none}
    .rev-lines li{display:flex;justify-content:space-between;gap:12px;padding:6px 0;
      font-size:12.5px;border-bottom:1px solid var(--line-soft)}
    .rev-lines li:last-child{border-bottom:none}
    .rev-lines li.strong{font-weight:600}
    .rev-lines li.strong .n{color:var(--ok)}
    .rev-side{margin-top:14px}
    .cs-nums{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:12px}

    /* ── Timeline ── */
    .tl-event{display:flex;gap:16px;padding:2px 0 12px}
    .tl-date{font:11px/1.4 var(--mono);color:var(--dim);min-width:82px;flex:none}
    .tl-body b{font-size:13.5px;display:block;margin-bottom:2px}
    .tl-moves{list-style:none;margin:9px 0 0;display:flex;flex-direction:column;gap:4px}
    .tl-moves li{display:flex;justify-content:space-between;gap:14px;font-size:12.5px;
      padding:4px 0;border-bottom:1px solid var(--line-soft)}
    .tl-metric{color:var(--dim)}
    .tl-all{margin-top:10px}
    .tl-all summary{font:11px/1 var(--mono);text-transform:uppercase;letter-spacing:.08em;
      color:var(--dim);cursor:pointer;padding:7px 0}
    .tl-list{list-style:none;max-height:280px;overflow-y:auto;margin-top:6px}
    .tl-list li{font-size:12px;padding:5px 0;border-bottom:1px solid var(--line-soft);
      display:flex;gap:9px;align-items:baseline}
    .tl-d{color:var(--faint);flex:none;font-size:11px}

    /* ── Data health ── */
    .datahealth{border-top:1px solid var(--line);margin-top:6px;padding:16px 0 0}
    .datahealth h2{font:11px/1 var(--mono);text-transform:uppercase;letter-spacing:.12em;
      color:var(--dim);margin-bottom:12px;display:flex;gap:10px;align-items:baseline}
    .datahealth h2 .h2sub{font-size:10px;color:var(--faint);text-transform:none;
      letter-spacing:.04em}
    .datahealth ul{list-style:none;display:flex;flex-wrap:wrap;gap:6px 22px}
    .datahealth li{font:11.5px/1.4 var(--mono);color:var(--dim);display:flex;
      align-items:center;gap:6px}
    .datahealth .dot{width:6px;height:6px;border-radius:50%;background:var(--faint);flex:none}
    .datahealth li.ok .dot{background:var(--ok)}
    .datahealth li.warn .dot{background:var(--warn)}
    .datahealth li.crit .dot{background:var(--crit)}
    .datahealth li.off .dot{background:var(--line)}
    .dq-state{color:var(--faint);font-size:10.5px}
    .datahealth li.crit .dq-state{color:var(--crit)}
    .datahealth .rnote{display:inline;margin:0}

    /* ── What people are telling us ── */
    .voice{margin-bottom:var(--gap)}
    .voice-site{padding:14px 0 18px;border-top:1px solid var(--line-soft)}
    .voice-site:first-of-type{border-top:none;padding-top:4px}
    .voice-site h3{display:flex;align-items:center;gap:9px;font:600 14px/1 var(--sans);margin-bottom:12px}
    .voice-site h3 .rule{width:3px;height:14px;border-radius:2px;display:block}
    .vcharts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin-bottom:10px}
    .vbars{display:flex;align-items:flex-end;gap:5px;height:110px;margin-top:6px}
    .vb{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%;min-width:0}
    .vb-bar{width:100%;border-radius:3px 3px 0 0;display:block;max-height:72%}
    .vb-n{font:11px/1.3 var(--mono);color:var(--dim)}
    .vb-l{font:9.5px/1.3 var(--mono);color:var(--faint);white-space:nowrap;margin-top:3px}
    .vb.partial .vb-bar{opacity:.4}
    .vb.partial .vb-l{font-style:italic}
    .vsub{font:600 12.5px/1.4 var(--sans);margin:16px 0 4px}
    .vmixes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 18px}
    .vmix h4{font:600 12px/1.4 var(--sans);margin-top:8px}
    .thin-tag{font:10px/1 var(--mono);color:var(--warn);border:1px solid var(--warn);
      border-radius:3px;padding:1px 4px;margin-left:6px;white-space:nowrap;opacity:.8}
    .d.neutral.up,.d.neutral.down{color:var(--info)}
    .vquiet{margin:6px 0 0 18px;line-height:1.6}
    .gw-line{margin:6px 0 2px}
    .gw-flag{color:var(--warn);font-weight:600}
    @media (max-width:720px){.vcharts,.vmixes{grid-template-columns:1fr}}

    /* ── Forensic detail ── */
    .forensic{margin-top:26px;border-top:1px solid var(--line);padding-top:8px}
    .forensic>summary{font:11px/1 var(--mono);text-transform:uppercase;letter-spacing:.12em;
      color:var(--dim);cursor:pointer;padding:14px 0;list-style:none;display:flex;
      align-items:center;gap:8px}
    .forensic>summary::-webkit-details-marker{display:none}
    .forensic>summary::before{content:'+';font-size:14px;color:var(--faint)}
    .forensic[open]>summary::before{content:'−'}
    .forensic>summary:hover{color:var(--text)}
    .tabs{display:flex;flex-wrap:wrap;gap:2px;border-bottom:1px solid var(--line);
      margin-bottom:16px}
    .tabs button{font:11px/1 var(--mono);text-transform:uppercase;letter-spacing:.08em;
      background:none;border:none;color:var(--faint);padding:9px 13px;cursor:pointer;
      border-bottom:2px solid transparent;margin-bottom:-1px}
    .tabs button:hover{color:var(--text)}
    .tabs button[aria-selected="true"]{color:var(--text);border-bottom-color:var(--cw)}
    .panel[hidden]{display:none}
    .panel h3{font:600 13px/1 var(--sans);margin:18px 0 10px}
    .panel h3:first-child{margin-top:0}
    .fgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:var(--gap)}

    /* legacy widgets retained inside Forensic detail */
    .bignum{font:600 24px/1.2 var(--mono);margin:3px 0}
    .bignum .small{font-size:12px;font-weight:400;color:var(--dim)}
    .muted{color:var(--dim)} .small{font-size:12px}
    .err{color:var(--warn);font-size:12px}
    .live{color:var(--ok);font-size:11px;font-weight:600;margin-left:7px}
    .trend{font:600 11px var(--mono);padding:1px 5px;border-radius:4px}
    .trend.up{color:var(--ok)} .trend.down{color:var(--crit)} .trend.flat{color:var(--faint)}
    .spark{width:100%;height:40px;margin:5px 0}
    table.data{width:100%;border-collapse:collapse;font-size:12px;margin-top:7px}
    table.data th{color:var(--faint);text-align:left;font-weight:400;padding:4px 8px 4px 0;
      border-bottom:1px solid var(--line);font-family:var(--mono);font-size:10.5px;
      text-transform:uppercase;letter-spacing:.07em}
    table.data td{padding:5px 8px 5px 0;border-bottom:1px solid var(--line-soft);
      vertical-align:top;word-break:break-word}
    details.inner{margin-top:9px}
    details.inner summary{cursor:pointer;color:var(--dim);font-size:12px}
    .pdbar{height:4px;background:var(--line);border-radius:2px;margin:0 0 6px}
    .pdbar i{display:block;height:100%;border-radius:2px}
    .kv{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;padding:4px 0;
      border-bottom:1px solid var(--line-soft)}
    .kv span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .statrow{display:flex;gap:20px;flex-wrap:wrap;margin:7px 0}
    .stat b{display:block;font:600 19px/1.2 var(--mono)}
    .stat span{display:block;font:10px/1.4 var(--mono);color:var(--faint);
      text-transform:uppercase;letter-spacing:.07em}
    .funnel-legacy .fstage{margin:6px 0;font-size:12.5px}
    .fstage{margin:6px 0;font-size:12.5px}
    .frow{display:flex;justify-content:space-between;gap:10px;margin-bottom:3px}
    .fbarwrap{background:var(--raised);border-radius:5px;height:11px;overflow:hidden}
    .fbar{height:100%;border-radius:5px;min-width:3px}
    .fnum{text-align:right;white-space:nowrap;font-family:var(--mono)}
    .bl{display:grid;grid-template-columns:105px 1fr 80px;gap:8px;align-items:center;
      font-size:12px;margin:3px 0}
    .bl-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .bl-bar{background:var(--raised);border-radius:3px;height:10px;overflow:hidden;display:block}
    .bl-bar i{display:block;height:100%;border-radius:3px}
    .bl-num{text-align:right;color:var(--faint);font-family:var(--mono)}
    ul.insights{list-style:none;display:flex;flex-direction:column;gap:7px}
    .ins{padding:8px 11px;border-radius:6px;background:var(--raised);
      border-left:3px solid var(--line);font-size:12.5px}
    .ins.alert{border-left-color:var(--crit)} .ins.watch{border-left-color:var(--warn)}
    .ins.good{border-left-color:var(--ok)} .ins.info{border-left-color:var(--info)}
    .narrative{background:var(--raised);border:1px solid var(--line);
      border-left:3px solid var(--info);border-radius:8px;padding:14px 16px;margin-bottom:14px}
    .narrative p{margin-bottom:9px;font-size:13px;color:var(--dim)}
    .narrative .focus-label{color:var(--info);font:10px/1 var(--mono);font-weight:700;
      text-transform:uppercase;letter-spacing:.1em;margin-bottom:8px}
    .pulse-row{display:flex;gap:16px;flex-wrap:wrap}
    .pulse-item{white-space:nowrap;font-size:12px}
    .pulse-item i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:5px}
    td.mailact{width:1%;white-space:nowrap;text-align:right}
    button.mdone,button.mundo{font:11px var(--mono);cursor:pointer;padding:2px 7px;
      border:1px solid var(--line);border-radius:4px;background:transparent;color:inherit;
      opacity:.7}
    button.mdone:hover,button.mundo:hover{opacity:1}
    button.mdone[disabled],button.mundo[disabled]{opacity:.3;cursor:default}

    /* ── Responsive ── */
    @media(max-width:1180px){
      .cockpit{grid-template-columns:1fr}
      .row3{grid-template-columns:1fr 1fr}
      .row3>*:first-child{grid-column:1/-1}
      #scorecards.row2{grid-template-columns:repeat(2,minmax(0,1fr))}
    }
    @media(max-width:760px){
      main{padding:14px}
      header.top{padding:9px 14px;gap:10px}
      header.top .when{margin-left:0;flex-basis:100%}
      .statebar{flex-direction:column}
      .sb-state{border-right:none;border-bottom:1px solid var(--line);min-width:0}
      .sb-cell{min-width:50%;flex-basis:50%;padding:11px 14px;
        border-bottom:1px solid var(--line-soft)}
      .row2,.row3,#scorecards.row2{grid-template-columns:1fr}
      .row3>*:first-child{grid-column:auto}
      .exp-grid{grid-template-columns:repeat(2,1fr)}
      .sig-pair{grid-template-columns:1fr 1fr}
      .cs-nums{grid-template-columns:repeat(3,1fr)}
      th.mprev,td.mprev{display:none}   /* prior column loses to width first */
      .card h2 .h2sub{display:none}
      td.mname{font-size:12px}
      .fact{font-size:14px}
      .tl-event{flex-direction:column;gap:4px}
      .tabs{overflow-x:auto;flex-wrap:nowrap}
    }

    /* ── Print: an executive summary, not the forensic file ──
       The mail table used to run off the page. Forensic detail is excluded
       entirely unless the reader has opened it.                          */
    @media print{
      @page{margin:14mm}
      body{background:#fff;color:#111;font-size:10.5pt;padding:0}
      :root{--text:#111;--dim:#555;--faint:#777;--line:#ccc;--line-soft:#e4e4e4;
        --surface:#fff;--raised:#fafafa;--ink:#fff}
      header.top{position:static;background:#fff;border-bottom:2px solid #111;
        backdrop-filter:none;padding:0 0 8px;margin-bottom:12px}
      header.top .when{margin-left:auto}
      nav,.tabs,.tl-all,details.inner{display:none!important}
      main{padding:0;max-width:none}
      .forensic{display:none!important}
      /* Only the units that must stay whole are atomic. Keeping every card
         atomic pushed a tall scorecard to its own page and left a mostly
         blank sheet behind it. */
      .card,.statebar{border-color:#ccc;background:#fff}
      .statebar,.matter,.exp-item,.sig,.tl-event{break-inside:avoid;
        page-break-inside:avoid}
      .score tr{break-inside:avoid;page-break-inside:avoid}
      .card{padding:10px 0;border:none;border-top:1px solid #ccc;border-radius:0;
        margin-bottom:8px}
      .statebar{border:1px solid #111;border-radius:0}
      .cockpit,.row2,.row3{display:block}
      .cockpit>*,.row2>*,.row3>*{margin-bottom:8px}
      .score table{font-size:9.5pt}
      .ev i{background:#ddd} .ev i.on{background:#555}
      .n.faint,.d.faint{color:#777}
      .sb-state-word,.statebar.ok .sb-state-word,.statebar.warn .sb-state-word,
      .statebar.crit .sb-state-word,.statebar.info .sb-state-word{color:#111}
      .matter{border:none;border-left:3px solid #111;padding:6px 0 6px 11px}
      .chip{border:1px solid #999;background:#fff!important;color:#333!important}
      .datahealth{border-top:1px solid #ccc}
      a{text-decoration:none}
    }
    '''

    tabs_js = """
    <script>
    (function(){
      var bar=document.querySelector('.tabs'); if(!bar) return;
      var btns=[].slice.call(bar.querySelectorAll('button'));
      function show(id){
        btns.forEach(function(b){
          var on=b.dataset.tab===id;
          b.setAttribute('aria-selected',on?'true':'false');
          b.tabIndex=on?0:-1;
          document.getElementById('panel-'+b.dataset.tab).hidden=!on;
        });
      }
      bar.addEventListener('click',function(e){
        var b=e.target.closest('button'); if(b) show(b.dataset.tab);
      });
      bar.addEventListener('keydown',function(e){
        var i=btns.indexOf(document.activeElement); if(i<0) return;
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
          e.preventDefault();
          var n=btns[(i+(e.key==='ArrowRight'?1:btns.length-1))%btns.length];
          n.focus(); show(n.dataset.tab);
        }
      });
      show(btns[0].dataset.tab);
    })();
    </script>"""

    html = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Command Centre &#8212; CW + KD + PD</title><style>{css}</style></head>
<body>
<header class="top">
<h1>Command Centre</h1>
<nav><a href="#today">Today</a><a href="#scorecards">Scorecards</a><a href="#funnel">Funnel</a>
<a href="#measuring">Measuring</a><a href="#signal">Signal</a><a href="#timeline">Timeline</a>
<a href="#voice">Voice</a><a href="#health">Data</a><a href="#forensic">Detail</a></nav>
<span class="when">{esc(d["meta"]["generated_at"])} PT</span>
</header>
<main>

{statebar_html(d)}

<div class="cockpit" id="today">
  <section class="card">
    <h2>What matters today<span class="h2sub">fact &middot; interpretation &middot; action</span></h2>
    <div class="matters">{matters_html(d)}</div>
  </section>
  <div class="stack">
    {attention_html(d)}
    {dont_overreact_html(d)}
  </div>
</div>

<div class="row2" id="scorecards">
{scorecard_html(d, 'cw', 'Carnivore Weekly', 'cw')}
{scorecard_html(d, 'kd', 'KetoDial', 'kd')}
{scorecard_html(d, 'pd', 'PescoDial', 'pd')}
</div>

{pescodial_html(d)}

<div class="row3" id="funnel">
{paid_funnel_html(d)}
<div class="stack" id="measuring">{experiments_html(d)}</div>
<div class="stack">{revenue_html(d)}</div>
</div>

<div class="row2" id="signal">
{signal_html(d)}
{customer_signal_html(d)}
</div>

<div id="timeline">{timeline_html(d)}</div>

{voice_html(d)}

<div id="health">{data_health_html(d)}</div>

<details class="forensic" id="forensic">
<summary>Forensic detail &#8212; every source, unchanged</summary>

<div class="tabs" role="tablist">
<button role="tab" data-tab="traffic">Traffic</button>
<button role="tab" data-tab="search">Search</button>
<button role="tab" data-tab="audience">Audience</button>
<button role="tab" data-tab="email">Email</button>
<button role="tab" data-tab="mail">Mail &amp; feedback</button>
<button role="tab" data-tab="commerce">Revenue &amp; Etsy</button>
<button role="tab" data-tab="ops">Operations</button>
<button role="tab" data-tab="ai">Model narrative</button>
</div>

<div class="panel" id="panel-traffic" role="tabpanel">
<div class="fgrid">
{traffic_card('Carnivore Weekly', d['traffic'].get('cw'), 'var(--cw)')}
{traffic_card('KetoDial', d['traffic'].get('kd'), 'var(--kd)')}
{traffic_card('PescoDial', d['traffic'].get('pd'), 'var(--pd)')}
</div></div>

<div class="panel" id="panel-search" role="tabpanel" hidden>
<div class="fgrid">
{search_card('Google &middot; Carnivore Weekly', d['search'].get('cw'), 'var(--cw)')}
{search_card('Google &middot; KetoDial', d['search'].get('kd'), 'var(--kd)')}
{bing_card('Bing &middot; Carnivore Weekly', d['search'].get('bing_cw'))}
{bing_card('Bing &middot; KetoDial', d['search'].get('bing_kd'))}
{search_card('Google &middot; PescoDial', d['search'].get('pd'), 'var(--pd)')}
{bing_card('Bing &middot; PescoDial', d['search'].get('bing_pd'))}
</div></div>

<div class="panel" id="panel-audience" role="tabpanel" hidden>
<div class="fgrid">
<div class="card"><h3>CW calculator states <span class="muted small">(30d)</span></h3>
{funnel_html(f.get('calculator_cw') or (f if f.get('error') else None), 'var(--cw)')}</div>
<div class="card"><h3>KD calculator states <span class="muted small">(30d)</span></h3>
{funnel_html(f.get('calculator_kd') or (f if f.get('error') else None), 'var(--kd)')}</div>
{demo_card('CW calculator demographics', d['demographics'].get('cw') if not d['demographics'].get('error') else d['demographics'], 'var(--cw)')}
{demo_card('KD calculator demographics', d['demographics'].get('kd') if not d['demographics'].get('error') else d['demographics'], 'var(--kd)')}
<div class="card"><h3>30-day drip (CW)</h3>{drip_cw_html or funnels_unreadable or ''}</div>
<div class="card"><h3>30-day drip (KD)</h3>{drip_kd_html or funnels_unreadable or ''}</div>
<div class="card"><h3>Newsletter (CW)</h3>{funnels_unreadable or f'<div class="statrow">{nl_block(nl_cw)}</div>'}</div>
<div class="card"><h3>Newsletter (KD)</h3>{funnels_unreadable or f'<div class="statrow">{nl_block(nl_kd)}</div>'}</div>
<div class="card"><h3>PD calculator demographics</h3><p class="muted small">Not collected: the PescoDial calculator runs in the browser and stores no answers until checkout. Its step-by-step counts are in the PescoDial card.</p></div>
<div class="card"><h3>30-day drip (PD)</h3>{drip_pd_html or funnels_unreadable or ''}</div>
<div class="card"><h3>Newsletter (PD)</h3>{funnels_unreadable or f'<div class="statrow">{nl_block(nl_pd)}</div>'}</div>
<div class="card"><h3>Coach (KD)</h3>{coach_html or funnels_unreadable or ''}</div>
</div></div>

<div class="panel" id="panel-email" role="tabpanel" hidden>
<div class="card"><h3>Email engagement <span class="muted small">(drip + newsletter, 7d)</span></h3>
{eng_html or err_note(eng, 'Engagement') or ''}</div></div>

<div class="panel" id="panel-mail" role="tabpanel" hidden>
<div class="fgrid">
<div class="card"><h3>Inbound mail <span class="muted small">({mail.get('inbound_7d', 0)} this week)</span></h3>
{mail_html}
</div>
<div class="card"><h3>Site feedback <span class="muted small">({fb.get('new_7d', 0)} new &middot; {fb.get('unreviewed', 0)} unreviewed &middot; {fb.get('hidden_test', 0)} test entries hidden)</span></h3>
{table(['Date', 'From', 'Message', 'Status'], fb_open_rows) if fb_open_rows else (err_note(fb, 'Feedback') or '<p class="muted">No open feedback.</p>')}
{completed_fb_html}
{aged_fb_html}
</div></div></div>

<div class="panel" id="panel-commerce" role="tabpanel" hidden>
<div class="fgrid">
<div class="card"><h3>Revenue detail</h3>{rev_html}</div>
{etsy_card(d.get('etsy'))}
</div></div>

<div class="panel" id="panel-ops" role="tabpanel" hidden>
<div class="card">
<h3>Yesterday ({esc(ydata.get('date') or '—')})</h3>
{y_html or '<p class="muted small">Yesterday counts unavailable.</p>'}
<h3>Content queues</h3>
<p class="small">{queue_html or '<span class="muted">Queue files unreadable.</span>'}</p>
<h3>Automation health</h3>
<p class="small pulse-row">{auto_html or '<span class="muted">GitHub Actions status unavailable.</span>'}</p>
{dec_html}
<h3>All rule-based flags</h3>
<ul class="insights">{ins_html or '<li class="ins info">No flags today.</li>'}</ul>
</div></div>

<div class="panel" id="panel-ai" role="tabpanel" hidden>
<div class="card"><h3>Model narrative <span class="muted small">(optional commentary &#8212; the
cockpit above is computed deterministically and does not depend on it)</span></h3>
{narrative_html}</div></div>

</details>

<p class="foot">dashboard/generate_command_center.py &middot; data in command-center-data.json &middot;
manual publish: <code>python3 dashboard/generate_command_center.py --nas</code></p>
</main>{MAIL_SCRIPT}{tabs_js}</body></html>'''
    return html


def push_to_nas(html, data):
    """Publish to the NAS deck: a stable /live/ URL plus a dated archive copy.

    Called BEFORE the email so the link is already live when the mail lands.
    Only the two files written here go in the tar — index.html, artifacts/,
    data/ and server.py on the NAS are never touched.
    """
    dated = f'command-center-{data["meta"]["generated_date"]}.html'
    try:
        with tempfile.TemporaryDirectory() as tmp:
            live = os.path.join(tmp, 'public', 'live')
            reports = os.path.join(tmp, 'public', 'reports')
            os.makedirs(live)
            os.makedirs(reports)
            for path in (os.path.join(live, 'command-center.html'),
                         os.path.join(reports, dated)):
                with open(path, 'w') as fh:
                    fh.write(html)
            subprocess.run(
                ['sh', '-c',
                 f'tar czf - -C "{tmp}" public | '
                 f'ssh -o ConnectTimeout=15 -o BatchMode=yes {NAS_HOST} '
                 f'"cd {NAS_ROOT} && tar xzf -"'],
                check=True, capture_output=True, timeout=180)
        print(f'  NAS updated -> {NAS_BASE_URL}/live/command-center.html')
        return True
    except Exception as e:
        detail = getattr(e, 'stderr', b'') or str(e).encode()
        print(f'  NAS push FAILED: {detail.decode(errors="replace")[:300]}')
        return False


def email_report(data, html, nas_ok=False):
    """Email the dashboard to Brew (body = review + flags, full HTML attached).
    Used by the daily GitHub Action — the repo is PUBLIC, so the report is
    delivered by email instead of being committed."""
    import base64
    import requests
    resend_key = (SECRETS.get('resend') or {}).get('key', '')
    if not resend_key:
        print('  Email skipped: no resend key.')
        return
    sev_color = {'alert': '#dc2626', 'watch': '#d97706', 'good': '#16a34a', 'info': '#2563eb'}
    items = ''.join(
        f'<li style="margin:6px 0;padding:8px 12px;background:#f6f7f9;border-left:4px solid '
        f'{sev_color.get(i["severity"], "#999")};border-radius:4px">{esc(i["text"])}</li>'
        for i in data.get('insights', []))
    # Command Centre 2.0: the email opens with the same deterministic verdict
    # the page opens with, so a phone read and a desktop read agree.
    ex = data.get('executive') or {}
    ex_color = {'green': '#16a34a', 'blue': '#2563eb', 'amber': '#d97706', 'red': '#dc2626'}
    exec_html_block = ''
    if ex:
        # Plain concatenation throughout: no f-string nesting and no backslashes
        # inside f-string expressions, both of which are 3.12+ only. CI pins 3.11.
        accent = ex_color.get(ex.get('status'), '#2563eb')
        sentences = ' '.join(esc(b) for b in ex.get('brief', []))
        parts = [
            '<div style="border:1px solid #e5e7eb;border-left:6px solid ' + accent + ';'
            'border-radius:10px;padding:14px 16px;margin:0 0 16px;background:#fafafa">',
            '<p style="margin:0 0 8px;font-size:12px;font-weight:800;text-transform:uppercase;'
            'letter-spacing:.08em;color:' + accent + '">'
            + esc(ex.get('status_icon', '')) + ' ' + esc(ex.get('status_label', '')) + '</p>',
            '<p style="margin:0 0 10px;font-size:15px;line-height:1.6">' + sentences + '</p>',
        ]
        acts = ''.join('<li>' + esc(a) + '</li>' for a in ex.get('suggested_action', []))
        if acts:
            parts.append('<p style="margin:0 0 4px;font-size:12px;color:#555;font-weight:700">'
                         'SUGGESTED ACTION</p>'
                         '<ul style="margin:0 0 10px;padding-left:18px;font-size:14px">'
                         + acts + '</ul>')
        dno = ''.join('<li>' + esc(a) + '</li>' for a in (data.get('dont_overreact') or []))
        if dno:
            parts.append('<p style="margin:0 0 4px;font-size:12px;color:#555;font-weight:700">'
                         'DO NOT OVERREACT TO</p>'
                         '<ul style="margin:0;padding-left:18px;font-size:13px;color:#555">'
                         + dno + '</ul>')
        parts.append('</div>')
        exec_html_block = ''.join(parts)

    narrative = (data.get('analysis') or {}).get('narrative') or ''
    focus = (data.get('analysis') or {}).get('focus') or ''
    focus_tag = (f'<p style="color:#16a34a;font-size:11px;font-weight:700;text-transform:uppercase;'
                 f'letter-spacing:.8px;margin:0 0 8px">Daily focus · {esc(focus)}</p>') if focus else ''
    paras = ''.join(f'<p style="margin:0 0 12px">{esc(p.strip())}</p>'
                    for p in narrative.split('\n') if p.strip())

    # $1k pace line
    rev = data.get('revenue') or {}
    pace_html = ''
    if rev.get('configured') and not rev.get('error'):
        # Gross, collected and profit are three quantities. Profit is not
        # measured, so no percentage of the target is shown — the previous
        # "$201 pace vs $1k target" compared a gross pace against a profit goal.
        pace_html = (f'<p style="margin:0 0 12px;padding:8px 12px;background:#f0fdf4;'
                     f'border-left:4px solid #16a34a;border-radius:4px;font-size:14px">'
                     f'💰 MTD <b>${rev["mtd"]["gross"]:.2f}</b> gross · '
                     f'<b>${rev["mtd"]["net"]:.2f}</b> collected after refunds · '
                     f'{rev.get("days_left_in_month", "?")} days left.<br>'
                     f'<span style="color:#666;font-size:12px">Progress toward the '
                     f'$1,000/mo <b>net profit</b> target is <b>unavailable</b> — no cost feed '
                     f'exists, so profit is not measured. Collected revenue is an upper bound '
                     f'on it, not a substitute.</span></p>')

    # Yesterday strip
    y = data.get('yesterday') or {}
    y_html = ''
    if y and not y.get('error'):
        rev_y = rev.get('yesterday') or {}
        etsy_y = (data.get('etsy') or {}).get('yesterday') or {}
        cells = [
            f'{y.get("calc_sessions_cw", 0)}/{y.get("calc_sessions_kd", 0)} calc sessions (CW/KD)',
            f'{y.get("calc_emails_cw", 0) + y.get("calc_emails_kd", 0)} emails captured',
            f'{y.get("newsletter_signups_cw", 0) + y.get("newsletter_signups_kd", 0) + y.get("newsletter_signups_pd", 0)}'
            f' newsletter + '
            f'{y.get("drip_signups_cw", 0) + y.get("drip_signups_kd", 0) + y.get("drip_signups_pd", 0)}'
            f' drip signups',
        ]
        if rev_y:
            cells.append(f'${rev_y.get("net", 0):.2f} revenue')
        if etsy_y and etsy_y.get('views_delta') is not None:
            cells.append(f'{etsy_y["views_delta"]:+d} Etsy views')
        y_html = (f'<p style="margin:0 0 12px;font-size:13px;color:#444">'
                  f'<b>Yesterday:</b> {esc(" · ".join(cells))}</p>')

    # Automation health dots + queue depths
    dot_color = {'success': '#16a34a', 'failure': '#dc2626', 'stale': '#dc2626',
                 'never-ran': '#999', 'api-error': '#d97706', 'unknown': '#d97706'}
    auto_bits = ''.join(
        f'<span style="white-space:nowrap;margin-right:14px">'
        f'<span style="display:inline-block;width:9px;height:9px;border-radius:50%;'
        f'background:{dot_color.get(w.get("state"), "#d97706")};margin-right:4px"></span>'
        f'{esc(w["label"])}</span>'
        for w in (data.get('automation') or {}).get('workflows', []))
    qd = data.get('queues') or {}
    q_bits = []
    if qd and not qd.get('error'):
        for site, label in [('cw', 'CW'), ('kd', 'KD'), ('pd', 'PD')]:
            s = qd.get(site) or {}
            if s:
                n = s.get('ready', '?')
                style = 'color:#dc2626;font-weight:700' if n == 0 else ''
                q_bits.append(f'<span style="{style}">{label} posts: {n}</span>')
    pulse_html = ''
    if auto_bits or q_bits:
        pulse_html = (f'<p style="margin:0 0 4px;font-size:13px;color:#444">{auto_bits}</p>'
                      f'<p style="margin:0 0 12px;font-size:13px;color:#444">'
                      f'<b>Queues:</b> {" · ".join(q_bits)}</p>')

    # Weekly decision nudge (Mondays only, so it doesn't nag daily)
    dec_html = ''
    oldest = (data.get('decisions') or {}).get('oldest')
    if oldest and TODAY.weekday() == 0:
        dec_html = (f'<p style="margin:0 0 12px;padding:8px 12px;background:#fefce8;'
                    f'border-left:4px solid #d97706;border-radius:4px;font-size:13px">'
                    f'🧭 Oldest open decision: <b>{esc(oldest["title"])}</b> — waiting '
                    f'{oldest["age_days"]} days</p>')

    # Link first, attachment second. Apple Mail drops attachments into its own
    # sandboxed container, and macOS blocks file:// reads there — the link is the
    # copy that actually opens (2026-08-28).
    if nas_ok:
        nas_html = (f'<p style="margin:0 0 16px"><a href="{NAS_BASE_URL}/live/command-center.html" '
                    f'style="color:#0b57d0;font-weight:600">Open the full dashboard</a> '
                    f'<span style="color:#889">(on the NAS deck, also attached below)</span></p>')
    else:
        nas_html = ('<p style="color:#667;margin:0 0 16px">Full interactive dashboard attached '
                    '(open in a browser). NAS copy unavailable this run.</p>')
    body = f'''<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;
      margin:0 auto;color:#1a1a1a;font-size:15px;line-height:1.5">
      <h2 style="margin:0 0 4px">🎛️ Command Center — {esc(data['meta']['generated_date'])}</h2>
      {nas_html}
      {exec_html_block}
      {focus_tag}{paras}
      {pace_html}{y_html}{pulse_html}{dec_html}
      <ul style="list-style:none;padding:0;margin:16px 0">{items}</ul>
      <p style="color:#889;font-size:12px">Generated {esc(data['meta']['generated_at'])} PT ·
      dashboard/generate_command_center.py</p></div>'''
    resp = requests.post(
        'https://api.resend.com/emails',
        headers={'Authorization': f'Bearer {resend_key}', 'Content-Type': 'application/json'},
        json={'from': 'Command Center <newsletter@carnivoreweekly.com>',
              'to': [OWNER_ALERT_EMAIL],
              'subject': (f'{ex.get("status_icon", "🎛️")} Command Center — '
                          f'{data["meta"]["generated_date"]}'
                          + (f' · {ex["status_label"]}' if ex.get('status_label') else '')
                          + (f' · {focus}' if focus else '')),
              'html': body,
              'attachments': [{'filename': f'command-center-{data["meta"]["generated_date"]}.html',
                               'content': base64.b64encode(html.encode()).decode()}]},
        timeout=30)
    resp.raise_for_status()
    where = 'the owner' if SECRETS.get('owner_alert_email') else 'support@ (owner_alert_email is not set)'
    print(f'  Emailed to {where} (id {resp.json().get("id", "?")})')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--no-model', action='store_true',
                    help='Skip the AI narrative (rule-based insights only)')
    ap.add_argument('--email', action='store_true',
                    help='Also email the report to Brew via Resend')
    ap.add_argument('--nas', action='store_true',
                    help='Publish to the NAS deck before emailing (Mac cron only)')
    args = ap.parse_args()

    if not get_service_role_key():
        print('WARNING: no SUPABASE_SERVICE_ROLE_KEY (env or .env) — Supabase sections will fail.')

    data = collect(use_model=not args.no_model)

    html = render_html(data)
    with open(DATA_OUT, 'w') as fh:
        json.dump(data, fh, indent=1, default=str)
    with open(HTML_OUT, 'w') as fh:
        fh.write(html)
    nas_ok = push_to_nas(html, data) if args.nas else False
    if args.email:
        email_report(data, html, nas_ok=nas_ok)
    print(f'Done → {HTML_OUT}')


if __name__ == '__main__':
    main()
