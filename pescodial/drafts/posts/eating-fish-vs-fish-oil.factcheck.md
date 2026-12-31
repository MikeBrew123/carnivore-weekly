# Fact-check and medicine-safety log: eating-fish-vs-fish-oil

Checked 2026-12-31. Topic P21, author Sarah, slot 2027-01-05. All sources fetched live that day (curl with a browser user agent, the FDC API with DEMO_KEY plus the FDC SR Legacy CSV download, the eCFR versioner API, PubMed E-utilities and PMC efetch for reading abstracts and full text, `scripts/pubmed_lookup.py search` for every PubMed/PMC/DOI link, Internet Archive for bot-blocked pages).

**Totals (34 markers: 27 VERIFY + 7 VERIFY-URL, plus 8 unmarked claims reviewed = 42 items): 12 verified as written, 27 changed, 3 removed.** (VERIFY markers: 9 verified, 17 changed, 1 removed. VERIFY-URL markers: 3 verified, 4 replaced, counted as changed. Unmarked claims: 6 changed, 2 removed.) Zero "[[" left in the file. Final visible word count: 1,568 (validator count, band 900 to 1,600). `/calculator/` at visible word 142.

Fetch notes:
- FDC API (DEMO_KEY) answered 200 for 173692 "Fish, salmon, sockeye, cooked, dry heat": per 100 g energy 156 kcal, protein 26.48 g, vitamin D 16.7 mcg, B12 4.47 mcg, selenium 35.5 mcg, EPA 0.299 + DHA 0.56 = 0.859 g. DEMO_KEY then returned OVER_RATE_LIMIT, so the comparison foods came from the official SR Legacy CSV (`https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip`, 200), which also reproduced every 173692 figure above. EPA+DHA per 100 g: cod Atlantic cooked (171956) 0.158 g; shrimp cooked (175180) 0.030 g, shrimp mixed species moist heat (171971) 0.276 g; sardine canned in oil (175139) 0.982 g; rainbow trout wild cooked (175155) 0.988 g; Atlantic mackerel raw (175119) 2.299 g; Atlantic salmon farmed cooked (175168) 2.147 g.
- 3 oz = 85 g, factor 0.85.
- NIH ODS fact sheets return 403 (Cloudflare challenge) to curl and to the ODS API. Read the Internet Archive `id_` captures, all status 200: Omega-3 (20261221, page "Updated: August 22, 2025"), Vitamin D (20261223, June 27, 2025), Vitamin B12 (20261228, July 2, 2025), Selenium (20261220, September 4, 2025).
- eCFR versioner API (needs `--compressed`), 21 CFR 101.9 as of 2026-12-01: "a value of 50 grams of protein shall be the DRV for adults and children 4 or more years of age".
- AHA fish page (200): "Eat fish at least twice a week. The American Heart Association recommends eating 2 servings of fish (particularly fatty fish) per week. A serving is 3 ounces cooked, or about ¾ cup, of flaked fish." Also "unlike fatty meat products, it's not high in saturated fat" and "Regularly eating fish and seafood is consistently associated with a lower risk for cardiovascular disease." No "deck of cards" on the page.
- FDA/EPA Advice About Eating Fish (200): list read row by row; Atlantic mackerel, cod, herring, pollock, salmon, sardine, shrimp, "Trout, freshwater" and "Tuna, canned light (includes skipjack)" each tagged "Best Choice".
- FDA dietary supplements page: the draft URL under `/food/buy-store-serve-safe-food/` is 404. Current page `https://www.fda.gov/food/dietary-supplements/information-consumers-using-dietary-supplements` (200): "Under DSHEA, FDA is not authorized to approve dietary supplements for safety and effectiveness before they are marketed."
- FDA Food Allergies page (200): FALCPA "identified eight foods as major food allergens: milk, eggs, fish, ...".
- Papers: all five found with `pubmed_lookup.py search`; links are the ones the tool returned. Abstracts read via efetch; Siscovick full text read via PMC efetch. NEJM (ASCEND, REDUCE-IT DOIs) returns 403 to curl; doi.org handle API resolves both (responseCode 1, to nejm.org) and the Internet Archive holds 200 captures of both NEJM pages (20251231, 20251125).

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | Capsule has no meaningful protein, very few calories (marker) | REMOVED | sentence cut | Not stated on the ODS sheet; no other fetched source | n/a |
| 2 | FDA does not approve supplements before sale (marker) | CHANGED | "The FDA is not allowed to approve dietary supplements for safety and effectiveness before they're sold" | FDA consumers page: "not authorized to approve" | n/a |
| 3 | Cod liver oil carries vitamins A and D (marker) | CHANGED | fact kept; "show the bottle to your pharmacist before adding it" clause cut (a repeat doctor caveat; the med box covers it) | ODS: "Cod liver oil supplements provide vitamin A and vitamin D in addition to LC omega-3s" | n/a |
| 4 | Prescription omega-3s FDA-approved for very high triglycerides (marker) | CHANGED | "drugs a doctor prescribes for specific problems, such as high triglycerides" | ODS: AHA advisory on "prescription omega-3s" to "manage high triglyceride levels"; ODS names Vascepa and Epanova as prescription forms | n/a |
| 5 | 3 oz cooked, about a deck of cards, AHA (marker) | CHANGED | "the serving the American Heart Association uses (about ¾ cup flaked)" | AHA page | n/a |
| 6 | Protein about 23 g (marker) | VERIFIED | about 23 g | FDC 173692: 26.48 g | 26.48 x 0.85 = 22.5 |
| 7 | Protein about 46% of 50 g DV (marker) | CHANGED | about 45% of 50 g (DV verified) | 21 CFR 101.9(c)(7)(iii) | 22.5 / 50 = 45.0% |
| 8 | Vitamin D about 14 mcg (marker) | VERIFIED | about 14 mcg | ODS vitamin D table "Salmon (sockeye), cooked, 3 ounces 14.2"; FDC 16.7 mcg | 16.7 x 0.85 = 14.2 |
| 9 | 71% of 20 mcg (marker) | VERIFIED | about 71% of 20 mcg | ODS: "The DV for vitamin D is 20 mcg"; table 71 | 14.2 / 20 = 71% |
| 10 | B12 about 4.8 mcg, ODS table (marker) | CHANGED | about 3.8 mcg | Sockeye not in the ODS B12 table; FDC 173692 4.47 mcg | 4.47 x 0.85 = 3.80 |
| 11 | B12 about 200% of 2.4 mcg (marker) | CHANGED | about 158% of 2.4 mcg (DV verified) | ODS: "The DV for vitamin B12 is 2.4 mcg" | 3.80 / 2.4 = 158% |
| 12 | Selenium about 40 mcg (marker) | CHANGED | about 30 mcg | Salmon not in the ODS selenium table; FDC 173692 35.5 mcg | 35.5 x 0.85 = 30.2 |
| 13 | Selenium about 73% of 55 mcg (marker) | CHANGED | about 55% of 55 mcg (DV verified) | ODS: "The DV for selenium is 55 mcg" | 30.2 / 55 = 54.9% |
| 14 | Calories about 133 (marker) | VERIFIED | about 133 | FDC 173692: 156 kcal | 156 x 0.85 = 132.6 |
| 15 | Older adults absorb less B12 and make less vitamin D (marker) | CHANGED | "The NIH lists older adults among the groups more likely to run low on both. The skin makes less vitamin D with age, and stomach changes that become more common after 65 can cut how much B12 we absorb." | ODS D: "the skin's ability to synthesize vitamin D declines with age"; ODS B12: older adults in at-risk groups; atrophic gastritis affects "8% to 9% of adults age 65 and older" and "decreases absorption of vitamin B12" | n/a |
| 16 | Fatty fish highest in EPA/DHA, shrimp and cod low (marker) | VERIFIED | kept | FDC/SR Legacy (fetch notes); AHA lists herring, mackerel, salmon, sardines as high in omega-3 | sockeye 0.859 vs cod 0.158 g/100 g (5.4x); shrimp 0.030 to 0.276 g |
| 17 | AHA fish advice partly about replacing high-sat-fat meat (marker) | CHANGED | "The AHA points out that fish, unlike fatty meat, is not high in saturated fat, and the NIH notes that the AHA's fish advice works best when seafood replaces less healthy foods." | AHA page; ODS: AHA advisories, "especially when the seafood replaces less healthy foods" | n/a |
| 18 | Observational studies link fish with lower heart disease (marker) | VERIFIED | kept ("regularly" to "more"); causation caveat kept | ODS: higher fish consumption "associated with a lower risk of heart failure, coronary disease, and fatal coronary heart disease"; ODS on confounding ("substitution of seafood for other less healthful foods, other healthful behaviors") | n/a |
| 19 | AHA at least 2 servings a week, mainly fatty (marker) | CHANGED | "eating fish at least twice a week, particularly fatty fish" (AHA wording) | AHA page | n/a |
| 20 | VITAL: 25,871, median 5.3 y, no drop in major CV events (marker) | CHANGED | "about 25,900 ... about 5 years"; "combined rate"; added: fewer heart attacks in the fish oil group but that was not the main question, and strokes and heart deaths did not fall | Manson 2019 abstract: HR 0.92 (0.80 to 1.06) primary; secondary total MI 0.72 (0.59 to 0.90), stroke 1.04, CV death 0.96 | 25,871 rounds to 25,900 |
| 21 | ASCEND: 15,480 with diabetes, no significant reduction (marker) | CHANGED | "about 15,500 ... for about 7 years. Serious heart and blood vessel events were about as common with fish oil as with the dummy pill." | ASCEND abstract: mean 7.4 y, 8.9% vs 9.2%, RR 0.97 (0.87 to 1.08) | n/a |
| 22 | 2017 AHA advisory: not recommended for primary prevention (marker) | CHANGED | "concluded that the evidence did not support fish oil supplements for people who are not at high risk of heart disease, including people with diabetes or prediabetes" | Siscovick 2017 full text (PMC6903779): "available evidence does not support the use of omega-3 PUFA supplements in the general population who are not at high CVD risk, including those with diabetes mellitus and prediabetes" | n/a |
| 23 | REDUCE-IT benefit with icosapent ethyl (marker) | CHANGED | named; stated plainly it tested "icosapent ethyl, a prescription drug made from a purified part of fish oil, not the fish oil sold on store shelves"; population kept; no dose | Bhatt 2019 abstract: statin-treated, triglycerides 135 to 499 mg/dL, established CVD or diabetes plus risk factors; primary end point 17.2% vs 22.0%; ODS: Vascepa, "a high-dose, prescription form" | n/a |
| 24 | Meta-analysis: omega-3 supplements raise AF risk (marker) | CHANGED | "A 2021 review that pooled seven large trials found ... a somewhat higher risk of atrial fibrillation"; the next sentence "You don't see that signal from eating fish as food" cut (no source) | Gencer 2021 abstract: 7 RCTs, 81,210 patients, HR 1.25 (1.07 to 1.46) | n/a |
| 25 | Canned salmon, sardines, light tuna are Best Choices (marker) | VERIFIED | kept | FDA/EPA list | n/a |
| 26 | Salmon, sardines, trout, herring, Atlantic mackerel, cod, pollock, shrimp are Best Choices (marker) | VERIFIED | kept | FDA/EPA list (trout listed as "Trout, freshwater") | n/a |
| 27 | Fish is a major allergen under FALCPA (marker) | VERIFIED | kept | FDA Food Allergies page | n/a |
| 28 | "one of the most common questions women over 50 ask" (unmarked) | CHANGED | "a question a lot of us ask once we start eating more fish" | no source for a frequency claim | n/a |
| 29 | "fat pressed out of fish, cleaned" (unmarked) | CHANGED | "oil taken from fish, purified" | ODS: contaminants "removed during processing and purification" | n/a |
| 30 | "The case for capsules is weaker" (unmarked) | CHANGED | kept, scoped to "in people without heart disease" | ODS conclusion: evidence for supplements "stronger for people with existing coronary heart disease than for healthy individuals" | n/a |
| 31 | "Many people find a set fish night sticks better" (unmarked) | CHANGED | "A set 'fish night' or two can be easier than deciding fresh each week" | no source for "many people find" | n/a |
| 32 | "The capsules have not lived up to the hopes" (unmarked) | CHANGED | "For people without heart disease, the big capsule trials have mostly come up short" | VITAL, ASCEND, Siscovick, ODS | n/a |
| 33 | Fish allergy: "fish oil isn't a safe workaround ... talk with your allergist about whether any omega-3 product is right for you" (unmarked) | CHANGED | "fish oil is a question for your allergist, not something to test on your own" (routing only; no safety claim about fish oil and allergy, which no fetched source makes) | none needed for routing | n/a |
| 34 | "You don't see that signal from eating fish as food" (unmarked) | REMOVED | cut | no source | n/a |
| 35 | Doctor-section bullet on high triglycerides and choosing food, fish oil or a prescription (unmarked) | REMOVED | cut: not a red-flag sign, and it framed fish oil as a choice to make | Content line / post contract | n/a |

## VERIFY-URL markers (7)

| URL in draft | Result | Final URL |
|---|---|---|
| doi.org/10.1161/CIR.0000000000000482 (Siscovick) | CHANGED: replaced with the PMC link `pubmed_lookup.py` returned (PMID 28289069), 200 | https://pmc.ncbi.nlm.nih.gov/articles/PMC6903779/ |
| doi.org/10.1056/NEJMoa1811403 (VITAL) | CHANGED: replaced with the tool's PMC link (PMID 30415637), 200 | https://pmc.ncbi.nlm.nih.gov/articles/PMC6392053/ |
| doi.org/10.1056/NEJMoa1804989 (ASCEND) | VERIFIED: tool returned this DOI (PMID 30146932); NEJM 403 to curl, DOI resolves, IA capture 200 | unchanged |
| doi.org/10.1056/NEJMoa1812792 (REDUCE-IT) | VERIFIED: tool returned this DOI (PMID 30415628); NEJM 403 to curl, DOI resolves, IA capture 200 | unchanged |
| doi.org/10.1161/CIRCULATIONAHA.121.055654 (Gencer) | CHANGED: replaced with the tool's PMC link (PMID 34612056), 200 | https://pmc.ncbi.nlm.nih.gov/articles/PMC9109217/ |
| fda.gov/.../buy-store-serve-safe-food/information-consumers-using-dietary-supplements | CHANGED: 404; replaced | https://www.fda.gov/food/dietary-supplements/information-consumers-using-dietary-supplements |
| fda.gov/.../food-allergies-what-you-need-know | VERIFIED: 200 | unchanged |

## Source URL check (final list, 15 links)

| URL | Status |
|---|---|
| ods.od.nih.gov Omega3FattyAcids, VitaminD, VitaminB12, Selenium (HealthProfessional) | 403 to curl (Cloudflare); IA captures 2026-12-20 to 2026-12-28, all 200 |
| https://fdc.nal.usda.gov/food-details/173692/nutrients | JavaScript app (curl gets 404 shell); same link form as published PD guides; FDC API 200 confirmed the record |
| eCFR 21 CFR 101.9 | 200 |
| AHA Fish and Omega-3 Fatty Acids | 200 |
| PMC6903779, PMC6392053, PMC9109217 | 200 |
| doi.org/10.1056/NEJMoa1804989, doi.org/10.1056/NEJMoa1812792 | 403 at NEJM to curl; DOI handles resolve; IA captures 200 |
| FDA Advice About Eating Fish | 200 |
| FDA Information for Consumers on Using Dietary Supplements (new URL) | 200 |
| FDA Food Allergies: What You Need to Know | 200 |

No consensus.app links. Body internal links: /calculator/, /guides/fish-high-in-omega-3/ (published 2026-10-23), /guides/how-much-fish-per-week-after-60/ (published 2026-10-30).

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood thinners such as warfarin, statins, blood-pressure medicine and diabetes medicine in plain words; sends the reader to "your doctor or pharmacist". Pass.
- Required safety sentence word for word, once, inside the box only. The one doctor caveat outside the box (cod liver oil "show the bottle to your pharmacist") was cut. Pass.
- No instruction to start, stop or change fish oil or a medicine; readers already told to take fish oil are told that advice "beats anything general in this guide". Pass.
- No supplement or drug amounts anywhere: VITAL/ASCEND capsule sizes and the REDUCE-IT and Gencer doses were not carried into the post; only food nutrient amounts per 3 oz serving from FDC. Validator DOSE/SUPPLEMENT check passes. Pass.
- REDUCE-IT stated as a prescription-drug trial (icosapent ethyl), not store fish oil, no dose, framed as a doctor's decision for a particular person. Pass.
- "When to Talk to Your Doctor" lists red-flag signs only: allergic reaction (911 for breathing or throat swelling), bleeding signs especially on a blood thinner, racing or uneven heartbeat (911 with chest pain, fainting, shortness of breath). The non-red-flag triglycerides bullet was cut. Pass.
- No diagnosis, no cure promise. Pass.
- Species recommended: only FDA/EPA Best Choices (salmon, sardines, canned light tuna, trout, herring, Atlantic mackerel, cod, pollock, shrimp). No Choices to Avoid species. Pass.
- Fish allergy note present (fish meals off the table; fish oil a question for the allergist; FALCPA major allergen). Pass.
- No invented stats, studies, quotes or personal heart history. Pass.
- No em-dashes; allowed tags only (p, h2, h3, ul, li, strong, a, table, thead, tbody, tr, th, td, aside). Pass.
- Title 50, meta_description 135, excerpt 153 chars. Pass.
- Fields: site pd, slug eating-fish-vs-fish-oil, author sarah, topic_id P21, category health, date = publish_date = scheduled_date = 2027-01-05, status ready, published false; `related` lists the two linked guides. Pass.
- `generate_pd_site.validate_post` returns no problems; `python3 -m json.tool` parses; no "[[" left. Pass.

Result: no hard medicine-safety violation in the draft. Corrections that matter to readers: B12 overstated (4.8 to 3.8 mcg, 200% to 158% DV) and selenium overstated (40 to 30 mcg, 73% to 55% DV), both because sockeye is not in those ODS tables; the "deck of cards" serving is not on the AHA page; VITAL now mentions its secondary heart-attack finding so the summary is not one-sided; the 2017 AHA advisory is described in its own words; the unsourced "no AF signal from food" line and the capsule protein/calorie line were cut.
