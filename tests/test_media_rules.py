import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import media_log  # noqa: E402
import media_rules as rules  # noqa: E402


def item(shows, **kw):
    e = {"v": 2, "shows": shows, "foods": [], "plants": [], "carbs": [], "meat": [], "text": False,
         "kind": "stock clip", "site": "all", "path": "assets/stock/video/pexels-1234567.mp4", "used": []}
    e.update(kw)
    return e


def test_site_tags():
    assert rules.sites(item("grilled salmon fillet with butter")) == ["cw", "kd", "pd"]
    assert rules.sites(item("fish patty in a pan")) == ["cw", "kd", "pd"]
    assert rules.sites(item("fried eggs and bacon", meat=["bacon"])) == ["cw", "kd"]
    assert rules.sites(item("seared ribeye steak")) == ["cw", "kd"]
    assert rules.sites(item("salmon steak with asparagus", plants=["asparagus"])) == ["cw", "kd", "pd"]
    assert rules.sites(item("patty with potatoes and carrots", plants=["potatoes", "carrots"], carbs=["potatoes"],
                            meat=["beef patty"])) == ["cw"]
    assert rules.sites(item("eggs on toast", carbs=["toast"])) == ["pd"]
    assert rules.sites(item("steak, salt and pepper, no vegetables")) == ["cw", "kd"]
    assert rules.sites(item("seared ribeye", v=1)) == []
    assert rules.sites(item("seared ribeye", bad=True)) == []
    assert rules.sites(item("90 second keto bread", kind="recipe", site="kd")) == ["kd"] + ["pd"]
    assert rules.sites(item("ad card with eggs", kind="ad artwork", site="cw", text=True)) == ["cw"]


def test_kinds():
    assert rules.kind_of("off grey-purple color, cut jumps") == "always bad"
    assert rules.kind_of("young slim body wrong for 45-70 viewer") == "wrong spot"
    assert rules.kind_of("raw meat while the words say resting") == "wrong spot"
    assert rules.kind_of("pork for a beef article (suits_article)") == "wrong spot"
    assert rules.kind_of("egg shaped like a ball (food_looks_right, suits_article)") == "always bad"


def test_protected_and_proposals():
    assert rules.protected({"kind": "site", "path": "/images/hero-steak.webp"})
    assert not rules.protected({"kind": "blog", "path": "/images/blog/steak.jpg", "used": ["a"] * 40})
    rows = [{"item": str(n), "why": "off grey colour"} for n in range(3)]
    assert rules.proposals(rows)[0].startswith("Grey or raw-looking meat (3 times)")
    assert not rules.proposals(rows[:2])


def test_rejections_counts_and_cleanup(tmp_path, monkeypatch):
    log = tmp_path / "r.jsonl"
    monkeypatch.setattr(media_log, "REJECTS", log)
    monkeypatch.setattr(media_log, "PHOTO_REJECTS", tmp_path / "p.jsonl")
    monkeypatch.setattr(media_log, "GONE", tmp_path / "g.jsonl")
    assert media_log.reject("assets/stock/video/pexels-1234567.mp4", "video x shot 1", "slimy grey meat", "test")
    assert not media_log.reject("assets/stock/video/pexels-1234567.mp4", "video x shot 1", "slimy grey meat", "test")
    assert media_log.check("https://www.pexels.com/video/1234567/")
    assert not media_log.check("7654321")
    a = item("x", key="a", used=["video x"])
    b = item("y", key="b", path="assets/stock/video/pexels-7654321.mp4")
    media_log.mark([a, b], media_log.rejections())
    media_log.counts([a, b], {"a": ["v1", "v2"], "b": []})
    assert a["bad"] and a["over"] and a["sites"] == [] and not b["bad"]
    assert media_log.cleanup_lists([a, b]) == ([], [a])
    a["used"] = []
    assert media_log.cleanup_lists([a, b]) == ([a], [])
    old = {"kind": "blog", "site": "cw", "path": "/images/blog/a.jpg", "stamp": "5"}
    row = {"item": "/images/blog/a.jpg", "for": "cw article a", "size": 9}
    assert not rules.same_item(old, row) and rules.same_item(dict(old, stamp="9"), row)


def test_replaced_picture_gets_a_new_small_picture():
    # 2026-12-30: a thumbnail of raw supermarket beef stayed on a file since replaced by a cooked patty
    e = {"stamp": "100", "sha": "aaa"}
    assert not media_log.replaced(e, "100", "aaa")
    assert media_log.replaced(e, "100", "bbb") and media_log.replaced(e, "101", "aaa")
    assert not media_log.replaced({"stamp": "100"}, "100", "bbb")


def test_strict_pieces_get_no_vegetables():
    assert rules.strict_topic("The Lion Diet, week one") and not rules.strict_topic("Grass fed or grocery store beef")
    assert rules.plants_showing(item("steak with carrots", plants=["carrots"]))
    assert not rules.plants_showing(item("seared steak with salt and pepper"))
    assert rules.kind_of("carrots and potato on the plate") == "wrong spot"


def test_a_meat_bar_is_not_for_pescodial():
    e = {"v": 2, "shows": "A carnivore protein bar and a cup of coffee on a table", "foods": ["carnivore protein bar"]}
    assert "pd" not in rules.sites(e)


def test_dairy_listed_as_a_plant_keeps_the_carnivore_tag():
    e = {"v": 2, "shows": "Raw eggs in a bowl with cheese on a table", "foods": ["eggs", "cheese"], "plants": ["cheese"]}
    assert "cw" in rules.sites(e)
