# Restaurant cluster consolidation plan, 2026-10-13

**Status: DRAFT, needs Brew's approval (redirects on live URLs). Nothing edited.**
Why: "How do I order carnivore at restaurants / fast food" is the 2nd most-asked carnivore theme in the reader-question pilot (27 questions), and CW splits it across 5 posts. Google indexes some, skips others, and none earns real clicks.

## The five pages (Search Console page dimension; 90d = 2026-07-13 to 10-11, 28d = 09-14 to 10-11)

| page | author | words | 90d impr / clicks / pos | 28d | Google index | inbound links |
|---|---|---:|---|---|---|---:|
| **2026-08-25-order-carnivore-any-restaurant** | Chloe | 1,296 | 123 / 3 / 6.0 | 77 / 1 / 5.9 | Indexed | 5 |
| 2026-06-25-carnivore-restaurant-order | Chloe | 1,019 | 96 / 2 / 13.3 | 33 / 1 / 8.8 | Indexed | 1 |
| 2026-04-06-eating-out-carnivore-community-restaurant-hacks | Chloe | 1,309 | 25 / 0 / 7.7 | 10 / 0 / 7.9 | Indexed | 7 |
| 2026-02-08-restaurant-survival-guide | Chloe | 1,418 | 9 / 1 / 13.2 | 0 / 0 / - | Crawled, not indexed | 10 |
| 2026-04-24-fast-food-carnivore-mcdonalds-egg-hack-survival | Marcus | 1,264 | 0 / 0 / - | 0 | Unknown to Google | 0 |

Four of the five answer the same question with the same structure (universal order, steakhouse, Mexican, Italian, Asian, travel, how to ask). The fast-food page is different: chain-by-chain orders (McDonald's, Chipotle, Wendy's, Subway, gas stations), which matches the reader questions word for word ("can I order just burger patties at McDonald's or Wendy's").

## Recommendation: 3 redirects, 1 page kept separate

| page | action |
|---|---|
| order-carnivore-any-restaurant | **KEEP as the restaurant page.** Strongest on every measure (most impressions, best position, indexed). |
| carnivore-restaurant-order | **REDIRECT** to the keeper. Weaker on impressions (96 vs 123) and position (13.3 vs 6.0). |
| eating-out-carnivore-community-restaurant-hacks | **REDIRECT** to the keeper. 25 impressions, 0 clicks. |
| restaurant-survival-guide | **REDIRECT** to the keeper. Google already dropped it from the index. |
| fast-food-carnivore-mcdonalds-egg-hack-survival | **KEEP as the fast-food page.** It is a distinct problem the keeper doesn't cover. Fix it by linking to it, not by merging it. |

Every redirect goes into a stronger page (CLAUDE.md rule). No existing redirect points at any of the three sources, so there are no chains.

## Step 1 (the one change, ship as one PR)

1. Add 3 rows to `data/redirects.json` plus meta-refresh stubs for the three sources, and set those posts to `unpublished` in `data/blog_posts.json` so they leave the sitemap and the blog index.
2. Repoint every internal link that goes to the three sources (18 links in total) at the keeper, so nothing links into a redirect.
3. Give the fast-food page its first internal links: one sentence in the keeper ("Going through a drive-thru? Here's what to order at each chain.") and links from 2-3 related posts. The keeper's text is otherwise untouched.
4. Run `generate_blog_pages.py --site cw`, `generate.py --type pages`, and `validate_before_commit.py`, then resubmit the sitemap.

**The keeper ranks at position 6, so it must not change:** its URL, title, H1, meta description, opening "short answer" paragraph, and the order of its H2 sections. The only edit is the one linking sentence.

## Step 2 (only after the Step 1 read)

Chloe folds the best unique material from the redirected pages into the keeper: the corn starch warning for wings, the "eat before you go" tip, and the "how to ask without making a scene" script. Marcus upgrades the fast-food page with the reader-question wording. Each gets its own baseline.

## Measurement

- **Baseline (28d to 10-11):** keeper 77 impr / 1 click / pos 5.9. Cluster total over 90d: 253 impressions / 6 clicks.
- **Read 28 days after Step 1 ships.** Success means the keeper's impressions rise toward the old cluster total with position holding at 8 or better, and the fast-food page gets indexed.
- **Revert:** if the keeper's position drops below 10 for the window, restore the three pages from git and remove the stubs.

## Overlaps
None of these pages is in the writers' "fix your worst 3" exercise (restaurant pages were excluded). This doesn't conflict with EXP-006 (calculator page) or the alcohol page plan.
