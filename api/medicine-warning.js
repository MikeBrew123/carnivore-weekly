/**
 * api/medicine-warning.js
 *
 * CW report: numbers plus a clear warning (Brew, 2026-12-28; copy by Sarah, approved the
 * same day). A reader on a medicine or with a condition keeps the weight-loss number they
 * paid for and one meal plan built on it. Beside it they get this warning, and a
 * maintenance number to stay at until they have talked to a professional.
 *
 * On a sugar-lowering medicine the maintenance number is replaced by "talk to whoever
 * manages your medicine before you cut carbs": the risk there is the carb drop, and extra
 * calories do not fix it.
 *
 * WHO gets the warning is decided by blunt signals in deriveMedicalContext (anything typed
 * as a medicine or condition). The word lists here only choose which lines they read.
 * PescoDial, kidney and pregnancy readers never reach this file (ctx.medicineWarning null).
 */

const SUGAR_MEDICINE = /insulin|lantus|toujeo|basaglar|tresiba|levemir|semglee|humalog|novolog|humulin|novolin|fiasp|lispro|aspart|glargine|metformin|glucophage|janumet|jentadueto|glip[iy]zide|glucotrol|glyburide|glimepiride|amaryl|gliclazide|diamicron|sulfonylurea|repaglinide|nateglinide|gliptin|januvia|tradjenta|onglyza|gliflozin|glutide|victoza|saxenda|ozempic|wegovy|rybelsus|trulicity|tirzepatide|mounjaro|zepbound|exenatide|byetta|bydureon|glitazone|actos|acarbose/;
const THINNER = /warfarin|warferin|warfrin|c[ou]u?m[ai]din|jantoven|xaban|eliquis|xarelto|savaysa|dabigatran|pradaxa|clopidogrel|plavix|ticagrelor|brilinta|prasugrel|effient|heparin|enoxaparin|lovenox|anticoag|blood thinner/;
const PRESSURE_MEDICINE = /blood pressure|water pill|diuretic|\bace inhibitor|beta ?blocker|furosemide|lasix|bumetanide|torsemide|thiazide|hctz|chlorthalidone|indapamide|metolazone|spironolactone|aldactone|eplerenone|triamterene|amiloride|dyazide|maxzide|\w+pril\b|\w+sartan\b|entresto|aliskiren|\w+olol\b|carvedilol|coreg|toprol|lopressor|amiodarone|digoxin|diltiazem|cardizem|verapamil|\w+dipine\b|norvasc|clonidine|hydralazine|\w+azosin\b|nitroglycerin|isosorbide/;
const PRESSURE_CONDITION = /\bheart(?! ?burn)|cardi|\bchf\b|\ba ?fib\b|atrial|arrhythmi|palpitation|hypertens|blood pressure|\bbp\b|\bstroke\b|angina/;
const SURGERY = /bariatric|gastric (bypass|sleeve|band)|gastrectomy|lap ?band|roux|duodenal switch|weight ?loss surgery/;
const BINGE = /\bbinge(?! ?(watch|drink))|\bbinge?ing\b(?! ?(on )?(tv|netflix|shows))/;

const flat = s => String(s || '').toLowerCase().replace(/[-_]+/g, ' ').replace(/insulin resist\w*/g, 'ir');

/** Binge eating keeps the normal plan and gets one supportive line. */
export const mentionsBinge = s => BINGE.test(flat(s));

const LABELS = { pcos: 'PCOS', copd: 'COPD', ibs: 'IBS' };
const label = s => {
  const t = s.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return LABELS[t.toLowerCase()] || t;
};
const capped = (items, sep) => {
  const kept = [];
  for (const i of items) {
    if (kept.length && kept.join(', ').length + i.length > 240) return `${kept.join(', ')} and the rest of what you listed`;
    kept.push(i.length > 240 ? `${i.slice(0, 237).trim()}...` : i);
  }
  return sep === 'and' && kept.length > 1
    ? `${kept.slice(0, -1).join(', ')} and ${kept[kept.length - 1]}`
    : kept.join(', ');
};

/**
 * Which warning lines this reader needs. Called by deriveMedicalContext with the reader's
 * own items; `notes` is everything else they typed (symptoms, notes boxes).
 */
export function readMedicineSignals({ conditions, medications, notes }) {
  const conds = conditions.filter(c => !mentionsBinge(c));
  const all = flat([...conds, ...medications, notes].join(' | '));
  const med = flat([...medications, notes].join(' | '));
  const known = m => SUGAR_MEDICINE.test(m) || THINNER.test(m) || PRESSURE_MEDICINE.test(m);
  const diabetes = /diabet/.test(all);
  const sugarMedicine = SUGAR_MEDICINE.test(all);
  return {
    reported: capped([...conds, ...medications].map(label), 'comma') || 'the health details in your notes',
    sugarMedicine,
    diabetes,
    // A diabetic's medicine we do not recognise is treated as one that lowers sugar.
    talkBeforeCuttingCarbs: sugarMedicine || (diabetes && medications.length > 0),
    pressureOrHeart: PRESSURE_CONDITION.test(all) || PRESSURE_MEDICINE.test(med),
    thinner: THINNER.test(all),
    otherMedicine: medications.some(m => !known(flat(m))),
    surgery: SURGERY.test(all),
    otherConditions: capped(conds.filter(c => {
      const f = flat(c);
      return !(known(f) || /diabet/.test(f) || PRESSURE_CONDITION.test(f) || SURGERY.test(f));
    }).map(label), 'and'),
  };
}

const cal = n => Number(n).toLocaleString('en-US');
const TALK_FIRST = 'Talk to whoever manages your medicine before you cut carbs.';

/** The weight-loss number and the holding number, or null when there is no deficit. */
export function twoNumbers(macros = {}) {
  const goal = Number(macros.calories);
  const maintenance = Math.round(Number(macros.tdee));
  if (!macros.calories || !Number.isFinite(goal) || !Number.isFinite(maintenance) || maintenance <= goal) return null;
  return { goal, maintenance, difference: maintenance - goal };
}

/** "Read this first" plus the two numbers. Sits under Report #1's heading. */
export function buildMedicineWarningBox(ctx, macros) {
  const w = ctx.medicineWarning;
  const numbers = twoNumbers(macros);
  const points = [
    w.sugarMedicine && "Eating far fewer carbs while you take this medicine can drop your blood sugar too low. Eating more calories doesn't fix that, so talk to whoever manages your medicine before you cut carbs.",
    w.diabetes && 'Cutting carbs can change your blood sugar quickly. You know your readings better than we do, so ask your care team how often to check and what number should make you call.',
    w.pressureOrHeart && 'Eating low carb and losing weight can both lower blood pressure, and with some medicines it can drop too far. Ask your doctor what to watch for, and call them if you feel dizzy or lightheaded.',
    w.thinner && 'Big changes in what you eat can affect how some blood thinners work, and that includes eating more or fewer greens, which are high in vitamin K. Talk to whoever manages your blood thinner before you change your meals.',
    w.otherMedicine && 'A big change in food or weight can affect how some medicines work, or how they feel on your stomach. Your pharmacist can check yours against this plan.',
    w.surgery && 'The portions here may be too big for you, and your vitamin needs may be different. Show the plan to your surgery team or a dietitian first.',
    w.otherConditions && `You told us about ${w.otherConditions}. A form can't tell us how this way of eating fits with that, so show this plan to the person who looks after it.`,
  ].filter(Boolean);
  const box = [
    '> ### Read this first',
    '>',
    `> You told us about: ${w.reported}. You're still getting the ${numbers ? 'weight-loss ' : ''}plan you paid for. Here's what to know before you use it.`,
    '>',
    ...points.map(p => `> - ${p}`),
    ...(points.length ? ['>'] : []),
    `> Please don't change, stop or re-time any medicine because of this report. This is ${numbers ? 'weight-loss' : 'food'} guidance, not medical advice, so **please speak with your doctor or pharmacist before you start.**`,
  ].join('\n');
  if (!numbers) return box;
  return [
    box,
    `**Your weight-loss number: ${cal(numbers.goal)} calories a day**`,
    "This is the number your meal plan is built on, for when you've had that talk and you're ready to start.",
    ...(w.talkBeforeCuttingCarbs
      ? [`**Until you've had that talk:** ${TALK_FIRST}`]
      : [
        `**Until you speak with a professional: ${cal(numbers.maintenance)} calories a day**`,
        "This is about what it takes to hold your weight steady. Stay here until you've talked with your doctor or pharmacist.",
      ]),
  ].join('\n\n');
}

/** The small warning at the top of the meal plan. Empty when there is no deficit. */
export function buildMealPlanNumberNote(ctx, macros, foodExample = '') {
  const numbers = ctx.medicineWarning && twoNumbers(macros);
  if (!numbers) return '';
  const lead = `> **This plan uses your weight-loss number, ${cal(numbers.goal)} calories a day.** `;
  if (ctx.medicineWarning.talkBeforeCuttingCarbs) return lead + TALK_FIRST;
  return lead + 'It doesn\'t use your "until you speak with a professional" number. Until you\'ve had that talk, ' +
    `eat about ${cal(Math.round(numbers.difference / 10) * 10)} calories a day more than the plan shows` +
    `${foodExample ? `, with ${foodExample}` : ''}.`;
}

export const BINGE_SUPPORT_LINE =
  "You mentioned binge eating, and you're in good company here. Take this one meal at a time, no guilt, " +
  "and if you'd like more support, your doctor is a good place to start.";

export const HEALTHY_START_LINE = 'Check with your doctor before you start any new diet, including this one.';

/** What the two model-written sections are told about these numbers. */
export function medicineWarningRule(ctx) {
  const w = ctx.medicineWarning;
  return '- This reader keeps the numbers in MACRO TARGETS, with a printed warning beside them. Restate those ' +
    'numbers exactly and work out no others. Never say the plan or the numbers are safe or right for them. ' +
    (w.talkBeforeCuttingCarbs
      ? 'Do not suggest they start cutting carbs today: say to talk to whoever manages their medicine first.'
      : 'Any first step must come after they have spoken with their doctor or pharmacist.');
}
