# Fact-check and medicine-safety log: pescatarian-on-a-budget

Checked 2027-01-02. All sources fetched live that day (curl with a browser user agent, Internet Archive `id_` captures for bot-blocked pages, pypdf for the DGA PDF, the FoodData Central site's own `portal-data/external/<id>` JSON because DEMO_KEY returned OVER_RATE_LIMIT).

**Totals (21 markers: 15 VERIFY + 6 VERIFY-URL, plus 20 unmarked claims reviewed = 41 items): 15 verified as written, 15 changed, 11 removed.** (VERIFY: 7 verified, 5 changed, 3 removed. VERIFY-URL: 3 verified, 2 replaced (counted as changed), 1 removed. Unmarked U1 to U20: 5 verified, 8 changed, 7 removed.) Zero "[[" left. Final visible word count: 1,580 (validator count; first corrected draft counted 1,625 and was trimmed with no loss of a sourced fact). `/calculator/` at visible word 114.

Fetch notes:
- FDC API (DEMO_KEY): OVER_RATE_LIMIT. Used `https://fdc.nal.usda.gov/portal-data/external/<id>` (200, JSON), per 100 g: 171287 "Egg, whole, raw, fresh": protein 12.6 g; portion "1 large" = 50 g. 172421 "Lentils, mature seeds, cooked, boiled, without salt": protein 9.02 g, fiber 7.9 g, carbohydrate 20.1 g; portion 1 cup = 198 g. 171956 "Fish, cod, Atlantic, cooked, dry heat": EPA 0.004 + DHA 0.154 = 0.158 g. 175168 "Fish, salmon, Atlantic, farmed, cooked, dry heat": EPA 0.69 + DHA 1.46 = 2.15 g. 3 oz = 85 g (factor 0.85). Links use the `food-details/<id>/nutrients` form existing PD guides use (app shell to curl; ids confirmed above).
- 200 direct: FDA Advice About Eating Fish; FDA Sodium in Your Diet; FDA Nutrition Facts Label page; FDA Food Allergies; DGA 2025-2030 PDF (page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium").
- 403 direct, Internet Archive 200: AHA fish page (2026-12-24), FoodSafety.gov chart (2026-12-19), ODS Vitamin K consumer (2026-12-05), ODS Potassium consumer (2026-12-21), CDC food poisoning symptoms (2026-12-02, page dated Nov. 24, 2025), CDC botulism home-canned foods (2026-12-16), CDC botulism signs and symptoms (2026-12-17; first try 429, retried 200).
- USDA FSIS Shelf-Stable Food Safety: 403 direct and to WebFetch; Wayback has no 2026 capture except a 2026-04-21 capture that is itself a 404. Page treated as unverifiable; claim and link removed.
- CDC `www.cdc.gov/botulism/` landing: newest capture 2024-05 (no symptoms or can signs on it). Replaced with the two CDC botulism pages above.
- No PubMed/DOI links, so `pubmed_lookup.py` not needed. No consensus.app links. No prices anywhere (no BLS/ERS figure was needed; cost compared in words and by the reader's own label math).

## Claim table (VERIFY markers)

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | Low-acid canned foods keep best quality 2 to 5 years (USDA FSIS) | REMOVED | "it sits on the pantry shelf until you open it"; table "Pantry shelf until opened" | FSIS page unreachable (see fetch notes) | n/a |
| 2 | AHA at least 2 servings of fish a week | CHANGED | "The AHA recommends 2 servings of fish a week, particularly fatty fish" (AHA: "recommends eating 2 servings of fish (particularly fatty fish) per week") | AHA | n/a |
| 3 | Serving about 3 oz cooked | CHANGED | "3 ounces cooked, or about three quarters of a cup of flaked fish" (AHA wording, "about" dropped) | AHA | n/a |
| 4 | Good Choices: 1 serving per week | REMOVED | "once a week" cut: FDA gives "1 serving from the Good Choices list" only in its pregnancy/breastfeeding and child chart, not for adults generally. Albacore in "Good Choices" and canned light tuna (includes skipjack) as Best Choice kept | FDA/EPA Advice | n/a |
| 5 | Fresh fin fish 1 to 2 days in the fridge | CHANGED | 1 to 3 days (chart: Fin Fish "1 - 3 Days") | FoodSafety.gov | n/a |
| 6 | Lean fish 6-8 months, fatty 2-3 months frozen | CHANGED | cod and haddock 6 to 8 months; pollock 4 to 8 months (added, since pollock is named); fatty fish like salmon 2 to 3 months | FoodSafety.gov | n/a |
| 7 | Large egg about 6 g protein | VERIFIED | kept | FDC 171287 | 12.6 x 0.50 = 6.3 g |
| 8 | Eggs 3 to 5 weeks in the fridge | VERIFIED | "raw eggs in the shell keep 3 to 5 weeks" | FoodSafety.gov | n/a |
| 9 | 1/2 cup cooked lentils about 9 g protein | VERIFIED | kept; "plus fiber" made "about 8 grams of fiber" | FDC 172421 | 9.02 x 0.99 = 8.93 g; fiber 7.9 x 0.99 = 7.8 g |
| 10 | Under 2,300 mg sodium a day | VERIFIED | "people 14 and older should get less than 2,300 mg" | DGA p6; FDA Sodium | n/a |
| 11 | Sodium DV 2,300 mg | CHANGED | "sets the Daily Value ... at less than 2,300 mg" (FDA wording) | FDA Sodium | n/a |
| 12 | 5% DV low, 20% DV high | VERIFIED | "5% DV or less of sodium per serving is low, 20% or more is high" | FDA Sodium ("As a general guide: 5% DV or less of sodium per serving is considered low, and 20% DV or more ... high") | n/a |
| 13 | Low sodium = 140 mg or less per serving | VERIFIED | kept | FDA Sodium claims table | n/a |
| 14 | Fish and crustacean shellfish major allergens (9) | VERIFIED | kept; "9" not stated in text | FDA Food Allergies | n/a |
| 15 | Botulism symptoms and bulging cans (CDC/FSIS) | REMOVED (as sourced to FSIS/CDC landing) and rewritten to CDC | can signs now CDC's list: "leaking, bulging or swollen, looks damaged, cracked or abnormal, or spurts liquid or foam when opened"; "badly dented" cut; "Don't taste it" (CDC: "Never taste food to see if it's safe"); symptoms now CDC list: trouble swallowing, double or blurry vision, drooping eyelids, slurred speech, muscle weakness, trouble breathing; "get emergency care right away" (CDC: "Botulism is an emergency") | CDC home-canned foods; CDC botulism signs and symptoms | n/a |

(#15 is counted once, as removed: the original FSIS-backed version was not verifiable; the replacement text is new CDC-sourced wording.)

## Unmarked claims reviewed

| # | Claim in draft | Verdict | Final wording / figure | Source |
|---|---|---|---|---|
| U1 | "The cheapest pescatarian kitchens run on cans..." | CHANGED | "A budget pescatarian kitchen can run on cans..." | no price source |
| U2 | Canned fish "usually one of the cheapest ways" | REMOVED | "the easiest way to keep fish in the house" | no price source |
| U3 | "Some of the cheapest cans are also the fatty fish" | CHANGED | "Several common cans are also fatty fish" | no price source |
| U4 | Salmon, sardines, herring, Atlantic mackerel bring EPA/DHA | CHANGED | AHA names salmon, sardines, herring and mackerel as high in omega-3s; added that salmon, sardines, herring and Atlantic mackerel are Best Choices and king mackerel is a Choice to Avoid (so "mackerel" cannot be misread) | AHA; FDA/EPA chart |
| U5 | "My mother is 82 and lives alone..." | REMOVED | unverifiable personal anecdote for the writer | n/a |
| U6 | Light tuna "usually the cheaper can" | REMOVED | "Light tuna is the can to reach for" (mercury reason only) | FDA/EPA chart |
| U7 | Plain frozen "often cheaper than fresh"; FDA and USDA "treat them as just as nutritious" | REMOVED | no price source; no FDA/USDA page fetched today saying this; section now argues waste only | n/a |
| U8 | Pollock, cod, haddock, tilapia, salmon, shrimp all Best Choices | VERIFIED | kept | FDA/EPA chart (each "Best Choice") |
| U9 | "The coating is where the salt hides" | CHANGED | "the FDA's advice for cutting sodium is to choose fresh seafood rather than processed versions" | FDA Sodium ("Choose fresh meat, poultry, and seafood, rather than processed varieties") |
| U10 | Shrimp, tilapia, lean white fish not meaningful omega-3 sources | VERIFIED | kept; added cod about 0.13 g EPA+DHA vs farmed Atlantic salmon about 1.8 g per 3 oz | FDC 171956, 175168: 0.158 x 0.85 = 0.13; 2.15 x 0.85 = 1.83 |
| U11 | Eggs and beans "at a fraction of the cost"; "cheapest protein in the store" (h2) | REMOVED | h2 "Eggs and Beans: Filling the Gaps"; "Run them through the same cost-per-protein math" | no price source |
| U12 | Dry beans cheaper per serving than canned; canned "cost a little more" | REMOVED | "Dry beans and lentils take cooking time. Canned beans save that time, but they can carry salt." | no price source |
| U13 | Drain and rinse beans washes away some salt | VERIFIED | "The FDA suggests rinsing sodium-containing canned foods such as beans and tuna, which removes some of the sodium" | FDA Sodium |
| U14 | Table Cost column ("priciest", "cheaper", "cheapest") and "Years in the pantry" | CHANGED | Cost column dropped; keep times now chart figures (1 to 3 days; 2 to 8 months by type; eggs 3 to 5 weeks) or "Pantry shelf until opened"; dry-beans row replaced by eggs row | FoodSafety.gov |
| U15 | Store brand "pink salmon, salt" = same food | VERIFIED | kept (label-reading logic, no figure) | n/a |
| U16 | Med box: potassium salt substitutes | CHANGED | "Potassium is an ingredient in many salt substitutes, and with certain medicines or kidney disease they can push potassium too high" | ODS Potassium |
| U17 | Med box: "cheap frozen greens are a great budget buy" with warfarin | CHANGED | price claim cut; "leafy greens such as spinach or kale ... keeping the amount you eat about the same each day" | ODS Vitamin K |
| U18 | Med box: "beans, lentils and rice add carbohydrate" | CHANGED | "beans and lentils add carbohydrate (about 20 grams in a half cup of cooked lentils)"; rice cut (not otherwise in the guide) | FDC 172421: 20.1 x 0.99 = 19.9 g |
| U19 | Allergy: "someone can react to shrimp and not to salmon"; "fish shows up in some sauces and dressings" | REMOVED | now "two separate major food allergens" and the FDA label rule (ingredient list or "Contains" line) | FDA Food Allergies |
| U20 | Allergy red flags; food poisoning red flags | VERIFIED | kept; added "face", "diarrhea lasting more than 3 days", "fever over 102°F" (was "high fever"), "dry mouth" | FDA Food Allergies symptom list; CDC food poisoning ("High fever (temperature over 102°F)") |

## VERIFY-URL markers (6)

| URL in draft | Result | Action |
|---|---|---|
| fsis.usda.gov .../shelf-stable-food-safety | 403 direct and via WebFetch; no usable archive (2026-04-21 capture is a 404) | REMOVED |
| fda.gov .../how-understand-and-use-nutrition-facts-label | 200; 5%/20% rule present | VERIFIED but dropped from Sources as redundant (same rule quoted on FDA Sodium in Your Diet, which is cited) |
| https://fdc.nal.usda.gov/ (generic) | 200 | REPLACED with food-details 171287, 172421 (plus 171956, 175168 for U10) |
| ods.od.nih.gov/factsheets/VitaminK-Consumer/ | 403 direct; archive 2026-12-05 200 | VERIFIED |
| ods.od.nih.gov/factsheets/Potassium-Consumer/ | 403 direct; archive 2026-12-21 200 | VERIFIED |
| cdc.gov/botulism/ | 403 direct; newest capture 2024 with no relevant content | REPLACED with cdc.gov/botulism/prevention/home-canned-foods.html and cdc.gov/botulism/signs-symptoms/index.html (archives 200) |

Count: VERIFIED 3 (Nutrition Facts label, ODS vitamin K, ODS potassium); REPLACED 2 (FDC generic, CDC botulism); REMOVED 1 (FSIS).

Unmarked Sources (fetched): FDA/EPA Advice 200; AHA archive 200; FoodSafety.gov archive 200; FDA Sodium 200; DGA PDF 200; FDA Food Allergies 200; CDC food poisoning archive 200.

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood-pressure medicine, blood thinners such as warfarin, diabetes medicine and statins; sends the reader to her doctor or pharmacist before changing anything. Pass.
- Required safety sentence word for word, once, inside the box only; no doctor caveat repeated after recommendations. Pass.
- No start/stop/change instruction (the box says not to change medicine because of food), no diagnosis, cure claim, drug dose or supplement amount. Gram figures are food contents (egg, lentils, cod, salmon). Pass.
- Sodium: under 2,300 mg; tells reader not to add salt at the table; never advises adding salt. Pass.
- "When to Talk to Your Doctor" lists red-flag signs only (allergic reaction, unsafe can plus botulism symptoms, severe food poisoning). Pass.
- Species recommended: salmon, sardines, herring, Atlantic mackerel, canned light tuna, pollock, cod, haddock, tilapia, shrimp, all FDA/EPA Best Choices. Albacore named only as a Good Choice to pass over; king mackerel named only as a Choice to Avoid. Pass.
- Fish allergy note present. Pass.
- Scope: no meal plan, no recipes, no ranked protein table (the table compares storage forms only), not a grocery list; links out to canned-fish-recipes (published 2026-11-17) and pescatarian-protein-sources (published 2026-11-24). `related` matches. No CW/KD links. Pass.
- Mechanics: no em-dashes; allowed tags only; 1,580 words; title 54 chars, meta 153, excerpt 158; site pd, author marcus, topic P22, category nutrition, date = publish_date = scheduled_date = 2027-01-08, status ready, published false. PD cadence: 2027-01-05 and 2027-01-08 are the only PD posts in any 7-day window touching this date. Pass.
- Sanity test: draft appended to a copy of data/blog_posts.json, `generate_pd_site.py --check-only` printed "PescoDial post contract ok: 22 ready/published pd post(s) checked" (exit 0); data/blog_posts.json restored byte-for-byte (`cmp` and `git diff --quiet` clean). Pass.

Result: no hard medicine-safety violation in the draft. Corrections that matter to readers: fresh fish keeps 1 to 3 days, not 1 to 2; pollock's freezer window is 4 to 8 months; the "Good Choices once a week" rule is FDA's pregnancy and child advice, not general adult advice, so it was cut; every price comparison without a dated public source was removed; the FSIS 2 to 5 year canned-food figure could not be fetched and was cut; the can-safety red flags now follow CDC's list.
