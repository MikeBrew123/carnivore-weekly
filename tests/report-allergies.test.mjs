#!/usr/bin/env node
/**
 * tests/report-allergies.test.mjs (Brew, 2027-01-01)
 *
 * A food the reader ruled out is not offered anywhere in the CW paid report. A buyer with
 * a pork allergy was told to order bacon, a dairy allergy still got butter in every meal,
 * and the model suggested mayo to a reader allergic to eggs.
 *
 *   A. every allergy x diet x meals a day, through the real assembly, all food sections read back
 *   B. the free text real buyers typed, including exceptions ("most dairy (except butter/ghee)")
 *   C. the two model-written sections: rejected, re-asked, then the lines are taken out
 *   D. readers who ruled nothing out get the same food as before
 *   E. the matcher itself: "skip the cheese" is fine, "+ cheese" is not
 *
 * Run: node tests/report-allergies.test.mjs
 */
import path from 'node:path';
import { parseFoodExclusions, excludedFoodsIn, isFoodExcluded, foodProblemsIn, removeExcludedFoods } from '../api/food-exclusions.js';

let reply = '## Report #1: Executive Summary\n\nFood you like.';
let calls = [];
globalThis.fetch = async (url, o) => {
  if (!String(url).includes('anthropic.com')) throw new Error('unexpected network call to ' + url);
  calls.push(JSON.parse(o.body));
  return { ok: true, json: async () => ({ content: [{ text: typeof reply === 'function' ? reply(calls.length) : reply }] }) };
};
const api = await import('file://' + path.resolve(new URL('../api/calculator-api.js', import.meta.url).pathname));
const BASE = {
  sex: 'female', age: 58, heightFeet: 5, heightInches: 5, weight: 180, goalWeight: 150, lifestyle: 'light', goal: 'lose',
  deficit: 20, firstName: 'M', lastName: 'E', conditions: ['none'], symptoms: ['none'], medications: '', otherConditions: '',
  otherSymptoms: '', allergies: '', avoidFoods: '', mealsPerDay: 2, diet: 'carnivore',
};
const KEYS = ['log', 'info', 'warn', 'debug', 'error'];
async function render(over) {
  const was = KEYS.map(k => console[k]); KEYS.forEach(k => { console[k] = () => {}; });
  calls = [];
  try {
    const form = { ...BASE, ...over };
    const d = api.__test_buildReportData({ id: 'x', diet_type: form.diet, form_data: form });
    d.macros = api.__test_calculateMacros(form);
    return await api.__test_generateAllReports(d, 'k');
  } finally { KEYS.forEach((k, i) => { console[k] = was[i]; }); }
}
let pass = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); pass++; } catch (e) { failed++; console.log('FAIL', name, '-', e.message); }
}
const ok = (c, m) => { if (!c) throw new Error(m); };

// Written out by hand, not taken from the module, so a hole in the module still shows.
const MUST_NOT = {
  dairy: /\b(butter|ghee|cheese|cheddar|parmesan|sour cream|yogurt|milk)\b/i,
  lactose: /\b(butter|ghee|cheese|sour cream|milk)\b/i,
  eggs: /\b(eggs?|omelet|keep the mayo)\b/i,
  fish: /\b(fish|salmon|tuna|cod|mackerel|sardines?|herring)\b/i,
  shellfish: /\b(shrimp|crab|lobster|oysters?|clams?|mussels?)\b/i,
  pork: /\b(pork|bacon|baconator|ham|sausage|lard)\b/i,
  beef: /\b(beef|steak|ribeye|brisket|burger|jerky|tallow|carne asada|quarter pounder|dave's)\b/i,
  lamb: /\blamb\b/i,
  chicken: /\b(chicken|duck|turkey)\b/i,
  'tree nuts': /\b(nuts?|macadamias?|pecans?|almonds?)\b/i,
  peanuts: /\b(nuts?|macadamias?|pecans?|peanuts?)\b/i,
  avocado: /\bavocados?\b/i,
  'eggs, dairy, pork': /\b(eggs?|butter|cheese|ghee|bacon|pork|lard)\b/i,
};
// A line that names a food only to leave it out, or a fixed heading or picture link.
const clean = l => l.replace(/hide in the sauce, not the steak/, '').replace(/\b(no|without|skip|not) (the |any )?[\w' -]*?(butter|cheese|mayo|eggs?)\b/gi, '')
  .replace(/### 🥚 Dairy & Eggs|### Healthy Fats & Dairy|### Steakhouse \/ Seafood Restaurant|!\[.*?\]\(.*?\)/g, '')
  .replace(/\b(dairy|egg|nut)-free\b/gi, '');

const jobs = [];
for (const diet of ['carnivore', 'keto', 'lowcarb']) {
  for (const [allergies, re] of Object.entries(MUST_NOT)) {
    for (const mealsPerDay of [1, 2, 3]) {
      for (const field of ['allergies', 'avoidFoods']) {
        jobs.push([`A. ${diet}, ${mealsPerDay} meals, ${field}: ${allergies}`, async () => {
          const r = await render({ diet, mealsPerDay, [field]: allergies, allergies: field === 'allergies' ? allergies : '' });
          for (const n of [2, 3, 4, 7]) for (const l of r[n].split('\n')) {
            const m = clean(l).match(re); ok(!m, `Report #${n} offers "${m && m[0]}": ${l.trim().slice(0, 110)}`);
          }
          ok(/Report #7/.test(r[7]) && (r[7].match(/- Order: /g) || []).length >= 2, 'restaurant guide was emptied');
          ok(!/undefined|null|  \+|\+ *\n|, *\n/.test(r[7]), 'broken line in the restaurant guide');
          ok((r[3].match(/^\| Day \d+/gm) || []).length === 30, 'calendar is not 30 days');
          ok(field !== 'allergies' || /told us about a food allergy/.test(r[7]), 'no allergy note in the restaurant guide');
        }]);
      }
    }
  }
}
for (const [n, f] of jobs) await check(n, f);

await check('B. the November buyer: "Shellfish, pork" allergy, avoids lamb and goat', async () => {
  const r = await render({ allergies: 'Shellfish, pork', avoidFoods: 'Lamb, goat ' });
  for (const n of [2, 3, 4, 7]) ok(!/bacon|pork|lamb|shrimp/i.test(r[n]), `Report #${n}`);
});
await check('B. "Most dairy (except butter/ghee)" keeps butter, drops cheese', async () => {
  const r = await render({ allergies: 'NA', avoidFoods: 'Most dairy (except butter/ghee)' });
  ok(/tbsp Butter/.test(r[3]), 'butter was dropped'); ok(!/cheese/i.test(clean(r[7])), 'cheese still offered');
});
await check('B. "I can tolerate full fat dairy, I think, but not whole milk, yogurt, etc."', async () => {
  const ex = parseFoodExclusions({ avoidFoods: 'I can tolerate full fat dairy, I think, but not whole milk, yogurt, etc.' });
  ok(!isFoodExcluded('Butter', ex), 'butter dropped'); ok(isFoodExcluded('Milk', ex) && isFoodExcluded('yogurt', ex), 'milk or yogurt kept');
});
await check('B. "smoked salmon, raw fish" leaves cooked salmon in', () => {
  const ex = parseFoodExclusions({ avoidFoods: 'smoked salmon, raw fish' });
  ok(!isFoodExcluded('Salmon Fillet', ex) && isFoodExcluded('Smoked salmon plate', ex), ex.terms.join());
});
await check('B. organ meats, organs, liver', async () => {
  for (const a of ['Organs', 'Organ meats, cooked spinach ', 'liver']) ok(!/\bliver\b/i.test((await render({ avoidFoods: a }))[3]), a);
});
await check('B. no allergy answers mean no change', () => {
  for (const a of ['', 'None', 'none', 'NA', 'N/A', 'No allergies ', 'no known food allergies', 'nothing']) ok(!parseFoodExclusions({ allergies: a }).any, JSON.stringify(a));
});
await check('B. an allergy ignores the exception, and peanut butter is not butter', () => {
  ok(isFoodExcluded('Butter', parseFoodExclusions({ allergies: 'dairy except butter' })), 'butter kept');
  const nut = parseFoodExclusions({ allergies: 'peanut butter' });
  ok(!isFoodExcluded('Butter', nut) && excludedFoodsIn('Mixed nuts', nut.terms).length, 'nuts');
});

const MAYO = '## Report #1: Executive Summary\n\nPack your cooler.\n\n- Mayo or mustard packets\n- Cooked burger patties\n\nAdd a boiled egg on the side. Keep it simple.';
await check('C. the model offers mayo to an egg allergy: re-asked with the reason', async () => {
  reply = n => (n === 1 ? MAYO : 'Pack your cooler.\n\n- Cooked burger patties');
  const r = await render({ allergies: 'eggs' });
  ok(calls.length === 3, `calls ${calls.length}`); ok(/mayo/i.test(JSON.stringify(calls[1].messages)), 'reason not sent'); ok(!/mayo|egg/i.test(r[1]), r[1]);
});
await check('C. it never complies: the lines go, the rest stays', async () => {
  reply = MAYO; const r = await render({ allergies: 'eggs' });
  for (const n of [1, 6]) { ok(!/mayo|\begg/i.test(r[n]), r[n]); ok(/burger patties/.test(r[n]) && /Keep it simple/.test(r[n]), 'lost good lines'); }
});
await check('C. nuts and vegetables listed on a meat-only plan are caught, on keto they are not', async () => {
  reply = 'Snacks:\n\n- Nuts or nut butter packets\n- Pre-cut veggies\n- Beef sticks';
  ok(!/nut|veggies/i.test((await render({}))[6]), 'carnivore'); ok(/veggies/.test((await render({ diet: 'keto' }))[6]), 'keto');
});
await check('C. the reader\'s own challenge can be talked about, not put on a list', () => {
  const ex = parseFoodExclusions({ avoidFoods: 'cheese' }); const o = { ownWords: 'I snack on cheese at night' };
  ok(!foodProblemsIn('Cheese at night is a habit.', ex, o).length, 'sentence'); ok(foodProblemsIn('- Cheese sticks', ex, o).length, 'list');
});
reply = '## Report #1: Executive Summary\n\nFood you like.';

await check('D. nothing ruled out: butter, eggs, bacon and cheese are still there', async () => {
  const r = await render({});
  ok(/tbsp Butter/.test(r[3]) && /Eggs/.test(r[3]) && /Bacon/.test(r[3]), 'calendar'); ok(/eggs \+ bacon/.test(r[7]) && /Hard cheese/.test(r[7]), 'restaurant');
  ok(!/food allergy|general version/.test(r[7] + r[2]), 'allergy note shown to everyone'); ok(!/guacamole|nuts|vegetable/i.test(r[7]), 'plant food on carnivore');
});
await check('E. matcher', () => {
  const d = parseFoodExclusions({ allergies: 'dairy' }).terms;
  for (const t of ['no cheese', 'Skip the cheese', 'without butter', 'dairy-free', 'buttery']) ok(!excludedFoodsIn(t, d).length, `false hit: ${t}`);
  for (const t of ['Burger (no bun) + cheese', 'no bun, cheese', 'Cheese sticks', '1 tbsp Butter', 'sour cream']) ok(excludedFoodsIn(t, d).length, `missed: ${t}`);
  ok(removeExcludedFoods('Eat well. Add cheese. Rest.', { terms: d }) === 'Eat well. Rest.', 'sentence removal');
});

console.log(`${pass} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
