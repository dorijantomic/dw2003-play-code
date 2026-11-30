"""Paint units (fuse_units.py + fuse_colour.py): the units cover every face once, a change to one unit changes nothing outside it (and its one-texel edge ring),
a unit's change wins over its piece's change, a piece change alone is what it was before units existed. Uses the saved fusions in $DW3_FUSION_DIR/favorites.json.
Run: python3 -m unittest test_fuse_units   (in tools/fusion)"""
import json, os, sys, unittest
import numpy as np
from scipy import ndimage as ndi

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse, fuse_colour as fc, fuse_units as fu

FAV = [f["model"] for f in json.load(open(os.path.join(fuse.FUS, "favorites.json")))]
COLOUR = [255, 0, 255]


class Toy(unittest.TestCase):
    def test_islands_split_on_shared_vertices(self):
        bone = dict(faces=[[0, 1, 2, 0, 0, 0, 0, 0, 0], [1, 2, 3, 0, 0, 0, 0, 0, 0], [4, 5, 6, 0, 0, 0, 0, 0, 0]])
        isl = fu.islands(bone)
        self.assertEqual(isl, [[0, 1], [2]])

    def test_island_that_is_small_pointed_and_out_is_a_unit(self):
        def tri(a, b, c, base): return [base + a, base + b, base + c, 0, 0, 0, 0, 0, 0]
        verts = [[x, y, 0.0] for x in range(5) for y in range(5)]               # a 5x5 block of the body
        faces = [[i, i + 1, i + 5, 0, 0, 0, 0, 0, 0] for i in range(0, 19) if (i % 5) < 4]
        # a thin spike far above the block: 4 triangles in a strip sharing vertices only among themselves
        base = len(verts); spike = [[2.0, -6.0 - k, 0.0] for k in range(3)] + [[2.4, -6.0 - k, 0.0] for k in range(3)]
        verts += spike
        faces += [tri(0, 1, 3, base), tri(1, 4, 3, base), tri(1, 2, 4, base), tri(2, 5, 4, base)]
        bone = dict(verts=verts, faces=faces)
        got = fu.island_units(bone, np.array(verts, float), 20.0)
        self.assertEqual([k for k, *_ in got], [1])
        self.assertGreaterEqual(got[0][2], fu.UP_SHARE)                          # y is down: it points up from the block (smaller y)
        self.assertEqual(fu.island_word("Head", got[0][2], "head"), "Horn")
        self.assertEqual(fu.island_word("Hand", got[0][2], "arms-left"), "Claw")
        self.assertEqual(fu.island_word("Forearm", got[0][2], "arms-left"), "Spike")

    def test_piece_ids(self):
        for ok in ("torso", "head", "arms-left", "piece-12", "add-3-5", "arms-left:9", "head:20.1", "torso:0", "piece-12:5"):
            self.assertTrue(fc.valid_piece_id(ok), ok)
        for bad in ("hand", "arms-left:", "arms-left:x", "arms-left:1.", "nope:3", "", None):
            self.assertFalse(fc.valid_piece_id(bad), bad)


class Real(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cache = {}

    def data(self, m):
        if m not in self.cache:
            pm, mj, tex = fc.piece_bone_map(m); order, units = fu.unit_map(fuse.load_model(m), pm)
            self.cache[m] = (pm, mj, tex, order, units, fc.unit_report(mj, tex, units))
        return self.cache[m]

    def test_units_cover_every_face_once_and_ids_are_stable(self):
        for m in FAV:
            pm, mj, tex, order, units, _ = self.data(m)
            seen = [x for uid in order for x in units[uid]["faces"]]
            want = [(b, fi) for bones in pm.values() for b in bones for fi in range(len(mj["bones"][b]["faces"]))]
            self.assertEqual(sorted(seen), sorted(want), m)
            self.assertEqual(len(seen), len(set(seen)), m)
            self.assertEqual(order, fu.unit_map(fuse.load_model(m), pm)[0], m)
            self.assertTrue(all(fc.valid_piece_id(u) for u in order), m)

    def sample_points(self, model, faces):
        pts = []
        for b, fi in faces:
            f = model["bones"][b]["faces"][fi]; p = np.array([[f[3], f[4]], [f[5], f[6]], [f[7], f[8]]], float)
            for w in ((1 / 3, 1 / 3, 1 / 3), (.8, .1, .1), (.1, .8, .1), (.1, .1, .8)): pts.append(np.array(w) @ p)
        return np.array(pts).reshape(-1, 4, 2)

    def colours(self, model, faces, arr):
        H, W = arr.shape[:2]; p = self.sample_points(model, faces)
        x = np.floor(p[..., 0] / 256.0 * W).astype(int) % W; y = np.floor(p[..., 1] / 256.0 * H).astype(int) % H
        return arr[y, x]                       # (faces, 4, 4)

    def biggest(self, rep, uid, pid_groups=None):
        g = max(rep[uid]["groups"], key=lambda g: g["texels"]); return g

    def run_change(self, m, changes, hd=None):
        pm, mj, tex, order, units, _ = self.data(m)
        return fc.apply_variation_hd(mj, tex, pm, changes, units=units, hd=hd)

    def faces_changed(self, m, out, faces):
        """how many of these faces show another colour in the new sheet than in the old one (4 sample points per face)"""
        pm, mj, tex, order, units, _ = self.data(m)
        m2, t2 = out[0], np.array(out[1].convert("RGBA")); old = np.array(tex.convert("RGBA"))
        a = self.colours(mj, faces, old); b = self.colours(m2, faces, t2)
        return int((a != b).any(2).any(1).sum())

    def isolation(self, m, uid):
        pm, mj, tex, order, units, rep = self.data(m)
        g = self.biggest(rep, uid); ch = [dict(piece=uid, **{"from": g["mean"], "to": COLOUR})]
        out = self.run_change(m, ch); m2, t2 = out[0], np.array(out[1].convert("RGBA")); old = np.array(tex.convert("RGBA"))
        self.assertEqual(out[3]["missing"], [], uid)
        mine = set(units[uid]["faces"]); others = [x for u in order if u != uid for x in units[u]["faces"]]
        n_in = self.faces_changed(m, out, sorted(mine)); n_out = self.faces_changed(m, out, others)
        # texels that carry a colour the old sheet never had = the recoloured ones: all inside the unit's mask and its one-texel edge ring
        H, W = t2.shape[:2]
        oldk = set(fc.keys_of(old[old[..., 3] > 0][:, :3]).tolist()); newk = fc.keys_of(t2[..., :3]).reshape(H, W)
        fresh = (t2[..., 3] > 0) & ~np.isin(newk, list(oldk))
        mask = fc.texel_mask(fc.uv_rows(m2, sorted(mine)), W, H)
        near = ndi.binary_dilation(mask, structure=np.ones((3, 3), bool))
        outside = int((fresh & ~near).sum())
        print("   %s %-16s unit faces %3d changed %3d | other faces %4d changed %d | new-colour texels %5d, outside unit+ring %d" % (m, uid, len(mine), n_in, len(others), n_out, int(fresh.sum()), outside))
        self.assertGreater(n_in, 0, uid); self.assertEqual(n_out, 0, uid); self.assertEqual(outside, 0, uid)
        return out

    def test_hand_only_changes_the_hand(self):
        for m, hand, fore in (("m863lab1", "arms-left:9", "arms-left:8"), ("m881lab1", "arms-left:14", "arms-left:13"), ("m859lab1", "arms-left:4", "arms-left:3"), ("m904lab1", "arms-right:13", "arms-right:11")):
            self.isolation(m, hand)
            self.isolation(m, fore)

    def test_horn_island_leaves_the_head_alone(self):
        for m, horn in (("m881lab1", "head:8.6"), ("m881lab1", "head:8.7"), ("m929lab1", "head:20.1"), ("m886lab1", "arms-left:7.1")):
            self.isolation(m, horn)

    def test_unit_change_wins_over_the_piece_change(self):
        m, pid, uid = "m881lab1", "arms-left", "arms-left:14"
        pm, mj, tex, order, units, urep = self.data(m); prep = fc.piece_report(mj, tex, pm)
        gp = max(prep[pid]["groups"], key=lambda g: g["texels"]); gu = self.biggest(urep, uid)
        cp = dict(piece=pid, **{"from": gp["mean"], "to": [0, 200, 0]}); cu = dict(piece=uid, **{"from": gu["mean"], "to": [200, 0, 0]})
        P = self.run_change(m, [cp]); U = self.run_change(m, [cu]); B = self.run_change(m, [cp, cu])
        old = np.array(tex.convert("RGBA")); mine = units[uid]["faces"]; rest = [x for u in order if u != uid for x in units[u]["faces"]]
        col = lambda out, faces: self.colours(out[0], faces, np.array(out[1].convert("RGBA")))
        # outside the unit: both changes = the piece's change alone
        self.assertTrue((col(B, rest) == col(P, rest)).all())
        # in the unit: where the unit's change moved a sample point it shows the unit's colour, everywhere else the piece's
        o, u, p, b = self.colours(mj, mine, old), col(U, mine), col(P, mine), col(B, mine)
        moved_u = (u != o).any(2)
        self.assertTrue(moved_u.any())
        self.assertTrue((b[moved_u] == u[moved_u]).all())
        self.assertTrue((b[~moved_u] == p[~moved_u]).all())
        print("   %s %s: %d of %d sample points the unit's colour, %d the piece's" % (m, uid, int(moved_u.sum()), moved_u.size, int((~moved_u).sum())))

    def test_piece_change_is_the_same_with_or_without_units(self):
        for m in FAV[:6]:
            pm, mj, tex, order, units, _ = self.data(m); rep = fc.piece_report(mj, tex, pm)
            ch = [dict(piece=pid, **{"from": r["groups"][0]["mean"], "to": COLOUR}) for pid, r in rep.items() if r["groups"]]
            A = fc.apply_variation_hd(mj, tex, pm, ch); B = fc.apply_variation_hd(mj, tex, pm, ch, units=units)
            self.assertEqual(json.dumps(A[0]), json.dumps(B[0]), m); self.assertTrue((np.array(A[1]) == np.array(B[1])).all(), m); self.assertEqual(A[3], B[3], m)

    def test_hd_sheet_follows_the_unit(self):
        m, uid = "m881lab1", "arms-left:14"
        pm, mj, tex, order, units, rep = self.data(m); hd = fc.hd_sheet(m)
        if hd is None: self.skipTest("no HD sheet")
        g = self.biggest(rep, uid); out = fc.apply_variation_hd(mj, tex, pm, [dict(piece=uid, **{"from": g["mean"], "to": COLOUR})], units=units, hd=hd)
        self.assertIsNotNone(out[2]); k = out[2].size[0] // out[1].size[0]
        new = np.array(out[2].convert("RGBA")); mask = fc.texel_mask(fc.uv_rows(out[0], units[uid]["faces"]), out[1].size[0], out[1].size[1])
        near = np.repeat(np.repeat(ndi.binary_dilation(mask, structure=np.ones((3, 3), bool)), k, 0), k, 1)
        old_hd = np.array(hd.convert("RGBA")); oldk = set(fc.keys_of(old_hd[old_hd[..., 3] > 0][:, :3]).tolist())
        fresh = (new[..., 3] > 0) & ~np.isin(fc.keys_of(new[..., :3]).reshape(new.shape[:2]), list(oldk))
        print("   HD sheet x%d: %d recoloured pixels, %d outside the unit+ring" % (k, int(fresh.sum()), int((fresh & ~near).sum())))
        self.assertGreater(int(fresh.sum()), 0); self.assertEqual(int((fresh & ~near).sum()), 0)

    def test_live_sheet_gives_every_unit_its_own_texels(self):
        m = "m881lab1"; ls = fc.live_sheet(m); pm, mj, tex, order, units, _ = self.data(m)
        self.assertEqual(set(ls["units"]), set(order))
        import base64
        W, H = ls["width"], ls["height"]
        def full(v):            # a unit's mask holds only the rectangle box = [x, y, w, h] of the sheet
            x0, y0, w, h = v["box"]; out = np.zeros((H, W), bool)
            if w and h: out[y0:y0 + h, x0:x0 + w] = np.unpackbits(np.frombuffer(base64.b64decode(v["mask"]), np.uint8))[:w * h].astype(bool).reshape(h, w)
            return out.ravel()
        bits = {u: full(v) for u, v in ls["units"].items()}
        size = len(json.dumps(ls["units"]))
        count = sum(b.astype(int) for b in bits.values())
        print("   live sheet %dx%d: %d units, most units on one texel: %d, unit masks %d KB" % (W, H, len(bits), int(count.max()), size // 1024))
        self.assertEqual(int(count.max()), 1)
        # the 3D view lights a unit by its mask: every sample point of the unit's faces, on the live sheet's UVs, lies in the unit's own mask
        import io
        from PIL import Image
        alpha = np.array(Image.open(io.BytesIO(base64.b64decode(ls["png"]))).convert("RGBA"))[..., 3]      # a sample point on a see-through texel has no colour to light or paint
        allhit = alltot = 0
        for uid, u in units.items():
            hit = tot = 0
            for b, fi in u["faces"]:
                r = ls["uvs"][str(b)][fi]; p = np.array([[r[0], r[1]], [r[2], r[3]], [r[4], r[5]]], float)
                for w in ((1 / 3, 1 / 3, 1 / 3), (.8, .1, .1), (.1, .8, .1), (.1, .1, .8)):
                    q = np.array(w) @ p; x = int(np.floor(q[0] / 256.0 * W)) % W; y = int(np.floor(q[1] / 256.0 * H)) % H
                    tot += 1; hit += int(bits[uid][y * W + x] or alpha[y, x] == 0)
            self.assertEqual(hit, tot, uid)       # also a degenerate or one-texel face: texel_mask sets the texel of every sample point (it fell just outside the polygon fill before: 12 of 4000 points on m881lab1)
            allhit += hit; alltot += tot
        print("   %d of %d sample points of the units' faces lie in their own mask" % (allhit, alltot))
        for pid, v in ls["pieces"].items():                 # a piece's texels are the texels of its units
            pb = np.unpackbits(np.frombuffer(base64.b64decode(v["mask"]), np.uint8))[:W * H].astype(bool)
            un = np.zeros(W * H, bool)
            for u, vv in ls["units"].items():
                if vv["piece"] == pid: un |= bits[u]
            self.assertTrue((un & ~pb).sum() == 0, pid)


if __name__ == "__main__":
    unittest.main(verbosity=2)
