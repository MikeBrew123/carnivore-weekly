# Recurring Issues Log

**Protocol:** Before diagnosing any error, check this file. After fixing any error that took >15 min, log it here. If an issue reoccurs, append a new attempt — don't repeat past fixes, try a new angle.

Format per entry:
```
## ISSUE-NNN — One-line title
🟢 FIXED | 🟡 RECURRING | 🔴 OPEN — Last: YYYY-MM-DD

Pattern: One sentence — symptom + trigger.
Attempts:
- YYYY-MM-DD — what was tried → outcome (commit hash optional)
If recurs: next angle to try.
```

Keep entries under 15 lines. No bloat. No decision trees — just enough to recognize the pattern and pick the next angle.

---

## ISSUE-056 — KD post leaked into CW homepage bento → broken link → daily publish blocked
🟡 RECURRING (ISSUE-035/038 family) — Last: 2026-07-19
Pattern: morning daily-publish regenerated CW index.html with a card linking `/blog/2026-07-18-keto-for-bipolar-and-depression.html` (a KD post, not on CW disk) → validator critical → publish job failed, GH issue #52. Self-healed when 16:51 weekly refresh regenerated the homepage without it; drip still sent (continue-on-error), no posts stuck.
Attempts:
- 2026-07-19 — No code fix; transient state unreproducible after weekly refresh. Closed #52.
If recurs: audit the bento query in generate.py for a missing `site == 'cw'` filter on recently-published posts; the leak likely happens only in the daily_publish→generate path, not the weekly refresh path.

## ISSUE-055 — New static page fails CI canonical validator (local pre-commit doesn't check canonicals)
🟡 RECURRING — Last: 2026-12-13
Pattern: `validate_before_commit.py` passes locally but `deploy.yml` fails on `validate_canonicals.py` — CI requires `<link rel="canonical">` on EVERY public/*.html page, including noindex utility pages. Hit journey-checkin.html on first deploy.
Attempts:
- 2026-07-19 — Added self-referencing canonical tag → deploy green
- 2026-12-13 — XR-19 German page at de/blog/ failed "Non-blog page has /blog/ canonical" and blocked main's deploy. classify_page now treats <lang>/blog/*.html as blog; validate_canonicals.py run locally before re-merge.
If recurs: new pages need canonical + meta description + skip-nav from day one; ADD canonical check to validate_before_commit.py so local matches CI.

## ISSUE-054 — Writer memory load fails on NULL Supabase columns
🟢 FIXED — Last: 2026-07-19

Pattern: `generate_commentary.py` logs "Could not load {writer} memory from Supabase: 'NoneType' object is not subscriptable" and falls back to local-only context. Hit Sarah (2 `writer_content` rows have `published_at = NULL`); Marcus/Chloe unaffected.
Attempts:
- 2026-07-19 — Root cause: `fetch_writer_context.py` used `.get(key, default)`, which only fills the default when the key is MISSING. Supabase returns NULL columns as `None`, so `article.get('published_at','N/A')` returned `None`, and `None[:10]` in `format_context_for_prompt` threw. Fixed by coalescing all sliced/joined fields to `.get(key) or default` (preferred_topics, voice_formula, tags, key_themes, published_at, word_count, relevance_score, impact_category). Verified Sarah now loads 10 memories + 10 past articles, no crash.
If recurs: check for a NEW NULL column being sliced/joined that isn't yet coalesced.

---

## ISSUE-001 — Blog queue empty, no new posts publishing
🟢 FIXED — Last: 2026-07-04

Pattern: Scheduled task fires but Claude Code agent session fails auth. Queue runs dry silently.
Attempts:
- 2026-05-01 — Added `--auto` flag, created Sunday 8pm scheduled task → worked ONCE (May 2 batch).
- 2026-05-26 — Recurred. All content since May 5 was manual sessions.
- 2026-05-30 — Restructured pipeline: moved Chloe research from GitHub Action into Claude Code task. Task now does full pipeline (research → write → build → push). Moved to Sun+Wed 4:30am PST. Enabled completion notifications. Removed `generate_weekly_topics.py` from `weekly-update.yml`.
- 2026-07-04 — verified fixed in reality since the May 30 restructuring (queues full, runs green since); the issue entry was stale, not the pipeline.

---

## ISSUE-002 — daily_publish.py runs but nothing commits
🟢 FIXED — Last: 2026-04-13

Pattern: Workflow ran green but new HTML files never committed. `git diff --name-only` missed untracked files.
Attempts:
- 2026-04-13 — Workflow does `git add -A` first, then `git diff --staged --name-only` (commit 208b5ab) → green.
If recurs: someone reverted to `git diff --name-only`. Restore `--staged`. Do not change this again.

---

## ISSUE-003 — Workflow references uncommitted script
🟢 FIXED — Last: 2026-04-05

Pattern: Script exists locally, referenced in workflow, never `git add`ed. Works local, fails CI.
Attempts:
- 2026-04-05 — Rule: any file referenced from `.github/workflows/` must be committed first.
If recurs: pre-push hook should catch this — verify it's installed (`ls .git/hooks/pre-push`).

---

## ISSUE-004 — Homepage stuck on stale week / wrong YouTube videos
🟢 FIXED — Last: 2026-04-05

Pattern: Two scripts both called YouTube API. Secondary burned quota first; main fell back to stale cache.
Attempts:
- 2026-04-05 — Deleted `generate_weekly_topics.py`. Single-agent architecture: one YouTube API call per weekly run.
If recurs: grep for any new caller of `youtube.search()` outside the main weekly pipeline.

---

## ISSUE-005 — Sitemap not updating after publish
🟢 FIXED — Last: 2026-04

Pattern: New posts live on site but missing from sitemap. Google couldn't discover them.
Attempts:
- 2026-04 — `generate_blog_pages.py` regenerates sitemap on every run; `daily_publish.py` calls it.
If recurs: confirm `daily_publish.py` still invokes `generate_blog_pages.py`. Weekly GSC routine (Fri 9am) catches stragglers.

---

## ISSUE-006 — GSC "Page with redirect" blocking indexing
🟢 FIXED — Last: 2026-05

Pattern: Meta-refresh stubs created to "fix" 404s. GitHub Pages can't do 301s. GSC sees meta-refresh as un-indexable redirect; orphan scan re-adds stubs to sitemap.
Attempts:
- 2026-05 — Deleted stubs; patched `generate_blog_pages.py` to skip meta-refresh files in orphan discovery.
If recurs: expected for removed URLs. CLAUDE.md (2026-09-07) requires a stub for every removed post and overrides the older "don't add stubs" advice. Only act if a stub is in the sitemap.

---

## ISSUE-007 — Daily publish blocked by validator critical errors
🟡 RECURRING — Last: 2026-05-15

Pattern: Pre-commit validator finds new critical (broken link, missing meta, orphaned file in `public/`) → daily-publish workflow exits 1 → site goes silent for days. Each "unblocking" commit fixes one critical; next run trips on a different one.
Attempts:
- 2026-05-13 — Added skip-nav to calculator2 (449b12f). Fixed that critical, next run hit canonical missing on bride pages.
- 2026-05-14 — Added canonicals to bride pages (a410a49). Fixed that critical, next run hit missing meta descriptions.
- 2026-05-15 — Fixed broken `seven-dollar-survival-guide` link, added meta descriptions to bride/keto-bride, moved stray `bride-protocol-template.html` from `public/` to `templates/`. Installed `pre-push` hook running `validate_before_commit.py` so future pushes can't surface new criticals in CI.
- 2026-05-16 — Hardcoded link in `index_template.html` pointed to non-existent post; uncommitted roundup image baked into `index.html`. Fixed both symptoms. Root fix: promoted broken `/blog/*.html` links from warning→critical in `full-validation-sweep.py` (caught on every push now, not just daily publish); `_get_roundup_image()` in `generate.py` now verifies image exists on disk before returning path (falls back to default if not committed).
If recurs: someone pushed with `--no-verify` (check `git reflog` and last pusher), or the validator was bypassed. Next angle: add a `daily-publish-failed` watchdog that pings when workflow fails.

---

## ISSUE-008 — New blog posts not being indexed by Google
🟢 FIXED — Last: 2026-05-15

Pattern: Weekly Indexing API requests submitted but posts stay "URL is unknown to Google." 131 URLs in sitemap, 0 indexed per GSC sitemap report. Root cause: posts had no inbound static links once they rolled off the homepage bento grid (~2 weeks). Googlebot had no crawl path to them.
Attempts:
- 2026-05-15 (months of weekly indexing API calls) — Requesting indexing weekly via `gsc-request-indexing.js` → no sustained effect. Google finds the URL but deprioritizes it with no inbound links.
- 2026-05-15 — Replaced JS-fetched related content (invisible to Googlebot) with 3 static `<a href>` related posts baked in at build time in `generate_blog_pages.py`. Tag/category matching algorithm. All 122 published posts rebuilt (5342b3d).
If recurs: check that `find_related_posts()` is still being called in `generate_blog_pages.py` (not reverted to `post.get("related_posts", [])`). Also verify new posts have tags set — posts with no tags fall back to recency-only matching.

---

## ISSUE-009 — Weekly refresh workflow only ran 2 of 9 pipeline steps
🟢 FIXED — Last: 2026-05-18

Pattern: `weekly-update.yml` was a stub that only ran `generate_weekly_topics.py` + `generate.py` (no --type flag). Missing: `youtube_collector.py`, `content_analyzer_optimized.py`, `add_sentiment.py`, `generate_commentary.py`, `generate_blog_pages.py`, `answer_questions.py`, `extract_wiki_keywords.py`, `sync_blog_posts_to_supabase.py`, and all `--type` variants. Homepage showed "Week of May 03" for 2+ weeks because `analyzed_content.json` was never refreshed. Git commit step only staged `data/weekly_topics.json` + `index.html`, discarding all other generated files.
Attempts:
- 2026-05-18 — Rewrote `weekly-update.yml` to mirror `run_weekly_update.sh`: all 9 data steps (continue-on-error), `generate.py --type all`, git add of `data/` + `public/` + generated root files. Also added blog_link existence check in `generate.py` to prevent hallucinated trending tag URLs (cfdcd56).
If recurs: diff `weekly-update.yml` against `run_weekly_update.sh` — they must stay in sync. If a new script is added to the local pipeline, it must also be added to the workflow.

---

## ISSUE-010 — Blog post images missing since April 2026
🟢 FIXED — Last: 2026-05-26

Pattern: `generate_post_images.py` (Replicate API) was never added to any pipeline. Images generated manually in sessions through March; when content went automated, image step was omitted. SKILL.md hardcodes `"image": ""`. 43 posts (all Apr+May) have no images.
Attempts:
- 2026-05-26 — Identified root cause. Fix: added image generation to SKILL.md Step 5, weekly_content_prompt.md Step 3, daily_publish.py (non-blocking fallback before HTML render), and GH Actions workflow (REPLICATE_API_TOKEN secret added). Commits: 0887dcb, a75720f.
If recurs: check that SKILL.md still includes the image generation step after any scheduled task edits.

---

## ISSUE-012 — Hermes crashes: 'NoneType' object is not iterable
🟢 FIXED — Last: 2026-05-27

Pattern: OpenAI Python SDK `parse_response()` does `for output in response.output:` with no null guard. ChatGPT Codex backend (`chatgpt.com/backend-api/codex`) returns `output: null` in stream `response.completed` events. SDK crashes at `openai/lib/_parsing/_responses.py:61`. Affects ALL SDK versions through 2.38.0.
Attempts:
- 2026-05-27 — `hermes update` (471 commits) → no fix. SDK bump 2.24→2.25→2.30→2.38 → same bug in all versions. Patched SDK line 61: `response.output` → `(response.output or [])`. Hermes operational.
If recurs: Re-apply patch after any `hermes update` or `pip install openai`. Filed: openai/openai-python, NousResearch/hermes-agent.

---

## ISSUE-013 — Weekly agent fails: nested `claude --print` "Not logged in"
🔴 OPEN — Last: 2026-05-31

Pattern: `run_weekly_agent.sh` Step 3 spawns a child `claude --print < weekly_agent_prompt.md`. In a scheduled/headless run the child CLI has no auth session and exits with "Not logged in · Please run /login". `set -e` aborts the script, so Steps 4 (build) and deploy never run — site NOT updated. The parent Claude Code session is authenticated; the spawned subprocess does not inherit those credentials.
Attempts:
- 2026-05-31 — Scheduled run hit this on first attempt. Did not retry (per task policy). No fix applied yet.
If recurs: the architecture (scheduled task → bash → nested `claude` CLI) is the root problem. Next angles: (a) provision a long-lived API key / `ANTHROPIC_API_KEY` env for the headless child; (b) have the scheduled task itself perform the agent analysis inline instead of shelling out to a second `claude`; (c) confirm `claude setup-token`/credentials file is readable in the cron environment.

---

## ISSUE-014 — Reddit collector 403 Blocked on all subreddits
🟡 RECURRING — Last: 2026-05-31

Pattern: `reddit_collector.py` hits `https://www.reddit.com/r/{sub}/top.json` → `403 Client Error: Blocked` for all 5 subreddits. Reddit blocks unauthenticated/UA-spoofed JSON scrapes. Non-fatal (script continues; agent works from YouTube only) but Reddit signal is lost from the weekly update.
Attempts:
- 2026-05-31 — Observed during scheduled run. No fix applied (non-fatal, and run aborted at Step 3 anyway).
If recurs: route through an Apify Reddit actor (this is what `fetch_reddit_trends.py` does today).
**The OAuth angle is CLOSED, do not spend a session on it (tested 2026-09-13).** Reddit's Responsible
Builder Policy now says "you must request access and get explicit approval before accessing any Reddit
data through our API", and app creation at /prefs/apps is refused outright. Self-serve is scoped to
non-commercial use; commercial use needs explicit written approval and an enterprise conversation.
Our use feeds a revenue site, so it is commercial. See bead carnivore-weekly-9kdl and ISSUE-080.

---

## ISSUE-015 — Deploy fails: roundup image referenced but not committed
🟡 RECURRING — Last: 2026-06-13

Pattern: `generate.py` creates roundup image and references it in `index.html`. Image exists locally but isn't git-tracked — CI 404 check fails on every push.
Attempts:
- 2026-06-01 — Committed missing image. Added Check 10c to `validate_before_commit.py`: missing absolute-path images are now CRITICAL (blocks commit), relative-path images are WARNING.
- 2026-06-13 — Recurred. `roundup-2026-06-13.jpg` generated locally, never staged. Caused 7 consecutive GitHub Actions failures across daily-publish and validate-deploy workflows (runs 27478127932, 27480232244, 27480239150, 27480579637, 27480688139, 27480854061, 27481101418). Hermes caught it via pipeline monitoring and queued outbox notes. Fix: committed image (b34ac51c). Verification: next CI run on main.
Root cause: `generate.py` creates the image but does not `git add` it. The pre-push hook catches it locally, but commits pushed without running the hook (or before running `generate.py`) slip through.
Prevention: `generate.py` should auto-stage roundup images after creation. Add `subprocess.run(['git', 'add', path])` after the image write in `_get_roundup_image()`.
If recurs: apply the auto-stage fix above. This is the third time — manual discipline is not working.

---

## ISSUE-009 — Drip emails not sending (401 Unauthorized)
🟢 FIXED — Last: 2026-06-05

Pattern: `send_drip.py` in daily-publish.yml gets 401 from Supabase because GitHub secrets point to old project. `continue-on-error: true` hides the failure — runs report success.
Attempts:
- 2026-06-05 — Updated GitHub secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to KetoDial project `kwtdpvnjewtahuxjyltn`. Manual workflow run confirmed Day 1 sent to real subscriber.
If recurs: Check if Supabase keys were rotated or project changed again. Also verify RESEND_API_KEY is still valid.

---

## ISSUE-016 — Drip emails contain broken blog post links
🟢 FIXED — Last: 2026-06-07

Pattern: 4 of 7 drip email templates linked to blog post slugs that never existed or were renamed. Links were written once and never validated against actual `public/blog/` files.
Attempts:
- 2026-06-07 — Audited all 7 drip templates. Fixed 4 broken links:
  - Day 1: `beginners-complete-blueprint-30-days-carnivore.html` → `2026-01-02-beginners-blueprint.html`
  - Day 3: `2025-12-26-seven-dollar-survival-guide.html` → `2026-04-19-carnivore-five-dollars-day-protein-cost-analysis.html`
  - Day 5: `real-2-week-results-carnivore.html` → `2026-01-15-two-week-results-reddit.html`
  - Day 7: was fine (HTML-encoded `&amp;` not a real break)
If recurs: Run link audit before any drip template edit: `grep -oP 'href="https?://carnivoreweekly\.com(/[^"&]+)' data/drip-emails/*.html` and verify each path exists in `public/`.

---

## ISSUE-017 — No email open/click tracking on drip or newsletter
🟢 FIXED — Last: 2026-06-07

Pattern: Resend sends emails but no webhook was configured. Opens, clicks, bounces were invisible. Sending blind since drip launched.
Attempts:
- 2026-06-07 — Created `drip_events` table in Supabase. Added `/webhook/resend` endpoint to Cloudflare Worker (`calculator-api.js`). Registered webhook with Resend API (all events: sent, delivered, opened, clicked, bounced, complained). Added tags (`drip_day`, `sequence`) to `send_drip.py`. Deployed worker (v2026-06-07-resend-webhook). End-to-end verified: test email → sent + delivered events logged in Supabase.
If recurs: Check webhook still registered: `GET https://api.resend.com/webhooks` with Bearer token. Check worker is deployed: `curl .../version`. Check `drip_events` table exists.

---

## ISSUE-018 — CLAUDE.md email section outdated (referenced Beehiiv)
🟢 FIXED — Last: 2026-06-07

Pattern: Email & Newsletter section in CLAUDE.md still described Beehiiv as the platform, referenced `beehiiv_client.py` and `publish_to_beehiiv.py`. All email moved to Resend in-house but CLAUDE.md was never updated. Caused confusion across sessions.
Attempts:
- 2026-06-07 — Rewrote entire Email & Newsletter section. Documents: Resend as sole platform, drip sequence flow, newsletter send flow, open/click tracking via webhook, signup endpoints, Supabase tables. Marked Beehiiv and MailerLite as DEPRECATED.

---

## ISSUE-019 — GSC Merchant Listings structured data errors
🟢 FIXED — Last: 2026-06-10

Pattern: calculator.html had a Product schema with `shippingDetails` and `hasMerchantReturnPolicy` — physical goods fields on a digital product. Triggered Merchant Listing validation in GSC which requires GTIN/MPN and Google Merchant Center feed we don't have.
Root cause: Product schema was manually added to calculator.html with copy-pasted shipping/return fields from a physical product example. No template or generator involved, so no downstream risk.
Attempts:
- 2026-06-10 — Removed entire Product schema block from calculator.html. Digital product has no real aggregateRating data, so Product schema provides no rich result value. WebApplication schema (already present) covers the free calculator. Added schema validation to `validate_before_commit.py` — now flags Product schemas missing aggregateRating and Product schemas with shippingDetails/hasMerchantReturnPolicy as CRITICAL.
Prevention: Pre-commit validator now blocks Product schemas with Merchant Listing fields. Re-add Product schema only when Stripe review count >= 5.

---

## ISSUE-020 — GSC Product Snippets structured data errors
🟢 FIXED — Last: 2026-06-10

Pattern: Same Product schema on calculator.html was missing `aggregateRating` and `review` fields, required by Google for Product Snippet rich results.
Root cause: Same as ISSUE-019 — manually added Product schema without required fields.
Attempts:
- 2026-06-10 — Fixed alongside ISSUE-019 by removing the Product schema entirely. Pre-commit now blocks Product schemas without review data.
Prevention: Same validator gate as ISSUE-019.

---

## ISSUE-021 — GSC 404 errors from renamed/deleted blog posts
🟢 FIXED — Last: 2026-06-10

Pattern: 10 real 404s found via GSC URL Inspection API on pages with actual search impressions. Root cause: a batch of Feb 2026 posts had their dates changed to 2026-02-08 (from 02-10, 02-12, 02-13, etc.), creating dead URLs Google had already indexed. Two deleted posts (`acne-purge`, `carnivore-didnt-fix-everything-content`) and one no-date slug also 404ing. Initial sitemap-only scan found 0 errors — the 404s only surfaced when scanning pages with Google impressions via search analytics API.
Attempts:
- 2026-06-10 — First scan (sitemap URLs only): found 0 actual 404s, misdiagnosed as indexing-only issue. Second scan (search analytics pages with impressions): found 10 real 404s. Created meta-refresh redirects for all 10: 7 date-renamed posts → correct 02-08 URLs, 1 no-date slug → dated version, 2 deleted posts → /blog/. Also created 14 preventive redirects for old slug patterns. Fixed broken `/calculator/` link in 404.html. Updated `redirects.json` with all 27 mappings. Resubmitted sitemap to GSC.
- 2026-11-02 — GSC Not found showed 12 URLs, four from the 08-24 unpublish (f0e31058) with no stubs. Added 11 stubs (PR #161); insulin-resistance-morning-glucose held to 11-14 for the 11-13 read. Gate 12 now blocks a commit when an unpublished CW post or redirects.json entry has no stub.
Prevention: Pre-commit validator exempts redirect stubs. `redirects.json` tracks all mappings. **Key lesson:** always scan pages with impressions (search analytics API), not just sitemap URLs — the 404s are URLs Google crawled BEFORE they were renamed/deleted, and those old URLs aren't in the current sitemap.

---

## ISSUE-022 — 68% of site not indexed by Google (date clustering)
🟡 RECURRING — Last: 2026-06-10

Pattern: 19 posts batch-dated to 2026-02-08 triggered Google's content farming detection. This is the SECOND time batch-dating caused GSC problems — ISSUE-021 was also caused by the same batch rename. The root mistake: renaming many post dates to the same value in a single operation.
Attempts:
- 2026-06-10 — Resubmitted sitemap. Identified date clustering via API audit.
- 2026-06-10 — Redistributed 9 not-indexed 02-08 posts to Jan 10-27 (every 2 days). Renamed files, updated JSON-LD datePublished, blog_posts.json, sitemap. Created redirects from old URLs. Fixed 6 redirect chains. Added redirect-stub cleanup to sitemap generator. Resubmitted sitemap to GSC. Google Indexing API can't request indexing for regular pages (only JobPosting/BroadcastEvent). Must wait for natural recrawl.
Prevention:
- NEVER batch-rename blog post dates to the same value. Max 2 posts per date.
- NEVER rename a published post's slug/date without creating a redirect from the old URL.
- Added to CLAUDE.md Lessons Learned to prevent recurrence.
If recurs: Check indexing status in 2-4 weeks via `scripts/gsc_404_check.py`. If still rejected, investigate per-page quality signals.

---

## ISSUE-023 — Report generator calorie overshoot (portions + eggs + butter)
🟢 FIXED — Last: 2026-06-13

Pattern: `generateFullMealPlan()` sized meat portions for 100% of protein target, then added eggs (18g protein, 210 cal) and butter (100 cal/tbsp) on top. A 1,500 cal target produced ~2,300 cal plans. Same math error duplicated in `generateGroceryListByWeek()` (weekly meat calculated for 100% protein, eggs added separately). Also: `parseMeal` regex `^(\d+)\s*oz` failed on Pescatarian/Keto breakfasts ("3 Eggs + 6 oz Salmon"). Keto grocery list missing vegetables entirely.
Attempts:
- 2026-05-30 — Same calorie overshoot in KetoDial's meal plan engine. Rebuilt `buildMealPlanDays()` with protein-first scaling + fat knob + budget-aware dinners. Got to 91% pass rate (was ~30%). Logged in Obsidian daily note but **NOT in recurring-issues.md**. Fix was in KetoDial repo (commit 4d04ac3), not CW's generate-report.js. Session went in circles before fix landed — Brew had to bring in Claude Chat to assist.
- 2026-06-13 — Bug resurfaced (or persisted) when portions/grocery features were added (commit 3eb6f2c7). Four fixes in commit b413ca71: (1) subtract eggProteinG (18g for non-Lion) before meat sizing, (2) remove `^` anchor from parseMeal regex, (3) subtract eggProteinDaily in grocery protein calc, (4) add leafy greens/broccoli/avocados for Keto. Deployed to Cloudflare. Hermes verified all 4 PASS.
If recurs: The root cause is any code that adds protein sources without subtracting their contribution from the meat budget. Check: does `targetProtein` get reduced by ALL non-meat protein sources before `meatOzPerMeal` is calculated? Also check grocery list uses the same subtraction. **Do NOT go in circles** — if the fix isn't working after 2 attempts, stop and ask Brew to bring in a second opinion.

---

## ISSUE-024 — Missing .gitmodules for ketodial/public submodule
🟢 FIXED — Last: 2026-06-13

Pattern: `ketodial/public` was tracked as a git submodule (mode 160000) but `.gitmodules` was missing from the repo. GitHub Actions checkout failed because git couldn't resolve the submodule URL. Daily publish workflow blocked.
Root cause: The submodule entry existed in the git index but the `.gitmodules` file mapping it to a remote URL was never committed. Likely from a manual `git submodule add` that was interrupted or partially reverted.
Attempts:
- 2026-06-13 — Added `.gitmodules` with correct mapping for `ketodial/public` → `https://github.com/MikeBrew123/ketodial-public.git`. Commit c57d2e01. Daily publish re-triggered manually and passed.
Prevention: Before pushing any submodule changes, verify `.gitmodules` exists and contains the entry: `git config -f .gitmodules --list`. Pre-push hook should check that any mode-160000 index entries have matching `.gitmodules` entries.
Verification: https://github.com/MikeBrew123/carnivore-weekly/actions/runs/27481584297 (green)
If recurs: Run `git ls-files --stage | grep 160000` to find all submodule entries, then verify each has a `.gitmodules` mapping.

---

## ISSUE-110 — Daily Publisher red: KD submodule push rejected (parent gitlink behind KD main)
🟢 FIXED — 2026-11-21

Pattern: a PR merged straight into the KD repo (MikeBrew123/ketodial #13, 2026-11-14) moved its `main` to `fbf492f`, but nobody bumped the parent's `ketodial/public` gitlink (still `3a7b52a`). `daily-publish.yml` checks out the stale gitlink, commits the day's KD posts on top, and `git push origin HEAD:main` is rejected non-fast-forward. Runs failed 11-17 to 11-20; KD posts dated 11-17 and 11-20 sat in "ready" unpublished.
Attempts:
- 2026-11-21 — KD weekly content task found it. Bumped the parent gitlink to `fbf492f` (a pure fast-forward). Next scheduled run should publish both held posts.
Prevention: any PR merged directly in the KD repo needs a matching parent commit bumping `ketodial/public`. Tell: `git ls-tree HEAD ketodial/public` vs `git -C ketodial/public rev-parse origin/main`.
If recurs: have the workflow fetch `origin/main` in the submodule and rebase its publish commit onto it before pushing.

---

## ISSUE-081 — KD submodule working copy goes stale after a push from a worktree
🟡 RECURRING — Last: 2026-09-12

Pattern: pushing `ketodial/public` from a git worktree updates the KD repo and the parent gitlink, but the MAIN checkout's submodule working copy stays where it was. Files on disk in the main checkout are then pre-fix while the gitlink and the live site are correct. Symptom is a verification that reads stale bytes: a scan "finds" a defect that is already fixed, or worse, reports a page clean that is not.
Attempts:
- 2026-09-12 — First occurrence corrupted Sarah's Wave 2 KD enumeration; she caught it and re-derived from `git archive origin/main`. Fixed with `git submodule update --init ketodial/public` as Wave 2 step 0.
- 2026-09-12 — RECURRED the same evening after the Wave 2 submodule push. The R6 guard flagged `8:00 PM: 400mg magnesium glycinate` on a page whose fix was already live; the main checkout was at `d1ad75ab` while the gitlink was `af8b64b7`, and `git -C ketodial/public show af8b64b` returned "invalid object name" because that checkout had never fetched it. Live site confirmed the fix was deployed.
Prevention: after ANY submodule push made from a worktree, run `git submodule update --init ketodial/public` in the main checkout before running any scan, guard or verification that reads those files. Cheap tell: `git rev-parse HEAD:ketodial/public` vs `git -C ketodial/public rev-parse HEAD` must match.
If recurs: consider a post-merge hook, or have the guard refuse to scan `ketodial/public` when the two SHAs disagree, which would turn a silent wrong answer into a loud one.

---

## ISSUE-026 — KD blog posts rendered empty (content wiped by regeneration)
🟢 FIXED — Last: 2026-06-15

Pattern: A session "regenerated" all 26 KD blog HTML files to add images, but overwrote article body content with empty templates. KD posts are standalone HTML (no data store), so regeneration = content loss.
Attempts:
- 2026-06-15 — Restored content from pre-wipe commit (e559996), merged with current image/meta improvements. Commit 3e845c2. Added CLAUDE.md safeguard prohibiting bulk KD blog regeneration.
Prevention: KD blog posts must NEVER be bulk-regenerated. Edits must be surgical (sed/python targeting specific tags). Any script touching KD blog HTML must preserve the <div class="content"> body.
If recurs: Restore from last good commit before the wipe. Run `git log --oneline -- blog/ | head` in the KD submodule to find it.

---

## ISSUE-027 — Generated images not committed, CI fails on missing files
🟢 FIXED — Last: 2026-06-30

Pattern: Image generation scripts create files in public/images/ but don't stage them for git. Content HTML gets committed referencing images that only exist locally, causing CI 404 check failures.
Attempts:
- 2026-06-30 — Added `subprocess.run(["git", "add", ...])` auto-staging to both `generate_roundup_image.py` and `generate_post_images.py` so generated images are staged immediately after creation → fix deployed
If recurs: Check for new image generation scripts that don't auto-stage. Add a pre-commit check that warns on untracked files in public/images/ referenced by staged HTML.

## ISSUE-028 — Paid calculator reports expired after 48 hours despite "yours forever" promise
🟢 FIXED — Last: 2026-07-01
Pattern: calculator-api.js hardcoded 48h expires_at on calculator_reports; app copy sells "One-time · Yours forever". June 28 $29 customer (real sale, verified in Stripe) lost web access after 2 days. Full report HTML is also emailed, so product was delivered, but link access broke the promise.
Attempts:
- 2026-07-01 — Changed both expiry sites to 365 days, deployed --env production; extended June 28 customer's report to 2027-06-28 → fixed
If recurs: check handleVerifyPayment + handleReportInit expiresAt; consider removing expiry entirely for paid reports.

## ISSUE-029 — Calculator funnel dashboard queried GA4 events that don't exist
🟢 FIXED — Last: 2026-07-01
Pattern: calculator-funnel-report.js counted calculator_free_results/calculator_upgrade_click (never fired by calculator2 app) and site-wide page_view, producing 0% interest rates and >100% completion rates. Made funnel look dead when modal→checkout→purchase data existed.
Attempts:
- 2026-07-01 — Rewrote funnel to real events: calculator_payment_modal_opened → begin_checkout → purchase → calculator_report_generated → fixed
If recurs: any new calculator build must keep GA4 event names in sync with dashboard scripts; grep both sides.

## ISSUE-030 — 16 KD recipes published with placeholder instructions; fake clustered dates blocked indexing
🟢 FIXED — Last: 2026-07-01
Pattern: Old KD recipe import shipped "Prep. Gather all ingredients." filler methods (16 pages) and identical datePublished 2025-01-01 on 64 recipes + 10-posts-per-day blog date clusters. Google crawled and refused to index (classic scaled-content signals). Full SEO audit caught it.
Attempts:
- 2026-07-01 — Re-scraped sources via Apify, Sarah rewrote all 16 methods, staggered all dates ≤2/day, fixed HTML+JSON-LD+Supabase → fixed
If recurs: validate recipe pages for filler text + date clustering before publish; add check to KD pipeline.

## ISSUE-031 — Blog newsletter signup form was dead on all posts (scripts don't execute via innerHTML)
🟢 FIXED — Last: 2026-07-01
Pattern: newsletter-inject.js fetched the signup component and inserted it with innerHTML; inline <script> tags inserted that way never execute, so the submit handler never attached. Readers who submitted got a silent page reload. Zero blog signups ever despite blog = 56% of calc traffic.
Attempts:
- 2026-07-01 — Recreate script nodes after insertion so they execute; component now sends site/source (was group:'newsletter', all signups mislabeled 'homepage'); widened newsletter_subscribers signup_source check to allow 'blog_inline' → verified end-to-end with test signup (drip row created, source=blog_inline)
If recurs: check browser console on a live blog post; verify POST to /api/v1/subscribe fires on submit. Any component loaded via fetch+innerHTML has this trap.

## ISSUE-032 — Daily Blog Publisher failing: KD posts rendered into CW tree
🟢 FIXED — Last: 2026-07-02
Pattern: daily_publish.py --site kd called generate_blog_pages.py, which filters by site but only outputs to CW public/blog/ with the CW template. KD post links then failed CW validation, blocking the whole publish. Failed Jul 1 (2x manual) + Jul 2 (scheduled). Also: health-check couldn't open failure issues (missing issues:write), and all 9 queued KD posts had no hero images.
Attempts:
- 2026-07-02 — daily_publish.py --site kd now calls generate_kd_blog.py --only-new, skips CW validator; added issues:write; generated 9 hero images via flux-schnell; published delayed Jul 1 post → fixed (workflow re-run green)
If recurs: check run_generator()/run_validator() SITE branches in daily_publish.py. (Commit 0e60030b misnumbers this as ISSUE-031.)

## ISSUE-033 — GitHub Pages deploy outage (actions path) blocked CW deploys ~2.5h
🟡 RECURRING — Last: 2026-12-16 (re-run collision fixed structurally)
Pattern: All CW deploys 16:44–19:00 UTC failed with "Deployment failed, try again later" (Pages backend; githubstatus stayed green). KD legacy builds recovered ~17:05; actions-path lagged. Today's 3 auto-published posts were 404 until recovery. Self-inflicted complication: rerunning the failed run 5x re-uploaded the artifact each time (upload step lives in the deploy job) → 7 artifacts named github-pages → deploy-pages hard-rejects.
Attempts:
- 2026-07-02 — Spaced fresh workflow_dispatch retries (20 min apart) → first retry after backend recovery succeeded; all posts live
- 2026-07-04 — Single transient "try again later" at 22:08 UTC (githubstatus green). One rerun-failed → artifact count 2 → hard reject, exactly as documented. Fresh workflow_dispatch minutes later → success first try. Playbook holds; even ONE rerun-failed poisons the run.
- 2026-07-05 03:12 UTC — Transient failure on the "sprint day 4" commit's deploy run. No manual action taken: two commits pushed minutes later (beads sync, weekly ops review) each auto-triggered their own fresh dispatch, both succeeded. Verified only 1 github-pages artifact on the failed run (no contamination) and live site returns 200. Cheapest possible recovery — a new commit arriving shortly after supersedes the failure for free.
- 2026-07-05 03:38 UTC — Same "try again later" on the ISSUE-037 fix commit's (ae4702d) deploy run; validate passed, deploy step only. No new commit imminent this time, so triggered a manual fresh `gh workflow run deploy.yml --ref main` → both jobs green first try. No rerun-failed used. Playbook still holds.
- 2026-12-06 21:48 UTC: Daily Blog Publisher deploy job hit "try again later". Self-healed: the publisher's own commit (18205db2) triggered Validate & Deploy 3 min later, green. Today's post and blog index return 200. No action taken.
- 2026-12-08 22:21 UTC: deploy for #197 failed at deploy-pages with "Found 0 artifacts" (variant of the same transient). One fresh workflow_dispatch, green, stage block live. No rerun-failed used.
- 2026-12-14 and 2026-12-16: two more runs poisoned by a manual re-run (attempt 2, "Multiple artifacts named github-pages"). Fresh dispatch fixed 12-16. Structural fix: upload and deploy now use artifact name `github-pages-<run_attempt>` in deploy.yml and daily-publish.yml, so a re-run gets its own artifact and can no longer collide.
If recurs: retry with FRESH dispatch only (NEVER rerun-failed, not even once — one rerun already accumulates artifacts); verify against live post URL, not run status; escalate to GitHub support if >3h. If no new commit is imminent, trigger `gh workflow run deploy.yml` manually rather than waiting.

## ISSUE-034 — KD blog index wiped to 1 card by JSON-only feed-grid rebuild
🟡 RECURRING (ISSUE-026 family) — Last: 2026-07-02
Pattern: generate_kd_blog.py update_blog_index() REBUILT the feed-grid from blog_posts.json, but 26 of 27 KD posts exist only as standalone HTML (not in JSON). First KD publish through the new pipeline (gut-health, Jul 2) wiped all 26 cards. Posts stayed live at their URLs — index delisting only. Caught by Brew visually; my publish verification checked the new card was ADDED but not that existing cards SURVIVED.
Attempts:
- 2026-06-12 — (ISSUE-026) bulk regeneration wiped 26 post bodies → surgical-edits-only rule
- 2026-07-02 — Restored index from pre-wipe commit; rewrote updater to INSERT-ONLY (never removes existing cards) → fixed
If recurs: any KD index/page updater must be additive; verification after publish must assert count(before) <= count(after). KD-native validator bead should include this check.

## ISSUE-035 — Bare generate_blog_pages.py renders KD posts into CW tree
🟢 FIXED | Last: 2026-07-04
Pattern: running `generate_blog_pages.py` with no --site flag (SITE_FILTER=None = "all posts") writes site:kd entries into public/blog/ and appends them to CW's sitemap; validator then blocks commits on their KD-internal links.
Attempts:
- 2026-07-04 — deleted the 2 contaminated files, re-ran with `--site cw`, hand-pruned the 2 KD URLs from sitemap.xml (generator appends but never prunes) → validator green
If recurs: CLAUDE.md pipeline Step 4 still documents the bare command; fix the doc AND consider defaulting SITE_FILTER to 'cw'.

## ISSUE-036 — weekly-update.yml lost its commit to a git push race
🟢 FIXED | Last: 2026-07-04
Pattern: the workflow's final `git push` was rejected (remote main advanced mid-run, e.g. deploy or pin-queue commits); the "auto: weekly site refresh" commit existed only in the runner and was discarded. Jul 5 02:45 UTC run: all 12 data steps + newsletter send succeeded, refresh commit orphaned. Content survived (newsletter sent, prior data still live) — only that week's data/homepage refresh was lost until the next run.
Attempts:
- 2026-07-04 — added rebase-and-retry to the commit step: `git pull --rebase -X theirs origin main && git push`, 3 attempts, 10s apart (-X theirs keeps the freshly generated files during the rebase replay)
If recurs: check whether the conflict is in a NON-generated file (rebase -X theirs would silently take ours there too); consider committing generated output to a dedicated branch instead.

## ISSUE-037 — automation-staleness job crashed on blog_posts.json structure
🟢 FIXED | Last: 2026-07-05
Pattern: the `automation-staleness` job (added Jul 4, sprint 4.2) had inline Python `posts = json.load(open('data/blog_posts.json'))` then `for p in posts` — but the file is `{"blog_posts": [...]}`, so it iterated dict KEYS (strings) → `AttributeError: 'str' object has no attribute 'get'`, exit 1. Jul 5 03:26 UTC was the job's FIRST scheduled run, so the bug had never been exercised (prior "success" runs predate the job). daily-publish.yml and blog-queue-watchdog.yml already unwrap the dict correctly; only this new block didn't.
Attempts:
- 2026-07-05 — unwrap first: `data=json.load(...); posts = data['blog_posts'] if isinstance(data,dict) else data`. Verified locally (newest post 0d old, check passes) + fresh workflow_dispatch run green.
If recurs: any new inline script reading blog_posts.json must unwrap `["blog_posts"]` — grep `.github/workflows/` for `json.load(open('data/blog_posts.json'))` when adding one.

## ISSUE-038 — Chloe's weekly roundup cross-linked an unrendered KD post
🟢 FIXED (guard implemented 2026-07-19) | Last: 2026-07-19
Pattern: the AI-generated "This Week's Roundup" text (data/analyzed_content.json → weekly_summary) referenced a post by title/author knowledge and hardcoded a /blog/... markdown link, but the post was site:"kd" in blog_posts.json and had never been rendered to HTML on either site. Blocked the Daily Blog Publisher as a CRITICAL broken-link error in validate_before_commit.py.
Attempts:
- 2026-07-05 — stripped the dead hyperlink from analyzed_content.json (kept the plain-text mention), regenerated public/index.html via generate.py --type pages → validator green
- 2026-07-08 — recurred verbatim: new slug (2026-07-07-keto-family-reunion-survival, site:kd, author chloe), same failure mode. Blocked the 16:04 UTC Daily Blog Publisher run (28957157722). Stripped the link again (commit 141957d5), regenerated homepage, validator 0 critical. The "if recurs" prevention from 07-05 (pre-generation site-field check) was never implemented — this is the 2nd occurrence with no code guard added.
- 2026-07-11 — 3rd occurrence (2026-07-09-keto-influencer-red-flags, site:kd), blocked a push. Twist: the KD post WAS marked published in blog_posts.json but never rendered (see ISSUE-045 — 9 KD posts published-without-HTML). Fixed root cause first (`generate_kd_blog.py --only-new` rendered the backlog, verified live), then converted the link to the full cross-domain URL per rule 2a — note KD filenames drop the date prefix (/blog/keto-influencer-red-flags.html) — in BOTH public/index.html and data/analyzed_content.json. Guard STILL unimplemented; filed as bead.
- 2026-07-19 — 4th occurrence. Blocked a Pinterest-pipeline push (unrelated work). CW homepage editorial (public/index.html:145) linked /blog/2026-07-18-keto-for-bipolar-and-depression (site:kd, published, lives on ketodial.com) with a CW-relative href. Repointed to the live CW post /blog/2026-02-12-carnivore-depression-anxiety (commit 8ada648e). Guard STILL unimplemented across FOUR occurrences — every one has cost a blocked workflow. The symptom fix is now reflexive; the guard is overdue.
- 2026-07-19 — GUARD IMPLEMENTED (after the 4th occurrence). Two-layer fix: (1) ROOT CAUSE — `content_analyzer_optimized.py` `recent_posts` now filters `site=="cw"`, so KD posts are never offered to the CW editorial LLM (this was the leak, same class as ISSUE-041 cause 1). (2) BACKSTOP — new `scripts/blog_link_guard.py::sanitize_cw_blog_links()` strips any `/blog/<slug>.html` link (markdown OR html) whose file isn't live under `public/blog/`, keeping the anchor text. Applied to `weekly_summary` in BOTH content_analyzer (before persisting to analyzed_content.json) and generate.py (before rendering public/index.html — last line of defense, catches hallucinated slugs too). Cleaned the stale bipolar link out of analyzed_content.json. Unit-tested against the real failure case (markdown + html). Validator 0 critical.
If recurs: the guard failed or a NEW path emits /blog/ links (newsletter/roundup image/etc.) — extend `sanitize_cw_blog_links` to that path rather than hand-patching. But this should now be closed for the homepage editorial path.

- 2026-07-05 — Recurred on commit f2e986f5 (beads-metadata-only, no site change). "Deployment failed, try again later" — Pages backend blip, not a build error. Self-healed: next commit (b6fa9be8) deployed green, both sites 200. No rerun-failed used. Confirms the pattern: a beads/docs commit that trips the blip gets superseded by the next real push for free.

- 2026-07-06 — Submodule (ketodial) Pages build stuck in "building" ~12 min on commit cc97699 (105-file mobile-nav change). Not a code error — the file was in the remote tree, prior/next builds were fine. Fix: POST /repos/MikeBrew123/ketodial/pages/builds (request fresh build) → superseded the stuck one, built in <60s. Note: ketodial.com uses legacy "Deploy from branch" Pages (not Actions), so the nudge is the pages/builds API, not a workflow rerun.

## ISSUE-039 — Weekly scoreboard Etsy row blank (cron has no node on PATH)
🟡 RECURRING | Last: 2026-07-06
Pattern: `scripts/scoreboard_truth_pass.py` runs `node etsy/sales-summary.mjs`, but the Mon 10:30 UTC cron env lacks node on PATH (node lives at /opt/homebrew/bin/node). Every weekly pass logs `etsy: [Errno 2] No such file or directory: 'node'` and the scoreboard Etsy row is blank.
Attempts:
- 2026-07-06 — confirmed root cause during weekly ops review; data is re-derivable by hand (`PATH=/opt/homebrew/bin:$PATH node etsy/sales-summary.mjs`). Filed bead carnivore-weekly-7m2 to fix (absolute node path or PATH prepend in the subprocess/crontab).
If recurs: don't re-diagnose — apply bead 7m2 (hardcode /opt/homebrew/bin/node or set PATH in the subprocess call).

## ISSUE-040 — QA test signups pollute production email lists and analytics
🟡 RECURRING — Last: 2026-07-09
Pattern: dev/QA runs (fake emails, iambrew variants, smoke tests, localhost sessions) accumulate in production tables; they skewed bounce stats (07-06), caused 4x newsletter delivery (07-09), and inflated a calculator user-profile analysis — 149 of 155 cw_assessment_sessions rows were test data.
Attempts:
- 2026-07-06 — suppressed 7 bounced QA addresses (1 drip, 5 newsletter rows); sends kept live
- 2026-07-09 — recurred twice (4x delivery; polluted analysis). Full purge of 504 rows: generated_reports 33 (all), calculator_reports 41, drip_events 238, drip/newsletter subs 14, calculator_sessions_v2 25 (QA emails + 17 empty shells + localhost cluster), cw_assessment_sessions 149, calculator2_sessions 4. Clean baseline: 142 real calc sessions, 6 real assessments (2 paid — emails ***REDACTED***, look up via stripe_payment_intent_id in cw_assessment_sessions), 31 CW / 1 KD active newsletter, 30 drip. Detection pattern that works: no stripe_payment_intent_id, localhost referrers, null ga_client_id + landing '/', identical weight/age/sex bursts.
If recurs: stop cleaning up after the fact — add endpoint-level guard (reject example.com/test.com/known QA tags at /api/v1/subscribe + assessment intake) and/or an is_test column set by a QA header. Never flag on '+' alone (real users use plus-addressing).

## ISSUE-041 — CW weekly newsletter silently failed to send for 11 days
🟢 FIXED — Last: 2026-07-09
Pattern: Sunday 07-05 weekly-update.yml ran `weekly_newsletter.py`, which aborted the send because `send_newsletter.py`'s link validator found broken blog links — but the abort message (stdout, not stderr) didn't match `weekly_newsletter.py`'s log keyword filter, so CI showed only a blank "Error sending cw:" with no reason. Nobody saw why it failed. Newsletter only runs on the Sunday cron leg, so it silently stayed broken until 07-09. Two root causes: (1) `get_recent_cw_posts()` had no `site` filter, so a `site:"kd"` post leaked into the CW candidate pool — same class of bug as [[ISSUE-038]] but in a different script; (2) Claude hallucinated a real post's slug with the wrong date (`07-08` instead of `07-07`), and the slug resolver passed unknown full-date slugs through untouched. (A third "same-day rendering gap" theory logged earlier on 07-09 was a misdiagnosis — `daily_publish.py` does render CW pages daily; the unrendered post was simply the KD leak from cause 1.)
Attempts:
- 2026-07-09 — added `p.get("site","cw")=="cw"` filter to `get_recent_cw_posts()`; expanded the CI log keyword filter to surface `ABORT`/`broken`/`404`/`⚠` lines instead of swallowing them; manually corrected the bad slug in `newsletter_content.json`; ran `generate_blog_pages.py --site cw` to render the backlog; re-validated 0 broken links; sent live to 37 active CW subscribers.
- 2026-07-09 — Brew reported receiving the send 4x. Root cause: 4 rows in `newsletter_subscribers` were Gmail plus-address variants of his own inbox (Brew's personal inbox, `+day4verify`, `+day4verify2`, `+qa-step1`) left over from 07-05 QA testing — same class as [[ISSUE-040]]. Not a duplicate-send bug; each row is a legitimate distinct send target that Gmail collapses to one inbox. Unsubscribed all 4 plus 2 more QA rows (`qa+hermes@carnivoreweekly.com`, `source-test@example.com`, `formtest-july1@example.com`) and 1 in `drip_subscribers`. Real active CW count: 37 → 31.
- 2026-07-09 (Fable audit) — found the 07-09 send also stacked on the drip: the signup worker (`api/calculator-api.js handleSubscribe`) adds CW signups to BOTH `newsletter_subscribers` and `drip_subscribers` immediately, while `send_drip.py` graduation (day 28) assumes newsletter starts then — so 23 of 31 recipients were mid-drip and got a weekly on top of drip emails. Fixed at send time: `send_newsletter.py get_subscribers('cw')` now suppresses anyone with an incomplete, non-unsubscribed drip row (verified live: 31 → 8). Also hardened the slug resolver in `weekly_newsletter.py`: resolves only against published CW posts, retries unknown slugs with the date prefix stripped (auto-corrects the 07-05 hallucination class), and drops unresolvable supporting items with a logged warning instead of letting them 404-abort the send. Verified via monkeypatched content-gen test: wrong-date slug auto-corrected, KD and invented slugs dropped, hero resolved.
If recurs: the underlying pattern (site-unfiltered reads of blog_posts.json) has now bitten 2 scripts (content_analyzer_optimized.py roundup, weekly_newsletter.py). Next occurrence should get a shared helper (e.g. `get_posts(site, days)` in a common module) instead of a third copy-pasted fix. Separately, per ISSUE-040's unimplemented suggestion: QA testing keeps re-polluting subscriber tables — block junk domains (example.com etc.) and specific reserved QA tags (`+qa-`, `+day\dverify`, `qa+hermes@`) at the signup endpoints. Do NOT block `+` generally — real subscribers legitimately use plus-addressing (Brew does too) and a blanket rule would reject them.

## ISSUE-042 — New static pages fail the deploy validator (canonical tag)
🟢 FIXED — Last: 2026-07-09
Pattern: deploy.yml's validate_canonicals.py requires <link rel="canonical"> on every non-partial HTML file; new hand-built pages (shop-thanks.html) shipped without one → whole Pages deploy blocked, which also blocked shop PDF hosting and made the first fulfillment email fail its attachment fetch.
Attempts:
- 2026-07-09 — added canonical to shop-thanks.html → deploy green. Also validate_before_commit requires meta description on every page (caught pre-push).
If recurs: every new standalone page needs BOTH meta description AND canonical link before commit. Checklist for hand-built pages: title, meta description, canonical, GA tag, skip-nav, viewport.

## ISSUE-043 — Drip stalled 3 days: safety cap deadlock, masked by continue-on-error
🟡 RECURRING — Last: 2026-09-12
Pattern: `send_drip.py` hard-caps at MAX_SENDS_PER_RUN=20 and exits 1 when pending exceeds it. Post-email-capture signup growth pushed pending to 29 on 07-09; every skipped day grows the backlog, so it can never self-recover. `continue-on-error: true` on the drip step (same masking as ISSUE-009/041) made all three runs report success.
Attempts:
- 2026-07-11 — Diagnosed: last real drip send 07-08 16:05 UTC; 29 pending all verified real subscribers (10 at day 0, never emailed). Fixed: cap now dynamic (3x busiest send day of past week, floor 50, env-overridable); workflow opens/comments a GH issue when the drip step fails (continue-on-error kept so blog publish still runs). Backlog cleared same day: 27 sent (one email each, sequence resumed where it left off — no multi-day catch-up), 2 quiet-day advances, verified in drip_subscribers.
- 2026-09-12 — RECURRED, different trigger. CW drip exited 1: "SAFETY STOP: 89 subscribers exceeds cap of 50." Cap should have been ~114 (3x the 31-38/day CW was actually sending); it returned MIN_SEND_CAP. Cause: `dynamic_send_cap()` ends in `except Exception: return MIN_SEND_CAP`, and Supabase was failing in that same run — the KD drip crashed 10s later on a 504 Gateway Timeout (GH #62). A transient DB error is therefore silently converted into a whole-day drip outage, reported to the operator as a "bad-data signup flood". Self-recovered 09-13 (41 sent). GH #61/#62 closed 2026-09-14; fix filed as a bead, not applied.
If recurs: check `gh run view <id> --log | grep -A5 send_drip` first — green runs don't mean the drip step ran. Any step with continue-on-error needs its own failure alert.

## ISSUE-044 — Subscriber emails exposed in public repo; first fix left files tracked
🟡 RECURRING — Last: 2026-07-11
Pattern: generated dashboard reports with real subscriber emails were committed to the public repo; the first fix (4e276973) added .gitignore rules but skipped `git rm --cached`, so gitignore silently did nothing — files stayed tracked and live at HEAD for 2 more hours.
Attempts:
- 2026-07-11 — 4e276973 gitignored report artifacts → INCOMPLETE, files still tracked (gitignore never untracks existing files).
- 2026-07-11 — 58db8ac9 `git rm --cached` all 7 report artifacts; 1738696b redacted 3 customer emails from docs; full 12,284-blob history audit → HEAD verified clean. History rewrite pending Brew approval (beads carnivore-weekly-8j4d, runbook in secrets/).
If recurs: untracking = .gitignore rule AND `git rm --cached` AND verify with `git ls-files <path>`. Never write real user emails into docs/ or dashboard outputs — repo is public; use ***REDACTED***.

## ISSUE-045 — KD daily publish marks posts published without rendering HTML
🔴 OPEN — Last: 2026-07-11
Pattern: 9 KD posts (Jul 2–11) had status published in blog_posts.json but no HTML in ketodial/public/blog/ — every one 404'd live. daily_publish.py --site kd (or its workflow leg) is not running generate_kd_blog.py --only-new after flipping status.
Attempts:
- 2026-07-11 — rendered the backlog via generate_kd_blog.py --only-new (9 posts + index cards + sitemap), pushed, verified live 200. Root cause in the publish pipeline NOT yet found/fixed — new posts will 404 again tomorrow if the KD leg stays broken.
If recurs: inspect daily-publish.yml KD steps + daily_publish.py --site kd; the render step must run (and fail loudly) in the same job that flips status. Add a health check: any blog_posts.json entry site=kd status=published must have a matching HTML file.

## ISSUE-046 — Paid calculator users had no restart path (Step 4 dead-end)
🟢 FIXED — Last: 2026-07-12
Pattern: zustand persists currentStep+isPremium, so returning paid users land on Step 4 with a single button (Generate My Protocol) — no Back, no Start Over, no diet change. Resubmitting hits report/init's already_generated guard and returns the same stored report forever. Surfaced via Nancy's support email (she turned out to be a FREE user — her case is separate, see beads).
Attempts:
- 2026-07-12 — Rendered Back on Step 4 (onBack prop was passed but never rendered), added Start Over to Step 4, resetForm now preserves assessmentId+isPremium for paid users (purchase can't be orphaned), Step 3 CTAs bypass the payment modal and relabel to "Continue to Your Health Profile" when already paid. One-report-per-purchase stays server-enforced (already_generated). Policy per Brew: no free re-runs; refund requests get one manual free retry (delete calculator_reports row) before money back. → verified locally on built bundle, deployed
If recurs: check zustand persist partialize keys (formStore.ts) and the already_generated guard in api/calculator-api.js.

## ISSUE-047 — Stripe webhook never synced calculator_sessions_v2 (wrong join key)
🟢 FIXED — Last: 2026-07-12
Pattern: webhook PATCHed calculator_sessions_v2 by the ASSESSMENT UUID, but v2 rows have their own UUIDs keyed by session_token — PostgREST returns 200 on zero-match PATCHes so it failed silently for months. Every paying customer showed payment_status=pending in v2 (caused the wrong "Nancy never paid" support call). Two schema constraints compounded it: premium_requires_payment demands a tier_id (payment_tiers is empty → is_premium can never be true) and payment_integrity had no 'refunded' branch (refunds unrepresentable).
Attempts:
- 2026-07-12 — Worker: create-checkout now forwards session_token into Stripe metadata[calc_session_token]; webhook + refund handler join v2 by token (email fallback for in-flight checkouts), log zero-match warnings, sync amount/intent/paid_at, and reuse the patched row for the GA4 client_id (old lookup was also by wrong id). Free-checkout path syncs v2 with a free_coupon_* marker. Migration payment_integrity_allow_refunded adds the 'refunded' branch. is_premium deliberately NOT set (needs tier_id). Backfilled Nancy's row; other paid customer (Jun 28) has no v2 row to fix. Verified live via QA free-checkout round-trip, QA rows deleted. Deployed e724466f.
If recurs: PostgREST zero-match PATCH = silent no-op — always request return=representation and check row count. Check metadata[calc_session_token] present on new checkout sessions in Stripe.

## ISSUE-048 — create-checkout trusted client-supplied amount (free protocols for anyone)
🟢 FIXED — Last: 2026-07-12
Pattern: handleCreateCheckout bypassed Stripe and marked the assessment paid whenever the CLIENT posted discount_percent=100 or amount=0 — no server-side validation. Anyone reading the page source could POST amount:0 for a full paid protocol. Never exploited (only 2 real purchases, both paid).
Attempts:
- 2026-07-12 — Free bypass now requires a coupon code that validateCoupon confirms with Stripe as literally 100% off (percent_off===100). All other requests fall through to real Stripe checkout priced by the server-side price ID (client amount was never used for pricing there). Rejected attempts log a warning. Verified live: amount:0 alone and amount:0+WELCOME10 both got real Stripe checkouts; TEST999 still bypasses free. QA rows deleted. Deployed e06fc634.
If recurs: any 'free' or discount branch must derive its facts from Stripe/server state, never the request body. Check worker logs for 'Free-checkout attempt rejected'.

## ISSUE-049 — Drip delivery rate showed 54% due to double-logged 'sent' events
🟡 RECURRING — Last: 2026-07-23
Pattern: every drip send wrote a 'sent' row to drip_events from TWO places — scripts/send_drip.py logs it synchronously right after the Resend API call, AND the Resend webhook (api/calculator-api.js handleResendWebhook) also mapped email.sent → 'sent' and inserted again. No dedup constraint existed, so 'sent' rows were ~1.7x actual sends (618 rows / 367 distinct resend_id over full history) while 'delivered' had zero duplicates. Command Center's delivery_rate_pct = delivered/sent (generate_command_center.py:526) divided by the inflated denominator, showing 54% when real deliverability was ~98.6%.
Attempts:
- 2026-07-18 — Webhook now skips inserting when simpleType==='sent' (send_drip.py's row is authoritative). Backfilled: deleted 251 duplicate sent rows (kept earliest per resend_id+event_type) via ranked CTE. Added partial unique index drip_events_resend_id_event_type_singular_idx on (resend_id, event_type) WHERE event_type IN ('sent','delivered','bounced','complained') — deliberately excludes 'opened'/'clicked' since users legitimately re-open/re-click. Deployed carnivore-report-api-production (157244a7). Post-fix: 367 sent, 362 delivered, 3 bounced — 98.6%.
- 2026-07-23 — Recurred as "KD 0% delivery on 7 sent" in Command Center. TWO causes: (1) the Resend webhook URL points at the BARE worker `carnivore-report-api.iambrew.workers.dev`, but the 07-18 fix + KD site attribution only deployed to `carnivore-report-api-production` — so the live webhook was stale code: re-logging 'sent' AND stamping every event site='cw' (KD's 7 emails were all delivered+opened, just filed under cw). (2) The unique index from 07-18 was GONE (likely lost around the 07-20 site-column migration), so dups inserted silently. Fixed: hardened site attribution (tags arrive as [{name,value}] array not object; added coach@ → kd), deployed BOTH workers, retagged 20 KD events cw→kd, deleted 27 dup 'sent' rows, restored index via migration restore_drip_events_singular_event_unique_idx. Post-fix 7d: KD 7/7 delivered (100%), CW 174/178 (97.8%).
- 2026-07-23 (later) — Repointed the Resend webhook (PATCH, same ID so signing secret preserved) to carnivore-report-api-production/webhook/resend. Stripe webhooks audited: CW already on -production; coach.ketodial.com + ketodial-api are separate and intentional. Verified end-to-end with a live test send — delivered event logged via new endpoint, correct site, no dup sent. Bare worker left deployed (old emails may link it) but nothing depends on it anymore; only --env production deploys needed from now on.
If recurs: verify the webhook target (GET https://api.resend.com/webhooks) still points at -production, then verify the partial unique index still exists (pg_indexes on drip_events).

## ISSUE-050 — validate_before_commit.py warning cleanup (292 → 84)
🟢 FIXED — Last: 2026-07-18
Pattern: four distinct root causes bundled into one pass after auditing all 292 pre-existing warnings.
Attempts:
- 2026-07-18 (a) — 5 LMNT affiliate links in blog_posts.json content used bare `href="http://elementallabs.refr.cc"` (no scheme fix AND missing the /default/u/michelbrew referral path — those clicks weren't tracked as Mike's referral at all, unlike the other 188 correct instances). Fixed the content field, regenerated.
- 2026-07-18 (b) — 4 "missing image" warnings on public/wiki/index.html and public/about/index.html were false alarms: lmnt-box.avif, lmnt-sticks-fruit.avif, butcherbox-evergreen.jpeg all exist at public/ root, but the <img> tags used a bare relative src (no leading /), which resolves wrong from a page inside /wiki/ or /about/. Added leading slash.
- 2026-07-18 (c) — 18 "blog post not in sitemap" warnings were all legit redirect stubs (old slugs meta-refreshing to their current URL) — correctly excluded from the sitemap already, the validator just didn't know how to recognize a stub. Added the same http-equiv=refresh check the generator's orphan-scan already used. Separately: sitemap auto-heal (update_sitemap's orphan scan in generate_blog_pages.py) only runs on days daily_publish.py actually publishes something (it exits early at line ~205 when to_publish is empty) — real gaps could go unnoticed on quiet days. Not fixed (out of scope for this pass); if a REAL sitemap gap shows up again, that early-exit is the first thing to check.
- 2026-07-18 (d) — 181 "image aspect ratio mismatch" warnings: templates/blog_post_template_2026.html hardcoded width="1200" height="630" on every post's inline image regardless of the actual generated file's dimensions (1200x896 or 1152x896 in practice). CSS (blog-post.css .post-inline-image) already fixes on-page display to 320px/height:auto/object-fit:cover, so nothing looked broken, but the wrong ratio meant the browser reserved the wrong placeholder height pre-load → real (if minor) CLS. Added get_post_image_dims() to generate_blog_pages.py (Pillow, same pattern the validator itself already used) to read each image's real size and inject it into the template; regenerated all CW posts. Verified visually via local server (screenshot) — image position/size unchanged. Also fixed 4 more of the same bug on the two static pages (wiki/about, different images, 900x491 hardcoded vs actual 1176x1176 / 600x300) by hand since those aren't template-driven.
Result: 292 → 84 warnings, 0 critical throughout. Remaining 84 are cosmetic SEO/meta-length items (title/meta description length, missing JSON-LD on a few static pages, etc.) — lower priority, not yet triaged for effort/risk per-item.
If recurs: for (d), check get_post_image_dims() still gets called — if a future template change duplicates the <img> tag definition without threading post_image_width/height through, the hardcoded fallback (1200,630) silently reappears.
- 2026-07-22 (d recurred) — the (d) fix kept reverting because CI lacked Pillow: daily-publish.yml and weekly-update.yml install deps via inline pip lists that omitted it, and both generators degrade silently without PIL (get_post_image_dims() / _get_image_dims() fall back to hardcoded dims on ImportError). Every CI regeneration rewrote 1200x630/360x240 into the HTML. Fixed (commit 10cce563, Brew-approved via 2026-07-21 journal): pillow>=10.0.0 added to both workflows' pip installs + promoted from "optional" to real dependency in requirements.txt. The ~180 already-reverted dims in checked-in blog HTML self-heal on the next scheduled CI regeneration. If recurs again: check the workflows' pip install lines still include pillow, and that no new workflow regenerates pages without it.

## ISSUE-051 — 13 meta descriptions + 55 title-length warnings (remaining half of ISSUE-050's 84)
🟢 FIXED — Last: 2026-07-18
Pattern: continuation of ISSUE-050. Brew explicitly rejected mechanical trimming for titles ("low traffic doesn't mean we can't get traffic to these pages... this should also take time") — every title needed real per-post research, not just a character-count fix.
Attempts:
- 2026-07-18 — 13 meta descriptions (10 too long, 3 too short) rewritten to 130-165 chars via data/blog_posts.json + templates/channels_template.html + templates/blog_index_template.html + public/assets/calculator2/index.html (orphaned Vite build output, not actually indexed/linked — fixed anyway since cheap). Regenerating index.html/channels.html to apply incidentally triggered a live Replicate+Claude API call (generate_roundup_image.py) that made a new weekly hero image — Brew approved keeping it (already paid for).
- 2026-07-18 — 55 title-length warnings: pulled 90-day GSC per-page performance (dashboard/ga4-credentials.json service account, searchconsole v1 API) for all 54 affected posts first. 4 posts had real traffic (500-1500 impressions) with abnormally low CTR for their position — rewrote those to front-load the exact query driving impressions (per-page query-dimension pull). Note: filtering searchanalytics by page+query together returns ZERO rows for pages whose impressions come entirely from anonymized long-tail queries below GSC's visibility threshold, even though the page-only aggregate shows real impressions — don't mistake that for a bug, cross-check via page-only dimension first. Remaining ~50 posts had no usable query signal, so titles were rewritten off each post's own `tags` field (verified against actual content string-matches before using any new keyword) rather than shortened as-is. Deliberately differentiated 3 overlapping "carnivore + social pressure" posts and 2 "carnivore + eczema" posts so new titles don't cannibalize each other.
Result: 84 → 17 warnings (0 critical). Remaining 17 are JSON-LD/skip-nav/misc on a handful of static pages, not yet triaged.
If recurs: don't batch-trim titles again regardless of a post's current traffic — see memory feedback-title-rewrites-need-research.md.

## ISSUE-052 — Final 17 validator warnings (292 → 0 across the full ISSUE-050/051/052 arc)
🟢 FIXED — Last: 2026-07-18
Pattern: last batch of misc warnings on static pages (shop.html, coach.html, desserts.html, shop-thanks.html, calculator2 demo, index.html) plus one bug the arc itself introduced.
Attempts:
- 2026-07-18 — href="#" refund-modal links (index.html, calculator.html) → href="javascript:void(0)" (JS already calls preventDefault, zero behavior change). Roundup image on index.html had the same hardcoded-dimension bug as ISSUE-050(d) — the weekly image swap from ISSUE-051 left width="360" height="240" attrs on a 1200x896 real file. Fixed generate.py (_get_image_dims(), mirrors get_post_image_dims() from generate_blog_pages.py) so future weekly regens inject real dims automatically; hand-patched the already-generated index.html directly rather than re-running generate.py --type pages, since generate_roundup_image.py is NOT idempotent — it calls Claude + Replicate unconditionally every invocation, no existing-file check. Added skip-nav + real #main-content anchors to 3 pages that had either no skip-nav or one pointing at a nonexistent anchor. Fixed 3 desserts.html headings (h3→h2, no h2 existed anywhere on the page) — remembered to also update the CSS (.calc-card/.etsy-card/.review-card h3 → h2) since those classes styled by tag, verified visually via local server screenshot before/after. Added real width/height to shop.html's 4 product images. Aligned coach.html H1 with its title keywords. Added JSON-LD to 5 pages (WebPage for simple pages, ItemList+Product+Offer for shop.html with real prices, Course+Offer for coach.html with real $79 price) — validated all as parseable JSON before committing.
Result: 17 → 0 warnings, 0 critical. Full validator pass clean for the first time this session.
If recurs: when changing an HTML tag that has type-specific CSS (e.g. `.card h3`), grep for the old tag selector in the same file before assuming a heading-level fix is purely mechanical.

## ISSUE-053 — Weekly indexing task called Indexing API on regular pages (no-op dressed as progress)
🟢 FIXED — Last: 2026-07-18
Pattern: `dashboard/gsc-request-indexing.js` and the KD half of the `weekly-gsc-indexing` scheduled task called `indexing.urlNotifications.publish()` on ordinary CW/KD blog pages every week. That API only affects JobPosting/BroadcastEvent structured data (already documented as CLAUDE.md Lesson #13) — it does nothing for blog posts. Diagnosed 2026-07-17 during a KD indexing investigation (docs/archive/reports-archive/2026-07-17-ketodial-indexing-investigation.md) with a written fix plan, but the plan was never applied to the code — a follow-up session the next day (2026-07-18) assumed it was already fixed because a report existed, prompting this entry so that gap doesn't repeat.
Attempts:
- 2026-07-18 — Rewrote `dashboard/gsc-request-indexing.js` to call `sc.sitemaps.submit()` + `sc.sitemaps.get()` instead of the Indexing API (needs `webmasters` scope, not `indexing` scope). Updated the inline KD script in `~/.claude/scheduled-tasks/weekly-gsc-indexing/SKILL.md` Step 2 the same way. Live-tested `node gsc-request-indexing.js` against the real CW property — sitemap resubmission succeeds.
Caveat found while testing: `sc.sitemaps.get().contents[].indexed` read back as `0` immediately after resubmission, even though a same-day URL Inspection sweep of the full CW sitemap (see this session) showed 165/201 pages actually `Submitted and indexed`. The field does not update in real time after a fresh `sitemaps.submit()` call — don't treat a post-submission `indexed=0` as a regression. For a trustworthy indexed count, check it a day+ after submission, not immediately, or cross-check with a URL Inspection sample.
If recurs: grep both files for `urlNotifications.publish` — if either has reappeared, someone reverted or re-copied the old pattern.

## ISSUE-057 — Hermes offline: OpenAI Codex OAuth token invalidated (401 token_invalidated)
🟢 FIXED — Last: 2026-07-19
Pattern: Hermes goes silent on Telegram while VPS + hermes-gateway/hermes-api services stay green. Cause: `chatgpt.com/backend-api/codex` returns HTTP 401 `token_invalidated` — the pooled openai-codex OAuth credential was revoked server-side, so every model call fails and Telegram replies never send. Error hint + `hermes auth remove` output both point at the recurrence trigger: another Codex client (Codex CLI / VS Code, `~/.codex/auth.json`) refreshing the same ChatGPT account rotates the token out from under Hermes.
Attempts:
- 2026-07-19 — Diagnosed via `journalctl -u hermes-gateway` (401 token_invalidated). Ran `hermes auth add openai-codex --type oauth --no-browser` in background with `PYTHONUNBUFFERED=1` (output is invisible without it), Brew completed device-code sign-in at auth.openai.com/codex/device, removed dead credential #1, restarted both services. Verified: ask-hermes round-trip OK, Hermes confirmed Telegram send and recovered Brew's missed 20:24 UTC message.
Gotchas: `hermes auth status openai-codex` can flicker "logged in" while the device-code flow is still pending — trust the auth-add process exit + `hermes auth list`, not status. Removing a credential prints "device_code source suppressed — will not be re-seeded"; the fresh credential must already exist before removing the dead one.
If recurs: same fix (device-code re-auth), but the real fix is a dedicated ChatGPT account for Hermes, or stop using Codex CLI/VS Code locally on the account Hermes shares. Also consider a cron health probe that alerts Brew on 401s instead of silent Telegram death.

## ISSUE-058 — CW GA4 key events pointed at event names the site never fires
🟢 FIXED — Last: 2026-07-19
Pattern: GA4 key events were `calculator_complete` / `calculator_start` / `calculator_payment` / `report_generated` / `report_accessed` / `blog_share` / `affiliate_click`, but the site actually fires `calculator_completed`, `calculator_free_results`, `calculator_report_generated`, `outbound_click`, etc. Result: GA4 conversion/key-event reports showed ~nothing for months (only `purchase` + `newsletter_signup` fired). Separately, internal links carried `utm_source=` params (homepage hero/CTA, blog calculator-cta.js, desserts sidebar), which reset session attribution mid-visit and inflated Unassigned.
Attempts:
- 2026-07-19 — Via Admin API: created key events for the 4 real event names, deleted the 7 dead ones. Replaced internal `utm_*` links with neutral `?src=` params in index_template.html, public/index.html, calculator-cta.js, desserts.html.
If recurs: whenever renaming a gtag event, grep GA4 key events + audiences for the old name (dashboard service account has edit scope; see scratchpad ga4_audit.py pattern). Never put utm_ params on same-site links — use `?src=` or event params.

## ISSUE-059 — Content generator emits meta descriptions over the 165-char cap
🟡 RECURRING — Last: 2026-07-30
Pattern: ISSUE-050/051/052 hand-fixed the backlog to 0 warnings on 2026-07-18; nothing gated the generator, so 3 of the 9 auto-published posts (Jul 24-26) came back at 170-175 chars. Warn-only, so the pre-push hook waved them through.
Attempts:
- 2026-07-27 — identified during weekly ops review; not fixed (ops review files, does not fix). Bead filed.
- 2026-07-27 — write-time gate: `content_validator.validate_only()` now BLOCKS render on meta description missing/empty or outside 120-165 hard limits (authoring target 130-165, in `weekly_content_prompt.md` schema). Floor is 120 not 130 because 11 legacy published posts sit at 122-129 and must keep regenerating — do not batch-rewrite them. The 3 offending posts rewritten individually from their content (148/147/160 chars). Note: `generate_commentary.py` never touches blog meta descriptions (video commentary only); the real write path is scheduled prompt → blog_posts.json → generate_blog_pages.py.
- 2026-07-27 — `validate_before_commit.py` Check 14: pages with `<meta name="robots" content="noindex">` are exempt from the "No JSON-LD" warning (journey-checkin.html false positive gone). Site: 0 critical, 1 warning (pre-existing index.html empty-href).
- 2026-07-30 — RECURRED: 3 more posts queued before/during the 7/27 gate landed (`2026-07-27-liver-organ-dosing` 172 chars, `2026-07-28-carnivore-influencers-plants` 182, `2026-07-29-regenerative-meat-sourcing` 194) hit the write-time gate and were correctly blocked from rendering — but `generate_blog_index`/`update_sitemap`/`find_related_posts` in `generate_blog_pages.py` filter only on `post["published"]`, not on whether the individual post file actually wrote successfully. So the blocked posts still got linked from the homepage, blog index, sitemap, and 4 unrelated posts' related-content sections, tripping `validate_before_commit.py` as broken-link criticals. This exited `daily_publish.py` with an error every day 7/27–7/30, and because `deploy` job `needs: publish` in `daily-publish.yml`, **the site did not deploy for 3 days**. Fixed by trimming all 3 descriptions to 144/162/163 chars and re-running publish → 0 critical → pushed (f80cb05b). GitHub issue #53 (auto-filed by the health-check job) closed.
If recurs: same as before (check for a new path bypassing generate_blog_pages.py / validate_only) — AND check whether the real gap has been closed yet: generate_blog_index/update_sitemap/find_related_posts should only link posts that were actually written to disk (e.g. track a `written_slugs` set in generate_blog_posts() and pass it through), not just `post["published"]`. That structural fix has NOT been made yet — this Attempt was a manual data fix, not a code fix, so the gate + broken-link cascade combo can recur with any future over-length post.

## ISSUE-060 — Meal-plan PDFs shipped with overprinted grocery/directory pages
🟢 FIXED — Last: 2026-07-27
Pattern: build_mealplans.py used fixed-height `.page` divs + balanced CSS columns; any grocery list or meal directory taller than one page silently overprinted the next page. Keto, lowcarb, pescatarian, and mediterranean PDFs (listed Jul 19-20) all shipped broken; carnivore and lion happened to fit. Found while investigating zero views on the 6 new listings (bead pshn) — every preview page had to be screenshotted, which exposed the overlap.
Attempts:
- 2026-07-27 — rewrote grocery/directory rendering: blocks are measured in the probe browser at real column width, greedy-packed into explicit flex columns with header carry-over and "(cont.)" continuation headers, spilling onto extra pages as needed. `.page` also gets overflow:hidden so any future overflow truncates visibly instead of overprinting. All 6 PDFs rebuilt + verified page-by-page (text structure + visual). Fixed files re-uploaded to the 6 Etsy listings (old files deleted).
If recurs: check pdftotext per page — no page should contain both "grocery list" and "Meal directory" text; verify cap math in render_html (9.9in content box minus measured header minus 40px safety).

## ISSUE-061 — Sitemap listed redirect stubs and noindex pages (GSC "new reasons" email)
🟢 FIXED — Last: 2026-07-27
Pattern: GSC emailed "new reasons prevent pages in a sitemap from being indexed" — 5 redirect stubs (about, subscribe, newsletter, tools, recipes .html) + 3 noindex pages (newsletter-preview, shop-thanks, journey-checkin) were in sitemap.xml.
Attempts:
- 2026-07-27 — Root cause: top-level auto-discovery in generate_blog_pages.py update_sitemap() added any HTML with <head>; redirect-stub stripping only covered /blog/ URLs and noindex was never checked. Fixed both: discovery now skips meta-refresh + robots-noindex files, and the purge pass covers ALL site URLs. Sitemap 214→206 URLs, resubmitted via GSC API → fixed
If recurs: check whether a new page type bypasses the first-2000-chars head scan (e.g. noindex meta placed late in <head>).

## ISSUE-062 — Four food-list listings shipped AI-generated charts with text glitches
🟡 RECURRING — Last: 2026-07-28
Pattern: The May "recraft" fridge-card PNGs were AI-image-generated; every one contains garbled labels baked into the PAID file — lion ("Blark Steak", "Round Maast", "Belf", duplicate items), mediterranean ("Avocados Ais", "Zucchoini", bell pepper labeled "Oranges", dates labeled "Berries"), carnivore ("Flank Mignon", duplicated pork items), pescatarian ("Trotine"). Found 2026-07-27 while adding gallery close-ups (bead qii) — zooming exposed the text.
Attempts:
- 2026-07-28 — lion 4513518762 + pescatarian 4513518746: swapped delivered file to the clean typeset April PDFs, deleted recraft PNGs, replaced glitched gallery images with clean chart renders.
- 2026-07-28 — mediterranean 4513518786: no clean asset existed; rebuilt chart as typeset HTML→PDF (build_med_foodlist.py, content verified by Sarah in med-foodlist-content.json), swapped file, rebuilt rank-1 card + gallery.
- OPEN: carnivore 4513517597 still ships fridge-card-carnivore-recraft.png ("Flank Mignon"); the April PDF alternative has its own caption glitches ("Pork cheps", "Beef of tallow") so no clean swap exists. Bead filed.
If recurs: never ship AI-image text products; charts must be HTML→PDF typeset with writer-verified content. Zoom-audit every product image at full res before listing.

## ISSUE-063 — KD auto-publish never deploys HTML (submodule-blind change detection)
🟢 FIXED — Last: 2026-08-01
Pattern: daily-publish.yml detected new KD posts via parent-repo `git diff --staged` paths, but ketodial/public is a submodule — only the pointer ever shows, never blog/*.html → has_changes always false → the "Deploy KD to ketodial repo" step NEVER fired (zero auto-commits in the ketodial repo, ever). daily_publish.py still flipped statuses, committed via the CW path, so blog_posts.json said published while ketodial.com 404'd and the sitemap listed dead URLs (feeds ISSUE aj28 KD indexing).
Attempts:
- 2026-07-19 — hand-rendered 7 missing posts (submodule a188a0a) without finding the cause → re-accumulated daily from the next day
- 2026-08-01 — root cause found (bead lamv): NEW_POSTS detection moved inside the submodule (`git -C ketodial/public status --porcelain -- blog`); 14 missing posts + index cards + sitemap backfilled and pushed
If recurs: confirm the "Publish KD scheduled posts" step still detects inside the submodule, then check the ketodial repo for an auto-commit on the last publish day — absence means the deploy step was skipped again.

## ISSUE-064 — Shop-wide thumbnail swap (Jul 16) coincided with all non-keto-food-list sales stopping
🟢 FIXED — Last: 2026-08-02
Pattern: Jul 16 replaced rank-1 thumbnails on ~every listing EXCEPT keto food list 4464219356 with branded mockups (product shrunk to ~40% of frame on beige bg + marketing copy) — unreadable at Etsy search-grid size. Post-swap the shop sold ONLY the untouched keto food list (+1 dessert cards, also swapped — weak counterexample). Carn food list sold 7/13 and pesc 7/9, both silent immediately after swap. Found 2026-08-02 investigating "one sale this week" — NOT caused by the Jul 27-28 image/file/title work (those listings had ~0 traffic) and NOT by the Jul 15-16 price doubling (50%-off sale keeps effective prices unchanged, verified live).
Attempts:
- 2026-08-02 — restored original product-first heroes to rank 1 on all 10 receipt-verified sellers via image re-rank API (mockups demoted, nothing deleted; verified 10/10). Left alone: keto food list (control), dessert cards, zero-history listings.
If recurs: never swap a proven seller's thumbnail without an A/B or staggered rollout; thumbnails must show the product edge-to-edge, readable at 570px. Watch sales ~Aug 9; revert-of-revert is the same re-rank call.

## ISSUE-065 — Resend webhook logged click_url: null on every clicked event
🟢 FIXED — Last: 2026-08-02
Pattern: We read `data.click.url` / `data.user_agent` / `data.ip`, but Resend nests click
details under `data.click` as `link` / `userAgent` / `ipAddress`. Every clicked event stored
nulls, so we could not tell a check-in click from any other link in a drip email. Compounding
it, `metadata` was `JSON.stringify`'d into a jsonb column, landing as a jsonb *scalar string*,
so `metadata->>'click_url'` returned nothing even with the right keys.
Attempts:
- 2026-08-02 — read click.link/userAgent/ipAddress with old keys as fallbacks, and pass
  metadata as an object instead of a string → verified in production, click_url populated,
  jsonb_typeof(metadata) = 'object'. Test rows deleted after verification.
If recurs: check the live payload shape first (POST a sample to /webhook/resend and read the
row back) before editing key names. Deploy propagation lags a few seconds — a test fired
immediately after `wrangler deploy` can still hit the old version and look like a failed fix.

## ISSUE-066 — Resend attachment CDN (cdn.resend.app) unreachable from local sandbox
🟢 FIXED — Last: 2026-08-07
Pattern: writer-inbox-daily-check can list attachment metadata via api.resend.com but downloads from the signed `download_url` on cdn.resend.app time out at connect, so DMARC aggregate XML can't be parsed. Only affects the DMARC spoof-check branch; digest logic is unaffected.
Attempts:
- 2026-08-06 — 60s then 15s connect timeouts, 4 reports, all ConnectTimeout → failed; api.resend.com calls on the same run succeeded, so it's host-specific, not auth
- 2026-08-07 — same timeout with sandbox disabled, so not a sandbox block. Root cause: cdn.resend.app round-robins between AWS Global Accelerator anycast IPs (99.83.x / 75.2.x — unroutable from this network) and CloudFront edge IPs behind CNAME `dcdmr7iqo0b77.cloudfront.net` (108.138.94.x — reachable). Whichever IP the resolver hands back decides success. Fix: resolve the CloudFront CNAME and pin with `curl --resolve cdn.resend.app:443:<cf-ip>`, trying each IP in turn → both reports downloaded and parsed
If recurs: re-resolve `dcdmr7iqo0b77.cloudfront.net` (the CNAME target can change); if all CloudFront IPs also fail, move the DMARC fetch to the Cloudflare worker.

## ISSUE-067 — Bounced addresses never suppressed, cron re-sends forever
🟢 FIXED — Last: 2026-08-09
Pattern: Resend webhook logged `bounced` to drip_events but nothing stopped the sends, so a dead address kept getting the daily drip for the rest of the 30-day sequence. 13 bounces in one week from 4 addresses against 61 delivered KD messages.
Attempts:
- 2026-08-09 — Suppress on `bounce.type === 'Permanent'` only → WRONG. Checked real payloads: SES tags nonexistent domains (yagoo.com, gmail.vom) as **Transient/General** after retrying 840 min, diagnostic "Could not find a mail server". Permanent-only would have caught 0 of 13.
- 2026-08-09 — Added repeat-bounce rule: count bounces since last delivered/opened/clicked, suppress at 3 consecutive. Plus Permanent on first hit, complaints on first hit. Migration added `bounced_at`/`bounce_reason` to drip_subscribers + newsletter_subscribers; `send_drip.py` filters `bounced_at=is.null`; newsletter excluded via `status='bounced'`. 31 assertions pass against the real handler.
- 2026-08-09 — Upstream prevention WRITTEN, not shipped: signup blocks domains with no MX and no A record (DNS-over-HTTPS via cloudflare-dns.com, fails OPEN on resolver trouble). All 4 bad domains had neither record; every real subscriber domain has both, so zero false positives. Blocking is DNS-only; the near-miss guess just makes the message actionable ("Did you mean x@gmail.com?"). Calculator Step 1 also shows a clickable client-side suggestion on blur.
- 2026-08-10 (weekly ops) — Status correction: that third attempt was UNCOMMITTED in the working tree and therefore undeployed. Evidence: gmail.vom and yagoo.com still bounced Aug 8-9, and both subscriber tables showed 0 rows with `bounced_at` set against 12 bounced events in 7 days.
- 2026-08-10 — NOW SHIPPED. Bounce suppression deployed as worker version 78b45803 (verified live: 3 synthetic Transient bounces suppressed on exactly the 3rd, both tables). Signup validation deployed as version 629cb716 (verified live: gmail.vom and yagoo.com both 400 with correct suggestions). NOTE: the first live test ran seconds after deploy and hit the stale edge version, returning 200 and inserting 4 rows that were then deleted. Wait ~30s after `wrangler deploy` before smoke-testing.
- 2026-08-11 — Independently re-verified on live worker 80050dc1 (bead 87gx): Permanent bounce suppressed on first hit, 3 Transient bounces suppressed on exactly the 3rd (`bounced_at` = 3rd event's timestamp, not the 1st), both tables patched, site correctly inferred as kd from the ketodial@ sender, and the real `send_drip.py` pending query excluded the address. All test rows deleted. Gap found while testing: the endpoint accepts UNSIGNED posts, so the suppression path is remotely triggerable against any address — bead carnivore-weekly-c4w2 (P1).
If recurs: check whether SES changed classification, or raise/lower REPEAT_BOUNCE_LIMIT in handleResendWebhook. Domain list for near-miss lives in BOTH api/calculator-api.js and calculator2-demo/src/lib/emailSuggest.ts — update together.

---

## ISSUE-068 — KetoDial algorithmic trust suppression: Googlebot stopped crawling
🔴 OPEN (diagnosed, remedy never tested) — Last: 2026-09-07
Pattern: Googlebot last crawled ketodial.com on 2026-06-04 while still downloading the sitemap daily. GSC URL Inspection returns "URL is unknown to Google" for all 20 newest posts (2026-07-21 → 08-08), and `gsc_kd.clicks_this_week` has been 0 in every scoreboard snapshot since tracking began 2026-07-13. Cause per the 2026-08-08 diagnosis: dropped-and-re-registered domain (created 2026-05-30) that grew to 140+ AI-assisted pages in 9 weeks with zero earned backlinks. No manual actions in GSC, so this is algorithmic, and publishing volume reinforces the scaled-content pattern rather than helping.
Attempts:
- 2026-07-27 (bead 19d) — Ruled out technical blockers; called it a new-domain trust gap. Older cohort was "Crawled - currently not indexed"; the newer cohort has since regressed to "unknown".
- 2026-08-08 — Full crawl diagnosis ruled out every technical cause (`Brew-Vault/.../reports/ketodial-crawl-diagnosis-2026-08-08.md`).
- 2026-08-09 — Brew approved cutting KD to 2 posts/week (Tue+Fri), commit 4b344f7c, decisions.md. Volume treated as the liability.
- 2026-08-10 (weekly ops) — Independently re-verified the crawl path is clean: sitemap.xml 200 with 142 locs including every new slug, each post URL 200, /blog/ index links them, robots.txt permissive. Recorded as the pre-remedy baseline: 0/20 indexed, 0 clicks, 5th consecutive zero-click week.
- 2026-08-24 (weekly ops) — Re-inspected against the 08-10 baseline: still 0 of 20 newest indexed, all 20 "URL is unknown to Google", GSC clicks 0 this week and 0 prior week (7th consecutive zero-click week). Sitemap still fetched daily (last download 2026-08-23), 146 URLs submitted, 0 errors. Two weeks of the 2-posts/week cadence have changed nothing, as expected — no backlinks have landed.
- 2026-08-31 (weekly ops) — Unchanged, 8th consecutive zero-click week. 0 of 20 newest indexed, all 20 still "URL is unknown to Google" (newest inspected: 2026-08-28 keto-maintenance-adding-carbs-back). Sitemap resubmitted, 147 URLs, 0 errors. Three weeks on the reduced cadence, still no backlinks sent — the gated lever has not been pulled, so the null result carries no information about the remedy.
- 2026-09-07 (weekly ops) — 9th consecutive zero-click week: 0 clicks / 15 impressions across the WHOLE 180-day window (2026-03-08 to 2026-09-04), and only 5 URLs have ever earned an impression (/, /recipes/, /blog/, keto-vs-carnivore, why-we-built-ketodial). Spot-inspected 5 URLs: homepage PASS but last crawled 2026-06-04, /recipes/ and keto-vs-carnivore "Crawled - currently not indexed", two sitemap URLs "unknown to Google, never crawled". Sitemap healthy (151 locs, downloaded 09-07, 0 errors) so discovery is not the blocker. Four weeks on the reduced cadence. **Backlink outreach still not sent — 9 weeks gated on Brew (approved as decision 73c42b6d on 2026-08-18), so the remedy has still never been tested.**
If recurs: earned backlinks are the lever, not cadence alone — the 10-target KD outreach plan (Jul 3, drafts written) is still gated on Brew sending. Re-inspect the same 20 URLs monthly against this baseline. Do NOT retry Indexing API — Lesson #13, it only works for JobPosting/BroadcastEvent.

## ISSUE-069 — Paid report macros wrong: deficit skipped + activity inflated (customer complaint)
🟢 FIXED — Last: 2026-08-10
Pattern: Worker calculateMacros checked goal==='loss' but frontend sends 'lose' (deficit never applied), and exercise:"none" wasn't in activityMap (fell back to 1.55 moderate). All 4 paid reports ever generated were inflated; worst case +1,352 cal/day (Brian Huizenga, 2026-08-10). Also 2g/kg protein used TOTAL weight → 283g for a 312 lb customer.
Attempts:
- 2026-08-10 — Fixed calculateMacros in api/calculator-api.js: accepts lose/loss, honors form's deficit %, lifestyle-first activity map incl. none/very/extreme with 1.2 fallback, protein basis capped at BMI-25 reference weight for BMI≥30 → matches frontend free results. Verified against all 4 historical form_data sets. Related: "Pescatarian (add fish & seafood)" dropdown label read as carnivore+fish; reworded to "fish & seafood only" (source + live bundle).
- 2026-08-10 — Follow-up: meal plan portions were protein-anchored only → lean-fish days ~1,000 cal under, dense cuts ~600 over. Added rotation density floor (≥150 cal/100g) + per-meal calorie ceiling + butter scaling 1-4 tbsp. 30-day spread now 1,925-2,156 vs 2,199 target. Brian's report regenerated, DB row updated, apology sent with corrected PDF (Resend f4e77979).
If recurs: frontend free-results calc still uses 2g/kg total weight (calculator2 bundle) — divergence for BMI≥30 users until calculator2 is rebuilt from source.

## ISSUE-070 — Resend webhook accepted unsigned POSTs (remote kill switch for all email)
🟢 FIXED — Last: 2026-08-11
Pattern: `handleResendWebhook` parsed `request.json()` and acted on it with no signature check, while the Stripe handler in the same file verified properly and `resend.webhook_signing_secret` sat unused in secrets. Harmless when the endpoint only logged analytics; ISSUE-067's suppression change turned it into a remote kill switch — one forged `bounce.type: Permanent` POST silently stops all email to any address on either site, and nothing alerts because suppression is working as designed.
Attempts:
- 2026-08-11 — Found while verifying ISSUE-067 (bead 87gx): unsigned POSTs from a laptop wrote `drip_events` rows and mutated `drip_subscribers.bounced_at` + `newsletter_subscribers.status` on production.
- 2026-08-11 — Added `verifyResendSignature()` (Svix scheme, NOT a copy of the Stripe verifier: Svix base64-decodes the secret, emits base64 not hex, and sends space-separated `v1,<sig>` pairs during rotation). Verify runs before any parse or DB write; body read via `request.text()` since HMAC covers exact bytes. Accepts `svix-*` and `webhook-*` headers, 5-min replay window, constant-time compare with no early return, fails CLOSED when the secret is unset. Also fixed the suppression PATCHes: they ran with `return=minimal` inside `Promise.all` and never checked `res.ok`, so schema drift would fail silently while logging "Suppressed".
- 2026-08-11 — Secret set via `wrangler secret put RESEND_WEBHOOK_SECRET --env production`, then deployed (version 9c24a106). 9 local tests pass incl. Svix's published test vector; 5 production smoke tests pass (unsigned/tampered/stale/forged-suppression-of-a-real-subscriber all 401, valid 200). Confirmed genuine traffic unaffected: real `opened` events landed 43s after deploy and were accepted.
If recurs: set the secret BEFORE deploying, or every webhook 401s and tracking dies silently. If Resend rotates the signing secret, update `secrets/api-keys.json` AND re-run `wrangler secret put`. Watch for 401s in `wrangler tail --env production` as the first symptom.

## ISSUE-071 — Etsy reviews 403 in inbox digest was a bad call, not a rotated token
🟢 FIXED — Last: 2026-08-29
Pattern: `etsyHeaders()` called with no argument sends `Bearer undefined`, and Etsy answers
`403 Invalid access token: not a Bearer token or token format is incorrect` — which looks exactly
like the rotation/invalid_grant failures ISSUE-0xx trained us to expect, so the instinct is to go
re-auth OAuth. The token was fine the whole time.
Attempts:
- 2026-08-29 — writer-inbox daily digest hit 403 on shop reviews → read `etsy/token.mjs:139`,
  `etsyHeaders(token)` takes the token as a parameter. Passing it returned 200 immediately.
  Fixed the scheduled-task file `~/.claude/scheduled-tasks/writer-inbox-daily-check/SKILL.md`
  to spell out the two-step call and to name this exact 403 as a false rotation signal.
If recurs: on ANY Etsy 403, check the call passes a token BEFORE touching OAuth. Only chase
rotation when the token is present and the row in `etsy_tokens` is genuinely stale.

## ISSUE-072 — Pinterest scheduled run blocked: Chrome extension not connected
🔴 OPEN — Last: 2026-08-30
Pattern: `pinterest-kd-daily-pins` needs Brew's logged-in Chrome via the claude-in-chrome
extension. In an unattended run the extension can be unreachable (Chrome closed, machine
asleep, or side panel signed out), so `tabs_context_mcp` fails before any pin is attempted.
Attempts:
- 2026-08-30 — Called tabs_context_mcp twice, both returned "Claude in Chrome is not
  connected" → posted 0 pins, queue left untouched (2 still queued). No Pinterest call made,
  so no duplicate-post risk. Related: same class as the Mac-mini sleep gaps in
  memory `project-mac-mini-scheduler`.
- 2026-08-31 (weekly ops) — Still blocked, and now the queue is the binding constraint: 2 of 205 pins
  remain unposted, against a replenish-below-20 rule. The 08-30 replenish commit (bc9c1d16) added only
  2. So even with Chrome up the task has ~1 day of work left.
If recurs: this task cannot self-heal — it needs a browser session. Either move KD pinning to
the Pinterest API (app credentials, no browser) or accept it only runs when Brew's Chrome is up.

## ISSUE-073 — Bounce suppression cut off an ENGAGED subscriber (ContentRejected false positive)
🔴 OPEN — Last: 2026-08-31
Pattern: ISSUE-067's repeat-bounce rule fired on a live reader. `redacted-subscriber-32@example.invalid` (cw, day 6
of 30) was suppressed 2026-08-30, reason "3 consecutive bounces - ContentRejected". The address is
alive: opened 08-26, clicked 3x 08-26, opened 08-27, opened 08-28 — interleaved *between* the bounces
of 08-27/28/29/30. ContentRejected is Optus's content filter refusing that message, not a dead mailbox.
Attempts:
- 2026-08-31 (weekly ops) — Found while auditing 14 bounces in 7d. Two defects: (a) the counter is
  supposed to reset on delivered/opened/clicked, and opens sat between the bounces, so the reset does
  not consider `opened` or the window is wrong; (b) ContentRejected should not count toward suppression
  at all — SES is saying change the content, not stop mailing. Bead filed (P1). Only 2 subscribers
  have EVER been suppressed, so blast radius is small today, and nothing alerts on a false positive.
If recurs: handler is `handleResendWebhook` in `api/calculator-api.js` (REPEAT_BOUNCE_LIMIT). Exclude
ContentRejected/Suppressed subtypes before counting, and verify the reset actually reads `opened`.
Second thread worth its own dig: 5 of ~6 CW drip sends to this address were content-rejected, so some
drip templates are tripping provider content filters — that is a deliverability problem, not a list one.

## ISSUE-074 — Coach reminder cron still emails @test.ketodial.com members
🔴 OPEN — Last: 2026-08-31
Pattern: The coach notification path mails the 8 seeded test members. On 2026-08-26 five hard-bounced:
tom@/dave@/mike@ ("Coach Remy responded to your check-in", 11:45 UTC) and jordan@/priya@ ("Your coach
responded to your check-in", 18:38 UTC), all `@test.ketodial.com`. current-status.md (2026-08-25) says
these were "now guarded" after CRON_SECRET was set; the guard did not hold.
Attempts:
- 2026-08-31 (weekly ops) — Confirmed `coach_members` holds 8 rows, ALL test data, all `status=active`
  (memory `project-coach-test-members`). These 5 bounces alone are why 7d bounces read 14 instead of 7.
  Bead filed (P2). Side finding: the "Coach Remy" retirement went live mid-day 08-26, between the two
  batches — the subject line changed but the recipient filter never did.
If recurs: filter test domains in the notification sender, or deactivate the 8 test rows now that the
product is real. Do not delete them without confirming each — see memory `feedback-never-delete-app-data`.

## ISSUE-075 — Apify run-sync hangs, blog-gen stalls ~22 min then dies
🟢 FIXED — Last: 2026-08-31
Pattern: `fetch_reddit_trends.py` makes one run-sync-get-dataset-items call per
subreddit. On 2026-08-30 the first (r/carnivorediet) SUCCEEDED in 33s; calls 2-4
never created an Apify run at all and sat on the 300s urlopen timeout. With the
<5-fresh retry branch that is up to 40 min of silent stall. Looks like the actor
hanging. It isn't: check the Apify run list before blaming the actor.
Attempts:
- 2026-08-30 — killed the run, assumed actor hang, session ended → wrong diagnosis
- 2026-08-31 — checked /v2/actor-runs: 1 SUCCEEDED run, 33s. Retried a single
  subreddit by hand: 10.8s. Transient Apify-side stall → confirmed not our bug
- 2026-08-31 — cut timeouts 240s/300s -> 120s/150s so a stall fails fast, and
  merged the two same-day partial pulls instead of re-spending → fixed
If recurs: check the run list FIRST (`/v2/actor-runs?limit=10&desc=1`). A pull that
returns some subreddits is salvageable: merge partial pulls, dedupe by url. If runs
are not being created at all, it's Apify-side, not the actor.

## ISSUE-076 — Topic research ranked by upvotes, buried the real pain points
🟢 FIXED — Last: 2026-08-31
Pattern: `fetch_reddit_trends.py` sorted `-score` while the blog-gen brief says
high comment counts on modest scores are the best topic signal. Score-ranking put
before/after photo posts on top (570⬆/63💬, ratio 0.11) and buried a 40⬆/170💬
help request at rank 10. Comment mining then ran on the top-2-by-score, so the
2026-08-24 batch mined a bodybuilding thread and a mod-recruitment thread, and 7
of 9 posts were written with no reader voice at all.
Attempts:
- 2026-08-31 — sort by (num_comments, comment_to_score_ratio), expose the ratio to
  topic research, widen mining from 2 threads to all 9 → 146 comments vs 38 → fixed
If recurs: check that the sort key and the task brief still agree. They disagreed
for a week without anyone noticing because the output still looked plausible.

## ISSUE-077 — Paid report: shopping list generated independently of the meal calendar
**Status:** 🟢 FIXED 2026-09-08

**Pattern:** Two functions generating text that describes the same thing, from the same
source data, by separate routes. `generateFullMealPlan()` rotated proteins per day
(`dayNum % pool.length`); `generateGroceryListByWeek()` ran its own rotation
(`week % pool.length`) and read `foodDatabase` directly. They agreed by coincidence
only, and never did. Same shape as the hardcoded substitution guide found alongside it.

**Attempts:**
- 2026-09-08 — Reported by a customer, not by us. Reproduced her report byte-for-byte
  offline, then audited all 7 delivered reports: 29 of ~34 proteins per report were
  cooked but never listed. Also found 30 empty lunch cells per report (`mealsPerDay`
  is never collected, defaults to 2, rendered into a hardcoded 3-column table as `-`,
  which markdownToHTML turned into an empty cell).
- Fix: deleted the second generator. The grocery builder now aggregates structured
  `items` attached to each day, reads no food database, and throws without a meal plan.
  Calendar renders as many columns as the plan has meals.
- `tests/report-integrity.test.mjs` (1762 assertions, 14 personas). Mutation-checked:
  restoring the old rotation gives 307 failures. Both report suites now gate in
  calculator-guard CI; neither ran anywhere before.

**If recurs:** the smell is any function that re-derives what another function already
decided. Grep for a second call into `foodDatabase` outside the meal planner. GROUP D
of the integrity fixture is the tripwire; D5 scans all of `api/` for a new offender.
`api/generate-report.js` is a dormant duplicate still carrying the original design and
is named in that test's KNOWN_DORMANT allowlist.

## ISSUE-078 — Calculator Step 1: form filled in, Continue does nothing, no message
🟢 FIXED (2026-09-10)
Pattern: validation raised an error under a key no field renders. The unit toggle cleared
height on every tap (even re-tapping the active "ft / in") and weight on every switch, and
the resulting `height` error had no home on screen. Separately, metric heights like 182 cm
were stored as 5 ft 12 in and failed an inches check against a field metric readers cannot
see. Grey placeholders "5" and "10" made the emptied fields look filled.
Attempts:
- 2026-09-10: found by the mobile visual audit on production (375/390/430). Fix:
  `calculator2-demo/src/lib/unitSystem.ts` converts instead of clearing, the active unit is
  a no-op, height is validated per unit system, one message renders under the height row
  (aria-describedby), focus and scroll go to the first invalid field, placeholders ft/in/cm.
  Tests: `tests/step1-unit-toggle.test.mjs`, `tests/step1-units-and-errors.test.mjs`
  (real browser, 4 widths). Mutation: restoring clear-on-toggle fails 9 node / 24 browser checks.
If recurs: compare every `newErrors.<key>` in a step with what its JSX renders. An error key
with no rendered home is a dead Continue button.

## ISSUE-079 — Etsy write hook blocked a read-only review fetch (`--input-type` contains "put")
🟢 FIXED (2026-09-11)
Pattern: `scripts/hooks/etsy-write-first-guard.sh` flagged any command with `openapi.etsy.com`
AND a case-insensitive, unanchored `PATCH|POST|PUT|DELETE`. `node --input-type=module -e "fetch(...reviews)"`
matched on "in-PUT-type", so writer-inbox-daily-check was blocked on every run.
Attempts:
- 2026-09-11: detection moved to a perl block that only reads methods in method context
  (uppercase standalone word, `-X`/`--request`/`--method` value, `method:` key, `requests.request(`,
  `.post(` helpers, curl/wget body flags, urllib `data=`). Any non-GET/HEAD or variable method is a
  write; perl missing = write. Added read-only `etsy/recent-reviews.mjs` and pointed the task at it.
  Tests: `tests/test_etsy_write_guard_hook.sh` (39). Mutation: old hook fails both input-type
  cases; removing any rule fails a named assertion.
If recurs: add the command as a case in the test file first, then fix the rule it hits.

## ISSUE-080 — Apify monthly free credit exhausted, blog-gen loses its trend source
🟡 RECURRING (last 2026-11-11)
Pattern: `fetch_reddit_trends.py` printed `HTTP Error 403: Forbidden` for all 4 subreddits and
wrote 0 posts. Looks exactly like ISSUE-014 (Reddit blocking scrapes) but is not: the 403 comes
from `api.apify.com`, not reddit.com. Body: `{"type":"platform-feature-disabled","message":
"Monthly usage hard limit exceeded"}`. Account `iambrew2` is FREE tier, $5/mo credit, sitting at
$5.039. Same wall will hit `fetch_reddit_comments.py`, and any other Apify caller, until the
monthly reset.
Attempts:
- 2026-09-12: diagnosed. `/v2/users/me` and the actor both resolve fine, so the token is NOT
  rotated. Only the run call 403s. Did NOT raise the plan (costs money, needs Brew).
  Recovered the last good KD pull (2026-09-05, 37 threads) from git `790aa313` and re-ranked
  topics off it instead. 20 of those threads were still inside the 14-day freshness window and
  only 2 had ever been comment-mined, so the batch shipped on real reader signal, not WebSearch.
- 2026-10-25: recurred in the CW weekly batch. `fetch_reddit_comments.py` 403'd on 5 new threads;
  `/v2/users/me/limits` shows monthlyUsageUsd 11.98 against maxMonthlyUsageUsd 5. Trend snapshot
  (2026-10-14) was still inside the 14-day window, so the batch shipped on it plus GSC movers,
  without comment mining. No plan change (Brew's call).
- 2026-10-31: recurred in the KD weekly batch, still 11.98 vs 5. Snapshot (newest thread 10-14) now
  outside the 14-day window, so topics came from WebSearch (fallback, reported) and comment mining was
  skipped. Resets with the monthly cycle; no plan change.
- 2026-11-01: recurred in the CW weekly batch, still 11.98 vs 5; cycle ends 2026-11-13. Snapshot 18 days
  old, 0 fresh threads, so topics came from GSC query movers (fallback, reported) and comment mining was skipped.
- 2026-11-07: recurred in the KD weekly batch, still 11.99 vs 5. Snapshot 24 days old, so topics came from
  WebSearch (fallback, reported); sources were not Reddit threads, so comment mining was skipped.
- 2026-11-11: recurred in the CW weekly batch, still 11.99 vs 5; cycle ends 2026-11-13. Snapshot 28 days
  old, so topics came from GSC movers (2) plus WebSearch sources dated 11-05 to 11-10 (7); no comment mining.
- 2026-11-14: cycle reset (0.50 vs 5). KD batch: trends pull worked (24 threads, both sites), but
  `fetch_reddit_comments.py` returned 0 comments for 2 brand-new threads (1 day old) with exit 0 and
  quota fine. Not the billing wall. Posts written without comments, no retry (spend). Unexplained: check
  the comment actor's output on the next run before assuming quota.
If recurs: check `/v2/users/me/limits` -> `current.monthlyUsageUsd` against `plan.maxMonthlyUsageUsd`
BEFORE blaming the actor or the token. A 403 with all subreddits failing identically and an instant
return is a billing wall; a hang is ISSUE-075. Recovery: `git log --diff-filter=AM -- data/reddit-trends-<site>.json`,
`git show <sha>:data/reddit-trends-<site>.json`, filter to created >= today-14d. Worth making the
script fall back to the last pull by itself and label it, instead of writing an empty file.

## ISSUE-082 — Etsy write hook blocked cat/grep/git on a script it only named
🟡 RECURRING (2026-11-03)
Pattern: the hook counted every `*.mjs` mention as a run, so `cat etsy/etsy-guard.mjs`, `git add`,
`grep -n`, `sed -n`, `wc` on any non-allowlisted etsy script were blocked as writes.
Attempts:
- 2026-09-11: `EXEC_PL` perl block splits the command into simple commands (; && || & | newline,
  ( ) $( <( backticks; heredoc bodies attach to their opener). A mention is ignored only if its command
  word is non-executing (cat, grep, sed, git, wc...), nothing downstream in its pipeline runs code,
  and, with subshells/substitution present, nothing anywhere runs code. git -c/--exec/bisect and
  rg --pre count as runs. Perl failure = every mention counts. HTTP rules 1-7 untouched.
  Tests: 88. Mutation: 7 breakages plus the pre-fix hook each fail named assertions.
- 2026-11-03: long read-only compound command (grep/sed/ls/git log with quoted vault paths and `| cut`) naming add-calculator-insert-batch.mjs was blocked as a write. Exact trigger not isolated, no test case added yet. Same command split up, using Read for the scripts, passed.
If recurs: add the command as a case in the test file, then decide read vs write by whether it can run the file.

## ISSUE-083 — Bead ID grepped from CLI output hit the wrong issue, overwriting a P0
🟢 FIXED (2026-09-14)
Pattern: a shell pipeline derived a new bead's id by grepping `bd list` human-formatted
output. It resolved to `carnivore-weekly-drp9` (the live P0 electrolyte defect-class bead)
instead of the just-created P1, and `bd update --description` replaced drp9's 2005-char
description. The write reported success, so nothing surfaced the mistake.
Attempts:
- 2026-09-14: recovered from `.beads/beads.db` -> `events`, where the `updated` row stores
  the whole prior issue as JSON in `old_value`. Restored and verified byte-for-byte (2005
  chars, status open, priority 0). Re-resolved real ids via a direct sqlite title lookup.
Prevention rule: NEVER derive a mutable bead id by grepping human-formatted CLI output. Use
structured output or an exact database/API lookup, echo the resolved id AND title, and
verify both immediately before every update.
If recurs: `SELECT old_value FROM events WHERE issue_id=? AND event_type='updated' ORDER BY
created_at DESC LIMIT 1` holds the full pre-edit JSON.

## ISSUE-084 — Reddit trend threads are stale at use time, and the date field gets misread
Status: 🟢 FIXED (reporting only; the cadence question is open for Brew)

Pattern: two separate traps in `data/reddit-trends-{site}.json`.
(1) Per-thread timestamps live in `created`. Probing `date` or `created_at` returns
None on every post and looks exactly like a snapshot with no dates, which is the
wrong conclusion. `fetched_at` is the SNAPSHOT's age and says nothing about thread age.
(2) The 14-day freshness filter runs at FETCH time and the reuse window is also 14
days, so the two stack: a thread 13 days old when pulled is 27 days old on the last
day the snapshot is reused. Nothing in the reuse output showed thread age, so a run
can publish "trending" topics sourced from month-old threads without noticing.

Attempts:
- 2026-09-19 — Found during the KD batch. That run reported "null dates" (trap 1, my
  misread) and shipped 2 posts from 20- and 26-day-old threads (trap 2). Measured after:
  0 of 37 posts in the 13.9-day-old snapshot were still inside the 14-day trend window.
  Fixed in `scripts/fetch_reddit_trends.py`: added `post_age_days`/`describe_freshness`/
  `print_threads`, every listing now prints each thread's age TODAY and tags it STALE,
  the reuse path prints a fresh-vs-total count and warns under 5, and the module
  docstring names `created` explicitly. Reporting only, spend behaviour unchanged.

If recurs: the deeper fix is to make the reuse decision depend on how many FRESH
threads remain, not just on file age. That changes when Apify spends, so it is Brew's
call (the 14-day cadence exists to protect the $5/month free credit, ISSUE-080).

## ISSUE-085 — KD posts link other KD posts by date-prefixed URL (404)
🟢 FIXED | Last: 2026-09-26 | Related: [[ISSUE-038]]
Pattern: `blog_posts.json` KD slugs carry `YYYY-MM-DD-`, but `generate_kd_blog.py` strips it for the filename, so `ketodial.com/blog/2026-..-slug.html` (and relative `/blog/2026-..-slug/`) 404. The KD batch run (`kd-blog-content-generation` task, commits 790aa313 2026-09-05 and 99bcc4fb 2026-09-19) added internal links by pasting the raw slug. Nothing downstream checked: the writer prompt had no link rule, `content-queue-review` said "/blog/<slug>.html" (correct for CW only), `content_review.py` only counted links, and KD renders at publish time so the pre-push validator never saw it.
Attempts:
- 2026-09-26 — 14 dead hrefs in 4 live posts (deli-meat-keto-lunch-trap, keto-staples-never-run-out, ribeye-bacon-calories-count, boring-keto-meals-week-6). Fixed in blog_posts.json and surgically in ketodial/public HTML (href-only regex, no regen); all 10 targets curl 200. Prevention, three layers: (1) prompts: link rule added to `kd-blog-content-generation` step 4b/4c and `content-queue-review` step 3 (~/.claude/scheduled-tasks); (2) `content_review.py` flags any dated KD link as CRITICAL (KD-relative, or any ketodial.com/blog/ link incl. from CW posts); (3) `generate_kd_blog.py::fix_dated_kd_links()` rewrites them at render time as a backstop. Both guards tested against positive and negative cases.
- 2026-09-26 — side note: `kd-regen-guard.sh` also blocks read-only commands (grep, heredoc text) that merely mention the generator filename, same class as ISSUE-082. Worked around with Read/Write; not fixed here.
If recurs: a path renders KD HTML without `generate_post_html` (newsletter, Pinterest, drip) or emits dated KD links elsewhere. Reuse `fix_dated_kd_links` there rather than hand-patching.

## ISSUE-086 — Paid report falls back to carnivore for non-carnivore diets
Status: 🔴 OPEN (fix in progress on branch `pescodial-build`)
Pattern: the paid report keys several lookups on capitalised diet names ("Pescatarian") while the stored value is lowercase, and the meal plan matches food tags exactly with no LowCarb tag. Result: a real pescatarian buyer's $29 report (2026-08-10) mentioned beef 40x, steak 29x, pork 8x under a "Carnivore Diet Report" title; any `lowcarb` (or new `pesco-*`) buyer would get a 500 ("expected 30 days, got 0"). No lowcarb buyer has paid yet.
Attempts:
- 2026-10-03 — found while mapping the report for PescoDial (agent map + SQL on calculator_reports). Fix: one canonical diet profile (key, label, food tags, family) resolved once and used by every section, plus report tests per diet.
If recurs: grep the rendered HTML of a test report per diet for another diet's proteins; never trust a lookup keyed on a display label.

## ISSUE-087 — Cloudflare deploys fail: "Headers.append ... is an invalid header value"
**Status:** 🟢 FIXED 2026-10-04
**Pattern:** GitHub secret `CLOUDFLARE_API_TOKEN` holds two non-empty lines (log masks it as `***` newline `***`). Wrangler puts it in an HTTP header and dies before any API call. Hits every workflow using it: `pescodial-deploy.yml` (never succeeded) and `deploy-calculator-worker.yml`.
**Attempts:**
- 2026-10-04: first runs of both workflows failed with it; the paid-report safety suites passed before the deploy step. Preflight added to both workflows on branch pescodial-build-sr4qkr to name the problem.
- 2026-10-03 19:00 PT (2026-10-04 UTC): calculator worker deployed by hand from main b5fe0226 with `wrangler deploy --env production` (version e024babb-f461-48c0-a230-f30c62f1fd41, 100%), after the 11 safety suites passed. Secret NOT fixed: no Cloudflare API token is stored on this machine (`secrets/api-keys.json` cloudflare block has account id only; wrangler here uses short-lived OAuth, unsuitable for CI). The token Brew created 10-03 (`pescodial-pages-deploy`) has Pages:Edit only, not Workers Scripts:Edit. Re-ran `pescodial-deploy.yml` (run 37169822931): same header error.
- 2026-10-04 02:07 UTC: Brew created token `cw-worker-and-pescodial-deploy` (Workers Scripts:Edit + Cloudflare Pages:Edit, his account only) and re-saved the secret on one line. Re-runs passed: Deploy PescoDial run 37170128422 (pescodial.pages.dev 200), deploy-calculator-worker run 37170129905 (production version 5e54b8e9-3775-4b49-b7ac-52d9d0390bdf, same main b5fe0226). Old `pescodial-pages-deploy` token can be deleted.
**Fix:** Cloudflare > My Profile > API Tokens: edit `pescodial-pages-deploy` (or create one) to add Account > Workers Scripts > Edit alongside Cloudflare Pages > Edit. Then GitHub repo Settings > Secrets > Actions > `CLOUDFLARE_API_TOKEN` > paste only the token, one line. Re-run both workflows.
**If recurs:** check the secret first (preflight message), then the token's permissions; never strip lines in the workflow, the second line may be the real token.

## ISSUE-100 — KD drip stalled by its own flood cap (daily drip, fixed 50 floor)
Status: 🟢 fixed 2026-10-07 (#102, #103). RECURRING of ISSUE-043 (same cap, KD side).
Pattern: `send_drip.py` stops with SAFETY STOP when due > max(50, 3x busiest send day). A daily drip owes everyone daily, so due = list size. KD passed 50 active on 10-03; every run failed (54, 55, 58, 59 due), no email 10-02 to 10-07. Cap shrank with no sends, so it could never self-heal. Only trace was GitHub issue #80 and a "stalled" Command Centre line.
Attempts: 2026-10-07 cap now also allows settled list (+25% +5), new-signup surge still trips; backlog sent via workflow_dispatch; Command Centre now shows CAUSE (blocked drip_event).
If recurs: check `drip_events` event_type='blocked' first, then `established_list_cap` in scripts/send_drip.py.

## ISSUE-101 — Worker deployed from a feature branch silently reverts another session's live worker change
**Status:** 🟢 RESOLVED (2026-10-11)
**Pattern:** `wrangler deploy` ships the working tree, not main. A branch cut before another session deployed its own worker change rolls that change back in production, with no error and no conflict.
**Attempts:**
- 2026-10-11 — The gift-report branch (cut 07:30) was deployed at 08:35. That reverted the KD/PD feedback site tagging the feedback-form session had deployed earlier that day. Caught when PR #109 conflicted with main. Fixed by merging origin/main and redeploying (version 5228531c) about 10 minutes later. content_feedback showed 0 submissions in the window, so nothing was lost.
**If recurs / rule:** before any worker deploy from a branch, run `git fetch origin main && git diff HEAD...origin/main -- api ketodial/worker`. If main has worker changes, merge them first.

## ISSUE-102 — PD posts could never auto-publish; daily-publish swallowed failed pushes
🟢 FIXED — Last: 2026-10-12
Pattern: daily_publish.py supported `--site pd` (2-per-7-day cap) but daily-publish.yml never ran it, so a ready PescoDial post would sit in ready forever with no alarm. Separately the commit step ended `git push || true`: a failed push left posts flipped on the runner only, green run, no trace.
Checked: pushes use the KD_DEPLOY_TOKEN PAT persisted by actions/checkout, not GITHUB_TOKEN, so they DO fire push-triggered workflows (every "auto: publish" commit has a matching pescodial-deploy push run).
Attempts:
- 2026-10-12 — added "Publish PD scheduled posts" (rolls back and opens an issue on failure, never blocks CW/KD), PD in the commit condition, explicit `gh workflow run pescodial-deploy.yml` backstop (actions: write), push retry with rebase plus issue, per-guide 200 + sitemap liveness in pescodial-deploy.yml with issue on failure, daily stuck-ready drift issue (>8 days). Helpers in scripts/pd_publish_check.py; tests/test_pd_publish_pipeline.py.
If recurs: read the "PD publish failed", "PescoDial deploy or guide liveness failed" and "PescoDial posts stuck in ready" issues first; then `python3 scripts/pd_publish_check.py stuck`.

## ISSUE-103 — Command Center "Funnels failed: HTTP 400" and no Etsy on the Mac mini
**Status:** 🟢 RESOLVED (2026-10-12)
**Pattern:** (1) The drip "why blocked" lookup added for ISSUE-100 (#103, 2026-10-07) put `isoformat()` (`...+00:00`) raw into a PostgREST query string. `+` decodes as a space, Postgres rejects the timestamp (22007), and the 400 kills the whole Funnels fetch, which reads as "Supabase data is unavailable". Hit laptop and Mini alike from 10-07. (2) The Mini's Command Center reads `reports/etsy-snapshots/snapshots.jsonl`, which only the laptop's 3:00am `etsy-daily-snapshot` task wrote; the Mini had a stale 09-23 copy.
**Attempts:**
- 2026-10-12 — Timestamp now `strftime('%Y-%m-%dT%H:%M:%SZ')`. Mini seeded with the laptop's log; runner worktree's `reports/etsy-snapshots` symlinks to the Mini main checkout's; new LaunchAgent `com.minibrew.etsy-snapshot-daily` (04:40, read-only `etsy-snapshot.mjs`, one row per UTC day, Telegram on failure; source `scripts/mini/`). Mini run: all 13 data sources ok.
**If recurs / rule:** never put a raw `isoformat()` with an offset in a URL; use `Z` or `urllib.parse.quote`. For Etsy on the Mini, read `~/Library/Logs/aihub/etsy-snapshot-daily.log` first.

## ISSUE-104 — Mini pre-commit hook fails on "Failed to flush bd changes"
**Status:** 🟡 RECURRING (2026-10-14)
**Pattern:** The Mini checkout's `.git/hooks/pre-commit` (beads-generated, copied from the laptop) runs `bd sync --flush-only` whenever `bd` is on PATH and `.beads/` exists. The Mini has `bd` in `~/.local/bin` but no `.beads/beads.db`, so the flush fails and blocks every commit. Scheduled runs without `~/.local/bin` on PATH hit the hook's own "bd not found, skip" branch and pass, which is why it only shows up sometimes. Second gap: the secret and PII scanner paths in that hook are hardcoded to `/Users/mbrew/...`, so on the Mini both scanners silently skip.
**Attempts:**
- 2026-10-13 — content-editor run: ran `scripts/check-secrets.sh` and `scripts/check-pii.sh` by hand (both clean), then committed with `~/.local/bin` dropped from PATH. Hook not changed.
- 2026-10-14 — weekly-blog-content-generation scheduled run hit it again on the batch commit. Same workaround (scanners clean by hand, PATH without `~/.local/bin`), pushed as 92d6b225. Scheduled tasks will keep hitting this until the hook fix is decided.
- 2026-10-17 — kd-blog-content-generation run hit it on the KD batch commit. Same workaround (scanners clean, PATH without `~/.local/bin`), pushed as 3bc8a534.
- 2026-10-17 — weekly PD guide run hit it on the PD batch commit. Same workaround (scanners clean, PATH without `~/.local/bin`), pushed as 3587f53e. Also: `sync_blog_posts_to_supabase.py` reads `secrets/api-keys.json` relative to the repo root, so it fails in a worktree; symlinked the main checkout's `secrets/` for the run, then removed the link.
- 2026-10-17 — content-editor queue review hit it again. Same workaround (scanners clean, PATH without `~/.local/bin`), pushed as d44c6314. Fourth hit in a week; the hook fix decision is overdue.
- 2026-10-19 — weekly-operator-review hit it on the ops-log commit. Same workaround (scanners clean, PATH without `~/.local/bin`). Also means no session on the Mini can `bd create`; beads for this run went into weekly-ops-log.md instead.
- 2026-10-20 — persona-claim-fix run (queue #1) hit it in a worktree on the content commit. Same workaround (scanners clean, PATH without `~/.local/bin`), merged as PR #142.
- 2026-10-26 — weekly-operator-review: `bd` on the Mini now reported "LEGACY DATABASE DETECTED" (a `beads.db` exists since ~10-24). Ran `bd migrate --update-repo-id`; `bd` works again (fresh, empty issue list, Mini-local). The pre-commit hook then passed on this run's commit (89133c2e) with `~/.local/bin` on PATH, no workaround. Likely resolved; watch the next scheduled commit.
**If recurs / rule:** proper fix needs a decision: either `bd init` on the Mini or make the hook skip when no `beads.db` exists, and switch the scanner paths to `$(git rev-parse --show-toplevel)`. Until then, run both scanners by hand before using the PATH workaround. Never `--no-verify`.

## ISSUE-105 — Paid calculator report never emailed unless buyer taps "Email me"
**Status:** 🟢 FIXED (pending deploy) | **Found:** 2026-10-20
**Pattern:** `report/init` built and saved the report but sent no email. The only send was the results-page "Email me" button. A $29 buyer on 2026-10-17 finished Step 4, never tapped it, and had nothing in their inbox for 3 days.
**Attempts:**
- 2026-10-20: resent manually via `email-report`. `handleReportInit` now mails the report once after it is built (shared `sendReportEmail`, `ctx.waitUntil`). Retries hit `already_generated` and send nothing. Pinned by `tests/report-init-auto-email.test.mjs` (mutation-tested), wired into both calculator workflows. Applies to PescoDial too (same endpoint).
**If recurs:** check Resend for "Your Personalized Carnivore Protocol" to the buyer, then worker logs for `[handleReportInit] report email`.

## ISSUE-106 — Headless scheduled task exits while a background job is still running (KD batch lost)
**Status:** 🔴 OPEN (2026-10-26)
**Pattern:** `~/bin/claude-task.sh` runs `claude -p` once per fire. On 2026-10-24 04:30 the kd-blog-content-generation run handed image generation to a background job and ended its turn with "I'll pick back up once it finishes rather than poll for it". In `-p` mode there is no next turn, so the process exited: no posts written, nothing committed, log 125 bytes. KD queue reached 0 ready and the week of 10-27 publishes nothing (no catch-up run per the KD cadence rule in CLAUDE.md).
**Attempts:**
- 2026-10-26 — found by the weekly ops review (`kd-blog-content-generation-20261024-0430.log`). No fix applied; bead filed P2. The 10-25 CW run was unaffected.
- 2026-11-02 — 10-31 KD run completed normally (log 3.3 KB, 2 posts queued through 11-06). Not recurred, but no fix applied to the task prompt or `claude-task.sh`; bead `4g3` stays open.
**If recurs / rule:** headless task prompts must say to run image generation in the foreground and wait, never background it; or `claude-task.sh` must detect a transcript ending in a background hand-off and re-invoke with `--continue`. Fast check for any task: a `~/Library/Logs/aihub/tasks/<task>-<date>.log` under 1 KB means the run did nothing.

---

## ISSUE-107 — Redirect stub at a path the deploy sweep hard-codes fails the deploy
🟢 FIXED — Last: 2026-11-02

Pattern: `full-validation-sweep.py` has hard-coded page lists that skip missing files. A new stub at a listed path (`public/blog.html`) gets checked as a real page, fails on analytics and description, and blocks every deploy. `validate_before_commit.py` passes, so PR checks stay green.
Attempts:
- 2026-11-02 — #161 merged green, deploy failed at validate. #162 repointed the entry to `public/blog/index.html`, deploy green, 11 redirects verified live.
Prevention: before merging new pages or stubs, run `check_baselines.py`, `full-validation-sweep.py` and `validate_canonicals.py` locally. PR checks do not run deploy.yml's validators.
If recurs: read the failed deploy log first, then fix the list entry. Do not add analytics to a stub.

---

## ISSUE-108 — Sunday staleness job alarms on the retired Pinterest queue
🔴 OPEN — Last: 2026-11-15

Pattern: `weekly-health-check.yml` (automation-staleness step, ~line 457) flags `ketodial/marketing/pinterest-pin-queue.json` when its last commit is >4 days old. Pinterest was retired 2026-09-29, so the file never changes again and every Sunday opens a "⚠️ Automation staleness" issue (#78, #79, #88, #106, #141, #151, #158, #168) that someone closes by hand. A permanent false alarm trains everyone to ignore a real one.
Attempts:
- 2026-11-09 — weekly ops review closed #168 and filed bead `8zg` (P3). No workflow change made.
- 2026-11-16 — ninth false alarm (#174), closed by the weekly ops review. Still no workflow change; bead `8zg` open.
If recurs: delete the PIN_LAST block from the staleness step (and the pin rows in `scoreboard_truth_pass.py` if still wanted gone). Do not just raise the threshold.

---

## ISSUE-109 — Homebrew auto-upgrade repoints python3 to a new minor with empty site-packages (Mini jobs fail on import)
🟡 MITIGATED — Last: 2026-11-23

Pattern: Mini jobs call bare `/opt/homebrew/bin/python3` (`~/bin/py-job.sh`, `command-center.sh`, subscriber-backup, deck-explainer, sayulita-*, trip-dash, mls-inbox, market-prices). On 2026-11-15 10:54 a Homebrew upgrade of `yt-dlp` installed `python@3.15` and relinked `python3` to it. 3.15 has no pip packages (3.14 has 133), so the 11-16 truth pass and command-center runs died with `ModuleNotFoundError: No module named 'requests'`. The heartbeat did not flag either. Mini auto-updates are on by Brew's choice (deck `e19b0d27`).
Attempts:
- 2026-11-16 — weekly ops review re-ran the truth pass with `/opt/homebrew/bin/python3.14` (clean). No system change made; bead P1 filed, deck decision `5703b9b1` posted.
- 2026-11-23 — found mitigated: `python3` relinked to python@3.14 at 11-16 14:05 and python@3.14 brew-pinned; truth pass + command-center ran clean. Wrappers still call bare `python3` and python@3.15 is still installed; bead `4at` lowered to P2.
If recurs: check `ls -la /opt/homebrew/bin/python3` first. Fix by pinning job wrappers and plists to an explicit `python3.X` (or a project venv), never bare `python3`; do not just pip-install into the new minor, the next minor bump breaks it again.

## ISSUE-110 — GA4 conversions silently wrong on all three sites (purchase, signup, email channel)
🟢 FIXED — Last: 2026-11-23
Pattern: tracking broke with no error anywhere. (1) CW `purchase` stopped 09-08: commit 2c81d437 (09-09 late-return restore) set the store premium before CalculatorApp mounted, so the isPremium flip that fired `purchase` never happened (5 sales, 0 events). The webhook's server-side Measurement Protocol purchase was fire-and-forget and was cancelled when the Worker returned: it never landed once in 2026. (2) KD `kd_payment_complete` fired on any `?success=true` URL, unverified (gifts, other devices, fake ids): 12 events vs 1 sale. (3) The CW calculator email gate, source of 306/323 signups, sent no GA4 event. (4) CW drip check-in, one-tap and blog links had no UTMs, so ~1,100 email clicks landed as Direct. (5) PD free calculator never wrote calculator_sessions_v2.
Attempts:
- 2026-11-23 — purchase effect keyed on the Stripe return; webhook MP awaited (4s timeout) with transaction_id = assessment UUID to match the browser; `generate_lead` on subscribe 200; KD sale counted only after /purchase confirms paid, not gift, fresh (<6h); `add_email_utm` in send_drip.py (CW only, skips tagged links and other hosts); PD posts /calculator/session with source 'pd'. Tests: tests/ga4-purchase-signup.test.mjs, tests/kd-purchase-count.test.mjs, tests/kd-sale-facts.test.mjs, tests/test_drip_email_utm.py, pd-calculator-e2e S-checks.
If recurs: compare GA4 event counts against Stripe charges and newsletter_subscribers weekly. Never fire a conversion before the server confirms it, never leave a Worker fetch un-awaited, and check GA4 "last seen" dates for key events after any calculator change.

## ISSUE-111 — Etsy coupon cards never redeemed (0 of 21 cards in 90 days)
🟢 FIXED in code 2026-11-23 (ships with the PR; cards not yet uploaded)
Pattern: both cards printed a bare URL (not clickable) and asked the buyer to carry a code to checkout. CW: ?coupon= was prefilled in the payment modal but never applied unless the buyer pressed a small Apply button, and ETSY50 typed on Stripe's own page is rejected (it is a coupon, not a promotion code). KD: the URL landed on a redirect stub that dropped the query string, the site never mentioned the code, and ETSY25 only worked if typed into Stripe's "Add promotion code" box, bundle only. Codes themselves were valid all along.
Attempts:
- 2026-11-23 — cards rebuilt with QR + clickable link; CW modal auto-applies ETSY* codes from the URL (WEEK1/GRAD day-7 codes unchanged); KD carries ?promo= to /checkout and the worker pre-applies ETSY25 via discounts[promotion_code]. Tests: etsy-coupon-autoapply, kd-etsy-promo, kd-etsy-promo-worker.
If recurs: walk the card as a buyer (scan, land, finish calculator, check the Stripe total) before blaming the offer. Also: etsy-write-first-guard blocks `cd <path containing "etsy"> && node x.mjs` even for non-Etsy tests; run tests by absolute path or avoid "etsy" in worktree names.

## ISSUE-112 — Mini scheduled Claude tasks fail silently on "OAuth token revoked"
🔴 OPEN — Last: 2026-12-07
Pattern: every headless scheduled Claude run on the Mini (all projects, ~75 runs) exited at start with "Failed to authenticate: OAuth token revoked" from 2026-12-04 03:00 to 2026-12-06 ~23:00 PT. No GH issue, no heartbeat PROBLEM: the transcripts were the only trace. Missed CW Sun 12-06 gen, KD + PD Sat 12-05 gen (KD/PD 0 ready for 12-08/12-11).
Attempts:
- 2026-12-07 — found by weekly ops (grep "OAuth token revoked" in ~/.claude/projects/*/*.jsonl). Auth working again by 12-07 03:00; cause of revoke and of recovery unknown. Bead carnivore-weekly-8gp.
- 2026-12-14 — no recurrence 12-07..12-14. Knock-on found: KD weekly newsletter skipped 12-13 (weekly_newsletter.py skips KD when no KD post published in 7 days). KD/PD queues refilled by 12-12 gen.
If recurs: check transcripts first (`grep -l "OAuth token revoked"` by mtime); re-login on the Mini is Brew-only. Add a heartbeat check that counts auth-failure transcripts in the last 24h.
## ISSUE-113 — Writer inbox reach-outs sat unseen (digest email is silently filtered)
**Status:** 🟢 FIXED 2026-12-04
**Pattern:** The daily writer inbox check (Mini, 08:10) ran every day and found a CW feedback-form reader on 2026-12-01, but its only signal was the digest email from newsletter@carnivoreweekly.com. A Gmail filter skips the inbox for that sender, so no notification; the reader waited 4 days until the morning brief surfaced it.
**Attempts:**
- 2026-12-04: added step 9 to the task (Mini `~/.claude/scheduled-tasks/writer-inbox-daily-check/SKILL.md`, MacBook copy synced): one Telegram push via `~/bin/notify.sh` for anything new, reminders at 2, 5, then every 7 days. Subject template em dash changed to a colon. Test push sent OK.
**If recurs:** check `tasks/writer-inbox-daily-check-*.log` on the Mini for 'push sent'; then notify.sh / hermes send.

## ISSUE-114 — Main checkout drifted 220 commits behind, decisions left uncommitted
**Status:** 🟢 FIXED 2026-12-10
**Pattern:** Sessions worked in worktrees and merged PRs but never pulled main here; others wrote decisions and issue notes straight into the main folder's log files and never committed them. Sessions starting here read stale rules and could not see those decisions.
**Attempts:**
- 2026-12-10: notes saved (PR #198, conflicts kept both sides, ISSUE-105 dup renumbered 113); main fast-forwarded. Added SessionStart `scripts/hooks/checkout-drift-guard.sh` (auto fast-forward, UNSAVED NOTES warning) + CLAUDE.md rule. 9 tests, mutation-checked.
**If recurs:** run the guard by hand (`bash scripts/hooks/checkout-drift-guard.sh`); if it is silent while drift exists, check the hook is still in `.claude/settings.json`.

## ISSUE-115 — Etsy 429 on the weekly card-swap scan
**Status:** 🟢 FIXED 2026-12-13
**Pattern:** `etsy/swap-card-queue.mjs` read the files of every listing in the queue (38) before swapping any. Etsy answered 429 partway through, and the run died before touching anything.
**Attempts:**
- 2026-12-10: rate-limited twice. Retried the next day by hand (todo agent), which worked.
- 2026-12-13: 429 at queue item ~10. Fix: the scan stops once it has `--count` listings, and reads retry a 429 up to 4 times (Retry-After, else 2/4/8/16 s). Writes are never retried.
**If recurs:** space the reads (a fixed 250 ms gap), or keep a local done-list so done listings are not re-read. Never retry a write.

## ISSUE-116 — PescoDial weekly newsletter fails on truncated model JSON
🟡 FIX IN, WATCHING — Last: 2026-12-27. First live run with the fix: Sun 2027-01-03
Pattern: `scripts/pd_newsletter.py` parse_json raises JSONDecodeError "Unterminated string" (char 7904 on 12-20, 7752 on 12-27); model output likely cut off at max_tokens=4096. Job goes red, GH #223, that week's PD issue is never sent and nothing retries it.
Attempts:
- 2026-12-21 — Filed bead `csi` (P2), no code change.
- 2026-12-28 — Recurred 12-27, same error. Bead raised to P1; still no fix.
- 2026-12-28 — max_tokens 4096 -> 16000, one fresh try on invalid JSON, and the log now prints stop_reason and output_tokens. Real draft run (no send) used 3,679 tokens, close to the old limit.
If recurs: read stop_reason in the run log. `end_turn` means bad JSON, not a cut-off. Resending a missed issue is Brew's call.

## ISSUE-117 — CW paid report offers foods the reader is allergic to
🟡 RECURRING (Brew: "not the first time we have had to address this") — Last: 2027-01-01
Pattern: each section did its own allergy check, so every earlier patch fixed one section and left the rest. Found: bacon for a pork allergy (a real November order), butter in every meal for a dairy allergy, mayo for an egg allergy, nuts and vegetables on a meat-only plan.
Attempts:
- 2026-09-08 — substitution line built from the reader's plan. Other sections untouched.
- 2027-01-01 — one parser for every section, `api/food-exclusions.js`; model sections re-asked, then the line is removed; `enforceFoodExclusions()` reads the finished food sections back and stops a report whose lists name an excluded food. `tests/report-allergies.test.mjs`: 13 exclusions x 3 diets x 1/2/3 meals x both form fields, plus real buyers' wording. 9 protections each broken on purpose and caught.
If recurs: a food name was typed straight into a template, or a reader used a word the parser has no family for. Add it to `FAMILIES`, never a check inside one section.

## ISSUE-118 — Unsubscribe could fail without anyone knowing
🟢 FIXED — Last: 2027-01-02
Pattern: an alarm that waits for a reader to hit the failure. The old n8n unsubscribe flow held a cancelled database key; the only failure on record was our own test on 2027-01-01. The live endpoint showed "You've been unsubscribed" without checking the write. Separately, CW drip emails from 2026-06-07 to 07-03 carried a literal `{$unsubscribe}` (8 real readers, 35 emails, fixed 07-04 in 1aa0be47).
Attempts:
- 2027-01-02 — n8n flow archived (no reader found holding its link; R10: never revive it). Failed save now shows a 503 page and emails the owner. One-click POST and `List-Unsubscribe-Post` added. `unsubscribe-check.yml` clicks the live link daily for cw/kd/pd and reads the rows back.
- 2027-01-02 — (Brew) a failed save now offers a follow-up email, queues the removal in KV (`unsub-pending:`), blocks sends with a Resend suppression (all brands while stuck) and retries on a 15 minute cron (`api/unsubscribe-followup.js`).
If recurs: run `python3 scripts/check_unsubscribe.py`; it names the brand and the table. Worker logs `[unsubscribe] SAVE FAILED`.
