#!/usr/bin/env python3
"""B079: after each side gets its own scale, a base arm whose mesh box is 2 to 3 times its reach (a clock-hand arm, extra empty bones, a riding chain)
could still read out of the 0.85-1.15 band: the build keeps the BOX in band (the box is what the eye sees) and let the reach go, but the check judged
the reach (m143clok left 2.02, m020ange right 2.08, m150omgm right 1.57, m178kngt right 1.38, m376skya right 0.44). Rule (generalising B058): when the reach
of the new part is out of the band while its box length is inside it, the box length is the length of both parts, as box_length_rule says; a bound
lands a hair off the band edge (0.8499, 1.1501), which is still in band."""
import os, sys, copy, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import have

TOL = fuse.LEN_SLACK      # the band edge as the project reads it (0.845-1.155; the length bound lands a hair off the edge)


def arm_ratio(base_id, donor_id, side):
    B = fuse.load_model(base_id); BA = fuse.analyse(B); D = fuse.load_model(donor_id); DA = fuse.analyse(D)
    bch = fuse.select_side(BA, "arms", None, "b", side); dch = fuse.select_side(DA, "arms", None, "d", side)
    new = copy.deepcopy(B.m); new["folder"] = "scan"
    inf, _ = fuse.refined_graft(new, BA, DA, "arms", bch, dch, "d", side_ids=[fuse.SIDE_INDEX[side]])
    N = fuse.Src(); N.m = new; N.fk = fuse.FK(new); N.spec = "scan"; N.tex = None
    r = fuse.piece_row(N, fuse.analyse(N, units=False), B, BA, dict(ops=[inf], body_shift_y=0.0), inf, 0, BA.H, fuse.table_frames(B.m))
    return r["length_ratio"], r["follow_max_deg"]


CASES = [("m143clok", "m005grey", "left"), ("m020ange", "m012mtgr", "right"), ("m150omgm", "m005grey", "right"),
         ("m178kngt", "m143clok", "right"), ("m376skya", "m020ange", "right")]


class BoxReach(unittest.TestCase):
    def test_every_side_lands_in_band(self):
        lo, hi = fuse.LEN_BAND
        for b, d, side in CASES:
            if not have(b, d): self.skipTest("disc models not present")
            ratio, fol = arm_ratio(b, d, side)
            print("%s %s <- %s: length new/base %.4f, follow %.2f deg" % (b, side, d, ratio, fol))
            self.assertGreaterEqual(ratio, lo - TOL, "%s %s" % (b, side)); self.assertLessEqual(ratio, hi + TOL, "%s %s" % (b, side))
            self.assertLess(fol, 1.0)


if __name__ == "__main__": unittest.main()
