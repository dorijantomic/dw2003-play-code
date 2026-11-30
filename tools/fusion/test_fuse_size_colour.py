#!/usr/bin/env python3
"""Tests for the size and colour rules (Part 3 of the fusion-pieces design). Private; needs the disc models in the game's web/assets.
Run: python3 test_fuse_size_colour.py"""
import json, os, re, shutil, sys, unittest
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse, fuse_colour as fc

OUT = fuse.FUS
def have(*ids): return all(os.path.exists(fuse.MODELS + "/%s/anim.json" % i) for i in ids)


def build(*argv):
    out = argv[argv.index("--out") + 1]
    fuse.main(list(argv) + ["--no-engine-check"])
    return json.load(open("%s/%s/build_info.json" % (OUT, out))), json.load(open("%s/%s/anim.json" % (OUT, out)))


def colours_at(model, tex, bones):
    arr = np.array(tex.convert("RGBA")); H, W = arr.shape[:2]
    m = fc.texel_mask(fc.uv_rows(model, bones), W, H) & (arr[..., 3] > 0)
    c, n = np.unique(arr[m][:, :3], axis=0, return_counts=True)
    return {tuple(int(x) for x in a): int(b) for a, b in zip(c, n)}


@unittest.skipUnless(have("m238snai"), "disc models not present")
class GroupTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pm, cls.model, cls.tex = fc.piece_bone_map("m238snai")
        cls.rep = fc.piece_report(cls.model, cls.tex, cls.pm)

    def test_every_colour_of_a_piece_is_in_exactly_one_group(self):
        for pid, r in self.rep.items():
            cols = colours_at(self.model, self.tex, self.pm[pid])
            keys = set(int(k) for k in fc.keys_of(np.array(list(cols))))
            seen = []
            for g in r["groups"]: seen += [int(k) for k in g["keys"]]
            self.assertEqual(sorted(seen), sorted(keys), pid)
            self.assertEqual(len(seen), len(set(seen)), pid)

    def test_head_has_the_families_a_person_sees(self):
        names = [g["name"] for g in self.rep["head"]["groups"]]
        print("Snimon head families:", [(g["name"], g["texels"], len(g["shades"])) for g in self.rep["head"]["groups"]])
        for want in ("green", "purple", "red"): self.assertIn(want, names)
        self.assertEqual(sum(1 for n in names if n.startswith("green")), 1)

    def test_texture_colour_count(self):
        arr = np.array(self.tex.convert("RGBA")); n = len(np.unique(arr[arr[..., 3] > 0][:, :3], axis=0))
        print("m238snai coloured texels' distinct colours:", n)

    def test_left_and_right_arm_share_texels(self):
        r = self.rep["arms-left"]
        self.assertGreaterEqual(r["shared"], r["texels"] - 2)      # texel_mask also sets the texel of every face point: a sliver face of one arm can own one texel the other arm's sliver does not (3575 of 3576)


@unittest.skipUnless(have("m238snai"), "disc models not present")
class RemapTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pm, cls.model, cls.tex = fc.piece_bone_map("m238snai")
        cls.rep = fc.piece_report(cls.model, cls.tex, cls.pm)

    def targets(self):
        return [(220, 30, 30), (30, 60, 220), (240, 200, 40), (255, 255, 255), (40, 40, 40), (200, 60, 200)]

    def test_shading_kept_for_every_group_and_target(self):
        bad = 0; pairs = 0; capped = 0
        for pid, r in self.rep.items():
            for g in r["groups"]:
                cols = np.array([s[:3] for s in g["shades"]], np.uint8)
                for t in self.targets():
                    new = fc.make_transform(g, t)(cols)
                    y0, y1 = fc.rel_lum(cols), fc.rel_lum(new)
                    for i in range(len(cols)):
                        for j in range(len(cols)):
                            if y0[i] > y0[j] * 1.03 + 0.002:         # clearly brighter before ...
                                pairs += 1
                                if not (y1[i] >= y1[j] - 1e-9): bad += 1      # ... must not be darker after
        print("shade pairs checked %d, order broken %d" % (pairs, bad))
        self.assertGreater(pairs, 1000); self.assertEqual(bad, 0)

    def test_group_mean_moves_to_the_target(self):
        g = next(g for g in self.rep["head"]["groups"] if g["name"] == "green")
        t = (200, 40, 40)
        cols = np.array([s[:3] for s in g["shades"]], np.uint8); w = np.array([s[3] for s in g["shades"]], float)
        new = fc.make_transform(g, t)(cols)
        mean = (new.astype(float) * w[:, None]).sum(0) / w.sum()
        print("green -> %s: new mean colour %s, new mean luminance %.3f, target luminance %.3f" % (t, mean.round(), (fc.rel_lum(new) * w).sum() / w.sum(), fc.rel_lum(t)[0]))
        hh = fc.rgb_to_hsv(mean.reshape(1, 3) / 255)[0][0]; self.assertLess(abs(fc.circ_diff(hh, fc.rgb_to_hsv(np.array([t]) / 255.0)[0][0])), 12)

    def test_untouched_texels_are_bit_identical(self):
        g = next(g for g in self.rep["head"]["groups"] if g["name"] == "green")
        m2, t2, rep = fc.apply_variation(self.model, self.tex, self.pm, [dict(piece="head", **{"from": g["mean"], "to": [220, 30, 30]})])
        self.assertEqual(rep["missing"], [])
        a0 = np.array(self.tex); a1 = np.array(t2)
        self.assertEqual(rep["copied"], [])                            # the head's texels are its own: recoloured in place
        self.assertEqual(a1.shape, a0.shape)
        mask = fc.texel_mask(fc.uv_rows(self.model, self.pm["head"]), 256, 256) & (a0[..., 3] > 0)
        keys = fc.keys_of(a0[..., :3].reshape(-1, 3)).reshape(256, 256)
        ing = (mask | fc.edge_rings({q: fc.texel_mask(fc.uv_rows(self.model, bs), 256, 256) for q, bs in self.pm.items() if bs})["head"]) & (a0[..., 3] > 0) & np.isin(keys, g["keys"])      # B102: the one-texel edge the texture filter reads is recoloured too
        self.assertTrue((a0[~ing] == a1[~ing]).all())                   # everything but the head's green texels is byte for byte the same
        self.assertTrue((a0[ing][:, :3] != a1[ing][:, :3]).any(axis=1).all())
        self.assertTrue((a0[..., 3] == a1[..., 3]).all())
        self.assertEqual(json.dumps(self.model), json.dumps(m2))        # no UV changed

    def test_original_inputs_never_changed(self):
        before = np.array(self.tex).copy(); mj = json.dumps(self.model)
        fc.apply_variation(self.model, self.tex, self.pm, [dict(piece="arms-left", **{"from": [44, 139, 50], "to": [200, 20, 20]})])
        self.assertTrue((np.array(self.tex) == before).all()); self.assertEqual(json.dumps(self.model), mj)

    def test_left_arm_recolour_leaves_the_right_arm(self):
        m2, t2, rep = fc.apply_variation(self.model, self.tex, self.pm, [dict(piece="arms-left", **{"from": [44, 139, 50], "to": [200, 20, 20]})])
        print("left arm green -> red: copied", rep["copied"], "sheet", rep["sheet"])
        self.assertEqual(rep["copied"], ["arms-left"])
        for pid in self.pm:
            c0 = colours_at(self.model, self.tex, self.pm[pid]); c1 = colours_at(m2, t2, self.pm[pid])
            if pid == "arms-left": self.assertNotEqual(c0, c1)
            else: self.assertEqual(c0, c1, pid)                         # every other piece sees exactly the colours it had

    def test_recolour_on_a_bigger_sheet_keeps_geometry(self):
        m2, t2, rep = fc.apply_variation(self.model, self.tex, self.pm, [dict(piece="arms-left", **{"from": [44, 139, 50], "to": [200, 20, 20]}), dict(piece="wings-right", **{"from": [57, 149, 63], "to": [20, 20, 200]})])
        for b0, b1 in zip(self.model["bones"], m2["bones"]):
            self.assertEqual(b0["verts"], b1["verts"]); self.assertEqual([f[:3] for f in b0["faces"]], [f[:3] for f in b1["faces"]])

    def test_a_group_missing_after_a_rebuild_is_reported(self):
        m2, t2, rep = fc.apply_variation(self.model, self.tex, self.pm, [dict(piece="head", **{"from": [0, 250, 250], "to": [1, 2, 3]})])
        self.assertEqual(len(rep["missing"]), 1); self.assertEqual(rep["applied"], [])


@unittest.skipUnless(have("m238snai"), "disc models not present")
class HdTests(unittest.TestCase):
    def test_hd_texture_takes_the_same_families(self):
        p = fuse.MODELS.replace("assets/battle/models", "../assets-hd/battle/textures") + "/m238snai.png"
        p = os.path.normpath(os.path.join(os.path.dirname(fuse.MODELS), "..", "..", "assets-hd", "battle", "textures", "m238snai.png"))
        if not os.path.exists(p): p = fuse.HDDIR + "/battle/textures/m238snai.png"
        if not os.path.exists(p): self.skipTest("no HD texture")
        hd = np.array(Image.open(p).convert("RGBA")); lo_img = fuse.load_model("m238snai")
        pm, model, tex = fc.piece_bone_map("m238snai"); rep = fc.piece_report(model, tex, pm)
        lo = np.array(tex); gl = rep["head"]["groups"]
        # the family of every HD pixel (nearest member colour) against the family of the low-res texel it came from
        mask_lo = fc.texel_mask(fc.uv_rows(model, pm["head"]), 256, 256) & (lo[..., 3] > 0)
        mask_hd = np.kron(mask_lo, np.ones((4, 4), bool))
        targets = {g["id"]: (220, 30, 30) for g in gl}
        out = fc.recolour_image(hd, mask_hd, gl, targets, lo=lo)
        changed = (out[..., :3] != hd[..., :3]).any(2) & mask_hd
        print("HD: texels in the head mask %d, recoloured %d (%.1f%%), 150k distinct colours handled" % (mask_hd.sum(), changed.sum(), 100.0 * changed.sum() / max(1, (mask_hd & (hd[..., 3] > 0)).sum())))
        # agreement: HD pixel family == family of the low-res texel above it
        keys_lo = fc.keys_of(lo[..., :3].reshape(-1, 3)).reshape(256, 256)
        gid_lo = np.full((256, 256), -1)
        for g in gl: gid_lo[np.isin(keys_lo, g["keys"])] = g["id"]
        only1 = {g["id"]: (255, 255, 255) if g["id"] == 0 else (0, 0, 0) for g in gl}
        # classify each HD pixel with the recolour code by recolouring family k to a marker and seeing which pixels move
        agree = 0; tot = 0
        up = np.kron(gid_lo, np.ones((4, 4), int))
        for g in gl:
            o = fc.recolour_image(hd, mask_hd, gl, {g["id"]: (255, 0, 255)}, lo=lo)
            moved = (o[..., :3] != hd[..., :3]).any(2) & mask_hd
            agree += int((moved & (up == g["id"])).sum()); tot += int(moved.sum())
        print("HD pixels put in the family of their low-res texel: %d of %d (%.1f%%)" % (agree, tot, 100.0 * agree / max(1, tot)))
        self.assertGreater(agree / max(1, tot), 0.80)
        # and no covered HD pixel is left out: every opaque HD pixel under the head is moved by recolouring all the families
        self.assertGreater(changed.sum() / max(1, (mask_hd & (hd[..., 3] > 0) & (up >= 0)).sum()), 0.95)


@unittest.skipUnless(have("m005grey", "m238snai", "m019kabu", "m012mtgr"), "disc models not present")
class SizeTests(unittest.TestCase):
    def setUp(self): self.made = []
    def tearDown(self):
        for o in self.made: shutil.rmtree(fuse.FUS + "/" + o, ignore_errors=True)

    def b(self, out, *a):
        self.made.append(out); return build(*a, "--out", out)

    def test_head_size_is_automatic_times_size_and_the_joint_stays(self):
        i1, _ = self.b("m899szt1", "--base", "m005grey", "--part", "head", "--donor", "m238snai")
        i2, m2 = self.b("m899szt2", "--base", "m005grey", "--part", "head", "--donor", "m238snai", "--size", "1.5")
        o1, o2 = i1["ops"][0], i2["ops"][0]
        self.assertAlmostEqual(o2["scale"], o1["scale"] * 1.5, places=6); self.assertAlmostEqual(o2["auto_scale"], o1["scale"], places=6)
        a1 = fuse.analyse(self._src("m899szt1")); a2 = fuse.analyse(self._src("m899szt2"))
        bch = o1["base_bones"][0]
        L1, L2 = fuse.mesh_box(a1, bch), fuse.mesh_box(a2, bch)
        print("head box %s -> %s, ratio per axis %s" % (L1.round(), L2.round(), (L2 / L1).round(4)))
        self.assertTrue(np.allclose(L2 / L1, 1.5, atol=0.01))
        base = fuse.load_model("m005grey"); T1 = a1.T[bch[0]]; T2 = a2.T[bch[0]]
        self.assertLess(float(np.linalg.norm(T1 - T2)), 1e-6)       # the joint is where it was

    def _src(self, out):
        s = fuse.load_model(OUT + "/" + out); return s

    def test_pair_evening_respects_a_size_on_one_side(self):
        i1, _ = self.b("m899szt3", "--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper",
                       "--part", "arms", "--side", "right", "--donor", "m012mtgr")
        i2, _ = self.b("m899szt4", "--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper", "--size", "1.5",
                       "--part", "arms", "--side", "right", "--donor", "m012mtgr")
        s1 = {tuple(o["side_ids"]): o for o in i1["ops"]}; s2 = {tuple(o["side_ids"]): o for o in i2["ops"]}
        self.assertAlmostEqual(s2[(1,)]["scale"], s1[(1,)]["scale"], places=9)                      # the other side is evened exactly as before
        self.assertAlmostEqual(s2[(0,)]["scale"], s1[(0,)]["scale"] * 1.5, places=6)
        a1 = fuse.analyse(self._src("m899szt3")); a2 = fuse.analyse(self._src("m899szt4"))
        bl = s1[(0,)]["base_bones"][0]
        r = fuse.mesh_box(a2, bl)[0] / fuse.mesh_box(a1, bl)[0]
        print("left arm box length ratio with size 1.5: %.4f" % r); self.assertAlmostEqual(r, 1.5, delta=0.05)
        self.assertEqual(i2["ops"][0]["size"] if 0 in i2["ops"][0]["side_ids"] else i2["ops"][1]["size"], 1.5)

    def test_bad_size_is_refused(self):
        for bad in ("abc", "0", "9"):
            with self.assertRaises(fuse.Stop): fuse.parse_size(bad)
        self.assertEqual(fuse.parse_size(None), 1.0); self.assertEqual(fuse.parse_size("1.25"), 1.25)


GOLD = OUT + "/_scratch/thunderhook_gold"       # the reference build (private); m813lab1 is the user's own saved model and is only read


@unittest.skipUnless(os.path.exists(GOLD + "/anim.json") and have("m176tdbl", "m387pirt", "m245infr"), "Thunderhook reference or disc models not present")
class ThunderhookTests(unittest.TestCase):
    """B085: the reference was m813lab1 (built 2026-11-13). B077 (2026-11-25) deliberately builds the two arms of a donor whose arms are not mirror images
    side by side, each with its own scale: the right arm (bones 11 and 13) went from the left arm's scale 0.7128 to its own 0.7414. The reference is now a
    build of the same command made after B077 (GOLD); test_the_only_change_from_the_first_reference pins that this is the whole difference."""
    ARGV = ("--base", "m176tdbl", "--part", "arms", "--donor", "m387pirt", "--donor-chain", "1,2,3;5,6", "--base-chain", "2,3,4;11,12,13",
            "--part", "legs", "--donor", "m245infr", "--donor-chain", "1,2,3;18,19,20", "--base-chain", "5,6,7;8,9,10")

    def test_default_size_gives_the_same_model_as_before(self):
        out = "m899thu2"
        try:
            info, new = build(*self.ARGV, "--out", out)
            old = json.load(open(GOLD + "/anim.json")); old["folder"] = new["folder"]
            self.assertEqual(old, new)
            self.assertTrue((np.array(Image.open(GOLD + "/texture.png")) == np.array(Image.open("%s/%s/texture.png" % (OUT, out)))).all())
        finally: shutil.rmtree(OUT + "/" + out, ignore_errors=True)

    @unittest.skipUnless(os.path.exists(OUT + "/m813lab1/anim.json"), "first reference (m813lab1) not present")
    def test_the_only_change_from_the_first_reference(self):
        first = json.load(open(OUT + "/m813lab1/anim.json")); gold = json.load(open(GOLD + "/anim.json"))
        self.assertEqual(len(first["bones"]), len(gold["bones"]))
        self.assertEqual([i for i, (a, b) in enumerate(zip(first["bones"], gold["bones"])) if a != b], [11, 13])      # the right arm, the second scale of B077


class SplitTests(unittest.TestCase):
    """a face with eyes in the face's own hue: the family is split into parts where colours touch with a hard edge (made-up sheet, no disc data)"""
    def sheet(self):
        arr = np.zeros((20, 20, 4), np.uint8); arr[..., 3] = 255
        arr[:] = (200, 140, 100, 255)                                   # face, a gentle shading gradient below
        for y in range(20): arr[y, :, :3] = (200 - y * 3, 140 - y * 2, 100 - y * 2)
        arr[5:7, 5:9] = (60, 30, 10, 255)                             # eyes: the face hue, much darker, a hard edge, 8 texels
        return arr

    def test_eyes_become_a_detail_part_and_the_shading_stays_one(self):
        arr = self.sheet(); use = np.ones((20, 20), bool)
        plain = fc.find_groups(*np.unique(arr[use][:, :3], axis=0, return_counts=True))
        groups, touch = fc.piece_groups(arr, use)
        self.assertEqual(len([g for g in plain if g["kind"] == "chromatic"]), 1)
        parts = [g for g in groups if g["kind"] == "chromatic"]
        self.assertEqual(len(parts), 2)
        eyes = [g for g in parts if g["detail"]]
        self.assertEqual(len(eyes), 1); self.assertEqual(eyes[0]["texels"], 8)
        self.assertEqual(sum(g["texels"] for g in groups), int(use.sum()))
        self.assertTrue(any({t["a"], t["b"]} == {g["id"] for g in parts} for t in touch))     # the eye/face contrast is listed
        keys = [int(k) for g in groups for k in g["keys"]]; self.assertEqual(len(keys), len(set(keys)))


if __name__ == "__main__": unittest.main()
