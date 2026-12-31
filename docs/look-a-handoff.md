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
| Calculator | `public/calculator.html`. Leave alone until Jan 19 | none |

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

## Left
1. Real iPhone and iPad. No simulator on the Mini either (no Xcode).
2. Home page weight: about 1.25 MB against 0.56 MB on main, because the 7 card pictures are the full 1200px article pictures. Lighthouse still scores it higher (96 against 92). A fix needs small copies made by the generator.
3. Tracking that ends on Look A articles: the injected calculator box (`blog_calculator_cta_impression`, `blog_calculator_cta_click`; XR-07 closed 12-18 but the Command Center still reads them), newsletter box, share, reactions and topic vote. `calculator_cta_post_body` stays.
4. The home page links to 28 internal pages instead of 105.
5. Blog list and shop, if Brew wants them.
6. Brew's yes on the wording, then on launch.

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
- When testing, block Google Analytics and all form sends. Use example.com addresses.
- A checker will flag single linked words inside headings as small tap targets. They are ordinary text links.
