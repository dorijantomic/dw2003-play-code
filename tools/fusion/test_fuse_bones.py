#!/usr/bin/env python3
"""Tests for the swap-by-bones rules of fuse.py (private; needs the disc models in the game's web/assets).
Generic op: --part piece --base-bones A --donor-bones B [--mirror auto|yes|no] [--size S]."""
import contextlib, io, json, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse

OUT = fuse.FUS


def have(*ids):
    return all(os.path.exists(fuse.MODELS + "/%s/anim.json" % i) for i in ids)


def build(*argv):
    out = argv[argv.index("--out") + 1]
    with contextlib.redirect_stdout(io.StringIO()):
        fuse.main(list(argv) + ["--no-engine-check"])
    return json.load(open("%s/%s/build_info.json" % (OUT, out))), json.load(open("%s/%s/anim.json" % (OUT, out)))


def numbers(out):
    """the piece rows run_checks prints: gap units, length new/base, follow deg, mirrored, per op side, from the same function"""
    info = json.load(open("%s/%s/build_info.json" % (OUT, out))); base = fuse.load_model(info["base"])
    new = fuse.Src(); new.spec = out; new.path = "%s/%s/anim.json" % (OUT, out); new.m = json.load(open(new.path)); new.fk = fuse.FK(new.m); new.tex = None
    an_n = fuse.analyse(new, units=False); an_b = fuse.analyse(base)
    return fuse.piece_report(new, an_n, base, an_b, info)


def clean(*outs):
    import shutil
    for o in outs: shutil.rmtree("%s/%s" % (OUT, o), ignore_errors=True)


NEED = ("m143clok", "m005grey", "m369duke", "m066vand")


@unittest.skipUnless(have(*NEED), "disc models not present")
class BoneSetRules(unittest.TestCase):
    def setUp(self): self.a = fuse.analyse(fuse.load_model("m143clok"))

    def test_subtree_expands_a_bone_and_everything_below(self):
        self.assertEqual(fuse.expand_subtree(self.a.par, 16), [16, 17, 18])
        self.assertEqual(fuse.expand_subtree(self.a.par, 18), [18])

    def test_a_connected_set_is_one_chain(self):
        ch = fuse.bone_set_chain(self.a, [16, 17, 18], "base m143clok")
        self.assertEqual(list(ch), [16, 17, 18]); self.assertEqual(list(ch.app), [])
        k = fuse.analyse(fuse.load_model("m005grey"))
        ch = fuse.bone_set_chain(k, [11, 12, 13, 14], "x")
        self.assertEqual(list(ch), [11, 12, 13, 14])

    def test_a_fork_is_a_main_line_plus_travelling_bones(self):
        k = fuse.analyse(fuse.load_model("m369duke"))
        ch = fuse.bone_set_chain(k, fuse.expand_subtree(k.par, 1), "x")          # shoulder: upper arm + hand, and an ornament
        self.assertEqual(sorted(list(ch) + list(ch.app)), [1, 2, 3, 4])
        self.assertTrue(len(ch.app) == 1)

    def test_disconnected_set_is_refused_in_plain_words(self):
        with self.assertRaises(fuse.Stop) as c: fuse.bone_set_chain(self.a, [16, 18], "base m143clok")
        self.assertIn("not connected", str(c.exception))

    def test_root_is_refused(self):
        with self.assertRaises(fuse.Stop) as c: fuse.bone_set_chain(self.a, [0, 1], "base m143clok")
        self.assertIn("root", str(c.exception))

    def test_most_of_the_body_is_refused(self):
        with self.assertRaises(fuse.Stop) as c: fuse.bone_set_chain(self.a, fuse.expand_subtree(self.a.par, 11), "base m143clok")
        self.assertIn("body", str(c.exception))

    def test_bad_bone_number_and_empty_are_refused(self):
        for bad in ([], [99]):
            with self.assertRaises(fuse.Stop): fuse.bone_set_chain(self.a, bad, "x")

    def test_side_by_measured_x(self):
        self.assertEqual(fuse.side_of_bones(self.a, [16, 17, 18]), "left")
        self.assertEqual(fuse.side_of_bones(self.a, [13, 14, 15]), "right")
        self.assertIsNone(fuse.side_of_bones(self.a, [19]))

    def test_cli_flags_parse(self):
        top, ops = fuse.parse_args(["--base", "m143clok", "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "5,6", "--mirror", "no", "--size", "1.2", "--out", "m899x"])
        self.assertEqual(ops, [dict(part="piece", base_bones="17,18", donor="m005grey", donor_bones="5,6", mirror="no", size="1.2")])


@unittest.skipUnless(have(*NEED), "disc models not present")
class SwapBuilds(unittest.TestCase):
    def tearDown(self): clean("m899b1", "m899b2", "m899b3", "m899b4", "m899b5")

    def check_numbers(self, label, out):
        r = numbers(out)[0]
        print("%s: gap %.1f units (%.4f H), length new/base %.3f, follow %.2f deg" % (label, r["gap"], r["gap_heights"], r["length_ratio"], r["follow_max_deg"]))
        self.assertLess(r["gap"], 1.0); self.assertTrue(0.85 <= r["length_ratio"] <= 1.15); self.assertLess(r["follow_max_deg"], 5.0)

    def test_a_lower_left_arm_only(self):
        info, new = build("--base", "m143clok", "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "5,6", "--out", "m899b1")
        base = fuse.load_model("m143clok").m
        self.assertFalse(info["ops"][0]["mirrored"])
        for b in range(len(base["bones"])):
            if b in (17, 18): continue
            self.assertEqual(new["bones"][b]["verts"], base["bones"][b]["verts"], "bone %d changed" % b)
        self.assertTrue(any(new["bones"][b]["verts"] != base["bones"][b]["verts"] for b in (17, 18)))
        self.check_numbers("lower left arm", "m899b1")

    def test_a_cape_for_a_cape(self):
        info, new = build("--base", "m066vand", "--part", "piece", "--base-bones", "1,2,3", "--donor", "m369duke", "--donor-bones", "7,8,9,10", "--out", "m899b2")
        base = fuse.load_model("m066vand").m
        for b in range(len(base["bones"])):
            if b in (1, 2, 3): continue
            self.assertEqual(new["bones"][b]["verts"], base["bones"][b]["verts"], "bone %d changed" % b)
        self.check_numbers("cape", "m899b2")

    def test_a_mirrored_swap(self):
        # the donor's RIGHT lower arm onto the base's LEFT lower arm: decided by measured x, no kind needed
        info, new = build("--base", "m143clok", "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "8,9", "--out", "m899b3")
        self.assertTrue(info["ops"][0]["mirrored"])
        s = fuse.Src(); s.m = new; s.fk = fuse.FK(new); s.spec = s.id = "m899b3"; na = fuse.analyse(s, units=False)
        self.assertEqual(fuse.side_of_bones(na, [17, 18]), "left")        # the piece sits on the target side
        self.check_numbers("mirrored", "m899b3")

    def test_mirror_no_overrides_the_measured_side(self):
        info, _ = build("--base", "m143clok", "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "8,9", "--mirror", "no", "--out", "m899b4")
        self.assertFalse(info["ops"][0]["mirrored"])

    def test_mixed_with_todays_ops(self):
        info, new = build("--base", "m143clok", "--part", "head", "--donor", "m005grey",
                          "--part", "piece", "--base-bones", "17,18", "--donor", "m005grey", "--donor-bones", "5,6", "--out", "m899b5")
        self.assertEqual([o["kind"] for o in info["ops"]], ["head", "piece"])
        # (an old-style op and a swap that overlap or touch are built nested now: see test_fuse_nested.py)


@unittest.skipUnless(have(*NEED), "disc models not present")
class Suggest(unittest.TestCase):
    def test_lower_left_arm_finds_the_donors_lower_left_arm(self):
        ba = fuse.analyse(fuse.load_model("m143clok")); da = fuse.analyse(fuse.load_model("m005grey"))
        got = fuse.suggest_bones(ba, [17, 18], da)
        print("suggest lower left arm:", [(g["bones"], round(g["score"], 3), g["mirror"], g["reason"]) for g in got])
        self.assertEqual(got[0]["bones"], [5, 6]); self.assertFalse(got[0]["mirror"])
        self.assertTrue(got[0]["reason"]); self.assertLessEqual(len(got), 3)

    def test_cape_finds_the_cape(self):
        ba = fuse.analyse(fuse.load_model("m066vand")); da = fuse.analyse(fuse.load_model("m369duke"))
        got = fuse.suggest_bones(ba, [1, 2, 3], da)
        print("suggest cape:", [(g["bones"], round(g["score"], 3), g["reason"]) for g in got])
        self.assertEqual(got[0]["bones"], [7, 8, 9, 10])

    def test_the_other_side_is_offered_as_mirror(self):
        ba = fuse.analyse(fuse.load_model("m143clok")); da = fuse.analyse(fuse.load_model("m005grey"))
        got = fuse.suggest_bones(ba, [17, 18], da)
        self.assertTrue(any(g["bones"] == [8, 9] and g["mirror"] for g in got), got)


if __name__ == "__main__":
    unittest.main(verbosity=2)
