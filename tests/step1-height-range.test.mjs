/**
 * Step 1 must refuse an impossible height. Before 2026-12-30 "64" in the Feet
 * box went through and the free results said 14,717 calories a day.
 * Run: node tests/step1-height-range.test.mjs  (needs a built public/)
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PUBLIC = join(REPO, 'public');
const PLAYWRIGHT = join(REPO, 'calculator2-demo', 'node_modules', '@playwright', 'test');
if (!existsSync(PLAYWRIGHT)) {
  console.log('\nstep1-height-range: SKIPPED, run `npm ci` in calculator2-demo first.\n');
  process.exit(0);
}
const { chromium } = createRequire(import.meta.url)(PLAYWRIGHT);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer(async (req, res) => {
  const file = join(PUBLIC, decodeURIComponent(req.url.split('?')[0]));
  if (!file.startsWith(PUBLIC) || !existsSync(file) || !statSync(file).isFile()) return res.writeHead(404).end();
  res.writeHead(200, { 'Content-Type': MIME[extname(file)] || 'application/octet-stream' });
  res.end(await readFile(file));
}).listen(0);
const base = process.env.CALC_URL || `http://localhost:${server.address().port}/calculator.html?test=height`;

let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${detail}`}`); };
const browser = await chromium.launch();

for (const [device, width, height] of [['phone', 390, 664], ['desktop', 1280, 800]]) {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage();
  // Nothing leaves the test: block analytics and answer every save locally.
  await page.route('**/*', (route) => {
    const req = route.request();
    if (/googletag|google-analytics|clarity|facebook/.test(req.url())) return route.abort();
    if (req.method() !== 'GET') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"success":true}' });
    return route.continue();
  });
  await page.goto(base);
  const next = page.getByRole('button', { name: 'Continue to Next Step' });
  const step2 = page.getByText('Your Activity & Goals');
  await page.fill('#email', 'reader@example.com');
  await page.locator('input[name="sex"][value="female"]').check();
  await page.fill('#age', '62');
  await page.fill('#weight', '178');
  await page.fill('#heightInches', '4');
  for (const feet of ['64', '12', '8', '3', '1']) {
    await page.fill('#heightFeet', feet);
    await next.click();
    await page.waitForTimeout(400);
    const state = await page.evaluate(() => {
      const err = document.getElementById('height-error');
      const box = err?.getBoundingClientRect();
      return { text: err?.innerText || '', seen: !!box && box.top >= 0 && box.bottom <= innerHeight, focus: document.activeElement?.id };
    });
    check(`[${device}] ${feet} feet is refused with a visible message`, (await step2.count()) === 0 && /4 to 7 for feet/.test(state.text) && state.seen && state.focus === 'heightFeet', JSON.stringify(state));
  }
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-${device}.png` });
  await page.fill('#heightFeet', '5');
  await page.waitForTimeout(200);
  check(`[${device}] message clears once the height is fixed`, (await page.locator('#height-error').count()) === 0);
  for (const feet of ['5', '4', '7']) {
    await page.fill('#heightFeet', feet);
    await next.click();
    await step2.waitFor({ timeout: 5000 }).catch(() => {});
    check(`[${device}] ${feet} feet is accepted`, (await step2.count()) === 1);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await page.waitForSelector('#heightFeet');
  }
  await page.context().close();
}
await browser.close();
server.close();
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
