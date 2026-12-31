# Look A handoff (written Wednesday 2026-12-30, 20:35 Pacific)

**The build is finished for articles and the home page.** What remains is testing on more setups, the launch steps, and any pages Brew adds. He picked the look. He has not approved launch, so no merge and no deploy.

- Work on this branch: `feat/look-a-phone-first`, cut from main after the calculator link fix (#261).
- Draft pull request 262 is the same build on the older branch `feat/look-a-phone-layout`. Do not work on both. Keep one and close the other.
- 262's description lists every wording change and every block left out.

## Where each page comes from
| Page | Edit this | Generated (never edit by hand) |
|---|---|---|
| Home | `templates/index_template.html`, `templates/look_a/home.html` | `public/index.html`, by `scripts/generate.py --type pages` |
| Articles | `templates/blog_post_template_2026.html`, `templates/look_a/article.html` | `public/blog/<slug>.html`, by `scripts/generate_blog_pages.py --site cw` |
| Meal plan guide | An article: `2026-02-09-carnivore-meal-plan-complete-guide`, text in `data/blog_posts.json` | same as articles |
| Blog list | `templates/blog_index_template.html` (about 1,000 lines of its own inline CSS) | `public/blog/index.html`, by the blog generator |
| Shop | `public/shop.html`, edited directly, no template found | none |
| Translated posts | `templates/blog_post_translated.html`. Leave alone (XR-19) | `scripts/generate_translated_pages.py` |
| Calculator | `public/calculator.html`. Own branch, launches Jan 5 | none |

Shared Look A parts: `templates/look_a/` (head, bar, foot), `public/css/look-a.css`, `public/js/look-a.js`, `public/images/logo-bar.webp`.
Switch: `data/look_a.json`, read by both generators.

## What Look A changes
Colours: page `#F2F0E6`, text `#1a120b`, bar and dark boxes `#2c1810`, gold `#ffd700`, bar button border `#d4a574`, links `#6b1414`, soft text `#5a4636`, box lines `#cfc5ac`. Fonts: Playfair Display headings, Merriweather text.

**Both pages**
- Bar at least 64px, 48px logo, name 21px gold, "Menu" button 48px. Menu rows 56px with 19px text.
- From 760px wide the Menu button is replaced by inline links, 48px tall.
- Footer links 50px tall. "Send feedback" opens the feedback form. No floating button.

**Articles, and the meal plan guide once released**
- Text 19px with 1.65 line height (20px from 760px). Title 33px (42px). Section headings 27px (31px). Column 720px at most.
- Order: title, byline 16px, disclosure 14px, "In this article", two paragraphs, picture at 3:2, the rest, one calculator box, one starter series box, Related Articles, footer.
- From 1000px "In this article" sits open in a 270px left column beside 680px of text.

**Home**
- Title 36px (46px), gold button 58px, steak picture. Then Start Here (3), Featured Insights (4), roundup with the rest behind a button, videos (3), Our Toolkit, newsletter form, footer.
- The main button goes to `/calculator.html?src=homepage-hero#calculator-start`.

**Blog list and shop:** nothing yet. Neither was in the approved mockup, which covers one article and the home page. The smallest step is the new bar and footer only.

Mockup source: `docs/look-a-mockup/index.html`, open it from disk. Where it and the build differ, the build is right: live wording and the legal lines were kept.

## Done
- All 304 free articles checked at 390 wide: sideways scroll, contrast, small text, pictures, script errors.
- Home and one article at 320, 375, 390, 820, 1180 and 1440. Looked at by eye at 390, 820 and 1180.
- Menu, contents list, and the feedback, newsletter and refund forms in Chrome at 390, 820 and 1180, with sending faked.
- Layout, menu and contents list in Safari's engine on a Mac at 390 and 820, using a preview copy of the pages.
- The 30 held posts rendered byte for byte the same. Switched off, output matched main, except one article that differs by one line without this change too (`2026-12-26-cooking-big-roast-for-two-carnivore-after-60`).
- `validate_before_commit.py` 0 critical. `full-validation-sweep.py`, `validate_canonicals.py`, `check_baselines.py`, `tests/test_post_sources.py`, `signup-and-retention-copy` and `feedback-form` pass.

These ran on the older branch, before #261. Repeated on this branch: held posts unchanged, menus and forms in Chrome at all three sizes, home at 390, and `validate_before_commit.py`.

## Overnight test, 2026-12-30 (run 1, on the Mac mini)
Chromium and Playwright WebKit 2413, all 305 pages at 11 widths (320 to 1440), forms in both engines with sending blocked, the Jan 6 setting with the 16 goal-question posts, Lighthouse, and the Nu HTML checker run locally (validator.w3.org was offline after a W3C security incident; the same checker, version 26.12.22, ran on the Mac). Fixed and pushed:
- Home cards had headings inside a span (10 Nu errors on home). Now 0 new errors on all 305 pages.
- The contents list swallowed a paragraph when an old post closes an h2 with `</h3>` (lion diet challenge).
- Sources lines printed "et al.." (17 articles).
- Feedback and refund forms now return the cursor to the link that opened them and keep Tab inside.
- Without JavaScript the phone bar shows its links; Menu and Send feedback, which need it, stay hidden.
- Footer fits a phone at 200% zoom; reduced motion stops the refund form animations.
- Font sizes in rem, so a reader's own larger text setting works (renders pixel for pixel the same at the default size).
- Articles send `starter_plan_cta_impression` again.
- `validate.py` structure and alt-text checks now give the same counts as main.

## Overnight test, 2026-12-31 (run 2, fresh eyes, on the Mac mini)
Tested from the pages first, then rechecked run 1. Chromium and Playwright WebKit 2413, all 305 pages at 11 widths, forms in both engines with sending blocked, the Jan 6 setting, Lighthouse, Nu checker 26.12.17 run locally (validator.w3.org still offline). Fixed and pushed:
- Home cards use 640px copies of the article pictures, made by `generate.py` into `public/images/cards/` (not committed; the publish job makes and commits them). Home page 526 KiB, was 1,256 (main 563).
- Phone tables: 15px text and tighter cells, so all 8 article tables fit from 390 wide. At 320 and 360, 3 still scroll inside themselves, now with an edge shadow.
- Two old posts close one div too many; on wide screens the calculator, starter and related boxes fell into the contents column. Look A drops closing divs that close nothing.
- Safari let Tab step out of the feedback and refund forms (run 1 said it stayed inside; true in Chrome only). Tab is now moved by hand.
- "Read the whole roundup" dropped the cursor to the page top once opened; it now moves to the revealed text.
- Printed table headers were white on white. Now dark.
- Under 360 wide the logo, name and Menu fit on one 64px row (were two rows).
- Starter box is a div (Nu warning on every article); one old post's class-styled calculator link gets a 48px tap area.
- Run 1's back-button jump on the protein post no longer happens (it came from the stray div).

## Left
1. Real iPhone and iPad. No simulator on the Mini (no Xcode).
2. Tracking that ends on Look A articles: the injected calculator box (`blog_calculator_cta_impression`, `blog_calculator_cta_click`, its `?src=blog-<slug>` link; the Command Center still reads the two events), `newsletter_inline_impression`, share, reactions, topic vote, `interaction_calculator_cta`. `calculator_cta_post_body` and `starter_plan_cta_impression` stay. Brew's call.
3. The home page links to 27 internal pages instead of 112 (all still linked from the blog list). Brew's call.
4. Brew's yes on the wording and the brand changes (round logo, dark red links), then on launch.
5. Blog list and shop, if Brew wants them.

## Launch dates
- **Jan 6 at the earliest**, after the Jan 5 read is recorded: set `hold_lists` to `["stage_ab_posts"]`, run both generators, merge. Home and 320 articles, including the meal plan guide.
- **Jan 30**: set `hold_lists` to `[]`. Those 14 posts are in a second test that runs to Jan 29.

## Known traps
- **Merging launches it**, even with no generated pages in the branch. The publish and weekly jobs run the generators.
- Generated pages are left out on purpose. Those jobs rewrite them and they would conflict.
- Look A pages do not load `global.css` or `blog-post.css`. Do not put Look A rules in those files: held posts and the calculator use them.
- `data/*.json` is ignored by git. `look_a.json` has its own exception in `.gitignore`.
- Always pass `--site cw` to the blog generator.
- Today's articles have a security rule (`connect-src`) that stops the newsletter and feedback boxes from sending. Look A allows the feedback address. The live articles are not fixed here. That is a separate decision, because it touches held posts.
- The home page takes its data from Supabase when credentials are present and from `data/blog_posts.json` otherwise. Only the second way was tested.
- Home card pictures: `look_a_card_image` in `scripts/generate.py` makes a 640px copy once per picture (needs Pillow, which the publish jobs install). If a copy cannot be made the card uses the full picture.
- When testing, block Google Analytics and all form sends. Use example.com addresses.
- A checker will flag single linked words inside headings as small tap targets. They are ordinary text links.

## Brew's decisions, 2026-12-31 (these replace the older launch lines above)
- 06:01: "Yes, launch today". Then: "This should be a sitewide change not just the home page.. ensure its working from the mini so this computer is free".
- 06:04: "The Site should use a Global CSS so its easy to update all pages.. remember the Templates must also get updated or it will all fall appart".
- Done: Recent Articles list on the home page (44 internal pages linked, was 27), `blog_calculator_cta_impression` and `blog_calculator_cta_click` restored with the `?src=blog-<slug>` link, macro calculator article held by `hold_slugs` until its Jan 24 read.

### Site-wide build (done 2026-12-31, see "State of the build" at the end)
- Pages: blog list, wiki, channels, archive, about, the-lab, starter-plan, shop, privacy, terms, 404, bonus, coach, bride-protocol, gift.
- One shared stylesheet, `public/css/look-a.css`, for every page. No colours, fonts or sizes copied into single pages. `global.css` stays only for the pages still on the old look (held posts, calculator, translations) and goes when the last of them moves.
- One shared bar and footer from `templates/look_a/`. Hand-kept pages must get them from the same source, not from pasted copies.
- Update the templates and generators, not only the output: `blog_index_template.html`, `channels_template.html`, `archive_template.html`, `newsletter_template.html` only if it feeds a web page, and whatever writes `wiki/index.html`. Prove the look survives a generator run.
- Layout only: wording, prices, offers, forms, links, tracking, search tags and disclosures stay the same.
- Not touched: the 30 question-test posts, the macro calculator article, translations (Apr 20), customer-only pages, redirects.

### Calculator page (Brew, 06:09: "The entire point of this was to clean up that calculator page.. the old format will look bad next to the updated site")
- **Launch date: Tuesday 2027-01-05** (Brew, 06:13: "Yes, January 5"). The layout test that locked this page to Jan 19 has ended. The rest of the site does not wait for it.
- The page has about 850 lines of its own styles plus a separately built form stylesheet, so this is not a simple stylesheet swap. Show Brew the design before launch, check it on a real iPhone and iPad, and rehearse the undo.
- Build it after the rest of the site, on its own branch `feat/look-a-calculator` with its own draft pull request, so it can launch or be undone alone.
- Look only: page shell, form, results and offer screens. Same questions, order, wording, sums, safety messages, prices, checkout and tracking events. No progress bar (PR 259) and no one-page form.
- The form still starts near the top on a phone, and links to #calculator-start land on it on a slow connection.
- Test every path with the api faked in the browser, never a real checkout. Run every calculator suite and the calculator-guard checks. Numbers and tracking events must match the old page exactly.

### Rules for the build
- Nothing goes live: no merge, no push to main, no deploy, no workflow started. The launch is a separate step.
- No emails, real form sends, purchases, or newsletter and refresh scripts. Block sends and Google Analytics in browser tests.
- Never --no-verify, force push, or changes to git hooks or config. If a hook or permission blocks a step, report it.
- Test the new pages the way run 2 above did, look at real screenshots of each page type at 390, 820 and 1280, then refresh the phone preview in ~/look-a-preview on the Mini.
- Report what passed with real numbers, what was not tested, and what is still wrong, on pull request 263.

## State of the build, 2026-12-31
- **Site branch** `feat/look-a-phone-first` (pull request 263): every page on the list above is built. The shared parts are `public/css/look-a.css`, `public/js/look-a.js`, `templates/look_a/bar.html`, `templates/look_a/foot.html`. Hand-kept pages get the bar and footer from `scripts/sync_look_a_shell.py`; `--check` says if any page is out of date.
- **Calculator branch** `feat/look-a-calculator`, its own draft pull request, sits on top of the site branch. Launch the site first, the calculator on January 5.
- **Page list with pass or fail:** `docs/look-a-page-review.md`.

### Launching the site
1. The branch holds templates, builders and hand-kept pages. The generated pages (articles, blog list, channels, archive, home, sitemap) are left out on purpose and must be built when it launches.
2. Order matters: `generate.py` for pages, archive and channels first, then `generate_blog_pages.py --site cw`. The other way round leaves old dates in the sitemap.
3. Save a copy of every page first and compare afterwards. Run each builder twice; the second run must change nothing.
4. Undo: revert the launch commit. Rehearsed on a local copy for both branches; every file came back exactly.

### Things to know
- Writing `:is(h1, .some-class)` in the shared stylesheet makes the rule as strong as the class, and it then beats every page's own heading spacing. This removed the space around article headings during the build. Keep tags and classes in separate selectors.
- Article lead pictures are 3:2. The shape comes from the design notes for the look Brew picked; cropping to the centre was the builder's choice, not Brew's. Three posts whose photo has a face near the top edge are cropped from the top instead (`top_pictures` in `data/look_a.json`). New pictures should leave room above the head.
- The small brand line at the top of six pages is now "Carnivore Weekly" instead of "CARNIVORE WEEKLY". Google sees a heading that differs in capitals only.
- The wiki links to the papers themselves (pull request 179, approved 2026-11-19).
- The wiki's own security line used to block Google Analytics. It now has the same list as the 404 page.

## Calculator approval
- 2026-12-31: Brew looked at the calculator preview and said "Looks good", when asked how it looks on their phone. The design is approved.
- Still to do: launch on January 5 by merging pull request 264, not before. Merging puts it live. An iPad check has not been reported.
