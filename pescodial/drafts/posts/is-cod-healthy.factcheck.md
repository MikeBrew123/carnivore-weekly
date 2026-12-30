# Fact-check and medicine-safety log: is-cod-healthy

Checked 2026-12-12. All sources fetched live that day (curl, the official FDC SR Legacy CSV download, Internet Archive captures for the NIH ODS pages that block bots).

**Totals (20 markers: 14 VERIFY + 6 VERIFY-URL; the table marker covers 15 cells, split into rows below; plus unmarked claims = 34 claim rows + 6 URL checks): 15 verified as written, 22 changed, 3 removed.** (Claim rows: 11 verified, 20 changed, 3 removed. URL markers: 4 verified, 2 replaced.) Zero "[[" left in the file. Final visible word count: 1,518 (validator count, band 900 to 1,600).

Fetch notes:
- FDC API with DEMO_KEY returned 429 (rate limit) all day. Every number comes from the official SR Legacy CSV (`https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip`, 200); all six cited ids exist in it with the descriptions below. Same source and method as the 2026-11-28 dinner-ideas log.
- Per-serving figure = per-100 g value x 85 / 100 (3 oz = 85 g). Omega-3 = EPA (20:5 n-3) + DHA (22:6 n-3).
- Cooked dry heat records used where they exist. Alaska pollock uses 173726 "Fish, pollock, Alaska, cooked": the only dry-heat Alaska record (173681) is the "may contain additives to retain moisture" version (419 mg sodium/100 g), which matches the draft's pollock row (20 g, 95 kcal, 0.4 g) but is not plain fish.
- Dietary Guidelines 2025-2030: `https://www.realfood.gov/documents/DGA.pdf` 200, PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium." Replaced the dietaryguidelines.gov homepage link.
- ods.od.nih.gov returns 403 to curl. Read from Internet Archive captures of the same URLs: Vitamin B12 consumer 2026-11-18, Omega-3 consumer 2026-11-15.
- No PubMed/DOI source needed; none linked. No consensus.app links.

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | AHA serving 3 oz cooked, "deck of cards" (marker) | CHANGED | "3 ounces cooked, or about three quarters of a cup of flaked fish", attributed to AHA. Deck of cards is not on the AHA page | AHA (200): "A serving is 3 ounces cooked, or about ¾ cup, of flaked fish" | n/a |
| 2 | Cod 19 g protein | VERIFIED | about 19 g | FDC 171956, 22.83 g/100 g | 22.83 x 0.85 = 19.4 |
| 3 | Cod about 90 kcal | VERIFIED | about 90 | 171956, 105 kcal | 105 x 0.85 = 89 |
| 4 | Cod omega-3 0.15 g | CHANGED | about 0.13 g | 171956, EPA 0.004 + DHA 0.154 = 0.158 | 0.158 x 0.85 = 0.13 |
| 5 | Tilapia 22 g, 110 kcal, 0.1 g | VERIFIED (3 cells) | unchanged | FDC 175177, 26.15 g, 128 kcal, EPA 0.005 + DHA 0.13 | 22.2; 109; 0.115 |
| 6 | Pollock 20 g, 95 kcal, 0.4 g | CHANGED (3 cells) | about 17 g, about 75, about 0.3 g | FDC 173726, 19.42 g, 86.6 kcal, EPA 0.1046 + DHA 0.2276 = 0.332 | 16.5; 73.6; 0.28 |
| 7 | Haddock 20 g protein | CHANGED | about 17 g | FDC 174198, 19.99 g | 17.0 |
| 8 | Haddock 75 kcal | VERIFIED | about 75 | 174198, 90 kcal | 76.5 |
| 9 | Haddock omega-3 0.2 g | CHANGED | about 0.1 g | 174198, EPA 0.051 + DHA 0.109 = 0.16 | 0.136 |
| 10 | Farmed salmon 22 g protein | CHANGED | about 19 g | FDC 175168, 22.1 g | 18.8 |
| 11 | Salmon 175 kcal, 1.8 g omega-3 | VERIFIED | unchanged | 175168, 206 kcal; EPA 0.69 + DHA 1.457 = 2.147 | 175; 1.83 |
| 12 | Table marker paragraph | CHANGED | Replaced with a one-line note that numbers are USDA, rounded, plain cooked fish, omega-3 = EPA + DHA | FDC | n/a |
| 13 | "nearly the same protein as salmon for roughly half the calories" | CHANGED | "the same protein" (cod 19.4 g vs salmon 18.8 g); half the calories verified | 171956, 175168 | 89 / 175 = 0.51 |
| 14 | "something like ten times the omega-3" | CHANGED | "more than ten times" | same | 1.83 / 0.13 = 13.6 |
| 15 | B12 and selenium "matter more as we get older" (marker) | CHANGED | Selenium no longer claimed to matter more with age (unsourced). Now "about 0.9 mcg of B12, over a third of the 2.4 mcg adults need each day, and the NIH notes that many older adults have trouble absorbing the B12 in food" | 171956 B12 1.05 mcg/100 g; ODS B12 archive: "Adults 2.4 mcg", "Many older adults don't have enough hydrochloric acid in their stomach to absorb the vitamin B12 naturally present in food" | 1.05 x 0.85 = 0.89; 0.89 / 2.4 = 37% |
| 16 | "about as efficient as food gets" | CHANGED | "among the leanest protein foods you can buy" (opinion softened) | n/a | n/a |
| 17 | AHA 2 servings a week, emphasis on fatty fish (marker) | CHANGED | "recommends 2 servings of fish a week, particularly fatty fish like salmon, sardines, herring and mackerel" (AHA's own list; trout is not on it) | AHA: "recommends eating 2 servings of fish (particularly fatty fish) per week ... anchovies, herring, mackerel, salmon, sardines" | n/a |
| 18 | White fish and shrimp not meaningful omega-3 sources | VERIFIED | kept (PD house claim, matches table) | FDC above | n/a |
| 19 | Tilapia among lowest mercury (marker) | VERIFIED, sharpened | "about 0.013 parts per million on average" | FDA Mercury Levels 1990-2012 (200): tilapia mean 0.013; only scallop, clam, shrimp, oyster lower | n/a |
| 20 | Most US tilapia farmed and imported (marker) | REMOVED | No primary source fetched | n/a | n/a |
| 21 | Stores required to show country of origin for fish (marker) | CHANGED | "plain fresh and frozen fish ... the country it came from and whether it was farm-raised or wild-caught. Breaded and other processed fish are left out." | USDA AMS COOL (200): covers "Wild caught and farm raised fish and shellfish", "method of production, for fish and shellfish"; does not extend to "Processed foods" | n/a |
| 22 | Cod, tilapia, pollock, haddock all Best Choices (marker) | VERIFIED | kept; added "Of the four, cod runs the highest, about 0.11 ppm against about 0.03 for pollock" | FDA Advice (200): all four "Best Choice"; FDA mercury table: cod 0.111, haddock 0.055, pollock 0.031, tilapia 0.013 | n/a |
| 23 | FDA/EPA 2 to 3 servings a week for adults (marker) | CHANGED | The chart is written for pregnancy, breastfeeding and children; "For them, it says 2 to 3 servings a week from the Best Choices list. It doesn't set a weekly number for everyone else" | FDA Advice: "This advice can help those who might become or are pregnant or breastfeeding as well as parents and caregivers who are feeding children"; "Eat 2 to 3 servings a week from the 'Best Choices' list" | n/a |
| 24 | "Plenty of people eat white fish more often... cod is one of the safer fish to eat often" | REMOVED | Cod has the highest mercury of the four; claim not supported | FDA mercury table | n/a |
| 25 | "Many women over 50 land between one and two servings at a meal" | REMOVED | Now "The protein target the calculator gives you decides whether that's one serving at a meal or a bit more" | n/a | n/a |
| 26 | "Deep frying and batter add most of the calories" | CHANGED | "USDA lists 3 ounces of frozen fish sticks at about 235 calories and 9 g of protein, against about 90 calories and 19 g of protein for plain cooked cod" | FDC 174195: 277 kcal, 11.01 g protein; 171956 | 235.5; 9.4 |
| 27 | Breaded fish "a lot of added sodium" | CHANGED, quantified | "about 340 mg of sodium, against about 65 mg for plain cooked cod" | 174195 402 mg; 171956 78 mg | 342; 66 |
| 28 | Under 2,300 mg sodium a day (marker) | VERIFIED | "less than 2,300 mg of sodium a day" (DGA wording) | DGA.pdf p6 | n/a |
| 29 | Frozen fillets "usually cheaper", "keep for months", "budget move" | CHANGED | Price and shelf-life claims cut (no source); kept thaw overnight in fridge | FDA Selecting and Serving Seafood (200): "Thaw frozen seafood gradually by placing it in the refrigerator overnight" | n/a |
| 30 | Med box: warfarin "your doctor tracks how steady your diet is" | CHANGED | "ask before you add fish oil pills, since the NIH notes high doses can raise the risk of bleeding with blood thinners" (fish is not a vitamin K food; no dose given) | ODS Omega-3 consumer archive: "high doses of omega-3s may cause bleeding problems when taken with warfarin (Coumadin) or other anticoagulant medicines" | n/a |
| 31 | Fish a major US label allergen (marker) | VERIFIED | "one of the nine major food allergens the FDA requires on US labels" | FDA Food Allergies (200): "milk, eggs, fish, Crustacean shellfish, tree nuts, peanuts, wheat, soybeans, and sesame" | n/a |
| 32 | Fish allergy can start in adulthood (marker) | VERIFIED | kept | ACAAI (200): "an allergy to fish may not become apparent until adulthood" | n/a |
| 33 | Finned-fish cross-reactivity, shellfish separate (marker) | CHANGED | "Doctors usually advise people allergic to one finned fish to avoid all of them, while shellfish is a separate allergy" | ACAAI: "Doctors typically advise people who are allergic to one type of finned fish to avoid all types"; "there appears to be no relationship between fish and shellfish allergies" | n/a |
| 34 | Scombroid red flag, "fish that wasn't kept cold" (marker) | CHANGED | Scombroid explanation dropped (it is tied to tuna, mackerel and similar, not white fish; no source fetched). Red flags now follow the FDA allergy symptom list: face/lip/tongue/throat swelling, trouble breathing, coughing or wheezing; hives, dizziness, lightheadedness or fainting; tingling or itchy mouth, flushed skin, vomiting or stomach cramps | FDA Food Allergies symptom list | n/a |

VERIFY-URL markers (6): FDA advice, FDA mercury, AHA and ODS B12 verified; DGA homepage and the 404 FDA allergies URL replaced. See the URL table below.

## Source URL check

| URL | Result |
|---|---|
| https://fdc.nal.usda.gov/food-details/{171956, 175177, 173726, 174198, 175168, 174195}/nutrients | JavaScript app: curl gets the shell with 404, record renders in a browser (same link form as published PD guides). API 429 (DEMO_KEY rate limit); all six ids confirmed in the official SR Legacy CSV |
| https://www.fda.gov/food/consumers/advice-about-eating-fish | 200 |
| https://www.fda.gov/food/environmental-contaminants-food/mercury-levels-commercial-fish-and-shellfish-1990-2012 | 200 |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/fish-and-omega-3-fatty-acids | 200 |
| https://www.realfood.gov/documents/DGA.pdf | 200 (replaces https://www.dietaryguidelines.gov/ homepage) |
| https://ods.od.nih.gov/factsheets/VitaminB12-Consumer/ | 403 anti-bot; archive 2026-11-18 confirms |
| https://ods.od.nih.gov/factsheets/Omega3FattyAcids-Consumer/ | 403 anti-bot; archive 2026-11-15 confirms (added) |
| https://www.fda.gov/food/nutrition-food-labeling-and-critical-foods/food-allergies | 200 (replaces .../food-allergies-what-you-need-know, which is 404) |
| https://acaai.org/allergies/allergic-conditions/food/fish/ | 200 (added) |
| https://www.ams.usda.gov/rules-regulations/cool | 200 (added) |
| https://www.fda.gov/food/buy-store-serve-safe-food/selecting-and-serving-fresh-and-frozen-seafood-safely | 200 (used for thaw line; not listed in Sources, ordinary handling advice) |

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood-pressure medicine, blood thinners such as warfarin, diabetes medicine and statins in plain words; sends reader to "your doctor or pharmacist before you change anything". Pass.
- Required safety sentence word for word, once, inside the box only. Pass.
- No per-point doctor caveats outside the box. "Doctor" elsewhere only in the "When to Talk to Your Doctor" h2 section and the allergy line quoting ACAAI. Pass.
- Fish oil mentioned only as "ask before you add fish oil pills"; no mg, IU or gram amounts of any supplement. No start/stop/change-medicine advice, no diagnosis, no cure. Pass.
- Only Best Choices fish named (cod, tilapia, pollock, haddock, salmon, sardines, trout, herring, Atlantic mackerel, shrimp). None of the Choices to Avoid. Pass.
- "When to Talk to Your Doctor" lists red-flag allergy signs (FDA list) plus a routine-appointment line. Pass.
- No cholesterol section, no recipes, no invented history, clients, quotes or studies. Pass.
- No em-dashes; allowed tags only. Pass.
- /calculator/ at visible word 93. Internal guide links: 2 (fish-high-in-omega-3 published 2026-10-23, low-mercury-fish published 2026-11-03). `related` same two. Pass.
- Title 52, meta_description 151 (trimmed "how to fit white fish into" to "how white fish fits"; was 159), excerpt 146 chars. Pass.
- Fields: site pd, author marcus, topic_id P16, category nutrition, date = publish_date = scheduled_date = 2026-12-18, status ready, published false. Pass.
- `generate_pd_site.validate_post` returns no problems; JSON parses; no "[[" left. Pass.

Result: no hard safety violation in the draft. Main corrections: four wrong table cells for pollock (additive record), haddock and salmon protein; cod omega-3; the FDA 2-to-3-servings line was misattributed to all adults; unsourced tilapia import and price claims cut; warfarin line now gives the real reason (fish oil and bleeding).
