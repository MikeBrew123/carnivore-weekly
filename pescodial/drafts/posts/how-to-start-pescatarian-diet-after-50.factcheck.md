# Fact-check and medicine-safety log: how-to-start-pescatarian-diet-after-50

Checked 2026-12-12. All sources fetched live that day (curl, the official FDC SR Legacy CSV download, Internet Archive captures for the sites that block bots).

**Totals (17 markers: 13 VERIFY + 4 VERIFY-URL, plus 15 unmarked claims checked (rows 4, 19, U1 to U13) = 32 rows): 14 verified, 15 changed, 3 removed.** Zero "[[" left in the file. Final visible word count: 1,568 (validator count, band 900 to 1,600).

Fetch notes:
- USDA SR Legacy CSV (`https://fdc.nal.usda.gov/fdc-datasets/FoodData_Central_sr_legacy_food_csv_2018-04.zip`, 200) for every food value and portion weight. The FDC API (DEMO_KEY) answered the first search calls, then returned OVER_RATE_LIMIT; the search hits (sodium values for 175175, 171985, 173687, 171986, 173709) matched the CSV exactly, and every cited id was confirmed as an `fdc_id` in the CSV.
- Per-serving figure = per-100 g value x grams / 100. 3 oz = 85 g (FDC portion table for 175175, 173709, 171985). Soy sauce 1 tbsp = 16 g (FDC 174277).
- Dietary Guidelines 2025-2030: `https://www.realfood.gov/documents/DGA.pdf` 200, PDF page 6: "The general population, ages 14 and above, should consume less than 2,300 mg per day of sodium." The draft's `dietaryguidelines.gov` homepage (200) only points to RealFood.gov; replaced with the PDF.
- ods.od.nih.gov and acaai.org return 403 to curl. Text read from Internet Archive captures: ODS Omega-3 consumer sheet 2026-11-15, ACAAI Shellfish 2026-11-10, ACAAI Fish 2026-10-15.
- No PubMed/DOI source needed; none linked. No consensus.app links.

## Claim table

| # | Claim in draft | Verdict | Final wording / figure | Source | Arithmetic |
|---|---|---|---|---|---|
| 1 | Fish and crustacean shellfish among 9 major allergens (marker) | VERIFIED | "on the FDA's list of nine major food allergens, listed as two separate allergens" | FDA Food Allergies WYNTK (200): "milk, eggs, fish, Crustacean shellfish, tree nuts, peanuts, wheat, and soybeans" plus sesame as 9th (FASTER Act) | n/a |
| 2 | Fish and shellfish allergies distinct; "reacting to shrimp doesn't automatically mean you'll react to salmon, and the reverse" (marker) | CHANGED | "You can be allergic to one, the other, or both." The "you may still be fine with the other" framing was cut as it nudges an allergic reader to try | ACAAI Fish (archive): "there appears to be no relationship between fish and shellfish allergies. However, an individual can be allergic to both" | n/a |
| 3 | Shellfish allergy can first appear in adulthood (marker) | CHANGED (sharpened) | "Shellfish allergy most often shows up in adulthood" | ACAAI Shellfish (archive): "Shellfish allergies most frequently develop in adulthood but can affect children" | n/a |
| 4 | "talk to your doctor about it before you build your week around it" | CHANGED | Per-section doctor caveat removed; reader told to leave seafood off the plan for now, and an unexamined past reaction moved to the "When to talk to your doctor" list | contract: one safety line | n/a |
| 5 | Canned salmon, sardines, canned light tuna are Best Choices (marker) | VERIFIED | kept | FDA/EPA Advice about Eating Fish (200): "Salmon Best Choice", "Sardine Best Choice", "Tuna, canned light (includes skipjack) Best Choice" | n/a |
| 6 | AHA at least 2 servings a week, particularly fatty fish (marker) | VERIFIED (reworded) | "recommends eating fish at least twice a week, particularly fatty fish" | AHA (200): "Eat fish at least twice a week. The American Heart Association recommends eating 2 servings of fish (particularly fatty fish) per week" | n/a |
| 7 | Serving 3 oz cooked, "about the size of a deck of cards" (marker) | CHANGED | "3 ounces cooked, or about three quarters of a cup of flaked fish". 3 oz confirmed (not 3.5 oz); deck of cards not on AHA page | AHA: "A serving is 3 ounces cooked, or about ¾ cup, of flaked fish" | n/a |
| 8 | Fatty fish (salmon, sardines, trout, herring, Atlantic mackerel) are where most omega-3s are (marker) | CHANGED | "cold-water fatty fish like salmon, sardines, herring and mackerel are the richest food sources of the omega-3s found in fish"; trout dropped (not in ODS list) | ODS archive: "Fish and other seafood (especially cold-water fatty fish, such as salmon, mackerel, tuna, herring, and sardines)" | n/a |
| 9 | Frozen fish usually cheaper, keeps for months, frozen soon after catch (marker) | REMOVED | No primary source fetched for price or freezing at sea; now "wait in the freezer until you need them" | n/a | n/a |
| 10 | Sodium under 2,300 mg/day (marker) | VERIFIED (reworded) | "less than 2,300 mg of sodium a day"; link fixed | DGA.pdf p6 | n/a |
| 11 | Canned and smoked fish sodium "varies a lot between brands" (marker) | CHANGED | Brand claim dropped (FDC has no brand spread); specific USDA figures added: canned pink salmon about 320 mg, canned light tuna in water about 210 mg, smoked salmon about 570 mg, lox about 1,700 mg per 3 oz | FDC 175175 381 mg/100 g; 173709 247; 173687 672; 171985 2,000 | 381 x 0.85 = 324; 247 x 0.85 = 210; 672 x 0.85 = 571; 2,000 x 0.85 = 1,700 |
| 12 | %DV 5% low, 20% high (marker) | VERIFIED | kept | FDA Nutrition Facts Label (200): "5% DV or less of a nutrient per serving is considered low 20% DV or more ... is considered high" | n/a |
| 13 | Anaphylaxis signs needing emergency care (marker) | VERIFIED (reworded) | "These can be signs of anaphylaxis, a life-threatening allergic reaction. Call 911 for those." Listed signs (lip/tongue/throat swelling, breathing trouble, wheezing, hives, dizziness, fainting, vomiting, cramps) all on FDA list | FDA WYNTK: "Face, tongue, or lip swelling ... Swelling of the throat and vocal cords, Difficulty breathing, Loss of consciousness"; "severe, life-threatening allergic reaction called anaphylaxis" | n/a |
| 14 | Low blood sugar: "shaky, sweaty or confused spells" (marker) | CHANGED | "shaky, dizzy or confused"; sweating is on NIDDK's night-time list only | NIDDK (200): "shaky or jittery, hungry, tired, dizzy, lightheaded, confused, or irritable" | n/a |
| 15 | VERIFY-URL dietaryguidelines.gov | CHANGED | replaced with realfood.gov DGA.pdf (200) | n/a | n/a |
| 16 | VERIFY-URL ODS Omega-3 consumer | VERIFIED | 403 anti-bot; archive 2026-11-15 confirms. Link text now "NIH: Omega-3 Fatty Acids, fact sheet for consumers" (the word "Supplements" next to "2,300 mg" tripped the validator's supplement-dose check) | archive | n/a |
| 17 | VERIFY-URL FDA Food Allergies WYNTK | VERIFIED | 200 | fda.gov | n/a |
| 18 | VERIFY-URL FDA Nutrition Facts Label | VERIFIED | 200 | fda.gov | n/a |
| 19 | Generic FDC homepage source | CHANGED | Replaced with 8 specific record links (175175, 173709, 173687, 171985, 174277, 175168, 171956, 175180) | SR Legacy CSV | n/a |
| U1 | "The people who stick with it usually change one meal at a time" | CHANGED | "Changing one meal at a time tends to be easier to keep up than changing everything at once" (no source for a behaviour statistic) | n/a | n/a |
| U2 | "Here's what I've seen work, mostly from watching people I love try to change how they eat" | REMOVED | invented experience framing for Sarah; now a plain statement | contract | n/a |
| U3 | "Most people starting out aim for exactly that in week one" | REMOVED | unsourced; now "That's the whole goal for this part of the plan" | n/a | n/a |
| U4 | Shrimp and cod don't carry much omega-3 | VERIFIED, sharpened | added "USDA lists 3 ounces of cooked salmon with more than ten times the omega-3s of the same amount of cod" | FDC 175168 EPA 0.690 + DHA 1.457 = 2.147 g/100 g; 171956 0.004 + 0.154 = 0.158; 175180 0.015 + 0.015 = 0.030 | 2.147 / 0.158 = 13.6x |
| U5 | "A lot of new pescatarians quietly give up at restaurants" | CHANGED | "Restaurants can feel awkward when you're new to this" | n/a | n/a |
| U6 | "Almost every sit-down restaurant has at least one fish main" | CHANGED | "Many sit-down restaurants" | n/a | n/a |
| U7 | "Cream sauces and soy-based glazes are often where most of the salt is" | CHANGED | "can add a lot of salt. USDA puts one tablespoon of soy sauce at about 880 mg of sodium" | FDC 174277 5,493 mg/100 g, tbsp 16 g | 5,493 x 0.16 = 879 |
| U8 | "By day 14 most people find they're not really thinking about it" | CHANGED | "you may find" | n/a | n/a |
| U9 | Med box: warfarin and leafy greens, vitamin K, keep amount steady | VERIFIED | kept (same ODS vitamin K basis as the shipped dinner-ideas guide) | ODS Vitamin K consumer (archive 2026-11-14, cited in pescatarian-dinner-ideas log) | n/a |
| U10 | Med box statin line "before you change anything about how you take it" | CHANGED | "the same applies: ask your doctor or pharmacist before you change anything" (brief's wording; the old line read as a prompt to alter statin use) | brief | n/a |
| U11 | All species named are Best Choices | VERIFIED | salmon, sardines, canned light tuna, trout (freshwater), cod, shrimp, herring, Atlantic mackerel all "Best Choice". No Choices to Avoid named | FDA/EPA advice (200) | n/a |
| U12 | Pescatarian definition (fish and shellfish plus vegetarian foods; no meat or poultry) | VERIFIED as definition | kept | n/a | n/a |
| U13 | Hidden chicken stock or bacon in soups, beans, risotto | VERIFIED as cooking fact | kept, worded as "sometimes" | n/a | n/a |

## Source URL check

| URL | Result |
|---|---|
| https://www.fda.gov/food/consumers/advice-about-eating-fish | 200 |
| https://www.heart.org/en/healthy-living/healthy-eating/eat-smart/fats/fish-and-omega-3-fatty-acids | 200 |
| https://www.realfood.gov/documents/DGA.pdf | 200 (replaces dietaryguidelines.gov homepage) |
| https://fdc.nal.usda.gov/food-details/{175175,173709,173687,171985,174277,175168,171956,175180}/nutrients | JavaScript app: curl gets the shell with 404, record renders in a browser (same link form as published PD guides). All 8 ids present in the SR Legacy CSV |
| https://ods.od.nih.gov/factsheets/Omega3FattyAcids-Consumer/ | 403 anti-bot; archive 2026-11-15 confirms |
| https://www.fda.gov/food/buy-store-serve-safe-food/food-allergies-what-you-need-know | 200 |
| https://acaai.org/allergies/allergic-conditions/food/shellfish/ | 403 anti-bot; archive 2026-11-10 confirms |
| https://acaai.org/allergies/allergic-conditions/food/fish/ | 403 anti-bot; archive 2026-10-15 confirms |
| https://www.niddk.nih.gov/health-information/diabetes/overview/preventing-problems/low-blood-glucose-hypoglycemia | 200 |
| https://www.fda.gov/food/nutrition-facts-label/how-understand-and-use-nutrition-facts-label | 200 |
| /guides/low-mercury-fish/ (pescodial.com) | 301 to www, then 200 |
| /guides/7-day-pescatarian-meal-plan-weight-loss-after-50/ (pescodial.com) | 301 to www, then 200 |

## Medicine-safety and contract checklist

- Exactly one `<aside class="med-note">`; names blood-pressure medicine, blood thinners such as warfarin, diabetes medicine and statins in plain words; sends reader to "your doctor or pharmacist before you change anything". Pass.
- Required safety sentence word for word, once, inside the box only. Pass.
- Per-section doctor caveat in the allergy section removed. "Doctor" outside the box only in the "When to talk to your doctor" h2 and the forward reference to it. Pass.
- Red-flag section lists anaphylaxis signs with a 911 line, an unchecked past seafood reaction, and low blood sugar signs on diabetes medicine. Pass.
- No start/stop/change-medicine advice, no diagnosis, no cure, no drug doses, no supplement amounts. Never tells reader to add salt. Pass.
- Not a standalone food list: examples sit inside the day-by-day steps; the table is the two-week plan. Pass.
- No invented personal history, clients, quotes or testimonials for Sarah ("people I love" line removed). Pass.
- No em-dashes in any field; allowed tags only. Pass.
- /calculator/ at visible word 152. Internal guide links: 2 (low-mercury-fish 2026-11-03, 7-day-pescatarian-meal-plan-weight-loss-after-50 2026-10-16, both published). `related` matches those two. Pass.
- Title 60, meta_description 152, excerpt 149 chars. Pass.
- Fields: site pd, author sarah, topic_id P15, category meal-plan, date = publish_date = scheduled_date = 2026-12-15, status ready, published false. Pass.
- `generate_pd_site.validate_post` returns no problems; JSON parses; no "[[" left. Pass.

## Open points for the editor

- Word count 1,568 is near the 1,600 ceiling; any additions need matching cuts.
- Cooking notes (salmon and trout forgiving if overcooked, frozen shrimp cooks in a few minutes) are unmarked kitchen guidance, not sourced facts; left as written.

Result: no hard safety violation found. Main corrections: AHA serving wording (deck of cards out), real USDA sodium figures for canned and smoked fish, the unsourced frozen-fish price and freezing claims, the fish/shellfish "you may be fine with the other" line, the invented "people I love" experience line, and the statin sentence in the medicine box.
