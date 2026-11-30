#!/usr/bin/env python3
"""B084: a donor head on a base whose head is the skeleton root or sits at the floor hangs no lower than the base's lowest vertex, keeps joint gap 0 and
follows the base's motion within 1 degree; a normal base's head is placed as before. Private; needs the disc models. Run: python3 test_fuse_head_floor.py"""
import json, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899hf1"
CASES = (("m028veda", "m020ange"), ("m013mame", "m020ange"), ("m037bake", "m031pata"), ("m004beta", "m020ange"), ("m166dkgm", "m020ange"), ("m210ruka", "m005grey"))
NEED = tuple(sorted({x for c in CASES for x in c} | {"m031pata"}))


def hang(base_id, out):
    """how far (body heights) the new head's lowest rest vertex is below the base's lowest vertex (y is down)"""
    base = fuse.load_model(base_id); ba = fuse.analyse(base)
    new = fuse.Src(); new.spec = out; new.m = json.load(open("%s/%s/anim.json" % (fuse.FUS, out))); new.fk = fuse.FK(new.m); new.tex = None
    na = fuse.analyse(new, units=False)
    info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, out)))
    own = sorted({b for c in info["ops"][0]["base_bones"] for x in c for b in ba.subtree(x)})
    return (max(float(na.V[b][:, 1].max()) for b in own if len(na.V[b])) - max(float(v[:, 1].max()) for v in ba.V if len(v))) / ba.H


@unittest.skipUnless(have(*NEED), "disc models not present")
class HeadFloor(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_no_head_below_the_base_floor_and_the_follow_stays(self):
        for base, donor in CASES:
            info, _ = build("--base", base, "--part", "head", "--donor", donor, "--out", OUT)
            r = numbers(OUT)[0]; tag = "%s <- %s" % (base, donor)
            self.assertLessEqual(hang(base, OUT), fuse.HEAD_FLOOR_SLACK + 1e-6, tag)
            self.assertLess(r["gap"], 1.0, tag); self.assertLess(r["follow_max_deg"], 1.0, tag)

    def test_a_head_that_fits_hangs_no_lower_than_the_base(self):
        # B089: a donor head now keeps its own rest orientation everywhere, so it may need the floor placement where the old aim did not; either way it hangs within the limit
        info, _ = build("--base", "m031pata", "--part", "head", "--donor", "m020ange", "--out", OUT)
        self.assertLessEqual(hang("m031pata", OUT), fuse.HEAD_FLOOR_SLACK + 1e-6)

    def test_every_head_bone_is_compared_by_motion_only(self):
        # B089: all head bones keep the donor head's own orientation (no direction from the mesh centre), so all are compared by their motion
        base = fuse.load_model("m028veda"); ba = fuse.analyse(base); bch = fuse.pair_list(ba, "head")[0]["chains"][0]
        self.assertEqual(fuse.weak_aims(ba, ba, bch, [0], "blob"), frozenset([0]))
        self.assertEqual(fuse.weak_aims(ba, ba, bch, [0], "chain"), frozenset())


if __name__ == "__main__": unittest.main()
