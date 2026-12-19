# Fact-check and medicine-safety log: farmed-vs-wild-salmon

Checked 2026-12-19. All sources fetched live that day (curl, the official FDC SR Legacy CSV download, the FDC API, the eCFR versioner API, PubMed E-utilities for reading abstracts, Internet Archive for bot-blocked pages).

**Totals (28 markers: 26 VERIFY + 2 VERIFY-URL; the table marker set covers 10 cells, split into rows below; plus unmarked claims = 48 claim rows + 2 URL markers): 19 verified as written, 26 changed, 5 removed.** (Claim rows: 18 verified, 25 changed, 5 removed. URL markers: 1 verified, 1 replaced.) Zero "[[" left in the file. Final visible word count: 1,568 (validator count, band 900 to 1,600).

Fetch notes:
- Numbers come from the official SR Legacy CSV (`https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip`, 200). The FDC API with DEMO_KEY answered 200 today and confirmed the description of all seven cited ids.
- Per-serving figure = per-100 g value x 0.85 (3 oz cooked = 85 g). Omega-3 = EPA (20:5 n-3) + DHA (22:6 n-3).
- Records: farmed = 175168 "Fish, salmon, Atlantic, farmed, cooked, dry heat"; wild = 173692 "Fish, salmon, sockeye, cooked, dry heat" (named in the text as wild sockeye, cooked with dry heat). Cross-check records: 171998 Atlantic wild, 171999 chinook, 172000 chum, 172001 pink, 173719 coho wild (all cooked dry heat), 175137 coho wild moist heat, 173716 coho farmed; 171956 cod, 175177 tilapia, 175180 shrimp.
- eCFR web pages bounce curl to unblock.federalregister.gov; section text read from the eCFR versioner API (`/api/versioner/v1/full/2026-12-01/title-21.xml?section=73.35`, 200 with compression), last amended 2016-12-29. Web URL confirmed via Internet Archive capture 2025-03-11.
- Dietary Guidelines 2025-2030: `https://www.realfood.gov/documents/DGA.pdf` 200, PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium." The draft's `cdn.realfood.gov/DGA.pdf` link does not resolve (curl 000); replaced.
- Papers found with `scripts/pubmed_lookup.py search/show/source`; links are the DOI URLs that tool returned. Abstracts read via PubMed efetch for verification only; none quoted in the post. No consensus.app links.
- NIH ODS (403 to curl) no longer needed: every omega-3 figure comes straight from FDC, so the ODS link was dropped from Sources.

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | Almost all farmed salmon in North America is Atlantic, from Norway, Chile, Scotland, Canada (marker) | CHANGED | "every Atlantic salmon sold in US seafood markets is farm-raised, and most of it is imported", net pens in coastal waters. Country list cut (not on NOAA page) | NOAA Atlantic salmon: "All Atlantic salmon sold in U.S. seafood markets are farm-raised salmon", "most ... is imported from other countries" | n/a |
| 2 | Wild Atlantic runs too small to fish commercially (marker) | CHANGED | "commercial fishing for Atlantic salmon is prohibited in the United States" | NOAA: "Commercial and recreational fishing for Atlantic salmon in the United States is prohibited" | n/a |
| 3 | Feed is fish meal, fish oil, more and more plant ingredients | VERIFIED | kept, reworded | NOAA: feed "typically includes fish meal and fish oil"; "new alternative plant-based feed ingredients are being used" | n/a |
| 4 | "Here in BC ... a friend brings some down" anecdote | REMOVED | Replaced with NOAA seasonality: fresh sockeye summer and early fall, frozen and canned year-round | NOAA sockeye page | n/a |
| 5 | Farmed 175 kcal | VERIFIED | about 175 | 175168: 206 kcal | 175.1 |
| 6 | Sockeye 145 kcal | CHANGED | about 135 | 173692: 156 kcal | 132.6 |
| 7 | Farmed fat 10.5 g | VERIFIED | about 10.5 g | 175168: 12.35 g | 10.50 |
| 8 | Sockeye fat 5 g | VERIFIED | about 5 g | 173692: 5.57 g | 4.73 |
| 9 | Farmed sat fat 2 g | VERIFIED | about 2 g | 175168: 2.397 g | 2.04 |
| 10 | Sockeye sat fat 1 g | VERIFIED | about 1 g | 173692: 0.969 g | 0.82 |
| 11 | Farmed omega-3 1.8 g | VERIFIED | about 1.8 g | 175168: EPA 0.69 + DHA 1.457 = 2.147 | 1.82 |
| 12 | Sockeye omega-3 0.7 g | VERIFIED | about 0.7 g | 173692: EPA 0.299 + DHA 0.56 = 0.859 | 0.73 |
| 13 | Farmed protein 19 g | VERIFIED | about 19 g | 175168: 22.1 g | 18.8 |
| 14 | Sockeye protein 22 g | CHANGED | about 22.5 g | 173692: 26.48 g | 22.5 |
| 15 | "roughly twice the total fat" | VERIFIED | "about twice" | above | 10.5 / 4.73 = 2.2 |
| 16 | Farmed "often as much or more omega-3 than wild" | CHANGED, sharpened | "more than twice the omega-3 of wild sockeye ... ahead of every cooked wild salmon USDA lists, including king" | 171998 1.56, 171999 1.48, 172000 0.68, 172001 0.52, 173719 0.90, 175137 1.17 (per 85 g) vs 1.82 | 1.82 / 0.73 = 2.5 |
| 17 | "top tier of omega-3 foods, well ahead of cod, tilapia or shrimp" | CHANGED | "far more omega-3 than lean white fish like cod or tilapia, or shrimp" | 171956 0.13, 175177 0.12, 175180 0.03 per 85 g | 0.73 / 0.13 = 5.6 |
| 18 | Extra fat "mostly the unsaturated kind" | CHANGED | "Most of the extra fat in farmed salmon is not saturated fat" | 175168 vs 173692 | extra fat 6.78 g/100 g, extra sat 1.43 g = 21% |
| 19 | About 1 g more saturated fat (marker) | VERIFIED | kept | above | 2.04 - 0.82 = 1.2 |
| 20 | Sockeye more protein for fewer calories | VERIFIED | kept ("for weight loss" dropped) | above | 22.5 g/133 kcal vs 18.8 g/175 kcal |
| 21 | Older testing: farmed higher in PCBs and dioxins (marker) | CHANGED | "A large 2004 study in the journal Science ... significantly higher levels of organochlorine pollutants, the long-lasting chemical family that includes PCBs and dioxins, in the farmed fish" | Hites 2004, PMID 14716013, doi 10.1126/science.1091447: "concentrations of these contaminants are significantly higher in farmed salmon than in wild" | n/a |
| 22 | Because they build up in fish meal and fish oil feed | VERIFIED | "the main source of these pollutants is the fish meal and fish oil in their feed" | Berntssen 2010, PMID 20045551: "Marine feed ingredients, traditionally used in commercial fish feeds, are the source of these pollutants in farmed fish" | n/a |
| 23 | Levels dropped as producers swapped in plant feed (marker) | CHANGED | Split into two supported facts, no causal link asserted: a feeding trial with alternative ingredients "cut those pollutants in the fillet by roughly half or more"; Norwegian checks on 2,300+ farmed salmon found dioxins and dioxin-like PCBs went down 1999 to 2011 | Berntssen 2010: alternative feeds "reduced the fillet load of POPs by 51-82%"; Nøstbakken 2015, PMID 25454244: >2300 samples, dioxins and dl-PCBs "decreased" | n/a |
| 24 | Generally below limits regulators set (FDA/Health Canada) (marker) | CHANGED | "lower in farmed Atlantic salmon than in wild Atlantic salmon, and ... both were well below European Union limits". FDA/Health Canada limits not found, not claimed | Lundebye 2017, PMID 28189073: dioxins, PCBs "higher in wild salmon than in farmed"; "well below maximum levels applicable in the European Union" | n/a |
| 25 | (added) AHA on variety and benefits vs risks | ADDED, verified (counted as changed) | "eating a variety of fish helps reduce any harm from environmental pollutants ... benefits far outweigh the risks when you eat fish within the FDA and EPA recommendations" | AHA page: "Eating a variety of fish will help reduce any potentially bad effects due to environmental pollutants. The benefits far outweigh the potential risks when the amount of fish eaten is within the recommendations established by the FDA and Environmental Protection Agency" | n/a |
| 26 | Salmon is FDA/EPA Best Choice (marker) | VERIFIED | kept, "farmed or wild" dropped (the chart lists "Salmon" without splitting) | FDA Advice About Eating Fish: "Salmon Best Choice" | n/a |
| 27 | Trimming skin and fat lowers pollutants (marker) | REMOVED | Paragraph and the "trim the skin" bullet cut. No FDA/EPA page found for store-bought salmon, and the one direct study contradicts it | Shaw 2006, PMID 16999109: skin removal gave "highly variable reductions", sometimes higher levels, "skin removal does not protect the consumer" | n/a |
| 28 | Wild colour from krill astaxanthin; farmed "pale grey without help" | REMOVED | Replaced with "A salmon's colour comes partly from what it eats" | NOAA: "Their diet also influences the color of their meat" | n/a |
| 29 | Astaxanthin added to farmed feed (marker 21 CFR 73.35) | VERIFIED | "Farmed salmon feed can include a pigment called astaxanthin, which the FDA allows in salmon feed to bring out the pink to orange-red colour" | 21 CFR 73.35(c): "may be safely used in the feed of salmonid fish ... to enhance the pink to orange-red color of the flesh" | n/a |
| 30 | "color added" on US labels (marker) | CHANGED | "When salmon has been raised on feed with it, US rules require the label to say so." Exact label phrase not claimed | 21 CFR 73.35(d)(3): presence "shall be declared in accordance with 101.22(k)(2) and 101.100(a)(2)" | n/a |
| 31 | "same pigment, isn't a safety concern" | CHANGED | "lists as safe for that use" | 73.35(c) "may be safely used" | n/a |
| 32 | Sockeye deep red, farmed softer orange-pink | CHANGED | "NOAA Fisheries notes that sockeye has the reddest flesh of the wild salmon"; farmed colour description cut | NOAA sockeye: "Reddest flesh of the wild salmon species" | n/a |
| 33 | Fresh wild "priciest fish on the counter" | CHANGED | "usually costs more than farmed" (relative only; no price source) | n/a | n/a |
| 34 | Farmed often cheaper, sold year-round | VERIFIED (relative) | kept | Hites 2004 abstract: farmed salmon "available widely year-round at relatively low prices" | n/a |
| 35 | Frozen sockeye "far cheaper" than fresh | CHANGED | "often cheaper than fresh" (relative, softened) | n/a | n/a |
| 36 | Canned salmon mostly wild Alaska pink or sockeye (marker) | CHANGED | "NOAA Fisheries lists wild-caught pink and sockeye salmon as sold frozen and canned year-round." Share claim cut | NOAA pink: "frozen and canned year-round", "U.S. wild caught from Alaska, Washington, and Oregon"; NOAA sockeye: "Frozen, canned, and smoked year-round" | n/a |
| 37 | Canned with bones adds calcium (marker) | CHANGED, quantified | "about 240 mg of calcium, against about 50 mg for the boneless kind" | 175175 283 mg; 173724 60 mg | 240.6; 51 |
| 38 | "I keep a stack in the pantry" | CHANGED | "A can in the pantry makes an easy lunch" (first-person habit removed) | n/a | n/a |
| 39 | Smoked salmon "over 600 mg" sodium (marker) | CHANGED | "smoked chinook salmon at about 570 mg of sodium, and lox at about 1,700 mg" | 173687 672 mg; 171985 2000 mg | 571; 1700 |
| 40 | Under 2,300 mg sodium/day (marker) | VERIFIED | "less than 2,300 mg of sodium a day" (DGA wording) | DGA.pdf p6 | n/a |
| 41 | Med box: salmon "fits well alongside" a blood thinner | CHANGED | Box now says salmon is food, not a treatment; works alongside a statin, never instead; same for blood-pressure medicine, diabetes medicine, blood thinners such as warfarin; ask doctor or pharmacist before changing anything | contract | n/a |
| 42 | AHA at least 2 servings, 3.5 oz or 3/4 cup, fatty fish (marker) | CHANGED | "recommends 2 servings of fish a week, particularly fatty fish like salmon, with a serving being 3 ounces cooked, or about three quarters of a cup of flaked fish" | AHA: "2 servings of fish (particularly fatty fish) per week. A serving is 3 ounces cooked, or about ¾ cup, of flaked fish" | n/a |
| 43 | Canned salmon "Cheap" | CHANGED | word dropped; "Shelf-stable, low in mercury, and a solid omega-3 source" kept | 175175 omega-3 0.92 g/85 g; FDA Best Choice | n/a |
| 44 | "Most omega-3 per bite: farmed Atlantic. Trim the skin..." | CHANGED | claim kept (row 16), trimming advice cut (row 27) | above | n/a |
| 45 | Watching calories: sockeye or coho, leaner, more protein per calorie | VERIFIED | kept | 173719 coho 118 kcal, 19.9 g; 173692 133 kcal, 22.5 g; vs 175168 175 kcal, 18.8 g | n/a |
| 46 | Doctor section: "cholesterol came back high" bullet | REMOVED | Not a red-flag sign; section now lists allergy, bleeding signs and chest pain only | contract | n/a |
| 47 | Sources: contaminant placeholder (marker) | CHANGED | Four PubMed-checked papers: Hites 2004, Berntssen 2010, Nøstbakken 2015, Lundebye 2017; FDC coho, canned and smoked records and NOAA sockeye/pink added | pubmed_lookup.py | n/a |
| 48 | Sources: NIH ODS omega-3 fact sheet | REMOVED | No longer used; all figures trace to FDC | n/a | n/a |

VERIFY-URL markers (2): eCFR 73.35 verified (content via eCFR API, web URL via Internet Archive); NOAA `species/atlantic-salmon-farmed` redirects to `species/atlantic-salmon`, replaced with the final URL.

## Source URL check

| URL | Result |
|---|---|
| https://fdc.nal.usda.gov/food-details/{175168, 173692, 173719, 175175, 173724, 173687, 171985}/nutrients | JavaScript app: curl gets the shell with 404, record renders in a browser (same link form as published PD guides). FDC API 200 confirmed each description; all seven ids in the SR Legacy CSV |
| https://www.fda.gov/food/consumers/advice-about-eating-fish | 200 |
| https://www.ecfr.gov/current/title-21/chapter-I/subchapter-A/part-73/subpart-A/section-73.35 | bot redirect to unblock.federalregister.gov; Internet Archive capture 2025-03-11 status 200; section unchanged since 2016-12-29 per eCFR versioner API |
| https://www.fisheries.noaa.gov/species/atlantic-salmon | 200 (replaces .../atlantic-salmon-farmed, which redirects here) |
| https://www.fisheries.noaa.gov/species/sockeye-salmon | 200 (added) |
| https://www.fisheries.noaa.gov/species/pink-salmon | 200 (added) |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/fish-and-omega-3-fatty-acids | 200 |
| https://www.realfood.gov/documents/DGA.pdf | 200 (replaces https://cdn.realfood.gov/DGA.pdf, which does not resolve) |
| https://doi.org/10.1126/science.1091447 | 302 to science.org, which returns 403 to curl; Internet Archive capture 2025-12-03 status 200 |
| https://doi.org/10.1016/j.chemosphere.2009.12.021 | 200 |
| https://doi.org/10.1016/j.envint.2014.10.008 | 200 |
| https://doi.org/10.1016/j.envres.2017.01.026 | 200 |
| https://ods.od.nih.gov/factsheets/Omega3FattyAcids-HealthProfessional/ | removed from Sources (403 anti-bot; not needed) |

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names statins, blood-pressure medicine, diabetes medicine and blood thinners such as warfarin in plain words; sends reader to "your doctor or pharmacist before you change anything". Pass.
- Required safety sentence word for word, once, inside the box only. Pass.
- Food works alongside a statin, never instead of it. No start/stop/change instruction (the box says not to change medicine because of fish). No diagnosis, cure claim, drug dose, fish oil or supplement amount. Pass.
- Fish allergy note present (first bullet of "When to Talk to Your Doctor"); that section lists red-flag signs only (allergy, bleeding signs on a blood thinner, chest pain). Pass.
- Never defends high LDL; cholesterol only as a link to the best-fish-for-high-cholesterol guide. Pass.
- Sodium only as less than 2,300 mg a day (DGA); never tells the reader to add salt. Pass.
- Mercury: one line, FDA/EPA Best Choices framing. Only Best Choices species named. Pass.
- No invented stories: the friend/BC anecdote and the first-person pantry habit removed; no personal health history. No dollar prices. Pass.
- No em-dashes; allowed tags only. Pass.
- /calculator/ at visible word 112. Internal guide links: 2 (fish-high-in-omega-3 published 2026-10-23, best-fish-for-high-cholesterol published 2026-10-20); `related` same two. No link to best-fish-for-weight-loss. Pass.
- Title 54, meta_description 136, excerpt 143 chars. Pass.
- Fields: site pd, author sarah, topic_id P18, category health, date = publish_date = scheduled_date = 2026-12-25, status ready, published false. Pass.
- `generate_pd_site.validate_post` returns no problems; JSON parses; no "[[" left. Pass.

Result: no hard safety violation in the draft, but two claims would have misled readers: the skin-trimming advice (the direct study found it does not reliably cut exposure) and the "older testing" framing without saying newer Norwegian data found farmed levels at or below wild. Table: one wrong calorie cell (sockeye 145 to 135) and sockeye protein sharpened (22 to 22.5). Smoked salmon sodium was understated for lox (1,700 mg, not "over 600").
