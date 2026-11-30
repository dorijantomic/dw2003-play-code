#!/usr/bin/env python3
"""B078: the base's motion table can use the very last frame (frame = total_frames, where the base has its own key). graft() keyed frames 0..total_frames-1 only,
so the new part HELD the pose of the frame before while the base moved on: the Myotismon (m066vand) arms followed the base 2.13 deg off at frame 1475, Etemon's
arms 12 deg. Rule: when the base's table reaches total_frames, the grafted bones are keyed there too; a base whose table stops earlier keeps exactly the keys
it had (so older builds stay byte for byte the same)."""
import os, sys, json, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899l1"


def last_key(m, bones):
    return max(k[3] for b in bones for k in m["bones"][b]["anim"]["ch2"] if k[3] != fuse.SENT)


class LastFrame(unittest.TestCase):
    def tearDown(self): clean(OUT)

    @unittest.skipUnless(have("m066vand"), "disc models not present")
    def test_myotismon_arms_follow_the_base_to_the_last_frame(self):
        build("--base", "m066vand", "--part", "arms", "--donor", "m066vand", "--out", OUT)
        for r in numbers(OUT): print("vand arms: follow %.2f deg" % r["follow_max_deg"]); self.assertLess(r["follow_max_deg"], 1.0)

    @unittest.skipUnless(have("m042etem", "m066vand"), "disc models not present")
    def test_etemon_arms_follow_the_base_to_the_last_frame(self):
        build("--base", "m042etem", "--part", "arms", "--donor", "m066vand", "--out", OUT)
        for r in numbers(OUT): print("etemon arms: follow %.2f deg" % r["follow_max_deg"]); self.assertLess(r["follow_max_deg"], 1.0)

    @unittest.skipUnless(have("m005grey", "m019kabu"), "disc models not present")
    def test_a_base_whose_table_stops_earlier_keeps_its_keys(self):
        base = fuse.load_model("m005grey"); T = base.m["total_frames"]
        self.assertLess(max(fuse.table_frames(base.m)), T)
        info, new = build("--base", "m005grey", "--part", "arms", "--donor", "m019kabu", "--donor-chain", "upper", "--out", OUT)
        self.assertEqual(last_key(new, [4, 5, 6]), T - 1)


if __name__ == "__main__": unittest.main()
