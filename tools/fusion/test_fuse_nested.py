#!/usr/bin/env python3
"""Tests for nested / touching swaps in fuse.py (private; needs the disc models in the game's web/assets).
A swap may hang on the grafted bones of another swap (or of an old-style op), or replace bones of it: the second one is built on the
model as the first one left it, and joins at the END of the first one's grafted part."""
import json, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have, OUT

NEED = ("m005grey", "m040andr", "m019kabu", "m337zamb")
OUTS = ("m899n1", "m899n2", "m899n3", "m899n4", "m899n5", "m899n6")
UPPER = ["--base", "m005grey", "--part", "piece", "--base-bones", "4,5", "--donor", "m040andr", "--donor-bones", "12,13"]
FORE = ["--part", "piece", "--base-bones", "6", "--donor", "m019kabu", "--donor-bones", "9"]


def an_of(m, name):
    s = fuse.Src(); s.m = m; s.fk = fuse.FK(m); s.spec = s.id = name
    return fuse.analyse(s, units=False)


def owner(info, b):
    """the donor spec of the op whose mesh really sits on bone b (None = the base's own)"""
    got = [o["donor"] for o in info["ops"] for mb in o["mesh_bones"] if b in mb]
    return got[-1] if got else None


@unittest.skipUnless(have(*NEED), "disc models not present")
class Nested(unittest.TestCase):
    @classmethod
    def tearDownClass(cls): clean(*OUTS)

    def check(self, label, out):
        for r in numbers(out):
            print("%s: gap %.1f units, length new/base %.3f, follow %.2f deg" % (label, r["gap"], r["length_ratio"], r["follow_max_deg"]))
            self.assertLess(r["gap"], 1.0); self.assertTrue(0.845 <= r["length_ratio"] <= 1.155, r["length_ratio"]); self.assertLess(r["follow_max_deg"], 5.0)

    def test_upper_arm_from_one_and_forearm_from_another(self):
        info, new = build(*UPPER, *FORE, "--out", "m899n1")
        self.assertEqual([o["kind"] for o in info["ops"]], ["piece", "piece"])
        self.assertEqual((owner(info, 4), owner(info, 5), owner(info, 6)), ("m040andr", "m040andr", "m019kabu"))
        self.check("upper+fore", "m899n1")
        # the forearm joins where Andromon's upper arm ends: the joint offset is Andromon's own (elbow bone 13 -> forearm bone 14) x scale, not the base's
        andr = fuse.analyse(fuse.load_model("m040andr"), units=False); S = info["ops"][0]["scale"]
        want = S * float(np.linalg.norm(andr.T[14] - andr.T[13]))
        off = np.array(new["bones"][6]["anim"]["ch1"][0][:3], float)
        self.assertAlmostEqual(float(np.linalg.norm(off)), want, delta=1.5)
        base = fuse.load_model("m005grey")
        self.assertGreater(abs(float(np.linalg.norm(off)) - float(np.linalg.norm(np.array(base.m["bones"][6]["anim"]["ch1"][0][:3], float)))), 5.0)
        # and it is where the upper arm's mesh ends: the forearm origin is within one bone width of the upper arm's mesh
        na = an_of(new, "m899n1"); parent = np.concatenate([na.V[4], na.V[5]])
        dist = float(np.min(np.linalg.norm(parent - na.T[6], axis=1)))
        print("forearm joint to nearest upper-arm vertex: %.1f units (upper arm box %s)" % (dist, np.round(parent.max(0) - parent.min(0))))
        self.assertLess(dist, 0.25 * float(np.max(parent.max(0) - parent.min(0))))

    def test_listing_the_forearm_first_gives_the_same_model(self):
        _, a = build(*UPPER, *FORE, "--out", "m899n1")
        _, b = build("--base", "m005grey", *FORE, "--part", "piece", "--base-bones", "4,5", "--donor", "m040andr", "--donor-bones", "12,13", "--out", "m899n2")
        # the texture sheet is packed in the order of the donors, so the UVs of the faces may differ: compare the shapes and the motion
        for i, (x, y) in enumerate(zip(a["bones"], b["bones"])):
            self.assertEqual(x["verts"], y["verts"], "bone %d verts" % i); self.assertEqual(x["anim"], y["anim"], "bone %d anim" % i)

    def test_a_hand_on_an_already_swapped_arm(self):
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m040andr", *FORE, "--out", "m899n3")
        self.assertEqual((owner(info, 4), owner(info, 5), owner(info, 6)), ("m040andr", "m040andr", "m019kabu"))
        self.assertEqual(owner(info, 7), None)       # the right arm is the base's
        self.check("hand on arm", "m899n3")

    def test_a_swap_below_an_old_style_op(self):
        # the right wing of Zanbamon is replaced by its own left wing (mirrored); bone 18 hangs on the wing's first bone and is swapped for a hand
        info, new = build("--base", "m337zamb", "--part", "wings", "--side", "right", "--donor", "m337zamb", "--donor-side", "left",
                          "--part", "piece", "--base-bones", "18", "--donor", "m337zamb", "--donor-bones", "14", "--out", "m899n4")
        self.assertEqual(info["ops"][0]["kind"], "wings"); self.assertEqual(info["ops"][1]["kind"], "piece")
        self.assertEqual(owner(info, 18), "m337zamb"); self.assertEqual(owner(info, 15), "m337zamb")
        self.check("below wings", "m899n4")

    def test_a_swap_on_a_swap_of_a_swap(self):
        info, new = build(*UPPER, *FORE, "--part", "piece", "--base-bones", "6", "--donor", "m040andr", "--donor-bones", "14", "--out", "m899n5")
        self.assertEqual(owner(info, 6), "m040andr"); self.assertEqual(len(info["ops"]), 3)
        self.check("hand again", "m899n5")

    def test_sizes_and_colours_of_the_first_swap_do_not_undo_the_second(self):
        info, new = build(*UPPER, "--size", "1.2", *FORE, "--out", "m899n6")
        self.assertEqual(owner(info, 6), "m019kabu")
        self.assertAlmostEqual(info["ops"][0]["size"], 1.2)
        self.check("sized upper", "m899n6")

    def test_unconnected_or_root_swaps_are_still_refused(self):
        with self.assertRaises(fuse.Stop):
            build("--base", "m005grey", "--part", "piece", "--base-bones", "4,6", "--donor", "m040andr", "--donor-bones", "12,14", "--out", "m899n1")


if __name__ == "__main__": unittest.main()
