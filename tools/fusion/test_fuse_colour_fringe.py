#!/usr/bin/env python3
"""B102: recolouring a piece must not leave thin lines of the old colour: (1) low-res texels just outside the piece's UV mask (the bilinear
footprint of its edge) that hold the family's old colour, (2) HD pixels in the old colour that lie over a low-res texel of another family
(the HD art's edge is not aligned to the low-res texel grid). Synthetic model, no disc data.
Run: python3 test_fuse_colour_fringe.py"""
import os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import fuse_colour as fc

N, K = 32, 4
RED1, RED2, GREY, DARK = (200, 30, 30), (150, 20, 20), (170, 170, 170), (20, 20, 20)
def quad(u0, v0, u1, v1):      # two faces (the Lab's face rows: 3 vertex ids, then u,v x3) over the texel rectangle
    s = 256.0 / N
    return [[0, 1, 2, u0 * s, v0 * s, u1 * s, v0 * s, u1 * s, v1 * s], [0, 2, 3, u0 * s, v0 * s, u1 * s, v1 * s, u0 * s, v1 * s]]

def model():
    return {"bones": [{"faces": quad(6, 6, 24, 24)}, {"faces": quad(26, 26, 30, 30)}]}

def sheets():
    lo = np.zeros((N, N, 4), np.uint8); lo[..., 3] = 255; lo[...] = (0, 0, 0, 255)
    lo[4:26, 4:26, :3] = RED1; lo[4:26, 4:26:2, :3] = RED2           # the red face, plus a ring of red texels around the head's UV square
    lo[12:18, 12:18, :3] = GREY; lo[8:10, 8:20, :3] = DARK          # grey and near-black parts inside the head
    lo[26:30, 26:30, :3] = GREY                                      # the torso's own texels
    hd = np.repeat(np.repeat(lo, K, 0), K, 1).copy()
    hd[12 * K:13 * K, 12 * K:13 * K + 2, :3] = RED1                  # HD art whose red edge runs past the low-res texel grid: red pixels over a grey texel
    hd[13 * K:14 * K, 17 * K + 2:18 * K, :3] = RED2
    return Image.fromarray(lo, "RGBA"), Image.fromarray(hd, "RGBA")

class FringeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = model(); cls.lo, cls.hd = sheets(); cls.pm = {"head": [0], "torso": [1]}
        rep = fc.piece_report(cls.model, cls.lo, cls.pm)
        cls.red = next(g for g in rep["head"]["groups"] if g["name"].startswith("red") and not g["detail"])
        cls.m2, cls.t2, cls.hd2, cls.rep = fc.apply_variation_hd(cls.model, cls.lo, cls.pm, [dict(piece="head", **{"from": cls.red["mean"], "to": [0, 0, 0]})], hd=cls.hd)
        cls.a0 = np.array(cls.lo); cls.a2 = np.array(cls.t2); cls.h0 = np.array(cls.hd); cls.h2 = np.array(cls.hd2)
        cls.mask = fc.texel_mask(fc.uv_rows(cls.model, [0]), N, N); cls.tmask = fc.texel_mask(fc.uv_rows(cls.model, [1]), N, N)
        cls.ring = ndi.binary_dilation(cls.mask, iterations=1) & ~cls.mask & ~cls.tmask
        cls.old = np.isin(fc.keys_of(cls.a0[..., :3].reshape(-1, 3)).reshape(N, N), cls.red["keys"])

    def test_preconditions(self):
        self.assertTrue((self.ring & self.old).any(), "the sheet must have old-colour texels just outside the mask")
        self.assertEqual(self.a2.shape, self.a0.shape)

    def test_low_res_no_old_colour_left_on_the_piece_or_its_one_texel_edge(self):
        left = (self.mask | self.ring) & self.old & (self.a2[..., :3] == self.a0[..., :3]).all(2)
        self.assertEqual(int(left.sum()), 0)

    def test_low_res_nothing_changes_away_from_the_piece(self):
        far = ~ndi.binary_dilation(self.mask, structure=np.ones((3, 3), bool))
        self.assertTrue((self.a2[far] == self.a0[far]).all())

    def test_hd_no_old_colour_left_on_the_piece(self):
        up = np.repeat(np.repeat(self.mask | self.ring, K, 0), K, 1)
        px = self.h2[..., :3].astype(float)
        d = np.min([np.abs(px - np.array(c, float)).sum(2) for c in (RED1, RED2)], axis=0)
        self.assertEqual(int((up & (d < 30)).sum()), 0)

    def test_hd_nothing_changes_away_from_the_piece(self):
        far = np.repeat(np.repeat(~ndi.binary_dilation(self.mask, structure=np.ones((3, 3), bool)), K, 0), K, 1)
        self.assertTrue((self.h2[far] == self.h0[far]).all())

    def test_torso_untouched(self):
        t = np.repeat(np.repeat(self.tmask, K, 0), K, 1)
        self.assertTrue((self.a2[self.tmask] == self.a0[self.tmask]).all() and (self.h2[t] == self.h0[t]).all())

if __name__ == "__main__":
    unittest.main()
