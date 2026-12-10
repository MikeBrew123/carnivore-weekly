# Alcohol page upgrade plan, 2026-10-13

**Status: PLAN, waiting on Brew's go. Nothing edited.**
Page: `/blog/2026-06-15-carnivore-and-alcohol.html` (Sarah, published 2026-06-15, 1,320 words).
Source of the idea: reader-question pilot 2026-10-13 (dashboard https://claude.ai/artifact/SmZp6yXj2yruCxi94eV7Dv). "Which drinks are allowed" was the most-asked carnivore theme (36 questions).

## Evidence (CLAUDE.md order)

| step | finding |
|---|---|
| Query / problem | "Can I drink X on carnivore?" (wine, vodka, beer, best alcohol), from YouTube questions and GSC queries |
| Existing CW URL | This page owns it. It gets 316 of 342 alcohol-query impressions on the site (90d). No cannibalization: coffee page 15, others under 10 |
| Impressions | 1,454 (page dimension, 2026-07-13 to 10-11). Monthly: Jul 237, Aug 730, Sep 381, Oct 1-11 126 |
| Clicks | 7 in 90 days. 4 in the last 28 days |
| Position | 14.8 over 90 days, **7.0 over the last 28 days** (improving since the 2026-09-14 electrolyte edit) |
| Intent | Head terms ("alcohol on carnivore") rank ~10. Drink-specific yes/no questions rank 28-36 |
| Demographic fit | Good. Social drinking (wine with dinner, family events) is a real question for the 45-70 reader |
| **Action** | **UPGRADE** |

90-day query detail (query dimension, per-row only, not for totals):

| query | impressions | avg position |
|---|---:|---:|
| can you drink wine on the carnivore diet | 43 | 36.3 |
| can you drink vodka on carnivore diet | 42 | 35.1 |
| alcohol on carnivore diet | 31 | 28.0 |
| carnivore diet and alcohol | 14 | 25.2 |
| alcohol on carnivore | 12 | 10.4 |
| carnivore and alcohol | 11 | 9.6 |
| can you drink beer on carnivore diet | 4 | 28.5 |
| best alcohol for carnivore diet | 3 | 31.3 |

## Diagnosis

The page answers "what happens when you drink" (tolerance, fat burning, hangovers). Searchers ask "can I drink wine / vodka / beer, and which is best". The drink-by-drink answer exists but is buried in the fifth H2 ("Which Drinks Are 'Less Bad'"). That explains both symptoms: drink-specific queries sit on page 3-4, and CTR at position 7 is about 1.6%, low for that position, because the snippet never answers the question asked.

## The one change

Add a short **drink-by-drink quick answer** near the top, under the intro: a small table (wine dry vs sweet, spirits neat, beer, hard seltzer, cocktails/mixers), one plain line each, written by **Sarah** (writer rule), published through `/cw-blog-publish` (edit `data/blog_posts.json`, regenerate, validate). The existing "Which Drinks Are Less Bad" section stays and can point back to it.

Not in this change: the title and meta description. A title rewrite is the natural second step, run only after this one is read.

## Preservation (must not change)

- URL/slug, publish date, `<title>`, H1, meta description
- Every existing H2 and its wording, section order, body copy outside the new block
- Internal links in and out, the calculator CTA block, the image
- Rules the new block must obey: CW no-sweets rule (no sweetener, sugar-free mixer or diet-soda recommendations; plain soda water and neat spirits only), no medical claims, and no dosing. A one-line "check with your doctor or pharmacist if you take medicines" is fine, because alcohol interacts with many of them.

## Measurement

- **Baseline (page dimension, last 28 days to 2026-10-11):** 252 impressions, 4 clicks, position 7.0. 90-day: 1,454 / 7 / 14.8.
- **Read date:** 28 days after the change ships (ship 2026-10-14 means read **2026-11-11**).
- **Win:** clicks up, position holds at 10 or better, and drink-specific queries (wine, vodka, beer) move inside the top 20.
- **Revert:** if position falls more than 3 places or clicks drop to 0 for the window, restore from git.

## Sequencing and overlaps

1. **The 2026-09-14 electrolyte sweep read (due 2026-10-12) has not been recorded yet, and this page was in that sweep (`91963912`).** Record that read for this page first, so the two changes stay separable.
2. EXP-006 (calculator offer card, read ~2026-10-20) is on the calculator page, not the blog. This page's calculator CTA sends negligible traffic, so there is no meaningful confound.
3. Nothing else touches this page in the window: no new internal links to it, no title change.
