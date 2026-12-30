# Fact-check and medicine-safety log: best-fish-for-weight-loss

Checked 2026-12-19. All sources fetched live that day (curl, the official FDC SR Legacy CSV download, NCBI E-utilities for abstracts, an Internet Archive capture for the NIH ODS page that blocks bots).

**Totals (65 markers: 58 VERIFY + 7 VERIFY-URL; the 11-row table carries 44 of the VERIFY markers, one per cell; plus 20 unmarked claims): 51 verified as written, 32 changed, 2 removed.** (VERIFY markers: 40 verified, 18 changed, 0 removed. VERIFY-URL markers: 6 verified, 1 changed. Unmarked claims: 5 verified, 13 changed, 2 removed.) Zero "[[" left in the file. Final visible word count: 1,576 (validator count, band 900 to 1,600).

Fetch notes:
- FDC numbers come from the official SR Legacy CSV (`https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip`, 200), downloaded to a fresh /tmp dir and read with `python3 -I`. No API calls (DEMO_KEY rate-limits, per the is-cod-healthy log).
- Per-serving figure = per-100 g value x 85 / 100 (3 oz = 85 g). Omega-3 = EPA (20:5 n-3) + DHA (22:6 n-3). Protein per 100 kcal = protein / kcal x 100 (per-100 g values, so serving size cancels).
- Cooked dry heat records used where they exist. Alaska pollock uses 173726 "Fish, pollock, Alaska, cooked"; the draft's pollock row (20 g, 94 kcal, 0.4 g) matched 173681, the "may contain additives to retain moisture" record (419 mg sodium/100 g), same trap as the cod log. Canned tuna uses 173709 (canned in water, drained solids, the salted standard product). Sardines 175139 (Atlantic, canned in oil, drained solids with bone).
- Dietary Guidelines 2025-2030: `https://www.realfood.gov/documents/DGA.pdf` 200, PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium."
- ods.od.nih.gov returns 403 to curl. Omega-3 consumer sheet read from the Internet Archive capture of 2026-12-18 (20261218014314).
- PubMed: `scripts/pubmed_lookup.py search` found both papers; `show` confirmed metadata and link; abstracts read via NCBI efetch (not stored in the post). No consensus.app links.

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | Haddock and cod give "about 22 to 26 grams" per 100 kcal (marker) | CHANGED | "about 22 grams" | FDC 171956 cod 22.83 g / 105 kcal; 174198 haddock 19.99 g / 90 kcal | 21.7; 22.2 |
| 2 | Salmon and mackerel "about 9 to 17" (marker) | VERIFIED | unchanged | 173692 sockeye 26.48 / 156; 175120 mackerel 23.85 / 262 | 17.0; 9.1 |
| 3 | Cod 19 g, 89 kcal, 22 g/100 kcal, 0.1 g (4 cells) | VERIFIED (4) | unchanged | 171956: 22.83 g, 105 kcal, EPA 0.004 + DHA 0.154 | 19.4; 89.2; 21.7; 0.13 |
| 4 | Haddock 20 g protein | CHANGED | about 17 g | 174198: 19.99 g | 17.0 |
| 5 | Haddock 77 kcal, 0.1 g omega-3 (2 cells) | VERIFIED (2) | unchanged | 174198: 90 kcal, EPA 0.051 + DHA 0.109 | 76.5; 0.136 |
| 6 | Haddock 26 g per 100 kcal | CHANGED | about 22 g | 174198 | 19.99 / 90 x 100 = 22.2 |
| 7 | Pollock 20 g, 94 kcal, 21 g/100 kcal, 0.4 g (4 cells) | CHANGED (4) | about 17 g, 74, 22 g, 0.3 g | 173726: 19.42 g, 86.6 kcal, EPA 0.1046 + DHA 0.2276 = 0.332 (draft used additive record 173681) | 16.5; 73.6; 22.4; 0.28 |
| 8 | Tilapia 22 g, 109, 20 g, 0.1 g (4 cells) | VERIFIED (4) | unchanged | 175177: 26.15 g, 128 kcal, EPA 0.005 + DHA 0.13 | 22.2; 108.8; 20.4; 0.115 |
| 9 | Canned light tuna 17 g, 73, 23 g, 0.2 g (4 cells) | VERIFIED (4) | unchanged; row label now says "drained" | 173709: 19.44 g, 86 kcal, EPA 0.028 + DHA 0.196 | 16.5; 73.1; 22.6; 0.19 |
| 10 | Sockeye 23 g, 133, 17 g, 0.7 g (4 cells) | VERIFIED (4) | unchanged | 173692: 26.48 g, 156 kcal, EPA 0.299 + DHA 0.56 | 22.5; 132.6; 17.0; 0.73 |
| 11 | Farmed rainbow trout 21 g protein | CHANGED | about 20 g | 173718: 23.8 g | 20.2 |
| 12 | Trout 143 kcal | VERIFIED | unchanged | 173718: 168 kcal | 142.8 |
| 13 | Trout 15 g/100 kcal, 1.0 g omega-3 (2 cells) | CHANGED (2) | about 14 g, about 0.7 g | 173718: EPA 0.259 + DHA 0.616 = 0.875 | 14.2; 0.74 |
| 14 | Farmed Atlantic salmon 19 g, 175, 11 g, 1.8 g (4 cells) | VERIFIED (4) | unchanged | 175168: 22.1 g, 206 kcal, EPA 0.69 + DHA 1.457 | 18.8; 175.1; 10.7; 1.83 |
| 15 | Sardines 21 g, 177, 12 g (3 cells) | VERIFIED (3) | unchanged | 175139: 24.62 g, 208 kcal | 20.9; 176.8; 11.8 |
| 16 | Sardines 1.2 g omega-3 | CHANGED | about 0.8 g | 175139: EPA 0.473 + DHA 0.509 = 0.982 | 0.83 |
| 17 | Herring 20 g, 173, 1.7 g (3 cells) | VERIFIED (3) | unchanged | 175117: 23.03 g, 203 kcal, EPA 0.909 + DHA 1.105 | 19.6; 172.5; 1.71 |
| 18 | Herring 12 g per 100 kcal | CHANGED | about 11 g | 175117 | 11.3 |
| 19 | Mackerel 20 g, 223, 9 g, 1.0 g (4 cells) | VERIFIED (4) | unchanged | 175120: 23.85 g, 262 kcal, EPA 0.504 + DHA 0.699 | 20.3; 222.7; 9.1; 1.02 |
| 20 | All species on FDA/EPA Best Choices (marker) | VERIFIED | unchanged | FDA Advice text list: Atlantic mackerel, Cod, Haddock, Herring, Pollock, Salmon, Sardine, Tilapia, "Trout, freshwater", "Tuna, canned light (includes skipjack)" all "Best Choice". No Choices to Avoid species in the post | n/a |
| 21 | Haddock "about 20 grams ... under 80 calories" (marker) | CHANGED | "about 17 grams of protein for under 80 calories" | 174198 | 17.0; 76.5 |
| 22 | Mackerel "about the same protein for nearly three times the calories" (marker) | CHANGED | "a little more protein, about 20 grams, for nearly three times the calories" | 175120 vs 174198 | 222.7 / 76.5 = 2.9 |
| 23 | Chicken breast 26 g, 140 kcal (marker) | VERIFIED | unchanged | FDC 171477 roasted breast meat only: 31.02 g, 165 kcal | 26.4; 140.2 |
| 24 | Chicken 19 g per 100 kcal (marker) | VERIFIED | unchanged; cod 21.7, haddock 22.2, pollock 22.4 do beat it | 171477 | 18.8 |
| 25 | AHA "at least 2 servings of fish a week" (marker) | CHANGED | "recommends 2 servings of fish a week, particularly fatty fish" | AHA (200): "recommends eating 2 servings of fish (particularly fatty fish) per week. A serving is 3 ounces cooked, or about ¾ cup, of flaked fish" | n/a |
| 26 | Olive oil 1 tbsp about 120 kcal, more than a serving of haddock (marker) | VERIFIED | unchanged | FDC 171413: 884 kcal/100 g, tbsp = 13.5 g | 119.3 > 76.5 |
| 27 | "Most adults are advised to stay under 2,300 mg" (marker) | CHANGED | "The Dietary Guidelines advise less than 2,300 mg of sodium a day" | DGA.pdf p6 | n/a |
| 28 | Farmed salmon more than 10x omega-3 of cod (marker) | VERIFIED | unchanged | 175168 vs 171956 | 1.83 / 0.134 = 13.6 |
| 29 | 2 salmon servings cost "roughly 100 to 200 extra calories a week" vs cod (marker) | CHANGED | "about 170 extra calories a week" | 175168, 171956 | 2 x (175.1 - 89.2) = 171.8 |
| 30 | NIH: fish oil high doses may raise bleeding risk with warfarin (marker) | CHANGED | "the NIH notes high doses may cause bleeding problems with blood thinners" (ODS wording) | ODS Omega-3 consumer archive 2026-12-18: "high doses of omega-3s may cause bleeding problems when taken with warfarin (Coumadin) or other anticoagulant medicines" | n/a |
| 31 | Fish a major FDA label allergen (marker) | VERIFIED, sharpened | "one of the nine major food allergens" | FDA Food Allergies (200): "milk, eggs, fish, Crustacean shellfish, tree nuts, peanuts, wheat, soybeans, and sesame" | n/a |
| 32 | AHA serving "about the size of a deck of cards" | CHANGED | "(about three quarters of a cup of flaked fish)"; deck of cards is not on the AHA page | AHA | n/a |
| 33 | "Same protein on the plate" | CHANGED | "Similar protein" (17 to 23 g across the table) | FDC above | n/a |
| 34 | Protein most filling macronutrient; fish keeps you fuller than bread or pasta; "fewer extra snacks" | CHANGED | Cited: higher-protein meals have a modest effect on fullness, but the review found it does not reliably cut intake at the next meal. Bread/pasta comparison and snack claim cut | Leidy HJ et al. 2015, PMID 25926512, doi 10.3945/ajcn.114.084038: "a modest satiety effect, including greater perceived fullness ... but does not support an effect on energy intake at the next eating occasion" | n/a |
| 35 | Protein helps keep muscle while losing weight | CHANGED, cited | "A review of 20 trials in adults over 50 found that people on higher-protein diets kept more lean mass and lost more fat while losing weight." (no g/kg figure carried over) | Kim JE et al. 2016, PMID 26883880, PMC4892287: "Twenty randomized control trials"; "adults older than 50 years"; "Older adults retained more lean mass and lost more fat mass during weight loss when consuming higher protein diets" | n/a |
| 36 | "After 50, muscle gets harder to keep, so this matters more each year" | CHANGED | softened to "Muscle tends to get harder to hold on to as we get older, so this matters." (non-numeric, well established) | n/a | n/a |
| 37 | Strength work is the other part | VERIFIED (kept, softened to "Strength exercise helps as well.") | non-numeric, well established | n/a | n/a |
| 38 | Chicken gives "a bit more" protein per serving | CHANGED | "more" (26 g vs 17 to 19 g for cod, haddock, pollock) | 171477 | n/a |
| 39 | Chicken has almost no omega-3 | VERIFIED | unchanged | 171477: EPA 0.01 + DHA 0.02 | 0.03 g per 3 oz |
| 40 | Breaded fried fish can carry more calories than chicken | CHANGED, quantified | "USDA lists 3 ounces of frozen breaded fish sticks at about 235 calories, against about 140 for plain roasted chicken breast" | FDC 174195 fish sticks, frozen, prepared: 277 kcal | 235.4 |
| 41 | White fish "cheap in frozen fillets" | REMOVED | now "easy to find as frozen fillets"; price unsourced | n/a | n/a |
| 42 | 2 oily fish meals "not optional on this plan" | CHANGED | "That follows the AHA's advice to favour fatty fish." (house rule: plan design, not a minimum readers must hit) | AHA | n/a |
| 43 | "My mother likes canned salmon..." | REMOVED | invented personal story | n/a | n/a |
| 44 | Smoked and seasoned fish high in sodium | CHANGED, quantified | "USDA lists 3 ounces of smoked haddock at about 650 mg, against about 220 mg for plain cooked haddock" | FDC 174199 smoked haddock 763 mg; 174198 261 mg | 648.6; 221.9 |
| 45 | Shrimp and white fish not meaningful omega-3 sources | VERIFIED | kept (PD house claim, matches table) | FDC above | n/a |
| 46 | Lean-only eaters "lose the main reason heart groups recommend fish at all" | CHANGED | "you miss the omega-3s, and fatty fish is the kind the AHA singles out" | AHA | n/a |
| 47 | Bottom line: white fish "among the lowest in mercury" | CHANGED | "all four are on the FDA and EPA Best Choices list". Cod averages 0.111 ppm, mid-pack among Best Choices | FDA Mercury Levels 1990-2012 (200): cod 0.111, haddock 0.055, pollock 0.031, tilapia 0.013 | n/a |
| 48 | Bottom line: white fish give "the most protein per calorie" | CHANGED | "Along with canned light tuna, they top the table" (tuna 22.6 is highest) | table | n/a |
| 49 | Excerpt "Lean white fish gives you the most protein per calorie" | CHANGED | "Lean fish gives you..." (tuna) | table | n/a |
| 50 | Fish allergy can first appear in adulthood | VERIFIED, attributed | "the American College of Allergy, Asthma and Immunology notes a fish allergy may not show up until adulthood" (source added) | ACAAI (200): "an allergy to fish may not become apparent until adulthood" | n/a |
| 51 | Shellfish allergy is separate | VERIFIED | unchanged | ACAAI: "there appears to be no relationship between fish and shellfish allergies" | n/a |

VERIFY-URL markers (7): six verified as written; the two FDC markers (label plus link) merged into one "USDA FoodData Central" link (counted as one change). Sources list now also carries ACAAI and the two PubMed-tool papers.

## Source URL check (curl -sIL, browser UA, 2026-12-19)

| URL | Result |
|---|---|
| https://fdc.nal.usda.gov/ | 200 |
| https://www.fda.gov/food/consumers/advice-about-eating-fish | 200 |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/fish-and-omega-3-fatty-acids | 200 |
| https://ods.od.nih.gov/factsheets/Omega3FattyAcids-Consumer/ | 403 anti-bot; Internet Archive capture 2026-12-18 returns 200 and confirms |
| https://www.realfood.gov/documents/DGA.pdf | 200 |
| https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies | 200 |
| https://acaai.org/allergies/allergic-conditions/food/fish/ | 200 (added) |
| https://doi.org/10.3945/ajcn.114.084038 | 200 (added; from pubmed_lookup.py) |
| https://pmc.ncbi.nlm.nih.gov/articles/PMC4892287/ | 200 (added; from pubmed_lookup.py) |
| https://www.fda.gov/food/environmental-contaminants-food/mercury-levels-commercial-fish-and-shellfish-1990-2012 | 200 (used to check claim 47; not linked, no mercury figure printed) |
| /calculator/, /guides/pescatarian-protein-sources/, /guides/7-day-pescatarian-meal-plan-weight-loss-after-50/ | 200 on pescodial.com; both guides published (2026-11-24, 2026-10-16), before 2026-12-22 |

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names diabetes medicine, blood-pressure medicine, blood thinners such as warfarin and statins in plain words; sends reader to doctor or pharmacist before changing anything; "Any change to your medicine is your prescriber's decision." Pass.
- Required safety sentence word for word, once, inside the box only. Pass.
- No start/stop/change-medicine advice, no diagnosis, no cure claims, no drug doses. Fish oil mentioned only as "a conversation for your doctor or pharmacist" and "ask before adding fish oil pills"; no supplement or protein powder amounts. Pass.
- No personalised calorie or protein targets; reader routed to /calculator/ (first link at visible word 124). No g/lb or g/kg figures. Pass.
- Kidney disease: told to check with doctor or kidney dietitian before raising protein. Pass.
- Fish allergy note present (FDA nine allergens, ACAAI adult onset, shellfish separate). Pass.
- "When to Talk to Your Doctor" lists red-flag signs only (allergy signs per FDA list, chest pain, low blood sugar signs, dizziness on standing, unplanned weight loss). Pass.
- Sodium stated only as less than 2,300 mg a day; never told to add salt. Pass.
- Only Best Choices species named. Pass.
- Invented personal story (Marcus's mother) removed; no testimonials or quotes. Pass.
- No em-dashes; tags used: a, aside, h2, li, ol, p, strong, table, tbody, td, th, thead, tr, ul (all allowed). Pass.
- Internal guide links: 2, both published. `related` same two. Pass.
- Title 55, meta_description 147, excerpt 146 chars. Pass.
- Fields: site pd, author marcus, topic_id P17, category nutrition, date = publish_date = scheduled_date = 2026-12-22, status ready, published false. Pass.
- `generate_pd_site.validate_post` returns no problems; JSON parses; no "[[" left. Pass.

Result: no hard safety violation in the medicine box. Main corrections: the pollock row used the additive-moisture record (all four cells wrong); haddock protein and its ratio (26 g per 100 kcal was really 22); trout and sardine omega-3 overstated; an invented family anecdote cut; satiety and muscle claims now cited to PubMed-tool papers and narrowed to what the papers found; "among the lowest in mercury" replaced because cod is mid-pack.
