#!/usr/bin/env python3
"""Tests for the fusion-pieces rules of fuse.py (private; needs the disc models in the game's web/assets)."""
import json, os, re, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); GAME = os.path.dirname(os.path.dirname(HERE)); sys.path.insert(0, HERE)
import fuse

BONEMAP = GAME + "/web/fight/digimon-bonemap.ts"


def bonemap_rows():
    txt = open(BONEMAP).read(); rows = {}
    for m in re.finditer(r'^\s*"(m[0-9a-z_]+)":(\{.*\}),\s*$', txt, re.M):
        try: rows[m.group(1)] = json.loads(m.group(2))
        except ValueError: pass
    return rows


def have(*ids):
    return all(os.path.exists(fuse.MODELS + "/%s/anim.json" % i) for i in ids)


class SideTests(unittest.TestCase):
    def test_left_is_negative_x_on_every_high_confidence_model(self):
        rows = bonemap_rows(); self.assertGreater(len(rows), 200)
        bad, n, unloadable = [], 0, []
        for folder, r in rows.items():
            if r.get("sc") != "high" or not have(folder): continue
            try: a = fuse.analyse(fuse.load_model(folder))
            except TypeError: unloadable.append(folder); continue      # fuse.load_model cannot read a bone without anim (m366giru): not part of this job
            for L, R in ((r.get("aL"), r.get("aR")), (r.get("lL"), r.get("lR"))):
                if not L or not R: continue
                cx = lambda ch: float(np.concatenate([a.V[b] for b in ch if len(a.V[b])])[:, 0].mean())
                n += 1
                if not (cx(L) * fuse.LEFT_SIGN > 0 and cx(R) * fuse.LEFT_SIGN < 0): bad.append(folder)
        print("left/right pairs checked: %d, exceptions: %s, models fuse cannot load: %s" % (n, bad, unloadable))
        self.assertGreater(n, 150); self.assertEqual(bad, [])

    def test_side_of_chain(self):
        a = fuse.analyse(fuse.load_model("m005grey")); pair = fuse.select(a, "arms", None, "x")
        self.assertEqual(fuse.side_of_chain(a, pair[0]), "left"); self.assertEqual(fuse.side_of_chain(a, pair[1]), "right")


OUT = fuse.FUS


def build(*argv):
    """run fuse.main in-process; returns (build_info, new_model_json)"""
    out = argv[argv.index("--out") + 1]
    fuse.main(list(argv) + ["--no-engine-check"])
    return json.load(open("%s/%s/build_info.json" % (OUT, out))), json.load(open("%s/%s/anim.json" % (OUT, out)))


@unittest.skipUnless(have("m005grey", "m019kabu", "m012mtgr"), "disc models not present")
class SingleSideTests(unittest.TestCase):
    def test_old_pair_recipe_is_byte_identical(self):
        gold = json.load(open(OUT + "/_scratch/pieces_gold/anim.json"))      # built with the fuse.py from before this work: arms from m019kabu (upper) on m005grey
        _, new = build("--base", "m005grey", "--part", "arms", "--donor", "m019kabu", "--donor-chain", "upper", "--out", "m899gold2")
        gold["folder"] = new["folder"]          # only the output name differs
        self.assertEqual(new, gold)

    def test_left_op_changes_only_the_left_chain(self):
        ba = fuse.analyse(fuse.load_model("m005grey")); L, R = fuse.select(ba, "arms", None, "x")
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper", "--out", "m899side1")
        base = ba.src.m
        op = info["ops"][0]
        self.assertEqual(op["base_bones"], [L]); self.assertEqual(op["side_ids"], [0]); self.assertFalse(op["mirrored"])
        self.assertTrue(any(new["bones"][b]["verts"] != base["bones"][b]["verts"] for b in L))
        for b in R: self.assertEqual(new["bones"][b]["verts"], base["bones"][b]["verts"])

    def test_two_donors_two_sides_coexist(self):
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper",
                          "--part", "arms", "--side", "right", "--donor", "m012mtgr", "--out", "m899side2")
        self.assertEqual([o["side_ids"] for o in info["ops"]], [[0], [1]])
        self.assertEqual({o["donor"] for o in info["ops"]}, {"m019kabu", "m012mtgr"})

    def test_same_side_twice_is_refused(self):
        with self.assertRaises(fuse.Stop) as c:
            build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper",
                  "--part", "arms", "--side", "left", "--donor", "m012mtgr", "--out", "m899side3")
        self.assertIn("already replaced", str(c.exception))

    def test_bone_list_on_the_wrong_side_is_refused(self):
        ba = fuse.analyse(fuse.load_model("m005grey")); L, R = fuse.select(ba, "arms", None, "x")
        with self.assertRaises(fuse.Stop) as c:
            fuse.select_side(ba, "arms", ",".join(map(str, R)), "base m005grey", "left")
        self.assertIn("right side", str(c.exception))

    def test_side_on_head_and_two_lists_on_a_side_are_refused(self):
        ba = fuse.analyse(fuse.load_model("m005grey"))
        with self.assertRaises(fuse.Stop): fuse.select_side(ba, "head", None, "x", "left")
        with self.assertRaises(fuse.Stop): fuse.select_side(ba, "arms", "4,5,6;7,8,9", "x", "left")

    def test_one_leg_settles_on_the_floor_like_the_base_leg(self):
        ba = fuse.analyse(fuse.load_model("m005grey")); L, R = fuse.select(ba, "legs", "lower", "x")
        info, new = build("--base", "m005grey", "--part", "legs", "--side", "left", "--donor", "m012mtgr", "--donor-chain", "lower", "--out", "m899side4")
        s = fuse.Src(); s.m = new; s.fk = fuse.FK(new); s.spec = s.id = "m899side4"; na = fuse.analyse(s)
        own = sorted(set(b for c in L for b in ba.subtree(c)))
        low = lambda an: max(float(an.V[b][:, 1].max()) for b in own if len(an.V[b]))
        self.assertLess(abs(low(na) - low(ba)), 1.0, "idle lowest vertex of the swapped leg vs the base leg, units")


def face_signs(an, chain):
    """per face of the chain: sign of (winding normal . summed stored vertex normals), bone local frame; 0 where undefined.
    NOTE measured: in this data the share of positive signs is 0.39-0.44, so the winding is not a reliable outward marker;
    what a mirror must keep is every single sign (reflect + reverse winding keeps g . n exactly)."""
    out = []
    for bi in chain:
        b = an.src.m["bones"][bi]; V = np.array(b["verts"], float).reshape(-1, 3); N = np.array(b["normals"], float).reshape(-1, 3)
        for f in b["faces"]:
            if max(f[:3]) >= len(N): out.append(0); continue
            g = np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]); n = N[f[0]] + N[f[1]] + N[f[2]]
            out.append(0 if np.linalg.norm(g) < 1e-9 or np.linalg.norm(n) < 1e-9 else (1 if float(g @ n) > 0 else -1))
    return out


def signed_volume(an, chain):
    """sum over faces of v0 . (v1 x v2) / 6, bone local frame (a reflection with reversed winding keeps it exactly)"""
    t = 0.0
    for bi in chain:
        b = an.src.m["bones"][bi]; V = np.array(b["verts"], float).reshape(-1, 3)
        for f in b["faces"]: t += float(V[f[0]] @ np.cross(V[f[1]], V[f[2]])) / 6.0
    return t


@unittest.skipUnless(have("m005grey", "m012mtgr"), "disc models not present")
class MirrorTests(unittest.TestCase):
    def test_mirror_twice_is_the_original(self):
        da = fuse.analyse(fuse.load_model("m012mtgr")); m2 = fuse.mirror_an(fuse.mirror_an(da))
        for i in range(da.n):
            np.testing.assert_allclose(m2.R[i], da.R[i], atol=1e-9); np.testing.assert_allclose(m2.T[i], da.T[i], atol=1e-9)
            for k in ("verts", "normals", "faces"): self.assertEqual(m2.src.m["bones"][i][k], da.src.m["bones"][i][k])
            self.assertEqual(m2.src.m["bones"][i]["anim"]["ch1"], da.src.m["bones"][i]["anim"]["ch1"])

    def test_mirror_keeps_winding_vs_normals(self):
        da = fuse.analyse(fuse.load_model("m012mtgr")); L, R = fuse.select(da, "arms", None, "x")
        mi = fuse.mirror_an(da); every = list(range(da.n))
        s0 = face_signs(da, every); s1 = face_signs(mi, every)
        share = lambda s: sum(1 for x in s if x > 0) / max(1, sum(1 for x in s if x != 0))
        print("winding/normal agreement share over all %d faces: original %.4f mirrored %.4f; faces with a different sign: %d" % (
            len(s0), share(s0), share(s1), sum(1 for a, b in zip(s0, s1) if a != b)))
        self.assertEqual(s0, s1)                      # without the winding flip every sign would be reversed
        v0 = signed_volume(da, every); v1 = signed_volume(mi, every)
        print("signed volume original %.4g mirrored %.4g" % (v0, v1))
        self.assertAlmostEqual(v1, v0, delta=abs(v0) * 1e-9 + 1e-6)
        self.assertGreater(sum(1 for x in s0 if x != 0), 100, "too few comparable faces: the test says nothing")

    def test_mirror_puts_the_left_arm_where_the_right_arm_is(self):
        da = fuse.analyse(fuse.load_model("m005grey")); L, R = fuse.select(da, "arms", None, "x"); mi = fuse.mirror_an(da)
        vl = np.concatenate([mi.V[b] for b in L if len(mi.V[b])]); vr = np.concatenate([da.V[b] for b in R if len(da.V[b])])
        self.assertLess(vl[:, 0].mean() * fuse.LEFT_SIGN, 0, "the mirrored left arm is on the right")
        a = vl[::max(1, len(vl) // 400)]; b = vr[::max(1, len(vr) // 400)]
        nn = np.sqrt(((a[:, None, :] - b[None, :, :]) ** 2).sum(2)).min(1).mean() / da.H
        print("mean nearest distance mirrored-left to right arm: %.4f of body height" % nn)
        self.assertLess(nn, 0.03)       # if this fails print the number and stop: do not loosen it without reporting

    def test_uv_rectangles_do_not_change(self):
        da = fuse.analyse(fuse.load_model("m012mtgr")); mi = fuse.mirror_an(da)
        def rect(an):
            us = [f[3 + 2 * i] for b in an.src.m["bones"] for f in b["faces"] for i in range(3)]
            vs = [f[4 + 2 * i] for b in an.src.m["bones"] for f in b["faces"] for i in range(3)]
            return min(us), min(vs), max(us), max(vs)
        self.assertEqual(rect(da), rect(mi))


@unittest.skipUnless(have("m005grey", "m012mtgr"), "disc models not present")
class MirrorBuildTests(unittest.TestCase):
    def numbers(self, out, dside):
        base = fuse.load_model("m005grey")
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "right", "--donor", "m012mtgr", "--donor-side", dside, "--out", out)
        s = fuse.Src(); s.spec = out; s.path = "%s/%s/anim.json" % (OUT, out); s.m = new; s.fk = fuse.FK(new); s.tex = None
        return fuse.piece_report(s, fuse.analyse(s), base, fuse.analyse(base), info)[0]

    def test_left_arm_on_the_right_side(self):
        mir = self.numbers("m899mir1", "left"); same = self.numbers("m899mir2", "right")
        print("mirrored:", mir, "\nsame side:", same)
        self.assertTrue(mir["mirrored"]); self.assertTrue(mir["centre_x_sign_ok"]); self.assertEqual(mir["side_id"], 1)
        self.assertLess(abs(mir["gap"] - same["gap"]), 1.0)
        self.assertLessEqual(mir["follow_max_deg"], same["follow_max_deg"] * 1.5 + 1.0)


@unittest.skipUnless(have("m005grey", "m019kabu", "m012mtgr"), "disc models not present")
class EvenTests(unittest.TestCase):
    def test_two_donors_end_the_same_length(self):
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper",
                          "--part", "arms", "--side", "right", "--donor", "m012mtgr", "--out", "m899even1")
        s = fuse.Src(); s.m = new; s.fk = fuse.FK(new); s.spec = s.id = "m899even1"; na = fuse.analyse(s)
        L, R = (o["base_bones"][0] for o in info["ops"])
        ll, lr = fuse.mesh_box(na, L)[0], fuse.mesh_box(na, R)[0]
        print("box length left %.0f right %.0f ratio %.4f" % (ll, lr, ll / lr))
        self.assertLess(abs(ll / lr - 1), 0.02)

    def test_one_side_only_is_not_evened(self):
        info, new = build("--base", "m005grey", "--part", "arms", "--side", "left", "--donor", "m019kabu", "--donor-chain", "upper", "--out", "m899even2")
        self.assertEqual(len(info["ops"]), 1)


@unittest.skipUnless(have("m115muge", "m150omgm", "m376skya", "m003agum", "m020ange", "m214srph", "m007aird"), "disc models not present")
class FinderTests(unittest.TestCase):
    """the finder on the models that failed on 2026-11-25 (head that is the torso, near-central legs, hands that look like feet, wings of feather bones)"""
    def chains(self, f, kind):
        a = fuse.analyse(fuse.load_model(f)); return a, [(u.get("sides"), [list(c) for c in u["chains"]], [list(c.app) for c in u["chains"]]) for u in a.units[kind]]

    def test_torso_with_arms_is_not_the_head(self):
        a, arms = self.chains("m115muge", "arms")
        self.assertEqual(arms[0][1], [[2, 3, 4], [5, 6, 9]]); self.assertEqual(arms[0][2], [[], [7, 8]])      # right hand's claws travel with it
        self.assertNotIn(2, a.head_sub)

    def test_near_central_legs_and_a_staff_arm(self):
        a, legs = self.chains("m376skya", "legs"); self.assertEqual(legs[0][1], [[1, 2, 3, 4], [5, 6, 7, 8]])
        a, arms = self.chains("m376skya", "arms"); self.assertEqual(len(arms[0][1]), 2)

    def test_hand_near_the_floor_is_not_a_leg(self):
        a, legs = self.chains("m003agum", "legs"); self.assertEqual(legs[0][1], [[10, 11, 12, 13], [14, 15, 16, 17]])
        a, arms = self.chains("m003agum", "arms"); self.assertEqual(arms[0][1], [[3, 4, 5], [6, 7, 8]])

    def test_feather_wings_are_wings(self):
        a, wings = self.chains("m020ange", "wings"); self.assertEqual(len(wings), 1)      # the three feather chains of a side are ONE wing piece
        self.assertEqual([len(fuse.branches(c)) for c in a.units["wings"][0]["chains"]], [3, 3])
        a, arms = self.chains("m020ange", "arms"); self.assertEqual(len(arms), 1)

    def test_weapon_arm_travels_whole(self):
        a, arms = self.chains("m150omgm", "arms"); self.assertEqual(arms[0][2][0], [13, 14])

    def test_hub_child_keeps_its_world_pose(self):
        info, new = build("--base", "m214srph", "--part", "wings", "--side", "left", "--donor", "m007aird", "--out", "m899hub2")
        base = fuse.load_model("m214srph"); nf = fuse.FK(new)
        for kid in info["ops"][0]["hub"]:
            for f in fuse.table_frames(base.m):
                Rn = nf.pose(f)[0][kid["bone"]]; Rb = base.fk.pose(f)[0][kid["bone"]]
                self.assertLess(fuse.angdeg(np.array([1., 0, 0]), (Rn.T @ Rb) @ np.array([1., 0, 0])), 3.0)
                self.assertLess(float(np.linalg.norm(nf.pose(f)[1][kid["bone"]] - base.fk.pose(f)[1][kid["bone"]])), 1.0)

    def test_users_example_builds(self):
        info, new = build("--base", "m115muge", "--part", "arms", "--side", "right", "--donor", "m150omgm", "--donor-side", "left",
                          "--part", "legs", "--donor", "m376skya", "--out", "m899usr1")
        self.assertTrue(info["ops"][0]["mirrored"]); self.assertEqual(info["ops"][0]["side_ids"], [1])
        s = fuse.Src(); s.m = new; s.fk = fuse.FK(new); s.spec = s.id = "m899usr1"; na = fuse.analyse(s, units=False)
        cx = lambda ch: float(np.concatenate([na.V[b] for b in ch if len(na.V[b])])[:, 0].mean())
        self.assertGreater(cx([5, 6, 7, 8, 9]) * fuse.LEFT_SIGN, -1e9); self.assertGreater(cx([5, 6, 7, 8, 9]), 0)       # the right arm is on x > 0
        self.assertEqual([len(new["bones"][b]["verts"]) for b in (7, 8)], [0, 0])                                        # the old claws are gone


class EmitterTests(unittest.TestCase):
    def test_emitter_follows_the_mirrored_arm(self):
        sys.path.insert(0, GAME + "/tools"); import fusion_battle as fb
        s = [("left", "right")]
        self.assertEqual(fb.carry_arm_emitter("left-arm", s), "right-arm")
        self.assertIsNone(fb.carry_arm_emitter("right-arm", s)); self.assertIsNone(fb.carry_arm_emitter("both-arms", s))
        self.assertEqual(fb.carry_arm_emitter("both-arms", [("left", "left"), ("right", "right")]), "both-arms")
        self.assertEqual(fb.carry_arm_emitter("mouth", s), "mouth")


class OverrideTests(unittest.TestCase):
    """Pieces marked by hand (part_overrides.json): the pure rules, then the real model m376skya."""
    PAR = [-1, 0, 1, 2, 3, 0, 5, 6, 7, -1, 9, 10]

    def test_read_drops_junk_and_missing_file(self):
        import tempfile
        self.assertEqual(fuse.read_overrides("/nonexistent/x.json"), {})
        with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
            json.dump({"m1": {"legs-left": [1, 2], "legs-up": [3], "head": [], "tail": [1, "x"], "arms-right": [4]}, "m2": "no", "m3": {}}, f)
        try: self.assertEqual(fuse.read_overrides(f.name), {"m1": {"legs-left": [1, 2], "arms-right": [4]}})
        finally: os.unlink(f.name)

    def test_merge_sets_replaces_removes_and_does_not_touch_input(self):
        a = {"m1": {"legs-left": [1, 2]}}
        b = fuse.merge_override(a, "m1", "legs-right", [5, 6])
        self.assertEqual(a, {"m1": {"legs-left": [1, 2]}})
        self.assertEqual(b, {"m1": {"legs-left": [1, 2], "legs-right": [5, 6]}})
        c = fuse.merge_override(b, "m1", "legs-left", [1, 2, 3])
        self.assertEqual(c["m1"]["legs-left"], [1, 2, 3])
        d = fuse.merge_override(fuse.merge_override(c, "m1", "legs-left", None), "m1", "legs-right", [])
        self.assertEqual(d, {})
        with self.assertRaises(ValueError): fuse.merge_override(a, "m1", "legs", [1])

    def test_check_piece(self):
        P = self.PAR
        self.assertIsNone(fuse.check_override_piece(P, "legs-left", [3, 1, 2, 4]))          # any order: sorted top down
        # a piece can be SEVERAL chains (two wings on one side); a fork (two marked bones on one bone) is a piece too
        self.assertIsNone(fuse.check_override_piece(P, "legs-left", [1, 3]))
        self.assertIsNone(fuse.check_override_piece(P, "legs-left", [1, 2, 6]))
        self.assertIsNone(fuse.check_override_piece([-1, 0, 0, 0], "wings-left", [0, 1, 2]))
        self.assertIn("not in this model", fuse.check_override_piece(P, "tail", [99]))
        self.assertIn("no bones", fuse.check_override_piece(P, "tail", []))
        self.assertIsNone(fuse.check_override_piece(P, "head", [10, 11]))
        self.assertIn("not connected", fuse.check_override_piece(P, "head", [10, 1]))
        self.assertEqual(fuse.order_bones(P, [4, 2, 3, 1]), [1, 2, 3, 4])

    @unittest.skipUnless(have("m376skya"), "m376skya not on this machine")
    def test_override_comes_before_the_finding_on_sakuyamon(self):
        src = fuse.load_model("m376skya")
        auto = fuse.analyse(src, overrides={})
        self.assertEqual([[list(c) for c in u["chains"]] for u in auto.units["legs"]], [[[1, 2, 3, 4], [5, 6, 7, 8]]])
        self.assertEqual(auto.by_hand, {})
        # a different left leg by hand: the finding's left leg is gone, the right one pairs with it
        a = fuse.analyse(src, overrides={"m376skya": {"legs-left": [1, 2, 3]}})
        self.assertEqual([[list(c) for c in u["chains"]] for u in a.units["legs"]], [[[1, 2, 3], [5, 6, 7, 8]]])
        self.assertEqual([u.get("hand") for u in a.units["legs"]], [True])
        self.assertEqual(a.units["legs"][0]["sides"], ["left", "right"])
        # the other kinds are untouched
        self.assertEqual([list(c) for u in a.units["arms"] for c in u["chains"]], [list(c) for u in auto.units["arms"] for c in u["chains"]])
        # both sides by hand
        b = fuse.analyse(src, overrides={"m376skya": {"legs-left": [1, 2, 3, 4], "legs-right": [5, 6, 7, 8]}})
        self.assertEqual([[list(c) for c in u["chains"]] for u in b.units["legs"]], [[[1, 2, 3, 4], [5, 6, 7, 8]]])
        self.assertTrue(b.units["legs"][0]["hand"]); self.assertEqual(sorted(b.by_hand), ["legs-left", "legs-right"])
        # select() returns the hand-marked pair
        self.assertEqual([list(c) for c in fuse.select(b, "legs", None, "base")], [[1, 2, 3, 4], [5, 6, 7, 8]])
        self.assertEqual([list(c) for c in fuse.select_side(b, "legs", None, "base", "left")], [[1, 2, 3, 4]])

    @unittest.skipUnless(have("m376skya"), "m376skya not on this machine")
    def test_a_piece_that_cannot_be_used_refuses_with_the_reason(self):
        src = fuse.load_model("m376skya")
        a = fuse.analyse(src, overrides={"m376skya": {"legs-left": [1, 2, 999]}})      # a bone that is not in the model
        self.assertIn("legs", a.override_bad)
        with self.assertRaises(fuse.Stop) as cm: fuse.select(a, "legs", None, "base m376skya")
        self.assertIn("not in this model", str(cm.exception))
        with self.assertRaises(fuse.Stop): fuse.select_side(a, "legs", None, "base m376skya", "left")
        self.assertEqual(a.by_hand, {})


def chains_of(u): return [[list(b) for b in fuse.branches(c)] for c in u["chains"]]


class GroupTests(unittest.TestCase):
    """A piece is a GROUP of chains per side: marking, the automatic finding, and grafting groups of different sizes."""
    PAR = [-1, 0, 1, 2, 0, 4, 0, 0]

    def test_split_chains(self):
        P = self.PAR
        self.assertEqual(fuse.split_chains(P, [3, 1, 2])[0], [[1, 2, 3]])
        self.assertEqual(fuse.split_chains(P, [6, 7])[0], [[6], [7]])                    # two branches off the body
        self.assertEqual(fuse.split_chains(P, [1, 2, 4, 5])[0], [[1, 2], [4, 5]])
        # a tree may fork: the main line is root to the deepest tip, the other bones travel with it (.app); bones 0,1,4,5 = root 0 with branches 1 and 4-5
        chains, why = fuse.split_chains(P, [0, 1, 4, 5]); self.assertIsNone(why)
        self.assertEqual([list(c) for c in chains], [[0, 4, 5]]); self.assertEqual(list(chains[0].app), [1])
        # with the bone origins the farthest tip wins over the deepest one
        T = [[0, 0, 0], [0, 10, 0], [0, 20, 0], [0, 30, 0], [5, 0, 0], [6, 0, 0], [0, 0, 5], [0, 0, 6]]
        chains, _ = fuse.split_chains(P, [0, 1, 2, 3, 4, 5], T)
        self.assertEqual(list(chains[0]), [0, 1, 2, 3]); self.assertEqual(sorted(chains[0].app), [4, 5])
        # several roots in one piece: several trees
        chains, _ = fuse.split_chains(P, [1, 2, 6, 7]); self.assertEqual([list(c) for c in chains], [[1, 2], [6], [7]])
        self.assertIsNone(fuse.check_override_piece(P, "wings-left", [6, 7]))
        self.assertIsNone(fuse.check_override_piece(P, "wings-left", [0, 6, 7]))                 # a fork is a piece too
        self.assertIsNone(fuse.check_override_piece(P, "arms-left", [0, 1, 2, 3, 4, 5]))
        self.assertIn("not connected", fuse.check_override_piece(P, "head", [1, 4]))

    @unittest.skipUnless(have("m019kabu"), "m019kabu not on this machine")
    def test_kabuterimon_two_wings_per_side_are_one_piece(self):
        src = fuse.load_model("m019kabu")
        auto = fuse.analyse(src, overrides={})
        self.assertEqual([chains_of(u) for u in auto.units["wings"]], [[[[3], [5]], [[4], [6]]]])
        self.assertEqual(auto.units["wings"][0]["sides"], ["left", "right"])
        self.assertEqual([chains_of(u) for u in auto.units["arms"]], [[[[13, 14, 15], [7, 8, 9]], [[16, 17, 18], [10, 11, 12]]]])
        # by hand: the same bones, the main chain is the highest one whatever the order of the marks
        h = fuse.analyse(src, overrides={"m019kabu": {"wings-left": [5, 3], "wings-right": [4, 6]}})
        self.assertEqual([chains_of(u) for u in h.units["wings"]], [[[[3], [5]], [[4], [6]]]])
        self.assertTrue(h.units["wings"][0]["hand"]); self.assertEqual(h.override_bad, {})
        # one side by hand, the other side stays the automatic group of that side
        o = fuse.analyse(src, overrides={"m019kabu": {"wings-left": [3]}})
        self.assertEqual([chains_of(u) for u in o.units["wings"]], [[[[3]], [[4], [6]]]])
        # the spec text: branches with "/", sides with ";"
        self.assertEqual([[list(b) for b in fuse.branches(c)] for c in fuse.parse_chain_spec(auto, "3/5;4/6", "wings")], [[[3], [5]], [[4], [6]]])

    @unittest.skipUnless(have("m019kabu", "m007aird"), "m019kabu / m007aird not on this machine")
    def test_group_graft_counts(self):
        import subprocess, shutil, tempfile
        def build(base, donor, out):
            r = subprocess.run([sys.executable, HERE + "/fuse.py", "--base", base, "--part", "wings", "--donor", donor, "--out", out, "--check", "--no-engine-check"],
                               capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stdout[-800:] + r.stderr[-400:])
            return r.stdout
        out1, out2 = "m899tg01", "m899tg02"
        try:
            # donor 2 wings per side on a torso with 1: both go on (one rides on the torso wing's bone), spacing kept, nothing hidden
            t = build("m007aird", "m019kabu", out1)
            self.assertIn("rides on bone", t); self.assertNotIn("hidden base chain", t)
            sp = re.findall(r"= ([0-9.]+) of the donor's own spacing", t); self.assertEqual(len(sp), 2)
            for x in sp: self.assertAlmostEqual(float(x), 1.0, places=2)
            for g in re.findall(r"joint gap .*?: max ([0-9.]+) units", t): self.assertLess(float(g), 0.5)
            for f in re.findall(r"worst follow error ([0-9.]+) deg", t): self.assertLess(float(f), 1.0)
            # donor 1 wing per side on a torso with 2: the extra torso wing on each side loses its mesh
            t = build("m019kabu", "m007aird", out2)
            self.assertEqual(len(re.findall(r"vertices left 0 \(0 = gone\)", t)), 2)
            for g in re.findall(r"joint gap .*?: max ([0-9.]+) units", t): self.assertLess(float(g), 0.5)
            for f in re.findall(r"worst follow error ([0-9.]+) deg", t): self.assertLess(float(f), 1.0)
            m = json.load(open(fuse.FUS + "/%s/anim.json" % out2))
            self.assertEqual([len(m["bones"][b]["verts"]) for b in (5, 6)], [0, 0])
            self.assertGreater(len(m["bones"][3]["verts"]), 0)
        finally:
            for o in (out1, out2): shutil.rmtree(fuse.FUS + "/" + o, ignore_errors=True)


if __name__ == "__main__": unittest.main()
