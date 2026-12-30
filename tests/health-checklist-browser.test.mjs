/**
 * The health checklist and stop screen, as a paying buyer meets them, on a phone and a
 * computer: the COMMITTED page and bundle in a real browser, talking to the real worker
 * code running in this process over a pretend database. Nothing reaches the live API,
 * Stripe, Resend or the model.
 *
 * Run: node tests/health-checklist-browser.test.mjs   (SHOTS=<folder> saves pictures)
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../api/calculator-api.js';
import { CHECKLIST_COPY, checklistStopCopy } from '../api/health-checklist.js';

const ROOT = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.avif': 'image/avif', '.jpg': 'image/jpeg' };
const server = createServer(async (req, res) => {
  let f = join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (f.startsWith(ROOT) && existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!f.startsWith(ROOT) || !existsSync(f)) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }).end(await readFile(f));
});
await new Promise(ok => server.listen(0, ok));
const BASE = `http://localhost:${server.address().port}`;

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) { passed++; console.log(`  ✓ ${name}`); } else { failed++; console.error(`  ✗ ${name}${detail ? ` :: ${detail}` : ''}`); }
};

const ID = '00000000-0000-4000-8000-00000000beef';
const ENV = { SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'k', STRIPE_SECRET_KEY: 'sk_test_pretend' };
let refunds = 0, refundFails = 0;
const PROSE = 'Your daily numbers are listed below. Take these figures to your doctor before you start.';
const freshOrder = () => ({
  id: ID, email: 'buyer@example.com', first_name: 'Pat', payment_status: 'completed', diet_type: 'carnivore', stripe_session_id: 'cs_test_pretend',
  form_data: { sex: 'female', age: 58, heightFeet: 5, heightInches: 4, weight: 186, goalWeight: 150, goal: 'lose', deficit: 20,
    lifestyle: 'light', exercise: '1-2', diet: 'carnivore', email: 'buyer@example.com', firstName: 'Pat' },
});
let order = freshOrder();
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  if (u.includes('anthropic')) return new Response(JSON.stringify({ content: [{ text: PROSE }] }));
  if (u.includes('stripe.com/v1/checkout/sessions/')) return new Response(JSON.stringify({ client_reference_id: ID, payment_status: 'paid', payment_intent: 'pi_pretend' }));
  if (u.endsWith('stripe.com/v1/refunds')) {
    if (refundFails > 0) { refundFails--; return new Response('{"error":{"code":"api_error"}}', { status: 500 }); }
    refunds++; return new Response(JSON.stringify({ status: 'succeeded', amount: 2900 }));
  }
  if (u.includes('cw_assessment_sessions')) {
    if (opts.method === 'PATCH') Object.assign(order, JSON.parse(opts.body));
    return new Response(JSON.stringify([order]));
  }
  return new Response('[]');
};
const { log, warn, error } = console;
const quiet = async fn => { console.log = console.warn = console.error = () => {}; try { return await fn(); } finally { Object.assign(console, { log, warn, error }); } };

const browser = await chromium.launch();
async function buyer(size, name) {
  order = freshOrder();
  const ctx = await browser.newContext({ viewport: size, isMobile: size.width < 500, hasTouch: size.width < 500 });
  const calls = [], outside = [], pageErrors = [];
  await ctx.route(u => !u.toString().startsWith(BASE), async route => {
    const req = route.request();
    if (!req.url().includes('carnivore-report-api-production')) { outside.push(req.url() + (req.postData() || '')); return route.abort(); }
    calls.push(new URL(req.url()).pathname);
    const res = await quiet(() => worker.fetch(new Request(req.url(), {
      method: req.method(), headers: { 'Content-Type': 'application/json', Origin: 'https://carnivoreweekly.com' },
      ...(req.postData() ? { body: req.postData() } : {}),
    }), ENV, { waitUntil() {} }));
    return route.fulfill({ status: res.status, headers: { 'content-type': res.headers.get('content-type') || 'application/json', 'access-control-allow-origin': '*' }, body: await res.text() });
  });
  const page = await ctx.newPage();
  page.on('pageerror', e => pageErrors.push(String(e)));
  await page.goto(`${BASE}/calculator.html?payment=success&session_id=${ID}`, { waitUntil: 'domcontentloaded' });
  const next = page.getByRole('button', { name: 'Continue to Health Profile' });
  await Promise.race([next.waitFor({ timeout: 20000 }), page.locator('#health-checklist').waitFor({ timeout: 20000 })]);
  if (await next.isVisible()) await next.click();
  await page.locator('#health-checklist').waitFor({ timeout: 10000 });
  const box = v => page.locator(`#health-checklist-${v}`);
  const shot = async s => { if (process.env.SHOTS) { await page.waitForTimeout(900); await page.screenshot({ path: join(process.env.SHOTS, `${name}-${s}.png`) }); } };
  const submit = () => page.getByRole('button', { name: /Generate My Protocol/ }).click();
  const built = () => page.getByText('Your Protocol is Ready!').waitFor({ timeout: 30000 });
  const inits = () => calls.filter(c => c.endsWith('/report/init')).length;
  return { ctx, page, box, shot, submit, built, inits, outside, pageErrors };
}

async function run(size, name) {
  log(`\n${name} (${size.width}px)`);
  refunds = 0;
  const b = await buyer(size, name);
  const { page, box } = b;

  await page.fill('#medications', 'Lisinopril');
  await page.fill('#allergies', 'shellfish');
  await page.fill('#lastName', 'Testbuyer');
  await b.submit();
  await page.getByText(CHECKLIST_COPY.required).waitFor({ timeout: 5000 });
  check('skipping the checklist asks for it and builds nothing', b.inits() === 0);
  await page.locator('#health-checklist').scrollIntoViewIfNeeded();
  await b.shot('1-checklist');

  await box('none').click(); await box('pregnant').click();
  check('a tick clears "None of these"', await box('pregnant').isChecked() && !(await box('none').isChecked()));
  await box('none').click();
  check('"None of these" clears the ticks', await box('none').isChecked() && !(await box('pregnant').isChecked()));

  for (const g of ['pregnant', 'eating_disorder', 'sglt2']) {
    await box(g).click();
    check(`${g}: the rest of the form folds away`, await page.locator('#medications').count() === 0);
    await page.click('#health-checklist-continue');
    await page.locator('#turned-away').waitFor({ timeout: 5000 });
    const text = await page.locator('#turned-away').innerText();
    check(`${g}: the approved note shows`, checklistStopCopy({ groups: [g] }).paragraphs.every(p => text.includes(p)));
    check(`${g}: says how to get the money back`, text.includes(CHECKLIST_COPY.refundNote));
    check(`${g}: exactly Brew's two buttons`, JSON.stringify(await page.locator('#turned-away button').allInnerTexts()) === '["Please refund me","I checked the wrong box"]');
    check(`${g}: no sideways scrolling`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await b.shot(`2-stop-${g}`);
    await page.click('#turned-away-back');
    await page.locator('#health-checklist').waitFor();
    check(`${g}: going back keeps the tick, so it can be changed`, await box(g).isChecked());
    await box(g).click();
    check(`${g}: every other answer is still there`,
      await page.inputValue('#medications') === 'Lisinopril' && await page.inputValue('#allergies') === 'shellfish' && await page.inputValue('#lastName') === 'Testbuyer');
  }
  check('no report was asked for while turned away, and mis-clicks refunded nothing', b.inits() === 0 && refunds === 0);

  await box('none').click();
  await page.fill('#medications', 'Jardiance');
  await b.submit();
  await page.locator('#turned-away').waitFor({ timeout: 5000 });
  check('typing Jardiance is caught even with "None of these" ticked', b.inits() === 0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('#health-checklist, button:has-text("Continue to Health Profile")').first().waitFor({ timeout: 20000 });
  const again = page.getByRole('button', { name: 'Continue to Health Profile' });
  if (await again.isVisible()) await again.click();
  await page.locator('#health-checklist').waitFor();
  check('a page refresh does not lock anyone out', true);
  if (!(await box('none').isChecked())) await box('none').click();

  await page.fill('#medications', 'Lisinopril');
  await b.submit();
  await b.built();
  check('after a mis-click is fixed, the report is built', b.inits() === 1, `inits=${b.inits()}`);
  await b.shot('3-ready');
  check('the answers saved are the corrected ones',
    JSON.stringify(order.form_data.healthChecklist) === '["none"]' && order.form_data.medications === 'Lisinopril');
  check('analytics never hears which box', !b.outside.some(x => /eating_disorder|sglt2|jardiance|pregnant/i.test(x)));
  check('no page errors', b.pageErrors.length === 0, b.pageErrors.join(' | '));
  await b.ctx.close();

  // The same screen, for someone it is right about.
  refunds = 0; refundFails = 1;
  const t = await buyer(size, name);
  await t.box('pregnant').click();
  await t.page.click('#health-checklist-continue');
  await t.page.click('#turned-away-refund');
  await t.page.getByRole('alert').waitFor({ timeout: 5000 });
  check('if the refund fails they are told so, and can press again', refunds === 0 && (await t.page.locator('#turned-away').innerText()).includes(CHECKLIST_COPY.refundFailed));
  await t.page.click('#turned-away-refund');
  await t.page.getByText(CHECKLIST_COPY.refundedHeading).waitFor({ timeout: 5000 });
  check('one tap refunds, once, with no email needed', refunds === 1 && order.payment_status === 'refunded');
  check('after the refund there is nothing left to press', await t.page.locator('#turned-away button').count() === 0);
  await t.shot('4-refunded');
  check('refund: no page errors, no report', t.pageErrors.length === 0 && t.inits() === 0, t.pageErrors.join(' | '));
  await t.ctx.close();
}

try {
  await run({ width: 390, height: 844 }, 'phone');
  await run({ width: 1280, height: 900 }, 'computer');
} catch (e) { failed++; error('STOPPED', e.message); }
await browser.close(); server.close(); globalThis.fetch = realFetch;
log(`\nhealth-checklist-browser: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
