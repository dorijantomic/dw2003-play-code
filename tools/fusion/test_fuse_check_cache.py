#!/usr/bin/env python3
"""The build checks of fuse.py with and without the check cache must print exactly the same text; a size change of one piece must
measure again only that piece. Private; needs the disc models and the built fusions m813lab1 and m868lab1.
Run: python3 test_fuse_check_cache.py"""
import os, re, shutil, subprocess, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse

FUSE = HERE + "/fuse.py"


def check(model, *flags):
    r = subprocess.run([sys.executable, FUSE, "--out", model, "--check-only"] + list(flags), capture_output=True, text=True)
    stats = re.search(r"check cache: (\d+) results reused, (\d+) calculated", r.stderr)
    return r.stdout, (int(stats.group(1)), int(stats.group(2))) if stats else None


def have(*ids): return all(os.path.exists(fuse.FUS + "/%s/build_info.json" % i) for i in ids)


@unittest.skipUnless(have("m813lab1", "m868lab1"), "built fusions not present")
class CheckCache(unittest.TestCase):
    def test_same_text_cold_warm_uncached(self):
        for model in ("m813lab1", "m868lab1"):
            shutil.rmtree(fuse.CACHE + "/check", ignore_errors=True)
            cold, s1 = check(model); warm, s2 = check(model); plain, s3 = check(model, "--no-check-cache")
            self.assertEqual(cold, plain, model + " cold")
            self.assertEqual(warm, plain, model + " warm")
            self.assertEqual(s2[1], 0, "a second check calculates nothing")
            self.assertEqual(s3[0], 0, "--no-check-cache reuses nothing")

    def test_size_change_measures_only_that_piece(self):
        out = "m899chk1"
        def build(size):
            r = subprocess.run([sys.executable, FUSE, "--base", "m176tdbl", "--part", "arms", "--donor", "m387pirt", "--donor-chain", "1,2,3;5,6", "--base-chain", "2,3,4;11,12,13",
                                "--size", str(size), "--part", "legs", "--donor", "m245infr", "--donor-chain", "1,2,3;18,19,20", "--base-chain", "5,6,7;8,9,10", "--out", out], capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stdout[-300:] + r.stderr[-300:])
        shutil.rmtree(fuse.CACHE + "/check", ignore_errors=True)
        try:
            build(1.0); check(out)
            build(1.4); text, stats = check(out)
            plain, _ = check(out, "--no-check-cache")
            self.assertEqual(text, plain)
            # the 2 arm sides (and the bones they carry) are new; the 2 leg sides, their bones, the base's numbers are reused
            self.assertGreater(stats[0], stats[1], "most results are reused: %s" % (stats,))
            self.assertLessEqual(stats[1], 12, "only the arms and what they carry are measured again: %s" % (stats,))
        finally:
            shutil.rmtree(fuse.FUS + "/" + out, ignore_errors=True)


if __name__ == "__main__":
    unittest.main()
