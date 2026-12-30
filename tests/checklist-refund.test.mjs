/**
 * "Please refund me" on the turned-away screen (Brew, 2026-12-29). Money only ever goes
 * back to the card that paid, in full, once, and only for a buyer we turn away who has no
 * report. NO REAL REFUND: Stripe, Supabase and Resend are all pretend here.
 *
 * Run: node tests/checklist-refund.test.mjs
 */
import worker from '../api/calculator-api.js';
import { CHECKLIST_COPY } from '../api/health-checklist.js';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`); }
};

let n = 0;
/** A pretend world: one order, one Stripe checkout, and a log of what was asked of them. */
function world({ order = {}, form = {}, checkout = {}, report = false, refundReply, down = {} } = {}) {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const w = {
    id, refunds: [], emails: [], model: 0, savedReports: 0, moneyBack: false,
    order: {
      id, email: 'buyer@example.com', payment_status: 'completed', diet_type: 'Carnivore',
      stripe_session_id: 'cs_test_pretend', stripe_payment_intent_id: 'pi_pretend',
      form_data: {
        sex: 'female', age: 54, heightFeet: 5, heightInches: 5, weight: 186, goalWeight: 150, goal: 'lose', deficit: 20,
        diet: 'Carnivore', lifestyle: 'sedentary', exercise: '1-2', goals: ['weightloss'], medications: '', conditions: [],
        symptoms: [], healthChecklist: ['pregnant'], ...form,
      },
      ...order,
    },
  };
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
  w.fetch = async (url, opts = {}) => {
    const u = String(url), method = opts.method || 'GET';
    if (u.includes('anthropic')) { w.model++; w.onModel?.(); return json({ content: [{ text: 'Your daily numbers are listed below. Take these figures to your doctor before you start.' }] }); }
    if (u.includes('resend')) { w.emails.push(JSON.parse(opts.body)); return down.email ? json({}, 500) : json({ id: 'x' }); }
    if (u.includes('stripe.com/v1/checkout/sessions/')) {
      if (down.stripe) return json({ error: {} }, 500);
      return json({ client_reference_id: id, payment_status: 'paid', payment_intent: 'pi_pretend', amount_total: 2900, currency: 'usd', ...checkout });
    }
    if (u.endsWith('stripe.com/v1/refunds')) {
      w.refunds.push({ body: Object.fromEntries(new URLSearchParams(opts.body)), key: opts.headers['Idempotency-Key'] });
      if (refundReply) return refundReply(w);
      if (w.moneyBack) return json({ error: { code: 'charge_already_refunded' } }, 400);
      w.moneyBack = true;
      return json({ id: 're_pretend', status: 'succeeded', amount: 2900 });
    }
    if (u.includes('cw_assessment_sessions')) {
      if (method === 'PATCH') {
        if (down.close && opts.body.includes('"refunded"')) return json({}, 500);
        if (u.includes('payment_status=in.(completed,success)') && !['completed', 'success'].includes(w.order.payment_status)) return json([]);
        Object.assign(w.order, JSON.parse(opts.body));
      }
      return json([structuredClone(w.order)]);
    }
    if (u.includes('calculator_reports')) {
      if (method === 'POST') { w.savedReports++; return json([{ id: 'r' }], 201); }
      if (down.reports) return json({}, 500);
      return json(report ? [{ id: 'r', access_token: 'tok' }] : []);
    }
    return json([]);
  };
  return w;
}
const ENV = { SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'k', STRIPE_SECRET_KEY: 'sk_test_pretend', RESEND_API_KEY: 'k', OWNER_ALERT_EMAIL: 'owner@example.com' };
// The pretend world stays in place for the whole run: nothing here may ever reach the real one.
const say = [console.log, console.warn, console.error];
async function post(w, path, body) {
  globalThis.fetch = w.fetch; console.log = console.warn = console.error = () => {};
  try {
    const res = await worker.fetch(new Request(`https://api.test/api/v1/calculator/${path}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }), ENV, { waitUntil() {} });
    return { status: res.status, body: await res.json() };
  } finally { [console.log, console.warn, console.error] = say; }
}
const refund = (w, extra = {}) => post(w, 'refund', { assessment_id: w.id, ...extra });

// A. The person Brew described: turned away, one tap, all of the money back.
for (const [name, form] of [
  ['pregnant', {}], ['eating disorder', { healthChecklist: ['eating_disorder'] }], ['Jardiance ticked', { healthChecklist: ['sglt2'] }],
  ['Jardiance typed', { healthChecklist: ['none'], medications: 'Jardiance' }],
]) {
  const w = world({ form });
  const r = await refund(w);
  check(`A. ${name}: refunded`, r.status === 200 && r.body.status === 'refunded' && w.refunds.length === 1, `${r.status} ${JSON.stringify(r.body)}`);
  check(`A. ${name}: to the payment on the order, whole amount`, w.refunds[0]?.body.payment_intent === 'pi_pretend' && !('amount' in w.refunds[0].body));
  check(`A. ${name}: the order is closed`, w.order.payment_status === 'refunded');
}
{
  const w = world(); await refund(w);
  const e = JSON.stringify(w.emails[0] || {});
  check('A. Brew gets one note, with the amount', w.emails.length === 1 && w.emails[0].to[0] === 'owner@example.com' && e.includes('$29.00 USD'));
  check('A. the note carries no health answer and no buyer address', !/pregnan|anorex|jardiance|buyer@/i.test(e));
}

// B. Everyone else: no money moves.
const refusedNoMoney = async (name, w, status, code, extra) => {
  const r = await refund(w, extra);
  check(`B. ${name}`, r.status === status && r.body.code === code && w.refunds.length === 0 && w.order.payment_status !== 'refunded', `${r.status} ${r.body.code} refunds=${w.refunds.length}`);
  return r;
};
await refusedNoMoney('a buyer we did not turn away', world({ form: { healthChecklist: ['none'] } }), 403, 'REFUND_NOT_AVAILABLE');
await refusedNoMoney('insulin is not turned away', world({ form: { healthChecklist: ['none'], medications: 'insulin' } }), 403, 'REFUND_NOT_AVAILABLE');
await refusedNoMoney('answers sent with the button do not count, only saved ones', world({ form: { healthChecklist: ['none'] } }), 403, 'REFUND_NOT_AVAILABLE', { healthChecklist: ['pregnant'], data: { healthChecklist: ['pregnant'] } });
await refusedNoMoney('a report was already made', world({ report: true }), 409, 'REPORT_ALREADY_MADE');
await refusedNoMoney('never paid', world({ order: { payment_status: 'pending' } }), 402, 'PAYMENT_REQUIRED');
await refusedNoMoney('a gift', world({ order: { stripe_payment_intent_id: 'gift_abc' } }), 409, 'NOTHING_TO_REFUND');
await refusedNoMoney('a free code', world({ checkout: { payment_status: 'no_payment_required', payment_intent: null } }), 409, 'NOTHING_TO_REFUND');
await refusedNoMoney('the payment belongs to another order', world({ checkout: { client_reference_id: 'someone-else' } }), 502, 'REFUND_FAILED');
await refusedNoMoney('cannot tell whether a report exists', world({ down: { reports: true } }), 502, 'REFUND_FAILED');
await refusedNoMoney('Stripe is down', world({ down: { stripe: true } }), 502, 'REFUND_FAILED');
{
  const w = world(); const r = await post(w, 'refund', { assessment_id: "x' or 1=1" });
  check('B. a made-up order id', r.status === 400 && w.refunds.length === 0);
}

// C. Once only.
{
  const w = world(); await refund(w); const again = await refund(w);
  check('C. pressing twice is one refund', again.status === 200 && w.refunds.length === 1 && w.emails.length === 1, `refunds=${w.refunds.length}`);
}
{
  const w = world(); const [a, b] = await Promise.all([refund(w), refund(w)]);
  check('C. a double tap at the same instant: both share one Stripe key', a.status === 200 && b.status === 200 && new Set(w.refunds.map(r => r.key)).size === 1);
}
{
  const w = world({ down: { close: true } }); const r = await refund(w);
  check('C. refund sent but order not closed: buyer told yes, Brew told to check', r.status === 200 && /did not close/.test(w.emails[0]?.html || ''));
  const again = await refund(w);
  check('C. and pressing again does not pay twice', again.status === 200 && w.refunds.length === 2 && w.moneyBack === true);
}
{
  const w = world({ refundReply: () => new Response(JSON.stringify({ error: { code: 'api_error' } }), { status: 500 }) });
  const r = await refund(w);
  check('C. Stripe says no: buyer is told, order stays open to retry', r.status === 502 && r.body.message === CHECKLIST_COPY.refundFailed && w.order.payment_status === 'completed' && w.emails.length === 0);
}
{
  const w = world({ refundReply: () => new Response(JSON.stringify({ status: 'failed' })) });
  check('C. a failed refund is never called a refund', (await refund(w)).status === 502 && w.order.payment_status === 'completed');
}

// D. Refunded means no report.
{
  const w = world(); await refund(w);
  const s = await post(w, 'step/4', { assessment_id: w.id, data: { healthChecklist: ['none'] } });
  check('D. a refunded order cannot be re-opened', s.status === 403 && s.body.code === 'ORDER_REFUNDED' && w.order.payment_status === 'refunded', `${s.status} ${s.body.code}`);
  const i = await post(w, 'report/init', { session_id: w.id });
  check('D. and builds no report', i.status === 402 && w.model === 0 && w.savedReports === 0, `${i.status}`);
}
{
  const w = world({ form: { healthChecklist: ['none'] } });
  w.onModel = () => { w.order.payment_status = 'refunded'; };
  const i = await post(w, 'report/init', { session_id: w.id });
  check('D. refunded while the report was being written: not delivered', i.body.code === 'ORDER_REFUNDED' && w.savedReports === 0 && w.emails.length === 0, `${i.status} ${i.body.code}`);
}
{
  // The second tab read the order as paid, then the refund landed before it saved.
  const w = world({ form: { healthChecklist: ['none'] } }); const real = w.fetch;
  w.fetch = async (u, o) => { const r = await real(u, o); if (String(u).includes('calculator_reports')) w.order.payment_status = 'refunded'; return r; };
  const s = await post(w, 'step/4', { assessment_id: w.id, data: { healthChecklist: ['none'] } });
  check('D. a late save from a second tab does not mark it paid again', s.body.code === 'ORDER_REFUNDED' && w.order.payment_status === 'refunded', `${s.status} ${s.body.code}`);
}

console.log(`checklist-refund: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
