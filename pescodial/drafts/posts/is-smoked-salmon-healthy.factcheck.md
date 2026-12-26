# Fact-check and medicine-safety log: is-smoked-salmon-healthy

Checked 2026-12-26. All sources fetched live that day (curl with a browser user agent, the FDC API with DEMO_KEY, the eCFR versioner API, PubMed E-utilities for reading abstracts, `scripts/pubmed_lookup.py` for the DOI links, Internet Archive for bot-blocked pages).

**Totals (32 markers: 25 VERIFY + 7 VERIFY-URL, plus 18 unmarked claims reviewed = 50 items): 14 verified as written, 25 changed, 11 removed.** (VERIFY markers: 11 verified, 14 changed. VERIFY-URL markers: 3 verified, 4 replaced, counted as changed. Unmarked claims, rows 26 to 43: 7 changed, 11 removed.) Zero "[[" left in the file. Final visible word count: 1,548 (validator count, band 900 to 1,600). `/calculator/` at visible word 124.

Fetch notes:
- FDC API (DEMO_KEY) answered 200 for all four ids and confirmed the descriptions: 173687 "Fish, salmon, chinook, smoked" (SR Legacy); 171985 "Fish, salmon, chinook, smoked, (lox), regular" (SR Legacy); 175168 "Fish, salmon, Atlantic, farmed, cooked, dry heat"; 173692 "Fish, salmon, sockeye, cooked, dry heat". Note: 171985 is identical to 173687 in every nutrient checked except sodium.
- Per-100 g sodium: 173687 672 mg; 171985 2,000 mg; 175168 61 mg; 173692 92 mg. Energy 173687 117 kcal, protein 18.28 g, EPA 0.183 + DHA 0.267 = 0.450 g. 175168 EPA 0.69 + DHA 1.457 = 2.147 g.
- Serving weights: 2 oz = 56.7 g (factor 0.567), 3 oz = 85 g (factor 0.85), 1 oz = 28.35 g.
- 21 CFR 101.12 (eCFR versioner API, 2026-12-01): RACC for "Smoked or pickled fish, shellfish, or game meat" is 55 g, label statement "2 oz (56 g/visual unit of measure)" for bulk product. Fresh fish RACC 85 g cooked.
- 21 CFR 123.3(s): smoked fishery products are made by "(1) Treating fish with salt (sodium chloride), and (2) Subjecting it to the direct action of smoke".
- DGA 2025-2030 PDF (`https://www.realfood.gov/documents/DGA.pdf`, 200), PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium."
- FDA older-adults booklet (`https://www.fda.gov/media/83744/download`, 200, July 2020) read with pypdf: "Higher Risk ... Refrigerated smoked fish"; lower risk "Canned fish and seafood", "Fully cooked fish or seafood", chart "Casseroles 165°F".
- CDC `www.cdc.gov` returns 403 (Akamai) to curl; read the Internet Archive capture of `/listeria/signs-symptoms/index.html` dated 2026-12-20, status 200.
- Papers: Sacks 2001 (PMID 11136953) and Vollmer 2001 (PMID 11747380) found with `pubmed_lookup.py search`; DOI links are the ones the tool returned. Abstracts read via efetch. The AHA salt-sensitivity statement (Elijovich 2016, PMID 27443572) has no abstract on PubMed and its full text is bot-blocked, so it was not used.

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | 2 oz (56 g) common labelled serving (marker) | CHANGED | "The FDA's standard label serving for smoked fish is 2 ounces (56 g)"; "about four thin slices" cut (no source) | 21 CFR 101.12 RACC 55 g, "2 oz (56 g)" | n/a |
| 2 | 3 oz the usual fish serving, AHA (marker) | VERIFIED | "3 ounces cooked, the fish serving the American Heart Association uses" | AHA fish page: "A serving is 3 ounces cooked" | n/a |
| 3 | Farmed Atlantic 2 oz, about 35 mg (marker) | VERIFIED | about 35 mg | 175168: 61 mg | 61 x 0.567 = 34.6 |
| 4 | Farmed Atlantic 3 oz, about 50 mg (marker) | CHANGED | about 52 mg | 175168 | 61 x 0.85 = 51.9 |
| 5 | Sockeye 2 oz, about 60 mg (marker) | CHANGED | about 52 mg | 173692: 92 mg | 92 x 0.567 = 52.2 |
| 6 | Sockeye 3 oz, about 90 mg (marker) | CHANGED | about 78 mg | 173692 | 92 x 0.85 = 78.2 |
| 7 | Smoked chinook 2 oz, about 380 mg (marker) | VERIFIED | about 380 mg | 173687: 672 mg | 672 x 0.567 = 381 |
| 8 | Smoked chinook 3 oz, about 570 mg (marker) | VERIFIED | about 570 mg | 173687 | 672 x 0.85 = 571 |
| 9 | Lox 2 oz, about 1,130 mg (marker) | VERIFIED | about 1,130 mg | 171985: 2,000 mg | 2000 x 0.567 = 1,134 |
| 10 | Lox 3 oz, about 1,700 mg (marker) | VERIFIED | about 1,700 mg; row label "Lox (salt-cured)" shortened to "Lox" | 171985 | 2000 x 0.85 = 1,700 |
| 11 | Smoked "six to ten times" fresh (marker) | CHANGED | "roughly seven to eleven times" | 173687 vs 173692 / 175168 | 672/92 = 7.3; 672/61 = 11.0 |
| 12 | Lox "closer to twenty times" (marker) | CHANGED | "roughly 22 to 33 times" | 171985 vs 173692 / 175168 | 2000/92 = 21.7; 2000/61 = 32.8 |
| 13 | DGA under 2,300 mg a day (marker) | VERIFIED | "people 14 and older should get less than 2,300 mg" (DGA wording) | DGA.pdf p6 | n/a |
| 14 | AHA 1,500 mg ideal, "especially people with high blood pressure" (marker) | CHANGED | "no more than 2,300 mg, with an optimal goal of no more than 1,500 mg a day for most adults"; high-BP clause cut (not on the current page) | AHA sodium page | n/a |
| 15 | 2 oz smoked = about a sixth of 2,300 (marker) | VERIFIED | kept; added "about a quarter of 1,500 mg" | above | 381/2300 = 16.6%; 381/1500 = 25.4% |
| 16 | 2 oz lox = about half (marker) | VERIFIED | kept | above | 1134/2300 = 49.3% |
| 17 | Salt sensitivity more common with age (marker; flagged weak) | CHANGED | "In a follow-up analysis of that same trial, cutting sodium lowered blood pressure more in people over 45 than in younger adults. The FDA also notes that blood pressure generally rises as we get older." Broad "salt sensitivity" claim not stated | Vollmer 2001: lower sodium cut BP 7.0/3.8 mm Hg in those over 45 vs 3.7/1.5 in 45 or younger (nonhypertensive, control diet); FDA Sodium page: "blood pressure generally rises as you get older" | n/a |
| 18 | 1 to 2 oz portion; "two to four slices" (marker) | CHANGED | slices cut; added "about 190 to 380 mg of sodium from smoked chinook" | 173687 | 672 x 0.2835 = 190.5; 381 |
| 19 | FDA 5% DV low, 20% DV high (marker) | VERIFIED | kept; added "Daily Value set at less than 2,300 mg" | FDA Sodium in Your Diet | n/a |
| 20 | 2 oz smoked chinook about 65 kcal (marker) | CHANGED | about 66 calories | 173687: 117 kcal | 117 x 0.567 = 66.3 |
| 21 | 2 oz smoked chinook about 10 g protein (marker) | VERIFIED | about 10 grams | 173687: 18.28 g | 18.28 x 0.567 = 10.4 |
| 22 | 65+ higher listeria risk, FDA and CDC (marker; flagged weak) | CHANGED, kept | "The FDA names adults over 65, people with weakened immune systems, and pregnant women as high-risk groups" | FDA Listeria page: "Pregnant women and their unborn or newborn baby, adults over the age of 65, and those with weakened immune systems, are all considered to be high-risk groups" | n/a |
| 23 | FDA: smoked seafood safer for high-risk people cooked in a casserole to 165°F (marker; flagged weak) | CHANGED | "The FDA's food safety booklet for older adults lists refrigerated smoked fish as a higher-risk food. Its lower-risk choices include fully cooked fish and canned fish, and its cooking chart puts casseroles at 165°F." No FDA sentence pairing smoked seafood with 165°F was found, so the two facts are stated separately | FDA booklet 83744 | n/a |
| 24 | Listeriosis symptoms days to weeks after (marker) | CHANGED | "The CDC says the serious form usually starts within 2 weeks of eating contaminated food" | CDC signs-symptoms: "Symptoms of invasive illness usually start within 2 weeks"; symptoms list fever, muscle aches, stiff neck, confusion; FDA lists diarrhea for the mild form | n/a |
| 25 | 180/120 or higher with symptoms, call 911 (marker) | CHANGED | "higher than 180/120, stays that high when you retake it after a minute", symptom list kept | AHA When to Call 911: "If your blood pressure is higher than 180/120: Wait at least 1 minute. Take your blood pressure again", then chest pain, shortness of breath, back pain, numbness, weakness, change in vision, difficulty speaking | n/a |
| 26 | Opening "A lot of you tell me..." | CHANGED | "If you love smoked salmon and your blood pressure has crept up, you may be wondering..." (no reader testimony implied) | n/a | n/a |
| 27 | Cure "pulls out water, firms the flesh, helps keep it safe" | REMOVED | replaced with the FDA definition (salt treatment, then smoke) | 21 CFR 123.3(s) | n/a |
| 28 | "Nearly all of the sodium comes from that cure" | CHANGED | "most of the sodium" | 173687 672 mg vs cooked fresh 61 to 92 mg | (672-92)/672 = 86% |
| 29 | Cold-smoked at low temp; hot-smoked "hot enough to cook it through" | REMOVED | process temperatures cut; texture descriptions kept | no primary source fetched | n/a |
| 30 | Lox "salt-cured and not smoked at all" | REMOVED | USDA's lox record is named "smoked, (lox)"; replaced with "Lox is the saltiest style in USDA's records ... about three times the sodium" | 171985 vs 173687 | 2000/672 = 2.98 |
| 31 | BP responds over days and weeks, not one meal; "a plate isn't going to spike your reading" (flagged weak) | CHANGED | "In the large DASH-Sodium feeding trial, people ate each sodium level for 30 days in a row, and blood pressure came down step by step as daily sodium went down." Spike claim cut | Sacks 2001: "foods with high, intermediate, and low levels of sodium for 30 consecutive days each"; stepwise reductions reported | n/a |
| 32 | "Smoked salmon keeps" its EPA and DHA | CHANGED | "USDA lists less omega-3 in smoked chinook than in fresh cooked salmon: about a quarter of a gram of EPA and DHA in 2 ounces, against about 1.2 grams in the same weight of cooked farmed Atlantic"; AHA lists salmon among fatty fish high in omega-3s; salmon is an FDA/EPA Best Choice | 173687, 175168; AHA fish page; FDA Advice About Eating Fish "Salmon Best Choice" | 0.450 x 0.567 = 0.255; 2.147 x 0.567 = 1.22 |
| 33 | "Here's what I've seen work for people" | REMOVED | "Many people watching their blood pressure treat it as a flavour" | n/a | n/a |
| 34 | "Once or twice a week tends to fit comfortably" | CHANGED | "keep it as an occasional treat" (no frequency number; none exists in a source) | n/a | n/a |
| 35 | Stack "can add up faster than the fish itself" | CHANGED | "can all bring their own salt, so check their labels too" | n/a | n/a |
| 36 | "Some packages list 1 ounce, others 2 or 3" | REMOVED | no label survey; bullet now says compare the same amount | n/a | n/a |
| 37 | "Many smoked salmon packages fall somewhere in between" | CHANGED | computed instead: 2 oz smoked chinook about 17% DV, lox about 49% | 173687, 171985; DV 2,300 mg | 381/2300 = 16.6%; 1134/2300 = 49.3% |
| 38 | "Neither hot-smoked nor cold-smoked is always lower" | REMOVED | bullet cut (no source) | n/a | n/a |
| 39 | "Protein helps a lot of women feel full" | REMOVED | replaced with "an easy way to add protein to a light meal" | n/a | n/a |
| 40 | Salty meal makes body hold water, scale jump is water | REMOVED | paragraph cut (no source fetched) | n/a | n/a |
| 41 | "My mom is 79 ... down to Squamish" anecdote | REMOVED | unverifiable personal story; replaced with the FDA booklet guidance | n/a | n/a |
| 42 | "Shelf-stable canned smoked fish is another option"; "follow the use-by date" | REMOVED | replaced with booklet's "canned fish" as a lower-risk choice | FDA booklet 83744 | n/a |
| 43 | "Smoking and curing don't remove the allergen" | REMOVED | sentence now "smoked salmon is still salmon" | n/a | n/a |


## VERIFY-URL markers (7)

| URL in draft | Result | Action |
|---|---|---|
| https://www.fda.gov/food/people-risk-foodborne-illness/food-safety-pregnant-women-and-their-babies (body link) | 404 | REPLACED with .../food-safety-pregnant-women-and-their-unborn-babies (200, FDA pregnancy hub, current as of 2024-03-05) |
| same URL (Sources) | 404 | REPLACED, same |
| https://www.heart.org/.../sodium/how-much-sodium-should-i-eat-per-day | 200 | VERIFIED |
| https://www.heart.org/.../hypertensive-crisis-when-you-should-call-911-for-high-blood-pressure | redirects to .../when-to-call-911-for-high-blood-pressure (200) | REPLACED with final URL |
| https://www.fda.gov/food/nutrition-education-resources-materials/sodium-your-diet | 200 | VERIFIED |
| https://www.fda.gov/food/foodborne-pathogens/listeria-listeriosis | 200 | VERIFIED |
| https://www.cdc.gov/listeria/ | 403 to curl (Akamai) | REPLACED with https://www.cdc.gov/listeria/signs-symptoms/index.html (the page actually used; Internet Archive capture 2026-12-20 status 200) |

## Source URL check (final list)

| URL | Result |
|---|---|
| https://fdc.nal.usda.gov/food-details/{173687, 171985, 175168, 173692}/nutrients | JavaScript app (same link form as published PD guides); FDC API 200 confirmed each description |
| https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-101/subpart-A/section-101.12 | 200 (added); text via eCFR API |
| https://www.ecfr.gov/current/title-21/chapter-I/subchapter-B/part-123/subpart-A/section-123.3 | 200 (added); text via eCFR API |
| https://www.realfood.gov/documents/DGA.pdf | 200 |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/sodium/how-much-sodium-should-i-eat-per-day | 200 |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/fish-and-omega-3-fatty-acids | 200 |
| https://www.heart.org/en/health-topics/high-blood-pressure/understanding-blood-pressure-readings/when-to-call-911-for-high-blood-pressure | 200 |
| https://doi.org/10.1056/NEJM200101043440101 | 302 to nejm.org, 403 to curl; Internet Archive capture 2025-11-21 status 200 (added) |
| https://doi.org/10.7326/0003-4819-135-12-200112180-00005 | 302 to acpjournals.org, 403 to curl; Internet Archive capture 2025-06-16 status 200 (added) |
| https://www.fda.gov/food/nutrition-education-resources-materials/sodium-your-diet | 200 |
| https://www.fda.gov/food/consumers/advice-about-eating-fish | 200 |
| https://www.fda.gov/food/foodborne-pathogens/listeria-listeriosis | 200 |
| https://www.fda.gov/media/83744/download | 200, application/pdf (added) |
| https://www.cdc.gov/listeria/signs-symptoms/index.html | 403 to curl; Internet Archive capture 2026-12-20 status 200 |
| https://www.fda.gov/food/people-risk-foodborne-illness/food-safety-pregnant-women-and-their-unborn-babies | 200 |

No consensus.app links.

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood-pressure medicine, statins, diabetes medicine and blood thinners such as warfarin; sends reader to "your doctor or pharmacist before you change anything". Pass.
- Required safety sentence word for word, once, inside the box only; no paraphrase elsewhere and no doctor caveats after individual recommendations (the "personal sodium target" line sits inside the box). Pass.
- No start/stop/change instruction (the box says not to change medicine because of food); no diagnosis, cure claim, drug dose or supplement amount; never tells the reader to add salt (only "cooked without salt"). Pass.
- "When to Talk to Your Doctor" lists red-flag signs only: allergy reaction, listeriosis symptoms, BP above 180/120 with symptoms, readings above the doctor's target. Pass.
- Pregnancy: out of scope, single FDA link. Pass.
- Fish named: salmon (FDA/EPA Best Choice); generic "baked fish", "canned fish". No Choices to Avoid species. Pass.
- No invented stats, studies, quotes or personal history: the mother/Squamish anecdote and reader-testimony framing removed; no heart or BP history for Sarah. Pass.
- No em-dashes; allowed tags only. Pass.
- Internal links: /calculator/ at visible word 124; 2 guide links, is-pescatarian-healthy-after-50 (published 2026-10-27) and how-much-fish-per-week-after-60 (published 2026-10-30); `related` lists the same two. Pass.
- Title 60, meta_description 142, excerpt 158 chars (excerpt "plus omega-3s" changed to "some omega-3s"). Pass.
- Fields: site pd, author sarah, topic_id P19, category health, date = publish_date = scheduled_date = 2026-12-29, status ready, published false. Pass.
- `generate_pd_site.validate_post` returns no problems; JSON parses; no "[[" left. Pass.

Result: no hard medicine-safety violation in the draft. Corrections that matter to readers: sockeye sodium overstated (60/90 to 52/78 mg), the smoked-to-fresh ratios understated, the AHA 1,500 mg wording updated to the current page, "lox is not smoked" contradicted by USDA's own record name, and "smoked salmon keeps its omega-3s" overstated (USDA lists about a fifth of farmed salmon's EPA plus DHA). The three weak claims: age effect kept in a narrower, trial-backed form; days-and-weeks claim kept as the DASH-Sodium 30-day design, the "won't spike" line cut; 65+ listeria risk kept (FDA), 165°F kept only as the booklet's casserole temperature beside its higher-risk listing for refrigerated smoked fish.
