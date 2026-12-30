# Media manager

One library of every picture and clip we own: `scripts/media_log.py`, rules in `scripts/media_rules.py`.
It runs on the Mini every night at 3:20 (`com.cwyt.medialog`). Page: https://minibrew.tail4bb545.ts.net:8448/pages/media/
Only the free local model describes pictures. Rules approved by Brew 2026-12-30.

## Describing
Clips are looked at three times (start, middle, end). Each item records food, plants, carbs, meat, raw or cooked,
age group and mood where a person shows. A full pass is about 2.5 hours; nightly it only does new, changed and
newly rejected items, plus anything still on the old description (90 minutes a night at most).

## Site tags
CW: vegetables beside the meat are fine (Brew, 2026-12-30); bread, grains, sweets and fruit are not. A piece
about strict carnivore (zero carb, lion diet, plant-free, what not to eat) gets no plants at all: `find --strict`,
and `generate_post_images.py` does this from the title. Vegetables alone never make a picture "always bad" or put
it on the replace list. KetoDial: low carb (its own recipe pictures count). PescoDial: no meat
or poultry. Artwork with writing on it stays with its own site. Unsure means no tag. Tags come from the description
by plain rules, so changing a rule needs no new look.

## Use counts
Website pages (a related-article thumbnail does not count), videos (a long video and its Shorts count once),
Facebook posts and ads. The same photo saved twice counts together. Limits: website or shop photo 3, stock clip 1,
stock photo 2, Facebook picture 1. Banners, logos and backgrounds are protected.

## Rejections
The video checker (`food_critic.py`) and the article photo check write them down for good:
`data/media-rejections.jsonl` on the Mini and `data/photo_rejections.jsonl` in git (commit it with the post).
"Always bad" (the picture is no good) is never offered again. "Wrong spot" is kept. Each rejection makes the next
nightly run look at the item again and correct its description. The same reason on three items shows on the page
as a proposed rule; Brew or a session adds it where it says.

## Choosing a picture
`media_log.py find --site cw pork chop` (least used first; `--all` shows hidden ones).
`media_log.py check <pexels link or number>` before downloading or remaking anything.
`media_log.py reject <item> --for "..." --why "..."` to record your own.
`generate_post_images.py` and the Short production skill already do this.

## Removing
`media_log.py cleanup` lists what would be deleted (always bad, not in use) and what is live and needs replacing
first. Nothing is removed without Brew's yes. With it, `cleanup --hold` moves unused stock files to
`_holding/<date>/` (put back with `tidy.py --restore <date>`, emptied after 14 days by `tidy.py`) and leaves a line
in `data/media-gone.jsonl` so they are not downloaded again. Website pictures are removed by pull request.
Shop pictures are never listed: we cannot see which Etsy listings use them.

## Seeding
The first record was seeded from the seven rejections still on file and the retired quail-egg omelet clip.
