#!/usr/bin/env python3
"""B089: a grafted head keeps the donor head\x27s own rest orientation (its face points where it did in the donor model), whatever the base head looks
like, and still follows the base\x27s motion. Measured as the turn (Kabsch) between the donor head bone\x27s vertices and the same vertices on the new
model: it must be under 1 degree. WarGreymon <- SkullGreymon was 44 degrees (head) and 103 (jaw) before. Private; needs the disc models.
Run: python3 test_fuse_head_facing.py"""
import json, math, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899hf2"
CASES = (("m213wgre", "m026skul"), ("m054mgdr", "m384koet"), ("m374kybi", "m025vegi"), ("m375taom", "m406tot2"), ("m254pldr", "m215sman"),
         ("m461cdr1", "m393cnnd"), ("m327runx", "m429ivr2"), ("m383pken", "m007aird"), ("m225dago", "m227garb"), ("m406tot2", "m041giro"))
NEED = tuple(sorted({x for c in CASES for x in c}))


def kabsch_deg(A, B):
    A = A - A.mean(0); B = B - B.mean(0); U, S, Vt = np.linalg.svd(A.T @ B); d = np.sign(np.linalg.det(Vt.T @ U.T))
    R = Vt.T @ np.diag([1, 1, d]) @ U.T
    return math.degrees(math.acos(max(-1.0, min(1.0, (np.trace(R) - 1) / 2))))


def head_turns(base_id, donor_id, out):
    """per head bone: degrees the donor head bone\x27s mesh is turned on the new model (scale does not matter)"""
    info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, out))); op = info["ops"][0]
    da = fuse.analyse(fuse.load_model(donor_id))
    new = fuse.Src(); new.spec = out; new.m = json.load(open("%s/%s/anim.json" % (fuse.FUS, out))); new.fk = fuse.FK(new.m); new.tex = None
    na = fuse.analyse(new, units=False)
    res = []
    for bch, dch, slots in zip(op["base_bones"], op["donor_bones"], op["slots"]):
        for j, b in enumerate(bch):
            parts = [da.V[dch[k]] for k in slots[j] if len(da.V[dch[k]])]
            if not parts or not len(na.V[b]): continue
            dv = np.concatenate(parts); nv = na.V[b][:len(dv)]
            if len(dv) >= 4 and len(nv) == len(dv): res.append(kabsch_deg(dv, nv))
    return res


@unittest.skipUnless(have(*NEED), "disc models not present")
class HeadFacing(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_the_donor_head_keeps_its_own_orientation_and_follows(self):
        for base, donor in CASES:
            build("--base", base, "--part", "head", "--donor", donor, "--out", OUT)
            tag = "%s <- %s" % (base, donor)
            turns = head_turns(base, donor, OUT)
            self.assertTrue(turns, tag)
            self.assertLess(max(turns), 1.0, "%s: head bones turned %s deg" % (tag, [round(t, 1) for t in turns]))
            r = numbers(OUT)[0]
            self.assertLess(r["gap"], 1.0, tag); self.assertLess(r["follow_max_deg"], 1.0, tag)


if __name__ == "__main__": unittest.main()
