#!/usr/bin/env node
/**
 * tests/report-food-fit.test.mjs (Brew, 2027-01-01)
 *
 * Five food faults in the CW paid report, read back from the finished report.
 *   A. liver is never scheduled or on a shopping list (it was 246 g in one meal)
 *   B. any medicine leaves organ meats out, however the name is spelled
 *   C. a Lion plan is beef, salt and water
 *   D. the dairy question is obeyed
 *   E. no bacon for a reader whose salt we say we cannot set; salt lines stay (Brew, 2026-10-17)
 * Every group has a control reader who must still get the food.
 * Run: node tests/report-food-fit.test.mjs
 */
let reply = 'Plain text.';
globalThis.fetch = async (url) => {
  if (!String(url).includes('anthropic.com')) throw new Error('unexpected network call');
  return { ok: true, json: async () => ({ content: [{ text: reply }] }) };
};
const api = await import(new URL('../api/calculator-api.js', import.meta.url));
const say = console.log;
for (const k of ['log', 'info', 'warn', 'debug', 'error']) console[k] = () => {};

const BASE = {
  sex: 'female', age: 62, heightFeet: 5, heightInches: 4, weight: 175, goalWeight: 140, lifestyle: 'sedentary', goal: 'lose',
  deficit: 20, firstName: 'M', lastName: 'E', conditions: ['none'], symptoms: ['none'], medications: '', otherConditions: '',
  otherSymptoms: '', allergies: '', avoidFoods: '', budget: 'moderate', diet: 'carnivore',
};
async function render(over) {
  const form = { ...BASE, ...over };
  const d = api.__test_buildReportData({ id: 'x', diet_type: form.diet, form_data: form });
  d.macros = api.__test_calculateMacros(form);
  const r = await api.__test_generateAllReports(d, 'k');
  return {
    all: r,
    guide: r[2].split('\n').filter(l => /^- /.test(l)).join('\n'),
    meals: r[3].split('\n').filter(l => /^\|\s*Day\s*\d+/.test(l)).join('\n'),
    shop: r[4].split('\n').filter(l => /^\* \[/.test(l)).join('\n'),
    out: r[7].split('\n').map(l => l.replace(/\b(?:no|not|without|skip) (?:the )?[\w-]+/gi, '')).join('\n'),
  };
}
let pass = 0; const fails = [];
const ok = (name, cond, detail = '') => { if (cond) pass++; else fails.push(`${name} ${detail}`); };
const hit = (text, re) => (text.split('\n').find(l => re.test(l)) || '').trim();
const none = (name, text, re) => ok(name, text.length > 0 && !re.test(text), `-> ${hit(text, re) || 'section is empty'}`);

const LIVER = /\b(liver|organ meats?|beef heart)\b/i;
const DAIRY = /\b(butter|ghee|cheese|cheddar|parmesan|cream|milk|yogurt)\b/i;
const DIETS = ['carnivore', 'strict carnivore', 'keto', 'lowcarb', 'lion'];

// A
for (const diet of DIETS) for (const budget of ['tight', 'moderate', 'premium', 'flexible']) {
  const r = await render({ diet, budget });
  none(`A ${diet}/${budget}: no organ meat in a meal`, r.meals, LIVER);
  none(`A ${diet}/${budget}: no organ meat to buy`, r.shop, LIVER);
}
const healthy = await render({});
ok('A control: liver is still in a healthy reader\'s food guide', LIVER.test(healthy.guide));

// B
for (const medications of ['xeralto', 'elliquis 5mg', 'a pill to thin my blood', 'the little white one for my heart', 'warfarin']) {
  const r = await render({ medications, budget: 'tight' });
  none(`B ${medications}: food guide`, r.guide, LIVER);
  none(`B ${medications}: meals`, r.meals, LIVER);
  ok(`B ${medications}: no tip to buy organ meats`, !/organ meats are super cheap/.test(r.all[4]));
  ok(`B ${medications}: the blood-thinner note shows only when the name is known`,
    /leaves out organ/.test(r.all[3].replace(/\n>?\s*/g, ' ')) === (medications === 'warfarin'));
}

// C. meal table headings and our own words are not food, so only food lines are read.
const NOT_BEEF = /\b(eggs?|butter|ghee|bacon|cheese|pork|lamb|chicken|duck|fish|salmon|mackerel|sardines?|herring|lard|olive oil|avocado)\b/i;
for (const budget of ['tight', 'moderate', 'premium', 'flexible']) for (const who of [{}, { sex: 'male', age: 34, heightFeet: 6, heightInches: 8, weight: 290, goalWeight: 250 }]) {
  const r = await render({ diet: 'lion', budget, ...who });
  const id = `C lion/${budget}/${who.sex || 'female'}`;
  none(`${id}: meals are beef`, r.meals, NOT_BEEF);
  none(`${id}: shopping is beef`, r.shop.replace(/Dairy & Eggs/g, ''), NOT_BEEF);
  none(`${id}: food guide is beef`, r.guide, NOT_BEEF);
  none(`${id}: eating out is beef`, r.out, NOT_BEEF);
  ok(`${id}: every meal names beef`, r.meals.split('\n').every(l => /(Beef|Steak)/.test(l)) && r.meals.split('\n').length === 30);
  ok(`${id}: no empty dairy heading`, !/Dairy & Eggs/.test(r.all[4]));
  ok(`${id}: no olive oil, no "built on meat and eggs"`, !/olive oil/i.test(r.all[3]) && !/built on meat and eggs/.test(r.all[10]));
}
ok('C control: a carnivore reader still gets eggs, butter and bacon', ['Eggs', 'Butter', 'Bacon'].every(f => healthy.meals.includes(f)));

// D
for (const diet of DIETS) {
  const no = await render({ diet, dairyTolerance: 'none' });
  for (const s of ['meals', 'shop', 'guide', 'out']) none(`D ${diet} no dairy: ${s}`, no[s], DAIRY);
  if (diet === 'lion') continue;
  const butter = await render({ diet, dairyTolerance: 'butter-only' });
  ok(`D ${diet} butter only: butter stays`, /Butter/.test(butter.meals) && /Butter/.test(butter.shop));
  for (const s of ['meals', 'shop', 'guide', 'out']) none(`D ${diet} butter only: ${s}`, butter[s], /\b(ghee|cheese|cheddar|parmesan|cream|milk|yogurt)\b/i);
}
{
  const both = await render({ dairyTolerance: 'butter-only', avoidFoods: 'butter' });
  none('D butter typed in the avoid box beats the dropdown', both.meals, DAIRY);
  const ghee = await render({ dairyTolerance: 'none', avoidFoods: 'pork' });
  none('D dairy and a typed food are both left out', ghee.meals, /\b(butter|ghee|pork|bacon)\b/i);
  for (const dairyTolerance of ['some', 'full', '', undefined]) {
    const r = await render({ dairyTolerance });
    ok(`D control: "${dairyTolerance}" changes nothing`, r.meals === healthy.meals && r.shop === healthy.shop && r.all[7] === healthy.all[7]);
  }
}

// E
for (const [id, who] of Object.entries({
  lisinopril: { medications: 'lisinopril' }, 'unknown pill': { medications: 'the little white one for my heart' },
  'blood pressure, no medicine': { otherConditions: 'high blood pressure' }, 'heart failure': { otherConditions: 'heart failure' },
  'kidney, ticked': { otherConditions: 'ckd stage 3', kidney_risk_ack: { version: 'kidney-warning-v2-2026-10-12', at: '2026-12-01T00:00:00Z' } },
})) for (const diet of ['carnivore', 'keto', 'lowcarb']) {
  reply = 'Plain text.\n- Pre-cooked bacon\n- Hard-boiled eggs';
  const r = await render({ diet, ...who });
  reply = 'Plain text.';
  for (const s of ['meals', 'shop', 'guide', 'out']) none(`E ${id}/${diet}: ${s}`, r[s], /bacon/i);
  ok(`E ${id}/${diet}: bacon the model suggests is taken out`, !/bacon/i.test(r.all[1] + r.all[6]) && /Hard-boiled eggs/.test(r.all[1]));
  ok(`E ${id}/${diet}: salt stays on the shopping list`, /Salt/.test(r.shop));
}
ok('E control: a healthy reader still gets bacon', /Bacon/.test(healthy.meals) && /bacon/i.test(healthy.all[7]));

fails.slice(0, 15).forEach(f => say('FAIL', f));
say(`report-food-fit: ${pass} passed, ${fails.length} failed`);
process.exit(fails.length || pass < 200 ? 1 : 0);
