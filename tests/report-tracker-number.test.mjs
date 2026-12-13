#!/usr/bin/env node
/**
 * tests/report-tracker-number.test.mjs
 *
 * EVERY POINTER TO THE PROGRESS TRACKER NAMES ITS REAL NUMBER (2026-12-13).
 *
 * The stall section is shown to healthy fat-loss readers and withheld from everyone
 * else, so the tracker is Report #13 for some readers and Report #12 for the rest.
 * The timeline, science section, food guide and the Report #1 prompt all said
 * "Report #12, your tracker", so every healthy fat-loss reader was sent to the stall
 * section instead. Found while reading a rendered Keto report.
 *
 * The number now comes from one section list (cwReportSectionPlan). This renders the
 * full report through the real path for each reader type and asserts, from the
 * rendered text:
 *   A. the tracker is filed under the number its own heading shows
 *   B. every sentence that points at the tracker names that number, and each of
 *      those sentences is present (so a dropped pointer cannot pass by absence)
 *   C. the Report #1 prompt tells the model the same number
 *   D. the stall section, when shown, sits directly before the tracker
 *   E. no "Report #" without a number, and no pointer to a section that does not exist
 *
 * Run: node tests/report-tracker-number.test.mjs
 */
import path from 'node:path';

const API = path.resolve(new URL('../api/calculator-api.js', import.meta.url).pathname);
const MC = path.resolve(new URL('../api/medical-context.js', import.meta.url).pathname);

const prompts = [];
globalThis.fetch = async (url, opts) => {
  if (String(url).includes('anthropic.com')) {
    prompts.push(String(opts && opts.body || ''));
    return { ok: true, json: async () => ({ content: [{ text: '[AI SECTION STUBBED]' }] }) };
  }
  throw new Error('unexpected network call to ' + url);
};

const api = await import('file://' + API);
const { KIDNEY_ACK_VERSION } = await import('file://' + MC);

const BASE = {
  sex: 'female', age: 58, heightFeet: 5, heightInches: 5, weight: 180, goalWeight: 150,
  lifestyle: 'light', exercise: '1-2', goal: 'lose', deficit: 20, ratio: 'moderate',
  email: 'tracker-number-fixture@example.com', firstName: 'Fixture', lastName: 'Persona',
  medications: '', conditions: ['none'], otherConditions: '', symptoms: ['none'], otherSymptoms: '',
  allergies: '', avoidFoods: '', carnivoreExperience: 'beginner', goals: ['weight-loss'],
  cookingSkill: 'basic', budget: 'moderate', mealsPerDay: 2, diet: 'carnivore',
};

// [label, form overrides, tracker number the reader must see]
const READERS = [
  ['fat loss, nothing declared (carnivore)', {}, 13],
  ['fat loss, nothing declared (keto)', { diet: 'keto' }, 13],
  ['fat loss, nothing declared (low carb)', { diet: 'lowcarb' }, 13],
  ['fat loss, nothing declared (pescatarian)', { diet: 'pescatarian' }, 13],
  ['maintain goal', { goal: 'maintain', goals: ['energy'] }, 12],
  ['gain goal', { goal: 'gain', goals: ['muscle'] }, 12],
  ['fat loss + a medicine', { medications: 'lisinopril' }, 12],
  ['fat loss + a heart condition', { conditions: ['heart-disease'] }, 12],
  ['fat loss + pregnancy', { otherConditions: 'pregnant or breastfeeding' }, 12],
  ['fat loss + kidney disease', { conditions: [], otherConditions: 'Chronic kidney disease, stage 3' }, 12],
  ['fat loss + kidney disease, acknowledged', {
    conditions: [], otherConditions: 'Chronic kidney disease, stage 3',
    kidney_risk_ack: { version: KIDNEY_ACK_VERSION, at: '2026-10-12T21:10:00.000Z' },
  }, 12],
];

// Every sentence in the report that points at the tracker. Each must appear, and
// each must name the tracker's real number.
const POINTERS = [
  ['timeline: write it down', /Write down how you actually feel each day in Report #(\d+), your 30-Day Symptom and Progress Tracker/],
  ['timeline: your own notes', /your own notes in Report #(\d+) are the only version/],
  ['science: your own results', /which is what Report #(\d+) is for/],
  ['food guide: adaptation outlook', /Report #(\d+) is where you record what actually changed for you/],
];

let passed = 0;
const failures = [];
const check = (who, label, ok, detail = '') => {
  if (ok) passed++; else failures.push({ who, label, detail });
};

const quiet = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
for (const [who, extra, want] of READERS) {
  const form = { ...BASE, ...extra };
  const session = { id: 'fixture', email: form.email, first_name: form.firstName,
    last_name: form.lastName, diet_type: form.diet, form_data: form };
  prompts.length = 0;
  let sections;
  for (const [k] of quiet) console[k] = () => {};
  try {
    const data = api.__test_buildReportData(session);
    data.macros = api.__test_calculateMacros(form);
    sections = await api.__test_generateAllReports(data, 'sk-fixture-not-a-real-key');
  } catch (err) {
    for (const [k, fn] of quiet) console[k] = fn;
    check(who, 'report renders', false, err.message.split('\n')[0]);
    continue;
  } finally {
    for (const [k, fn] of quiet) console[k] = fn;
  }
  const all = Object.values(sections).join('\n');
  const keys = Object.keys(sections).map(Number).sort((a, b) => a - b);

  // A. the tracker's own heading and its slot agree, and it is the number we expect
  const trackerKey = keys.find(n => /^\s*## Report #\d+: 30-Day Symptom & Progress Tracker/.test(sections[n]));
  const heading = (String(sections[trackerKey] || '').match(/## Report #(\d+):/) || [])[1];
  check(who, `A. tracker is Report #${want}`, trackerKey === want && Number(heading) === want,
    `filed under #${trackerKey}, headed #${heading}`);
  check(who, 'A. tracker is the last section', trackerKey === keys[keys.length - 1]);

  // B. every pointer is there and names the tracker's number
  for (const [label, re] of POINTERS) {
    const hits = [...all.matchAll(new RegExp(re.source, 'g'))].map(m => Number(m[1]));
    check(who, `B. ${label}: present`, hits.length > 0, 'pointer missing from the rendered report');
    check(who, `B. ${label}: names Report #${want}`, hits.length > 0 && hits.every(n => n === want),
      `says #${hits.join(', #')}`);
  }

  // C. the Report #1 prompt names the same number
  const p = prompts.join('\n');
  const promptNums = [...p.matchAll(/Point them at Report #(\d+), their own tracker/g)].map(m => Number(m[1]));
  check(who, `C. Report #1 prompt points at Report #${want}`,
    promptNums.length > 0 && promptNums.every(n => n === want), `prompt says #${promptNums.join(', #') || 'nothing'}`);

  // D. stall section, when shown, is directly before the tracker and headed to match
  const stallKey = keys.find(n => /The Stall-Breaker Protocol/.test(sections[n]));
  if (want === 13) {
    const sh = (String(sections[stallKey] || '').match(/## Report #(\d+): The Stall-Breaker/) || [])[1];
    check(who, 'D. stall section is Report #12, headed #12', stallKey === 12 && Number(sh) === 12,
      `filed #${stallKey}, headed #${sh}`);
  } else {
    check(who, 'D. no stall section', stallKey === undefined);
  }

  // E. no bare "Report #", no pointer past the end of the report
  check(who, 'E. no "Report #" without a number', !/Report #(?!\d)/.test(all),
    (all.match(/.{40}Report #(?!\d).{20}/) || [''])[0]);
  const named = [...all.matchAll(/Report #(\d+)/g)].map(m => Number(m[1]));
  const max = keys[keys.length - 1];
  check(who, `E. every "Report #N" exists (1..${max})`, named.every(n => n >= 1 && n <= max),
    `names #${named.filter(n => n > max).join(', #')}`);
}

if (failures.length) {
  for (const f of failures) console.log(`  FAIL [${f.who}] ${f.label}${f.detail ? ' :: ' + f.detail : ''}`);
}
console.log(`report-tracker-number: ${passed} passed, ${failures.length} failed  (${READERS.length} readers, groups A B C D E)`);
process.exit(failures.length ? 1 : 0);
