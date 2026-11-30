#!/usr/bin/env python3
"""Fusion PART 2: ADD a tail or wings to a torso that has none (fuse.py --add). Private; needs the disc models in the game's web/assets.

METHOD (written down before the code, measured from the torso; the same text is in fuse.py above add_body_bones):
  attach bone = the torso bone that owns the torso vertex nearest to the joint P. P is measured on the torso mesh (every bone with a mesh that no
  found part owns), at the rest frame, in world coordinates where the model faces +Z, so the BACK is the -Z side:
    tail  : mean of the rearmost 20 percent (smallest z) of the torso vertices in the LOWER half (y between its 3rd and 97th percentile);
    wings : the same in the UPPER 40 percent, left and right of the torso's centre line (mean x of that band) at the donor's own half spread
            (distance between its two wing roots / 2, x scale), never further out than 70 percent of the torso half width.
  The new root bone hangs on the attach bone with joint offset = P in that bone's frame. Scale = torso body height / donor body height, x the user's size.
  Motion: per timeline table the torso's frame span is mapped linearly onto the donor's span of the same table (the donor's own tail/wing motion,
  retimed to the torso's loop length); the root plays M x (donor local turn), M = rest alignment of the donor's parent frame onto the attach bone's,
  so it rides the torso's body motion through its parent. Where the piece would hang lower than the base's own lowest point in a frame it is turned
  up about its joint (smallest angle, smoothed) - nothing goes below the floor.
  Add here (--part piece --add --attach-bone N --donor-bones ...): the same, with the joint put on the clicked bone's own mesh (the surface vertex nearest
  to the donor-relative target) so any donor bone set can go on any torso bone.

Checks (numbers, from fuse.add_report): joint gap to the torso hull, size against the donor's own body, worst follow error against the donor's own
motion (frames where the floor lift acts are counted apart), cut into the body (share of vertices inside the torso hull, deepest), lowest point.
Run: cd tools/fusion && python3 -m unittest test_fuse_add"""
import contextlib, io, json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, clean, have

OUT = "m899a"
ANG, SKUL, GREY, AIRD = "m020ange", "m026skul", "m005grey", "m007aird"


def rows(out):
    info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, out)))
    return info, fuse.add_report(out, info, fuse.load_model(info["base"]))


def check_piece(t, r, why):
    t.assertLessEqual(r["gap_heights"], 0.02, "%s: joint gap %.4f body heights" % (why, r["gap_heights"]))
    t.assertTrue(0.9 <= r["size_ratio"] <= 1.1, "%s: size against the donor body %.3f" % (why, r["size_ratio"]))
    t.assertLessEqual(r["follow_max_deg"], 1.0, "%s: follow error %.2f deg" % (why, r["follow_max_deg"]))
    t.assertLessEqual(r["max_depth_heights"], 0.06, "%s: cuts %.4f body heights into the body" % (why, r["max_depth_heights"]))
    t.assertTrue(r["below_floor_ok"], "%s: %.1f units below the floor" % (why, r["below_floor"]))


@unittest.skipUnless(have(ANG, SKUL, GREY, AIRD), "disc models not present")
class AddPieces(unittest.TestCase):
    def test_skullgreymon_tail_on_angemon(self):
        try:
            info, rs = rows_after(["--base", ANG, "--part", "tail", "--add", "--donor", SKUL])
            self.assertEqual(len(rs), 1); a = info["adds"][0]
            self.assertEqual(len(a["new_bones"]), 2); self.assertEqual(a["donor_bones"], [1, 2])
            self.assertNotEqual(a["attach_bone"], None); check_piece(self, rs[0], "tail")
            self.assertAlmostEqual(a["scale"], 2616 / 3882, delta=0.01)       # torso body height / donor body height
            m = json.load(open("%s/%s/anim.json" % (fuse.FUS, OUT))); self.assertEqual(len(m["bones"]), m["num_bones"])
            for ni in a["new_bones"]: self.assertLess(m["bones"][ni]["parent_slot"] - 1, ni)      # parents come first
        finally: clean(OUT)

    def test_airdramon_wings_on_greymon_left_and_right(self):
        try:
            info, rs = rows_after(["--base", GREY, "--part", "wings", "--add", "--donor", AIRD])
            self.assertEqual([r["side"] for r in rs], ["left", "right"])
            for r in rs: check_piece(self, r, "wings " + r["side"])
            js = [a["joint"] for a in info["adds"]]
            self.assertLess(js[0][0] * fuse.LEFT_SIGN, 0 if fuse.LEFT_SIGN > 0 else 1e9)      # left joint is on the left (x < 0, LEFT_SIGN = -1)
            self.assertLess(js[0][0], js[1][0]); self.assertAlmostEqual(js[0][0], -js[1][0], delta=2.0)      # mirror images about the centre line
        finally: clean(OUT)

    def test_a_torso_that_has_the_part_is_refused_in_plain_words(self):
        with self.assertRaises(fuse.Stop) as c: rows_after(["--base", GREY, "--part", "tail", "--add", "--donor", SKUL])
        self.assertIn("already has tail", str(c.exception)); clean(OUT)

    def test_add_here_any_bone_set_on_any_torso_bone(self):
        try:
            info, rs = rows_after(["--base", ANG, "--part", "piece", "--add", "--attach-bone", "0", "--donor", SKUL, "--donor-bones", "1,2"])
            self.assertEqual(info["adds"][0]["attach_bone"], 0); check_piece(self, rs[0], "add here")
        finally: clean(OUT)

    def test_retime_maps_each_table_span_onto_the_donor_span(self):
        b = fuse.load_model(ANG).m; d = fuse.load_model(SKUL).m
        g = fuse.add_frame_map(b, d, [10, 89, 100, 219])
        self.assertAlmostEqual(g[0], 10); self.assertAlmostEqual(g[1], 99); self.assertAlmostEqual(g[2], 110); self.assertAlmostEqual(g[3], 229)


def rows_after(args):
    build(*args, "--out", OUT)
    return rows(OUT)


if __name__ == "__main__": unittest.main()
