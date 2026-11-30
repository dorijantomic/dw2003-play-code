#!/usr/bin/env python3
"""Every Digimon takes a donor head: a base whose head bone is the skeleton root (it carries the body) or whose head reaches the floor (it carries the
legs) keeps its body motion: the other bones keep their world pose, the joint gap is 0 and the head follows the base's motion within 1 degree. Private; needs the disc models. Run: python3 test_fuse_root_head.py"""
import json, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899rh1"
ROOT_HEAD = ("m013mame", "m037bake", "m004beta", "m366giru")      # the head chain starts at a root
FLOOR_HEAD = ("m210ruka", "m011nume")                              # the head subtree reaches the floor (it carries the legs)
DONORS = ("m020ange", "m005grey")


@unittest.skipUnless(have(*(ROOT_HEAD + FLOOR_HEAD + DONORS)), "disc models not present")
class RootHead(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def swap(self, base, donor):
        info, m = build("--base", base, "--part", "head", "--donor", donor, "--out", OUT)
        return info, m

    def test_numbers_of_every_refused_base(self):
        for base in ROOT_HEAD + FLOOR_HEAD:
            for donor in DONORS:
                self.swap(base, donor); r = numbers(OUT)[0]
                tag = "%s <- %s" % (base, donor)
                self.assertLess(r["gap"], 1.0, tag); self.assertLess(r["follow_max_deg"], 1.0, tag); self.assertGreater(r["length_ratio"], 0.0, tag)

    def test_the_rest_of_the_body_keeps_its_world_pose(self):
        for base in ROOT_HEAD:
            b = fuse.load_model(base); ba = fuse.analyse(b); head = list(fuse.pair_list(ba, "head")[0]["chains"][0])
            info, _ = self.swap(base, "m020ange"); sh = np.array([0.0, float(info.get("body_shift_y", 0.0)), 0.0])      # a head on the floor moves the whole body as a swapped foot does
            nm = json.load(open("%s/%s/anim.json" % (fuse.FUS, OUT))); nfk = fuse.FK(nm)
            moved = {x for h in head[1:] for x in ba.subtree(h)}      # what hangs on a later head bone goes with that bone's new joint
            rest = [i for i in range(len(nm["bones"])) if i not in head and i not in moved and nm["bones"][i]["verts"]]
            if not rest: continue
            worst = 0.0
            for f in fuse.table_frames(b.m)[::40]:
                for i in rest:
                    worst = max(worst, float(np.linalg.norm(nfk.bone(f, i)[1] - b.fk.bone(f, i)[1] - sh)))
            self.assertLess(worst, 0.002 * ba.H, "%s: a bone outside the head moved by %.2f units (key rounding allows 0.002 H)" % (base, worst))


if __name__ == "__main__": unittest.main()
