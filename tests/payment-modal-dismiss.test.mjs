/**
 * Checkout-button guard (audit 2026-09-10, P0; rewritten for direct checkout 2026-12-11).
 *
 * History: the $29 payment window used to strand an invisible full-screen overlay
 * after it was closed, so every tap landed on nothing. Phase 1 (2026-12-11) removed
 * the window: the $29 buttons go straight to Stripe. What this guards now:
 *
 *  1. No overlay ever opens on a $29 click (direct checkout is on).
 *  2. When the server refuses (under 18, suppressed target, goal conflict) the
 *     reason shows beside the button, nothing navigates, and the button is the
 *     element that receives a real click at its own coordinates, three times over.
 *  3. On a 390px phone the first $29 button sits within about one screen of the
 *     top of the results (it was about two screens down before Phase 1).
 *  4. Source guard: the old window, kept behind DIRECT_CHECKOUT for rollback, is
 *     still rendered without <AnimatePresence> and with a stable key.
 *
 * The worker is intercepted: nothing reaches the live API or Stripe.
 * Run: node tests/payment-modal-dismiss.test.mjs
 */
import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const PORT = 8913;

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon',
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let filePath = join(ROOT, urlPath);
      if (!filePath.startsWith(ROOT)) { res.writeHead(403).end(); return; }
      if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html');
      if (!existsSync(filePath)) { res.writeHead(404).end('not found'); return; }
      const body = await readFile(filePath);
      res.writeHead(200, { 'Content-Type': TYPES[extname(filePath)] || 'application/octet-stream' });
      res.end(body);
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  return new Promise((ok) => server.listen(PORT, () => ok(server)));
}

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}

// Drive the calculator to the free-results screen.
async function reachResults(page, state) {
  await page.context().route((url) => !/^http:\/\/localhost:/.test(url.toString()), async (route) => {
    const url = route.request().url();
    if (url.includes('carnivore-report-api-production.iambrew.workers.dev')) {
      const u = new URL(url);
      const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (u.pathname === '/create-checkout') {
        state.checkouts++;
        return json(422, { code: 'GOAL_CONFLICT_UNRESOLVED', message: 'Please confirm your main goal before checkout.' });
      }
      if (u.pathname === '/api/v1/calculator/session') return json(200, { session_token: 'test-token', token: 'test-token', session_id: 'test-session' });
      return json(200, {});
    }
    return route.abort();
  });
  await page.goto(`http://localhost:${PORT}/calculator.html?test=modal-dismiss`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#root #email', { timeout: 20000 });

  await page.evaluate(() => {
    const set = (el, v) => {
      const proto = el.tagName === 'SELECT' ? window.HTMLSelectElement.prototype : window.HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const R = document.getElementById('root');
    set(R.querySelector('#email'), 'qa-modal-dismiss@example.com');
    R.querySelector('input[value="female"]').click();
    set(R.querySelector('#age'), '58');
    set(R.querySelector('#heightFeet'), '5');
    set(R.querySelector('#heightInches'), '4');
    set(R.querySelector('#weight'), '186');
  });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const R = document.getElementById('root');
    [...R.querySelectorAll('button')].find((b) => /Continue/i.test(b.innerText)).click();
  });

  await page.waitForFunction(() => /Your Activity/.test(document.getElementById('root').innerText), null, { timeout: 15000 });
  await page.evaluate(() => {
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const R = document.getElementById('root');
    const s = [...R.querySelectorAll('select')];
    set(s[0], 'light');
    set(s[1], '1-2');
    R.querySelector('input[value="lose"]').click();
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => {
    const set = (el, v) => {
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    };
    const R = document.getElementById('root');
    const s = [...R.querySelectorAll('select')];
    set(s[2], '15');
    set(s[3], 'carnivore');
  });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const R = document.getElementById('root');
    [...R.querySelectorAll('button')].find((b) => /See Your Results/.test(b.innerText)).click();
  });
  await page.waitForFunction(() => /Your Personalized/.test(document.getElementById('root').innerText), null, { timeout: 20000 });
}

// One click -> refusal -> "can I still click the CTA?" cycle.
async function cycle(page, state) {
  const before = state.checkouts;
  const cta = page.locator('#root button', { hasText: /Get My 30-Day Plan for \$29/ }).first();
  await cta.scrollIntoViewIfNeeded();
  await cta.click();
  for (let i = 0; i < 40 && state.checkouts === before; i++) await page.waitForTimeout(100);
  await page.waitForTimeout(400);
  return page.evaluate(() => {
    const R = document.getElementById('root');
    // A blocking overlay: fixed and covering most of the screen (the old payment
    // window was full-screen). Small fixed bars such as a cookie notice do not count.
    const overlay = [...document.querySelectorAll('body *')].find((e) => {
      if (getComputedStyle(e).position !== 'fixed') return false;
      // Only the part on screen counts: the phone menu is fixed but parked off-screen.
      const b = e.getBoundingClientRect();
      const w = Math.max(0, Math.min(b.right, innerWidth) - Math.max(b.left, 0));
      const h = Math.max(0, Math.min(b.bottom, innerHeight) - Math.max(b.top, 0));
      return w * h > 0.5 * innerWidth * innerHeight;
    });
    const btn = [...R.querySelectorAll('button')].find((b) => /Get My 30-Day Plan for \$29/.test(b.innerText));
    const alert = btn && btn.parentElement.querySelector('[role="alert"]');
    btn.scrollIntoView({ block: 'center' });
    const r = btn.getBoundingClientRect();
    const hit = document.elementFromPoint(Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2));
    return {
      overlayPresent: !!overlay,
      alertText: alert ? alert.innerText : '',
      ctaReceivesClick: hit === btn,
      ctaEnabled: !btn.disabled,
      hitTag: hit ? hit.tagName : null,
      url: location.href,
    };
  }).then((res) => ({ ...res, sent: state.checkouts - before }));
}

/**
 * Source guard.
 *
 * The runtime assertions below cannot be relied on alone: headless Chromium
 * completes the exit animation and unmounts the node, so the production race
 * (overlay stuck at opacity 0 with pointer-events:auto) does NOT reproduce
 * here — this suite passes against the original defective code. Verified by
 * mutation on 2026-09-10: restoring <AnimatePresence> and dropping the `key`
 * left every runtime assertion green.
 *
 * So the deterministic guard is structural: the payment modal must be rendered
 * by plain conditional rendering, never wrapped in <AnimatePresence>, whose
 * exit bookkeeping is what stranded the overlay in real browsers.
 */
async function checkSources() {
  console.log('Source guard');
  // Discovered, not hardcoded: a third call site must be guarded too.
  const repo = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const callSites = execSync(
    "grep -rl '<StripePaymentModal' calculator2-demo/src --include=*.tsx",
    { cwd: repo, encoding: 'utf8' }
  ).split('\n').filter(Boolean);
  check(`found ${callSites.length} StripePaymentModal call site(s)`, callSites.length >= 1);

  for (const rel of callSites) {
    const path = resolve(repo, rel);
    const src = await readFile(path, 'utf8');
    const name = rel.split('/').pop();

    // Strip comments so the explanatory notes don't trip the guard.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '')
      .replace(/^\s*\/\/.*$/gm, '');

    check(
      `${name}: renders StripePaymentModal without <AnimatePresence>`,
      !/<AnimatePresence[\s>][\s\S]{0,600}<StripePaymentModal/.test(code),
      'payment modal is wrapped in AnimatePresence again'
    );
    check(
      `${name}: StripePaymentModal has a stable key`,
      /<StripePaymentModal[\s\S]{0,120}key=/.test(code),
      'missing key prop'
    );
  }
  console.log('');
}

await checkSources();

const server = await startServer();
const browser = await chromium.launch();

console.log('\n=== Direct checkout buttons ===\n');

for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
  const label = `${viewport.width}x${viewport.height}`;
  console.log(`Viewport ${label}`);
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const state = { checkouts: 0 };
  await reachResults(page, state);

  if (viewport.width === 390) {
    // Distance from the top of the results to the bottom of the first $29 button.
    const gap = await page.evaluate(() => {
      const top = document.getElementById('free-results').getBoundingClientRect().top;
      const btn = [...document.querySelectorAll('#root button')].find((b) => /Get My 30-Day Plan for \$29/.test(b.innerText));
      return Math.round(btn.getBoundingClientRect().bottom - top);
    });
    console.log(`  (first $29 button ends ${gap}px below the top of the results)`);
    check(`${label}: first $29 button within about one phone screen of the results (${gap}px <= 1100)`, gap <= 1100);

    // Fine print under the final $29 card (Brew, 2026-12-13).
    const fine = page.locator('[data-testid="offer-health-fine-print"]');
    await fine.scrollIntoViewIfNeeded();
    const fineText = (await fine.innerText().catch(() => '')).trim();
    check(`${label}: health fine print shown under the final card`, /Serious health conditions restrict our advice/.test(fineText) && /Always consult a professional\./.test(fineText), fineText);
    if (process.env.SHOT_DIR) await page.locator('.cw-upgrade-card').screenshot({ path: `${process.env.SHOT_DIR}/final-card-390.png` });
  }

  for (let n = 1; n <= 3; n++) {
    const r = await cycle(page, state);
    check(`${label}: click ${n} sends exactly one checkout request`, r.sent === 1, `sent=${r.sent}`);
    check(`${label}: click ${n} opens no overlay`, !r.overlayPresent);
    check(`${label}: click ${n} refusal shown beside the button`, /pick one main goal\. You have not been charged/.test(r.alertText), r.alertText);
    check(`${label}: click ${n} did not navigate`, /calculator\.html/.test(r.url), r.url);
    check(`${label}: CTA enabled and receives the next click`, r.ctaEnabled && r.ctaReceivesClick, `hit=${r.hitTag}`);
  }

  await context.close();
  console.log('');
}

await browser.close();
server.close();

if (failures > 0) {
  console.error(`\n${failures} FAILED\n`);
  process.exit(1);
}
console.log('All checkout-button assertions passed.\n');
