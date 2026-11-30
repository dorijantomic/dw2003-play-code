#!/usr/bin/env python3
"""Tests for the HD (Remaster) sheets of fusions and colour variations. Private; needs the disc models and their HD sheets in the game's web/assets and web/assets-hd.
Run: python3 test_fuse_hd.py"""
import json, os, shutil, sys, unittest
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse, fuse_colour as fc

K = fuse.HD_SCALE
BASE, DONOR = "m005grey", "m238snai"
FUSION, VAR_NAME = "m899hdt1", "hdtest"


def have_hd(*ids): return all(os.path.exists(fuse.HDDIR + "/battle/textures/%s.png" % i) and os.path.exists(fuse.MODELS + "/%s/anim.json" % i) for i in ids)
def listed(model_id):
    mp = fuse.HDDIR + "/manifest.json"
    return any(r.get("path") == "battle/textures/%s.png" % model_id for r in json.load(open(mp)).get("assets", []))


def clean(model_id):
    shutil.rmtree(fuse.FUS + "/" + model_id, ignore_errors=True); shutil.rmtree(fuse.MODELS + "/" + model_id, ignore_errors=True)
    if os.path.exists(fuse.TEXDIR + "/%s.png" % model_id): os.remove(fuse.TEXDIR + "/%s.png" % model_id)
    fuse.install_hd(model_id, None)


@unittest.skipUnless(have_hd(BASE, DONOR), "disc models or their HD sheets not present")
class FusionHdTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        clean(FUSION)
        fuse.main(["--base", BASE, "--part", "head", "--donor", DONOR, "--out", FUSION, "--install", "--no-engine-check"])
        cls.info = json.load(open("%s/%s/build_info.json" % (fuse.FUS, FUSION)))
        cls.lo = Image.open("%s/%s/texture.png" % (fuse.FUS, FUSION)).convert("RGBA")
        cls.hd = Image.open("%s/%s/texture_hd.png" % (fuse.FUS, FUSION)).convert("RGBA")

    @classmethod
    def tearDownClass(cls):
        fc.delete_variation(FUSION, VAR_NAME); clean(FUSION)

    def test_hd_sheet_is_k_times_the_low_res_one_and_installed_and_listed(self):
        self.assertEqual(self.hd.size, (self.lo.size[0] * K, self.lo.size[1] * K))
        self.assertTrue(os.path.exists(fuse.HDDIR + "/battle/textures/%s.png" % FUSION)); self.assertTrue(listed(FUSION))

    def test_every_block_is_the_parts_own_hd_sheet_at_the_same_place(self):
        names = {"base": BASE, "donor0": DONOR}
        for sid, blk in self.info["blocks"].items():
            src = Image.open(fuse.HDDIR + "/battle/textures/%s.png" % names[sid]).convert("RGBA")
            x0, y0, x1, y1 = [v * K for v in blk["source_rect"]]; px, py = [v * K for v in blk["at"]]
            a = np.array(src.crop((x0, y0, x1, y1))); b = np.array(self.hd.crop((px, py, px + x1 - x0, py + y1 - y0)))
            self.assertTrue((a == b).all(), sid)

    def test_hd_covers_the_same_pixels_as_the_low_res_sheet(self):
        a = np.array(self.lo)[..., 3] > 0; b = np.array(self.hd.convert("RGBa").resize(self.lo.size, Image.BOX).convert("RGBA"))[..., 3] > 0
        self.assertLess(float((a != b).mean()), 0.05)

    def test_variation_has_its_own_hd_sheet_recoloured_where_the_low_res_one_is(self):
        pm, mj, tex = fc.piece_bone_map(FUSION); rep = fc.piece_report(mj, tex, pm)
        g = max(rep["head"]["groups"], key=lambda x: x["texels"])
        r = fc.generate(FUSION, VAR_NAME, [dict(piece="head", **{"from": g["mean"], "to": [200, 20, 20]})])
        vid = r["id"]
        self.assertTrue(listed(vid)); lo2 = np.array(Image.open(fuse.TEXDIR + "/%s.png" % vid).convert("RGBA")); hd2 = np.array(Image.open(fuse.HDDIR + "/battle/textures/%s.png" % vid).convert("RGBA"))
        self.assertEqual(hd2.shape[0], lo2.shape[0] * K)
        hd1 = np.array(self.hd)
        if hd1.shape != hd2.shape: self.skipTest("the variation needed private texels: its sheet is bigger")
        lo1 = np.array(self.lo); lo_changed = (lo1[..., :3] != lo2[..., :3]).any(2)
        self.assertTrue(lo_changed.any())
        hd_changed = (hd1[..., :3] != hd2[..., :3]).any(2)
        from scipy import ndimage as ndi
        up = np.repeat(np.repeat(ndi.binary_dilation(lo_changed, structure=np.ones((3, 3), bool)), K, 0), K, 1)       # B102: HD art whose edge runs past the texel grid joins the family within one texel
        self.assertFalse((hd_changed & ~up).any(), "an HD pixel changed under a low-res texel that did not")
        up0 = np.repeat(np.repeat(lo_changed, K, 0), K, 1)
        self.assertGreater(float((hd_changed & up0).sum()) / max(1, int((up0 & (hd1[..., 3] > 0)).sum())), 0.95)
        fc.delete_variation(FUSION, VAR_NAME)
        self.assertFalse(listed(vid)); self.assertFalse(os.path.exists(fuse.HDDIR + "/battle/textures/%s.png" % vid))


if __name__ == "__main__":
    unittest.main()
