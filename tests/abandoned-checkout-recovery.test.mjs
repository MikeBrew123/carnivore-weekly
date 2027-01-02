#!/usr/bin/env node
/**
 * tests/abandoned-checkout-recovery.test.mjs
 *
 * Run it:
 *     node tests/abandoned-checkout-recovery.test.mjs
 *
 * No network, no database, no Stripe, no Resend. Exits non-zero on any failure.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 * ---------------------------------------------------------------------------
 * Until now nothing on either site contacted a person who started a checkout and
 * did not pay. The signal was not even received: neither webhook subscribed to
 * `checkout.session.expired`, so the abandonment was never written down, and by
 * the time anyone went looking Stripe's own Sessions had aged out of reach. The
 * one recovery play that ever ran (2026-07-09) was a person sending four emails
 * by hand with a coupon that expired a week later.
 *
 * The danger in building this is not that it fails to send. It is that it sends
 * to the wrong person. A recovery email is a sales email aimed at someone who
 * has already declined once, so every guard below is about NOT sending:
 *
 *   A  the kill switch holds: the abandonment is recorded, nothing is sent
 *   B  a real abandoner gets exactly one email, with their own saved answers behind it
 *   C  someone who paid in a LATER session is never told they did not finish
 *   D  a duplicate expiry event sends exactly one email
 *   E  an unsubscribe, a bounce or a spam complaint outranks the sale
 *   F  a suppression list that will not answer is treated as suppressed
 *   G  one email per person, ever, however many checkouts they abandon
 *   H  KetoDial, coach and shop checkouts are not touched
 *   I  the copy claims no payment, no discount and no deadline, and can be left
 *   J  an undecidable database fails loudly and is retried, not swallowed
 *   L  a recovery conversion is attributed end to end and never counted as organic
 *
 * THE HARD ONE IS C. Abandoning session A and paying in session B is an ordinary
 * sequence, and Stripe expires A afterwards, so the naive version emails a paying
 * customer to say they never finished.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const API = path.join(ROOT, 'api', 'calculator-api.js');
const worker = await import('file://' + API);
const handler = worker.default;
const {
  __test_buildRecoveryLink: buildRecoveryLink,
  __test_buildAbandonEmailBody: buildAbandonEmailBody,
  __test_ABANDON_EMAIL_SUBJECT: ABANDON_SUBJECT,
} = worker;

let passed = 0;
const failures = [];
const escapeForTest = (s) => String(s).replace(/&/g, '&amp;');
const check = (group, label, ok, detail = '') =>
  ok ? passed++ : failures.push({ group, label, detail });

const BASE_ENV = {
  SUPABASE_URL: 'https://supabase.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-test-key',
  STRIPE_WEBHOOK_SECRET: 'whsec_fixture',
  RESEND_API_KEY: 're_fixture',
};
const ON = { ...BASE_ENV, CW_ABANDON_RECOVERY_ENABLED: 'true' };

const ASSESSMENT_ID = '11111111-2222-4333-8444-555555555555';
const OTHER_ASSESSMENT_ID = '99999999-8888-4777-8666-555555555555';
const ABANDONER = 'left-the-checkout@example.invalid';
const CHECKOUT_ID = 'cs_test_abandon_fixture';

// The recovery epoch, read from the module rather than restated, so this suite cannot
// drift away from the constant it is meant to pin.
const { __test_ABANDON_RECOVERY_EPOCH_MS: EPOCH_MS } = worker;
const AFTER_EPOCH = Math.floor((EPOCH_MS + 60_000) / 1000);   // a minute after go-live
const BEFORE_EPOCH = Math.floor((EPOCH_MS - 60_000) / 1000);  // a minute before it

/** An expired Checkout Session as Stripe sends it for a CW report that was never paid. */
const expiredEvent = (overrides = {}, id = 'evt_abandon_1') => ({
  id,
  type: 'checkout.session.expired',
  data: {
    object: {
      id: CHECKOUT_ID,
      client_reference_id: ASSESSMENT_ID,
      customer_email: ABANDONER,
      amount_total: 2900,
      currency: 'usd',
      payment_status: 'unpaid',
      status: 'expired',
      created: AFTER_EPOCH,
      metadata: { assessment_session_id: ASSESSMENT_ID, email: ABANDONER },
      ...overrides,
    },
  },
});

function signedRequest(event, env) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const v1 = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${t}.${body}`).digest('hex');
  return new Request('https://api.test/webhook/stripe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'stripe-signature': `t=${t},v1=${v1}` },
    body,
  });
}

/**
 * A Supabase honest about the two things this feature turns on: the event table
 * enforces its unique id (so the marker really does deduplicate), and PostgREST
 * answers 200 with an empty array when a filter matches nothing.
 */
function makeWorld({
  assessmentStatus = 'pending',
  assessmentMissing = false,
  newsletterStatus = null,        // 'unsubscribed' | 'bounced' | 'complained'
  dripUnsubscribed = false,
  dripBouncedAt = null,
  suppressionLookupFails = false,
  priorMarkerForEmail = false,    // this address already got a recovery email
  resendStatus = 200,
  eventLookupFails = false,
  seedEvents = [],
} = {}) {
  const world = {
    events: new Set(seedEvents),
    assessment: assessmentMissing ? null
      : { id: ASSESSMENT_ID, email: ABANDONER, payment_status: assessmentStatus },
    resendCalls: [],
    calls: [],
  };

  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    world.calls.push({ url: u, method });

    if (u.includes('api.resend.com')) {
      const fail = resendStatus !== 200;
      world.resendCalls.push({
        body: JSON.parse(opts.body || '{}'),
        idempotencyKey: (opts.headers || {})['Idempotency-Key'],
        ok: !fail,
      });
      return fail
        ? { ok: false, status: resendStatus, text: async () => 'rejected', json: async () => ({}) }
        : { ok: true, status: 200, json: async () => ({ id: 'resend-msg-1' }) };
    }

    if (u.includes('/rest/v1/stripe_webhook_events')) {
      if (method === 'POST') {
        const row = JSON.parse(opts.body || '{}');
        if (world.events.has(row.stripe_event_id)) {
          return { ok: false, status: 409, text: async () => 'duplicate key' };
        }
        world.events.add(row.stripe_event_id);
        return { ok: true, status: 201, json: async () => ([row]), text: async () => '' };
      }
      if (eventLookupFails) return { ok: false, status: 503, json: async () => ({}), text: async () => 'down' };
      // The one-per-person lookup, keyed on event_type rather than a single id.
      if (u.includes('event_type=eq.cw_abandon_email_sent')) {
        return { ok: true, status: 200, json: async () => (priorMarkerForEmail ? [{ id: 'row' }] : []) };
      }
      const m = u.match(/stripe_event_id=eq\.([^&]+)/);
      const id = m ? decodeURIComponent(m[1]) : '';
      return { ok: true, status: 200, json: async () => (world.events.has(id) ? [{ id: 'row' }] : []) };
    }

    if (u.includes('/rest/v1/cw_assessment_sessions')) {
      // The by-email lookup that powers the one-per-person cap.
      if (u.includes('email=eq.')) {
        return { ok: true, status: 200, json: async () => ([{ id: ASSESSMENT_ID }, { id: OTHER_ASSESSMENT_ID }]) };
      }
      if (!u.includes(`id=eq.${encodeURIComponent(ASSESSMENT_ID)}`)) {
        world.unscopedAssessmentReads = (world.unscopedAssessmentReads || 0) + 1;
        return { ok: true, status: 200, json: async () => ([]) };
      }
      return { ok: true, status: 200, json: async () => (world.assessment ? [world.assessment] : []) };
    }

    if (u.includes('/rest/v1/newsletter_subscribers')) {
      if (suppressionLookupFails) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => (newsletterStatus ? [{ status: newsletterStatus }] : []) };
    }
    if (u.includes('/rest/v1/drip_subscribers')) {
      if (suppressionLookupFails) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => ([{ unsubscribed: dripUnsubscribed, bounced_at: dripBouncedAt }]) };
    }

    return { ok: true, status: 200, json: async () => ([]), text: async () => '' };
  };

  return world;
}

const realFetch = globalThis.fetch;
async function post(event, env) {
  try { return await handler.fetch(signedRequest(event, env), env, { waitUntil() {} }); }
  catch (e) { return { status: 0, error: e, json: async () => ({}) }; }
}

// ---------------------------------------------------------------------------
// A  The kill switch
// ---------------------------------------------------------------------------
{
  const world = makeWorld();
  const res = await post(expiredEvent(), BASE_ENV);  // flag absent
  check('A', 'the webhook accepts an expired checkout', res.status === 200, `status ${res.status}`);
  check('A', 'nothing is sent while the flag is off', world.resendCalls.length === 0,
    `${world.resendCalls.length} sends`);
  check('A', 'the abandonment is recorded anyway', world.events.has('evt_abandon_1'),
    `events: ${[...world.events].join(',')}`);
  check('A', 'no send marker is written', ![...world.events].some(e => e.startsWith('cw-abandon-email:')));
}

// ---------------------------------------------------------------------------
// B  A real abandoner
// ---------------------------------------------------------------------------
{
  const world = makeWorld();
  const res = await post(expiredEvent(), ON);
  const sent = world.resendCalls[0];
  check('B', 'the webhook succeeds', res.status === 200, `status ${res.status}`);
  check('B', 'exactly one email is sent', world.resendCalls.length === 1, `${world.resendCalls.length} sends`);
  check('B', 'it goes to the abandoner', sent && sent.body.to[0] === ABANDONER, sent && sent.body.to[0]);
  check('B', 'the subject is the approved one', sent && sent.body.subject === ABANDON_SUBJECT);
  check('B', 'the link carries their own assessment', sent && sent.body.text.includes(ASSESSMENT_ID));
  check('B', 'the link restores without claiming a payment',
    sent && sent.body.text.includes('payment=resume') && !sent.body.text.includes('payment=success'));
  check('B', 'the send is idempotent at Resend',
    sent && sent.idempotencyKey === `cw-abandon/${CHECKOUT_ID}`, sent && sent.idempotencyKey);
  check('B', 'a durable marker is written', [...world.events].includes(`cw-abandon-email:${CHECKOUT_ID}`),
    [...world.events].join(','));
  check('B', 'replies reach a person', sent && sent.body.reply_to === 'sarah@carnivoreweekly.com');
}

// ---------------------------------------------------------------------------
// C  They paid in a later session
// ---------------------------------------------------------------------------
for (const status of ['completed', 'success']) {
  const world = makeWorld({ assessmentStatus: status });
  const res = await post(expiredEvent(), ON);
  check('C', `a ${status} assessment is never told it did not finish`,
    world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
  check('C', `the webhook still succeeds for ${status}`, res.status === 200, `status ${res.status}`);
}
{
  const world = makeWorld({ assessmentMissing: true });
  await post(expiredEvent(), ON);
  check('C', 'no assessment row means no email', world.resendCalls.length === 0);
}

// ---------------------------------------------------------------------------
// D  A duplicate expiry event
// ---------------------------------------------------------------------------
{
  const world = makeWorld();
  await post(expiredEvent(), ON);
  await post(expiredEvent(), ON);           // Stripe redelivers the same event id
  check('D', 'a redelivered expiry sends exactly one email',
    world.resendCalls.length === 1, `${world.resendCalls.length} sends`);
}
{
  // A DIFFERENT Stripe event for the same checkout, which the event-id dedup misses.
  const world = makeWorld();
  await post(expiredEvent(), ON);
  await post(expiredEvent({}, 'evt_abandon_2'), ON);
  check('D', 'a second event for the same checkout sends nothing more',
    world.resendCalls.length === 1, `${world.resendCalls.length} sends`);
}

// ---------------------------------------------------------------------------
// E  Suppression outranks the sale
// ---------------------------------------------------------------------------
for (const [label, opts] of [
  ['an unsubscribed reader', { newsletterStatus: 'unsubscribed' }],
  ['a bounced address', { newsletterStatus: 'bounced' }],
  ['a spam complaint', { newsletterStatus: 'complained' }],
  ['a drip unsubscribe', { dripUnsubscribed: true }],
  ['a drip bounce', { dripBouncedAt: '2026-09-01T00:00:00Z' }],
]) {
  const world = makeWorld(opts);
  const res = await post(expiredEvent(), ON);
  check('E', `${label} is never emailed`, world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
  check('E', `${label} does not fail the webhook`, res.status === 200, `status ${res.status}`);
}

// ---------------------------------------------------------------------------
// F  Fail closed
// ---------------------------------------------------------------------------
{
  const world = makeWorld({ suppressionLookupFails: true });
  const res = await post(expiredEvent(), ON);
  check('F', 'an unreadable suppression list sends nothing',
    world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
  check('F', 'and does not wedge the webhook', res.status === 200, `status ${res.status}`);
}

// ---------------------------------------------------------------------------
// G  One per person, ever
// ---------------------------------------------------------------------------
{
  const world = makeWorld({ priorMarkerForEmail: true });
  await post(expiredEvent(), ON);
  check('G', 'a second abandoned checkout from the same person sends nothing',
    world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
}

// ---------------------------------------------------------------------------
// H  Other brands and products
// ---------------------------------------------------------------------------
{
  const world = makeWorld();
  const res = await post(
    expiredEvent({ client_reference_id: null, metadata: {}, customer_email: 'kd-shopper@example.invalid' }),
    ON
  );
  check('H', 'a checkout with no assessment reference is left alone',
    world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
  check('H', 'and is acknowledged', res.status === 200, `status ${res.status}`);
  check('H', 'and no assessment is read on a guess', !world.unscopedAssessmentReads);
}

// ---------------------------------------------------------------------------
// H2  Historical isolation: flipping the flag cannot reach backwards
// ---------------------------------------------------------------------------
{
  const world = makeWorld();
  const res = await post(expiredEvent({ created: BEFORE_EPOCH }), ON);
  check('H2', 'a checkout created before the epoch is never emailed',
    world.resendCalls.length === 0, `${world.resendCalls.length} sends`);
  check('H2', 'and is still acknowledged', res.status === 200, `status ${res.status}`);
  check('H2', 'and no marker is written', ![...world.events].some(e => e.startsWith('cw-abandon-email:')));
}
{
  // The five known historical abandoners are months old. Any replay of one of their
  // sessions lands here, whatever every other gate says.
  const world = makeWorld();
  const julySession = Math.floor(Date.parse('2026-07-09T12:00:00Z') / 1000);
  await post(expiredEvent({ created: julySession }), ON);
  check('H2', 'a July abandonment replayed today sends nothing', world.resendCalls.length === 0,
    `${world.resendCalls.length} sends`);
}
{
  // An event we cannot date is an event we cannot prove is new.
  const world = makeWorld();
  await post(expiredEvent({ created: undefined }), ON);
  check('H2', 'a Session with no creation time is refused', world.resendCalls.length === 0,
    `${world.resendCalls.length} sends`);
}
{
  const world = makeWorld();
  await post(expiredEvent({ created: AFTER_EPOCH }), ON);
  check('H2', 'a checkout created after the epoch is still eligible',
    world.resendCalls.length === 1, `${world.resendCalls.length} sends`);
}
{
  const epoch = new Date(EPOCH_MS);
  check('H2', 'the epoch is not in the past relative to the infrastructure go-live',
    EPOCH_MS >= Date.parse('2026-09-13T15:27:00Z'), epoch.toISOString());
  check('H2', 'the epoch excludes every pre-deployment abandonment',
    EPOCH_MS > Date.parse('2026-09-13T00:00:00Z'), epoch.toISOString());
}

// ---------------------------------------------------------------------------
// I  The copy
// ---------------------------------------------------------------------------
{
  const link = buildRecoveryLink(ASSESSMENT_ID);
  const unsub = 'https://api.test/api/v1/unsubscribe?email=x&site=cw';
  const { text, html } = buildAbandonEmailBody(link, unsub);
  const body = `${text}\n${html}`.toLowerCase();

  check('I', 'it never claims a payment happened', !/payment went through|you paid|your purchase/.test(body));
  check('I', 'it says nothing was charged', /nothing was charged/.test(body));
  check('I', 'it offers no discount', !/%\s*off|discount|coupon|promo code/.test(body));
  check('I', 'it sets no deadline', !/expires|last chance|only \d+ (hours|days)|act now|hurry/.test(body));
  check('I', 'it does not claim a report exists', !/your report is ready|download your report/.test(body));
  check('I', 'it can be left', /unsubscribe/.test(body));
  check('I', 'the unsubscribe is site-scoped to cw', html.includes('site=cw'));
  check('I', 'the link is the resume link, not a checkout', link.includes('payment=resume') && !link.includes('stripe'));
  check('I', 'the subject promises nothing', !/free|%|now|last/i.test(ABANDON_SUBJECT), ABANDON_SUBJECT);
  check('I', 'no em dashes in customer copy', !text.includes('—') && !html.includes('—'));

  // Brew's approved short copy (2026-10-12). Pin the lines that carry a promise.
  check('I', 'it does not name the fat-loss-only stall section',
    !/stall|scale stops moving|plateau/i.test(body));
  check('I', 'it ties the plan to their own numbers and goal', /your own numbers and goal/.test(body));
  check('I', 'it names the price and what it buys',
    /the \$29 plan gives you 30 days of meals and weekly grocery lists/.test(body));
  check('I', 'it invites a reply', /just reply\. i read every message\./.test(body));
  check('I', 'it does not promise to fix a payment problem',
    !/i'll sort it out|i will sort it out|we'll fix|i'll fix/.test(body));
  check('I', 'the old long-form copy is gone',
    !/one honest note|no hard feelings|replaced with a plain explanation/.test(body));
  check('I', 'the button and fallback link are both present',
    html.includes('Back to your results') && html.includes(escapeForTest(link)));
  check('I', 'it is signed by Sarah', /sarah\s*(<br>|\n\n)carnivore weekly/.test(body));
}

// ---------------------------------------------------------------------------
// J  An undecidable database
// ---------------------------------------------------------------------------
{
  const world = makeWorld({ eventLookupFails: true });
  const res = await post(expiredEvent(), ON);
  check('J', 'an unreadable marker table fails loudly so Stripe retries',
    res.status === 500, `status ${res.status}`);
  check('J', 'and sends nothing in the meantime', world.resendCalls.length === 0);
}
{
  // The retry Stripe then makes lands on the duplicate path, because the event row
  // was written before the failure. Without a retry there it would be swallowed.
  const world = makeWorld({ seedEvents: ['evt_abandon_1'] });
  const res = await post(expiredEvent(), ON);
  check('J', 'the duplicate path retries the recovery', world.resendCalls.length === 1,
    `${world.resendCalls.length} sends`);
  check('J', 'and acknowledges once it succeeds', res.status === 200, `status ${res.status}`);
}
{
  // A Resend rejection of THIS message is not worth days of Stripe retries.
  for (const status of [400, 422, 502]) {
    const world = makeWorld({ resendStatus: status });
    const res = await post(expiredEvent(), ON);
    check('J', `a Resend ${status} does not wedge the webhook`, res.status === 200, `status ${res.status}`);
    check('J', `a Resend ${status} writes no success marker`,
      ![...world.events].some(e => e.startsWith('cw-abandon-email:')));
  }
}

// ---------------------------------------------------------------------------
// L  Recovery-source attribution (2026-09-27)
//
// Sending was re-disabled because a reader who came back through the recovery link
// and bought was indistinguishable from an organic bridge-offer conversion. These pin
// every hop of the source: link, browser, /create-checkout, Stripe metadata,
// completion, and our own database.
// ---------------------------------------------------------------------------
const {
  __test_normalizeAcquisitionSource: normalizeSource,
  __test_RECOVERY_SOURCE: RECOVERY_SOURCE,
} = worker;
{
  const world = makeWorld();
  await post(expiredEvent(), ON);
  const sent = world.resendCalls[0];
  const link = new URL(buildRecoveryLink(ASSESSMENT_ID, CHECKOUT_ID));
  check('L', 'the recovery source is the allowlisted value', RECOVERY_SOURCE === 'abandon_recovery');
  check('L', 'the link carries the source marker', link.searchParams.get('src') === 'abandon_recovery');
  check('L', 'the link carries the expired checkout it recovers', link.searchParams.get('rc') === CHECKOUT_ID);
  check('L', 'the link carries the recovery UTM campaign for GA4 session attribution',
    link.searchParams.get('utm_campaign') === 'abandon_recovery' && link.searchParams.get('utm_medium') === 'email');
  check('L', 'the link still restores without claiming a payment',
    link.searchParams.get('payment') === 'resume' && link.searchParams.get('session_id') === ASSESSMENT_ID);
  check('L', 'the email that actually goes out carries the marker and the checkout id',
    sent && sent.body.text.includes('src=abandon_recovery') && sent.body.text.includes(`rc=${CHECKOUT_ID}`));
  check('L', 'an unknown source is dropped, never stored',
    normalizeSource('facebook') === null && normalizeSource('') === null && normalizeSource(undefined) === null);
  check('L', 'a bad checkout ref is left off the link',
    !new URL(buildRecoveryLink(ASSESSMENT_ID, 'javascript:alert(1)')).searchParams.has('rc'));
}

// /create-checkout: the source reaches the NEW Stripe Checkout Session.
async function createCheckout(extra) {
  const stripeBodies = [];
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.stripe.com/v1/checkout/sessions')) {
      stripeBodies.push(new URLSearchParams(opts.body || ''));
      const txt = JSON.stringify({ id: 'cs_test_new_checkout', url: 'https://stripe.test/pay' });
      return { ok: true, status: 200, text: async () => txt, json: async () => JSON.parse(txt) };
    }
    if (u.includes('/rest/v1/cw_assessment_sessions') && (opts.method || 'GET') === 'POST') {
      return { ok: true, status: 201, json: async () => ([{ id: ASSESSMENT_ID }]), text: async () => '' };
    }
    return { ok: true, status: 200, json: async () => ([]), text: async () => '' };
  };
  const req = new Request('https://api.test/create-checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'returning-reader@example.invalid', first_name: 'Rae', tier_id: 'bundle', amount: 2900,
      form_data: {
        sex: 'female', age: 44, heightFeet: 5, heightInches: 6, weight: 170,
        lifestyle: 'moderate', exercise: '3-4', deficit: 15, diet: 'Carnivore', goal: 'lose',
        goals: ['energy'], email: 'returning-reader@example.invalid', firstName: 'Rae',
      },
      session_token: 'calc-token-fixture',
      ...extra,
    }),
  });
  const res = await handler.fetch(req, { ...BASE_ENV, STRIPE_SECRET_KEY: 'sk_test_fixture' }, { waitUntil() {} });
  return { res, body: stripeBodies[0] };
}
{
  const { res, body } = await createCheckout({ acquisition_source: 'abandon_recovery', recovered_from_checkout: CHECKOUT_ID });
  check('L', 'a recovery checkout is created', res.ok && !!body, `status ${res.status}`);
  check('L', 'Stripe metadata carries the acquisition source',
    body && body.get('metadata[acquisition_source]') === 'abandon_recovery', body && body.toString().slice(0, 200));
  check('L', 'Stripe metadata carries the recovered checkout id',
    body && body.get('metadata[recovered_from_checkout]') === CHECKOUT_ID);
  check('L', 'the success URL brings the source back to the page',
    body && body.get('success_url').includes('src=abandon_recovery') && body.get('success_url').endsWith('#payment-success'));
  check('L', 'the cancel URL keeps the source for a retry',
    body && body.get('cancel_url').includes('src=abandon_recovery'));
}
{
  const { body } = await createCheckout({});
  check('L', 'an organic checkout carries no acquisition source',
    body && !body.has('metadata[acquisition_source]') && !body.get('success_url').includes('src='));
}
{
  const { body } = await createCheckout({ acquisition_source: 'made_up', recovered_from_checkout: CHECKOUT_ID });
  check('L', 'an unknown source is not stored on Stripe',
    body && !body.has('metadata[acquisition_source]') && !body.has('metadata[recovered_from_checkout]'));
}
{
  const { body } = await createCheckout({ acquisition_source: 'abandon_recovery', recovered_from_checkout: 'not-a-checkout' });
  check('L', 'a malformed checkout ref is dropped but the source is kept',
    body && body.get('metadata[acquisition_source]') === 'abandon_recovery' && !body.has('metadata[recovered_from_checkout]'));
}

// Completion: the recovery conversion is persisted in our own database.
const completedEvent = (metadata, id = 'evt_paid_1') => ({
  id,
  type: 'checkout.session.completed',
  data: {
    object: {
      id: 'cs_test_new_checkout',
      client_reference_id: ASSESSMENT_ID,
      customer_email: ABANDONER,
      amount_total: 2900,
      currency: 'usd',
      payment_status: 'paid',
      payment_intent: 'pi_fixture',
      created: AFTER_EPOCH,
      metadata: { assessment_session_id: ASSESSMENT_ID, email: ABANDONER, ...metadata },
    },
  },
});
const RECOVERY_MARKER = 'cw-recovery-conversion:cs_test_new_checkout';
const recoveryMarkers = world => [...world.events].filter(e => e.startsWith('cw-recovery-conversion:'));
{
  const world = makeWorld({ assessmentStatus: 'completed' });
  let marker = null;
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('/rest/v1/stripe_webhook_events') && opts.method === 'POST') {
      const row = JSON.parse(opts.body || '{}');
      if (row.event_type === 'cw_abandon_recovery_conversion') marker = row;
    }
    return inner(url, opts);
  };
  const res = await post(completedEvent({ acquisition_source: 'abandon_recovery', recovered_from_checkout: CHECKOUT_ID }), ON);
  check('L', 'a recovery-sourced purchase is acknowledged', res.status === 200, `status ${res.status}`);
  check('L', 'the recovery conversion is persisted', !!marker && world.events.has(RECOVERY_MARKER),
    [...world.events].join(','));
  check('L', 'it is keyed on the paid assessment and carries the amount',
    marker && marker.session_id === ASSESSMENT_ID && marker.amount_cents === 2900, JSON.stringify(marker));
  await post(completedEvent({ acquisition_source: 'abandon_recovery' }), ON);   // Stripe redelivers
  check('L', 'a redelivered completion does not double the recovery line',
    recoveryMarkers(world).length === 1, `${recoveryMarkers(world).length} markers`);
}
{
  const world = makeWorld({ assessmentStatus: 'completed' });
  const res = await post(completedEvent({}), ON);
  check('L', 'an organic purchase is acknowledged', res.status === 200, `status ${res.status}`);
  check('L', 'an organic purchase writes no recovery conversion', recoveryMarkers(world).length === 0);
}
{
  const world = makeWorld({ assessmentStatus: 'completed' });
  await post(completedEvent({ acquisition_source: 'somebody_elses_campaign' }), ON);
  check('L', 'an unknown source on a completed session is not counted as recovery',
    recoveryMarkers(world).length === 0);
}
{
  // The duplicate path repairs a marker the first delivery never wrote.
  const world = makeWorld({ assessmentStatus: 'completed', seedEvents: ['evt_paid_1'] });
  const res = await post(completedEvent({ acquisition_source: 'abandon_recovery' }), ON);
  check('L', 'a retried completion records a missing recovery conversion',
    res.status === 200 && world.events.has(RECOVERY_MARKER), `status ${res.status}`);
}
{
  // The marker is bookkeeping: a database that refuses it never fails fulfilment.
  const world = makeWorld({ assessmentStatus: 'completed' });
  const inner = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    if (String(url).includes('/rest/v1/stripe_webhook_events') && opts.method === 'POST'
        && JSON.parse(opts.body || '{}').event_type === 'cw_abandon_recovery_conversion') {
      return { ok: false, status: 503, text: async () => 'down', json: async () => ({}) };
    }
    return inner(url, opts);
  };
  const res = await post(completedEvent({ acquisition_source: 'abandon_recovery' }), ON);
  check('L', 'a failed recovery marker never fails the purchase webhook', res.status === 200, `status ${res.status}`);
  check('L', 'and the customer still gets their way back', world.resendCalls.length >= 1,
    `${world.resendCalls.length} sends`);
}
{
  // Front end: the source is read on arrival and reaches GA4 and the checkout call.
  const read = rel => fs.readFileSync(path.join(ROOT, 'calculator2-demo', 'src', rel), 'utf8');
  const lib = read('lib/acquisitionSource.ts');
  const app = read('App.tsx');
  const modal = read('components/ui/StripePaymentModal.tsx');
  const calc = read('components/calculator/CalculatorApp.tsx');
  const near = (text, marker, span) => text.slice(text.indexOf(marker), text.indexOf(marker) + span);
  check('L', 'the front end allowlists the same source', lib.includes("RECOVERY_SOURCE = 'abandon_recovery'"));
  check('L', 'the source survives the Stripe round trip in session storage', lib.includes('sessionStorage'));
  check('L', 'the app captures the source on arrival', app.includes('captureAcquisitionSource()'));
  check('L', 'a recovery arrival fires its own landing event', app.includes("'calculator_recovery_landing'"));
  check('L', 'payment_modal_opened is tagged',
    near(modal, "'calculator_payment_modal_opened'", 200).includes('acquisitionGaParams()'));
  check('L', 'begin_checkout is tagged', near(modal, "'begin_checkout'", 400).includes('acquisitionGaParams()'));
  check('L', 'the source is posted to /create-checkout', modal.includes('...acquisitionCheckoutFields()'));
  check('L', 'the browser purchase event is tagged', near(calc, "'purchase'", 500).includes('acquisitionGaParams()'));
  const src = fs.readFileSync(API, 'utf8');
  check('L', 'the server purchase event is tagged',
    /source: 'stripe_webhook',[\s\S]{0,200}acquisition_source/.test(src));
  const bundleRef = fs.readFileSync(path.join(ROOT, 'public', 'calculator.html'), 'utf8')
    .match(/assets\/calculator2\/assets\/(index-[^'"]+\.js)/);
  const bundle = bundleRef && fs.readFileSync(path.join(ROOT, 'public', 'assets', 'calculator2', 'assets', bundleRef[1]), 'utf8');
  check('L', 'the committed bundle customers load contains the attribution',
    !!bundle && bundle.includes('cw_acquisition_source') && bundle.includes('calculator_recovery_landing'),
    bundleRef ? bundleRef[1] : 'no bundle ref');
}

// ---------------------------------------------------------------------------
// Source-level guards
// ---------------------------------------------------------------------------
{
  const src = fs.readFileSync(API, 'utf8');
  check('K', 'the expired event is subscribed', src.includes("'checkout.session.expired'"));
  check('K', 'the send is behind a flag', src.includes("env.CW_ABANDON_RECOVERY_ENABLED !== 'true'"));
  check('K', 'the historical epoch is a hard constant', src.includes('ABANDON_RECOVERY_EPOCH_MS'));
  // Scoped to the function body: `cw_assessment_sessions?id=eq.` also appears in
  // unrelated helpers earlier in the file, so a whole-file indexOf proves nothing.
  const fnStart = src.indexOf('async function sendAbandonRecoveryIfOwed');
  const fnEnd = src.indexOf('\nasync function handleStripeWebhook');
  const fn = src.slice(fnStart, fnEnd);
  check('K', 'the epoch gate lives inside the send function', fn.includes('before-recovery-epoch'));
  check('K', 'the epoch gate runs before any database lookup',
    fn.indexOf('before-recovery-epoch') < fn.indexOf('cw_assessment_sessions?id=eq.'));
  check('K', 'the epoch gate runs before the marker lookup',
    fn.indexOf('before-recovery-epoch') < fn.indexOf('stripe_webhook_events?stripe_event_id=eq.'));

  // The whole isolation argument rests on this: recovery is reachable ONLY from a live
  // webhook event. No recovery cron, no sweep, no backfill, so flipping the flag
  // has nothing old to act on.
  // One cron exists (2027-01-02): it finishes unsubscribes that did not save. Its
  // body is pinned so nothing about recovery can ride along on it.
  const cron = src.match(/\n  async scheduled\(event, env, ctx\) \{\n([\s\S]*?)\n  \},\n/)?.[1] || '';
  check('K', 'the only scheduled handler retries unsubscribes and nothing else',
    (src.match(/\basync scheduled\s*\(|\n\s*scheduled\s*\(/g) || []).length === 1 && cron.includes('retryPendingUnsubscribes(') && !/recovery|abandon|handle[A-Z]/i.test(cron), cron);
  const callSites = (src.match(/await sendAbandonRecoveryIfOwed\(/g) || []).length;
  check('K', 'recovery has exactly two call sites, both in the webhook', callSites === 2,
    `${callSites} call sites`);
  const webhookFn = src.slice(src.indexOf('async function handleStripeWebhook'));
  check('K', 'both call sites are inside handleStripeWebhook',
    (webhookFn.match(/await sendAbandonRecoveryIfOwed\(/g) || []).length === 2);
  check('K', 'payment_status is re-read before sending', src.includes("if (status === 'completed' || status === 'success') return { skipped: 'already-paid' }"));
  const app = fs.readFileSync(path.join(ROOT, 'calculator2-demo', 'src', 'App.tsx'), 'utf8');
  check('K', 'the front end restores a resume link', app.includes("payment === 'resume'"));
  check('K', 'and lands them on their results', app.includes('setCurrentStep(3)'));
  const store = fs.readFileSync(path.join(ROOT, 'calculator2-demo', 'src', 'hooks', 'usePaymentState.ts'), 'utf8');
  check('K', "'resume' is never treated as a completed payment",
    !store.includes("=== 'resume'"));
}

globalThis.fetch = realFetch;

console.log(`\nabandoned-checkout recovery: ${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.error(`  FAIL [${f.group}] ${f.label}${f.detail ? ` (${f.detail})` : ''}`);
  process.exit(1);
}
