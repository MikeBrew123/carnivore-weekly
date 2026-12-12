#!/usr/bin/env node
/**
 * tests/etsy-coupon-autoapply.test.mjs  (rewritten for direct checkout, Phase 1, 2026-12-11)
 *
 *     node tests/etsy-coupon-autoapply.test.mjs [--headed]
 *
 * The $29 buttons now go straight to Stripe: no payment window. A discount code
 * from the landing URL (?coupon=ETSY50 from an Etsy card, ?coupon=WEEK1-XXXXX from
 * the day-7 email, a gift code) is kept for the tab and sent with the checkout.
 * On the SHIPPED bundle (whatever public/calculator.html names), in a real browser:
 *
 *  D1 no code: one click on the bridge button sends ONE create-checkout, coupon_code
 *     null, amount 2900, the Step 1 email; no payment window ever appears
 *  D2 the page then goes to the Stripe URL the server returned
 *  D3 begin_checkout is sent once, value 29, as a beacon, before the redirect
 *  E1 ?coupon=ETSY50: "saved" note beside both buttons; create-checkout carries
 *     coupon_code ETSY50, discount 50, amount 1450
 *  E2 ?coupon=etsy50 (lowercase): same, uppercased
 *  W1 ?coupon=WEEK1-TEST1 (valid day-7 code): applied too (Brew 2026-12-11; it used
 *     to be prefill-only, and readers had to press Apply)
 *  X1 ?coupon=WEEK1-OLD99 (expired): 48-hour note, the code is cleared, and the
 *     next click is a plain $29 checkout (coupon_code null) instead of a loop
 *  S1 code survives a reload of the page (sessionStorage)
 *  R1-R3 server refusals (under 18, calorie target suppressed, goal conflict): the
 *     plain-English message shows beside the clicked button, no navigation, button
 *     usable again (R3 no longer shows the server's log-style goal message)
 *  Gemini audit fixes (2026-12-12):
 *  P1 a valid code shows the real price ("Your price at checkout is $14.50")
 *  X1 the expired note sits ABOVE each $29 button, so "Click below" is true
 *  X2 a code that expires between page load and click: note appears above the
 *     clicked button, nothing navigates, the next click is a plain $29 checkout
 *  U1 /validate-coupon unreachable: code still sent, plain saved note (no price),
 *     and the recorded price is Stripe's own total, not $29
 *  O1 tapping the blurred meals scrolls to the final $29 card; no checkout starts
 *
 * Nothing leaves the machine: the worker is fully intercepted, Google blocked,
 * every other host refused. Exits non-zero on any failure.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname);
const PUBLIC = path.join(ROOT, 'public');
const pwCandidates = [
  path.join(ROOT, 'node_modules', 'playwright', 'index.mjs'),
  path.join(ROOT, '..', '..', '..', 'node_modules', 'playwright', 'index.mjs'),
];
const pwPath = pwCandidates.find(p => fs.existsSync(p));
if (!pwPath) { console.error('playwright not found'); process.exit(2); }
const { chromium } = await import(pwPath);

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath === '/stripe-stub') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<!doctype html><title>stripe stub</title><p>stripe stub</p>');
    return;
  }
  const file = path.join(PUBLIC, urlPath);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const results = [];
const check = (label, ok, detail = '') => {
  results.push({ label, ok });
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail ? ` | ${detail}` : ''}`);
};

const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });

// Real worker shapes: /validate-coupon 200 {code, percent, amount_off} or 400 INVALID_COUPON.
const VALID = { ETSY50: 50, ETSY50R: 50, 'WEEK1-TEST1': 50 };

/**
 * checkoutReply: function(body, n) -> [status, json]. Default: success with a Stripe-like URL.
 */
async function newSession({ checkoutReply, validateReply } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const worker = { validate: [], checkout: [], blocked: [] };
  // Record every gtag call in sessionStorage so it survives the redirect (same origin).
  await context.addInitScript(() => {
    const log = (args) => {
      try {
        const a = Array.from(args);
        if (a[0] !== 'event') return;
        const prev = JSON.parse(sessionStorage.getItem('__ga_events') || '[]');
        const p = a[2] || {};
        prev.push({ name: a[1], value: p.value, coupon: p.coupon, transport_type: p.transport_type, has_callback: typeof p.event_callback === 'function' });
        sessionStorage.setItem('__ga_events', JSON.stringify(prev));
      } catch { /* test hook only */ }
    };
    window.dataLayer = window.dataLayer || [];
    const orig = window.dataLayer.push.bind(window.dataLayer);
    window.dataLayer.push = function (...items) { items.forEach(log); return orig(...items); };
    let real;
    Object.defineProperty(window, 'gtag', {
      configurable: true,
      get() { return real ? function () { log(arguments); return real.apply(this, arguments); } : undefined; },
      set(v) { real = v; },
    });
  });
  await context.route(url => !/^http:\/\/127\.0\.0\.1[:/]/.test(url.toString()), async route => {
    const url = route.request().url();
    if (/googletagmanager|google-analytics|doubleclick|googleadservices/.test(url)) return route.abort();
    if (url.includes('carnivore-report-api-production.iambrew.workers.dev')) {
      const u = new URL(url);
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (u.pathname === '/validate-coupon') {
        const body = JSON.parse(route.request().postData() || '{}');
        worker.validate.push(body.code);
        if (validateReply) { const [st, rb] = validateReply(body, worker.validate.length); return json(st, rb); }
        return body.code in VALID
          ? json(200, { code: body.code, stripe_coupon_id: 'x', percent: VALID[body.code], amount_off: 0, description: body.code })
          : json(400, { code: 'INVALID_COUPON', message: 'Coupon code not found or expired' });
      }
      if (u.pathname === '/create-checkout') {
        const body = JSON.parse(route.request().postData() || '{}');
        worker.checkout.push(body);
        const [status, reply] = checkoutReply
          ? checkoutReply(body, worker.checkout.length)
          : [200, { success: true, url: `${base}/stripe-stub?cs=test_${worker.checkout.length}`, session_uuid: 'test-uuid' }];
        return json(status, reply);
      }
      if (u.pathname === '/api/v1/calculator/session') return json(200, { session_token: 'test-token', token: 'test-token', session_id: 'test-session' });
      return json(200, {});
    }
    worker.blocked.push(url.slice(0, 80));
    return route.abort();
  });
  const page = await context.newPage();
  return { context, page, worker };
}

async function walk(page, query) {
  await page.goto(`${base}/calculator.html${query}`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#root input[name="email"]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.locator('#root input[name="email"]').pressSequentially('direct-checkout-test@example.com', { delay: 10 });
  await page.locator('#root input[name="email"]').blur();
  await page.locator('#root input[name="sex"][value="female"]').check();
  await page.locator('#root input[name="age"]').pressSequentially('54');
  await page.locator('#root input[name="heightFeet"]').pressSequentially('5');
  await page.locator('#root input[name="heightInches"]').pressSequentially('5');
  await page.locator('#root input[name="weight"]').pressSequentially('186');
  await page.getByRole('button', { name: /Continue to Next Step/i }).click();
  await page.waitForSelector('select[name="lifestyle"]', { timeout: 10000 });
  await page.selectOption('select[name="lifestyle"]', 'sedentary');
  await page.selectOption('select[name="exercise"]', '1-2');
  await page.locator('#root input[name="goal"][value="maintain"]').check();
  await page.selectOption('select[name="diet"]', 'carnivore');
  await page.getByRole('button', { name: /See Your Results/i }).click();
  await page.waitForFunction(() => /Your Personalized/.test(document.getElementById('root').innerText), null, { timeout: 20000 });
  await page.waitForTimeout(800); // let the stored-code check settle
}

const bridgeButton = (page) => page.locator('#root button', { hasText: /Get My 30-Day Plan for \$29/ }).first();
const rootText = (page) => page.evaluate(() => document.getElementById('root').innerText);
const fixedOverlay = (page) => page.evaluate(() => [...document.querySelectorAll('body *')].some(
  (e) => getComputedStyle(e).position === 'fixed' && getComputedStyle(e).zIndex === '10000'));
// Every coupon note must sit directly above a $29 button (its copy says "click below").
const notesAboveButtons = (page) => page.evaluate(() => {
  const notes = [...document.querySelectorAll('#root [data-testid="coupon-note"]')];
  if (!notes.length) return false;
  return notes.every((n) => {
    const next = n.nextElementSibling;
    return next && next.tagName === 'BUTTON' && /\$29/.test(next.innerText)
      && n.getBoundingClientRect().bottom <= next.getBoundingClientRect().top + 1;
  });
});
async function waitFor(fn, ms = 6000) {
  for (let t = 0; t < ms; t += 100) { if (await fn()) return true; await new Promise(r => setTimeout(r, 100)); }
  return false;
}

// D1-D3: no code, one click, straight to Stripe
{
  const s = await newSession();
  await walk(s.page, '');
  await bridgeButton(s.page).click();
  const navigated = await waitFor(async () => /\/stripe-stub/.test(s.page.url()));
  const co = s.worker.checkout[0];
  check('D1 one click sends one create-checkout: coupon null, amount 2900, Step 1 email',
    s.worker.checkout.length === 1 && co.coupon_code === null && co.amount === 2900
      && co.email === 'direct-checkout-test@example.com' && s.worker.validate.length === 0,
    JSON.stringify({ n: s.worker.checkout.length, co: co && { coupon_code: co.coupon_code, amount: co.amount }, validate: s.worker.validate }));
  check('D2 page goes to the Stripe URL the server returned', navigated, s.page.url());
  const ev = await s.page.evaluate(() => JSON.parse(sessionStorage.getItem('__ga_events') || '[]'));
  const bc = ev.filter(e => e.name === 'begin_checkout');
  check('D3 begin_checkout sent once, value 29, as a beacon with a callback',
    bc.length === 1 && bc[0].value === 29 && bc[0].transport_type === 'beacon' && bc[0].has_callback,
    JSON.stringify(bc));
  check('D3 no payment-window event', !ev.some(e => e.name === 'calculator_payment_modal_opened'), JSON.stringify(ev.map(e => e.name)));
  await s.context.close();
}

// E1, E2, W1: valid URL codes apply without any extra step
for (const [id, param, expectCode] of [['E1', 'ETSY50', 'ETSY50'], ['E2', 'etsy50', 'ETSY50'], ['W1', 'WEEK1-TEST1', 'WEEK1-TEST1']]) {
  const s = await newSession();
  await walk(s.page, `?coupon=${param}&utm_source=test`);
  const txt = await rootText(s.page);
  const re = new RegExp(`Your discount code \\(${expectCode}\\) is saved\\. Your price at checkout is \\$14\\.50\\.`, 'g');
  const notes = (txt.match(re) || []).length;
  check(`${id} ?coupon=${param}: note with the real price ($14.50) above both $29 buttons`,
    notes === 2 && (await notesAboveButtons(s.page)), `notes=${notes}`);
  if (process.env.SHOTS && id === 'E1') {
    const last = s.page.locator('#root [data-testid="coupon-note"]').last();
    await last.scrollIntoViewIfNeeded();
    await s.page.screenshot({ path: `${process.env.SHOTS}/e1-final-card.png` });
  }
  await bridgeButton(s.page).click();
  await waitFor(async () => s.worker.checkout.length > 0);
  const co = s.worker.checkout[0];
  check(`${id} create-checkout carries ${expectCode}, discount 50, amount 1450`,
    co && co.coupon_code === expectCode && co.discount_percent === 50 && co.amount === 1450,
    JSON.stringify(co && { coupon_code: co.coupon_code, amount: co.amount, discount_percent: co.discount_percent }));
  await s.context.close();
}

// X1: expired day-7 code
{
  const s = await newSession();
  await walk(s.page, '?coupon=WEEK1-OLD99');
  const txt = await rootText(s.page);
  check('X1 expired code: 48-hour note shown before any click, no saved note',
    /That 48-hour code has expired\. Click below to continue at the regular \$29 price\./.test(txt)
      && !/Your discount code is saved/.test(txt), txt.slice(0, 300));
  const stored = await s.page.evaluate(() => sessionStorage.getItem('cw_checkout_coupon'));
  check('X1 expired code cleared from storage', stored === null, String(stored));
  if (process.env.SHOTS) {
    await bridgeButton(s.page).scrollIntoViewIfNeeded();
    await s.page.screenshot({ path: `${process.env.SHOTS}/x1-bridge.png` });
  }
  check('X1 expired note sits above each $29 button ("Click below" is true)', await notesAboveButtons(s.page));
  await bridgeButton(s.page).click();
  await waitFor(async () => s.worker.checkout.length > 0);
  const co = s.worker.checkout[0];
  check('X1 next click is a plain $29 checkout (no loop)', co && co.coupon_code === null && co.amount === 2900,
    JSON.stringify(co && { coupon_code: co.coupon_code, amount: co.amount }));
  await s.context.close();
}

// X2: code valid when results load, expired by the time of the click
{
  const s = await newSession({ validateReply: (b, n) => n === 1
    ? [200, { code: b.code, stripe_coupon_id: 'x', percent: 50, amount_off: 0 }]
    : [400, { code: 'INVALID_COUPON', message: 'expired' }] });
  await walk(s.page, '?coupon=WEEK1-LATE1');
  await bridgeButton(s.page).click();
  await waitFor(async () => s.worker.validate.length >= 2);
  await s.page.waitForTimeout(500);
  const txt = await rootText(s.page);
  check('X2 click-time expiry: 48-hour note shown above the buttons, no checkout, no navigation',
    /That 48-hour code has expired\. Click below/.test(txt) && (await notesAboveButtons(s.page))
      && s.worker.checkout.length === 0 && !/stripe-stub/.test(s.page.url()), txt.slice(0, 200));
  await bridgeButton(s.page).click();
  await waitFor(async () => s.worker.checkout.length > 0);
  const co = s.worker.checkout[0];
  check('X2 next click is a plain $29 checkout', co && co.coupon_code === null && co.amount === 2900,
    JSON.stringify(co && { coupon_code: co.coupon_code, amount: co.amount }));
  await s.context.close();
}

// U1: coupon check unreachable; Stripe's total is what gets recorded
{
  const s = await newSession({
    validateReply: () => [503, { error: 'down' }],
    checkoutReply: (b, n) => [200, { success: true, url: `${base}/stripe-stub?cs=u${n}`, amount: 1450 }],
  });
  await walk(s.page, '?coupon=ETSY50');
  const txt = await rootText(s.page);
  check('U1 unreachable check: plain saved note, no price promised',
    /Your discount code is saved and will apply at checkout\./.test(txt) && !/Your price at checkout/.test(txt), txt.slice(0, 200));
  await bridgeButton(s.page).click();
  await waitFor(async () => /\/stripe-stub/.test(s.page.url()));
  const co = s.worker.checkout[0];
  const paid = await s.page.evaluate(() => localStorage.getItem('amountPaidCents'));
  const ev = await s.page.evaluate(() => JSON.parse(sessionStorage.getItem('__ga_events') || '[]'));
  const bc = ev.find(e => e.name === 'begin_checkout');
  check('U1 code still sent to the server', co && co.coupon_code === 'ETSY50', JSON.stringify(co && co.coupon_code));
  check('U1 recorded price is Stripe\'s total (1450), not 2900', paid === '1450' && bc && bc.value === 14.5,
    JSON.stringify({ paid, bc }));
  await s.context.close();
}

// O1: tapping the blurred meals scrolls to the final card instead of checking out
{
  const s = await newSession();
  await walk(s.page, '');
  const overlay = s.page.locator('#root [aria-label="See what is included in your 30-day plan"]');
  await overlay.scrollIntoViewIfNeeded();
  await overlay.click();
  await s.page.waitForTimeout(1500);
  const finalTop = await s.page.evaluate(() => {
    const b = [...document.querySelectorAll('#root button')].filter(x => /Get My 30-Day Plan for \$29/.test(x.innerText)).pop();
    return b ? b.getBoundingClientRect().top : null;
  });
  check('O1 overlay tap starts no checkout and stays on the page',
    s.worker.checkout.length === 0 && !/stripe-stub/.test(s.page.url()), `n=${s.worker.checkout.length}`);
  check('O1 final $29 button is on screen after the tap', finalTop !== null && finalTop > 0 && finalTop < 844, String(finalTop));
  const txt = await rootText(s.page);
  check('O1 overlay copy no longer says "4 more meals"', !/4 more .* meals/.test(txt) && /Every meal for 30 days, plus weekly grocery lists/.test(txt));
  await s.context.close();
}

// S1: code survives a reload
{
  const s = await newSession();
  await s.page.goto(`${base}/calculator.html?coupon=ETSY50`, { waitUntil: 'networkidle' });
  await s.page.waitForSelector('#root input[name="email"]', { timeout: 15000 });
  await s.page.waitForTimeout(1200);
  await s.page.goto(`${base}/calculator.html`, { waitUntil: 'networkidle' });
  await s.page.waitForTimeout(1200);
  const stored = await s.page.evaluate(() => sessionStorage.getItem('cw_checkout_coupon'));
  check('S1 code kept for the tab after loading the page again without it', stored === 'ETSY50', String(stored));
  await s.context.close();
}

// R1-R3: refusals show beside the button; nothing navigates; button works again
for (const [id, code, message, expect] of [
  ['R1', 'UNDER_18_NOT_SUPPORTED', 'This calculator is designed for adults 18 and over.', /designed for adults 18 and over, so this plan is not available\. You have not been charged\./],
  ['R2', 'CALORIE_TARGET_SUPPRESSED', 'x', /Your daily calorie estimate is too low for a self-guided plan to be safe\. Please work with your doctor or a dietitian instead\. You have not been charged\./],
  ['R3', 'GOAL_CONFLICT_UNRESOLVED', 'The primary goal is "Maintain", which sets the calorie target to ...', /don.t match, so we can.t set your calorie target yet.*"Start over" or "go back and edit".*You have not been charged\./s],
]) {
  const s = await newSession({ checkoutReply: () => [422, { code, message }] });
  await walk(s.page, '');
  await bridgeButton(s.page).click();
  await waitFor(async () => s.worker.checkout.length > 0);
  await s.page.waitForTimeout(500);
  const txt = await rootText(s.page);
  const alertNearBridge = await s.page.evaluate(() => {
    const btn = [...document.querySelectorAll('#root button')].find(b => /Get My 30-Day Plan for \$29/.test(b.innerText));
    const alert = btn && btn.parentElement.querySelector('[role="alert"]');
    return !!alert;
  });
  check(`${id} ${code}: message shown beside the clicked button`, expect.test(txt) && alertNearBridge, txt.slice(0, 200));
  check(`${id} no navigation and no overlay`, !/stripe-stub/.test(s.page.url()) && !(await fixedOverlay(s.page)));
  await bridgeButton(s.page).click();
  const again = await waitFor(async () => s.worker.checkout.length === 2);
  check(`${id} button usable again (second click sends a second request)`, again, `n=${s.worker.checkout.length}`);
  await s.context.close();
}

await browser.close();
server.close();
const failed = results.filter(r => !r.ok);
console.log(`\netsy-coupon-autoapply (direct checkout): ${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length ? 1 : 0);
