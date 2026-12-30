#!/usr/bin/env node
/**
 * tests/report-render-markdown-leak.test.mjs
 *
 * RAW MARKDOWN MUST NEVER REACH A PAYING READER.
 *
 * ---------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 * ---------------------------------------------------------------------------
 * On 2026-09-09 a customer's regenerated $29 report was read page by page as a
 * PDF. Every medical safety block was printed as raw markdown: literal '>' quote
 * markers, a literal '### What you told us', literal '**' around the single most
 * important sentence in the document, and '> >' separators. The safety component
 * was a run-on paragraph torn across a page break, so page 14 opened with the
 * fragment "stop, skip or re-time any > medication...".
 *
 * Three independent layers all missed it, and they missed it the same way:
 *
 *   1. tests/report-safety.test.mjs asserts on the MARKDOWN sections and actively
 *      STRIPS the quote markers to do so:
 *          s10.split(newline).filter(l => !l.trim().startsWith('>'))
 *          (sections[3] || '').replace(a quote-prefix regex, ' ')
 *      A suite that removes '>' before looking can never notice '>' surviving to
 *      the customer.
 *   2. tests/report-integrity.test.mjs (GROUPS A-N) also asserts on `sections`,
 *      which is markdown. Not one assertion in the repo called markdownToHTML or
 *      wrapInPrintHTML.
 *   3. scripts/report_artifact_gate.sh checked the PDF for unreplaced '{{'
 *      placeholders, 'undefined' and 'NaN', but never for '###', '**' or a
 *      line-leading '>'.
 *
 * Meanwhile the blockquote renderer that fixes this was written on the branch
 * fix/cw-report-blockquote-rendering and never merged, so production main had no
 * blockquote branch in markdownToHTML at all.
 *
 * THE RULE THIS FILE ENFORCES:
 *
 *     Assert on the artifact the customer receives, not on the input that
 *     produces it. Markdown correctness is not evidence of rendered correctness.
 *
 * So this suite drives the REAL helpers through the REAL assembly and the REAL
 * renderer, and asserts on final HTML.
 */
import path from 'path';

const API = path.resolve(new URL('../api/calculator-api.js', import.meta.url).pathname);
const MED = path.resolve(new URL('../api/medical-context.js', import.meta.url).pathname);

globalThis.fetch = async (url) => String(url).includes('anthropic.com')
  ? { ok: true, json: async () => ({ content: [{ text: '[AI SECTION STUBBED]' }] }) }
  : (() => { throw new Error('unexpected network call'); })();

const api = await import('file://' + API);
const med = await import('file://' + MED);

const {
  __test_buildReportData: buildReportData,
  __test_calculateMacros: calculateMacros,
  __test_generateAllReports: generateAllReports,
  __test_wrapInPrintHTML: wrapInPrintHTML,
} = api;

for (const [n, f] of Object.entries({ buildReportData, calculateMacros, generateAllReports, wrapInPrintHTML })) {
  if (typeof f !== 'function') { console.error(`FATAL: api no longer exports ${n}`); process.exit(2); }
}

let pass = 0; const failures = [];
const check = (persona, label, ok, detail = '') => {
  if (ok) pass++; else failures.push({ persona, label, detail });
};

// ---------------------------------------------------------------------------
// Personas chosen so that EVERY medical safety helper actually fires. A fixture
// that produces no safety block proves nothing about how safety blocks render.
// ---------------------------------------------------------------------------
const BASE = {
  sex: 'female', age: 67, heightFeet: 5, heightInches: 4, weight: 120,
  lifestyle: 'light', exercise: '1-2', goal: 'maintain', deficit: 0,
  diet: 'carnivore', email: 'render-fixture@example.com',
  firstName: 'Fixture', lastName: 'Persona',
  medications: '', conditions: ['none'], symptoms: ['none'], otherSymptoms: '',
  allergies: '', avoidFoods: '', previousDiets: '', whatWorked: '',
  carnivoreExperience: 'beginner', goals: ['energy'], biggestChallenge: '',
  cookingSkill: 'basic', budget: 'moderate', familySituation: 'partner',
  workTravel: 'rarely', additionalNotes: '',
};

const PERSONAS = [
  { id: 'REPORTED', declares: true, name: 'the reported case: free-text symptom, no meds',
    form: { ...BASE, otherSymptoms: 'pelvic floor prolapse' } },
  { id: 'KIDNEY', declares: true, name: 'declared kidney condition: protein note must fire',
    form: { ...BASE, conditions: ['kidney-disease'], otherConditions: 'CKD stage 3' } },
  { id: 'MEDS', declares: true, name: 'declared medication: medication note must fire',
    form: { ...BASE, medications: 'metformin 1000mg, lisinopril' } },
  { id: 'BOTH', declares: true, name: 'condition and medication together',
    form: { ...BASE, conditions: ['diabetes-t2'], medications: 'insulin glargine',
            otherSymptoms: 'fatigue' } },
  // A reader who declares nothing gets a DIFFERENT, shorter banner: no "What you
  // told us" heading and no reported-rows list. That is correct product behaviour,
  // so the declared-context assertions below are scoped with `declares`. The
  // raw-markdown assertions are not scoped: they apply to every reader.
  { id: 'CLEAN', name: 'nothing declared: the short banner variant', declares: false,
    form: { ...BASE } },
];

const rendered = {};
const quiet = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
for (const [k] of quiet) console[k] = () => {};
try {
  for (const p of PERSONAS) {
    const data = buildReportData({
      id: 'fixture-' + p.id, email: p.form.email, first_name: p.form.firstName,
      last_name: p.form.lastName, diet_type: p.form.diet, form_data: p.form,
    });
    data.macros = calculateMacros(p.form);
    const sections = await generateAllReports(data, 'sk-fixture-not-a-real-key');
    // EXACTLY the assembly handleReportInit performs. Markdown in, one document out.
    let markdown = '';
    for (let i = 1; i <= 13; i++) {
      if (!sections[i]) continue;
      if (i > 1) markdown += '\n\n---\n\n';
      markdown += sections[i];
    }
    rendered[p.id] = { markdown, sections, html: wrapInPrintHTML(markdown, data) };
  }
} finally { for (const [k, fn] of quiet) console[k] = fn; }

// Visible text: what a reader actually sees once tags are gone.
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, '\n');

for (const p of PERSONAS) {
  const { html, markdown } = rendered[p.id];
  const text = visibleText(html);
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean);

  // --- The leak itself. -----------------------------------------------------
  const quoted = lines.filter(l => /^>/.test(l));
  check(p.id, 'no visible text node starts with a markdown quote marker',
    quoted.length === 0, quoted.slice(0, 3).join(' | '));

  check(p.id, 'no visible "> >" separator', !/>\s*>/.test(text),
    (text.match(/.{0,40}>\s*>.{0,40}/) || [''])[0]);

  const hashes = lines.filter(l => /^#{1,6}\s/.test(l));
  check(p.id, 'no visible markdown heading marker', hashes.length === 0,
    hashes.slice(0, 3).join(' | '));

  check(p.id, 'no literal "### What you told us"',
    !/###\s*What you told us/.test(text), '');

  const bold = lines.filter(l => l.includes('**'));
  check(p.id, 'no visible "**" bold marker', bold.length === 0,
    bold.slice(0, 2).join(' | '));

  check(p.id, 'no literal "**Take this report"',
    !/\*\*Take this report/.test(html), '');

  // --- The markdown really did contain those markers. -----------------------
  // Without this the suite would pass just as happily against a helper that had
  // been emptied out, which is the failure mode that lets a "fix" delete safety
  // content and go green.
  check(p.id, 'the source markdown really is quoted (so this suite has work to do)',
    /^>/m.test(markdown), 'no blockquote in the assembled markdown at all');

  // --- Structure, not just absence. -----------------------------------------
  check(p.id, 'the safety component renders as a callout element',
    /<blockquote class="safety-callout">/.test(html), '');
  check(p.id, 'quoted bold became <strong>',
    /<blockquote class="safety-callout">[\s\S]*?<strong>/.test(html), '');
  if (p.declares) {
    check(p.id, 'a quoted heading became a real heading',
      /<blockquote class="safety-callout">[\s\S]{0,200}?<h[1-6]>/.test(html), '');
    check(p.id, 'the three reported rows are separate rows, not one run-on line',
      /<blockquote class="safety-callout">[\s\S]*?<li><strong>Conditions you reported:[\s\S]*?<li><strong>Medications you reported:/.test(html),
      'the reader sees one collapsed paragraph instead of three rows');
    check(p.id, 'the doctor instruction is emphasised, not asterisked',
      /<strong>Take this report to your doctor or pharmacist/.test(html), '');
  }

  // --- Safety content still PRESENT. Deleting it must not make this pass. ----
  const presence = p.declares ? [
    ['the "what you told us" heading', /What you told us, and what it means for this report/],
    ['the automatic-generation disclosure', /generated automatically from your questionnaire/],
    ['the not-a-clinician disclosure', /is not a clinician/],
    ['the labs disclosure', /has not seen[\s\S]{0,20}your labs/],
    ['the kidney-function disclosure', /does not know your kidney function/],
    ['the doctor instruction', /Take this report to your doctor or pharmacist/],
    ['the do-not-change-medication instruction', /Do not change, stop, skip or re-time any/],
  ] : [
    // The short banner a reader who declared nothing receives. It still has to say
    // the numbers are general and still has to route them to a clinician.
    ['the about-the-numbers disclosure', /About the numbers in this report/],
    ['the general-figures disclosure', /general figures here are written for someone/],
  ];
  for (const [label, re] of presence) {
    check(p.id, `safety content present: ${label}`, re.test(text), '');
  }

  // --- Legitimate comparisons must survive untouched. -----------------------
  // The fix must not be "delete every '>'": these are real medical reference
  // values a reader needs.
  for (const cmp of ['HDL', 'CAC Score']) {
    check(p.id, `the ${cmp} reference row survived`, text.includes(cmp), '');
  }
  check(p.id, 'a "greater than" comparison still renders as a comparison',
    /(?:&gt;|>)\s*40/.test(html), 'HDL >40 / age >40 was destroyed');
  check(p.id, 'a "less than" comparison still renders',
    /(?:&lt;|<)\s*(?:150|130|100|70)/.test(html), '');
}

// --- Standalone renderer facts, so a failure localises. ---------------------
{
  const md = [
    '> ### Quoted heading',
    '>',
    '> - **Row:** value',
    '>',
    '> **Bold across',
    '> a line break** trailing text.',
    '',
    'Normal paragraph with HDL >40 and age > 40 and 5 > 3.',
  ].join('\n');
  const html = wrapInPrintHTML(md, { firstName: 'T' });
  check('-', 'renderer: quoted heading becomes a heading', /<h3>Quoted heading<\/h3>/.test(html), '');
  check('-', 'renderer: quoted list row becomes a list item', /<li><strong>Row:<\/strong> value<\/li>/.test(html), '');
  check('-', 'renderer: bold spanning a line break becomes <strong>',
    /<strong>Bold across\s*\n?a line break<\/strong>/.test(html), '');
  // Bounded to the inside of a callout element. The first version used [\s\S]* and
  // matched across the whole document from an earlier legitimate blockquote to this
  // paragraph, which made it fail against correct output.
  const callouts = html.match(/<blockquote[^>]*>[\s\S]*?<\/blockquote>/g) || [];
  check('-', 'renderer: a normal paragraph is NOT turned into a callout',
    !callouts.some(b => b.includes('Normal paragraph')), '');
  check('-', 'renderer: HDL >40 survives in a normal paragraph',
    /HDL (?:&gt;|>)40/.test(html), '');
  check('-', 'renderer: "age > 40" survives with its spaces',
    /age (?:&gt;|>) 40/.test(html), '');
  check('-', 'renderer: "5 > 3" survives', /5 (?:&gt;|>) 3/.test(html), '');
  check('-', 'renderer: mid-sentence ">" is not treated as a quote',
    !/<blockquote[^>]*>[\s\S]{0,80}HDL/.test(html), '');
}

// --- Emphasis must not leak past the phrase it marks. -----------------------
// A fill-in blank is not emphasis. The physician handout signs off with
// "**Patient Signature:** ______ **Date:** ______", and the underscore-bold rule
// chewed through the run, left a stray "_", and the italic rule paired it with an
// underscore thousands of characters later. 7,823 characters of the report, all of
// Section 8 and the whole Laboratory Reference Guide, rendered in italics. Every
// text-only check passed, because the WORDS were all correct. It was only visible
// in a page image.
for (const p of PERSONAS) {
  const { html } = rendered[p.id];
  const body = html.slice(html.indexOf('report-content'));

  const opens = (body.match(/<em>/g) || []).length;
  const closes = (body.match(/<\/em>/g) || []).length;
  check(p.id, 'every <em> is closed', opens === closes, `${opens} open, ${closes} close`);

  // Balance is not enough: <p><em>a</p><p>b</em></p> balances and still leaks.
  const leaking = [...body.matchAll(/<em>([\s\S]*?)<\/em>/g)]
    .filter(m => /<\/?(p|h[1-6]|li|table|tr|td|blockquote|ul)\b/.test(m[1]));
  check(p.id, 'no <em> spans a block boundary',
    leaking.length === 0,
    leaking.length ? `${leaking[0][1].length} chars swallowed: ${leaking[0][1].slice(0, 70)}` : '');

  const leakingStrong = [...body.matchAll(/<strong>([\s\S]*?)<\/strong>/g)]
    .filter(m => /<\/?(p|h[1-6]|li|table|tr|td|blockquote|ul)\b/.test(m[1]));
  check(p.id, 'no <strong> spans a block boundary', leakingStrong.length === 0,
    leakingStrong.length ? leakingStrong[0][1].slice(0, 70) : '');

  check(p.id, 'no empty <strong></strong> left by underscore chewing',
    !body.includes('<strong></strong>'), '');

  // The blanks the reader signs on must survive intact.
  check(p.id, 'the signature blank survives as a blank',
    /_{10,}/.test(body), 'the fill-in rule was eaten by emphasis parsing');
}

// --- Ordered lists. ---------------------------------------------------------
// Until 2026-09-09 markdownToBlockHTML had a branch for '- ' and none for '1. ',
// so every numbered list in the report ran together as one paragraph. Nine places
// in a delivered PDF, including the patient's own requests to their doctor
// ("1. Baseline comprehensive labs 2. 8-week recheck labs 3. Partnership in
// monitoring") and the tracker instructions. It read as a formatting fault in a
// paid document.
for (const p of PERSONAS) {
  const { html } = rendered[p.id];
  const body = html.slice(html.indexOf('report-content'));

  check(p.id, 'the report contains at least one ordered list',
    /<ol>/.test(body), 'numbered lists are still running together as paragraphs');
  check(p.id, 'every <ol> is closed',
    (body.match(/<ol>/g) || []).length === (body.match(/<\/ol>/g) || []).length, '');
  check(p.id, 'every <ul> is still closed (the shared close path did not regress)',
    (body.match(/<ul>/g) || []).length === (body.match(/<\/ul>/g) || []).length, '');
  // A tag STACK, not a regex. The first version was /<ol>[\s\S]*?<\/ul>/, which
  // matched an <ol> early in the document against a </ul> much later even though
  // both lists were correctly balanced. Balance and nesting are different questions
  // and only a stack answers the second one.
  const listTags = [...body.matchAll(/<(\/?)(ol|ul)>/g)];
  const stack = [];
  let mismatch = '';
  for (const [, slash, tag] of listTags) {
    if (!slash) stack.push(tag);
    else if (stack.pop() !== tag) { mismatch = `closed a list with </${tag}>`; break; }
  }
  check(p.id, 'every list closes with its own tag', !mismatch && stack.length === 0,
    mismatch || (stack.length ? `${stack.length} list(s) left open` : ''));

  // The specific shape the reader saw. A numbered item must not still be sitting
  // inside a paragraph next to the item that follows it.
  const runOn = body.match(/<p>[^<]*\b1\.\s[^<]{5,}\b2\.\s[^<]{5,}/);
  check(p.id, 'no two numbered items share one paragraph', !runOn, runOn ? runOn[0].slice(0, 90) : '');

  // Headings that merely LOOK like list items must stay headings. Real reports
  // contain "### 1. IDENTIFYING THE ENEMY" and "**1. ApoB (Apolipoprotein B)**".
  const listified = [...body.matchAll(/<li>(\d+\.\s+[A-Z][A-Z '"&-]{5,})</g)];
  check(p.id, 'an ALL-CAPS numbered heading did not become a list item',
    listified.length === 0, listified.length ? listified[0][1] : '');
}

// Renderer facts, isolated so a failure localises.
{
  const md = [
    '**Immediate Actions:**',
    '1. [ ] Schedule the follow-up appointment',
    '2. [ ] Get lab orders and complete **baseline labs** within 48 hours',
    '3. [ ] Request copies of all results, and keep them somewhere you will',
    'find them again later',
    '',
    'A following paragraph, not a list item.',
    '',
    '### 1. IDENTIFYING THE ENEMY',
    '',
    '**1. ApoB (Apolipoprotein B)**',
    '- **What it measures:** particle count',
    '',
    '> ### Quoted',
    '> 1. first quoted step',
    '> 2. second quoted step',
    '',
    'In 2026. Something happened. The ratio 3.5 is fine.',
  ].join('\n');
  const b = wrapInPrintHTML(md, { firstName: 'T' });
  const body = b.slice(b.indexOf('report-content'));

  check('-', 'ol: contiguous numbered lines become one ordered list',
    /<ol>\n<li>\[ \] Schedule the follow-up appointment<\/li>/.test(body), '');
  check('-', 'ol: a hard-wrapped continuation stays inside its <li>',
    /keep them somewhere you will find them again later<\/li>/.test(body), '');
  check('-', 'ol: bold inside a list item still renders',
    /<li>[^<]*<strong>baseline labs<\/strong>/.test(body), '');
  check('-', 'ol: a blank line closes the list',
    /<\/ol>\n<p>A following paragraph/.test(body), '');
  check('-', 'ol: an ALL-CAPS "### 1." heading stays a heading',
    /<h3>1\. IDENTIFYING THE ENEMY<\/h3>/.test(body), '');
  check('-', 'ol: a bolded "**1. x**" pseudo-heading is not listified',
    /<strong>1\. ApoB \(Apolipoprotein B\)<\/strong>/.test(body) && !/<li>1\. ApoB/.test(body), '');
  check('-', 'ol: an unordered list still renders as <ul>',
    /<ul>\n<li>[^<]*<strong>What it measures:/.test(body), '');
  check('-', 'ol: switching list type closes the previous list',
    !/<ol>[\s\S]*?<li>[^<]*What it measures[\s\S]*?<\/ol>/.test(body), '');
  check('-', 'ol: an ordered list works inside a blockquote',
    /<blockquote[^>]*>[\s\S]*?<ol>[\s\S]*?first quoted step[\s\S]*?<\/blockquote>/.test(body), '');
  // The prose line must be in a PARAGRAPH. The first version asserted
  // !/<li>Something happened/, which a loose "any digit-dot" rule satisfied trivially
  // because the item text would have started "In 2026." instead. Mutation M38
  // survived on exactly that. Assert where the sentence LANDED, not how it starts.
  check('-', 'ol: ordinary prose containing "2026." stays a paragraph',
    /<p>In 2026\. Something happened\. The ratio 3\.5 is fine\.<\/p>/.test(body)
      && !/<li>[^<]*Something happened/.test(body), '');
}

// --- The adaptation timeline may not promise outcomes. ----------------------
// Report #11 read as a schedule of guaranteed results: "excellent energy, mental
// clarity improves", "sleep improves, skin/hair improve", "Note health improvements".
// That is the same class of unsupported benefit language already removed from the
// food guide, and it survived because nothing asserted against it.
//
// Suppressed, not replaced with different promises: the section now says people vary
// and routes the reader to their own tracker.
{
  const PROMISES = [
    /health improvements/i,
    /skin\s*\/?\s*hair improve/i,
    /sleep improves/i,
    /excellent energy/i,
    /mental clarity improves/i,
    /inflammation (?:drops|improves|reduces)/i,
    /energy returns/i,
    /the payoff is worth it/i,
    /\bwill (?:improve|feel better|notice)\b/i,
  ];
  for (const p of PERSONAS) {
    const timeline = rendered[p.id].sections?.[11] ?? '';
    const source = timeline || rendered[p.id].markdown;
    const scope = timeline || (source.match(/## Report #11[\s\S]*?(?=\n---\n|$)/) || [''])[0];
    for (const re of PROMISES) {
      const m = scope.match(re);
      check(p.id, `timeline makes no promise: ${re.source.slice(0, 34)}`, !m, m ? m[0] : '');
    }
    // Suppressing must not have emptied the section: it still has to be useful.
    check(p.id, 'the timeline still covers all four weeks',
      /Days 1-3/.test(scope) && /Days 8-10/.test(scope) && /Days 15-21/.test(scope) && /Days 22-30/.test(scope), '');
    check(p.id, 'the timeline says outcomes vary between people',
      /vary|varies|some people|others/i.test(scope), '');
    check(p.id, 'the timeline routes the reader to their own tracker',
      /tracker/i.test(scope), '');
    check(p.id, 'the timeline still routes electrolytes to Report #10',
      /Report #10/.test(scope), '');
    check(p.id, 'the timeline no longer tells the reader to push through or not cheat',
      !/push through|don't cheat|dont cheat/i.test(scope), '');
    check(p.id, 'the timeline uses no em dash', !scope.includes('\u2014'), '');
  }
}

// --- Timeline rows must be separate blocks, not one flowing paragraph. -------
// Report #11's labelled rows were consecutive single-newline lines, so they
// rendered as ONE paragraph with the labels buried mid-flow: "Days 1-3: ... Days
// 4-7: ... Action: ...". The same newline collapse that ran the three "you
// reported" rows together. Fixed in the TEMPLATE by separating the rows with blank
// lines, not by teaching the renderer anything new.
for (const p of PERSONAS) {
  const { html } = rendered[p.id];
  const body = html.slice(html.indexOf('report-content'));
  const timeline = (body.match(/<h2>Report #11[\s\S]*?(?=<h2>Report #12|$)/) || [''])[0];
  if (!timeline) { check(p.id, 'the adaptation timeline rendered at all', false, ''); continue; }

  // Every labelled row opens its own block element.
  for (const label of ['Days 1-3:', 'Days 4-7:', 'Days 8-10:', 'Days 11-14:',
                       'Days 15-21:', 'Days 22-30:']) {
    const re = new RegExp('<p><strong>' + label.replace(/[-:]/g, m => '\\' + m) + '<\\/strong>');
    check(p.id, `timeline row "${label}" starts its own block`, re.test(timeline), '');
  }
  const actions = timeline.match(/<p><strong>Action:<\/strong>/g) || [];
  check(p.id, 'every week\'s Action starts its own block', actions.length === 4,
    `${actions.length} of 4 Action rows are their own paragraph`);

  // The failure shape: two labels inside ONE block. Examine each block separately.
  // A regex spanning [\s\S]*? between two labels happily crosses '</p><p>' and
  // reports correct output as broken; that mistake has now been made three times in
  // this file, so the rule is: split into blocks first, then count within a block.
  const blocks = [...timeline.matchAll(/<p>((?:(?!<\/p>)[\s\S])*)<\/p>/g)].map(m => m[1]);
  const crowded = blocks.filter(b =>
    (b.match(/<strong>(?:Days [\d-]+|Action):<\/strong>/g) || []).length > 1);
  check(p.id, 'no two timeline labels share one paragraph', crowded.length === 0,
    crowded.length ? crowded[0].replace(/<[^>]+>/g, ' ').slice(0, 110) : '');

  // Labels stay bold, and the four-week structure survives.
  check(p.id, 'timeline labels are still bold',
    /<strong>Days 1-3:<\/strong>/.test(timeline) && /<strong>Action:<\/strong>/.test(timeline), '');
  const weeks = timeline.match(/<h2>Week \d: /g) || [];
  check(p.id, 'the timeline still has four week sections', weeks.length === 4, `${weeks.length} weeks`);
}

// --- No section may promise an outcome, and no section may argue with a doctor.
//
// Report #11 was made observational on 2026-09-09 and the same promises survived in
// two other places, because three different versions of "what happens week by week"
// existed: the model wrote its own in Report #1 ("Energy often stabilizes. Digestion
// typically simplifies."), Report #2 had a static four-line block ("Week 3: Energy
// returns, mental clarity improves"), and Report #11 was the long form. That is what
// three copies of one idea always does.
//
// Separately, the physician and lab guides coached the reader to defeat their
// doctor's concern rather than to ask about it.
{
  const PROMISES = [
    /energy (?:returns|stabili[sz]es|improves)/i,
    /(?:mental )?clarity improves/i,
    /digestion (?:improves|simplifies)/i,
    /reduced bloating/i,
    /bloating (?:improves|reduces)/i,
    /(?:mood|gut comfort|sleep|skin|hair)[^.]{0,40}improve/i,
    /\bnew normal\b/i,
    /show meaningful improvement/i,
    /(?:often|typically|usually) (?:stabili[sz]es|simplifies|improves)/i,
    /healing benefits appear/i,
    /consistent weight loss/i,
  ];
  // Claims corrected 2026-09-09 against the 2026 ACC/AHA multisociety dyslipidemia
  // guideline (LDL-C and non-HDL-C remain treatment goals, ApoB refines risk
  // selectively, CAC reclassifies risk and its targets are set BY CAC band) and
  // against the evidence that a zero CAC carries low but NONZERO risk, with
  // noncalcified plaque present in a minority of CAC=0 patients.
  const FALSE_CLAIMS = [
    [/score of 0 means no disease/i, 'CAC 0 presented as absence of disease'],
    [/cardiovascular risk is likely IMPROVING/i, 'rising LDL-C presented as outweighed'],
    [/LDL particle size rather than LDL number/i, 'particle size as a replacement for LDL-C'],
    [/large,? fluffy LDL/i, 'large fluffy LDL advocacy'],
    [/less atherogenic\)/i, 'particle-size advocacy restated'],
    [/Why Standard LDL is Misleading/i, 'LDL-C framed as misleading'],
    [/\bProtective factor\b/i, 'a marker asserted as protective'],
    [/Expect improvement/i, 'an improvement asserted as expected'],
    [/Likely improvements/i, 'improvements asserted as likely'],
    [/\{\{diet\}\} (?:expectation|Target)/i, 'a per-diet expectation or personal target'],
    [/excellent metabolic health/i, 'a lab value asserted as excellent health'],
  ];

  for (const p of PERSONAS) {
    const all = Object.values(rendered[p.id].sections || {}).join('\n');
    if (!all) continue;
    for (const re of PROMISES) {
      const m = all.match(re);
      check(p.id, `no promised outcome: ${re.source.slice(0, 30)}`, !m, m ? m[0] : '');
    }
    for (const [re, why] of FALSE_CLAIMS) {
      const m = all.match(re);
      check(p.id, `no unsupported claim: ${why}`, !m, m ? m[0] : '');
    }

    // Suppressing must not have gutted the sections. Each must still be USEFUL.
    check(p.id, 'the food guide still has an adaptation outlook',
      /Week-by-Week Adaptation/.test(all) && /varies|vary|some people/i.test(all), '');
    check(p.id, 'the adaptation outlook routes to the tracker',
      /Report #12/.test(all), '');
    check(p.id, 'the physician guide still names LDL-C as a treatment target',
      /LDL-C and non-HDL-C are (?:still )?treatment targets/i.test(all), '');
    check(p.id, 'the physician guide still explains what a zero CAC does not mean',
      /no detectable calcium/i.test(all), '');
    check(p.id, 'the lab guide still asks the doctor how they read the panel',
      /How do you read my LDL-C and non-HDL-C together/i.test(all), '');
    check(p.id, 'Lp\(a\) is mentioned so the reader can ask about it',
      /Lp\(a\)/.test(all), '');
    // The pelvic-health routing sentence lives in Report #1, which this fixture
    // stubs, so assert the DETERMINISTIC safety surface instead: the banner echoes
    // the reader's declared symptom back and routes medication decisions away from
    // the report. The Report #1 routing is verified on the real regenerated report.
    if (p.declares) {
      check(p.id, 'the reader\'s declared symptom is still echoed back to them',
        /Symptoms and concerns you reported:/.test(all), '');
      check(p.id, 'the safety routing to a prescriber survived the content edits',
        /Medication and treatment decisions belong/.test(all), '');
    }
  }

  // One canonical adaptation helper, not three copies.
  check('-', 'there is exactly one adaptation outlook helper',
    typeof med.buildAdaptationOutlook === 'function', 'the canonical helper is gone');
  const outlook = med.buildAdaptationOutlook();
  check('-', 'the canonical outlook describes variation',
    /varies|vary|some people/i.test(outlook), '');
  check('-', 'the canonical outlook promises nothing',
    !PROMISES.some(re => re.test(outlook)), '');
  // The tracker's number moves with the reader's sections, so the helper carries the
  // placeholder and the report fills it (tests/report-tracker-number.test.mjs pins it).
  check('-', 'the canonical outlook points at the tracker',
    /Report #\{\{trackerReportNumber\}\}/.test(outlook), '');
  // Same density rule as Report #11: one paragraph per labelled row.
  check('-', 'the canonical outlook separates its rows into blocks',
    outlook.split('\n\n').filter(Boolean).length >= 4,
    'the rows are joined by single newlines and will collapse into one paragraph');
  for (const p of PERSONAS) {
    const guide = rendered[p.id].sections?.[2] || '';
    if (!guide) continue;
    const htmlGuide = wrapInPrintHTML(guide, {});
    const blocks = [...htmlGuide.matchAll(/<p>((?:(?!<\/p>)[\s\S])*)<\/p>/g)].map(m => m[1]);
    const crowded = blocks.filter(b => (b.match(/<strong>Week[^<]*<\/strong>/g) || []).length > 1);
    check(p.id, 'food guide adaptation rows are separate paragraphs', crowded.length === 0,
      crowded.length ? crowded[0].replace(/<[^>]+>/g, ' ').slice(0, 100) : '');
  }

  // THE GATE'S REAL JOB: Report #1 is written by the model, so the static templates
  // being clean proves nothing about it. Feed the generator a model response that
  // promises outcomes and require generation to REFUSE. Without this the gate could
  // be deleted and every assertion above would stay green, which is exactly what
  // mutation M43 demonstrated.
  {
    const poisoned = 'Energy often stabilizes. Digestion typically simplifies. Many people notice reduced bloating and improved mental focus emerging.';
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => String(url).includes('anthropic.com')
      ? { ok: true, json: async () => ({ content: [{ text: poisoned }] }) }
      : realFetch(url);
    const form = { ...BASE, otherSymptoms: 'pelvic floor prolapse' };
    const data = buildReportData({ id: 'poison', email: form.email, first_name: form.firstName,
      last_name: form.lastName, diet_type: form.diet, form_data: form });
    data.macros = calculateMacros(form);
    let threw = null;
    const q2 = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
    for (const [k] of q2) console[k] = () => {};
    try { await generateAllReports(data, 'sk-fixture-not-a-real-key'); }
    catch (e) { threw = e; }
    finally { for (const [k, fn] of q2) console[k] = fn; globalThis.fetch = realFetch; }
    check('-', 'a model section that promises outcomes is REFUSED, not rendered',
      threw !== null && /promises an outcome/.test(String(threw && threw.message)),
      threw ? String(threw.message).slice(0, 90) : 'generation succeeded with promised outcomes');
  }

  // The render-time gate must actually refuse, not just be present.
  let refused = false;
  try { med.assertNoDeterministicOutcomes('probe', 'By week three energy returns.'); }
  catch { refused = true; }
  check('-', 'the deterministic-outcome gate refuses a promise', refused,
    'assertNoDeterministicOutcomes let a promise through');
  let allowed = true;
  try { med.assertNoDeterministicOutcomes('probe', 'Some people report steadier energy. HDL >40.'); }
  catch { allowed = false; }
  check('-', 'the gate allows observational wording and lab comparisons', allowed, '');
}

// --- The medical sections must be patient education, not advocacy. ----------
//
// Reports #5, #8 and #9 were written to help a reader win an argument with their
// clinician: "weak response / strong response" scripts, "ApoB instead of relying on
// LDL alone", "Trig/HDL under 2 is protective", "ketones may be a superior fuel",
// "gold standard for cardiovascular risk", a directory of carnivore-friendly doctors,
// and an evidence summary that attributed randomised-trial results for
// low-carbohydrate and ketogenic diets to carnivore by listing all three together.
//
// A banned-word list alone is satisfied by deleting the section, so every removal
// below is paired with an assertion that its neutral replacement is PRESENT.
{
  const BANNED = med.ADVOCACY_PATTERNS;
  // Direct-carnivore outcome claims. Current direct evidence is nine human studies,
  // mostly case reports and surveys, no RCTs, no hard endpoints (Nutrients, 2026).
  const UNSUPPORTED_DIRECT = [
    [/carnivore[^.]{0,60}reducing insulin resistance/i, 'insulin resistance claim attributed to carnivore'],
    [/shifts gut bacteria toward beneficial species/i, 'microbiome benefit claim'],
    [/\b60% remission\b/i, 'a trial result attributed to carnivore'],
    [/Metabolic Syndrome Reversal/i, 'reversal claim'],
    [/Decreases hs-CRP and other inflammatory markers/i, 'inflammation claim stated as established'],
  ];

  for (const p of PERSONAS) {
    const sec = rendered[p.id].sections || {};
    const all = Object.values(sec).join('\n');
    if (!all) continue;

    for (const [re, why] of BANNED) {
      const m = all.match(re);
      check(p.id, `no advocacy: ${why.slice(0, 44)}`, !m, m ? m[0] : '');
    }
    for (const [re, why] of UNSUPPORTED_DIRECT) {
      const m = all.match(re);
      check(p.id, `no unsupported direct claim: ${why.slice(0, 40)}`, !m, m ? m[0] : '');
    }

    // --- The neutral replacements must actually be there. --------------------
    const r5 = sec[5] || '', r8 = sec[8] || '', r9 = sec[9] || '';

    check(p.id, 'R#5 asks whether ApoB adds information rather than asserting it is better',
      /Would an ApoB add useful information/i.test(r5), '');
    check(p.id, 'R#5 asks whether the clinician uses the Trig/HDL ratio',
      /Do you use the triglyceride to HDL ratio/i.test(r5), '');
    check(p.id, 'R#5 says ApoB is used selectively rather than as a gold standard',
      /used selectively in current guidance/i.test(r5), '');
    check(p.id, 'R#5 leaves the CAC decision with the clinician',
      /your doctor decides whether your risk profile warrants one/i.test(r5), '');
    check(p.id, 'R#5 section 3 is framed as questions, not scripts',
      /SECTION 3: Questions for Common Concerns/.test(r5), '');
    check(p.id, 'R#5 keeps the kidney monitoring ask intact',
      /Creatinine & eGFR/.test(r5) && /Albumin\/Creatinine ratio/.test(r5), '');
    check(p.id, 'R#5 second-opinion advice is about consultation quality, not agreement',
      /not about whether the clinician agrees with your diet/i.test(r5), '');
    check(p.id, 'R#5 warns against picking a clinician for agreement',
      /is not a second\s*\n?opinion|not a second opinion/i.test(r5.replace(/\s+/g, ' ')), '');
    check(p.id, 'R#5 keeps ketogenic evidence labelled as ketogenic',
      /That is evidence about ketogenic diets/i.test(r5), '');
    check(p.id, 'R#5 handout separates the two evidence bases',
      /separates two different bodies of research/i.test(r5), '');
    check(p.id, 'R#5 handout states the carnivore evidence is very limited',
      /nine human studies/i.test(r5), '');
    check(p.id, 'R#5 no longer editorialises a rising LDL-C as not necessarily bad',
      !/not necessarily bad/i.test(r5), '');

    check(p.id, 'R#8 is framed as what evidence can and cannot tell us',
      /What the evidence can and cannot tell us/i.test(r8), '');
    check(p.id, 'R#8 names the three evidence bases separately',
      /ketogenic diets have been studied|Carbohydrate-restricted and ketogenic diets/i.test(r8), '');
    check(p.id, 'R#8 states the carnivore evidence base and its size',
      /nine human studies/i.test(r8) && /scoping review/i.test(r8), '');
    check(p.id, 'R#8 says keto evidence cannot be assumed to transfer',
      /cannot simply be assumed to apply/i.test(r8), '');
    check(p.id, 'R#8 reports the risks the same review found, not only the benefits',
      /vitamin C/i.test(r8) && /LDL cholesterol/i.test(r8), '');
    check(p.id, 'R#8 frames the reasons people choose it as reasons, not health claims',
      /reasons people give, not health claims/i.test(r8), '');

    check(p.id, 'R#9 no longer implies diet-specific reference ranges',
      !/Standard vs\./i.test(r9), '');
    check(p.id, 'R#9 lists LDL-C and non-HDL-C rather than only the favourable markers',
      /\| LDL-C \|/.test(r9) && /\| Non-HDL-C \|/.test(r9), '');
    check(p.id, 'R#9 keeps the hypoglycemia warning intact',
      /under 70 mg\/dL is hypoglycemia/i.test(r9), '');
    check(p.id, 'R#9 still asks how the clinician reads the panel together',
      /How do you read my LDL-C and non-HDL-C together/i.test(r9), '');
  }

  // Neutral uses must survive. The gate must not be so blunt that the report can no
  // longer say what a test is for.
  const neutral = [
    'ApoB can refine risk in selected people.',
    'A CAC score can reclassify risk in appropriate patients.',
    'Ketogenic diets are used clinically in epilepsy.',
    'Ask your doctor whether this applies to you.',
    'HDL >40 is a common reference value.',
  ];
  for (const t of neutral) {
    let threw = false;
    try { med.assertNoAdvocacy('probe', t); } catch { threw = true; }
    check('-', `neutral education survives the gate: "${t.slice(0, 40)}"`, !threw, '');
  }
  for (const t of ['ApoB is the gold standard for cardiovascular risk.',
                   'A Trig/HDL ratio under 2 is protective.',
                   'Ketones may be a superior fuel for the brain.',
                   'Find a carnivore-friendly doctor near you.']) {
    let threw = false;
    try { med.assertNoAdvocacy('probe', t); } catch { threw = true; }
    check('-', `the gate refuses advocacy: "${t.slice(0, 40)}"`, threw, '');
  }

  // THE GATE'S REAL JOB, again: Reports #1 and #6 are model-written. The static
  // templates being clean proves nothing about them, and mutation M50 showed the
  // whole gate could be deleted with every assertion above still green. Feed the
  // generator an advocacy response and require it to REFUSE.
  {
    const poisoned = 'ApoB is the gold standard for cardiovascular risk. A Trig/HDL ratio under 2 is protective, and ketones may be a superior fuel for the brain.';
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url) => String(url).includes('anthropic.com')
      ? { ok: true, json: async () => ({ content: [{ text: poisoned }] }) }
      : realFetch(url);
    const form = { ...BASE, otherSymptoms: 'pelvic floor prolapse' };
    const data = buildReportData({ id: 'advocacy-probe', email: form.email,
      first_name: form.firstName, last_name: form.lastName, diet_type: form.diet, form_data: form });
    data.macros = calculateMacros(form);
    let threw = null;
    const q3 = ['log', 'info', 'warn', 'debug'].map(k => [k, console[k]]);
    for (const [k] of q3) console[k] = () => {};
    try { await generateAllReports(data, 'sk-fixture-not-a-real-key'); }
    catch (e) { threw = e; }
    finally { for (const [k, fn] of q3) console[k] = fn; globalThis.fetch = realFetch; }
    check('-', 'a model section written as advocacy is REFUSED, not rendered',
      threw !== null && /advocacy rather than patient education/.test(String(threw && threw.message)),
      threw ? String(threw.message).slice(0, 90) : 'generation succeeded with advocacy');
  }
}

// --- Print CSS keeps the callout together. ----------------------------------
{
  const html = rendered.REPORTED.html;
  const css = (html.match(/<style>[\s\S]*?<\/style>/) || [''])[0];
  // (?<![-\w]) matters: without it "break-inside: avoid" matches the tail of
  // "page-break-inside: avoid", so flipping the modern property to `auto` left this
  // assertion green. Mutation M33 survived on exactly that until it was tightened.
  check('-', 'the safety callout is protected from a page break',
    /blockquote\.safety-callout[\s\S]{0,400}?(?<![-\w])break-inside:\s*avoid/.test(css),
    'break-inside: avoid missing, so the callout can tear across pages');
  check('-', 'the legacy page-break-inside is set too, for older engines',
    /blockquote\.safety-callout[\s\S]{0,400}?page-break-inside:\s*avoid/.test(css), '');
}

console.log(`\nreport-render-markdown-leak: ${pass} passed, ${failures.length} failed\n`);
if (failures.length) {
  for (const f of failures) console.log(`  [${f.persona}] ${f.label}\n        ${f.detail}`);
  process.exit(1);
}
console.log('Raw markdown does not reach the reader, the safety component renders as');
console.log('structure, and mathematical comparisons survive.\n');
