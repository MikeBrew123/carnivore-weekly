/**
 * api/health-checklist.js
 *
 * Who the CW report turns away, the checklist that asks, and what those readers are told
 * (Brew, 2026-12-28; copy by Sarah, approved the same day). Imported by BOTH the worker
 * and the calculator front end, so the screen and the server can never disagree.
 *
 * Three groups get no plan: pregnant or breastfeeding, anorexia or bulimia (now or past),
 * and anyone on an SGLT2 pill (very low carb on those raises the risk of ketoacidosis).
 * Everyone else on a medicine keeps their weight-loss plan; see medicine-warning.js.
 *
 * The form asks after payment today, so nothing here may say "you have not been charged".
 * PescoDial has its own form and rules and is never asked (isPescoDiet).
 * Never list eating disorder behaviours here or on the form (Brew, 2026-12-28).
 */
import { isPescoDiet } from './medical-context.js';

export const CHECKLIST_NONE = 'none';
export const CHECKLIST_GROUPS = ['pregnant', 'eating_disorder', 'sglt2'];
export const CHECKLIST_CONTACT_EMAIL = 'support@carnivoreweekly.com';

export const CHECKLIST_COPY = {
  heading: 'First, one quick check',
  intro: "This plan isn't a fit for everyone. Tick any that apply to you:",
  options: [
    { value: 'pregnant', label: "I'm pregnant or breastfeeding" },
    { value: 'eating_disorder', label: 'I have anorexia or bulimia, or have had it in the past' },
    {
      value: 'sglt2',
      label: 'I take Jardiance, Farxiga, Invokana or a similar pill (SGLT2)',
      description: 'Similar pills include Steglatro, Synjardy, Xigduo, Glyxambi and Trijardy. ' +
        'Not sure about yours? Your pharmacist can tell you.',
    },
    { value: CHECKLIST_NONE, label: 'None of these' },
  ],
  required: 'Please answer this one before we build your plan.',
  // Brew's two buttons, 2026-12-29. The refund is automatic: nobody we turn away has to
  // email us for their money. An address appears only if the refund itself cannot go through.
  refundButton: 'Please refund me',
  backButton: 'I checked the wrong box',
  refundNote: "You'll get your full payment back on the card you used.",
  refundWorking: 'Processing your refund...',
  refundedHeading: 'Your refund is on its way',
  refundedBody: 'It can take 5 to 10 business days to show up.',
  refundFailed: "Your refund didn't go through that time. Please press the button again. If it still won't work, " +
    `write to us at ${CHECKLIST_CONTACT_EMAIL} and we'll sort it out with you.`,
  refundReportMade: "Your report has already been made, so we can't refund it from this screen. Write to us at " +
    `${CHECKLIST_CONTACT_EMAIL} and we'll help you from there.`,
  giftNote: "This order was a gift or used a free code, so there's no card payment to send back. If you have " +
    `any questions, write to us at ${CHECKLIST_CONTACT_EMAIL} and we'll help.`,
};

/** Tick or untick one box. "None of these" clears the others, and the reverse. */
export function toggleChecklist(values, value) {
  const now = Array.isArray(values) ? values : [];
  if (now.includes(value)) return now.filter(v => v !== value);
  if (value === CHECKLIST_NONE) return [CHECKLIST_NONE];
  return [...now.filter(v => v !== CHECKLIST_NONE), value];
}

const text = (data, keys) => keys
  .flatMap(k => (Array.isArray(data[k]) ? data[k] : [data[k]]))
  .filter(v => typeof v === 'string').join(' | ').toLowerCase().replace(/[-_]+/g, ' ');

const SGLT2_RE = /sglt ?2|gliflozin|jardian|jardien|farxig|forxig|invokan|invokam|steglat|seglurom|synjard|xigduo|glyxamb|trijard|qtern|inpefa|brenzavv/;
const EATING_DISORDER_RE = /anorexi|bulimi/;
const PREGNANT_RE = /(not|no longer|never been)( currently)? (pregnant|breast ?feeding)|\b(pregnant|breast ?feeding)\b/g;

/**
 * The groups a reader TYPED rather than ticked. A name in the medicine or condition box
 * counts the same as the tick: someone who writes "Jardiance" and ticks "None of these"
 * must not get a very low carb plan. The pill is looked for in every health box.
 */
function typedGroups(data) {
  const declared = text(data, ['medications', 'currentMedications', 'conditions', 'healthConditions', 'otherConditions']);
  const everywhere = declared + ' | ' + text(data, ['symptoms', 'otherSymptoms', 'currentSymptoms', 'additionalNotes', 'challenges']);
  const out = [];
  if ([...declared.matchAll(PREGNANT_RE)].some(m => !m[1])) out.push('pregnant');
  if (EATING_DISORDER_RE.test(declared)) out.push('eating_disorder');
  if (SGLT2_RE.test(everywhere)) out.push('sglt2');
  return out;
}

/** @returns {{ groups: string[], ticked: string[] }} groups is empty when we can go ahead. */
export function checklistStop(data = {}) {
  if (isPescoDiet(data)) return { groups: [], ticked: [] };
  const answers = Array.isArray(data.healthChecklist) ? data.healthChecklist : [];
  const ticked = CHECKLIST_GROUPS.filter(g => answers.includes(g));
  const typed = typedGroups(data);
  return { groups: CHECKLIST_GROUPS.filter(g => ticked.includes(g) || typed.includes(g)), ticked };
}

/** Has a CW reader answered it at all? PescoDial readers are never asked. */
export function checklistAnswered(data = {}) {
  if (isPescoDiet(data)) return true;
  const answers = Array.isArray(data.healthChecklist) ? data.healthChecklist : [];
  return answers.some(v => v === CHECKLIST_NONE || CHECKLIST_GROUPS.includes(v));
}

const SAID = {
  pregnant: ['You ticked pregnant or breastfeeding', "You told us you're pregnant or breastfeeding"],
  eating_disorder: ['You ticked anorexia or bulimia, now or in the past', 'You told us about anorexia or bulimia'],
  sglt2: ['You ticked Jardiance, Farxiga, Invokana or a similar pill', 'You told us you take Jardiance, Farxiga, Invokana or a similar pill'],
};

/** The note shown above the two buttons. */
export function checklistStopCopy({ groups, ticked = groups }) {
  if (groups.length > 1) {
    return {
      heading: "This plan isn't the right fit right now",
      paragraphs: [
        (ticked.length === groups.length
          ? "You ticked more than one box, so we've stopped here."
          : "You told us about more than one thing on our list, so we've stopped here.") +
          ' Please talk to your doctor before you change how you eat.',
        ...(groups.includes('sglt2') ? [
          'Eating very low carb with Jardiance, Farxiga, Invokana or a similar pill raises the risk of ' +
          'ketoacidosis, a dangerous acid build-up in the blood, even when your blood sugar looks normal. ' +
          "Please don't cut carbs until you've talked to your prescriber, and don't stop the pill on your own. " +
          'Get medical help right away if you have nausea, vomiting, belly pain, trouble breathing or unusual tiredness.',
        ] : []),
      ],
    };
  }
  const g = groups[0];
  const lead = SAID[g][ticked.includes(g) ? 0 : 1] + ", so we've stopped here.";
  if (g === 'pregnant') {
    return {
      heading: "Let's save this for later",
      paragraphs: [lead,
        "Now isn't the time for a weight-loss plan. Your doctor or midwife is the right person to ask about food. " +
        "Come see us once the baby is here and they've given you the okay. Breastfeeding? Come back later on, with their okay."],
    };
  }
  if (g === 'eating_disorder') {
    return {
      heading: "This plan isn't the right fit",
      paragraphs: [lead,
        "This is a weight-loss plan, and your doctor is a better guide on food than we are. If you've recovered and " +
        `your doctor is okay with it, write to us at ${CHECKLIST_CONTACT_EMAIL}.`],
    };
  }
  return {
    heading: 'Please talk to your prescriber first',
    paragraphs: [lead,
      'Eating very low carb with these pills raises the risk of ketoacidosis, a dangerous acid build-up in the ' +
      "blood. Your blood sugar can look normal while it's happening.",
      "Talk to whoever prescribed your pill before you cut carbs. Please don't stop it on your own.",
      'Already eating low carb? Get medical help right away if you have nausea, vomiting, belly pain, trouble ' +
      'breathing or unusual tiredness.'],
  };
}
