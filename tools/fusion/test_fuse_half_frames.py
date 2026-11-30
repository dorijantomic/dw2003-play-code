#!/usr/bin/env python3
"""B086: the half-frame direction check is not run against a base pose that is no motion: a key pair that wraps (a spin of almost a full turn inside one
frame, m013mame frames 289-290) or a hard cut (m031pata frames 99-100) leaves the shortest turn. Private; needs the disc models. Run: python3 test_fuse_half_frames.py"""
import contextlib, io, os, re, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import clean, have

OUT = "m899hh1"


def head_bones(model):
    ba = fuse.analyse(model); return list(fuse.pair_list(ba, "head")[0]["chains"][0])


@unittest.skipUnless(have("m013mame", "m031pata", "m005grey", "m020ange"), "disc models not present")
class HalfFrames(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_the_base_spin_and_the_hard_cut_are_found(self):
        for base, frame in (("m013mame", 289), ("m031pata", 99)):
            m = fuse.load_model(base); bones = head_bones(m)
            self.assertFalse(fuse.half_on_path(m.fk, bones, frame), "%s frame %d" % (base, frame))
            self.assertTrue(fuse.half_on_path(m.fk, bones, 12), "%s frame 12" % base)

    def check_text(self, base, donor):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf): fuse.main(["--base", base, "--part", "head", "--donor", donor, "--out", OUT, "--check", "--no-engine-check"])
        return buf.getvalue()

    def test_no_half_frame_spike_on_the_spin_and_the_cut(self):
        for base, donor, limit in (("m013mame", "m005grey", 1.0), ("m031pata", "m020ange", 10.0)):
            t = self.check_text(base, donor); tag = "%s <- %s" % (base, donor)
            self.assertIn("not measured, the base itself leaves the shortest turn", t, tag)
            worst = max(float(x) for x in re.findall(r"\((\d+\.\d+), \d+\.\d+, \d+\.\d+\)", re.search(r"half frames, max/mean/p99 deg per segment: (\[.*\])", t).group(1)))
            self.assertLess(worst, limit, tag)


if __name__ == "__main__": unittest.main()
