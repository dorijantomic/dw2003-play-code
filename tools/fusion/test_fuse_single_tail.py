#!/usr/bin/env python3
"""A single-bone tail swapped onto Greymon (Drimogemon's bone 16, centred on its own joint) measured 0.204 of the base tail (reach = origin to mesh centre,
which is tiny for a part centred on its joint) although its box length is 0.85 of the base's. Same rule as B058: reach below the band and box length
inside it -> the box length is the length. Normal tails keep their numbers (Phoenixmon [9,10] 1.151, Dokugumon [25,26] 1.149)."""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899k3"
G = "m005grey"
# length new/base measured before the change (fuse.py.bak_k), the same builds
KEEP = {"phoenix": (["--base", G, "--part", "tail", "--donor", "m059houo"], 1.1507),
        "dokugumon": (["--base", G, "--part", "tail", "--donor", "m166dkgm"], 1.1488),
        "kabu_piece": (["--base", G, "--part", "piece", "--base-bones", "15,16,17", "--donor", "m019kabu", "--donor-bones", "9"], 0.85)}


def length(args):
    build(*args, "--out", OUT)
    try: return [r["length_ratio"] for r in numbers(OUT)]
    finally: clean(OUT)


@unittest.skipUnless(have(G, "m038dori", "m059houo", "m166dkgm", "m019kabu"), "disc models not present")
class SingleBoneTail(unittest.TestCase):
    def test_drimogemon_drill_tail_is_in_band(self):
        got = length(["--base", G, "--part", "tail", "--donor", "m038dori"]); print("drill tail", got)
        self.assertEqual(len(got), 1); self.assertTrue(0.845 <= got[0] <= 1.155, got)

    def test_drimogemon_drill_as_a_swapped_piece_is_in_band(self):
        got = length(["--base", G, "--part", "piece", "--base-bones", "15,16,17", "--donor", "m038dori", "--donor-bones", "16"]); print("drill piece", got)
        self.assertEqual(len(got), 1); self.assertTrue(0.845 <= got[0] <= 1.155, got)

    def test_normal_tails_keep_their_length(self):
        for name, (args, want) in KEEP.items(): self.assertAlmostEqual(length(args)[0], want, delta=0.0006, msg=name)


if __name__ == "__main__": unittest.main()
