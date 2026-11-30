#!/usr/bin/env python3
"""B071: a swapped piece whose base mesh is centred on its own joint (Zanbamon's flat bone 18) has no reach worth measuring (origin to mesh centre is
tiny): its length is the box length, so a Greymon hand on it is no longer scaled to 3.6x. Swaps whose base reaches out from the joint keep their numbers."""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

NEED = ("m005grey", "m040andr", "m019kabu", "m337zamb")
OUT = "m899c71"
# length new/base measured before the B071 change (fuse.py.bak_b071), the same builds
BEFORE = {
    "arm_piece": (["--base", "m005grey", "--part", "piece", "--base-bones", "4,5", "--donor", "m040andr", "--donor-bones", "12,13"], 0.8504),
    "fore": (["--base", "m005grey", "--part", "piece", "--base-bones", "6", "--donor", "m019kabu", "--donor-bones", "9"], 1.1502),
    "arms_left": (["--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m040andr"], 1.0173),
    "wings": (["--base", "m337zamb", "--part", "wings", "--side", "right", "--donor", "m337zamb", "--donor-side", "left"], 0.9305),
    "tail_piece": (["--base", "m005grey", "--part", "piece", "--base-bones", "15,16,17", "--donor", "m019kabu", "--donor-bones", "9"], 0.85),
}


def length(args):
    build(*args, "--out", OUT)
    try: return [r["length_ratio"] for r in numbers(OUT)]
    finally: clean(OUT)


@unittest.skipUnless(have(*NEED), "disc models not present")
class Centred(unittest.TestCase):
    def test_greymon_hand_on_zanbamons_flat_bone_18_is_not_3_6_times_as_long(self):
        got = length(["--base", "m337zamb", "--part", "piece", "--base-bones", "18", "--donor", "m005grey", "--donor-bones", "6"])
        self.assertEqual(len(got), 1); self.assertTrue(0.845 <= got[0] <= 1.155, got)

    def test_swaps_that_reach_out_from_their_joint_keep_their_length(self):
        for name, (args, want) in BEFORE.items():
            got = length(args)
            self.assertAlmostEqual(got[0], want, delta=0.0006, msg=name)


if __name__ == "__main__": unittest.main()
