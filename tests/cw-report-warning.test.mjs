#!/usr/bin/env node
/**
 * tests/cw-report-warning.test.mjs
 *
 * CW paid report, CLAUDE.md "Medicine or a relevant condition: numbers plus a
 * warning that says why" (Brew, 2026-10-04). Renders through the real path with the
 * model stubbed. The stub puts the reader's numbers in Report #1, as the live model does.
 *
 *   A. a reader who declared a medicine or a condition sees the warning in Report #1,
 *      under its heading and ABOVE the numbers the model wrote;
 *   B. a reader who declared nothing, or only symptoms, gets one added line (check with
 *      your doctor) and no warning;
 *   C. the blood-thinner line is true for every diet's plan: organ meats really are
 *      absent, and it no longer claims leafy greens were removed (keto and low-carb
 *      plans schedule broccoli).
 *
 * Run: node tests/cw-report-warning.test.mjs
 */
import path from 'node:path';

const SUMMARY = '## Report #1: Executive Summary\n\nYour daily target is NUMBERS_FROM_MODEL calories.';
globalThis.fetch = async (url) => {
  if (String(url).includes('anthropic.com')) return { ok: true, json: async () => ({ content: [{ text: SUMMARY }] }) };
  throw new Error('unexpected network call to ' + url);
};
const api = await import('file://' + path.resolve(new URL('../api/calculator-api.js', import.meta.url).pathname));

const BASE = {
  sex: 'female', age: 58, heightFeet: 5, heightInches: 5, weight: 180, goalWeight: 150,
  lifestyle: 'light', goal: 'lose', deficit: 20, firstName: 'M', lastName: 'E',
  conditions: ['none'], symptoms: ['none'], medications: '', otherConditions: '', otherSymptoms: '',
  allergies: '', avoidFoods: '', mealsPerDay: 2, diet: 'carnivore',
};
const quiet = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
async function render(over) {
  const form = { ...BASE, ...over };
  for (const [k] of quiet) console[k] = () => {};
  try {
    const d = api.__test_buildReportData({ id: 'x', diet_type: form.diet, form_data: form });
    d.macros = api.__test_calculateMacros(form);
    return await api.__test_generateAllReports(d, 'k');
  } finally { for (const [k, fn] of quiet) console[k] = fn; }
}

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log('PASS', name); } catch (e) { failed++; console.log('FAIL', name, '-', e.message); }
}
const ok = (c, m) => { if (!c) throw new Error(m); };
// CW box since 2026-12-28; kidney readers keep the older banner.
const BOX = 'Read this first';
const BANNER = 'What you told us, and what it means for this report';

for (const [label, over, title] of [
  ['blood pressure medicine', { medications: 'lisinopril' }, BOX],
  ['diabetes medicine', { medications: 'metformin' }, BOX],
  ['blood thinner', { medications: 'warfarin' }, BOX],
  ['blood pressure condition, no medicine', { otherConditions: 'high blood pressure' }, BOX],
  ['kidney disease', { otherConditions: 'CKD stage 3' }, BANNER],
]) {
  await check(`A. ${label}: warning sits under the Report #1 heading, above the numbers`, async () => {
    const s = await render(over);
    const r1 = s[1];
    ok(r1.startsWith('## Report #1: Executive Summary\n'), 'heading moved');
    const b = r1.indexOf(title), n = r1.indexOf('NUMBERS_FROM_MODEL');
    ok(b > 0 && n > b, `banner at ${b}, numbers at ${n}`);
  });
}

for (const [label, over] of [['nothing declared', {}], ['symptoms only', { symptoms: ['bloating'] }]]) {
  await check(`B. ${label}: one line added, no warning`, async () => {
    const s = await render(over);
    ok(s[1] === SUMMARY.replace('\n\n', '\n\nCheck with your doctor before you start any new diet, including this one.\n\n'), s[1]);
  });
}

const LINES = {
  sugar: 'can drop your blood sugar too low', diabetes: 'ask your care team how often to check',
  pressure: 'can both lower blood pressure', thinner: 'high in vitamin K',
  other: 'Your pharmacist can check yours', surgery: 'your surgery team or a dietitian', condition: "A form can't tell us",
};
for (const [label, over, want] of [
  ['inhaler', { medications: 'albuterol inhaler' }, ['other']],
  ['metformin and diabetes', { medications: 'metformin', conditions: ['diabetes'] }, ['sugar', 'diabetes']],
  ['blood pressure pill', { medications: 'lisinopril 10mg' }, ['pressure']],
  ['warfarin', { medications: 'warfarin' }, ['thinner']],
  ['past gastric sleeve', { otherConditions: 'gastric sleeve 2015' }, ['surgery']],
  ['thyroid', { conditions: ['thyroid'] }, ['condition']],
  ['a medicine nobody can read', { medications: 'little white one for my heart' }, ['other']],
]) {
  await check(`D. ${label}: exactly the lines that fit`, async () => {
    const r1 = (await render(over))[1];
    const got = Object.keys(LINES).filter(k => r1.includes(LINES[k]));
    ok(want.every(k => got.includes(k)), `wanted ${want}, got ${got}`);
    if (label !== 'a medicine nobody can read') ok(got.length === want.length, `wanted ${want}, got ${got}`);
  });
}

await check('E. binge eating alone: normal plan, one kind line, no warning', async () => {
  const s = await render({ otherConditions: 'binge eating' });
  ok(s[1].includes("You mentioned binge eating, and you're in good company here."), 'line missing');
  ok(!s[1].includes('Read this first'), 'binge eating got the medicine warning');
  ok(Object.keys(s).length === 13, 'the plan was cut down');
});

for (const diet of ['carnivore', 'pescatarian', 'keto', 'lowcarb']) {
  await check(`C. ${diet} + blood thinner: the warning matches the plan`, async () => {
    const s = await render({ medications: 'warfarin', diet });
    const all = Object.values(s).join('\n');
    const plan = (s[3] || '') + (s[4] || '');
    ok(all.includes('Organ meats have been left out of your meal plan.'), 'new line missing');
    ok(!all.includes('have had those items left out'), 'old greens-removed claim still present');
    // The plan itself, not its quoted notes (one of which says liver was left out).
    const food = plan.split('\n').filter(l => !l.startsWith('>')).join('\n');
    const hit = food.match(/[^\n]{0,40}\b(liver|organ meats?|heart|kidneys?)\b[^\n]{0,40}/i);
    ok(!hit, `organ meat in a plan we said has none: ${hit && hit[0]}`);
  });
}

process.exit(failed ? 1 : 0);
