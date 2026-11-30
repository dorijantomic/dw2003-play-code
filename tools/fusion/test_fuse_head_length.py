#!/usr/bin/env python3
"""The 'piece' line of --check must give the same length ratio as the 'part length' line (it printed 0.000 for a head, whose length is its
bounding-box diagonal, not a reach to a tip centre). Private; needs the disc models. Run: python3 test_fuse_head_length.py"""
import contextlib, io, os, re, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, numbers, clean, have

OUT = "m899hl1"


@unittest.skipUnless(have("m005grey", "m020ange"), "disc models not present")
class HeadLength(unittest.TestCase):
    def tearDown(self): clean(OUT)

    def test_piece_line_length_equals_part_length_line(self):
        build("--base", "m005grey", "--part", "head", "--donor", "m020ange", "--out", OUT)
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf): fuse.main(["--out", OUT, "--check-only", "--no-engine-check"])
        text = buf.getvalue()
        part = float(re.search(r"part length .*? new/base: ([0-9.]+)", text).group(1))
        row = numbers(OUT)[0]
        self.assertGreater(part, 0.0)
        self.assertAlmostEqual(row["length_ratio"], part, places=3)
        self.assertIn("length new/base %.3f" % part, text)


if __name__ == "__main__": unittest.main()
