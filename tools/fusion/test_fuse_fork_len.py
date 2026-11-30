#!/usr/bin/env python3
"""B058: a donor arm whose last mesh is a big blob (Gallantmon's shield and lance, hand-marked as bones 1,2,3 + side branch 4) has its mesh centre near the
shoulder, so 'first origin to tip centre' says 0.42 of the base arm while the arm is as big as the base's (box length 0.88). Where the reach of the new
part is below the band but its mesh box length is inside it, the box length is the length (same family as B071), in the check and in the build."""
import os, sys, json, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

NEED = ("m005grey", "m369duke")
OUT = "m899k2"


class Fork(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False)
        json.dump({"m369duke": {"arms-left": [1, 2, 3, 4]}}, self.tmp); self.tmp.close()
        self.old = os.environ.get("FUSE_OVERRIDES"); os.environ["FUSE_OVERRIDES"] = self.tmp.name
    def tearDown(self):
        if self.old is None: os.environ.pop("FUSE_OVERRIDES", None)
        else: os.environ["FUSE_OVERRIDES"] = self.old
        os.unlink(self.tmp.name); clean(OUT)

    def rows(self, *args):
        build(*args, "--out", OUT); return numbers(OUT)

    @unittest.skipUnless(have(*NEED), "disc models not present")
    def test_hand_marked_forked_left_arm_is_in_band(self):
        rows = self.rows("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m369duke")
        self.assertEqual(len(rows), 1); r = rows[0]; print("fork left: gap %.2f length %.3f follow %.2f" % (r["gap"], r["length_ratio"], r["follow_max_deg"]))
        self.assertLess(r["gap"], 1.0); self.assertTrue(0.845 <= r["length_ratio"] <= 1.155, r["length_ratio"]); self.assertLess(r["follow_max_deg"], 5.0)

    @unittest.skipUnless(have(*NEED), "disc models not present")
    def test_the_same_donor_unmarked_right_arm_is_in_band_too(self):
        r = self.rows("--base", "m005grey", "--part", "arms", "--side", "right", "--donor", "m369duke")[0]
        print("duke right: length %.3f" % r["length_ratio"]); self.assertTrue(0.845 <= r["length_ratio"] <= 1.155, r["length_ratio"])


if __name__ == "__main__": unittest.main()
