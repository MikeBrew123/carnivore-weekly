#!/usr/bin/env node
/**
 * tests/report-weekly-calories.test.mjs (Brew, 2027-01-01)
 * One day may run over or under; every week of the 30-day plan averages within 10% of the
 * number on the report. The calories are added up here from the printed meals, by hand-kept
 * food values, not with the generator's own arithmetic.
 * Run: node tests/report-weekly-calories.test.mjs
 */
const api = await import(new URL('../api/calculator-api.js', import.meta.url));
const say = console.log; for (const k of ['log', 'info', 'warn', 'debug']) console[k] = () => {};
const SPOON = { Butter: 102, Ghee: 120, 'Beef Tallow': 115, Lard: 115, 'Olive Oil': 119, 'Avocado Oil': 124 };
const table = new Map();
const readCalories = (text) => text.split(', ').reduce((sum, part) => {
  let m;
  if ((m = part.match(/^(\d+) tbsp (.+)$/))) return sum + m[1] * SPOON[m[2]];
  if ((m = part.match(/^(\d+) Eggs$/))) return sum + m[1] * 77.5;
  if (/Avocado$/.test(part)) return sum + 160;
  if (/^1 cup Broccoli/.test(part)) return sum + 31;
  if (/^1 cup Leafy/.test(part)) return sum + 10;
  if ((m = part.match(/^(\d+)g (.+?)(?: \(x(\d+) servings.*\))?$/))) return sum + m[1] * (m[3] || 1) * table.get(m[2]) / 100;
  throw new Error('unread meal part: ' + part);
}, 0);

const people = [['female', 4, 11, 125, 110, 74], ['female', 5, 2, 140, 125, 66], ['female', 5, 5, 180, 150, 58], ['female', 5, 6, 230, 170, 52],
  ['male', 5, 8, 165, 155, 70], ['male', 5, 10, 200, 175, 55], ['male', 6, 1, 260, 210, 45], ['male', 6, 8, 290, 250, 34]];
let plans = 0, weeks = 0, worstWeek = 0, worstDay = 0, days = 0, near = 0; let protein = []; const fails = [];
for (const [sex, heightFeet, heightInches, weight, goalWeight, age] of people)
  for (const diet of ['carnivore', 'keto', 'lowcarb']) for (const goal of ['lose', 'maintain']) for (const mealsPerDay of [1, 2, 3])
    for (const [allergies, budget] of [['', 'moderate'], ['eggs', 'tight'], ['dairy', 'moderate'], ['pork, fish', 'premium']]) {
      const form = { sex, age, heightFeet, heightInches, weight, goalWeight, lifestyle: 'light', goal, deficit: 20, conditions: ['none'],
        symptoms: ['none'], medications: '', avoidFoods: '', allergies, budget, mealsPerDay, diet };
      const d = api.__test_buildReportData({ id: 'x', diet_type: diet, form_data: form });
      d.macros = api.__test_calculateMacros(form);
      const target = d.macros.calories; if (!(target > 0)) continue;
      const plan = api.__test_generateFullMealPlan(d); plans++;
      for (const w of plan.weeks) {
        const cals = w.days.map(day => {
          for (const i of day.items) if (i.calories) table.set(i.name, i.calories);
          protein.push(day.items.reduce((s, i) => s + (i.unit === 'tbsp' || i.category === 'Produce' ? 0 : i.grams * (i.protein ?? 13) / 100), 0) / d.macros.protein_grams);
          const printed = day.meals.reduce((s, m) => s + readCalories(m.description), 0);
          const legacy = [day.meal, day.meal1, day.meal2, day.breakfast, day.lunch, day.dinner].filter(Boolean).join(', ');
          if (legacy !== day.meals.map(m => m.description).join(', ')) fails.push('two versions of one day disagree');
          return printed / target - 1;
        });
        cals.forEach(c => { days++; if (Math.abs(c) <= 0.1) near++; worstDay = Math.abs(c) > Math.abs(worstDay) ? c : worstDay; });
        const avg = cals.reduce((a, b) => a + b, 0) / cals.length; weeks++;
        if (Math.abs(avg) > Math.abs(worstWeek)) worstWeek = avg;
        if (Math.abs(avg) > 0.1) fails.push(`${diet} ${sex} ${weight} lb ${goal} ${mealsPerDay} meals ${allergies || '-'}: week ${w.weekNumber} is ${(avg * 100).toFixed(0)}% off`);
      }
    }
protein.sort((a, b) => a - b); const q = x => (protein[Math.floor(protein.length * x)] * 100).toFixed(0) + '%';
const realFetch = globalThis.fetch;
globalThis.fetch = async () => ({ ok: true, json: async () => ({ content: [{ text: 'Plain text.' }] }) });
{
  const form = { sex: 'female', age: 58, heightFeet: 5, heightInches: 5, weight: 180, goalWeight: 150, lifestyle: 'light', goal: 'lose', deficit: 20,
    firstName: 'M', conditions: ['none'], symptoms: ['none'], medications: '', allergies: '', avoidFoods: '', mealsPerDay: 2, diet: 'carnivore' };
  const d = api.__test_buildReportData({ id: 'x', diet_type: 'carnivore', form_data: form }); d.macros = api.__test_calculateMacros(form);
  const r = await api.__test_generateAllReports(d, 'k');
  if (!/averages within 10% of your daily calorie number/.test(r[3])) fails.push('the weekly line is missing from the calendar');
}
globalThis.fetch = realFetch;
say(`${plans} plans, ${weeks} weeks. worst week ${(worstWeek * 100).toFixed(1)}%, worst day ${(worstDay * 100).toFixed(0)}%, days within 10%: ${(near / days * 100).toFixed(0)}%. protein vs target: lowest ${q(0)}, 10th ${q(0.1)}, median ${q(0.5)}`);
fails.slice(0, 12).forEach(f => say('FAIL', f)); say(`${fails.length} failed`);
process.exit(fails.length || plans < 300 ? 1 : 0);
