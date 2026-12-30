"""The media library's rules (Brew approved them 2026-12-30). Plain code, no model, so a rule can change without
looking at any picture again. media_log.py uses them; full note in docs/media-manager.md."""
import re
from pathlib import Path

# how many places one picture or clip may appear before it counts as used too much
LIMITS = {"blog": 3, "site": 3, "recipe": 3, "shop": 3, "stock clip": 1, "stock photo": 2, "Facebook picture": 1}

_CARB = (r"breads?|buns?|toast(?:ed bread)?|bagels?|croissants?|pastr(?:y|ies)|pasta|spaghetti|noodles?|rice|potato(?:es)?|"
         r"fries|corn|beans?|oats?|oatmeal|cereal|granola|cakes?|cookies?|donuts?|muffins?|pancakes?|waffles?|tortillas?|"
         r"tacos?|wraps?|crackers?|pizza|sandwich(?:es)?|burgers?|dumplings?|pies?|sugar|candy|sweets|desserts?|honey|"
         r"juice|soda|beer|bananas?|apples?|grapes?|oranges|orange slices?|mangos?|pineapples?")
_PLANT = (r"vegetables?|veggies|salad|greens|lettuce|tomato(?:es)?|onions?|broccoli|asparagus|spinach|carrots?|avocados?|"
          r"cucumbers?|zucchini|cauliflower|mushrooms?|bell peppers?|chil(?:i|li)(?:es)?|peppers|cabbage|kale|sprouts?|"
          r"peas|olives?(?! oil)|fruit|lemons?|limes?|berr(?:y|ies)|strawberr(?:y|ies)|blueberr(?:y|ies)|"
          r"raspberr(?:y|ies)|nuts?|almonds?|walnuts?|pecans?|peanuts?|seeds|chocolate|coconut|guacamole|pumpkin|squash")
# Brew 2026-12-30: vegetables beside the meat are fine on general CW topics ("people are use to seeing images of
# Veg"), and wrong only when the piece is about strict carnivore. So these never cost a picture its CW tag.
_VEG = (r"vegetables?|veggies|salad|greens|lettuce|tomato(?:es)?|onions?|broccoli|asparagus|spinach|carrots?|avocados?|"
        r"cucumbers?|zucchini|cauliflower|mushrooms?|potato(?:es)?|fries|bell peppers?|chil(?:i|li)(?:es)?|peppers|"
        r"cabbage|kale|sprouts?|peas|olives?|pumpkin|squash|green beans?|parsley|garlic|rosemary|thyme|herbs?")
_STRICT = (r"strict carnivore|zero[- ]carb|lion diet|plant[- ]free|no plants|meat only|only meat|elimination|"
           r"what not to eat|foods? to (?:avoid|skip|cut|drop)")
_MEAT = (r"meats?|beef|steaks?|ribeye|sirloin|brisket|ribs?|roast(?: beef)?|chuck|pork|bacon|ham|sausages?|chicken|"
         r"turkey|duck|poultry|lamb|mutton|veal|venison|bison|patt(?:y|ies)|burgers?|meatballs?|jerky|salami|"
         r"pepperoni|prosciutto|deli|pemmican|carnivore bars?|carnivore protein bars?|meat bars?|liver|kidneys?|organ|wings?|drumsticks?|thighs?|broth|stew|soup|mince")
_HARMLESS = re.compile(r"\b(?:no|without|skip(?:ping)?(?: the)?)\s+\w+|\b(?:coffee beans?|sugar[- ]free|peppercorns?|"
                       r"black pepper|salt and pepper)\b")


def _has(pattern, text):
    return bool(re.search(rf"\b(?:{pattern})\b", text))


def sites(e):
    """Which of cw, kd and pd may use this item. Unsure means not tagged."""
    if e.get("v") != 2 or e.get("bad"):
        return []
    text = _HARMLESS.sub(" ", " ".join([e.get("shows", ""), *e.get("foods", [])]).lower())
    carbs = bool(e.get("carbs")) or _has(_CARB, text)
    # CW: vegetables may show; bread, grains, sweets and fruit still may not
    other = [str(x).lower() for x in [*e.get("plants", []), *e.get("carbs", [])] if not _has(_VEG, str(x).lower())]
    # the model sometimes lists cheese or eggs as not carnivore: they are animal foods
    other = [x for x in other if not re.fullmatch(r"(?:\w+ )?(?:cheese|eggs?|butter|cream|salt|water|coffee)", x)]
    rest = re.sub(rf"\b(?:{_VEG})\b", " ", text)
    cw = not other and not _has(_CARB, rest) and not _has(_PLANT, rest)
    kd = not carbs
    # PescoDial: no meat or poultry at all; fish, eggs and dairy are fine
    fishy = _HARMLESS.sub(" ", re.sub(r"\b(?:fish|salmon|tuna|cod|crab|shrimp|seafood)\s+(?:steaks?|patt(?:y|ies)|burgers?|"
                                      r"cakes?|soup|stew|broth|roast)\b", " fish ", text))
    pd = not e.get("meat") and not _has(_MEAT, fishy)
    # KetoDial's own recipes are low carb by construction, even when one looks like bread
    if e.get("kind") == "recipe" and e.get("site") == "kd":
        kd = True
    ok = [s for s, yes in (("cw", cw), ("kd", kd), ("pd", pd)) if yes]
    # artwork with writing on it carries its brand, so it stays with its own site
    if e.get("text") and e.get("kind") in ("site", "shop", "ad artwork", "Facebook picture"):
        ok = [s for s in ok if s == e.get("site")]
    return ok


def plants_showing(e):
    """What a strict carnivore piece must not show: listed by the model, or named in the description."""
    text = _HARMLESS.sub(" ", " ".join([e.get("shows", ""), *e.get("foods", [])]).lower())
    return bool(e.get("plants")) or bool(e.get("carbs")) or _has(_PLANT, text) or _has(_CARB, text)


def strict_topic(text):
    """Is this piece about strict carnivore, where no vegetable may show?"""
    return _has(_STRICT, str(text).lower())


def protected(e):
    """Banners, logos and page backgrounds: never counted as overused, swapped or deleted without Brew."""
    name = Path(e["path"]).stem.lower()
    if e.get("kind") != "site":
        return False
    return bool(re.search(r"(^|[-_])(hero|banner|bg|background|logo|header)([-_]|$)", name)) or len(e.get("used", [])) >= 25


_ALWAYS = (r"ai[- ]?(?:made|looking|generated)|looks? ai|garbled|gibberish|nonsense|misspel|unreadable|mirrored|"
           r"gr[ae]y(?!\s+(?:plate|wall|background|counter|shirt|sweater|hair))|raw[- ]looking|looks? raw|slimy|"
           r"unappeti[sz]ing|looks? like liver|plastic|bloody|burnt|most people would never eat|something most people|"
           r"extra fingers|fake[- ]looking|looks? fake")


def kind_of(why):
    """'always bad': the picture itself is no good. 'wrong spot': good picture, wrong words around it."""
    # the article photo check names the questions that failed; only "wrong for this article" is the words' fault
    failed = re.search(r"\(([a-z_]+(?:, [a-z_]+)*)\)\s*$", why)
    if failed and "_" in failed[1]:
        return "wrong spot" if failed[1] == "suits_article" else "always bad"
    return "always bad" if re.search(_ALWAYS, why.lower()) else "wrong spot"


def same_name(a, b):
    """Is this the same stock item or file? Stock numbers match however they are written (link, file, number)."""
    ida, idb = (re.findall(r"(?<!\d)\d{6,9}(?!\d)", str(x)) for x in (a, b))
    if ida and idb:
        return ida[-1] == idb[-1]
    return Path(str(a)).name == Path(str(b)).name


def same_item(e, row):
    """Does this rejection row belong to this library item?"""
    item = row.get("item", "")
    # a picture since replaced under the same name is a new picture
    if row.get("size") and e.get("stamp") and str(row["size"]) != e["stamp"]:
        return False
    if e["kind"].startswith("stock"):
        return same_name(e["path"], item)
    if item.startswith("/images/"):
        site = row.get("site") or ("kd" if str(row.get("for", "")).startswith("kd") else "cw")
        return item == e["path"] and site == e["site"]
    return item == e["path"]


# the same reason three times becomes a proposed rule: (what, words that mean it, the rule, where it goes)
THEMES = [
    ("Grey or raw-looking meat", r"gr[ae]y|raw[- ]looking|looks? raw|off.{0,12}colou?r",
     "Do not pick meat that looks grey or raw for cooked words.", "cw-short-produce skill, step 3"),
    ("Raw or wrong doneness for the words", r"already[- ]browned|looks already cooked|raw meat|grill[- ]seared|contradicts",
     "Match raw, cooked and doneness to the spoken words before choosing.", "cw-short-produce skill, step 3"),
    ("Wrong person for our viewer", r"young|slim|fitness body|45|smil|laugh",
     "People shown are 45 to 70, and nobody smiles over a symptom or doctor line.", "cw-short-produce skill, step 3"),
    ("Food that is off the diet", r"vegetable|salad|potato|bread|fruit|lemon|lime|not carnivore",
     "Bread never; no vegetables when the piece is about strict carnivore.", "cw-short-produce skill, step 3 and generate_post_images.py scene rules"),
    ("Garbled writing or numbers", r"garbled|gibberish|nonsense|mirrored|unreadable|flipped",
     "No scales, dials, calendars or labels in a shot.", "cw-short-produce skill and generate_post_images.py scene rules"),
    ("Looks AI made or fake", r"ai[- ]?(made|looking|generated)|fake|plastic|extra fingers",
     "Prefer a real photo we own over a new AI one.", "generate_post_images.py BRAND_SUFFIX and scene rules"),
    ("Wrong food or cut", r"wrong (food|cut|meat|animal)|not (a )?(beef|pork|chicken|steak|ribeye|brisket|chuck)",
     "Name the exact cut in the search and check it in the frames.", "cw-short-produce skill, step 3"),
]


def proposals(rows):
    out = []
    for name, words_, rule, where in THEMES:
        items = {r["item"] for r in rows if re.search(words_, r.get("why", "").lower())}
        if len(items) >= 3:
            out.append(f"{name} ({len(items)} times). Proposed rule: {rule} Goes in: {where}.")
    return out
