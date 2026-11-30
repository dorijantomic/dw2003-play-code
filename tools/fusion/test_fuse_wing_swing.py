#!/usr/bin/env python3
"""B057: a donor wing group with fewer bones than the base's (Kabuterimon: one bone per wing, two wings a side; Airdramon: three bones per wing) was aimed
along the base's FIRST segment only, so the grafted wing sat 20 degrees off the base wing's own direction and never followed the base's later bones:
its swing path ran 0.47 body heights lower. Rule: the last piece of the new part is aimed, in every frame, at the centroid of everything the base part has
from that bone on (rest and motion), the riding wings counting as part of the new piece. Test: the direction from the joint to the part's mesh centroid
stays within 1 degree of the base's in every table frame."""
import os, sys, json, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have, OUT as FUS

OUT = "m899w1"


def centroid_dir_errors(out):
    """per op side: the angles (deg) between the base's and the new part's joint-to-mesh-centroid directions, over the table frames"""
    info = json.load(open("%s/%s/build_info.json" % (FUS, out))); base = fuse.load_model(info["base"])
    new = fuse.Src(); new.spec = out; new.path = "%s/%s/anim.json" % (FUS, out); new.m = json.load(open(new.path)); new.fk = fuse.FK(new.m); new.tex = None
    tf = fuse.table_frames(base.m)
    def centroid(src, bones, f): return np.concatenate([fuse.vis_v(*src.fk.bone(f, b), np.array(src.m["bones"][b]["verts"], float).reshape(-1, 3)) for b in bones]).mean(0)
    res = []
    for op in info["ops"]:
        for ch in op["base_bones"]:
            res.append(max(fuse.angdeg(centroid(base, ch, f) - base.fk.bone(f, ch[0])[1], centroid(new, ch, f) - new.fk.bone(f, ch[0])[1]) for f in tf))
    return res


@unittest.skipUnless(have("m007aird", "m019kabu"), "disc models not present")
class WingSwing(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_two_wings_a_side_on_a_three_bone_wing_follow_the_base_wing(self):
        build("--base", "m007aird", "--part", "wings", "--donor", "m019kabu", "--out", OUT)
        errs = centroid_dir_errors(OUT); print("two donor wings a side, centroid direction error deg", errs)
        for e in errs: self.assertLess(e, 1.0)
        for r in numbers(OUT): self.assertLess(r["follow_max_deg"], 1.0); self.assertTrue(0.845 <= r["length_ratio"] <= 1.155, r)

    def test_one_donor_wing_a_side_follows_too(self):
        build("--base", "m007aird", "--part", "wings", "--donor", "m019kabu", "--donor-chain", "3;4", "--out", OUT)
        errs = centroid_dir_errors(OUT); print("one donor wing a side, centroid direction error deg", errs)
        for e in errs: self.assertLess(e, 1.0)
        for r in numbers(OUT): self.assertLess(r["follow_max_deg"], 1.0)


if __name__ == "__main__": unittest.main()
