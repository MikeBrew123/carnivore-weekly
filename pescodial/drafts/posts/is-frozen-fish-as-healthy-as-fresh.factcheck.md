# Fact-check and medicine-safety log: is-frozen-fish-as-healthy-as-fresh

Checked 2026-12-31. All sources fetched live that day (curl with a browser user agent, the FDC API with DEMO_KEY, the eCFR versioner API, Internet Archive `id_` captures for bot-blocked pages, pypdf for PDFs).

**Totals (29 markers: 20 VERIFY + 9 VERIFY-URL, plus 26 unmarked claims reviewed = 55 items): 22 verified as written, 26 changed, 7 removed.** (VERIFY markers: 10 verified, 10 changed. VERIFY-URL markers: 7 verified, 1 replaced (counted as changed), 1 removed. Unmarked claims, rows U1 to U26: 5 verified, 15 changed, 6 removed.) Zero "[[" left in the file. Final visible word count: 1,584 (validator count, band 900 to 1,600; the corrected draft first counted 1,737 and was trimmed with no loss of a sourced fact). `/calculator/` at visible word 110.

Fetch notes:
- FDC API (DEMO_KEY), all 200, per 100 g: 171956 "Fish, cod, Atlantic, cooked, dry heat": Na 78 mg, protein 22.83 g, fat 0.86 g, carb 0 g, EPA 0.004 + DHA 0.154 = 0.158 g. 173692 "Fish, salmon, sockeye, cooked, dry heat": Na 92 mg, EPA 0.299 + DHA 0.56 = 0.859 g. 175168 "Fish, salmon, Atlantic, farmed, cooked, dry heat": EPA 0.69 + DHA 1.457 = 2.147 g. 174195 "Fish, fish sticks, frozen, prepared": Na 402 mg, protein 11.01 g, fat 16.23 g, carb 21.66 g. Serving 3 oz = 85 g (factor 0.85).
- FDC branded search (Branded data type, query "sodium tripolyphosphate fillets"): 1578038 COD FILLETS (Beaver Street Fisheries) "COD FILLETS, SODIUM TRIPOLYPHOSPHATE (TO RETAIN MOISTURE)"; 2062025 SALMON FILLETS (Blue Sea Products) "... (TO RETAIN MOISTURE)"; 1887865 SWAI FILLETS (The Fairfield Line) "SWAI FILLETS, WATER, SALT, SODIUM TRIPOLYPHOSPHATE (FOR MOISTURE RETENTION)"; plus 1578042, 2103906, 1941521, 2285236 with the same note. DEMO_KEY then hit OVER_RATE_LIMIT, so the branded records' own sodium values were not pulled and no branded sodium figure is used.
- FDC `food-details/<id>/nutrients` pages answer HTTP 404 to curl with the FoodData Central app shell (JavaScript single-page app); the same happens for 175168, which published PD guides already link in this form. Kept that link form for consistency; the ids are confirmed live through the API.
- USDA FSIS (`www.fsis.usda.gov`) returns 403 to curl. Read Internet Archive captures: Freezing and Food Safety 2026-12-23 (status 200), The Big Thaw 2026-12-30 (status 200). First archive attempt was rate-limited (429) and retried.
- FoodSafety.gov returns 403; Internet Archive capture 2026-12-19 (status 200). Fin fish rows: fridge 1 - 3 days (rowspan over all three rows); freezer: Fatty Fish (bluefish, catfish, mackerel, mullet, salmon, tuna) 2 - 3 months; Lean Fish (cod, flounder, haddock, halibut, sole) 6 - 8 months; Lean Fish (pollock, ocean perch, rockfish, sea trout) 4 - 8 months.
- CDC `www.cdc.gov/food-safety/signs-symptoms/index.html` returns 403; Internet Archive capture 2026-12-02 (status 200, page dated Nov. 24, 2025).
- FDA Bad Bug Book 2nd ed. PDF (`https://www.fda.gov/media/83271/download`, 200, application/pdf), read with pypdf, Scombrotoxin chapter, PDF pages 207 and 208.
- DGA 2025-2030 PDF (200), PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium."
- eCFR 21 CFR 182.1810 (versioner API, 2026-12-01): only "generally recognized as safe when used in accordance with good manufacturing practice". It says nothing about seafood or moisture, so it was dropped as a source.
- No PubMed/DOI links in this guide, so `pubmed_lookup.py` was not needed. No consensus.app links.

## Claim table (VERIFY markers)

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | FSIS: freezing does not destroy nutrients; little change in protein value of meat and fish | CHANGED | Direct quote kept: "The freezing process itself does not destroy nutrients." Protein clause cut: FSIS says "In meat and poultry products, there is little change in nutrient value during freezer storage" and does not name fish | FSIS Freezing and Food Safety | n/a |
| 2 | Salmon, cod, pollock, haddock, tilapia, shrimp all Best Choices | VERIFIED | kept | FDA/EPA Advice About Eating Fish chart, each "Best Choice" | n/a |
| 3 | FDA: cook thawed fish within a day or two | CHANGED | Attributed to USDA: "seafood thawed in the fridge stays safe and good quality for a day or two before cooking"; added FSIS line that previously frozen fish bought at a store can be refrozen if handled properly | FSIS Big Thaw ("seafood, should remain safe and good quality for an additional day or two before cooking"); FSIS Freezing ("If you purchase previously frozen meat, poultry or fish at a retail store, you can refreeze if it has been handled properly") | n/a |
| 4 | FDA frozen buying checks | VERIFIED | kept; "tears or crushed corners" to "tears, openings or crushed edges", "inside the package" to "on the package" to match FDA ("open, torn, or crushed on the edges"; "packages with signs of frost or ice crystals") | FDA Selecting and Serving Seafood | n/a |
| 5 | Salt solution or phosphate added to hold water; "salt, brine or sodium tripolyphosphate" | CHANGED | "several frozen fillets, cod and salmon among them, list sodium tripolyphosphate on the label, marked 'to retain moisture,' and some also list water and salt"; "brine" cut (not seen); eCFR source replaced with the FDC branded records | FDC branded 1578038, 2062025, 1887865 | n/a |
| 6 | FDA 5% DV low, 20% high; DV 2,300 mg | VERIFIED | "Daily Value set at less than 2,300 mg" (FDA wording) | FDA Sodium in Your Diet | n/a |
| 7 | Plain cod about 65 mg per 3 oz | CHANGED | about 66 mg; row "Plain Atlantic cod fillet" | 171956: 78 mg | 78 x 0.85 = 66.3 |
| 8 | Plain wild salmon about 80 mg | CHANGED | about 78 mg; row "Plain sockeye salmon fillet" | 173692: 92 mg | 92 x 0.85 = 78.2 |
| 9 | Breaded fish sticks or fillets about 400 to 500 mg | CHANGED | about 340 mg; row "Fish sticks, frozen, heated" (the only USDA record used) | 174195: 402 mg | 402 x 0.85 = 341.7 |
| 10 | Under 2,300 mg a day | VERIFIED | "people 14 and older should get less than 2,300 mg" (DGA wording) | DGA.pdf p6 | n/a |
| 11 | Three safe thaw methods; never the counter | VERIFIED | kept; attribution "USDA and the FDA give three safe ways to thaw" | FSIS Big Thaw: "There are three safe ways to thaw food: in the refrigerator, in cold water, and in the microwave"; "should never be thawed on the counter"; FDA page gives the same three | n/a |
| 12 | Change cold water every 30 minutes | VERIFIED | kept | FSIS Big Thaw | n/a |
| 13 | Cooking from frozen takes about 50% longer | CHANGED | "USDA says it's safe to cook food from the frozen state; it just takes longer, so plan extra time." 50% cut: FSIS gives it for "fully thawed or fresh meat and poultry" (and "one and a half times" for meat, poultry or casseroles), never for fish | FSIS Big Thaw; FSIS Freezing | n/a |
| 14 | 145°F; flesh opaque and separates with a fork | CHANGED | 145°F kept; "Without a thermometer, the FDA's test is that the flesh separates easily with a fork." "Opaque" cut: the live FDA page reads "The flesh is clear and separates easily with a fork" | FDA Selecting and Serving Seafood | n/a |
| 15 | 0°F always safe; only quality suffers | VERIFIED | kept | FSIS: "Food stored constantly at 0 °F will always be safe. Only the quality suffers" | n/a |
| 16 | Lean fish (cod, pollock, haddock) 6 to 8 months; fatty (salmon, trout) 2 to 3 months, oils turn stale | CHANGED | cod and haddock 6 to 8 months; pollock 4 to 8 months; fatty fish "salmon, mackerel and tuna" 2 to 3 months; trout cut (chart lists only sea trout, as lean); "oils turn stale" reason cut (not on chart) | FoodSafety.gov chart | n/a |
| 17 | Fish a major allergen, must be declared | VERIFIED | kept | FDA Food Allergies: FALCPA lists fish; allergen "must be declared at least once on the food label" in the ingredient list or a "contains" statement | n/a |
| 18 | Scombrotoxin: flushing, rash, headache, mouth tingling, peppery taste; fish warmed before frozen or cooked | CHANGED | "Within minutes to a few hours of eating fish such as tuna, sardines or mackerel, you get tingling or burning in the mouth, a rash or hives, a headache, dizziness or a racing heart ... from fish that wasn't kept cold before it was processed or cooked. Freezing and cooking don't destroy it." "Peppery taste" cut (not in Bad Bug Book); "tell them what you ate and when" matches FDA | Bad Bug Book pp. 207 to 208 | n/a |
| 19 | Severe food poisoning signs | VERIFIED | kept; "a dry mouth" added from the same list | CDC signs and symptoms (archive) | n/a |
| 20 | Diarrhea more than 3 days | VERIFIED | kept | CDC | n/a |

## Unmarked claims reviewed

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| U1 | "Freezing doesn't strip out the protein or the omega-3s" (flagged for scrutiny) | CHANGED | "USDA says the freezing process itself doesn't destroy nutrients." No source fetched says omega-3s are unchanged by frozen storage, and the chart's shorter window for fatty fish is for quality, so no omega-3 retention claim is made | FSIS Freezing | n/a |
| U2 | "A lot of the 'fresh' fish ... was frozen at some point" | CHANGED | "some of the 'fresh' fish at the counter has already been frozen" | FDA page describes fish "sold as 'Previously Frozen'" | n/a |
| U3 | Fatty fish list "salmon, sardines, trout and Atlantic mackerel" | CHANGED | "salmon, sardines, herring and Atlantic mackerel ... the ones the American Heart Association names as high in omega-3s"; added USDA figures | AHA fish page (anchovies, herring, mackerel, salmon, sardines ...); FDC 175168, 173692, 171956 | 2.147 x 0.85 = 1.82; 0.859 x 0.85 = 0.73; 0.158 x 0.85 = 0.13 |
| U4 | Cod not a meaningful omega-3 source | VERIFIED | kept | FDC 171956 vs 175168 | 0.13 g vs 1.8 g per 3 oz |
| U5 | "Mercury doesn't change with freezing ... depends on the species, not the temperature" | CHANGED | "The FDA and EPA mercury advice also goes by the kind of fish, not by whether it was frozen" (their chart is by species and lists e.g. "Tuna, albacore ... fresh/frozen" as one entry) | FDA/EPA Advice | n/a |
| U6 | Quickly frozen fish "locked in at the quality it had" | CHANGED | "food frozen at peak quality comes out of the freezer tasting better than food frozen near the end of its useful life" (the old line contradicted the later "quality slowly drops") | FSIS Freezing | n/a |
| U7 | Fresh fish "may have spent days in transport" | REMOVED | replaced with "the FoodSafety.gov storage chart gives fresh fin fish 1 to 3 days in the fridge" | FoodSafety.gov | n/a |
| U8 | "Many counters" sell previously frozen; "paying fresh prices" for used-up fridge life | CHANGED | "Some counters ..."; price clause cut | FDA page | n/a |
| U9 | Breaded products carry "added salt, refined flour, oil and sugar" | CHANGED | "added salt, flour and oil"; sugar cut; added "per 3 ounces, about 18 grams of carbohydrate and 14 grams of fat, against no carbohydrate and under 1 gram of fat in plain cooked cod" | FDC 174195, 171956 | 21.66 x 0.85 = 18.4; 16.23 x 0.85 = 13.8; 0.86 x 0.85 = 0.73 |
| U10 | "You pay fish prices for water" | CHANGED | "part of what you pay for per pound may be water" (labels say the phosphate is there to retain moisture; one lists water) | FDC branded | n/a |
| U11 | Table: "Brands vary a lot"; fish-stick ingredients "Fish, flour, oil, salt, starches, seasonings"; "Breaded fish sticks or fillets" | CHANGED | "These are USDA averages; trust your own label"; cell now "Fish plus a coating; read the full list" (no ingredient source for the SR Legacy record); row limited to fish sticks | FDC 174195 | n/a |
| U12 | Breaded serving uses "around a fifth" of 2,300 | CHANGED | plain fillet "about 3%"; fish sticks "about 15%" | above | 66.3/2300 = 2.9%; 341.7/2300 = 14.9% |
| U13 | Fridge thawing "easiest and gentlest" | CHANGED | "USDA calls this the best way"; "night before" kept (FDA "in the refrigerator overnight") | FSIS Big Thaw: "it's best to plan ahead and thaw in the refrigerator" | n/a |
| U14 | Microwave: cook right away, edges may start to cook | VERIFIED | kept; added FDA "stop while the fish is still icy but bendable" (FDA: "icy but pliable") | FSIS Big Thaw; FDA | n/a |
| U15 | "Cook many plain fillets straight from frozen" | CHANGED | "You can also cook straight from frozen" (FSIS: "it is safe to cook foods from the frozen state") | FSIS | n/a |
| U16 | "A cheap instant-read thermometer" | REMOVED | price word and line cut in the word-count trim | n/a | n/a |
| U17 | Fatty fish oils "turn stale-tasting sooner" | REMOVED | no source fetched | n/a | n/a |
| U18 | "I write the date on every bag ... my chest freezer" | REMOVED | personal anecdote cut (first as general advice, then in the word trim) | n/a | n/a |
| U19 | Frozen is "Often, yes" cheaper | REMOVED | no primary price source; now "It depends on the store and the week, so I won't quote prices" | n/a | n/a |
| U20 | "You aren't paying fresh prices for fish that was previously frozen" | REMOVED | unsupported price claim | n/a | n/a |
| U21 | "Very little waste" | CHANGED | "fresh fish has a few days in the fridge, frozen fillets have months, and you thaw only what you need" | FoodSafety.gov chart | n/a |
| U22 | Breaded products "often contain wheat, milk or egg" | CHANGED | "can contain other major allergens, such as wheat, milk or egg"; read "the ingredient list and the 'Contains' line" (the two places FDA says allergens are declared) | FDA Food Allergies | n/a |
| U23 | Allergy red flags; swelling throat or trouble breathing is an emergency, call 911 | VERIFIED | kept | FDA symptom list (hives, face/tongue/lip swelling, vomiting, swelling of the throat, difficulty breathing) and anaphylaxis "life-threatening ... Seek medical attention" | n/a |
| U24 | Plain frozen fillets "one of the simplest, most affordable ways" | CHANGED | "most affordable" cut | n/a | n/a |
| U25 | 3 oz the AHA fish serving | VERIFIED | kept | AHA: "A serving is 3 ounces cooked" | n/a |
| U26 | "Twice a week or more" | VERIFIED | kept | AHA: "eating 2 servings of fish (particularly fatty fish) per week" | n/a |

## VERIFY-URL markers (9)

| URL in draft | Result | Action |
|---|---|---|
| https://www.fsis.usda.gov/.../freezing-and-food-safety | 403 to curl; Internet Archive capture 2026-12-23 status 200 | VERIFIED |
| https://www.fsis.usda.gov/.../big-thaw-safe-defrosting-methods | 403 to curl; Internet Archive capture 2026-12-30 status 200 | VERIFIED |
| https://www.fda.gov/food/buy-store-serve-safe-food/selecting-and-serving-fresh-and-frozen-seafood-safely | 200 | VERIFIED |
| https://www.foodsafety.gov/food-safety-charts/cold-food-storage-charts | 403 to curl; Internet Archive capture 2026-12-19 status 200 | VERIFIED |
| https://fdc.nal.usda.gov/ (generic) | 200 | REPLACED with food-details pages 171956, 173692, 175168, 174195 and branded 1578038, 2062025, 1887865 |
| https://www.ecfr.gov/.../section-182.1810 | 200 | REMOVED (does not support the moisture claim) |
| https://www.fda.gov/food/buy-store-serve-safe-food/food-allergies-what-you-need-know | 200 | VERIFIED |
| https://www.fda.gov/food/foodborne-pathogens/bad-bug-book-second-edition | 200 (PDF /media/83271/download 200) | VERIFIED |
| https://www.cdc.gov/food-safety/signs-symptoms/index.html | 403 to curl; Internet Archive capture 2026-12-02 status 200 | VERIFIED; link text "CDC: Signs and Symptoms of Food Poisoning" |

Unmarked Sources (fetched): FDA/EPA Advice About Eating Fish 200; FDA Sodium in Your Diet 200; DGA.pdf 200; AHA Fish and Omega-3 Fatty Acids 200. FDC food-details deep links: app shell with HTTP 404 status to curl (see fetch notes), ids live via API.

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood-pressure medicine, diabetes medicine, blood thinners such as warfarin, and statins; sends the reader to her doctor or pharmacist before changing anything. Pass.
- Required safety sentence word for word, once, inside the box only; no paraphrase elsewhere, no doctor caveat after individual recommendations. Pass.
- No start/stop/change instruction (the box says not to change medicine because of food); no diagnosis, cure claim, drug dose (the Bad Bug Book's antihistamine treatment was deliberately not carried over) or supplement amount. Omega-3 figures are food amounts per 3 oz of fish from USDA, not supplement doses. Pass.
- Sodium: DGA under 2,300 mg; never says add salt. Pass.
- "When to Talk to Your Doctor" lists red-flag signs only: allergic reaction (911 for throat swelling or trouble breathing), scombrotoxin signs, severe food poisoning signs, diarrhea over 3 days. Pass.
- Species named: salmon, sardines, herring, Atlantic mackerel, cod, pollock, haddock, tilapia, shrimp, all FDA/EPA Best Choices. Swai is not named in the body (it is not in the FDA chart); its USDA label record is cited only as a source for water and salt on a fillet label. "Tuna" appears only in the storage-chart category and the scombrotoxin warning, not as a recommendation. No Choices to Avoid species. Pass.
- Fish allergy note present. Raw fish not discussed. Pregnancy not discussed beyond the safety line. Pass.
- No invented stats, studies, quotes, prices or personal history (freezer anecdote cut). Pass.
- No em-dashes; allowed tags only. Pass.
- Internal links: /calculator/ at visible word 110; 2 guide links, is-cod-healthy (published 2026-12-18) and pescatarian-dinner-ideas (published 2026-12-04); `related` lists the same two. Pass.
- Title 59 chars, meta_description 156 chars (changed "and which costs less" to "and how to compare cost", since the guide no longer claims frozen is cheaper), excerpt 159 chars. Pass.
- Fields: site pd, author sarah, topic_id P20, category health, date = publish_date = scheduled_date = 2027-01-01, status ready, published false. Pass.
- `generate_pd_site.validate_post` (run against the real data/blog_posts.json read-only, with this draft added to the slug map) returns no problems; JSON parses with `python3 -m json.tool`; no "[[" left. data/blog_posts.json not modified. Pass.

Result: no hard medicine-safety violation in the draft. Corrections that matter to readers: breaded fish sodium overstated (400 to 500 mg to about 340 mg, about 15% of the day rather than a fifth); the "50% longer" cooking time and "little change in protein value" were USDA statements about meat and poultry, not fish, and are no longer applied to fish; pollock's freezer window is 4 to 8 months, not 6 to 8; trout is not on the chart's fatty-fish row; the "freezing keeps the omega-3s" claim had no source and is replaced by FSIS's general nutrient statement plus USDA omega-3 figures by species; all cost claims without a price source were removed.
