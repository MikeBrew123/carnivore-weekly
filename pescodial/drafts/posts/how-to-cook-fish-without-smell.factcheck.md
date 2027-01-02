# Fact-check and medicine-safety log: how-to-cook-fish-without-smell

Checked 2027-01-02. All sources fetched live that day (curl with a browser user agent, the r.jina.ai reader and WebFetch for .gov pages that 403 to curl, pypdf for the Bad Bug Book PDF, NCBI eutils efetch for abstracts, Europe PMC full text XML for PMC9407384). PubMed/PMC/DOI links all come from `scripts/pubmed_lookup.py search|show`.

**Totals (32 markers: 28 VERIFY + 4 VERIFY-URL, plus 20 unmarked claims reviewed = 52 items): 13 verified as written, 24 changed, 15 removed.** (VERIFY: 10 verified, 14 changed, 4 removed. VERIFY-URL: 3 changed (replaced or filled), 1 removed. Unmarked U1 to U20: 3 verified, 7 changed, 10 removed.) Zero "[[" left. Final visible word count 1,555 (validator `_Scan`, band 900 to 1,600; first correction counted 1,642 and was trimmed). `/calculator/` at visible word 119.

Fetch notes:
- 200 to curl: FDA Selecting and Serving Seafood; FDA/EPA Advice About Eating Fish; FDA Sodium in Your Diet; FDA Food Allergies; FDA Bad Bug Book page and PDF (`/media/83271/download`, pages 207 to 208); EPA Improving Indoor Air Quality; PMC9407384; PMC4245642.
- 403 to curl (bot block), content read live another way: FSIS Freezing and Food Safety and FSIS Big Thaw (r.jina.ai, 200); FoodSafety.gov chart (r.jina.ai, 200); CDC Signs and Symptoms (WebFetch, 200). Internet Archive returned 429 all session.
- **AHA Fish and Omega-3 page could not be read today** (Cloudflare 403 to curl, WebFetch and r.jina.ai; Internet Archive 429 on 7 tries over ~15 minutes; archive.ph captcha). Per "nothing publishes unverified", the AHA serving claims and the AHA source were removed and replaced with the Dietary Guidelines figure as quoted on the live FDA/EPA page.
- EPA `indoor-air-pollution-and-cooking` is 404 (wrong URL). FSIS `washing-food-does-it-promote-food-safety` 403, no archive capture; the claim it supported was removed, so the URL was dropped.
- DOIs 10.1146/annurev.mi.39.100185.001023, 10.1021/es3001079, 10.1111/j.1398-9995.1995.tb01143.x resolve (302) to publisher pages that 403 to curl (Cloudflare); each DOI and its abstract confirmed through PubMed eutils.
- FDC API (DEMO_KEY) was rate-limited, so no USDA nutrient figure is used.

## Claim table (VERIFY markers)

| # | Claim in draft | Verdict | Final wording / figure | Source |
|---|---|---|---|---|
| 1 | TMA is "mostly" the fishy smell; builds as fish sits | CHANGED | "One of the main compounds"; bacteria turn a natural compound in sea fish into TMA as it sits, "a major spoilage reaction in stored fish". Wu 2022 lists TMA among several off-odour compounds (aldehydes from fat oxidation too), so "mostly" cut | Barrett and Kwan 1985 (PMID 3904597): TMAO "reduction to trimethylamine by such bacteria can constitute a major spoilage reaction during the storage of marine fish"; Wu 2022 (PMC9407384); Ahn 2014 |
| 2 | AHA: at least 2 servings of fish a week | CHANGED | "Dietary Guidelines for Americans, as the FDA summarizes them, recommend at least 8 ounces of seafood a week on a 2,000-calorie diet" (AHA page unreadable today) | FDA/EPA Advice: "At least 8 ounces of seafood (less for children) per week based on a 2,000 calorie diet" |
| 3 | AHA serving = 3 oz cooked | REMOVED | cut, AHA unverifiable today (house claim says 3 oz; restore only after a live AHA read) | n/a |
| 4 | FDA: smell fresh and mild, not fishy, sour or ammonia | VERIFIED | kept; added FDA line "These odors become stronger after cooking" | FDA Seafood |
| 5 | Eyes clear and slightly bulging; gills bright red | CHANGED | "clear, shiny eyes, firm flesh and red gills with no odour" | FDA: "eyes should be clear and shiny"; "firm flesh and red gills with no odor" |
| 6 | Fillets firm, shiny, spring back; no darkening or drying | CHANGED | "shiny" cut; "no discoloration, darkening or drying around the edges" | FDA Seafood |
| 7 | Refrigerated or thick bed of ice "that isn't melting" | CHANGED | "not melting" cut; "ideally in a case or under a cover" added | FDA: "thick bed of fresh ice (preferably in a case or under some type of cover)" |
| 8 | Frozen: solid, not torn, no frost | CHANGED | "frozen hard, not bendable ... not open, torn or crushed on the edges ... no frost or ice crystals" | FDA Seafood |
| 9 | Cod, haddock, pollock, tilapia, salmon, sardines, herring, Atlantic mackerel, trout all Best Choices | CHANGED | "trout" to "freshwater trout" (chart entry "Trout, freshwater") | FDA/EPA chart |
| 10 | 2 hours, 1 hour above 90°F | VERIFIED | kept | FDA Seafood |
| 11 | Fridge 40°F or below | VERIFIED | kept | FDA Seafood; FSIS Freezing |
| 12 | Use within 2 days or freeze; heading "1 to 2 days" | CHANGED | heading "within 2 days"; "wrap it tightly and freeze it otherwise" | FDA: "If seafood will be used within 2 days after purchase ... Otherwise, wrap it tightly ... freezer" |
| 13 | FoodSafety.gov: fresh fish 1 to 3 days | VERIFIED | "fresh fin fish 1 to 3 days" | Chart: Fin Fish ... "1 - 3 Days" |
| 14 | 0°F always safe | VERIFIED | kept, plus "only the quality suffers" | FSIS Freezing |
| 15 | Thaw in fridge; never on the counter | VERIFIED | kept | FSIS Big Thaw; FDA "in the refrigerator overnight" |
| 16 | Cooking from frozen is safe, takes longer | VERIFIED | kept; the marker's "50%" was never in the text and is not added (FSIS gives 50% for meat and poultry only) | FSIS Big Thaw |
| 17 | Acid converts TMA to a less volatile salt | REMOVED | no PubMed paper found stating it for household acid (8 searches); bullet cut | n/a |
| 18 | FDA/USDA: don't rinse raw seafood | REMOVED | FSIS washing page unreadable and the FDA seafood page does not say it; bullet cut with "pat it dry" | n/a |
| 19 | 145°F; opaque and flakes with a fork | CHANGED | "145°F inside. Without a thermometer, its test is that the flesh separates easily with a fork" ("opaque" is FDA's shellfish test) | FDA Seafood |
| 20 | Vented hoods reduce cooking pollutants; back burners captured better | CHANGED | EPA: kitchen fans that exhaust outdoors remove contaminants, ventilate when cooking; back burners: "In a lab test of seven range hoods, every kind captured more from the back burners" | EPA Improving IAQ; Delp and Singer 2012 (PMID 22568807): "CE was higher for back burners relative to front burners, presumably because most hoods covered only part of the front burners" |
| 21 | Wash board, pan, knives in hot soapy water | CHANGED | "cutting board, dishes, utensils and counter with soap and hot water after the raw fish ... before anything ready to eat touches them" | FDA Seafood |
| 22 | Separate cutting board for raw seafood | REMOVED | FDA page says wash between raw and ready-to-eat, not a separate board | n/a |
| 23 | Under 2,300 mg sodium | VERIFIED | kept | FDA Sodium: "limit sodium intake to less than 2,300 mg per day" |
| 24 | Fish is a major allergen | VERIFIED | "one of the 9 major food allergens" | FDA Food Allergies (FALCPA; sesame 9th under FASTER Act) |
| 25 | Cooking steam can trigger reactions | CHANGED | "In a Spanish study of 197 children with fish allergy, 21 had reactions from breathing fish odours or cooking fumes, mostly at home while other people were eating fish" | Crespo 1995 (PMID 7677242) |
| 26 | Scombrotoxin symptoms; not destroyed by cooking | CHANGED | added rash or hives, dizziness; "The fish may not look or smell bad" | Bad Bug Book pp. 207 to 208 (onset minutes to a few hours; tingling or burning, rash or hives, headache, dizziness, palpitation; flushing p. 208; "Cooking, canning, and freezing do not reduce the toxic effects"; tuna, sardines, mackerel named) |
| 27 | CDC severe signs | CHANGED | dehydration signs now "peeing very little, a dry mouth and throat, or dizziness when you stand" | CDC (WebFetch) |
| 28 | Diarrhea more than 3 days | VERIFIED | kept | CDC |

## Unmarked claims reviewed

| # | Claim | Verdict | Final / reason |
|---|---|---|---|
| U1 | White fish give off "far less smell" than oily fish | REMOVED | no source |
| U2 | Salmon and trout "sit in the middle" | REMOVED | no source |
| U3 | Fatty fish are where the omega-3s are | REMOVED | AHA unreadable, FDC rate-limited; now "Don't drop the oily ones ... cook them the covered way" |
| U4 | Table Low/Medium/High smell ratings | CHANGED | ratings replaced with descriptions of what holds the smell in; pan-fried and broiled merged; Ahn 2014: TMA "the strongest odorous compound" when pan-frying mackerel |
| U5 | Overcooking keeps the pan smoking | CHANGED | Ahn 2014: emissions lowest at well-done, TMA highest at overcooked/charred |
| U6 | Canned fish "almost no kitchen smell" | CHANGED | "need no pan and make no cooking fumes" |
| U7 | "My mother, Joan" | CHANGED | "My mother" (Joan is in no persona file; same fix as pescatarian-protein-sources row 31) |
| U8 | Med box: cooking method doesn't change how medicine works | REMOVED | no source |
| U9 | Breaded fillet adds carbohydrate (diabetes) | CHANGED | routing only: "ask whether breaded or sweet-glazed fish changes anything for you" |
| U10 | Recirculating hoods help grease, not smell | REMOVED | no source |
| U11 | Keep the fan running after | REMOVED | no source |
| U12 | Two windows, cross-breeze; one moves far less air | CHANGED | "Open windows while you cook, weather permitting" (EPA) |
| U13 | Fabric holds smell longer; close bedroom doors | REMOVED | no source; bullet cut |
| U14 | "Half the lingering smell" | CHANGED | "Much of the smell that lingers" (unsourced number) |
| U15 | Rinse the sink drain | REMOVED | no source |
| U16 | Simmer lemon or vinegar water; covers smell, harmless | REMOVED | no source |
| U17 | "If the counter smells strong, shop elsewhere" | REMOVED | trimmed for length |
| U18 | Allergy red flags, 911 | VERIFIED | "face" added; FDA list (hives, face/tongue/lip swelling, vomiting, throat swelling, difficulty breathing) |
| U19 | Dana's hood rule | VERIFIED | wife Dana is a Marcus life fact (decisions.md 2026-10-14); "It works. Stop overthinking it." trimmed |
| U20 | Freezer-to-pan skips fridge days | VERIFIED | follows from Barrett and Kwan (storage spoilage) and FSIS (safe from frozen) |

## VERIFY-URL markers (4)

| URL | Result | Action |
|---|---|---|
| FSIS washing-food-does-it-promote-food-safety | 403, no capture | REMOVED (claim removed) |
| EPA indoor-air-pollution-and-cooking | 404 | REPLACED with EPA Improving Indoor Air Quality (200) plus Delp and Singer DOI |
| Placeholder: TMA and acid paper | filled | Barrett and Kwan DOI, Wu PMC9407384, Ahn PMC4245642 (acid half removed) |
| Placeholder: fish cooking vapour allergy | filled | Crespo DOI |

Sources removed as unused or unverifiable: AHA Fish and Omega-3 (unreadable today), FSIS washing, EPA cooking (404).

## Medicine-safety and contract checklist

- One `<aside class="med-note">`; names blood-pressure medicine, diabetes medicine, statins, blood thinners such as warfarin; sends the reader to her doctor or pharmacist; safety sentence word for word, once. Pass.
- No start/stop/change instruction, diagnosis, cure, drug dose or supplement amount (the Bad Bug Book antihistamine treatment not carried over). Pass.
- Sodium: under 2,300 mg, never says add salt. Pass.
- "When to Talk to Your Doctor" lists red flags only. Pass.
- Species named as food: all FDA/EPA Best Choices. Tuna appears only in the scombrotoxin warning. Pass.
- Fish allergy note present; safe cooking temperature 145°F from FDA. Pass.
- No recipes (canned-fish-recipes linked only); not a food list. Pass.
- Internal links: /calculator/ at word 119; is-frozen-fish-as-healthy-as-fresh (published 2027-01-01) and canned-fish-recipes (published 2026-11-17); `related` the same two. Pass.
- No em-dashes; allowed tags only; title 46 chars; meta_description 152 ("signs" to "checks"); excerpt 155. Pass.
- Fields: site pd, author marcus, topic_id P23, category nutrition, date = publish_date = scheduled_date = 2027-01-12, status ready, published false. Pass.
- `generate_pd_site.py --data /tmp/p23work/blog_posts.json --check-only` (temp copy of data/blog_posts.json with this draft appended): "PescoDial post contract ok: 22 ready/published pd post(s) checked", exit 0. data/blog_posts.json not modified. Pass.
