/**
 * Who the CW report turns away (Brew, 2026-12-28), checked on the server, plus the rules
 * the form and the server share. Pregnant or breastfeeding, anorexia or bulimia, and
 * SGLT2 pills get no report, ticked or typed. Nobody is built a report unasked.
 * PescoDial is never asked. Nothing is sent: fetch is stubbed.
 *
 * Run: node tests/health-checklist.test.mjs
 */
import worker from '../api/calculator-api.js';
import {
  CHECKLIST_COPY, CHECKLIST_GROUPS, toggleChecklist, checklistStop, checklistAnswered, checklistStopCopy,
} from '../api/health-checklist.js';

let passed = 0, failed = 0;
const check = (name, ok, detail = '') => {
  if (ok) passed++; else { failed++; console.error(`FAIL ${name}${detail ? ` :: ${detail}` : ''}`); }
};

const FORM = {
  sex: 'female', age: 54, heightFeet: 5, heightInches: 5, weight: 186, goalWeight: 150, goal: 'lose', deficit: 20,
  diet: 'Carnivore', selectedProtocol: 'Carnivore', firstName: 'Test', lifestyle: 'sedentary', exercise: '1-2',
  goals: ['weightloss'], medications: '', conditions: [], symptoms: [],
};
const ENV = { SUPABASE_URL: 'https://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ANTHROPIC_API_KEY: 'k' };
const PROSE = 'Your daily numbers \u2014 all of them \u2014 are listed below. Take these figures to your doctor before you start.';

async function init(answers, diet = 'Carnivore') {
  const real = globalThis.fetch, log = [console.log, console.warn];
  let model = 0, saved = 0, html = '';
  console.log = console.warn = () => {};
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('anthropic')) { model++; return new Response(JSON.stringify({ content: [{ text: PROSE }] })); }
    if (u.includes('cw_assessment_sessions')) {
      return new Response(JSON.stringify([{ id: '00000000-0000-4000-8000-00000000c0de', email: 'buyer@example.com',
        payment_status: 'completed', diet_type: diet, form_data: { ...FORM, ...answers } }]));
    }
    if (u.includes('calculator_reports') && opts.method === 'POST') { saved++; html = JSON.parse(opts.body).report_html || opts.body; }
    return new Response('[]', { status: 200 });
  };
  try {
    const res = await worker.fetch(new Request('https://api.test/api/v1/calculator/report/init', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ session_id: '00000000-0000-4000-8000-00000000c0de' }),
    }), ENV, { waitUntil() {} });
    return { status: res.status, body: await res.json(), model, saved, html };
  } finally { globalThis.fetch = real; [console.log, console.warn] = log; }
}

const NONE = { healthChecklist: ['none'] };
const refused = async (name, answers, group) => {
  const r = await init(answers);
  check(`A. ${name}: refused`, r.status === 422 && r.body.code === 'HEALTH_CHECKLIST_STOP', `${r.status} ${r.body.code}`);
  check(`A. ${name}: right group`, r.body.details?.groups?.includes(group), JSON.stringify(r.body.details));
  check(`A. ${name}: nothing written or saved`, r.model === 0 && r.saved === 0, `model=${r.model} saved=${r.saved}`);
};
for (const g of CHECKLIST_GROUPS) await refused(`ticked ${g}`, { healthChecklist: [g] }, g);
await refused('ticks None but types Jardiance', { ...NONE, medications: 'jardiance 10mg' }, 'sglt2');
await refused('ticks None but types it as a symptom note', { ...NONE, otherSymptoms: 'thirsty since Farxiga' }, 'sglt2');
await refused('ticks None but types pregnant', { ...NONE, otherConditions: 'pregnant, 12 weeks' }, 'pregnant');
await refused('ticks None but types bulimia', { ...NONE, otherConditions: 'bulimia in my 20s' }, 'eating_disorder');

const unasked = await init({});
check('B. never asked: no report', unasked.status === 422 && unasked.body.code === 'HEALTH_CHECKLIST_REQUIRED' && unasked.model === 0,
  `${unasked.status} ${unasked.body.code}`);
const junk = await init({ healthChecklist: ['whatever'] });
check('B. an answer we do not know is not an answer', junk.body.code === 'HEALTH_CHECKLIST_REQUIRED', junk.body.code);

// The people Brew wants to keep. None of these may be turned away.
for (const [name, a] of [
  ['no medicines', {}], ['insulin', { medications: 'insulin', conditions: ['diabetes'] }], ['metformin', { medications: 'Metformin' }],
  ['blood pressure pill', { medications: 'Lisinopril' }], ['inhaler', { medications: 'albuterol inhaler' }],
  ['binge eating', { otherConditions: 'I binge eat at night' }], ['not pregnant', { otherConditions: 'not pregnant' }],
]) {
  const r = await init({ ...NONE, ...a });
  check(`C. ${name}: gets a report`, r.status === 200 && r.body.status === 'generated', `${r.status} ${r.body.code || r.body.status}`);
}

const written = await init(NONE);
check('C. a long dash from the writer never reaches the reader', /numbers, all of them, are listed/.test(written.html) && !/numbers\s*\u2014/.test(written.html),
  written.html.match(/Your daily numbers.{0,40}/)?.[0]);

check('D. PescoDial is never asked', checklistAnswered({ diet_type: 'pesco-keto' }) &&
  checklistStop({ diet_type: 'pesco-keto', medications: 'jardiance' }).groups.length === 0);

check('E. None clears the others', JSON.stringify(toggleChecklist(['pregnant', 'sglt2'], 'none')) === '["none"]');
check('E. a tick clears None', JSON.stringify(toggleChecklist(['none'], 'pregnant')) === '["pregnant"]');
check('E. a second press unticks', JSON.stringify(toggleChecklist(['pregnant'], 'pregnant')) === '[]');

const all = JSON.stringify([CHECKLIST_COPY, ...[['pregnant'], ['eating_disorder'], ['sglt2'], CHECKLIST_GROUPS]
  .flatMap(groups => [checklistStopCopy({ groups }), checklistStopCopy({ groups, ticked: [] })])]);
check('F. never says they were not charged', !/not been charged|haven't been charged/i.test(all));
check('F. never lists eating disorder behaviours', !/laxative|purg|vomit(ing)? after|throw(ing)? up|starv/i.test(all));
check('F. no em dash', !all.includes('\u2014'));
check('F. the two buttons are the ones Brew asked for', CHECKLIST_COPY.refundButton === 'Please refund me' && CHECKLIST_COPY.backButton === 'I checked the wrong box');
check('F. nobody is told to email us for the refund up front', !/write|email/i.test(CHECKLIST_COPY.refundNote));

console.log(`health-checklist: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
