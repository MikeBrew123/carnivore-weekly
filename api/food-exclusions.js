/**
 * What a reader told us they cannot or will not eat, read ONCE, for every section.
 *
 * Until 2027-01-01 each section did its own check. The meal plan filtered proteins but
 * still put butter in every meal for a dairy allergy; the carnivore restaurant page only
 * knew about eggs, so a buyer with a pork allergy was told to order bacon; the two
 * model-written sections suggested mayo to a reader allergic to eggs. One parser, one
 * matcher, and a final check over the finished text replace all of that.
 *
 * ALLERGIES block the whole food family and ignore exceptions ("dairy, butter is ok"
 * still blocks butter). The AVOID list is a preference: it blocks what was named, and
 * honours "most dairy (except butter/ghee)". When unsure, it drops the food.
 */
const FAMILIES = {
  dairy: {
    group: /\b(dairy|lactose|casein|whey)\b/,
    names: ['butter', 'ghee', 'cheeses?', 'cheddar', 'parmesan', 'mozzarella', 'feta', 'cream', 'milk', 'yogh?urts?', 'whey', 'dairy', 'queso'],
  },
  eggs: { group: /\beggs?\b/, names: ['eggs?', 'mayo', 'mayonnaise', 'omelett?es?', 'aioli'] },
  fish: {
    group: /\b(fish|seafood)\b/,
    names: ['fish', 'filet-o-fish', 'seafood', 'salmon', 'tuna', 'cod', 'mackerel', 'sardines?', 'herring', 'trout', 'anchov(?:y|ies)', 'tilapia', 'halibut', 'haddock'],
  },
  shellfish: {
    group: /\b(shell ?fish|seafood|crustaceans?|molluscs?|mollusks?)\b/,
    names: ['shellfish', 'seafood', 'shrimps?', 'prawns?', 'crabs?', 'lobsters?', 'oysters?', 'clams?', 'mussels?', 'scallops?'],
  },
  pork: {
    group: /\b(pork|pig|red meat|alpha.?gal|mammal\w*)\b/,
    names: ['pork', 'bacon', 'baconator', 'ham', 'sausages?', 'prosciutto', 'lard', 'pepperoni', 'salami', 'chorizo', 'carnitas', 'hot dogs?', 'deli meats?'],
  },
  beef: {
    group: /\b(beef|cow|red meat|alpha.?gal|mammal\w*)\b/,
    names: ['beef', 'steaks?', 'ribeyes?', 'brisket', 'sirloin', 'burgers?', 'hamburgers?', 'tallow', 'jerky', 'meat sticks?', 'carne asada', 'quarter pounder', "dave's single", 'baconator', 'suet'],
  },
  lamb: { group: /\b(lamb|mutton|sheep|red meat|alpha.?gal|mammal\w*)\b/, names: ['lamb', 'mutton'] },
  poultry: { group: /\b(poultry|chicken|turkey|birds?)\b/, names: ['poultry', 'chicken', 'turkey', 'duck'] },
  nuts: {
    group: /\b(nuts?|peanuts?)\b/,
    names: ['nuts?', 'peanuts?', 'almonds?', 'pecans?', 'macadamias?', 'walnuts?', 'cashews?', 'pistachios?', 'hazelnuts?'],
  },
  organs: { group: /\b(organs?|organ meats?|offal)\b/, names: ['organs?', 'organ meats?', 'offal', 'liver', 'beef heart'] },
};
const PLANTS = ['veggies?', 'vegetables?', 'salads?', 'avocados?', 'guacamole', 'olives', 'pickles?', 'fruits?', 'berries', 'broccoli', 'spinach', 'nut butters?', ...FAMILIES.nuts.names];

// A cut or a product inside a family, when somebody names only that one on the avoid list.
const SPECIFIC = ['ground beef', 'beef liver', 'beef heart', 'pork chops?', 'pork rinds?', 'ground pork', 'chicken breasts?',
  'chicken thighs?', 'ground lamb', 'lamb chops?', 'cottage cheese', 'cream cheese', 'blue cheese', 'goat cheese',
  'sour cream', 'heavy cream', 'whole milk', 'tuna fish'];

// Words that are not foods, so they are never matched against the report.
const NOT_FOOD = new Set(['none', 'no', 'na', 'n/a', 'nil', 'nothing', 'known', 'allergies', 'allergy', 'allergic', 'food', 'foods',
  'meat', 'meats', 'diet', 'most', 'some', 'any', 'all', 'etc', 'the', 'salt', 'water', 'yes', 'not', 'sure', 'unknown', 'seasonal',
  'protein', 'calories', 'fat', 'medication', 'medications', 'medicine']);

const word = s => new RegExp(`(?<![\\w-])(?:${s})(?![\\w])`, 'gi');

/** Things that contain a family's word without being that food. */
function normalise(text) {
  return String(text || '').toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\b(peanut|almond|cashew|nut) butters?\b/g, 'nuts')
    .replace(/\b(coconut|almond|oat|soy) (milk|cream|yogurt)\b/g, '$1')
    .replace(/\b\w+[- ]free\b/g, ' ');
}

/**
 * @param {{allergies?: string, avoidFoods?: string, foodRestrictions?: string}} input
 * @returns {{any: boolean, allergy: boolean, terms: string[], except: string[], families: Set<string>}}
 */
export function parseFoodExclusions(input = {}) {
  // Asked once per food per meal, always with the same two strings.
  const key = JSON.stringify([input.allergies || '', input.avoidFoods || input.foodRestrictions || '']);
  if (key !== lastKey) { lastParsed = parse(input); lastKey = key; }
  return lastParsed;
}
let lastKey = null;
let lastParsed = null;

function parse(input) {
  const allergyText = normalise(input.allergies);
  const avoidText = normalise(input.avoidFoods || input.foodRestrictions);
  const allergyTerms = new Set();
  const avoidTerms = new Set();
  const families = new Set();

  const addFamily = (key, into) => { families.add(key); FAMILIES[key].names.forEach(n => into.add(n)); };
  // A short free-text entry we have no family for ("avocado", "mustard") still counts.
  const addLiteral = (clause, into) => {
    const words = clause.replace(/[^a-z' -]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !NOT_FOOD.has(w));
    if (words.length === 1) into.add(`${words[0].replace(/(?:e?s)$/, '').replace(/[^a-z'-]/g, '')}(?:e?s)?`);
  };

  for (const clause of allergyText.split(/[,;.\n/&]|\band\b/)) {
    let hit = false;
    for (const [key, fam] of Object.entries(FAMILIES)) {
      if (fam.group.test(clause) || fam.names.some(n => word(n).test(clause))) { addFamily(key, allergyTerms); hit = true; }
    }
    if (/alpha.?gal/.test(clause)) addFamily('dairy', allergyTerms);
    if (!hit) addLiteral(clause, allergyTerms);
  }

  const except = [];
  const avoidMain = avoidText.replace(/\(?\b(?:except|apart from|other than|besides)\b([^,;.)\n]*)\)?/g, (m, x) => {
    for (const fam of Object.values(FAMILIES)) for (const n of fam.names) if (word(n).test(x)) except.push(n);
    return ' ';
  });
  for (let clause of avoidMain.split(/[,;.\n/&]|\band\b|\bbut\b/)) {
    // "I can tolerate full fat dairy" is not a request to leave dairy out.
    if (/\b(can|ok|okay|fine|tolerate|love|like|enjoy|prefer)\b/.test(clause)
      && !/\b(no|not|don't|dont|can't|cant|cannot|never)\b/.test(clause)) continue;
    let hit = false;
    // "smoked salmon", "raw fish": that way of having it, not every salmon and every fish.
    clause = clause.replace(/\b(raw|smoked|canned|cured|farmed) ([a-z]+)\b/g, (m, how, what) => {
      avoidTerms.add(`${how} ${what}`); hit = true; return ' ';
    });
    for (const s of SPECIFIC) {
      if (word(s).test(clause)) {
        avoidTerms.add(s === 'whole milk' ? 'milk' : s === 'tuna fish' ? 'tuna' : s);
        clause = clause.replace(word(s), ' ');
        hit = true;
      }
    }
    for (const [key, fam] of Object.entries(FAMILIES)) {
      if (fam.group.test(clause)) { addFamily(key, avoidTerms); hit = true; continue; }
      for (const n of fam.names) if (word(n).test(clause)) { avoidTerms.add(n); hit = true; }
    }
    if (!hit) addLiteral(clause, avoidTerms);
  }
  for (const n of except) avoidTerms.delete(n);

  const terms = [...new Set([...allergyTerms, ...avoidTerms])].filter(Boolean);
  return { any: terms.length > 0, allergy: allergyTerms.size > 0, terms, except, families };
}

/** Is this food (a database row, or a plain name) one the reader ruled out? */
export function isFoodExcluded(food, ex) {
  if (!ex.any) return false;
  const name = normalise(typeof food === 'string' ? food : food.name);
  const category = typeof food === 'string' ? '' : normalise(food.category);
  if (ex.terms.some(t => word(t).test(name))) return true;
  // Category catches rows whose name does not say what they are ("Duck", "Ghee").
  return [...ex.families].some(f => FAMILIES[f].group.test(category)
    && FAMILIES[f].names.every(n => ex.terms.includes(n)));
}

// "no eggs", "without butter", "skip the cheese": naming a food to leave it out.
const leavingOut = (t) => new RegExp(
  `\\b(?:no|not|without|skip|avoid|hold|minus|never|excludes?|instead of|allergic to|allergy to|can't eat|don't eat)\\s+(?:(?:any|the|all|your|have|add|order|eat|use|extra)\\s+)*(?:[\\w-]+\\s+){0,1}(?:${t})(?![\\w])` +
  `|(?<![\\w-])(?:${t})\\s+(?:is|are)\\s+(?:out|off)\\b|(?<![\\w-])(?:${t})\\s+(?:allergy|allergies)\\b`, 'gi');

/** Excluded foods this text offers the reader. Naming one in order to leave it out is fine. */
export function excludedFoodsIn(text, terms) {
  const t = normalise(text);
  return terms.filter(term => word(term).test(t.replace(leavingOut(term), ' ')));
}

const isListLine = line => /^\s*(?:[-*+]|\d+\.|\|)\s*/.test(line);

/**
 * Food problems in a model-written section: excluded foods anywhere, and plant foods
 * offered as list items on a meat-only plan. A food the reader named in their own
 * challenge ("I snack on cheese at night") may be talked about, just not listed as food.
 */
export function foodProblemsIn(text, ex, { meatOnly = false, ownWords = '' } = {}) {
  const found = new Set();
  const own = new Set(excludedFoodsIn(ownWords, ex.terms));
  for (const line of String(text || '').split('\n')) {
    const list = isListLine(line);
    for (const t of excludedFoodsIn(line, ex.terms)) if (list || !own.has(t)) found.add(t);
    if (meatOnly && list) for (const t of excludedFoodsIn(line, PLANTS)) found.add(t);
  }
  return [...found].map(t => t.replace(/\(\?:[^)]*\)\??|\?/g, ''));
}

/** Last resort: take the offending list items and sentences out. Never swaps anything in. */
export function removeExcludedFoods(text, ex, { meatOnly = false, ownWords = '', keepNotes = false } = {}) {
  const own = new Set(excludedFoodsIn(ownWords, ex.terms));
  return String(text || '').split('\n').map(line => {
    const list = isListLine(line);
    const bad = s => excludedFoodsIn(s, ex.terms).some(t => list || !own.has(t))
      || (meatOnly && list && excludedFoodsIn(s, PLANTS).length > 0);
    // Our own fixed notes ("this plan leaves out organ meats, including liver") stay whole.
    if (!bad(line) || (keepNotes && /^\s*>/.test(line))) return line;
    if (list) return null;
    if (/^\s*#/.test(line)) return line;
    const kept = line.split(/(?<=[.!?])\s+/).filter(s => !bad(s)).join(' ');
    return kept.trim() ? kept : null;
  }).filter(l => l !== null).join('\n');
}

/** The cooking fat this reader can have, in the order we would normally reach for it. */
const COOKING_FATS = [
  { name: 'Butter', category: 'Dairy', calPerTbsp: 102 },
  { name: 'Ghee', category: 'Dairy', calPerTbsp: 120 },
  { name: 'Beef Tallow', category: 'Fats', calPerTbsp: 115, land: true },
  { name: 'Lard', category: 'Fats', calPerTbsp: 115, land: true },
  { name: 'Olive Oil', category: 'Fats', calPerTbsp: 119, oil: true },
  { name: 'Avocado Oil', category: 'Fats', calPerTbsp: 124, oil: true },
];
export function cookingFatsFor(ex, diet) {
  const d = String(diet || '').toLowerCase();
  if (d.includes('lion')) return COOKING_FATS.filter(f => f.name === 'Beef Tallow' && !isFoodExcluded(f, ex));
  const noLand = d.includes('pesc');
  return COOKING_FATS.filter(f => !(noLand && f.land) && !isFoodExcluded(f, ex));
}

/** Plain-English list for the model and for the reader. */
export function exclusionWords(ex) {
  return ex.terms.map(t => t.replace(/\(\?:[^)]*\)\??/g, '').replace(/s\?|\?/g, m => (m === 's?' ? 's' : '')));
}

/**
 * The restaurant and travel section, edited line by line for this reader. A piece of an
 * order they cannot have is taken out; if the main item goes, a plain one they can have
 * takes its place; if nothing fits, the line goes.
 */
export function restaurantForReader(text, ex, diet, notice) {
  if (!ex.any) return text;
  const bad = s => excludedFoodsIn(s, ex.terms).length > 0;
  const d = String(diet || '').toLowerCase();
  const mains = (d.includes('pesc') ? ['Plain grilled fish', 'Plain shrimp', 'Eggs cooked plain']
    : d.includes('lion') ? ['Plain steak', 'Plain burger patties, no bun']
      : ['Plain steak', 'Plain burger patties, no bun', 'Plain grilled chicken', 'Plain grilled fish', 'Plain grilled pork chop', 'Eggs cooked plain']);
  const main = mains.find(m => !bad(m));
  const fats = cookingFatsFor(ex, diet).map(f => f.name.toLowerCase().replace('beef ', ''));
  const noDairy = bad('butter');
  const noEgg = bad('mayo');
  const noCheese = bad('cheese');

  const either = s => s.replace(/\b((?:grilled |steamed )*[\w]+) or ((?:grilled |steamed )*[\w]+)\b/gi, (m, a, b) => {
    if (bad(a) && !bad(b)) return b;
    if (bad(b) && !bad(a)) return a;
    return m;
  });
  const order = (s) => {
    const parts = s.replace(/\+ cheese \(no bun\)/i, '(no bun) + cheese').split(' + ').map(either);
    const kept = parts.filter(p => !bad(p));
    if (!bad(parts[0])) return kept.join(' + ');
    return main ? [main, ...kept].join(' + ') : null;
  };
  const menu = (s) => {
    let out = either(s).replace(/ with cheese\b/i, noCheese ? '' : '$&')
      .replace(/Baconator/i, bad('bacon') ? "Dave's Double" : '$&')
      .replace(/, keep the mayo/i, noEgg ? '' : '$&');
    if (/ \+ /.test(out)) out = order(out);
    else if (out.includes(', ')) {
      const [first, ...rest] = out.split(', ');
      out = bad(first) ? null : [first, ...rest.map(r => r.replace(/^(\w+) and /i, (m, a) => (bad(a) ? '' : m))).filter(r => !bad(r))].join(', ');
    } else if (bad(out)) out = null;
    return out;
  };

  const lines = [];
  for (const line of text.split('\n')) {
    let m;
    if ((m = line.match(/^(- Order: )(.*)$/))) { const o = order(m[2]); lines.push(o ? m[1] + o : null); continue; }
    if (/^- Customization:/.test(line)) {
      lines.push(noDairy ? line.replace(/cooked in butter/i, c => (c[0] === 'C' ? 'No butter' : 'no butter')) : line);
      continue;
    }
    if (/^### Rule #3: When in Doubt, Order Fish or Steak/.test(line) && (bad('fish') || bad('steak'))) {
      lines.push(`### Rule #3: When in Doubt, Order ${!bad('steak') ? 'Steak' : !bad('fish') ? 'Fish' : 'It Plain'}`); continue;
    }
    if (/^- Always ask: "What fat/.test(line) && fats.length) {
      const said = line.match(/Request (.*)\./);
      if (said && bad(said[1])) { lines.push(line.replace(said[1], fats.length > 2 ? `${fats[0]}, ${fats[1]}, or ${fats[2]}` : fats.join(' or '))); continue; }
    }
    if ((m = line.match(/^(\*\*(McDonald's|Wendy's|Chipotle|Taco Bell):\*\* )(.*)$/))) {
      // These items come with cheese, mayo or a creamy sauce unless you ask.
      let o = (m[2] === 'Taco Bell' && (noCheese || noEgg)) ? null : menu(m[3]);
      if (o && /Dave's|Quarter Pounder|Filet-O-Fish/i.test(o)) {
        if (noCheese) o += ', no cheese';
        if (noEgg && !/no mayo/i.test(o)) o += /Filet-O-Fish/i.test(o) ? ', no tartar sauce' : ', no mayo';
      }
      lines.push(o ? m[1] + o : null); continue;
    }
    lines.push(line);
  }
  let out = lines.filter(l => l !== null).join('\n');
  // Anything still naming an excluded food goes.
  out = removeExcludedFoods(out, ex);
  // A cuisine left with no order says nothing useful.
  out = out.replace(/### [^\n]+\n(?=(?:- Customization:[^\n]*\n)?\s*(?:###|##))(?:- Customization:[^\n]*\n)?\n*/g, '');
  return ex.allergy && notice ? out.replace('## The Three Golden Rules', `${notice}\n\n## The Three Golden Rules`) : out;
}
