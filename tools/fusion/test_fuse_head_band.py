#!/usr/bin/env python3
"""JOB 2 (2026-11-26): a swapped head ends inside the same length band as a limb (LEN_BAND, 0.85 to 1.15), measured by the two numbers the eye and the check
read: the mesh box length of the head (the longest extent of its box) and the bbox diagonal (the check line "part length"). The box wins when the two cannot
both fit, the largest box dimension never goes above the band. A head already inside the band keeps its scale. Private; needs the disc models.
Run: python3 test_fuse_head_band.py"""
import json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899hb1"
BIG = (("m037bake", "m020ange"), ("m004beta", "m020ange"), ("m013mame", "m020ange"), ("m052moja", "m020ange"), ("m005grey", "m020ange"))
SMALL = (("m020ange", "m005grey"), ("m376skya", "m005grey"))
LO, HI = fuse.LEN_BAND; SL = 0.01


def ratios(base_id, out):
    """(box length new/base, bbox diagonal new/base, largest dimension new/base) of the head, measured on the finished model"""
    base = fuse.load_model(base_id); ba = fuse.analyse(base)
    new = fuse.Src(); new.spec = out; new.m = json.load(open("%s/%s/anim.json" % (fuse.FUS, out))); new.fk = fuse.FK(new.m); new.tex = None
    na = fuse.analyse(new, units=False); bch = fuse.pair_list(ba, "head")[0]["chains"][0]
    eb, en = fuse.mesh_box(ba, bch), fuse.mesh_box(na, bch)
    ne = [b for b in bch if fuse.nonempty(new.m, b)]; nb = [b for b in bch if fuse.nonempty(base.m, b)]
    return float(en[0] / eb[0]), fuse.blob_diagonal(na, ne) / fuse.blob_diagonal(ba, nb), float(max(en) / max(eb))


@unittest.skipUnless(have("m037bake", "m020ange", "m005grey", "m011nume", "m031pata", "m004beta", "m013mame", "m052moja", "m376skya"), "disc models not present")
class HeadBand(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_a_head_too_big_is_brought_into_the_band(self):
        for base, donor in BIG:
            build("--base", base, "--part", "head", "--donor", donor, "--out", OUT)
            bl, dg, mx = ratios(base, OUT); tag = "%s <- %s: box length %.3f, diagonal %.3f" % (base, donor, bl, dg)
            self.assertLessEqual(bl, HI + SL, tag); self.assertLessEqual(mx, HI + SL, tag)

    def test_a_head_too_small_is_brought_into_the_band(self):
        for base, donor in SMALL:
            build("--base", base, "--part", "head", "--donor", donor, "--out", OUT)
            bl, dg, mx = ratios(base, OUT); tag = "%s <- %s: box length %.3f, diagonal %.3f" % (base, donor, bl, dg)
            self.assertGreaterEqual(bl, LO - SL, tag)

    def test_a_head_inside_the_band_keeps_its_scale(self):
        # B089: the old check built nume <- pata and pinned scale 1.395, but that scale belonged to a head turned onto the base's mesh-centre direction (the very
        # bug B089 removes); the head keeps its own orientation now, its box is longer, and the band rule (1.15) correctly takes it down to 0.967.
        # The rule itself: numbers already inside the band give factor 1 and no note.
        for nums in ((1.0, 1.0, 1.0), (1.14, 1.10, 1.14), (0.86, 0.9, 0.86)):
            self.assertEqual(fuse.head_band_factor(*nums), (1.0, ""), nums)

    def test_the_oversized_case_does_not_float_and_still_follows(self):
        build("--base", "m037bake", "--part", "head", "--donor", "m020ange", "--out", OUT)
        r = numbers(OUT)[0]
        self.assertLess(r["gap"], 1.0); self.assertLess(r["follow_max_deg"], 1.0)

    def test_the_users_size_is_still_on_top(self):
        info, _ = build("--base", "m037bake", "--part", "head", "--donor", "m020ange", "--size", "1.3", "--out", OUT)
        bl, _, _ = ratios("m037bake", OUT)
        self.assertGreater(bl, HI + SL)      # 130 percent of an in-band head is a bigger head, on purpose

    def test_the_users_size_keeps_a_placed_head_on_the_base_head(self):
        build("--base", "m037bake", "--part", "head", "--donor", "m020ange", "--size", "1.3", "--out", OUT)
        base = fuse.load_model("m037bake"); ba = fuse.analyse(base)
        new = fuse.Src(); new.spec = OUT; new.m = json.load(open("%s/%s/anim.json" % (fuse.FUS, OUT))); new.fk = fuse.FK(new.m); new.tex = None
        na = fuse.analyse(new, units=False)
        low = max(float(v[:, 1].max()) for v in na.V if len(v)); low_b = max(float(v[:, 1].max()) for v in ba.V if len(v))
        self.assertLessEqual((low - low_b) / ba.H, fuse.HEAD_FLOOR_SLACK + 1e-6)


if __name__ == "__main__": unittest.main()
