#!/usr/bin/env node
/**
 * tests/question-countdown.test.mjs
 *
 * The countdown above calculator Steps 1 and 2 ("5 questions left"), in a real
 * browser at phone and desktop width, with an email-first form.
 *
 * Run:  (cd calculator2-demo && npm run build) && node tests/question-countdown.test.mjs
 * Optional: SHOT_DIR=/some/dir saves screenshots.
 * Every non-GET request is answered locally. Analytics are blocked.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync, mkdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = join(REPO, 'public');
const PLAYWRIGHT = join(REPO, 'calculator2-demo', 'node_modules', '@playwright', 'test');
if (!existsSync(PLAYWRIGHT)) {
  console.log('\nquestion-countdown: SKIPPED, run `npm ci` in calculator2-demo first.\n');
  process.exit(0);
}
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);

const PORT = 8937;
const SHOT_DIR = process.env.SHOT_DIR;
if (SHOT_DIR) mkdirSync(SHOT_DIR, { recursive: true });

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

function startServer() {
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let filePath = join(PUBLIC, urlPath);
      if (!filePath.startsWith(PUBLIC)) { res.writeHead(403).end(); return; }
      if (existsSync(filePath) && statSync(filePath).isDirectory()) filePath = join(filePath, 'index.html');
      if (!existsSync(filePath)) { res.writeHead(404).end('not found'); return; }
      res.writeHead(200, { 'Content-Type': TYPES[extname(filePath)] || 'application/octet-stream' });
      res.end(await readFile(filePath));
    } catch (err) {
      res.writeHead(500).end(String(err));
    }
  });
  return new Promise((ok) => server.listen(PORT, () => ok(server)));
}

const failures = [];
let passed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures.push(name); console.error(`  ✗ ${name}${detail ? `  [${detail}]` : ''}`); }
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 '
  + '(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
const VIEWPORTS = [
  { name: '375', width: 375, height: 700, mobile: true },
  { name: '1280', width: 1280, height: 800, mobile: false },
];

async function openStep1(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    deviceScaleFactor: vp.mobile ? 2 : 1,
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    ...(vp.mobile ? { userAgent: IPHONE_UA } : {}),
  });
  await context.route('**/*', (route) => {
    const req = route.request();
    if (/googletagmanager|google-analytics|clarity\.ms|doubleclick|facebook/.test(req.url())) return route.abort();
    if (req.method() !== 'GET') {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true, session_token: 'step1-test' }) });
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.on('dialog', (d) => d.dismiss());
  await page.goto(`http://localhost:${PORT}/calculator.html?test=countdown`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#root #email', { timeout: 20000 });
  return { context, page };
}

const BAR = '[data-testid="question-countdown"]';
const text = (page) => page.locator(`${BAR} p`).innerText();
const shot = async (page, name) => {
  if (!SHOT_DIR) return;
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOT_DIR, `${name}.png`) });
};

async function run(browser, vp) {
  const { context, page } = await openStep1(browser, vp);
  const is = async (name, want) => {
    const got = await page.waitForFunction(([sel, w]) => document.querySelector(sel)?.innerText === w,
      [`${BAR} p`, want], { timeout: 3000 }).then(() => want, () => text(page));
    check(`[${vp.name}] ${name}: "${want}"`, got === want, got);
  };
  await is('nothing answered', '9 quick questions');
  await page.locator(BAR).scrollIntoViewIfNeeded();
  await shot(page, `${vp.name}-start`);
  await page.fill('#email', 'not-an-email');
  await is('a bad email does not count', '9 quick questions');
  await page.fill('#email', 'reader@example.com');
  await is('email', '8 questions left');
  await page.locator('#root input[name="sex"][value="female"]').check();
  await page.fill('#age', '12');
  await is('an age we refuse does not count', '7 questions left');
  await page.fill('#age', '58');
  await page.fill('#heightFeet', '5');
  await page.fill('#heightInches', '4');
  await is('height is one question', 'Nearly halfway, 5 questions left');
  await page.fill('#weight', '185');
  await is('page one done', 'Past halfway, 4 questions left');
  await page.locator('#height-group').getByRole('button', { name: 'cm', exact: true }).click();
  await is('switching to cm keeps the count', 'Past halfway, 4 questions left');
  await page.getByRole('button', { name: 'Continue to Next Step' }).scrollIntoViewIfNeeded();
  const top = await page.locator(BAR).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  check(`[${vp.name}] the bar stays in view while scrolling`, top >= 0 && top < vp.height - 60, String(top));
  await shot(page, `${vp.name}-page1`);
  await page.locator('#age').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -60));
  await shot(page, `${vp.name}-stuck`);
  await page.getByRole('button', { name: 'Continue to Next Step' }).click();
  await page.getByText('Your Activity & Goals').waitFor({ timeout: 8000 });
  await is('page two opens', 'Past halfway, 4 questions left');
  await page.selectOption('#root select[name="lifestyle"]', 'light');
  await page.selectOption('#root select[name="exercise"]', '1-2');
  await is('activity and exercise', 'Almost there, 2 questions left');
  await page.locator('#root input[name="goal"][value="lose"]').check({ force: true });
  await is('fat loss still needs its target', 'Almost there, 2 questions left');
  await page.selectOption('#root select[name="deficit"]', '15');
  await is('goal and target', 'Last question');
  await shot(page, `${vp.name}-page2`);
  await page.selectOption('#root select[name="diet"]', 'carnivore');
  await is('everything', 'All done, see your results below');
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  check(`[${vp.name}] nothing overflows sideways`, wide <= 0, String(wide));
  await page.getByRole('button', { name: 'See Your Results' }).click();
  await page.locator(BAR).waitFor({ state: 'detached', timeout: 8000 }).catch(() => {});
  check(`[${vp.name}] the results page has no countdown`, await page.locator(BAR).count() === 0);
  await shot(page, `${vp.name}-results`);
  await context.close();
}

const server = await startServer();
const browser = await chromium.launch();
try {
  await Promise.all(VIEWPORTS.map((vp) => run(browser, vp)));
} finally {
  await browser.close();
  server.close();
}
console.log(`\nquestion-countdown: ${passed} passed, ${failures.length} failed`);
process.exit(failures.length ? 1 : 0);
