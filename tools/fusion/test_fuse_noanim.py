#!/usr/bin/env python3
"""B055: m366giru's root bone 0 has a mesh but no animation data (anim = null), so fuse.py could not load it. A bone with no anim is a bone that never
moves (zero offset, zero turn): it loads as one, and the model fuses as a base and as a donor like any other."""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

NEED = ("m366giru", "m005grey")
OUT = "m899k1"


@unittest.skipUnless(have(*NEED), "disc models not present")
class NoAnimBone(unittest.TestCase):
    def test_it_loads_and_bone_0_never_moves(self):
        s = fuse.load_model("m366giru"); self.assertEqual(s.m["bones"][0]["anim"]["ch1"][0][:3], [0, 0, 0])
        R, T = s.fk.pose(fuse.rest_frame_of(s.m)); self.assertEqual(list(T[0]), [0, 0, 0])
        for fr in (0, 40, 400): self.assertTrue((s.fk.pose(fr)[0][0] == R[0]).all())
        a = fuse.analyse(s); self.assertEqual(a.n, 24)

    def test_the_game_file_is_not_changed_by_loading(self):
        import json
        raw = json.load(open(fuse.MODELS + "/m366giru/anim.json")); self.assertIsNone(raw["bones"][0]["anim"])

    def test_it_is_a_base_and_a_donor(self):
        for label, args in (("base", ["--base", "m366giru", "--part", "tail", "--donor", "m005grey"]),
                            ("donor", ["--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m366giru"])):
            try:
                info, new = build(*args, "--out", OUT)
                self.assertTrue(all(b["anim"] is not None for b in new["bones"]), label)     # the output has keys for every bone
                for r in numbers(OUT):
                    print("%s: gap %.2f length %.3f follow %.2f" % (label, r["gap"], r["length_ratio"], r["follow_max_deg"]))
                    self.assertLess(r["gap"], 1.0); self.assertTrue(0.845 <= r["length_ratio"] <= 1.155, (label, r)); self.assertLess(r["follow_max_deg"], 5.0)
            finally: clean(OUT)


if __name__ == "__main__": unittest.main()
