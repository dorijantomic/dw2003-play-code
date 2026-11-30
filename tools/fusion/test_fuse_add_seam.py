#!/usr/bin/env python3
"""Fusion PART 2: an ADDED piece never jumps (fuse.py --add). Private; needs the disc models in the game's web/assets.

The retimed donor motion (fuse.add_frame_map squeezes a donor clip onto the torso's shorter clip, and cuts from one clip to the next) used to ask the
added wings for a 116 degree turn between two neighbouring frames (Greymon + Airdramon, frames 1215 -> 1216) while the torso itself stood still there.
The rule now (B087): the wing never cuts into the torso deeper than the same wing cuts into its own donor body (+0.01 body heights), measured on the real mesh. From one frame to the next every added bone turns (against its parent) no further than the donor's own largest step inside one of its clips
(fuse.add_step_limits), and the piece never cuts into the torso. Measured over ALL frames of the finished model, for several torso + wing donor pairs.
Run: cd tools/fusion && python3 -m unittest test_fuse_add_seam"""
import json, math, os, sys, unittest
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
from test_fuse_bones import build, clean, have

OUT = "m899s"
PAIRS = [("m005grey", "m007aird"), ("m008tyra", "m020ange"), ("m026skul", "m019kabu"), ("m038dori", "m012mtgr"), ("m042etem", "m006devi"),
         ("m052moja", "m049sira"), ("m065mtet", "m051kuwa")]
TOL = 1.0               # degrees on top of the donor's own largest step (the engine stores 4096 units per turn)
MARGIN = 0.01           # body heights: the added wing may cut into the new torso this much deeper than the same wing cuts into its OWN donor body (B087)
OPEN = {}      # B087: every pair is held to its donor wing own cut + MARGIN
STRIDE = 8


def finished(out):
    new = fuse.Src(); new.spec = out; new.path = "%s/%s/anim.json" % (fuse.FUS, out)
    with open(new.path) as fh: new.m = json.load(fh)
    new.fk = fuse.FK(new.m); new.tex = None
    return new


def steps(new, info, donor):
    """for every added bone: (largest turn against its parent between two neighbouring frames, frame of it, the donor's own largest step)"""
    dm = fuse.load_model(donor); da = fuse.analyse(dm, units=False); out = []
    n = new.m["total_frames"]; P = [new.fk.pose(f)[0] for f in range(n)]
    for a in info["adds"]:
        lim = fuse.add_step_limits(da, a["mirrored"], a["donor_bones"], dm.m)
        for ni, db in zip(a["new_bones"], a["donor_bones"]):
            par = new.m["bones"][ni]["parent_slot"] - 1
            rel = [P[f][par].T @ P[f][ni] for f in range(n)]
            ts = [math.degrees(fuse.rot_to_axis(rel[f].T @ rel[f + 1])[1]) for f in range(n - 1)]
            w = int(np.argmax(ts)); out.append((ts[w], w, lim[db], ni))
    return out


def mesh_cut(m, fk, body, wing, frames, H):
    """over the frames: the deepest wing vertex inside the real torso mesh (ray parity), in body heights, and the frame"""
    from fuse_mesh_cut import uniq_tris, true_cut
    bv = {b: np.array(m["bones"][b]["verts"], float).reshape(-1, 3) for b in body + wing}
    tri = {b: uniq_tris(bv[b], np.array([f[:3] for f in m["bones"][b]["faces"]], int)) for b in body}
    worst, at = 0.0, 0
    for f in frames:
        R, T = fk.pose(f)
        tw = np.concatenate([fuse.vis_v(R[b], T[b], bv[b])[tri[b]] for b in body if len(tri[b])]); pv = np.concatenate([fuse.vis_v(R[b], T[b], bv[b]) for b in wing if len(bv[b])])
        d = float(true_cut(pv, tw).max()) / H
        if d > worst: worst, at = d, f
    return worst, at


def deepest(new, info, base):
    """the added wings in the new torso over all frames (every STRIDE-th): (worst cut, frame)"""
    an_b = fuse.analyse(base); body = [b for b in fuse.add_body_bones(an_b) if len(new.m["bones"][b]["verts"])]
    nb = [b for a in info["adds"] for b in a["new_bones"] if len(new.m["bones"][b]["verts"])]
    return mesh_cut(new.m, new.fk, body, nb, range(0, new.m["total_frames"], STRIDE), an_b.H)


def donors_own(donor):
    """the donor's own wings in the donor's own body, over the frames its clips play: deepest cut in the donor's body heights"""
    dm = fuse.load_model(donor); da = fuse.analyse(dm); chs = fuse.select(da, "wings", None, "donor")
    wb = [b for c in chs for b in fuse.order_bones(da.par, fuse.group_bones(c))]; body = [b for b in fuse.add_body_bones(da) if len(dm.m["bones"][b]["verts"])]
    return mesh_cut(dm.m, dm.fk, body, wb, sorted(set(fuse.table_frames(dm.m)))[::4], da.H)[0]


@unittest.skipUnless(have(*sorted({x for p in PAIRS for x in p})), "disc models not present")
class AddedPieceNeverJumps(unittest.TestCase):
    def one(self, base, donor, sides=()):
        try:
            argv = ["--base", base, "--part", "wings", "--add", "--donor", donor] + list(sides) + ["--out", OUT]
            info, _ = build(*argv)
            new = finished(OUT)
            for t, f, lim, ni in steps(new, info, donor):
                self.assertLessEqual(t, lim + TOL, "%s + %s wings: bone %d turns %.1f deg between frames %d and %d, the donor's own largest step is %.1f" % (base, donor, ni, t, f, f + 1, lim))
            d, at = deepest(new, info, fuse.load_model(base)); own = donors_own(donor); allowed = OPEN.get((base, donor), own + MARGIN)
            self.assertLessEqual(d, allowed, "%s + %s wings: cut %.4f body heights into the torso at frame %d (its donor's own wing cuts %.4f into its own body)" % (base, donor, d, at, own))
        finally: clean(OUT)

    def test_greymon_airdramon_frame_1215_to_1216(self):
        try:
            info, _ = build("--base", "m005grey", "--part", "wings", "--add", "--donor", "m007aird", "--out", OUT)
            new = finished(OUT)
            att = info["adds"][0]["attach_bone"]; P = {f: new.fk.pose(f)[0] for f in (1215, 1216)}
            self.assertLess(fuse.stp(P[1215][att], P[1216][att]), 1.0)          # the torso stands still there: the jump was the wings' own
            for ni in info["adds"][0]["new_bones"] + info["adds"][1]["new_bones"]:
                self.assertLess(fuse.stp(P[1215][ni], P[1216][ni]), 30.0, "bone %d" % ni)      # was up to 149 deg
        finally: clean(OUT)

    def test_all_pairs_all_frames(self):
        for base, donor in PAIRS: self.one(base, donor)


@unittest.skipUnless(have("m005grey", "m007aird", "m437bast"), "disc models not present")
class OneSideAdds(unittest.TestCase):
    """JOB 2: one side only (fuse.py --add --side)"""
    def test_left_only_has_the_joint_of_the_left_of_a_pair_and_a_right_donor_wing_is_mirrored_in_place(self):
        try:
            both, _ = build("--base", "m005grey", "--part", "wings", "--add", "--donor", "m007aird", "--out", OUT)
            one, m1 = build("--base", "m005grey", "--part", "wings", "--add", "--donor", "m007aird", "--side", "left", "--out", OUT)
            self.assertEqual([a["side"] for a in one["adds"]], ["left"]); self.assertEqual(len(m1["bones"]), one["adds"][0]["new_bones"][-1] + 1)
            self.assertEqual([round(x) for x in one["adds"][0]["joint"]], [round(x) for x in both["adds"][0]["joint"]])
            mir, _ = build("--base", "m005grey", "--part", "wings", "--add", "--donor", "m007aird", "--side", "left", "--donor-side", "right", "--out", OUT)
            a = mir["adds"][0]; self.assertTrue(a["mirrored"]); self.assertEqual(a["donor_side"], "right")
            self.assertEqual([round(x) for x in a["joint"]], [round(x) for x in both["adds"][0]["joint"]])
            rs = fuse.add_report(OUT, mir, fuse.load_model("m005grey")); self.assertEqual(len(rs), 1)
            self.assertLessEqual(rs[0]["gap_heights"], 0.02); self.assertTrue(rs[0]["below_floor_ok"])
        finally: clean(OUT)

    def test_a_torso_with_a_wing_on_one_side_takes_the_other_side_only(self):
        try:
            info, _ = build("--base", "m437bast", "--part", "wings", "--add", "--donor", "m007aird", "--side", "right", "--out", OUT)
            self.assertEqual([a["side"] for a in info["adds"]], ["right"])
            r = fuse.add_report(OUT, info, fuse.load_model("m437bast"))[0]
            self.assertLessEqual(r["gap_heights"], 0.02); self.assertTrue(r["below_floor_ok"]); self.assertLessEqual(r["follow_max_deg"], 1.0)
            for side in ("left", None):      # the side it has, or no side: refused in plain words
                argv = ["--base", "m437bast", "--part", "wings", "--add", "--donor", "m007aird", "--out", OUT] + (["--side", side] if side else [])
                with self.assertRaises(fuse.Stop) as c: build(*argv)
                self.assertIn("already has wings on the left side", str(c.exception))
        finally: clean(OUT)


if __name__ == "__main__": unittest.main()
