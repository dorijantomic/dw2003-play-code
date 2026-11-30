#!/usr/bin/env python3
"""B104: importing a colour list on m948lab1 took 66 s (53 layers each worked on the whole 4096 x 4096 HD sheet). A layer is now worked on inside the
rectangle round its mask (one texel wider each side). (1) mask_box; (2) the rectangle gives the SAME pixels as working on the whole sheet, edge fringe
included (synthetic model of test_fuse_colour_fringe.py, no disc data); (3) with the disc model m948lab1: a variation of every family of every piece
is made in under 20 s (was 66 s).
Run: python3 test_fuse_colour_box.py"""
import os, sys, time, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
import fuse_colour as fc
import test_fuse_colour_fringe as fr


class BoxTests(unittest.TestCase):
    def test_mask_box(self):
        m = np.zeros((10, 12), bool)
        self.assertIsNone(fc.mask_box(m))
        m[3:5, 6:9] = True
        self.assertEqual(fc.mask_box(m), (3, 5, 6, 9))
        self.assertEqual(fc.mask_box(m, 1), (2, 6, 5, 10))
        m[0, 0] = m[9, 11] = True
        self.assertEqual(fc.mask_box(m, 2), (0, 10, 0, 12))        # kept inside the picture

    def test_rectangle_gives_the_pixels_of_the_whole_sheet(self):
        lo_img, hd_img = fr.sheets(); lo, hd = np.array(lo_img), np.array(hd_img); K = fr.K
        model = fr.model(); pm = {"head": [0], "torso": [1]}
        rep = fc.piece_report(model, lo_img, pm)
        mask = fc.texel_mask(fc.uv_rows(model, fc.bone_faces(model, [0])), fr.N, fr.N)
        groups = rep["head"]["groups"]; targets = {g["id"]: (10, 200, 60) for g in groups[:1]}
        box = fc.mask_box(mask, 1); y0, y1, x0, x1 = box
        cut, cut_hd = (slice(y0, y1), slice(x0, x1)), (slice(y0 * K, y1 * K), slice(x0 * K, x1 * K))
        whole = fc.recolour_image(lo, mask, groups, targets); part = lo.copy(); part[cut] = fc.recolour_image(lo[cut], mask[cut], groups, targets)
        self.assertTrue((whole == part).all())
        mhd = np.repeat(np.repeat(mask, K, 0), K, 1)
        whole_hd = fc.recolour_image(hd, mhd, groups, targets, lo=lo)
        part_hd = hd.copy(); part_hd[cut_hd] = fc.recolour_image(hd[cut_hd], mhd[cut_hd], groups, targets, lo=lo[cut])
        self.assertTrue((whole_hd != hd).any(), "the test must change something")
        self.assertTrue((whole_hd == part_hd).all())


def have(m):
    try: import fuse; return os.path.exists(fuse.MODELS + "/%s/anim.json" % m)
    except Exception: return False


@unittest.skipUnless(have("m948lab1"), "disc models / Lab fusion m948lab1 not present")
class SpeedTests(unittest.TestCase):
    def test_a_variation_of_every_family_is_made_in_seconds(self):
        pm, mj, tex = fc.piece_bone_map("m948lab1"); hd = fc.hd_sheet("m948lab1")
        rep = fc.piece_report(mj, tex, pm)
        changes = [dict(piece=pid, **{"from": [int(x) for x in g["mean"]], "to": [200, 30, 30]}) for pid, r in rep.items() for g in r["groups"] if not g["detail"]]
        self.assertGreater(len(changes), 20)
        t = time.time(); m2, t2, hd2, r = fc.apply_variation_hd(mj, tex, pm, changes, hd=hd); secs = time.time() - t
        print("m948lab1: %d changes in %.1f s" % (len(changes), secs))
        self.assertTrue(r["applied"]); self.assertLess(secs, 20)


if __name__ == "__main__": unittest.main()
