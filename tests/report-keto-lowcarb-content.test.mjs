#!/usr/bin/env node
/**
 * tests/report-keto-lowcarb-content.test.mjs
 *
 * KETO AND LOW CARB GET THEIR OWN DINING AND STALL SECTIONS, AND NOBODY AT
 * MAINTENANCE IS TOLD TO CUT FAT (2026-12-12).
 *
 * Found by an outside audit of the CW sales cards (PR 203): the Keto and Low Carb
 * paid report reused carnivore copy for Report #7 (three beef patties, beef jerky)
 * and Report #12 ("Trust Carnivore", "Don't add carbs", a hidden-carb check that only
 * read processed-meat labels). Separately, a fat-loss reader whose calories were moved
 * to maintenance for a medical reason still got "Reduce added fat by 20%".
 *
 * Every assertion reads the RENDERED report, built through the real path
 * (buildReportData + calculateMacros + generateAllReports, AI sections stubbed).
 *
 *   A. Keto: own restaurant guide and own stall section, no carnivore copy
 *   B. Low Carb: own copy, more flexible than keto, never "Don't add carbs"
 *   C. Keto and Low Carb are not the same text under two labels
 *   D. Carnivore and Pescatarian are unchanged
 *   E. Every spelling of low carb gets the low carb copy
 *   F. Allergies and the avoid-list drop packing items and swap egg orders
 *   G. Maintenance by medical context withholds the stall section, for every diet,
 *      on the blunt signal (a medicine nobody could parse still counts)
 *
 * Run: node tests/report-keto-lowcarb-content.test.mjs
 */
import path from 'node:path';

const API = path.resolve(new URL('../api/calculator-api.js', import.meta.url).pathname);
const MC = path.resolve(new URL('../api/medical-context.js', import.meta.url).pathname);

globalThis.fetch = async (url) => {
  if (String(url).includes('anthropic.com')) {
    return { ok: true, json: async () => ({ content: [{ text: '[AI SECTION STUBBED]' }] }) };
  }
  throw new Error('unexpected network call to ' + url);
};

const api = await import('file://' + API);
const { deriveMedicalContext } = await import('file://' + MC);
const buildReportData = api.__test_buildReportData;
const calculateMacros = api.__test_calculateMacros;
const generateAllReports = api.__test_generateAllReports;

const BASE = {
  sex: 'female', age: 58, heightFeet: 5, heightInches: 5, weight: 180, goalWeight: 150,
  lifestyle: 'light', exercise: '1-2', goal: 'lose', deficit: 20, ratio: 'moderate',
  email: 'keto-lowcarb-fixture@example.com', firstName: 'Fixture', lastName: 'Persona',
  medications: '', conditions: ['none'], otherConditions: '', symptoms: ['none'], otherSymptoms: '',
  allergies: '', avoidFoods: '', previousDiets: '', whatWorked: '', carnivoreExperience: 'beginner',
  goals: ['weight-loss'], biggestChallenge: '', cookingSkill: 'basic', budget: 'moderate',
  familySituation: 'partner', workTravel: 'rarely', additionalNotes: '', mealsPerDay: 2,
};

let passed = 0;
const failures = [];
const check = (group, label, ok, detail = '') => {
  if (ok) passed++; else failures.push({ group, label, detail });
};

const quiet = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
async function render(overrides) {
  const form = { ...BASE, ...overrides };
  const session = { id: 'fixture', email: form.email, first_name: form.firstName,
    last_name: form.lastName, diet_type: form.diet, form_data: form };
  for (const [k] of quiet) console[k] = () => {};
  try {
    const data = buildReportData(session);
    data.macros = calculateMacros(form);
    const sections = await generateAllReports(data, 'sk-fixture-not-a-real-key');
    return { sections, all: Object.values(sections).join('\n'), form };
  } finally {
    for (const [k, fn] of quiet) console[k] = fn;
  }
}

// Carnivore copy that must never reach a keto or low carb reader.
const CARNIVORE_ONLY = [
  /3x Beef Patties/, /Beef jerky \(check sugar content\)/, /Trust Carnivore/,
  /Switch to plain meats and dairy/, /When in Doubt, Order Fish or Steak/,
  /A plain steak with butter is available almost everywhere/, /meat's natural fat/,
];
const noEmDash = s => !/[—–]/.test(s);

const keto = await render({ diet: 'keto' });
const low = await render({ diet: 'lowcarb' });

// A  Keto --------------------------------------------------------------------
{
  const r7 = keto.sections[7] || '', r12 = keto.sections[12] || '';
  check('A', 'keto #7 is the dining guide', /^## Report #7: Dining Out/.test(r7));
  check('A', 'keto rule #3 is protein and green vegetables',
    r7.includes('When in Doubt, Order Protein and Green Vegetables'));
  check('A', 'keto #7 names restaurant hidden carbs',
    r7.includes('Is there any sugar, flour or cornstarch in this?'));
  check('A', 'keto #12 is the stall section', /^## Report #12: The Stall-Breaker Protocol/.test(r12));
  check('A', 'keto stall checks sauces and dressings', r12.includes('Carbs Hiding in Sauces, Dressings and Condiments'));
  check('A', 'keto stall checks sweeteners and sugar alcohols', /maltitol/.test(r12) && /"Sugar-Free"/.test(r12));
  check('A', 'keto stall explains net vs total carbs', /"Net carbs" is the company's own math/.test(r12) && /total carbs on the back/.test(r12));
  check('A', 'keto stall ties to the reader\'s own carb number', r12.includes('daily carb number from page one'));
  check('A', 'keto closing names the diet', r12.includes("Don't quit Keto"));
  for (const re of CARNIVORE_ONLY) {
    check('A', `no carnivore copy in keto report: ${re}`, !re.test(keto.all));
  }
  check('A', 'keto #7 and #12 have no em or en dashes', noEmDash(r7) && noEmDash(r12));
  check('A', 'keto stall adds no new percentage cuts', !/\d+%/.test(r12));
}

// B  Low Carb ----------------------------------------------------------------
{
  const r7 = low.sections[7] || '', r12 = low.sections[12] || '';
  check('B', 'low carb rule #3 allows one small starch',
    r7.includes('When in Doubt, Order Protein and Vegetables, Then One Small Starch'));
  check('B', 'low carb orders include a starchy side', /small baked potato/.test(r7) && /steamed rice/.test(r7));
  check('B', 'low carb stall has portion creep', r12.includes('### 2. Portion Creep'));
  check('B', 'low carb stall checks labels and sugar alcohols', /"Net Carb" Labels/.test(r12) && /maltitol/.test(r12));
  check('B', 'low carb never says "Don\'t add carbs"', !/Don't add carbs/.test(low.all));
  for (const re of CARNIVORE_ONLY) {
    check('B', `no carnivore copy in low carb report: ${re}`, !re.test(low.all));
  }
  check('B', 'low carb #7 and #12 have no em or en dashes', noEmDash(r7) && noEmDash(r12));
  check('B', 'low carb stall adds no new percentage cuts', !/\d+%/.test(r12));
}

// C  Not one text under two labels ------------------------------------------
check('C', 'keto and low carb dining guides differ', keto.sections[7] !== low.sections[7]);
check('C', 'keto and low carb stall sections differ', keto.sections[12] !== low.sections[12]);
check('C', 'keto copy does not leak into low carb', !/Protein and Green Vegetables/.test(low.all));
check('C', 'low carb copy does not leak into keto', !/One Small Starch|Portion Creep/.test(keto.all));

// D  Carnivore and Pescatarian unchanged ------------------------------------
{
  const carn = await render({ diet: 'carnivore' });
  check('D', 'carnivore still gets the beef dining guide', (carn.sections[7] || '').includes('3x Beef Patties'));
  check('D', 'carnivore still gets its stall section', (carn.sections[12] || '').includes('Trust Carnivore'));
  check('D', 'carnivore stall still has the fat step', (carn.sections[12] || '').includes('Reduce added fat by 20%'));
  check('D', 'no keto copy in carnivore', !/maltitol|One Small Starch|Protein and Green Vegetables/.test(carn.all));
  const pesc = await render({ diet: 'pescatarian' });
  check('D', 'pescatarian still gets its stall section', (pesc.sections[12] || '').includes('Trust Pescatarian'));
  check('D', 'pescatarian still gets the fish dining guide', (pesc.sections[7] || '').includes('Filet-O-Fish'));
}

// E  Spellings ----------------------------------------------------------------
for (const spelling of ['Low Carb', 'low-carb', 'LowCarb']) {
  const r = await render({ diet: spelling });
  check('E', `"${spelling}" gets the low carb stall section`, (r.sections[12] || '').includes('Portion Creep'));
}
{
  const r = await render({ diet: 'Keto' });
  check('E', '"Keto" gets the keto dining guide', (r.sections[7] || '').includes('Protein and Green Vegetables'));
}

// F  Allergies and avoid-list ------------------------------------------------
{
  const egg = await render({ diet: 'keto', allergies: 'eggs' });
  const r7 = egg.sections[7] || '';
  check('F', 'egg allergy drops the hard-boiled eggs', !/Hard-boiled eggs/.test(r7));
  check('F', 'egg allergy swaps the diner order', r7.includes('Burger patty or ham steak') && !/Eggs any style/.test(r7));
  check('F', 'egg allergy drops the mayo at Wendy\'s', /Baconator, no bun, no ketchup, no mayo/.test(r7) && !/keep the mayo/.test(r7));
  const lowEgg = await render({ diet: 'lowcarb', allergies: 'egg' });
  check('F', 'low carb egg allergy swaps the omelet', !/Veggie omelet|keep the mayo|Hard-boiled/.test(lowEgg.sections[7] || ''));

  const nut = await render({ diet: 'keto', allergies: 'tree nuts' });
  check('F', 'nut allergy drops the nut packing item', !/macadamias or pecans/.test(nut.sections[7] || ''));
  const dairy = await render({ diet: 'lowcarb', allergies: 'dairy' });
  check('F', 'dairy allergy drops the cheese packing item', !/Cheese sticks/.test(dairy.sections[7] || ''));
  const tuna = await render({ diet: 'keto', avoidFoods: 'tuna' });
  check('F', 'avoid-list drops the tuna packing item', !/Tuna pouches/.test(tuna.sections[7] || ''));

  const control = keto.sections[7] || '';
  check('F', 'control: no allergy keeps every packing item',
    /Hard-boiled eggs/.test(control) && /macadamias/.test(control) && /Tuna pouches/.test(control) && /Hard cheese/.test(control));
}

// G  Maintenance by medical context ------------------------------------------
{
  const CASES = [
    ['a blood-pressure medicine', { medications: 'lisinopril' }],
    ['a medicine nobody could parse', { medications: 'the little white one for my heart' }],
    ['a heart condition', { conditions: ['heart-disease'] }],
    ['pregnancy', { otherConditions: 'pregnant or breastfeeding' }],
    ['kidney disease', { conditions: [], otherConditions: 'Chronic kidney disease, stage 3' }],
  ];
  for (const diet of ['carnivore', 'keto', 'lowcarb', 'pescatarian']) {
    for (const [label, extra] of CASES) {
      const r = await render({ diet, ...extra });
      const guidance = deriveMedicalContext({ ...r.form }).calorieGuidance;
      if (guidance === 'normal') {
        // The fixture did not trip the gate it is meant to test: that is a test bug.
        check('G', `${diet} + ${label}: fixture moves calories off normal`, false, `calorieGuidance=${guidance}`);
        continue;
      }
      const nums = Object.keys(r.sections).map(Number).filter(n => r.sections[n]).sort((a, b) => a - b);
      check('G', `${diet} + ${label}: no stall section`, !/Stall-Breaker Protocol/.test(r.all));
      check('G', `${diet} + ${label}: no fat or dairy cut`, !/Reduce added fat|reduce by 50%/i.test(r.all));
      check('G', `${diet} + ${label}: tracker renumbered to #12`,
        /^## Report #12: 30-Day Symptom/.test(r.sections[12] || '') && !r.sections[13]);
      check('G', `${diet} + ${label}: sections contiguous`, nums.every((n, i) => i === 0 || n === nums[i - 1] + 1));
    }
    // Control: the same reader with nothing declared keeps the section.
    const healthy = diet === 'keto' ? keto : diet === 'lowcarb' ? low : await render({ diet });
    check('G', `${diet} healthy fat-loss control keeps the stall section`,
      /Stall-Breaker Protocol/.test(healthy.all) && /^## Report #13/.test(healthy.sections[13] || ''));
  }
  // A symptom alone is not a medical context: calories stay normal and so does the section.
  const sym = await render({ diet: 'keto', symptoms: ['bloating'] });
  check('G', 'a symptom alone keeps the stall section', /Stall-Breaker Protocol/.test(sym.all));
}

if (failures.length) {
  for (const f of failures) console.log(`  FAIL [${f.group}] ${f.label}${f.detail ? ' :: ' + f.detail : ''}`);
}
console.log(`report-keto-lowcarb-content: ${passed} passed, ${failures.length} failed  (groups A B C D E F G)`);
process.exit(failures.length ? 1 : 0);
