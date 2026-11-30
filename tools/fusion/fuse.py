#!/usr/bin/env python3
"""fuse.py - graft a part (arms, legs, head, tail, wings) of a donor Digimon onto a base Digimon, in place.

  python3 tools/fusion/fuse.py --base m005grey --donor m019kabu --part arms --donor-chain upper \
          --out m990fus2 [--install] [--check]

The base may be a folder id of the game, a path to a folder with anim.json, or an earlier fusion output
($DW3_FUSION_DIR/<id>), so fusions chain. Several parts in one command: --part/--donor pairs, in any order; a new
pair starts when a flag that is already set on the current pair appears again:
  --base m005grey --part arms --donor m019kabu --donor-chain upper --part tail --donor m026skul --out m992fus1

Method (settled on m990fus1): the base's part bones are replaced IN PLACE (same bone numbers, so actions, effect
sites and mouth/head sites stay valid). Donor vertices and joint offsets are scaled to the base part's length,
the first bone keeps the base's own joint offset, and every donor segment is aimed along the base's matching
segment in every frame (plus the base's roll), every part bone keyed at every integer frame. Textures are
cropped to the used area and packed into one power-of-two sheet (256, 512, 1024 ...); UVs are written in the
engine's 256-unit scale (battle3d.js divides by 256), so a bigger sheet needs fractional UVs.
Private, disc-derived: output goes to $DW3_FUSION_DIR/<id>/ (default ~/dw3-fusion) and, with --install, into the
git-ignored web/assets of this repo. Nothing is added to index.json / model_map.json.
"""
import os, sys, json, math, copy, shutil, subprocess, bisect, argparse
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fk import ps1 as ps1_slow


def ps1(ax, ay, az):
    """fk.ps1 (Rz @ Ry @ Rx of the three PSX angles) written out as one matrix: the same numbers, a third of the time"""
    s = 2 * math.pi / 4096; cx, sx = math.cos(ax * s), math.sin(ax * s); cy, sy = math.cos(ay * s), math.sin(ay * s); cz, sz = math.cos(az * s), math.sin(az * s)
    return np.array([[cx * cy, cx * sy * sz - sx * cz, sx * sz + cx * sy * cz], [sx * cy, cx * cz + sx * sy * sz, sx * sy * cz - cx * sz], [-sy, cy * sz, cy * cz]])
import body_roles      # B094: bodies.json with the arm / leg chains the right way round

HERE = os.path.dirname(os.path.abspath(__file__))                 # tools/fusion
GAME = os.path.dirname(os.path.dirname(HERE))                     # the game repo root, tools/fusion/../..
MODELS = GAME + "/web/assets/battle/models"
TEXDIR = GAME + "/web/assets/battle/textures"
HDDIR = GAME + "/web/assets-hd"          # the Remaster look's 4x pack (git-ignored): battle/textures/<id>.png beside the low-res one, listed in its manifest.json
HD_SCALE = 4
FUS = os.environ.get("DW3_FUSION_DIR") or os.path.expanduser("~/dw3-fusion")   # private: recipes, variations, built fusions, caches
LEN_BAND = (0.85, 1.15)
LEN_SLACK = 0.005
KINDS = ("arms", "legs", "head", "tail", "wings")
PAIRED = ("arms", "legs", "wings")
TIP_KINDS = ("wings",)       # B057: kinds whose last new piece follows the base's whole rest of the part (see seg_vec)
GENERIC = "piece"        # swap by bones: any connected set of base bones <- any connected set of donor bones
GROUPED = ("arms", "wings")      # a side with several chains of these kinds is one piece (Kabuterimon: two wings on each side)
SIDES = ("left", "right")
SIDE_INDEX = {"left": 0, "right": 1}
LEFT_SIGN = -1          # a Digimon's own LEFT is x < 0 in fuse coordinates (measured: 177 arm + 162 leg pairs, and test_fuse_pieces re-measures it)
SENT = 30000
HEAD_CREST = 0.08
LEG_MIN_CONTACT = 0.5
MIRROR_TOL = 1.0


class Stop(Exception):
    pass


class Chain(list):
    """A piece's bone list (shoulder to hand, hip to foot). .app = the bones of the pieces that hang on it and TRAVEL with it
    (fingers, a held weapon, a holster): they are replaced together with the chain. Bones that hang on it but STAY (a hub)
    are not listed; graft() keeps them where they are (their motion is compensated, see hub_fix)."""
    app = ()
    extra = ()
    ride = ()
    def __init__(self, bones=(), app=(), extra=()):
        """extra = the other branches of the same piece (a side with two wings: the first is this chain, the rest are here). A piece is
        a GROUP of 1..n chains hanging off the body; this chain (the highest origin) is the one that sets the scale and the attach point.
        ride = donor bones (set at graft time) that have no base chain to go on: they ride in a slot of this chain."""
        super().__init__(bones); self.app = tuple(app); self.extra = tuple(extra)


def branches(ch):
    """every chain of a piece, the main one first"""
    return [ch] + list(getattr(ch, "extra", ()))


def group_bones(ch):
    """every bone of every branch of a piece, travelling bones included"""
    return [b for c in branches(ch) for b in list(c) + list(getattr(c, "app", ()))]


def make_group(a, chs):
    """one Chain that carries the other chains of the piece as .extra. The main one is the chain whose first bone sits highest on the body
    (smallest y; then the lowest bone number): it sets the scale and the attach point. chs: lists of bones or Chains (analysis a)."""
    chs = [c if isinstance(c, Chain) else Chain(c) for c in chs]
    chs.sort(key=lambda c: (float(a.T[c[0]][1]), c[0]))
    return Chain(chs[0], chs[0].app, [Chain(c, c.app) for c in chs[1:]])


def _cube():
    import itertools
    out = []
    for perm in itertools.permutations(range(3)):
        for sg in itertools.product((1, -1), repeat=3):
            M = np.zeros((3, 3))
            for r, c in enumerate(perm): M[r, c] = sg[r]
            if np.linalg.det(M) > 0: out.append(M)
    return out
CUBE = _cube()
ROLL_ARC = os.environ.get('FUSE_ROLL') == 'arc'   # dev only: reproduce the per-frame-arc roll of the first build, m990fus1


# ---------------------------------------------------------------- maths
def unit(v): return v / np.linalg.norm(v)
def rot_axis(ax, ang):
    x, y, z = ax; c, s = math.cos(ang), math.sin(ang); C = 1 - c
    return np.array([[c+x*x*C, x*y*C-z*s, x*z*C+y*s], [y*x*C+z*s, c+y*y*C, y*z*C-x*s], [z*x*C-y*s, z*y*C+x*s, c+z*z*C]])
def arc(a, b):
    a, b = unit(a), unit(b); c = float(a @ b)
    if c > 1 - 1e-12: return np.eye(3)
    if c < -1 + 1e-9:
        ax = unit(np.cross(a, [1, 0, 0]) if abs(a[0]) < .9 else np.cross(a, [0, 1, 0]))
        return rot_axis(ax, math.pi)
    ax = np.cross(a, b); s = np.linalg.norm(ax); ax /= s
    return rot_axis(ax, math.atan2(s, c))
def euler(M):
    y = math.asin(max(-1, min(1, -M[2, 0])))
    return np.array([math.atan2(M[2, 1], M[2, 2]), y, math.atan2(M[1, 0], M[0, 0])]), abs(math.cos(y))
def twist_angle(S, d):
    ang = math.acos(max(-1, min(1, (np.trace(S) - 1) / 2)))
    v = np.array([S[2, 1]-S[1, 2], S[0, 2]-S[2, 0], S[1, 0]-S[0, 1]])
    return ang if float(v @ d) >= 0 else -ang
def angdeg(a, b): return math.degrees(math.acos(max(-1, min(1, float(unit(a) @ unit(b))))))


# ---------------------------------------------------------------- fast forward kinematics (same maths as fk.py)
class FK:
    def __init__(self, m):
        self.m = m; self.n = len(m["bones"])
        self.par = [b["parent_slot"] - 1 for b in m["bones"]]
        self.k1 = []; self.k2 = []
        for b in m["bones"]:
            self.k1.append(self._prep(b["anim"]["ch1"])); self.k2.append(self._prep(b["anim"]["ch2"]))
        self.cache = {}; self.bcache = {}; self.src = None; self.dirty = ()
    def derive(self, changed):
        """an FK of the same model dict after the animation of the bones `changed` was rewritten: every other bone (not below a changed one) keeps the poses already worked out"""
        f = FK.__new__(FK); f.m = self.m; f.n = self.n; f.par = self.par; f.k1 = list(self.k1); f.k2 = list(self.k2); f.cache = {}; f.bcache = {}; f.src = self
        dirty = set(changed)
        for i in range(self.n):
            if self.par[i] in dirty: dirty.add(i)
        for i in dirty: f.k1[i] = self._prep(self.m["bones"][i]["anim"]["ch1"]); f.k2[i] = self._prep(self.m["bones"][i]["anim"]["ch2"])
        f.dirty = dirty; return f
    @staticmethod
    def _prep(ch):
        ks = [k for k in ch if k[3] != SENT]
        return [k[3] for k in ks], np.array([k[:3] for k in ks], float)
    @staticmethod
    def _at(p, fr):
        fs, vs = p
        i = bisect.bisect_right(fs, fr) - 1
        if i < 0: return vs[0]
        if i >= len(fs) - 1 or fs[i + 1] <= fs[i]: return vs[i]
        t = (fr - fs[i]) / (fs[i + 1] - fs[i]); return vs[i] + t * (vs[i + 1] - vs[i])
    def bone(self, fr, i):
        """(R, T) of one bone at frame fr, calculated with only its parents (the same numbers as pose(fr)[0][i], pose(fr)[1][i])"""
        key = (fr, i)
        got = self.bcache.get(key)
        if got is not None: return got
        c2 = self._at(self.k2[i], fr); lr = ps1(c2[2], c2[1], c2[0]); c1 = self._at(self.k1[i], fr); p = self.par[i]
        if p < 0: res = (lr, np.array([-c1[0], c1[1], -c1[2]]))
        else:
            Rp, Tp = self.bone(fr, p); r = Rp @ c1
            res = (Rp @ lr, np.array([Tp[0] - r[0], Tp[1] + r[1], Tp[2] - r[2]]))
        self.bcache[key] = res; return res
    def pose(self, fr):
        if fr in self.cache: return self.cache[fr]
        R = [None] * self.n; T = [None] * self.n
        old = self.src.cache.get(fr) if self.src is not None else None
        for i in range(self.n):
            if old is not None and i not in self.dirty: R[i] = old[0][i]; T[i] = old[1][i]; continue
            c2 = self._at(self.k2[i], fr); lr = ps1(c2[2], c2[1], c2[0]); c1 = self._at(self.k1[i], fr); p = self.par[i]
            if p < 0: R[i] = lr; T[i] = np.array([-c1[0], c1[1], -c1[2]])
            else:
                R[i] = R[p] @ lr; r = R[p] @ c1
                T[i] = np.array([T[p][0] - r[0], T[p][1] + r[1], T[p][2] - r[2]])
        self.cache[fr] = (R, T); return R, T


def vis_v(R, T, vs):
    if len(vs) == 0: return np.zeros((0, 3))
    w = vs @ R.T
    return np.stack([-w[:, 0] + T[0], w[:, 1] + T[1], -w[:, 2] + T[2]], 1)


def table_frames(m):
    s = set()
    for t in m["timeline"]:
        for e in t["table"]:
            v = e["value"]
            if v < 0x8000: s.add(v)
            elif v not in (0x8000, 0xffff):
                if e["loop_target"] != 0xffff: s.add(e["loop_target"])
                if e["aux"] not in (None, 65535): s.add(e["aux"])
    return sorted(s)


def rest_frame_of(m): return m["timeline"][0]["table"][0]["value"]
def cdv(b): return np.array(b["anim"]["ch1"][0][:3], float)
def mean_v(b):
    v = np.array(b["verts"], float).reshape(-1, 3)
    return v.mean(0) if len(v) else np.zeros(3)


# ---------------------------------------------------------------- loading
class Src:
    pass


def fill_missing_anim(m):
    """B055: a bone with no animation data at all (m366giru's root bone 0: a mesh, anim = null) never moves: it gets the keys of a bone that stays at its
    origin with no turn (one key at frame 0 and the end sentinel, like every other bone), so every tool below can read ch1/ch2 of every bone."""
    for b in m["bones"]:
        if b.get("anim") is None: b["anim"] = {"ch1": [[0, 0, 0, 0], [0, 0, 0, SENT]], "ch2": [[0, 0, 0, 0], [0, 0, 0, SENT]]}
    return m


def load_model(spec):
    s = Src(); s.spec = spec
    cands = []
    if os.path.isdir(os.path.expanduser(spec)):
        d = os.path.abspath(os.path.expanduser(spec)); cands.append((d + "/anim.json", d + "/texture.png"))
    cands.append((FUS + "/%s/anim.json" % spec, FUS + "/%s/texture.png" % spec))
    cands.append((MODELS + "/%s/anim.json" % spec, TEXDIR + "/%s.png" % spec))
    for a, t in cands:
        if os.path.exists(a) and os.path.exists(t):
            s.path = a; s.m = fill_missing_anim(json.load(open(a))); s.tex = Image.open(t).convert("RGBA")
            s.id = os.path.basename(os.path.dirname(a)) if "/%s/" % spec not in a else spec
            hd = t[:-4] + "_hd.png" if t.endswith("/texture.png") else HDDIR + "/battle/textures/" + os.path.basename(t)      # a built model keeps its HD sheet beside its own; a game model's is in the HD pack
            s.hd_path = hd if os.path.exists(hd) else None
            s.fk = FK(s.m); return s
    raise Stop("model not found (need anim.json and its texture): %s" % spec)


# ---------------------------------------------------------------- measuring a model: parts by position and chain structure
class An:
    pass


def contact_share(src, H, step=3, cap=120):
    """per bone: share of the sampled animation frames in which its lowest vertex is within 3 percent of the body height
    of the lowest vertex of the whole model in that frame (standing on the floor)"""
    m = src.m; n = len(m["bones"]); verts = [np.array(b["verts"], float).reshape(-1, 3) for b in m["bones"]]
    frs = table_frames(m)[::step][:cap]; cnt = np.zeros(n); tot = 0
    for fr in frs:
        R, T = src.fk.pose(fr)
        ys = np.array([float(vis_v(R[i], T[i], verts[i])[:, 1].max()) if len(verts[i]) else -1e18 for i in range(n)])
        cnt += ys >= ys.max() - 0.03 * H; tot += 1
    src.fk.cache.clear()
    return cnt / max(tot, 1)


def analyse(src, units=True, overrides=None):
    """units=False: only the geometry (V, cen, T, H, floor...), no head/limb finding (used for re-measuring a grafted model)"""
    m = src.m; a = An(); a.src = src; n = len(m["bones"]); a.n = n
    a.rf = rest_frame_of(m); R, T = src.fk.pose(a.rf); a.R, a.T = R, T
    a.par = src.fk.par
    a.kids = [[] for _ in range(n)]
    for i, p in enumerate(a.par):
        if p >= 0: a.kids[p].append(i)
    a.V = [vis_v(R[i], T[i], np.array(b["verts"], float).reshape(-1, 3)) for i, b in enumerate(m["bones"])]
    allv = np.concatenate([v for v in a.V if len(v)])
    a.top, a.floor = allv[:, 1].min(), allv[:, 1].max(); a.H = a.floor - a.top; a.zc = allv[:, 2].mean()
    a.cen = [v.mean(0) if len(v) else None for v in a.V]
    a.units = {k: [] for k in KINDS}; a.head = None; a.head_sub = []; a.by_hand = {}; a.override_bad = {}
    if not units: return a
    # head = highest central bone with a mesh
    # a bone behind the body (the tail zone, same test as the tail below) is never the head; a bent body (a swimmer curled
    # sideways) may have no central bone outside the tail zone: then the head is the frontmost leaf
    front = [i for i in range(n) if a.cen[i] is not None and a.cen[i][2] >= a.zc - 0.1 * a.H]
    cand = [i for i in front if abs(a.cen[i][0]) < 0.08 * a.H]
    if cand: a.head = min(cand, key=lambda i: a.cen[i][1])
    else:
        leaves = [i for i in front if not a.kids[i]]
        a.head = max(leaves, key=lambda i: a.cen[i][2]) if leaves else None
    # the highest bone can be a crest, horn or ornament sitting on the head: a leaf just above its (central, meshed) parent
    # is part of that parent
    while a.head is not None and not a.kids[a.head] and a.par[a.head] >= 0 and a.cen[a.par[a.head]] is not None \
            and abs(a.cen[a.par[a.head]][0]) < 0.08 * a.H and a.cen[a.par[a.head]][1] - a.cen[a.head][1] < HEAD_CREST * a.H:
        a.head = a.par[a.head]
    a.head = head_off_tail(a)
    a.head_sub = head_without_limbs(a)
    a.head_sub = head_group_off_tail(a)
    hs = set(a.head_sub)
    chains = []
    for i in range(n):
        p = a.par[i]
        if p < 0 or i in hs: continue
        if not (a.par[p] < 0 or len(a.kids[p]) >= 2): continue
        ch = [i]
        while len(a.kids[ch[-1]]) == 1 and a.kids[ch[-1]][0] not in hs: ch.append(a.kids[ch[-1]][0])
        chains.append(ch)
    a.units = {k: [] for k in KINDS}
    infos = []
    for ch in chains:
        vs = np.concatenate([a.V[b] for b in ch if len(a.V[b])]) if any(len(a.V[b]) for b in ch) else None
        if vs is None: continue
        cen = vs.mean(0); sv = np.linalg.svd(vs - cen, compute_uv=False) if len(vs) >= 4 else np.zeros(3)
        flat = len(vs) >= 4 and sv[0] > 0 and sv[2] / sv[0] < 0.08
        # a chain stops where its bone branches (a thigh whose children are the shin and a holster, say), so the foot can sit
        # in the chain's SUBTREE and not in the chain itself: a chain whose subtree stands ON the floor (within 2 percent of
        # the body height; a gun arm hanging close to the floor stays 8 percent away) is a leg, not an arm
        infos.append(dict(bones=ch, cen=cen, maxy=vs[:, 1].max(), flat=bool(flat), org=a.T[ch[0]], nv=len(vs)))
    lat = 0.06 * a.H
    lat_leg = 0.02 * a.H       # feet can stand almost together (a robe, a snake-like lower body): a leg needs only a little side offset, but then a twin on the other side
    legs, arms, wings, tails = [], [], [], []
    # bones standing on the floor (within 2 percent of the body height) and the side of the body they are on
    floor_b = [b for b in range(n) if len(a.V[b]) and float(a.V[b][:, 1].max()) >= a.floor - 0.02 * a.H]

    def floor_in(root, side):
        """floor-touching bones in root's subtree; with side (+1/-1) only if ALL of them are on that side, else []"""
        sb = set(a.subtree(root)); fb = [b for b in floor_b if b in sb]
        if side is not None and any((a.cen[b][0] >= 0) != (side > 0) for b in fb): return []
        return fb
    for c in infos:
        side = 1 if c["cen"][0] >= 0 else -1
        c["sub_floor"] = bool(floor_in(c["bones"][0], side))
        if abs(c["cen"][0]) > lat_leg and not c["flat"] and (c["maxy"] >= a.floor - 0.1 * a.H or c["sub_floor"]) and len(c["bones"]) >= 2:
            legs.append(c)
    # a chain stops at a branch (a thigh whose children are the shin and a turbine): a leg goes on into the one child whose
    # subtree reaches the floor, so thigh and shin are one chain
    for c in legs:
        side = 1 if c["cen"][0] >= 0 else -1
        while True:
            ks = a.kids[c["bones"][-1]]
            if len(ks) < 2: break
            reach = [k for k in ks if k not in hs and floor_in(k, side)]
            if len(reach) != 1: break
            k = reach[0]; c["bones"].append(k)
            while len(a.kids[c["bones"][-1]]) == 1 and a.kids[c["bones"][-1]][0] not in hs: c["bones"].append(a.kids[c["bones"][-1]][0])
        vs = np.concatenate([a.V[b] for b in c["bones"] if len(a.V[b])])
        c["cen"] = vs.mean(0); c["maxy"] = vs[:, 1].max(); c["nv"] = len(vs)
    owned = set(b for c in legs for b in c["bones"][1:])
    legs = [c for c in legs if c["bones"][0] not in owned]
    # in the rest pose an arm can hang as low as a foot. When there are leg candidates, the ones that hardly ever stand on
    # the floor over the whole animation are arms (or wings), not legs; so are the ones whose lowest point stays clearly above the
    # floor while two others stand on it (an arm that hangs near the floor)
    a.contact = None
    if len(legs) > 2:
        a.contact = contact_share(src, a.H)
        cs = [max(a.contact[b] for b in c["bones"]) for c in legs]
        keep = [c for c, v in zip(legs, cs) if v >= LEG_MIN_CONTACT * max(cs)]
        if len(keep) >= 2: legs = keep
        low = lambda c: a.floor - max(float(a.V[b][:, 1].max()) for b in a.subtree(c["bones"][0]) if len(a.V[b]))
        if len([c for c in legs if low(c) <= 0.03 * a.H]) >= 2:
            keep = [c for c in legs if low(c) <= 0.06 * a.H]
            if len(keep) >= 2: legs = keep
    # a near-central leg (|x| below the arm limit) needs a twin on the other side, else it is a tail or a trunk
    legs = [c for c in legs if abs(c["cen"][0]) > lat or any(d is not c and d["cen"][0] * c["cen"][0] < 0 for d in legs)]
    # a chain that stands on the floor but has no twin (a staff in an arm) is no leg when the body has a pair of legs: it goes on as an ordinary chain
    lp = pair_units(legs, a.H)
    if any(len(u["chains"]) == 2 for u in lp):
        pb = set(u["chains"][i][0] for u in lp if len(u["chains"]) == 2 for i in range(2))
        legs = [c for c in legs if c["bones"][0] in pb]
    # a leg owns everything below it (a holster on the boot, a turbine on the shin): never a limb of its own
    in_leg = set(b for c in legs for b in a.subtree(c["bones"][0]))
    # the trunk (every ancestor of the head) is the body, not a limb
    trunk = set(); p = a.par[a.head] if a.head is not None else -1
    while p >= 0: trunk.add(p); p = a.par[p]
    for c in infos:
        if any(c is d for d in legs): continue
        if any(b in trunk for b in c["bones"]): continue
        behind = a.zc - c["cen"][2]
        # a tail lies behind the body: central, or (a body bent sideways) further back than it is out to the side
        if behind > 0.1 * a.H and (abs(c["cen"][0]) <= lat or (len(c["bones"]) >= 3 and abs(c["cen"][0]) < 0.5 * behind)):
            tails.append(c)
        elif abs(c["cen"][0]) > lat:
            if c["bones"][0] in in_leg: continue
            elif c["flat"]: wings.append(c)
            else: arms.append(c)
    # an arm or wing chain that stops at a branch (a hand whose children are fingers or a blade) goes on into the child that
    # reaches furthest from the chain's origin; chains that start inside a limb (fingers, claws) belong to that limb
    def own_branches(group):
        for c in group:
            while len(a.kids[c["bones"][-1]]) >= 2:
                ks = [k for k in a.kids[c["bones"][-1]] if k not in hs and a.subtree_v(k) is not None]
                if not ks: break
                far = max(ks, key=lambda k: float(np.linalg.norm(a.subtree_v(k).mean(0) - a.T[c["bones"][0]])))
                c["bones"].append(far)
                while len(a.kids[c["bones"][-1]]) == 1 and a.kids[c["bones"][-1]][0] not in hs: c["bones"].append(a.kids[c["bones"][-1]][0])
        return [d for d in group if not any(d is not c and d["bones"][0] in a.subtree(c["bones"][0]) for c in group)]
    arms = own_branches(arms); wings = own_branches(wings)
    # a chain that starts inside another limb (the fingers of an arm that has a staff, a claw of a leg) belongs to that limb
    inside = lambda c, grp: any(d is not c and c["bones"][0] in a.subtree(d["bones"][0]) for d in grp)
    allg = arms + wings + legs
    arms = [c for c in arms if not inside(c, allg)]; wings = [c for c in wings if not inside(c, allg)]
    for c in arms + wings:
        vs = np.concatenate([a.V[b] for b in c["bones"] if len(a.V[b])]); c["cen"] = vs.mean(0); c["maxy"] = vs[:, 1].max(); c["nv"] = len(vs)
    a.units["legs"] = pair_units(legs, a.H); a.units["arms"] = pair_units(arms, a.H); a.units["wings"] = pair_units(wings, a.H)
    # a pair that sits clearly BEHIND the other arm pairs (feather bones, bat wings that are not flat) is a pair of wings; the
    # most forward pair always stays arms
    ap = [u for u in a.units["arms"] if len(u["chains"]) == 2]
    if len(ap) >= 2:
        zu = lambda u: float(np.mean([d["cen"][2] for d in u["desc"]])); zf = max(zu(u) for u in ap)
        mv = [u for u in ap if zf - zu(u) > 0.08 * a.H]
        if mv:
            a.units["arms"] = [u for u in a.units["arms"] if not any(u is m for m in mv)]
            a.units["wings"] = sorted(a.units["wings"] + mv, key=lambda u: (len(u["chains"]) < 2, u["y"]))
    a.units["tail"] = [dict(chains=[c["bones"]], y=float(c["org"][1]), x=0.0, desc=c) for c in tails]
    if a.head is not None:
        a.units["head"] = [dict(chains=[a.head_sub], y=float(a.T[a.head][1]), x=0.0, desc=None)]
    tail_from_bodies(a)      # B075: bodies.json knows where the tail is; the finder follows it when its own pick is elsewhere
    # pieces that hang on a chain and travel with it (fingers, a held weapon): measured, see app_bones
    taken = set(hs) | trunk
    for k in KINDS:
        for u in a.units[k]: taken |= set(b for ch in u["chains"] for b in ch)
    body_c = allv.mean(0)
    for k in ("arms", "legs", "wings", "tail"):
        for u in a.units[k]:
            u["chains"] = [Chain(ch, app_bones(a, ch, k, taken - set(ch), body_c)) for ch in u["chains"]]
    for u in a.units["head"]: u["chains"] = [Chain(ch) for ch in u["chains"]]
    for k in GROUPED: a.units[k] = group_units(a, a.units[k])      # a side with several wing (or arm) chains is ONE piece
    apply_overrides(a, read_overrides() if overrides is None else overrides)      # pieces marked by hand come before the finding
    return a


def head_without_limbs(a):
    """The highest central bone can be the whole upper body (a torso that carries the arms). A kid subtree of the head that is a limb is
    not head: at least 2 bones, far to the side (|x| > 0.12 H) and hanging well below the head's own origin (> 0.15 H), and such
    subtrees on BOTH sides of the body. Returns the head's bones without them."""
    if a.head is None: return []
    sub = a.subtree(a.head); oy = float(a.T[a.head][1]); cands = []
    for b in sub:
        for k in a.kids[b]:
            ks = a.subtree(k); vs = a.subtree_v(k)
            if vs is None: continue
            c = vs.mean(0)
            if (len(ks) >= 2 or abs(c[0]) > 0.3 * a.H) and abs(c[0]) > 0.12 * a.H and float(vs[:, 1].max()) - oy > 0.25 * a.H: cands.append((k, 1 if c[0] > 0 else -1))
    if len({s for _, s in cands}) < 2: return sub
    out = set(sub)
    for k, _ in cands: out -= set(a.subtree(k))
    return [b for b in sub if b in out]


APP_MAX_BONES = 12


def app_bones(a, ch, kind, others, body_c):
    """Bones that hang on the chain `ch` (children outside it) and TRAVEL with it, by measurement: the child subtree holds no other
    piece (another limb, the head, the trunk: those STAY and are a hub), has at most APP_MAX_BONES bones, does not reach the floor (a
    leg's own toes may), and its mesh sits nearer to the chain's mesh than to the body's centre (fingers, a weapon in the hand)."""
    chset = set(ch); out = []
    vc = [a.V[b] for b in ch if len(a.V[b])]
    cc = np.concatenate(vc).mean(0) if vc else None
    for b in ch:
        for k in a.kids[b]:
            if k in chset: continue
            sub = a.subtree(k)
            if any(x in others for x in sub) or len(sub) > APP_MAX_BONES: continue
            vs = a.subtree_v(k)
            if vs is not None:
                if kind != "legs" and float(vs[:, 1].max()) >= a.floor - 0.03 * a.H: continue
                c = vs.mean(0)
                if cc is not None and np.linalg.norm(c - cc) >= np.linalg.norm(c - body_c): continue
            out += sub
    return out


def _subtree(a, i):
    out = [i]
    for k in a.kids[i]: out += _subtree(a, k)
    return out
An.subtree = lambda self, i: _subtree(self, i)


def _subtree_v(a, i):
    vs = [a.V[b] for b in _subtree(a, i) if len(a.V[b])]
    return np.concatenate(vs) if vs else None
An.subtree_v = lambda self, i: _subtree_v(self, i)


MIRROR_X = np.array([-1.0, 1.0, 1.0])


def flip_face(f):
    """reverse the winding: swap vertex 1 and vertex 2 together with their UVs (face = [i0,i1,i2,u0,v0,u1,v1,u2,v2,...])"""
    g = list(f); g[1], g[2] = g[2], g[1]
    g[5], g[7] = g[7], g[5]; g[6], g[8] = g[8], g[6]
    return g


def mirror_an(an):
    """A mirror image of a whole analysed model about its centre plane x = 0. Same bone numbers; what was on the left is on the right.
    In the bone matrix frame M = diag(-1,1,1): vertices v' = M v, normals n' = M n, joint offsets c1' = M c1, rest rotations R' = M R M,
    rest origins T' = M T, winding reversed. graft() only reads the donor at rest, so this is all a mirrored piece needs."""
    M = np.diag(MIRROR_X)
    out = copy.copy(an)
    def flip(rows):
        v = np.array(rows, float).reshape(-1, 3) * MIRROR_X
        return [[int(round(c)) for c in r] for r in v]
    bones = []
    for b in an.src.m["bones"]:
        nb = dict(b); nb["verts"] = flip(b["verts"]); nb["normals"] = flip(b["normals"]) if len(b.get("normals", [])) else []
        nb["faces"] = [flip_face(f) for f in b["faces"]]
        an_ = dict(b["anim"]); an_["ch1"] = [[-k[0], k[1], k[2], k[3]] if k[3] != SENT else list(k) for k in b["anim"]["ch1"]]
        nb["anim"] = an_; bones.append(nb)
    s = Src(); s.__dict__.update(an.src.__dict__); s.m = dict(an.src.m, bones=bones); s.fk = None
    out.src = s
    out.R = [M @ r @ M for r in an.R]; out.T = [M @ t for t in an.T]
    out.V = [v * MIRROR_X if len(v) else v for v in an.V]
    out.cen = [None if c is None else c * MIRROR_X for c in an.cen]
    out.units = {}
    return out


# ---------------------------------------------------------------- pieces marked by hand (private file part_overrides.json)
OVERRIDE_FILE = FUS + "/part_overrides.json"
PIECE_IDS = ("head", "tail", "arms-left", "arms-right", "legs-left", "legs-right", "wings-left", "wings-right")
PIECE_WORDS = {"head": "head", "tail": "tail", "arms-left": "left arm", "arms-right": "right arm", "legs-left": "left leg",
               "legs-right": "right leg", "wings-left": "left wing", "wings-right": "right wing"}


def piece_kind_side(pid):
    """'arms-left' -> ('arms', 'left'); 'head' -> ('head', None)"""
    k, _, s = pid.partition("-")
    return k, (s or None)


def overrides_path():
    return os.environ.get("FUSE_OVERRIDES") or OVERRIDE_FILE


def read_overrides(path=None):
    """{model: {piece id: [bone ids]}}. A missing or unreadable file is no overrides; an unknown piece id or a bad bone list is dropped."""
    try:
        with open(path or overrides_path()) as f: raw = json.load(f)
    except (OSError, ValueError): return {}
    out = {}
    if not isinstance(raw, dict): return out
    for model, pieces in raw.items():
        if not isinstance(pieces, dict): continue
        keep = {pid: list(bs) for pid, bs in pieces.items()
                if pid in PIECE_IDS and isinstance(bs, list) and bs and all(isinstance(b, int) and not isinstance(b, bool) for b in bs)}
        if keep: out[model] = keep
    return out


def merge_override(ov, model, pid, bones):
    """A new overrides dict with one piece of one model set (bones = list) or removed (bones None or empty). The input is not changed."""
    if pid not in PIECE_IDS: raise ValueError("unknown piece %r" % pid)
    out = {m: dict(p) for m, p in ov.items()}
    mine = out.setdefault(model, {})
    if bones: mine[pid] = [int(b) for b in bones]
    else: mine.pop(pid, None)
    if not mine: out.pop(model)
    return out


def write_overrides(ov, path=None):
    p = path or overrides_path(); tmp = p + ".tmp"
    with open(tmp, "w") as f: json.dump(ov, f, indent=1, sort_keys=True)
    os.replace(tmp, p)


def order_bones(par, bones):
    """the bones from the highest in the tree down (by depth, then number)"""
    def depth(b):
        d = 0
        while par[b] >= 0: b = par[b]; d += 1
        return d
    return sorted(set(bones), key=lambda b: (depth(b), b))


def split_chains(par, bones, T=None):
    """(chains, None): the marked bones cut into pieces of connected bones, one per root (a root = a marked bone whose parent is not marked), in
    the order of their roots (depth, then number). A tree may fork (a hand with fingers, a wing with feathers): the MAIN LINE of a tree runs from
    its root to its farthest tip (farthest from the root's origin by the bone origins T when they are given, else the deepest; ties: deeper,
    then the lower bone number) and is the Chain; the other bones of the tree are its .app, they travel with the bone they hang on. A plain
    chain comes out as it always did. The second value stays for the callers; it is always None (a tree is never refused here)."""
    ob = order_bones(par, bones); s = set(ob)
    depth = {}; root_of = {}
    for b in ob:      # ob is shallow first, so the parent is done before its child
        depth[b] = 0 if par[b] not in s else depth[par[b]] + 1
        root_of[b] = b if par[b] not in s else root_of[par[b]]
    out = []
    for r in ob:
        if par[r] in s: continue
        tree = [b for b in ob if root_of[b] == r]; inner = {par[b] for b in tree}
        tips = [b for b in tree if b not in inner]
        reach = (lambda t: float(np.linalg.norm(np.asarray(T[t], float) - np.asarray(T[r], float)))) if T is not None else (lambda t: 0.0)
        tip = max(tips, key=lambda t: (round(reach(t), 6), depth[t], -t))
        line = [tip]
        while line[-1] != r: line.append(par[line[-1]])
        line.reverse()
        out.append(Chain(line, [b for b in tree if b not in line]))
    return out, None


def check_override_piece(par, pid, bones):
    """None when the bones can be this piece, else a plain-word reason. A limb, wing or tail is any set of bones: one tree or several (separate
    trees are separate branches, like two wings on one side; a tree may fork: a hand with fingers); a head is a connected set (one top bone,
    every other bone hangs on a bone of the set)."""
    n = len(par); who = PIECE_WORDS.get(pid, pid)
    if not bones: return "no bones are marked for the %s" % who
    bad = [b for b in bones if not 0 <= b < n]
    if bad: return "bone %d is not in this model (it has %d bones)" % (bad[0], n)
    ob = order_bones(par, bones); s = set(ob)
    if pid == "head":
        tops = [b for b in ob if par[b] not in s]
        if len(tops) != 1: return "the head bones %s are not connected (%d separate groups)" % (ob, len(tops))
        return None
    return None


def apply_overrides(a, ov):
    """Put the pieces marked by hand for this model in front of the automatic finding (a.units).
    Sets a.by_hand (piece id -> bones, highest first) and a.override_bad (kind -> plain reason: that kind then offers nothing, so a
    build refuses with the reason). Rules: a marked piece replaces the automatic one on its side (head, tail: the whole kind); an automatic
    chain that has a marked bone is dropped; when one side of a pair is marked and exactly one automatic chain is left on the other
    side, the two are paired."""
    a.by_hand = {}; a.override_bad = {}
    mine = ov.get(getattr(a.src, "id", None)) or ov.get(getattr(a.src, "spec", None)) or {}      # a model built in memory (a check) has no id
    good = {}
    for pid in PIECE_IDS:
        bones = mine.get(pid)
        if not bones: continue
        why = check_override_piece(a.par, pid, bones)
        if why: a.override_bad[piece_kind_side(pid)[0]] = "Marked by hand: " + why + "."
        else: good[pid] = order_bones(a.par, bones)
    owner = {}
    for pid, bs in good.items():
        for b in bs:
            if b in owner: a.override_bad[piece_kind_side(pid)[0]] = "Marked by hand: bone %d is in both the %s and the %s." % (b, PIECE_WORDS[owner[b]], PIECE_WORDS[pid])
            owner[b] = pid
    good = {p: bs for p, bs in good.items() if piece_kind_side(p)[0] not in a.override_bad}
    if not good: return
    a.by_hand = good
    claimed = set(owner)
    org = lambda ch: float(a.T[ch[0]][1])
    xoff = lambda ch: abs(float(np.mean([a.cen[b][0] for b in ch if a.cen[b] is not None] or [0.0])))
    for kind in KINDS:
        hand = [(piece_kind_side(p)[1], make_group(a, [Chain(bs)] if kind == "head" else split_chains(a.par, bs, a.T)[0])) for p, bs in good.items() if piece_kind_side(p)[0] == kind]      # a head is one subtree (blob), never cut into a main line
        units = a.units[kind]
        if kind not in PAIRED:
            if hand: a.units[kind] = [dict(chains=[ch], y=org(ch), x=0.0, desc=None, hand=True) for _, ch in hand]
            else: a.units[kind] = [u for u in units if not (set(group_bones(u["chains"][0])) & claimed)]
            continue
        hand_sides = {s for s, _ in hand}
        left, right, whole = [], [], []          # chains that stay; the pairs that stay whole
        for u in units:
            sides = u.get("sides") or [None] * len(u["chains"])
            ok = [not (set(group_bones(c)) & claimed) and s not in hand_sides for s, c in zip(sides, u["chains"])]
            if all(ok) and len(ok) == 2: whole.append(u)
            for s, c, k in zip(sides, u["chains"], ok):
                if k: (left if s == "left" else right).append(c)
        if not hand and len(left) + len(right) == sum(len(u["chains"]) for u in units): continue      # nothing here was touched
        hl = [c for s, c in hand if s == "left"]; hr = [c for s, c in hand if s == "right"]
        pairs, singles = list(whole), []
        inwhole = {id(c) for u in whole for c in u["chains"]}
        left = [c for c in left if id(c) not in inwhole]; right = [c for c in right if id(c) not in inwhole]
        mk_pair = lambda l, r, h: dict(chains=[l, r], sides=["left", "right"], y=(org(l) + org(r)) / 2, x=xoff(l), desc=None, hand=h)
        mk_one = lambda s, c, h: dict(chains=[c], sides=[s], y=org(c), x=xoff(c), desc=None, hand=h)
        if hl and hr: pairs.append(mk_pair(hl[0], hr[0], True))
        elif hl and len(right) == 1: pairs.append(mk_pair(hl[0], right.pop(), True))
        elif hr and len(left) == 1: pairs.append(mk_pair(left.pop(), hr[0], True))
        else: singles += [mk_one("left", c, True) for c in hl] + [mk_one("right", c, True) for c in hr]
        singles += [mk_one("left", c, False) for c in left] + [mk_one("right", c, False) for c in right]
        pairs.sort(key=lambda u: u["y"]); singles.sort(key=lambda u: u["y"])
        a.units[kind] = pairs + singles


def pair_units(cs, H=None):
    """left/right pairs of limb chains (global best match first): a pair has to be a mirror image: the two chains are alike in side
    offset, height and depth (within MIRROR_TOL of the body height H). A chain with no twin is kept as a one-sided unit (after the
    pairs); u['sides'] says which side each chain is on."""
    L = [c for c in cs if c["cen"][0] * LEFT_SIGN > 0]; Rr = [c for c in cs if c["cen"][0] * LEFT_SIGN <= 0]
    cand = []
    for i, l in enumerate(L):
        for j, r in enumerate(Rr):
            g = abs(abs(l["cen"][0]) - abs(r["cen"][0])) + abs(l["cen"][1] - r["cen"][1]) + abs(l["cen"][2] - r["cen"][2])
            if H is not None and g > MIRROR_TOL * H: continue
            cand.append((g + 50 * abs(len(l["bones"]) - len(r["bones"])), i, j))
    cand.sort(); uL, uR = set(), set(); out = []
    for d, i, j in cand:
        if i in uL or j in uR: continue
        uL.add(i); uR.add(j); l, r = L[i], Rr[j]
        out.append(dict(chains=[l["bones"], r["bones"]], sides=["left", "right"], y=float((l["org"][1] + r["org"][1]) / 2), x=abs(float(l["cen"][0])), desc=(l, r)))
    out.sort(key=lambda u: u["y"])     # smallest y = highest on the body
    one = [dict(chains=[c["bones"]], sides=[s], y=float(c["org"][1]), x=abs(float(c["cen"][0])), desc=(c,))
           for s, grp, used in (("left", L, uL), ("right", Rr, uR)) for k, c in enumerate(grp) if k not in used]
    one.sort(key=lambda u: u["y"])
    return out + one


def group_units(a, units):
    """The chains of one side of a kind that has several (two wings on a side) become ONE piece: the units are rebuilt with one group per side
    (make_group: the highest chain is the main one, the others are its .extra). When no side has more than one chain, nothing changes."""
    by = {"left": [], "right": []}
    for u in units:
        for s_, c in zip(u.get("sides") or [], u["chains"]): by[s_].append(c)
    if not any(len(v) > 1 for v in by.values()): return units
    g = {s_: make_group(a, v) for s_, v in by.items() if v}
    org = lambda ch: float(a.T[ch[0]][1])
    xo = lambda ch: abs(float(np.mean([a.cen[b][0] for b in ch if a.cen[b] is not None] or [0.0])))
    if len(g) == 2:
        l, r = g["left"], g["right"]
        return [dict(chains=[l, r], sides=["left", "right"], y=(org(l) + org(r)) / 2, x=xo(l), desc=None)]
    (s_, c), = g.items()
    return [dict(chains=[c], sides=[s_], y=org(c), x=xo(c), desc=None)]


def describe(a, kind, u):
    s = []
    for ch0 in u["chains"]:
        parts = []
        for ch in branches(ch0):
            vs = np.concatenate([a.V[b] for b in list(ch) + list(getattr(ch, "app", ())) if len(a.V[b])]) if any(len(a.V[b]) for b in ch) else np.zeros((1, 3))
            c = vs.mean(0)
            parts.append("bones %s%s origin(H) y %.2f  mesh centre(H) x %.2f y %.2f z %.2f  verts %d" % (
                list(ch), (" + travelling %s" % list(ch.app)) if getattr(ch, "app", ()) else "", -a.T[ch[0]][1] / a.H, c[0] / a.H, -c[1] / a.H, c[2] / a.H, len(vs)))
        s.append(" AND ".join(parts))
    return "; ".join(s)


def side_of_chain(a, ch):
    """'left' or 'right' by the sign of the chain's mesh centre x (None for a chain with no mesh)"""
    xs = [float(a.cen[b][0]) for b in ch if a.cen[b] is not None]
    if not xs: return None
    return "left" if float(np.mean(xs)) * LEFT_SIGN > 0 else "right"


def parse_bones(a, txt):
    """'4,5,6' or '4,5,6+7,8': the chain, then (after +) the bones that hang on it and travel with it. '3/5' or '3+7/5': several chains
    (branches) of ONE piece, each in that form; the highest one is the main chain."""
    if "/" in txt:
        parts = [parse_bones(a, t) for t in txt.split("/")]
        seen = [b for c in parts for b in group_bones(c)]
        if len(seen) != len(set(seen)): raise Stop("the branches %r share a bone" % txt)
        return make_group(a, parts)
    main, _, extra = txt.partition("+")
    ch = [int(x) for x in main.split(",") if x != ""]; app = [int(x) for x in extra.split(",") if x != ""]
    for b in ch + app:
        if not 0 <= b < a.n: raise Stop("bone %d not in model" % b)
    return Chain(ch, app)


def pair_list(a, kind):
    """units of a paired kind that have both sides (a one-sided unit is not a pair)"""
    return [u for u in a.units[kind] if len(u["chains"]) == (2 if kind in PAIRED else 1)]


def parse_chain_spec(a, spec, kind):
    if spec in ("upper", "lower", "top", "bottom"): return spec
    ch = [parse_bones(a, part) for part in spec.split(";")]
    if kind in PAIRED:
        if len(ch) != 2: raise Stop("%s needs two bone lists (left;right), got %d" % (kind, len(ch)))
        ch.sort(key=lambda c: float(np.mean([a.cen[b][0] for b in c if a.cen[b] is not None])))
    elif len(ch) != 1: raise Stop("%s needs one bone list" % kind)
    return ch


def one_branch(chs, word):
    """'upper'/'top' on a piece of several chains per side = its highest chain; 'lower'/'bottom' = its lowest; a single chain stays as it is"""
    out = []
    for c in chs:
        bs = branches(c)
        if len(bs) == 1: out.append(c); continue
        pick = bs[0] if word in ("upper", "top") else bs[-1]
        out.append(Chain(pick, pick.app))
    return out


def select(a, kind, spec, who):
    if kind in a.override_bad: raise Stop("%s: %s" % (who, a.override_bad[kind]))
    units = pair_list(a, kind)
    if spec and spec not in ("upper", "lower", "top", "bottom"):
        return parse_chain_spec(a, spec, kind)
    if not units:
        some = [u for u in a.units[kind] if len(u["chains"]) == 1] if kind in PAIRED else []
        raise Stop("%s has no %s pair (found by position and chain structure)%s. Adding parts comes later." % (
            who, kind, (" - only one side: %s" % "; ".join("%s %s" % (u["sides"][0], list(u["chains"][0])) for u in some)) if some else ""))
    if spec in ("upper", "top", "lower", "bottom"):
        if len(units) < 2: print("  note: %s has only one %s pair, '%s' ignored" % (who, kind, spec))
        u = units[0] if spec in ("upper", "top") or len(units) < 2 else units[-1]
        return one_branch(u["chains"], spec)
    if len(units) > 1:
        msg = "\n".join("   [%d] %s" % (i, describe(a, kind, u)) for i, u in enumerate(units))
        raise Stop("%s has %d %s candidates (listed highest first); say which with a bone list or upper|lower:\n%s" % (who, len(units), kind, msg))
    return units[0]["chains"]


def select_side(a, kind, spec, who, side):
    """ONE side of a paired kind (arms, legs, wings): returns [chain]. spec: 'upper|lower|top|bottom', None, or ONE bone list
    (a pair's chain or a one-sided unit: a Digimon with only one arm has that arm)."""
    if kind not in PAIRED: raise Stop("%s has no left and right: --side is only for arms, legs and wings" % kind)
    if side not in SIDE_INDEX: raise Stop("side must be left or right, got %r" % side)
    if kind in a.override_bad: raise Stop("%s: %s" % (who, a.override_bad[kind]))
    if spec and spec not in ("upper", "lower", "top", "bottom"):
        if ";" in spec: raise Stop("a one-side %s needs ONE bone list (no ';'), got %r" % (kind, spec))
        ch = parse_bones(a, spec)
        got = side_of_chain(a, ch)
        if got is not None and got != side: raise Stop("%s: bones %s are on the %s side, not the %s" % (who, list(ch), got, side))
        return [ch]
    units = [u for u in a.units[kind] if side in u["sides"]]
    if not units: raise Stop("%s has no %s on its %s side (found by position and chain structure)" % (who, kind, side))
    pick = lambda u: u["chains"][u["sides"].index(side)]
    if spec in ("upper", "top"): return one_branch([pick(units[0])], spec)
    if spec in ("lower", "bottom"): return one_branch([pick(units[0] if len(units) < 2 else units[-1])], spec)
    if len(units) > 1:
        msg = "\n".join("   [%d] %s" % (i, describe(a, kind, dict(chains=[pick(u)]))) for i, u in enumerate(units))
        raise Stop("%s has %d %s candidates on its %s side (listed highest first); say which with a bone list or upper|lower:\n%s" % (who, len(units), kind, side, msg))
    return [pick(units[0])]


# ---------------------------------------------------------------- swap by bones (2026-11-25): the generic "piece" op
# A swap names ANY connected set of base bones and ANY connected set of donor bones (no kind). It goes through the same graft as every
# other piece (joint attach, scale to the base set, aim, motion-follow); the set is one Chain: its main line (root to the farthest
# tip that has a mesh) and the other bones of the set as .app (they travel with the bone they hang on).
SIDE_BAND = 0.03          # a set whose mesh centre is nearer the middle than this (body heights) has no side
BODY_SHARE = 0.6          # a set with more than this share of all the model's mesh points is the body itself
HUB_ROLES = ("root", "hub", "fx-hub", "hips")


def _bodies_models():
    """B094: the bodies.json records with the arm and leg chains the right way round (body_roles.py decides by the game rest pose)"""
    return body_roles.models()


def body_chains_of(model_id, prefix):
    """the bone lists bodies.json gives this model under chain names that start with prefix ('tail', 'arm', 'leg', 'wing'); [] when it does not know the model"""
    rec = _bodies_models().get(model_id) or {}
    return [[int(b) for b in (v if isinstance(v, list) else [v])] for name, v in (rec.get("chains") or {}).items() if name.startswith(prefix)]


TAIL_SHARE = 0.5      # two bone sets agree when they share at least this share of the shorter one (same as fusion_part_trust.OVERLAP)
_OTHER_PREFIX = {"arms": "arm", "legs": "leg", "wings": "wing"}


def _agree(x, y):
    x, y = set(x), set(y)
    return bool(x and y) and len(x & y) / min(len(x), len(y)) >= TAIL_SHARE


def head_off_tail(a):
    """B075: the head bone is never a bone that bodies.json puts in the tail (a serpent whose highest bone is the tail's root): then it is the bone bodies.json gives as the head site"""
    mid = getattr(a.src, "id", None); h = a.head
    if h is None or not mid: return h
    tb = set(b for c in body_chains_of(mid, "tail") for b in c)
    site = (((_bodies_models().get(mid) or {}).get("sites") or {}).get("head") or {}).get("bone")
    return site if (h in tb and isinstance(site, int) and 0 <= site < a.n and site not in tb) else h


def head_group_off_tail(a):
    """B075: the head group never holds a bodies.json tail chain (and what hangs on it): a tail that hangs on the head bone's subtree is the tail's, not the head's"""
    mid = getattr(a.src, "id", None)
    if not mid or a.head is None: return a.head_sub
    tail = set()
    for c in body_chains_of(mid, "tail"):
        if all(0 <= b < a.n for b in c):
            for b in c: tail |= set(a.subtree(b))
    return a.head_sub if a.head in tail else [b for b in a.head_sub if b not in tail]


def tail_from_bodies(a):
    """B075: when bodies.json has tail chains for this model, the tail pieces are those chains. A finder tail unit that sits on a bodies chain stays
    (its measured accessories too); a chain with no finder unit gets one from the bodies bones; a finder tail unit that sits on no bodies chain (a bone
    of the torso, a cape) is dropped. A finder arm, leg or wing unit that sits on a tail chain while bodies.json has no such limb there (a serpent's tail
    found as a lone leg) is dropped too. A chain whose bones belong to a limb or head that bodies.json confirms is left to that piece (no tail unit)."""
    mid = getattr(a.src, "id", None)
    want = [c for c in (body_chains_of(mid, "tail") if mid else []) if c and all(0 <= b < a.n for b in c)]
    if not want: return
    bones_of = lambda u: [b for ch in u["chains"] for b in group_bones(ch)]
    for k, pre in _OTHER_PREFIX.items():
        real = body_chains_of(mid, pre)
        on_tail = lambda ch: any(_agree(group_bones(ch), c) for c in want) and not any(_agree(group_bones(ch), r) for r in real)      # this chain is a tail that the finder took for a limb
        keep = []
        for u in a.units[k]:
            sides = u.get("sides") or [None] * len(u["chains"])
            ok = [i for i, ch in enumerate(u["chains"]) if not on_tail(ch)]
            if len(ok) == len(u["chains"]): keep.append(u)
            elif ok: keep.append(dict(u, chains=[u["chains"][i] for i in ok], sides=[sides[i] for i in ok], desc=None))      # a pair that had a tail in it: the other chain stays, one-sided
        a.units[k] = keep
    claimed = set(b for k in ("arms", "legs", "wings", "head") for u in a.units[k] for b in bones_of(u))
    out = []
    for c in want:
        have = [u for u in a.units["tail"] if _agree(bones_of(u), c)]
        if have: out += [u for u in have if u not in out]; continue
        if set(c) & claimed: continue
        for ch in split_chains(a.par, c, a.T)[0]:
            out.append(dict(chains=[list(ch)], y=float(a.T[ch[0]][1]), x=0.0, desc=None))
    a.units["tail"] = out


def body_labels(model_id):
    """{bone: role} from ~/dw3-knowledge/bodies.json (empty for a model it does not know, e.g. a built fusion)"""
    rec = _bodies_models().get(model_id) or {}
    return {int(r["i"]): r.get("r") for r in rec.get("boneList", [])}


def expand_subtree(par, b):
    """bone b and everything hanging below it, sorted"""
    kids = {}
    for i, p in enumerate(par): kids.setdefault(p, []).append(i)
    out, todo = [], [b]
    while todo:
        x = todo.pop(); out.append(x); todo += kids.get(x, [])
    return sorted(out)


def parse_bone_list(txt, who):
    try: return [int(x) for x in str(txt).replace(";", ",").split(",") if x.strip() != ""]
    except ValueError: raise Stop("%s: the bone list %r must be numbers like 17,18" % (who, txt))


def set_mesh(a, bones):
    vs = [a.V[b] for b in bones if len(a.V[b])]
    return np.concatenate(vs) if vs else None


def side_of_bones(a, bones):
    """'left' / 'right' by the sign of the x of the set's mesh centre (own left = x < 0, measured), None for a set in the middle"""
    vs = set_mesh(a, bones)
    if vs is None: return None
    x = float(vs[:, 0].mean())
    if abs(x) < SIDE_BAND * a.H: return None
    return "left" if x * LEFT_SIGN > 0 else "right"


def bone_set_chain(a, bones, who):
    """The Chain of a bone set (main line + travelling bones), or Stop in plain words when the set cannot be swapped."""
    bones = sorted(set(bones))
    if not bones: raise Stop("%s: no bones are chosen" % who)
    bad = [b for b in bones if not (isinstance(b, int) and 0 <= b < a.n)]
    if bad: raise Stop("%s: bone %s is not in this model (it has %d bones)" % (who, bad[0], a.n))
    s = set(bones); tops = [b for b in order_bones(a.par, bones) if a.par[b] not in s]
    if len(tops) > 1: raise Stop("%s: the bones %s are not connected (%d separate groups, starting at bones %s): swap each group as its own swap" % (who, bones, len(tops), tops))
    root = tops[0]
    if a.par[root] < 0 or any(a.par[b] < 0 for b in bones):
        raise Stop("%s: bone %d is a root of the skeleton: it carries the whole body, so it cannot be swapped" % (who, root if a.par[root] < 0 else next(b for b in bones if a.par[b] < 0)))
    lab = body_labels(getattr(a.src, "id", None))
    hubs = [b for b in bones if lab.get(b) in HUB_ROLES]
    if hubs: raise Stop("%s: bone %d is the %s that carries the body (the other parts hang on it): it cannot be swapped" % (who, hubs[0], lab[hubs[0]]))
    tot = sum(len(v) for v in a.V); mine = sum(len(a.V[b]) for b in bones)
    if not mine: raise Stop("%s: the bones %s have no mesh (nothing to swap)" % (who, bones))
    if tot and mine / tot > BODY_SHARE: raise Stop("%s: the bones %s are %.0f%% of the whole body, so this is the body itself, not a part" % (who, bones, 100.0 * mine / tot))
    depth = {}
    for b in order_bones(a.par, bones): depth[b] = 0 if a.par[b] not in s else depth[a.par[b]] + 1
    inner = {a.par[b] for b in bones}; tips = [b for b in bones if b not in inner]
    cand = [t for t in tips if len(a.V[t])] or [b for b in bones if len(a.V[b])]
    reach = lambda t: float(np.linalg.norm(np.asarray(a.T[t], float) - np.asarray(a.T[root], float)))
    tip = max(cand, key=lambda t: (round(reach(t), 6), depth[t], -t))
    line = [tip]
    while line[-1] != root: line.append(a.par[line[-1]])
    line.reverse()
    return Chain(line, [b for b in bones if b not in line])


def role_words(a, bones):
    lab = body_labels(getattr(a.src, "id", None))
    return {lab[b] for b in bones if lab.get(b)}


def _set_features(a, chain):
    """what is measured of a bone set, all in body heights (y from the top, x and z from the middle): origin of its first bone, mesh centre,
    longest mesh extent, bones, depth, the roles bodies.json gives its bones"""
    bones = list(chain) + list(chain.app); vs = set_mesh(a, bones)
    norm = lambda p: (np.asarray(p, float) - np.array([0.0, a.top, a.zc])) / a.H
    s = set(bones); depth = {}
    for b in order_bones(a.par, bones): depth[b] = 0 if a.par[b] not in s else depth[a.par[b]] + 1
    return dict(bones=sorted(bones), origin=norm(a.T[chain[0]]), centre=norm(vs.mean(0)), size=float(mesh_box(a, chain)[0]) / a.H, n=len(bones),
                depth=max(depth.values()) + 1, roles=role_words(a, bones), side=side_of_bones(a, bones))


def _override_piece(a, bones):
    """the piece id the hand-marked overrides give this set (at least half of the shorter list shared), else None"""
    mine = read_overrides().get(getattr(a.src, "id", None)) or {}
    for pid, bs in mine.items():
        if len(set(bs) & set(bones)) >= 0.5 * min(len(bs), len(bones)): return pid
    return None


def suggest_bones(base_an, base_bones, donor_an, n=3):
    """The donor bone sets that best take the place of the base set, best first (at most n, different ones: a candidate that mostly repeats a
    better one is left out). Each: {bones, score (lower = closer), mirror (the donor set is on the other side of the body: it would be mirrored),
    reason (plain words)}. Measured, all in body heights so a big and a small Digimon compare: the place of the first bone and of the mesh centre
    (the donor's x flipped when that is closer, with a small cost), the same roles in bodies.json (upper-arm, forearm, hand, cape...), chain depth,
    bone count, size, and a set that the hand-marked part_overrides.json puts in the same piece."""
    bchain = bone_set_chain(base_an, list(base_bones), "base"); bf = _set_features(base_an, bchain)
    bpid = _override_piece(base_an, bf["bones"]); bkind = piece_kind_side(bpid)[0] if bpid else None
    lab_b, lab_d = body_labels(getattr(base_an.src, "id", None)), body_labels(getattr(donor_an.src, "id", None))
    partof = lambda lab, an, ch: bool(lab) and an.par[ch[0]] >= 0 and lab.get(an.par[ch[0]]) is not None and lab.get(an.par[ch[0]]) == lab.get(ch[0])
    bwhole = not partof(lab_b, base_an, bchain)
    cands = {}
    bs_ = set(bf["bones"]); closed = all(k in bs_ for b in bs_ for k in base_an.kids[b])      # the base set is a bone and everything below it
    for b in range(donor_an.n):
        full = expand_subtree(donor_an.par, b)
        trims = [full]
        if len(full) > 1 and not closed:
            trims.append([x for x in full if sum(1 for _ in _ups(donor_an.par, x, b)) < bf["depth"]])       # the same depth as the base set
        for bs in trims:
            if tuple(bs) in cands: continue
            try: ch = bone_set_chain(donor_an, bs, "donor")
            except Stop: continue
            cands[tuple(bs)] = dict(_set_features(donor_an, ch), part_of_longer=partof(lab_d, donor_an, ch))
    scored = []
    flip = np.array([-1.0, 1.0, 1.0])
    for key, f in cands.items():
        dpos = lambda c: float(np.linalg.norm(bf["origin"] - c["origin"] * c["f"])) + float(np.linalg.norm(bf["centre"] - c["centre"] * c["f"]))
        same = dict(f, f=np.ones(3)); other = dict(f, f=flip)
        d_same, d_other = dpos(same), dpos(other)
        sides = (bf["side"], f["side"])
        wrong_side = sides[0] and sides[1] and sides[0] != sides[1]
        # the donor set on the other side of the body would have to be mirrored: its x is flipped, and that costs a little
        mirror = bool(wrong_side)
        pos = d_other + 0.05 if mirror else d_same
        if bool(sides[0]) != bool(sides[1]): pos += 0.1          # a piece at the side against one in the middle
        shape = 0.08 * abs(bf["depth"] - f["depth"]) + 0.02 * abs(bf["n"] - f["n"])
        size = 0.15 * abs(math.log(max(bf["size"], 1e-6) / max(f["size"], 1e-6)))
        if bf["roles"] and f["roles"]: role = 0.25 * (1.0 - len(bf["roles"] & f["roles"]) / len(bf["roles"] | f["roles"]))
        else: role = 0.1
        dpid = _override_piece(donor_an, f["bones"]) if bpid else None
        hand = -0.3 if (bpid and dpid and piece_kind_side(dpid)[0] == bkind) else 0.0
        part = 0.15 if (bwhole and f["roles"] and f["part_of_longer"]) else 0.0         # only the lower part of a longer piece of the same role
        score = pos + shape + size + role + hand + part
        words = []
        if bf["roles"] and f["roles"] & bf["roles"]: words.append("the same body role (%s)" % ", ".join(sorted(f["roles"] & bf["roles"])))
        if bpid and dpid and piece_kind_side(dpid)[0] == bkind: words.append("marked by hand as the same piece (%s)" % PIECE_WORDS.get(dpid, dpid))
        words.append("the other side of the body, so it would be mirrored" if mirror else (
            ("the same side (%s)" % f["side"]) if f["side"] and f["side"] == bf["side"] else
            "in the middle of the body, like yours" if not f["side"] and not bf["side"] else
            "in the middle of the body (yours is on the %s)" % bf["side"] if not f["side"] else "on the %s (yours is in the middle)" % f["side"]))
        dy = f["centre"][1] - bf["centre"][1]
        words.append("about the same place on the body (%.2f vs %.2f of the body height from the top)" % (f["centre"][1], bf["centre"][1]) if abs(dy) <= 0.15 else
                     "%s on the body than yours (%.2f vs %.2f of the body height from the top)" % ("higher" if dy < 0 else "lower", f["centre"][1], bf["centre"][1]))
        if f["depth"] == bf["depth"]: words.append("%d bone%s deep like yours" % (f["depth"], "" if f["depth"] == 1 else "s"))
        scored.append(dict(bones=f["bones"], score=score, mirror=mirror, reason="; ".join(words)))
    scored.sort(key=lambda g: (g["score"], g["bones"]))
    out = []
    for g in scored:
        if all(len(set(g["bones"]) & set(o["bones"])) < 0.5 * min(len(g["bones"]), len(o["bones"])) for o in out): out.append(g)
        if len(out) >= n: break
    return out


def _ups(par, x, top):
    """the bones from x up to (not including) top"""
    while x != top and x >= 0:
        yield x; x = par[x]


def touching(par, bones, used):
    """bones of `used` that hang on a bone of `bones`, or the bone of `used` that `bones` hang on (a swap that touches another one), as (child, parent) or None"""
    s = set(bones)
    for b in bones:
        if par[b] not in s and par[b] in used: return (b, par[b])
    for u in used:
        if u not in s and par[u] in s: return (u, par[u])
    return None


# ---------------------------------------------------------------- vectors along a chain (matrix frame)
def rel(a, p, q):
    """vector from bone p's origin to bone q's origin, in p's frame at rest"""
    if a.par[q] == p: return cdv(a.src.m["bones"][q])
    d = a.T[q] - a.T[p]
    return a.R[p].T @ np.array([-d[0], d[1], -d[2]])


def nonempty(m, b): return len(m["bones"][b]["verts"]) > 0


def tip_vec(a, chain, j):
    """B057: bone j's frame, rest pose: from bone j's origin to the centroid of the meshes of bones j, j+1 ... (the whole rest of the part)"""
    vs = [a.V[b] for b in chain[j:] if len(a.V[b])]
    if not vs: return np.zeros(3)
    w = np.concatenate(vs).mean(0) - a.T[chain[j]]
    return a.R[chain[j]].T @ np.array([-w[0], w[1], -w[2]])


def tip_dir_world(src, chain, j, f):
    """B057: at frame f, the direction (matrix frame, the one R @ seg_vec lives in) from bone j's origin to the centroid of the meshes of bones j, j+1 ...
    of the part, as they really stand (the later bones turn on their own)"""
    vs = [vis_v(*src.fk.bone(f, b), np.array(src.m["bones"][b]["verts"], float).reshape(-1, 3)) for b in chain[j:] if nonempty(src.m, b)]
    w = np.concatenate(vs).mean(0) - src.fk.bone(f, chain[j])[1]
    return np.array([-w[0], w[1], -w[2]])


def tips_follow(an_b, bch, j, live, mode, kind):
    """B057: bone j is the last of the new part, the base has more bones with a mesh after it, and no hub hangs on it: its base direction is the base's
    tip direction in every frame (what graft() aims at)"""
    return (kind in TIP_KINDS and mode == "chain" and j == live[-1] and any(nonempty(an_b.src.m, q) for q in bch[j + 1:])
            and not any(k not in bch and k not in getattr(bch, "app", ()) for k in an_b.kids[bch[j]]))


HEAD_FLOOR_SLACK = 0.002                   # B084: a grafted head may hang this share of the body height below the base's lowest vertex (the limit run_checks uses)
AIM_WEAK = 0.01                           # B080: a blob bone whose mesh centroid is nearer its origin than this share of the mesh's own extent has no direction (the mesh sits on its joint)
AIM_WORLD = np.array([0.0, 0.0, 1.0])    # ... so it is aimed (and measured) by a fixed world direction: only how it turns with the base's motion counts


def weak_aim(verts):
    """B080: True when a bone's mesh centroid says nothing about a direction: it lies within AIM_WEAK of the mesh extent from the origin (or there is no mesh)"""
    v = np.array(verts, float).reshape(-1, 3)
    if len(v) < 2: return True
    return float(np.linalg.norm(v.mean(0))) < AIM_WEAK * float(np.linalg.norm(v.max(0) - v.min(0)))


def weak_aims(an_b, an_n, bch, live, mode, free=()):
    """B080: the live bones of a blob piece (a head) whose aim is meaningless on the base OR on the new part: both are then compared by the world
    direction AIM_WORLD turned with the bone's own motion (rest alignment kept identity), never by a centroid that is noise"""
    if mode != "blob": return frozenset()
    return frozenset(live)      # B089: every head bone keeps the donor's own rest orientation (see graft), so all are compared by their motion


def base_dir(base, an_b, bch, j, live, mode, kind, f, weak=frozenset()):
    """the direction the new bone j has to follow in frame f (the base's, in the matrix frame)"""
    if j in weak: return base.fk.bone(f, bch[j])[0] @ seg_vec(an_b, bch, j, mode, weak=True)
    if tips_follow(an_b, bch, j, live, mode, kind): return tip_dir_world(base, bch, j, f)
    return base.fk.bone(f, bch[j])[0] @ seg_vec(an_b, bch, j, mode, last=(j == live[-1] and kind in TIP_KINDS))


def seg_vec(a, chain, j, mode, last=False, weak=False):
    """direction vector (bone j's frame) used for aiming: chain mode = toward the next nonempty bone (tip centroid for the last), blob = own centroid.
    B057: last=True says bone j is the LAST bone that has a piece of the new part (a donor part with fewer bones than the base part leaves the
    base's later bones empty): the new part must then point where the WHOLE rest of the base part points, not where the base's next bone points
    (the base's wing mesh reaches along bones 4, 5 and 6; a one-bone donor wing on bone 4 aimed along bone 4's own segment sat 22 degrees off)."""
    m = a.src.m; b = chain[j]
    if weak: return a.R[b].T @ AIM_WORLD      # B080: no direction of its own (see weak_aim): rest direction = AIM_WORLD, it then turns with the bone
    if mode == "chain":
        later = [q for q in chain[j + 1:] if nonempty(m, q)]
        if later and last: return tip_vec(a, chain, j)
        if later: return rel(a, b, later[0])
    return mean_v(m["bones"][b])


def reach_len(a, chain, mode):
    m = a.src.m
    if mode == "blob":
        vs = np.concatenate([a.V[b] for b in chain if len(a.V[b])]); return float(np.linalg.norm(vs.max(0) - vs.min(0)))
    ne = [b for b in chain if nonempty(m, b)]
    return sum(float(np.linalg.norm(rel(a, ne[i], ne[i + 1]))) for i in range(len(ne) - 1)) + float(np.linalg.norm(mean_v(m["bones"][ne[-1]])))


def mesh_box(a, chain):
    """Oriented bounding box of the chain's meshes at the rest pose: the three extents, largest first (pose-independent)."""
    vs = [a.V[b] for b in list(chain) + list(getattr(chain, "app", ())) if len(a.V[b])]
    if not vs: raise Stop("a part chain %s has no mesh at all: its size cannot be measured" % chain)
    vs = np.concatenate(vs); c = vs.mean(0)
    p = (vs - c) @ np.linalg.svd(vs - c, full_matrices=False)[2].T
    return np.sort(p.max(0) - p.min(0))[::-1]


CENTRED_REACH = 0.15     # B071: a swapped piece whose base mesh centre is nearer than this fraction of its box length to its own joint is centred on the joint


def centred_base(a, chain, kind):
    """B071: only for a swapped piece (GENERIC). The length of a part is measured from its first origin to the centre of its last mesh (the reach), which
    is a length only when the part reaches out from its joint. A flat bone sitting on its own joint (Zanbamon's bone 18) has a mesh centre almost on the
    origin: its reach is a fraction of what the eye sees, and any part with a real length would come out several times as long. Such a base is measured
    by its mesh box length instead (the same for the base and the new part)."""
    if kind != GENERIC: return False
    ne = [b for b in chain if nonempty(a.src.m, b)]
    if not ne: return False
    return float(np.linalg.norm(a.cen[ne[-1]] - a.T[chain[0]])) < CENTRED_REACH * mesh_box(a, chain)[0]


def box_length_rule(an_b, an_n, chain, kind):
    """The length of a swapped part is measured by its mesh box length (for the base and the new part alike) when
    - the base part is centred on its own joint (B071, centred_base), or
    - B058: the new part's reach (first origin to centre of its last mesh) is below the band of the base's while its box length is inside it: the new part is
      a blob whose mesh centre sits near its joint (Gallantmon's shield-and-lance arm, Drimogemon's drill), so the reach says 'short' for a part that is as
      big as the one it replaces.
    - B079: the same the other way round: the reach is ABOVE the band while the box length is inside it (a base arm whose mesh box is 3 times its reach, Clockmon's
      hands: any donor arm reaches 2 times as far from the joint as the base's mesh centre does, though its box is as long as the base's).
    Both numbers are measured on the finished model, so a build whose reach is in the band keeps its number."""
    if centred_base(an_b, chain, kind): return True
    if kind == "head": return False
    ne_n = [b for b in chain if nonempty(an_n.src.m, b)]; ne_b = [b for b in chain if nonempty(an_b.src.m, b)]
    if not ne_n or not ne_b: return False
    lo, hi = LEN_BAND
    reach_b = float(np.linalg.norm(an_b.cen[ne_b[-1]] - an_b.T[chain[0]]))
    if reach_b <= 0: return False
    rr = float(np.linalg.norm(an_n.cen[ne_n[-1]] - an_n.T[chain[0]])) / reach_b
    bl = float(mesh_box(an_n, chain)[0] / mesh_box(an_b, chain)[0])
    # LEN_SLACK: the length bound lands a hair off the band edge (0.8499, 1.1501), that is still in the band
    return (rr < lo - LEN_SLACK or rr > hi + LEN_SLACK) and lo - LEN_SLACK <= bl <= hi + LEN_SLACK


def box_ratio(eb, e, use):
    """weighted geometric mean of eb/e over the axes in use: the length counts double (a limb that is the wrong length is
    seen first), width and thickness once each."""
    w = [2.0 if i == 0 else 1.0 for i in use]
    return float(math.exp(sum(wi * math.log(eb[i] / e[i]) for wi, i in zip(w, use)) / sum(w)))


def mesh_scale(base_an, bch, donor_an, dch, flat=0.08):
    """Uniform scale that makes the donor part as big as the base part it replaces, measured from the MESHES (never from
    bone pivots, which sit anywhere inside or outside the mesh): weighted geometric mean of the base-to-donor ratios of the box
    extents (length twice, width and thickness once), so length and thickness are both matched as well as one uniform scale can.
    An axis where either mesh is flat (extent under 8 percent of its longest) is left out, so a wing's paper thickness cannot rule."""
    eb = mesh_box(base_an, bch); ed = mesh_box(donor_an, dch)
    use = [i for i in range(3) if i == 0 or (eb[i] >= flat * eb[0] and ed[i] >= flat * ed[0])]
    S = box_ratio(eb, ed, use)
    mesh_scale.last_use = use
    return S, "mesh size: base box %s donor box %s (axes used %s) -> scale %.4f" % (
        "x".join("%.0f" % x for x in eb), "x".join("%.0f" % x for x in ed), ",".join(str(i) for i in use), S)


def seg_lengths(a, chain, mode):
    m = a.src.m; ne = chain
    out = []
    for j in range(len(chain)):
        out.append(float(np.linalg.norm(seg_vec(a, chain, j, mode))))
    return out


def slot_map(an_b, bch, an_d, dch, mode):
    m, n = len(bch), len(dch)
    if m == n: return [[k] for k in range(n)]
    if mode == "blob":
        slots = [[] for _ in range(m)]
        for k in range(n): slots[min(k, m - 1)].append(k)
        return slots
    lb = seg_lengths(an_b, bch, mode); ld = seg_lengths(an_d, dch, mode)
    Fb = np.concatenate([[0], np.cumsum(lb) / sum(lb)]); Fd = np.concatenate([[0], np.cumsum(ld) / sum(ld)])
    slots = [[] for _ in range(m)]
    for k in range(n):
        mid = (Fd[k] + Fd[k + 1]) / 2
        i = 0 if k == 0 else min(m - 1, max(0, int(np.searchsorted(Fb, mid, side="right")) - 1))
        slots[i].append(k)
    return slots


# ---------------------------------------------------------------- the graft
def part_limits(base_an, kind, bchs):
    """Plain-word reasons why this torso cannot take a new part here (empty list = it can)."""
    out = []
    if kind != "head":      # a head may be the root bone itself (it keeps carrying the body, the other bones keep their world pose) or reach the floor
        for ch in bchs:
            if base_an.par[ch[0]] < 0: out.append("base bone %d is a root: a part cannot start at a root" % ch[0])
    return out


def hub_fix(new, ba, k, K, FR, stats):
    """Bone k hangs on a part bone whose world orientation changed by K (new = old @ K). Keep k's world pose: offset c1' = K^T c1,
    local rotation L' = K^T L at every integer frame."""
    ob = ba.src.m["bones"][k]; bf = ba.src.fk
    c1 = [[int(round(x)) for x in (K.T @ np.array(key[:3], float))] + [key[3]] for key in ob["anim"]["ch1"]]
    ch2 = []; prev = None
    for f in FR:
        c = bf._at(bf.k2[k], f); L = K.T @ ps1(c[2], c[1], c[0])
        e, cy = euler(L); stats["min_cosy"] = min(stats["min_cosy"], cy)
        e = e * 4096 / (2 * math.pi)
        if prev is not None: e = e + np.round((prev - e) / 4096) * 4096
        prev = e; ch2.append([int(round(x)) for x in e] + [f])
    new["bones"][k]["anim"] = dict(ob["anim"], ch1=c1, ch2=ch2 + [ch2[-1][:3] + [SENT]])


def graft(new, base_an, donor_an, kind, bchs, dchs, srcid, log, scale=None, side_ids=None, with_ride=False, attach=None, free=False, place=None):
    """attach (nested swaps): {chain index: (offset, parent bone)} = where the first bone of that chain joins the bone it hangs on, in that bone's
    frame (the end of the earlier swap that made the parent bone); None = the base joint, as it is in base_an.
    B084 (heads only): free=True puts the top bones of the head (the ones hanging on a bone outside the piece) on no direction: the donor head keeps its own
    rest orientation, only follows the base's motion, as for a head that sits on its joint. place = a world vector (rest pose, y down like the model) that
    slides the whole donor head: the mesh of the top bones and the origins of the bones that hang on them (the top bones' own origins stay: the joint)."""
    bm, dm = base_an.src.m, donor_an.src.m
    mode = "blob" if kind == "head" else "chain"
    bfk = base_an.src.fk
    lim = part_limits(base_an, kind, bchs)
    if lim: raise Stop(lim[0])
    # B078: every integer frame is keyed. The base has a key at frame total_frames too, and its motion table may use that frame: then the new part
    # is keyed there as well (else it holds the frame before while the base moves on); a base whose table stops earlier keeps the keys it always had
    FR = list(range(0, bm["total_frames"] + (1 if max(table_frames(bm)) >= bm["total_frames"] else 0)))
    if len(bchs) != len(dchs): raise Stop("base has %d chains, donor %d for %s" % (len(bchs), len(dchs), kind))
    # scale from the first (left) chain, so both sides stay mirror images
    S, why = mesh_scale(base_an, bchs[0], donor_an, dchs[0])
    log.append("%s: %s" % (kind, why))
    if scale is not None:
        S = scale; log.append("  scale refined on the grafted result to %.4f" % S)
    info = dict(kind=kind, mode=mode, scale=S, donor=donor_an.src.spec, base_bones=bchs, donor_bones=dchs, slots=[], src=srcid)
    info["side_ids"] = list(side_ids) if side_ids is not None else list(range(len(bchs)))
    if attach: info["attach"] = [None if k not in attach else dict(parent=int(attach[k][1]), offset=[float(x) for x in attach[k][0]]) for k in range(len(bchs))]
    stats = {"min_cosy": 9.0}
    if free and kind != "head": raise Stop("internal: free placement is for heads")
    for side, (bch, dch) in enumerate(zip(bchs, dchs)):
        slots = slot_map(base_an, bch, donor_an, dch, mode)
        info["slots"].append(slots)
        log.append("  side %d: base bones %s  donor bones %s  slot map (donor index per base bone) %s" % (info["side_ids"][side], bch, dch, slots))
        m_ = len(bch)
        d_rest = donor_an.R
        # per slot: aiming vectors
        last_live = max((j for j in range(m_) if slots[j]), default=-1)
        bvec = [seg_vec(base_an, bch, j, mode, last=(j == last_live and kind in TIP_KINDS)) for j in range(m_)]
        # B057: the last piece of a donor part shorter than the base part follows, in every frame, where the base's whole rest of the part points (the base's
        # later bones turn on their own), unless a hub bone hangs on it (a hub keeps its world pose from the rest alignment alone)
        tip_slot = kind in TIP_KINDS and last_live >= 0 and mode == "chain" and any(nonempty(bm, q) for q in bch[last_live + 1:]) and not any(
            k not in bch and k not in getattr(bch, "app", ()) for k in base_an.kids[bch[last_live]])
        first_d = [s[0] if s else None for s in slots]
        dvec = [None] * m_
        # B057: donor chains that ride on this chain (two donor wings, one torso wing) are part of the piece the aim is taken from: the whole donor
        # wing group must point where the base wing points, not only its main chain (the second wing hangs 0.24 body heights lower)
        ride_x = [[] for _ in range(m_)]
        for rc in (getattr(dch, "ride", ()) if kind in TIP_KINDS else ()):
            k = min(range(len(dch)), key=lambda q: float(np.linalg.norm(donor_an.T[dch[q]] - donor_an.T[rc[0]])))
            ride_x[next(j for j in range(m_) if k in slots[j])] += group_bones(rc)
        for j in range(m_):
            if not slots[j]: continue
            d0 = dch[slots[j][0]]
            if mode == "chain":
                # B080: the base aims at its next bone WITH A MESH (seg_vec), so the donor must too: an empty donor bone (the end joint of an arm) is no aim
                # (m437bast's arms, grafted onto themselves, sat a constant 1.7 deg off: the base's bone 2 aimed at its own mesh, the donor's at the empty bone 3)
                nxt = next((k for q in range(j + 1, m_) for k in slots[q] if nonempty(dm, dch[k])), None)
                if nxt is not None: dvec[j] = rel(donor_an, d0, dch[nxt])
                else:
                    vs = merged_verts(donor_an, dch, slots[j], scale=1.0, extra=ride_x[j])[0]
                    dvec[j] = vs.mean(0) if len(vs) else np.zeros(3)
            else:
                vs = merged_verts(donor_an, dch, slots[j], scale=1.0)[0]
                dvec[j] = vs.mean(0) if len(vs) else np.zeros(3)
                # B080: a head bone whose mesh sits on its joint (base or donor) has no direction: the donor keeps its own rest orientation (Q0 = identity)
                # and only follows the base's motion
                # B089: this holds for EVERY head bone, not only the weak ones. A centroid direction (joint to mesh centre) is not the face: WarGreymon's
                # head mesh sits on top of its joint, SkullGreymon's in front of it, so turning one onto the other swung the face 44 deg up and the jaw 103 deg
                bvec[j] = seg_vec(base_an, bch, j, mode, weak=True); dvec[j] = d_rest[d0].T @ AIM_WORLD
        Rb_rest = base_an.R
        p0 = base_an.par[bch[0]]
        # B080: a piece is a TREE of bones (a head: horn pairs on the head bone, every bone on one bone), not always one line. pidx[j] = the index in bch
        # of bone j's real parent (-1: the parent is a bone outside the piece, which stays); a bone whose parent is not listed (not a tree) hangs on the bone before it
        pidx = []
        for j in range(m_):
            q = base_an.par[bch[j]]
            pidx.append(list(bch).index(q) if q in bch else (-1 if j == 0 or kind == "head" else j - 1))
        def live_parent(j):
            """index of the nearest bone above j (in the base tree) whose slot holds donor bones, None when there is none"""
            q = pidx[j]
            while q >= 0 and not slots[q]: q = pidx[q]
            return q if q >= 0 else None
        # pass A: the aimed world rotation of every slot at every frame (independent of the euler gauge below).
        # Rw = (the base world change since rest) applied to the donor segment, aligned ONCE at rest with Q0:
        # Rw = Rg Rrest^T Q0 Rd_rest, so the donor segment points exactly where the base segment points, the roll is the
        # base roll, and the motion is as smooth as the base (an arc recomputed per frame flips when the two rest
        # directions are nearly opposite: a 114 deg jump in one frame was measured on a tail that way).
        Q0 = [None] * m_
        for j in range(m_):
            if not slots[j]: continue
            d0 = dch[slots[j][0]]; gd10 = Rb_rest[bch[j]] @ bvec[j]
            ok = np.linalg.norm(gd10) > 1e-6 and np.linalg.norm(dvec[j]) > 1e-6
            Q0[j] = arc(d_rest[d0] @ dvec[j], gd10) if ok else np.eye(3)
        Rpar = []; Rfull = [[] for _ in range(m_)]; Rout = {j: [] for j in range(m_) if pidx[j] < 0}
        for f in FR:
            Rg, _ = bfk.pose(f)
            Rpar.append(Rg[p0] if p0 >= 0 else np.eye(3)); Rnow = [None] * m_
            for j in range(m_):
                Rwprev = (Rg[base_an.par[bch[j]]] if base_an.par[bch[j]] >= 0 else np.eye(3)) if pidx[j] < 0 else Rnow[pidx[j]]
                if pidx[j] < 0: Rout[j].append(Rwprev)
                if not slots[j]: Rw = Rwprev
                else:
                    d0 = dch[slots[j][0]]
                    Rw = Rg[bch[j]] @ Rb_rest[bch[j]].T @ Q0[j] @ d_rest[d0]
                    if tip_slot and j == last_live: Rw = arc(Rg[bch[j]] @ bvec[j], tip_dir_world(base_an.src, bch, j, f)) @ Rw
                    if ROLL_ARC:     # the first method (m990fus1): shortest arc recomputed every frame; kept to reproduce m990fus1
                        gd = Rg[bch[j]] @ bvec[j]; gd10 = Rb_rest[bch[j]] @ bvec[j]
                        Qg = arc(gd10, gd); Sg = Rg[bch[j]] @ (Qg @ Rb_rest[bch[j]]).T
                        Rw = rot_axis(unit(gd), twist_angle(Sg, unit(gd))) @ arc(d_rest[d0] @ dvec[j], gd) @ d_rest[d0]
                Rfull[j].append(Rw); Rnow[j] = Rw
        # pass B: local euler keys. The engine stores ZYX euler angles, which are ill-conditioned near pitch +-90 deg
        # (consecutive keys swing wildly, so the render interpolation between them is wrong). A donor part that is
        # re-aimed carries a constant offset to the base's motion, which can put the keys right at that pole. The bone
        # frame is therefore pre-rotated by P (one of the 24 cube rotations; vertices and child offsets are rotated by
        # the same P so nothing moves): P = identity unless the keys come within cos(pitch) 0.3 of the pole.
        locals_ = [[] for _ in range(m_)]; Ps = [None] * m_
        for j in range(m_):
            Peff = np.eye(3) if pidx[j] < 0 else Ps[pidx[j]]
            if not slots[j]:
                Ps[j] = Peff; locals_[j] = [[0, 0, 0, f] for f in FR]; continue
            par_list = Rout[j] if pidx[j] < 0 else Rfull[pidx[j]]
            Ls = [Peff.T @ (par_list[fi].T @ Rfull[j][fi]) for fi in range(len(FR))]
            Larr = np.array(Ls)
            def score(P): return math.sqrt(max(0.0, 1 - float(np.max((Larr @ P)[:, 2, 0] ** 2))))
            P = np.eye(3); sc = score(P)
            if sc < 0.3:
                samples = [Ls[fi].T for fi in sorted(set([base_an.rf] + list(range(0, len(FR), max(1, len(FR) // 40))))) if fi < len(Ls)]
                for Pc in CUBE + samples:
                    s2 = score(Pc)
                    if s2 > sc + 1e-9: P, sc = Pc, s2
                rng = np.random.RandomState(1)
                for it in range(400):          # hill-climb: small random turns of the gauge, keep what raises the worst cos(pitch)
                    sg = 0.5 * (1 - it / 400.0) + 0.02
                    ax = rng.randn(3); Pc = P @ rot_axis(unit(ax), rng.randn() * sg); s2 = score(Pc)
                    if s2 > sc + 1e-9: P, sc = Pc, s2
            Ps[j] = P; stats["min_cosy"] = min(stats["min_cosy"], sc); prev = None
            for fi, f in enumerate(FR):
                e, cy = euler(Ls[fi] @ P)
                e = e * 4096 / (2 * math.pi)
                if prev is not None: e = e + np.round((prev - e) / 4096) * 4096
                prev = e
                locals_[j].append([int(round(x)) for x in e] + [f])
            info.setdefault("gauge", []).append(dict(side=side, bone=bch[j], P=P.round(4).tolist(), min_cos_pitch=sc))
        # donor bones that hang on this chain and travel with it ride in the slot of the chain bone they hang on
        dapp = list(getattr(dch, "app", ())); owner = {}
        for b in dapp:
            x = b
            while x >= 0 and x not in dch: x = donor_an.par[x]
            owner[b] = list(dch).index(x) if x >= 0 else None
        extra = [[b for b in dapp if owner.get(b) in slots[j]] for j in range(m_)]
        if dapp: log.append("  side %d: donor bones %s travel with the piece (fingers, weapon)" % (info["side_ids"][side], dapp))
        # further donor chains of the same piece that have no base chain to go on (two donor wings, one torso wing) RIDE: each goes, with its
        # own rest placement (so the spacing between the wings is the donor's, scaled), into the slot of the donor bone nearest its first bone, so it
        # follows the torso wing's motion. They come after the main vertices of the bone (main_verts says how many are the main chain's).
        main_n = [sum(len(donor_an.src.m["bones"][b]["verts"]) for b in [dch[k] for k in slots[j]] + extra[j]) if slots[j] else 0 for j in range(m_)]
        if with_ride and getattr(dch, "ride", ()):
            for rc in dch.ride:
                k = min(range(len(dch)), key=lambda q: float(np.linalg.norm(donor_an.T[dch[q]] - donor_an.T[rc[0]])))
                j = next(j for j in range(m_) if k in slots[j])
                rb = group_bones(rc); extra[j] = extra[j] + rb
                info.setdefault("ride", []).append(dict(side=side, host=bch[j], bones=rb, chain=list(rc)))
                log.append("  side %d: donor chain %s rides on bone %d (it follows the base's piece; its spacing is the donor's, scaled)" % (info["side_ids"][side], list(rc), bch[j]))
        info.setdefault("main_verts", []).append({bch[j]: main_n[j] for j in range(m_)})
        # build the bones
        slide = {}      # B084: piece bone index -> the slide of the whole donor head in that bone's frame (the bones that hang on a slid bone move with it)
        for j in range(m_):
            gb = bm["bones"][bch[j]]
            if slots[j]:
                vs, fcs, nrm = merged_verts(donor_an, dch, slots[j], scale=S, with_faces=True, P=Ps[j], extra=extra[j])
                last_ne = live_parent(j)
                if free and pidx[j] < 0:
                    info.setdefault("free", []).append(bch[j])
                    if place is not None and len(vs):
                        Rrest = Rfull[j][base_an.rf] @ Ps[j]            # the bone's rest rotation in the new model (the world is x, z mirrored: vis_v)
                        d_ = np.round(Rrest.T @ (np.array([-1.0, 1.0, -1.0]) * np.array(place, float))).astype(int); slide[j] = d_
                        vs = [[a_ + b_ for a_, b_ in zip(row, d_.tolist())] for row in vs]
                if j == 0 or last_ne is None:
                    c1 = copy.deepcopy(gb["anim"]["ch1"])
                    if j == 0 and attach and side in attach:
                        c1l = [int(round(x)) for x in attach[side][0]]; c1 = [c1l + [0], c1l + [SENT]]
                else:
                    d_prev = dch[slots[last_ne][0]]; d_cur = dch[slots[j][0]]
                    c1v = Ps[last_ne].T @ (rel(donor_an, d_prev, d_cur) * S) + slide.get(last_ne, 0)
                    c1l = [int(round(x)) for x in c1v]; c1 = [c1l + [0], c1l + [SENT]]
            else:
                vs, fcs, nrm = [], [], []
                c1z = [0, 0, 0]; c1 = [c1z + [0], c1z + [SENT]]
                if j == 0: raise Stop("internal: first slot empty")
            nb = {"parent_slot": gb["parent_slot"], "verts": vs, "faces": fcs, "normals": nrm,
                  "anim_bin": gb["anim_bin"], "mesh_bin": gb["mesh_bin"]}
            ch2 = locals_[j] + [locals_[j][-1][:3] + [SENT]]
            nb["anim"] = {"ch1": c1, "ch2": ch2, "ch3": [[4096, 4096, 4096, 0], [4096, 4096, 4096, SENT]]}
            nb["_src"] = srcid
            new["bones"][bch[j]] = nb
        # the base's own travelling bones lose their mesh (the donor piece brings its own)
        bapp = set(getattr(bch, "app", ()))
        for b in bapp:
            nb0 = new["bones"][b]; nb0["verts"] = []; nb0["faces"] = []; nb0["normals"] = []
        # hub: bones that hang on the piece but stay (another limb, the trunk). Their parent bone now has another world orientation
        # (K, constant over the animation), so their rest offset and every rotation key are turned by K^T and they keep their
        # world pose exactly.
        for j in range(m_):
            for k in base_an.kids[bch[j]]:
                if k in bch or k in bapp: continue
                if not slots[j]: raise Stop("bone %d hangs on bone %d, whose place the donor piece leaves empty: not supported" % (k, bch[j]))
                K = Rb_rest[bch[j]].T @ Q0[j] @ d_rest[dch[slots[j][0]]] @ Ps[j]
                hub_fix(new, base_an, k, K, FR, stats)
                info.setdefault("hub", []).append(dict(side=side, bone=k, parent=bch[j]))
    log.append("  lowest cos(pitch) over all keyed local rotations: %.3f" % stats["min_cosy"])
    return info


def settle_on_floor(new, ba, log, leg_bones):
    """After a legs swap the new legs end at a different height than the base's, so the feet float or sink. Move the whole
    body (every root bone's ch1 translation key, i.e. every frame) so the idle-frame lowest vertex OF THE LEGS equals the
    base legs' (the feet stay where the base's feet were; a hanging arm or wing must not lift or sink the body).
    leg_bones = the base leg chains' bones; their subtrees are the legs and feet.
    Returns the shift applied (y units, y points down: negative = body raised)."""
    s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
    own = sorted(set(b for c in leg_bones for b in ba.subtree(c)))
    def low(an): return max(float(an.V[b][:, 1].max()) for b in own if len(an.V[b]))
    d = low(na) - low(ba)
    if abs(d) < 1e-9: return 0.0
    for i, b in enumerate(new["bones"]):
        if b["parent_slot"] - 1 < 0:
            b["anim"]["ch1"] = [[k[0], int(round(k[1] - d)), k[2], k[3]] for k in b["anim"]["ch1"]]
    log.append("legs swapped: idle lowest leg vertex was %.1f vs base %.1f; body moved %.1f units (%.4f body heights) on every frame" % (low(na), low(ba), -d, -d / ba.H))
    return -d


def head_lens(an_b, an_n, ch):
    """the two numbers a head's size is read by, new / base: its mesh box length (the longest extent of its box: what the eye sees) and its bbox
    diagonal (the "part length" line of the check)"""
    ne = [b for b in ch if nonempty(an_n.src.m, b)]; nb_ = [b for b in ch if nonempty(an_b.src.m, b)]
    return float(mesh_box(an_n, ch)[0] / mesh_box(an_b, ch)[0]), blob_diagonal(an_n, ne) / blob_diagonal(an_b, nb_)


def head_band_factor(bl, dg, m):
    """JOB 2 (2026-11-26): the factor on a head's scale that puts it inside LEN_BAND, the same band as a limb. bl = box length new/base, dg = diagonal new/base,
    m = largest box dimension new/base. Both numbers go into the band when one factor can do it; when they cannot, the box length (what the eye sees) wins;
    the largest dimension never goes above the band. Returns (factor, plain note)."""
    lo, hi = LEN_BAND
    if lo - LEN_SLACK <= bl <= hi + LEN_SLACK and lo - LEN_SLACK <= dg <= hi + LEN_SLACK and m <= hi + LEN_SLACK: return 1.0, ""
    low = max(lo / bl, lo / dg); high = min(hi / bl, hi / dg); note = ""
    if low <= high: f = min(max(1.0, low), high)
    else: f = min(max(1.0, lo / bl), hi / bl); note = " (the diagonal %.3f stays out of the band: the box length decides)" % (dg * f)
    if m * f > hi: f = hi / m; note += " (largest box dimension capped at %.2f x base)" % hi
    return f, note


def head_floor(new, ba, da, bch, dch, sid, inf, na, side_ids, attach):
    """B084: a donor head placed by its own bone origin can hang below the base's lowest point (a root head's origin is no neck, the donor head can be
    taller than the base head). Then the head is put where the base head was, measured from the base head's mesh: it keeps its own orientation, sits
    on the base head's box centre and is lifted until it reaches no lower than the base head did. `inf` / `na` = the plain graft as it stands in `new`.
    Returns (inf, na, plain note or None). Also used after the user's size (JOB 2: a size on a placed head lost the placement and the head hung 1.4 body heights low)."""
    kind = "head"
    own = sorted(set(b for c in bch for x in c for b in ba.subtree(x)))
    floor_b = max(float(v[:, 1].max()) for v in ba.V if len(v))
    hung = max(float(na.V[b][:, 1].max()) for b in own if len(na.V[b])) - floor_b
    if hung <= HEAD_FLOOR_SLACK * ba.H: return inf, na, None
    inf = graft(new, ba, da, kind, bch, dch, sid, [], scale=inf["scale"], side_ids=side_ids, attach=attach, free=True)
    s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
    def head_box(an_): v = np.concatenate([an_.V[b] for c in bch for b in c if len(an_.V[b])]); return v.min(0), v.max(0)
    (lb_, hb_), (ln_, hn_) = head_box(ba), head_box(na)
    w = (lb_ + hb_) / 2 - (ln_ + hn_) / 2; w[1] -= max(0.0, hn_[1] + w[1] - hb_[1])
    inf = graft(new, ba, da, kind, bch, dch, sid, [], scale=inf["scale"], side_ids=side_ids, attach=attach, free=True, place=w)
    s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
    return inf, na, "  head hung %.4f H below the base's lowest point: put on the base head's box centre with its own orientation, lifted %.0f units (slid by %s units); now %.4f H" % (
        hung / ba.H, -min(0.0, w[1]), w.round(0).tolist(), (max(float(na.V[b][:, 1].max()) for b in own if len(na.V[b])) - floor_b) / ba.H)


def refined_graft(new, ba, da, kind, bch, dch, sid, tol=0.01, rounds=4, side_ids=None, attach=None):
    """graft(), then measure the part as it really sits on the new model (the grafted bones are re-aimed along the base's
    directions, so its box is not simply scale x the donor's) and correct the scale until its mesh box matches the base part's."""
    eb = mesh_box(ba, bch[0]); S = None
    for it in range(rounds):
        lg = []; inf = graft(new, ba, da, kind, bch, dch, sid, lg, scale=S, side_ids=side_ids, attach=attach)
        use = mesh_scale.last_use
        s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
        en = mesh_box(na, bch[0])
        r = box_ratio(eb, en, use)
        lg.append("  grafted box %s vs base box %s: ratio %.4f after %d graft(s)" % ("x".join("%.0f" % x for x in en), "x".join("%.0f" % x for x in eb), 1 / r, it + 1))
        if abs(r - 1) < tol: break
        S = inf["scale"] * r
    if kind == "head":
        floor_head = lambda inf_, na_: head_floor(new, ba, da, bch, dch, sid, inf_, na_, side_ids, attach)
        inf, na, floor_note = floor_head(inf, na)
        # JOB 2: the head ends inside the limbs' length band, measured on the finished head (a donor head that is thin and long on a fat base was scaled by the width and
        # the thickness: 3.57 x, 2.6 body heights tall). The placement above changes the box (a free head keeps its own orientation), so each step measures again.
        ch0 = bch[0]; S0 = inf["scale"]; first = None
        for it in range(4):
            bl, dg = head_lens(ba, na, ch0); f, note = head_band_factor(bl, dg, float(max(mesh_box(na, ch0)) / max(eb)))
            if f == 1.0: break
            if first is None: first = (bl, dg, note)
            inf = graft(new, ba, da, kind, bch, dch, sid, [], scale=inf["scale"] * f, side_ids=side_ids, attach=attach)
            s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
            inf, na, floor_note = floor_head(inf, na)
        if first is not None:
            bl2, dg2 = head_lens(ba, na, ch0)
            lg.append("  head length out of band (box length %.3f, diagonal %.3f of base): scale %.4f -> %.4f%s; now box length %.3f, diagonal %.3f" % (first[0], first[1], S0, inf["scale"], first[2], bl2, dg2))
        if floor_note: lg.append(floor_note)
    if kind != "head":
        # The weighted mean above may trade length for width/thickness (a long thin donor on a short fat base keeps its
        # thickness and ends 70 percent too long). Length is what is seen first, so bound it: BOTH the mesh box length
        # and the reach (first origin to tip centre, the number run_checks prints) must stay in LEN_BAND of the base's.
        ch0 = bch[0]; ne = [b for b in ch0 if nonempty(ba.src.m, b)]
        reach_b = float(np.linalg.norm(ba.cen[ne[-1]] - ba.T[ch0[0]])); centred = centred_base(ba, ch0, kind)     # centred: the box length is the length (B071)
        def lens(na_):
            nn = [b for b in ch0 if nonempty(na_.src.m, b)]
            bx = mesh_box(na_, ch0)[0] / eb[0]
            return bx, (bx if centred else float(np.linalg.norm(na_.cen[nn[-1]] - na_.T[ch0[0]])) / reach_b)
        bl, rr = lens(na); lo, hi = LEN_BAND
        S0 = inf["scale"]; f = 1.0; notes = []
        if not (lo <= bl <= hi and lo <= rr <= hi):
            low = max(lo / bl, lo / rr); high = min(hi / bl, hi / rr)      # factors on S that bring both lengths into the band
            if low <= high: f = min(max(1.0, low), high)
            else:
                # the box is what the eye sees: the box wins, the reach is left as it is
                if kind == GENERIC and reach_b >= 0.03 * ba.H and rr > bl:      # rr < bl: the NEW part is the blob (B058), the box decides
                    # a swapped piece: the base box can be far longer than the reach (a hand holding a big prop): the length the eye reads
                    # is the one from the joint to the tip, so the reach decides and the box length is left as it is
                    f = 1.0 / rr
                    notes.append(" (box length left at %.3f of base because the base box and its reach differ a lot (a prop in the hand?); reach decides)" % (bl * f))
                else:
                    f = min(max(1.0, lo / bl), hi / bl)
                    notes.append(" (reach left at %.3f of base because the donor part's box-to-reach proportion differs; box length decides)" % (rr * f))
        m = max(en) / max(eb)                                              # largest box dimension, grafted / base
        if m * f > hi:
            notes.append(" (largest box dimension capped at %.2f x base: factor %.4f -> %.4f)" % (hi, f, hi / m)); f = hi / m
        if abs(f - 1.0) > 1e-9:
            lg.append("  length out of band (box length %.3f, reach %.3f of base): scale %.4f -> %.4f%s" % (bl, rr, S0, S0 * f, "".join(notes)))
            lg2 = []; inf = graft(new, ba, da, kind, bch, dch, sid, lg2, scale=S0 * f, side_ids=side_ids, attach=attach)
            s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
            en = mesh_box(na, ch0); bl, rr = lens(na)
            lg.append("  after length bound: box %s vs base box %s; box length ratio %.3f, reach ratio %.3f" % (
                "x".join("%.0f" % x for x in en), "x".join("%.0f" % x for x in eb), bl, rr))
    return inf, lg


def sides_alike(an_b, bchs, an_d, dchs):
    """B077: the two sides of a pair can share ONE scale only when they are mirror images: the donor's two box lengths stand to each other as the base's
    two do (then one scale puts both donor sides on their base sides). LEN_SLACK is the tolerance."""
    lb = [float(mesh_box(an_b, c)[0]) for c in bchs]; ld = [float(mesh_box(an_d, c)[0]) for c in dchs]
    return abs((ld[0] / ld[1]) / (lb[0] / lb[1]) - 1.0) <= LEN_SLACK


def bases_alike(an_b, works):
    """B077: the two single-side ops of one kind are evened to one box length only when the base's two sides have the same box length (mirror images)"""
    lb = [float(mesh_box(an_b, w["bch"][0])[0]) for w in works]
    return abs(lb[0] / lb[1] - 1.0) <= LEN_SLACK


def even_pair(new, ba, works, log, tol=0.01, rounds=3):
    """The two single-side ops of one kind (left and right, maybe two donors): regraft until both sides have the same mesh box length
    (the mean of the two). Each side was already scaled to the torso's own piece on its side; this removes what is left."""
    for it in range(rounds):
        s = Src(); s.m = new; s.fk = FK(new); s.spec = s.id = new.get("folder", "new"); na = analyse(s, units=False)
        L = [mesh_box(na, w["bch"][0])[0] for w in works]; Lt = sum(L) / len(L)
        if all(abs(l / Lt - 1) <= tol for l in L): break
        for w, l in zip(works, L):
            if abs(l / Lt - 1) <= tol: continue
            old = w["inf"]; S = old["scale"] * Lt / l
            inf = graft(new, ba, w["da"], w["kind"], w["bch"], w["dch"], w["sid"], [], scale=S, side_ids=old["side_ids"])
            for k in ("donor_path", "side", "donor_side", "mirrored", "rank"):
                if k in old: inf[k] = old[k]
            old.clear(); old.update(inf)
            log.append("  %s side %d evened: scale %.4f -> %.4f (box length %.0f -> target %.0f)" % (w["kind"], old["side_ids"][0], S / (Lt / l), S, l, Lt))


def merged_verts(da, dch, ds, scale, with_faces=False, P=None, extra=()):
    """vertices of donor bones dch[k] (k in ds) in the frame of the first one, scaled; faces and normals concatenated.
    P (3x3 gauge rotation): the bone frame is pre-rotated by P, so vertices and normals are v @ P (= P^T v)."""
    dm = da.src.m; d0 = dch[ds[0]]
    verts = []; faces = []; nrm = []
    gauge = P is not None and not np.allclose(P, np.eye(3))
    for idx, bi in enumerate([dch[k] for k in ds] + list(extra)):
        b = dm["bones"][bi]
        v = np.array(b["verts"], float).reshape(-1, 3)
        nn0 = np.array(b["normals"], float).reshape(-1, 3) if len(b.get("normals", [])) else np.zeros((0, 3))
        if idx == 0: vv = v; nn = nn0
        else:
            Rk, R0 = da.R[bi], da.R[d0]
            dT = da.T[bi] - da.T[d0]
            vv = (v @ Rk.T) @ R0 + (R0.T @ np.array([-dT[0], dT[1], -dT[2]]))
            nn = (nn0 @ Rk.T) @ R0
        if gauge: vv = vv @ P; nn = nn @ P
        off = len(verts)
        verts += [[int(round(c * scale)) for c in row] for row in vv]
        if with_faces:
            for fc in b["faces"]: faces.append([fc[0] + off, fc[1] + off, fc[2] + off] + list(fc[3:]))
            nrm += [[int(round(c)) for c in row] for row in nn] if (idx > 0 or gauge) else copy.deepcopy(b.get("normals", []))
    if not with_faces: return np.array(verts, float).reshape(-1, 3), None, None
    return verts, faces, nrm


# ---------------------------------------------------------------- texture sheet
def uv_pixels(face, scale):
    return [face[3 + 2 * i] * scale for i in range(3)], [face[4 + 2 * i] * scale for i in range(3)]


def pack(blocks):
    """blocks: list of (w,h). returns N, [(x,y)]"""
    order = sorted(range(len(blocks)), key=lambda i: -blocks[i][1])
    N = 256
    while N <= 4096:
        pos = [None] * len(blocks); x = y = rowh = 0; ok = True
        for i in order:
            w, h = blocks[i]
            if w > N or h > N: ok = False; break
            if x + w > N: x = 0; y += rowh; rowh = 0
            if y + h > N: ok = False; break
            pos[i] = (x, y); x += w; rowh = max(rowh, h)
        if ok: return N, pos
        N *= 2
    raise Stop("texture blocks do not fit 4096")


def finish_texture(new, sources):
    """sources: srcid -> Src (texture owner). Remap all faces' UVs into one packed sheet. Returns (image, info)."""
    boxes = {}
    for b in new["bones"]:
        sid = b.get("_src", "base"); W = sources[sid].tex.size[0]; sc = W / 256.0
        for fc in b["faces"]:
            us, vs = uv_pixels(fc, sc)
            bx = boxes.setdefault(sid, [1e9, 1e9, -1e9, -1e9])
            bx[0] = min(bx[0], min(us)); bx[1] = min(bx[1], min(vs)); bx[2] = max(bx[2], max(us)); bx[3] = max(bx[3], max(vs))
    ids = list(boxes)
    rects = {}
    for sid in ids:
        W, H = sources[sid].tex.size; x0, y0, x1, y1 = boxes[sid]
        rects[sid] = (max(0, int(math.floor(x0)) - 1), max(0, int(math.floor(y0)) - 1), min(W, int(math.floor(x1)) + 2), min(H, int(math.floor(y1)) + 2))
    N, pos = pack([(rects[s][2] - rects[s][0], rects[s][3] - rects[s][1]) for s in ids])
    sheet = Image.new("RGBA", (N, N), (0, 0, 0, 0)); place = {}
    for sid, p in zip(ids, pos):
        r = rects[sid]; sheet.paste(sources[sid].tex.crop(r), p); place[sid] = (r, p)
    def fmt(x):
        x = round(x, 4); return int(x) if x == int(x) else x
    for b in new["bones"]:
        sid = b.pop("_src", "base")
        if sid not in place: continue
        (x0, y0, x1, y1), (px, py) = place[sid]; sc = sources[sid].tex.size[0] / 256.0
        for fc in b["faces"]:
            for i in range(3):
                u = (fc[3 + 2 * i] * sc - x0 + px) * 256.0 / N; v = (fc[4 + 2 * i] * sc - y0 + py) * 256.0 / N
                fc[3 + 2 * i] = fmt(u); fc[4 + 2 * i] = fmt(v)
    return sheet, dict(sheet=N, blocks={sid: dict(source_rect=list(place[sid][0]), at=list(place[sid][1])) for sid in ids})


def enlarge(img, size):
    """img (RGBA) at `size`, bicubic on premultiplied colour (no dark fringe where the sheet is transparent)"""
    return img if img.size == size else img.convert("RGBa").resize(size, Image.BICUBIC).convert("RGBA")


def finish_texture_hd(sources, tinfo):
    """The HD sheet of a build: every block of finish_texture's sheet (tinfo) cut from the source's HD sheet (HD_SCALE x its low-res one) and put at the same
    place, every number times HD_SCALE, so the faces' UVs fit it unchanged. A source with no HD file is its low-res sheet enlarged. None when no source has an HD file."""
    hds = {}
    for sid in tinfo["blocks"]:
        s = sources[sid]; size = (s.tex.size[0] * HD_SCALE, s.tex.size[1] * HD_SCALE)
        hds[sid] = enlarge(Image.open(s.hd_path).convert("RGBA"), size) if getattr(s, "hd_path", None) else None
    if not any(h is not None for h in hds.values()): return None
    N = tinfo["sheet"] * HD_SCALE
    sheet = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    for sid, blk in tinfo["blocks"].items():
        s = sources[sid]; hd = hds[sid]
        if hd is None: hd = enlarge(s.tex, (s.tex.size[0] * HD_SCALE, s.tex.size[1] * HD_SCALE))
        x0, y0, x1, y1 = [v * HD_SCALE for v in blk["source_rect"]]
        sheet.paste(hd.crop((x0, y0, x1, y1)), (blk["at"][0] * HD_SCALE, blk["at"][1] * HD_SCALE))
    return sheet


def install_hd(model_id, sheet):
    """put the HD sheet of a game model id in the HD pack (assets-hd/battle/textures/<id>.png) and list it in the pack's manifest.json (the game asks for
    an HD file only when the list has it); sheet None = remove both. The manifest is read and written whole and replaced in one step."""
    path = HDDIR + "/battle/textures/%s.png" % model_id; mp = HDDIR + "/manifest.json"; rel = "battle/textures/%s.png" % model_id
    if sheet is not None:
        os.makedirs(os.path.dirname(path), exist_ok=True); sheet.save(path)
    elif os.path.exists(path): os.remove(path)
    if not os.path.exists(mp): return
    man = json.load(open(mp)); rows = [r for r in man.get("assets", []) if r.get("path") != rel]
    if sheet is not None:
        rows.append(dict(path=rel, sourceSize=[sheet.size[0] // HD_SCALE, sheet.size[1] // HD_SCALE], scale=HD_SCALE, processing=dict(assetClass="built-fusion", method="packed from the parts' HD sheets"), backend="fuse.py", alphaMode="binary"))
    if len(rows) == len(man.get("assets", [])) and sheet is None: return
    man["assets"] = rows
    tmp = mp + ".tmp-%d" % os.getpid(); json.dump(man, open(tmp, "w"), indent=2); os.replace(tmp, mp)


# ---------------------------------------------------------------- checks
HALF_OFF_DEG = 2.0       # B086: a half frame is measured only where the base's own pose at that frame is within this many degrees of the shortest turn between its two integer frames


def half_on_path(fk, bones, f):
    """B086: True when every bone of `bones` (with its parents) stands at half frame f+0.5 on the shortest turn between its integer frames f and f+1.
    The base's key ramps go the long way round where a key pair wraps (an angle key jumps by almost a full turn: a spin inside one frame, measured 340 deg
    on m013mame) or where one frame is a hard cut (117 deg on m031pata): the base's own half-frame pose is then no motion any build is meant to follow,
    and a part that moves smoothly from frame f to f+1 shows a spike of up to 180 deg against it. Those half frames are not measured (they are counted)."""
    todo = set(bones)
    for b in list(todo):
        while fk.par[b] >= 0: b = fk.par[b]; todo.add(b)
    for b in todo:
        Ra, Rb = fk.bone(f, b)[0], fk.bone(f + 1, b)[0]; M = Ra.T @ Rb
        ang = math.acos(max(-1.0, min(1.0, (float(np.trace(M)) - 1) / 2))); v = np.array([M[2, 1] - M[1, 2], M[0, 2] - M[2, 0], M[1, 0] - M[0, 1]])
        mid = Ra if ang < 1e-9 or float(np.linalg.norm(v)) < 1e-9 else Ra @ rot_axis(v / float(np.linalg.norm(v)), ang / 2)
        if stp(fk.bone(f + 0.5, b)[0], mid) > HALF_OFF_DEG: return False
    return True


def stp(R1, R2): return math.degrees(math.acos(max(-1, min(1, (np.trace(R1.T @ R2) - 1) / 2))))      # turn between two rotations, degrees


def attach_gap(new, b, att, frames):
    """a nested swap's joint gap: how far the first bone's origin is from where the swap it hangs on ends (parent bone origin + the stored joint offset
    turned by the parent's frame), worst over the frames. Units. (Not the distance to the BASE's joint: this joint moved to the end of the earlier swap.)"""
    off = np.array(att["offset"], float); worst = 0.0
    for f in frames:
        Rp, Tp = new.fk.bone(f, att["parent"]); T = new.fk.bone(f, b)[1]; r = Rp @ off
        worst = max(worst, float(np.linalg.norm(T - np.array([Tp[0] - r[0], Tp[1] + r[1], Tp[2] - r[2]]))))
    return worst


def blob_diagonal(an, bones):
    """length of a blob part (a head): the diagonal of the box around the meshes of its bones with a mesh; 0 when none has one"""
    vs = [an.V[b] for b in bones if len(an.V[b])]
    if not vs: return 0.0
    v = np.concatenate(vs); return float(np.linalg.norm(v.max(0) - v.min(0)))


def piece_row(new, an_n, base, an_b, info, op, k, H, tf, gap=None, follow=None):
    """numbers of one op side, as run_checks prints them: joint gap (units), new/base length, worst follow error (deg, table frames), side check.
    gap and follow can be given when the caller has measured them already (the same numbers)"""
    ids = op.get("side_ids", list(range(len(op["base_bones"])))); bch = op["base_bones"][k]
    live = [j for j in range(len(bch)) if op["slots"][k][j]]
    sh = np.array([0.0, float(info.get("body_shift_y", 0.0)), 0.0])
    att = (op.get("attach") or [None] * (k + 1))[k]
    if gap is None and att: gap = attach_gap(new, bch[0], att, tf)
    if gap is None: gap = max(float(np.linalg.norm(new.fk.bone(f, bch[0])[1] - base.fk.bone(f, bch[0])[1] - sh)) for f in tf)
    ne = [b for b in bch if nonempty(new.m, b)]; nb_ = [b for b in bch if nonempty(base.m, b)]
    if op["mode"] == "chain":
        ln = float(np.linalg.norm(an_n.cen[ne[-1]] - an_n.T[bch[0]])); lb = float(np.linalg.norm(an_b.cen[nb_[-1]] - an_b.T[bch[0]]))
    else: ln, lb = blob_diagonal(an_n, ne), blob_diagonal(an_b, nb_)
    if op["mode"] == "chain" and box_length_rule(an_b, an_n, bch, op["kind"]): ln, lb = float(mesh_box(an_n, bch)[0]), float(mesh_box(an_b, bch)[0])
    fol = follow
    if fol is None:
        fol = 0.0; weak = weak_aims(an_b, an_n, bch, live, op["mode"], op.get("free", ()))
        for f in tf:
            for j in live: fol = max(fol, angdeg(new.fk.bone(f, bch[j])[0] @ seg_vec(an_n, bch, j, op["mode"], last=(j == live[-1] and op["kind"] in TIP_KINDS), weak=j in weak), base_dir(base, an_b, bch, j, live, op["mode"], op["kind"], f, weak)))
    want = "left" if ids[k] == 0 else "right"
    ok = side_of_chain(an_n, bch) == want if op["kind"] in PAIRED else True
    if op["kind"] == GENERIC:      # a swapped piece sits on the side of the body where the base set was (mirrored or not)
        bs = op.get("base_set") or group_bones(bch); ok = side_of_bones(an_n, bs) == side_of_bones(an_b, bs)
    return dict(kind=op["kind"], side_id=ids[k], gap=gap, length_ratio=ln / lb if lb else 0.0, follow_max_deg=fol,
                centre_x_sign_ok=ok, mirrored=bool(op.get("mirrored")), gap_heights=gap / H)


def piece_report(new, an_n, base, an_b, info):
    """piece_row of every op side"""
    H = an_b.H; tf = table_frames(base.m)
    return [piece_row(new, an_n, base, an_b, info, op, k, H, tf) for op in info["ops"] for k in range(len(op["base_bones"]))]


def trim_rides(m, info):
    """A copy of the model where the bones that carry a riding chain keep only the main chain's vertices (the ride comes after them), so the
    length and direction checks measure the piece that sits on the base's chain, not the two wings together."""
    cut = {}
    for op in info["ops"]:
        if not op.get("ride"): continue
        hosts = {r["host"] for r in op["ride"]}
        for mv in op.get("main_verts", []):
            for b, n in mv.items():
                if int(b) in hosts: cut[int(b)] = int(n)
    if not cut: return m
    bones = [dict(b, verts=b["verts"][:cut[i]]) if i in cut else b for i, b in enumerate(m["bones"])]
    return dict(m, bones=bones)


def ride_report(an_full, an_trim, da, op, k):
    """numbers for one riding chain: how far its mesh centre sits from the main chain's mesh centre on the host bone, new against the donor's
    own distance times the scale (1.000 = the donor's spacing kept), and the host bone (the ride follows it, so its follow error is the host's)"""
    rows = []
    for r in op.get("ride", []):
        if r["side"] != k: continue
        h = r["host"]; dch = op["donor_bones"][k]
        slot = op["slots"][k][list(op["base_bones"][k]).index(h)]
        dm = np.concatenate([da.V[dch[q]] for q in slot if len(da.V[dch[q]])]); dr = np.concatenate([da.V[b] for b in r["bones"] if len(da.V[b])])
        nr = an_full.V[h][len(an_trim.V[h]):]; nm_ = an_trim.V[h]
        if not len(nr) or not len(nm_): continue
        dist_d = float(np.linalg.norm(dr.mean(0) - dm.mean(0))) * op["scale"]; dist_n = float(np.linalg.norm(nr.mean(0) - nm_.mean(0)))
        rows.append(dict(host=h, chain=r["chain"], spacing_ratio=dist_n / dist_d if dist_d else 0.0, dist=dist_n))
    return rows


# CHECK CACHE (2026-11-25). The checks of a rebuilt model redo only what changed. The numbers of one piece side (joint gap, length, direction
# error, smoothness, "part below the floor", the engine line) and the lowest vertex of every bone are stored under a key = hash of this file,
# the base model file, the recipe of that piece and the model's own bones that carry the piece (each bone together with all its parents:
# a bone's pose depends on nothing else). Same key = same numbers, so the output text is exactly the same as an uncached check.
CHECK_KEEP = 4000
CHECK_STATS = dict(hit=0, miss=0)


def chk_get(key, fn, use=True):
    """the value fn() returns, from the check cache when this key is known"""
    path = CACHE + "/check/" + key + ".pkl"
    if use and os.path.exists(path):
        try:
            with open(path, "rb") as fh: box = pickle.load(fh)
            os.utime(path); CHECK_STATS["hit"] += 1; return box[0]
        except Exception: pass
    CHECK_STATS["miss"] += 1
    val = fn()
    if use:
        try:
            os.makedirs(CACHE + "/check", exist_ok=True); tmp = path + ".%d.tmp" % os.getpid()
            with open(tmp, "wb") as fh: pickle.dump((val,), fh, protocol=pickle.HIGHEST_PROTOCOL)
            os.replace(tmp, path)
        except OSError: pass
    return val


def chk_trim():
    d = CACHE + "/check"
    try:
        fs = sorted((os.path.getmtime(d + "/" + f), f) for f in os.listdir(d) if f.endswith(".pkl"))
        for _, f in fs[:-CHECK_KEEP]: os.unlink(d + "/" + f)
    except OSError: pass


def bone_sigs(m, par):
    """per bone: hash of its record and of all its parents' records (everything its pose and its vertices in the world depend on)"""
    recs = [hashlib.sha1(json.dumps(b, separators=(",", ":")).encode()).hexdigest() for b in m["bones"]]
    sig = [None] * len(recs)
    for i in range(len(recs)): sig[i] = hashlib.sha1((recs[i] + (sig[par[i]] if par[i] >= 0 else "")).encode()).hexdigest()
    return sig


def bone_lows(m, fk, sig, frames, use):
    """per bone: its lowest vertex y (y down: the largest) at each of the frames, None for a bone with no mesh; cached per bone"""
    out = []
    for i in range(len(m["bones"])):
        def calc(i=i):
            v = np.array(m["bones"][i]["verts"], float).reshape(-1, 3)
            if not len(v): return [None] * len(frames)
            return [float(vis_v(*fk.bone(f, i), v)[:, 1].max()) for f in frames]
        out.append(chk_get(stage_key("low", sig[i], list(frames)), calc, use))
    return out


def lowest_of(lows, bones, idx):
    """the number lowest() printed before: the largest y over the bones at the frame positions idx (-1e18 when nothing has a mesh)"""
    y = -1e18
    for i in bones:
        for k in idx:
            if lows[i][k] is not None: y = max(y, lows[i][k])
    return y


def run_checks(out_id, new_path, info, base, engine=True, use_cache=True):
    new = Src(); new.spec = out_id; new.path = new_path; new.m = json.load(open(new_path)); new.fk = FK(new.m); new.tex = None
    an_full = analyse(new, units=False)
    tr = Src(); tr.__dict__.update(new.__dict__); tr.m = trim_rides(new.m, info)
    an_n = analyse(tr, units=False) if tr.m is not new.m else an_full
    an_b = analyse(base); H = an_b.H
    tf = table_frames(base.m); bm, nm = base.m, new.m
    base_h = file_hash(base.path) + data_stamp(base.id)
    sig_n = bone_sigs(nm, new.fk.par); sig_b = bone_sigs(bm, base.fk.par)
    tl_h = hashlib.sha1(json.dumps([nm["timeline"], nm["total_frames"], bm["timeline"], bm["total_frames"]], default=str).encode()).hexdigest()
    print("== CHECK %s  (base %s, body height %.0f units, %d table frames, %d integer frames)" % (out_id, info["base"], H, len(tf), bm["total_frames"]))
    allf = list(range(bm["total_frames"])); halff = [x + 0.5 for x in range(bm["total_frames"] - 1)]
    sh = np.array([0.0, float(info.get("body_shift_y", 0.0)), 0.0])     # the legs-swap floor shift moves every bone
    li_idx = [an_b.rf] + list(tf)       # the frames whose lowest vertex is printed: the base's idle frame, then the table frames
    lows_b = bone_lows(bm, base.fk, sig_b, li_idx, use_cache)
    lows_n = bone_lows(nm, new.fk, sig_n, [an_n.rf] + list(tf), use_cache)
    li_n, li_b = lowest_of(lows_n, range(len(nm["bones"])), [0]), lowest_of(lows_b, range(len(bm["bones"])), [0])
    units = {}       # (op index, side) -> the printed lines of that piece side
    ukeys = {}
    for oi, op in enumerate(info["ops"]):
        kind, mode = op["kind"], op["mode"]
        ids = op.get("side_ids", list(range(len(op["base_bones"]))))
        for side, bch in enumerate(op["base_bones"]):
            slots = op["slots"][side]
            own = sorted(set(b for c in bch for b in an_b.subtree(c)) | set(bch))
            ukey = stage_key("unit", "half2", base_h, tl_h, json.dumps(op, sort_keys=True, default=str), side, float(info.get("body_shift_y", 0.0)), [sig_n[b] for b in own], li_b)
            ukeys[(oi, side)] = ukey

            def calc(op=op, bch=bch, side=side, ids=ids, slots=slots, own=own, kind=kind, mode=mode):
                u = {"head": [], "smooth": None, "below": None, "piece": None}
                tag = "%s side %d bones %s" % (kind, ids[side], bch)
                live = [j for j in range(len(bch)) if slots[j]]
                # what only the base decides (its first-bone origins, the directions of its segments, its biggest turns) is stored on its own:
                # a piece of the new model that changes is compared with it, the base is not walked again
                weak = weak_aims(an_b, an_n, bch, live, mode, op.get("free", ()))      # B080: head bones with no direction of their own are compared by their motion
                sb = {j: seg_vec(an_b, bch, j, mode, last=(j == live[-1] and kind in TIP_KINDS)) for j in live}
                sn = {j: seg_vec(an_full if kind in TIP_KINDS else an_n, bch, j, mode, last=(j == live[-1] and kind in TIP_KINDS), weak=j in weak) for j in live}      # B057: a wing group is aimed with its riding wings, so it is measured with them
                lv = [b for j, b in enumerate(bch) if slots[j]]
                halff_u = [h for h in halff if half_on_path(base.fk, lv, int(h))]      # B086
                fsets = (("table frames", tf), ("integer frames", allf)) + ((("half frames", halff_u),) if halff_u else ())
                if len(halff_u) < len(halff): u["head"].append("   half frames: %d of %d not measured, the base itself leaves the shortest turn there (a spin or a hard cut in one frame)" % (len(halff) - len(halff_u), len(halff)))
                def base_calc():
                    gb = [base.fk.bone(f, bch[0])[1] for f in tf]
                    dirs = {name: {j: [base_dir(base, an_b, bch, j, live, mode, kind, f, weak) for f in frames] for j in live} for name, frames in fsets}
                    turn = {b: max([stp(base.fk.bone(f, b)[0], base.fk.bone(f + 1, b)[0]) for f in range(bm["total_frames"] - 1)] + [0.0]) for b in lv}
                    return gb, dirs, turn
                gb, bdirs, bturn = chk_get(stage_key("basepart", "half2", base_h, bch, mode, live, sorted(weak)), base_calc, use_cache)
                # joint gap
                att = (op.get("attach") or [None] * (side + 1))[side]
                if att:      # nested swap: the joint is at the end of the swap it hangs on, not at the base's joint
                    gap = attach_gap(new, bch[0], att, tf)
                    moved = max(float(np.linalg.norm(new.fk.bone(f, bch[0])[1] - gb[k] - sh)) for k, f in enumerate(tf))
                    u["head"].append("%s\n   joint gap (first bone origin to the end of the swap it hangs on, bone %d, table frames): max %.1f units = %.4f body heights; the joint sits %.1f units from the base's own joint" % (tag, att["parent"], gap, gap / H, moved))
                else:
                    gap = max(float(np.linalg.norm(new.fk.bone(f, bch[0])[1] - gb[k] - sh)) for k, f in enumerate(tf))
                    u["head"].append("%s\n   joint gap (first bone origin, table frames): max %.1f units = %.4f body heights" % (tag, gap, gap / H))
                # length ratio at rest
                def tip(an, m, ch):
                    ne = [b for b in ch if nonempty(m, b)]
                    if mode == "blob": return blob_diagonal(an, ne)
                    if boxlen: return float(mesh_box(an, ch)[0])
                    c = an.cen[ne[-1]]; return float(np.linalg.norm(c - an.T[ch[0]]))
                boxlen = mode != "blob" and box_length_rule(an_b, an_n, bch, op["kind"])
                lb, ln = tip(an_b, bm, bch), tip(an_n, nm, bch)
                u["head"].append("   part length (%s) new/base: %.3f  (%.0f / %.0f)" % ("bbox diagonal" if mode == "blob" else "box length (the mesh box and the reach to its tip centre disagree: the box is the length the eye sees)" if boxlen else "first origin to tip centre", ln / lb, ln, lb))
                if abs(op.get("size", 1.0) - 1.0) > 1e-9:
                    u["head"].append("   user size x%.3f: length new/base %.3f = automatic-size length %.3f x size (scale %.4f = automatic %.4f x size)" % (
                        op["size"], ln / lb, ln / lb / op["size"], op["scale"], op["auto_scale"]))
                # direction error
                fol = 0.0
                for name, frames in fsets:
                    errs = {j: [angdeg(new.fk.bone(f, bch[j])[0] @ sn[j], bdirs[name][j][k]) for k, f in enumerate(frames)] for j in live}
                    u["head"].append("   direction error vs base, %s, max/mean/p99 deg per segment: %s" % (name, [(round(max(e), 2), round(float(np.mean(e)), 3), round(float(np.percentile(e, 99)), 2)) for e in errs.values()]))
                    if name == "table frames":
                        for e in errs.values(): fol = max(fol, max(e))      # the worst follow error of the piece row below
                # smoothness: biggest turn of a part bone between consecutive integer frames, new vs base
                mn = {b: max([stp(new.fk.bone(f, b)[0], new.fk.bone(f + 1, b)[0]) for f in range(bm["total_frames"] - 1)] + [0.0]) for b in lv}
                u["smooth"] = "%s side %d: biggest turn per frame step (deg), new vs base: %s" % (kind, ids[side], {b: (round(mn[b], 1), round(bturn[b], 1)) for b in lv})
                # a part that hangs below the base's lowest idle vertex (the feet stay where the base's feet were; nothing is lifted)
                ly = lowest_of(lows_n, set(b for c in bch for b in an_b.subtree(c)), [0])
                if ly > li_b + 0.002 * H:
                    u["below"] = "PART BELOW THE FLOOR: %s side %d bones %s hang %.1f units (%.4f H) below the base's lowest idle vertex" % (kind, ids[side], bch, ly - li_b, (ly - li_b) / H)
                r = piece_row(new, an_n, base, an_b, info, op, side, H, tf, gap=gap, follow=fol)
                u["piece"] = ("piece %(kind)s side %(side_id)d" % r) + (" (mirrored)" if r["mirrored"] else "") + \
                    (": gap %(gap).1f units, length new/base %(length_ratio).3f, worst follow error %(follow_max_deg).2f deg, on the right side of the body: %(centre_x_sign_ok)s" % r)
                return u
            units[(oi, side)] = chk_get(ukey, calc, use_cache)
    for oi, op in enumerate(info["ops"]):
        for side in range(len(op["base_bones"])):
            for ln_ in units[(oi, side)]["head"]: print(ln_)
    for op in info["ops"]:
        if not op.get("ride"): continue
        da_ = analyse(load_model(op["donor"]), units=False)
        if op.get("mirrored"): da_ = mirror_an(da_)
        ids = op.get("side_ids", list(range(len(op["base_bones"]))))
        for k in range(len(op["base_bones"])):
            for rr in ride_report(an_full, an_n, da_, op, k):
                print("riding chain %s (%s side %d) rides on bone %d: no joint of its own (gap 0 by construction), follows that bone's motion (its follow error is the line above); spacing to the main chain %.0f units = %.3f of the donor's own spacing x scale" % (
                    rr["chain"], op["kind"], ids[k], rr["host"], rr["dist"], rr["spacing_ratio"]))
    for h in info.get("hidden", []):
        left = sum(len(new.m["bones"][b]["verts"]) for b in h["bones"])
        print("hidden base chain %s side %d bones %s: vertices left %d (0 = gone)" % (h["kind"], h["side_id"], h["bones"], left))
    for oi, op in enumerate(info["ops"]):
        for side in range(len(op["base_bones"])): print(units[(oi, side)]["smooth"])
    # floor
    partb = set(b for op in info["ops"] for ch in op["base_bones"] for b in ch)
    tidx = list(range(1, len(li_idx)))      # the table frames in the lows lists
    print("lowest vertex at idle frame %d (y down): new %.1f base %.1f diff %.1f units (%.4f H)" % (an_b.rf, li_n, li_b, li_n - li_b, (li_n - li_b) / H))
    ln_ = lowest_of(lows_n, range(len(nm["bones"])), tidx); lb_ = lowest_of(lows_b, range(len(bm["bones"])), tidx)
    print("lowest vertex over table frames: new %.1f base %.1f (new minus base idle floor %.1f = %.4f H; base's own %.4f H)" % (ln_, lb_, ln_ - li_b, (ln_ - li_b) / H, (lb_ - li_b) / H))
    for oi, op in enumerate(info["ops"]):
        for side in range(len(op["base_bones"])):
            if units[(oi, side)]["below"]: print(units[(oi, side)]["below"])
    lp_n = lowest_of(lows_n, partb, tidx); lp_b = lowest_of(lows_b, partb, tidx)
    print("part bones only, lowest over table frames: new %.1f base %.1f (diff %.4f H)" % (lp_n, lp_b, (lp_n - lp_b) / H))
    # keys
    def keyreport(m):
        # ch2 (rotation) is the animated channel of a part bone; its ch1 is a constant joint offset (2 keys: frame 0 and the sentinel).
        bad = 0; lack = 0; per = {}
        for bi, b in enumerate(m["bones"]):
            k2 = {k[3] for k in b["anim"]["ch2"]}
            for ti, t in enumerate(m["timeline"]):
                fr = [e["value"] for e in t["table"] if e["value"] < 0x8000]
                if fr and not any(min(fr) <= k <= max(fr) for k in k2): bad += 1; per.setdefault(bi, []).append(ti)
            if bi in partb: lack += sum(1 for f in tf if f not in k2)
        return bad, lack, per
    bn, ln2, pn = keyreport(nm); bb, _, pb = keyreport(bm)
    nonconst = [bi for bi in partb if len({tuple(k[:3]) for k in nm["bones"][bi]["anim"]["ch1"] if k[3] != SENT}) > 1]
    print("keys: (bone,table) with no ch2 key inside the table's frame span: new %d, base %d; part bones lacking an exact ch2 key at a table frame: %d; part bones with animated ch1: %s" % (bn, bb, ln2, nonconst or "none (constant offsets)"))
    newbad = {k: v for k, v in pn.items() if k not in pb}
    print("   bones with a span gap in new but not in base:", newbad if newbad else "none")
    allkeyed = all(len(b["anim"]["ch1"]) >= 2 and len(b["anim"]["ch2"]) >= 2 for b in nm["bones"])
    print("   every bone has ch1 and ch2 keys (sentinel included): %s" % allkeyed)
    for oi, op in enumerate(info["ops"]):
        for side in range(len(op["base_bones"])): print(units[(oi, side)]["piece"])
    for op in info["ops"]:
        if not op.get("mirrored"): continue
        da_ = analyse(load_model(op["donor"])); ids = op.get("side_ids", list(range(len(op["base_bones"]))))
        for k, (bch, dch) in enumerate(zip(op["base_bones"], op["donor_bones"])):
            en = mesh_box(an_n, bch); ed = mesh_box(da_, dch) * op["scale"]
            print("mirrored source check %s side %d: new piece box %s vs donor box x scale %s, ratio per axis %s (a mirror keeps extents; the base's own directions re-aim the bones, so only a rough agreement is expected)" % (
                op["kind"], ids[k], "x".join("%.0f" % x for x in en), "x".join("%.0f" % x for x in ed), " ".join("%.3f" % x for x in en / ed)))
    if engine:
        outd = os.path.dirname(new_path); here = os.path.dirname(os.path.abspath(__file__))
        eng_h = file_hash(here + "/check_engine.mjs") + file_hash(GAME + "/web/fight/firing-axis.js")
        todo = [(oi, side) for oi, op in enumerate(info["ops"]) for side in range(len(op["base_bones"]))]
        got = {}
        for u in todo:        # a piece side whose engine line is already known is not run again
            p = CACHE + "/check/" + stage_key("engine", ukeys[u], eng_h) + ".pkl"
            if use_cache and os.path.exists(p):
                try:
                    with open(p, "rb") as fh: got[u] = pickle.load(fh)[0]
                    os.utime(p); CHECK_STATS["hit"] += 1
                except Exception: pass
        miss = [u for u in todo if u not in got]
        raw = ""
        if miss or not todo:
            CHECK_STATS["miss"] += len(miss)
            r = subprocess.run(["bash", "-c", ". ~/.nvm/nvm.sh >/dev/null 2>&1; node %s/check_engine.mjs %s %s" % (here, outd, ",".join("%d:%d" % u for u in miss))], capture_output=True, text=True)
            raw = r.stdout.strip() or r.stderr.strip()[-600:]
            lines = r.stdout.strip().splitlines()
            if len(lines) == len(miss) and use_cache:
                for u, ln_ in zip(miss, lines):
                    got[u] = ln_
                    try:
                        os.makedirs(CACHE + "/check", exist_ok=True)
                        with open(CACHE + "/check/" + stage_key("engine", ukeys[u], eng_h) + ".pkl", "wb") as fh: pickle.dump((ln_,), fh)
                    except OSError: pass
            elif len(lines) == len(miss):
                for u, ln_ in zip(miss, lines): got[u] = ln_
        if len(got) == len(todo) and todo:
            out = [got[u] for u in todo]
            print("\n".join(out + ([] if any(l.startswith("engine FK (") for l in out) else ["engine FK: nothing comparable"])))
        else: print(raw)
    for r_ in add_report(out_id, info, base) if info.get("adds") else []:
        print("added %(kind)s%(side_txt)s (bones %(bones)s on bone %(attach_bone)d): joint gap %(gap).1f units = %(gap_heights).4f body heights (rest %(gap_rest).1f), size against the donor body x%(size_ratio).3f, worst follow error %(follow_max_deg).2f deg, inside the body %(inside_txt)s, lowest point %(below_floor).1f units under the base floor: %(below_floor_ok)s" % dict(
            r_, side_txt=(" " + r_["side"]) if r_["side"] else "", inside_txt="%s of its vertices, deepest %s units" % (None if r_["inside_share"] is None else "%.0f%%" % (100 * r_["inside_share"]), None if r_["max_depth"] is None else "%.1f" % r_["max_depth"])))
    chk_trim()
    print("check cache: %d results reused, %d calculated" % (CHECK_STATS["hit"], CHECK_STATS["miss"]), file=sys.stderr)


# ---------------------------------------------------------------- main
def parse_args(argv):
    ap_ops = []; cur = {}; top = {"base": None, "out": None, "install": False, "check": False, "check_only": False, "nocheck_engine": False, "nocache": False}
    i = 0
    def newop():
        nonlocal cur
        if cur: ap_ops.append(cur)
        cur = {}
    keymap = {"--part": "part", "--donor": "donor", "--donor-chain": "donor_chain", "--base-chain": "base_chain",
              "--side": "side", "--donor-side": "donor_side", "--size": "size",
              "--base-bones": "base_bones", "--donor-bones": "donor_bones", "--mirror": "mirror"}
    while i < len(argv):
        t = argv[i]
        if t in keymap:
            k = keymap[t]
            if k in cur: newop()
            cur[k] = argv[i + 1]; i += 2
        elif t == "--add": cur["add"] = True; i += 1
        elif t == "--attach-bone":
            if "attach_bone" in cur: newop()
            cur["attach_bone"] = argv[i + 1]; i += 2
        elif t == "--base": top["base"] = argv[i + 1]; i += 2
        elif t == "--out": top["out"] = argv[i + 1]; i += 2
        elif t == "--install": top["install"] = True; i += 1
        elif t == "--check": top["check"] = True; i += 1
        elif t == "--check-only": top["check_only"] = True; i += 1
        elif t == "--no-engine-check": top["nocheck_engine"] = True; i += 1
        elif t == "--no-check-cache": top["nocache"] = True; i += 1
        else: raise Stop("unknown argument %s" % t)
    if cur: ap_ops.append(cur)
    return top, ap_ops


SIZE_MIN, SIZE_MAX = 0.05, 4.0


def parse_size(txt):
    """the user's size for one piece, a factor on the automatic scale (1 = automatic); the Lab offers 0.05 to 2"""
    if txt is None or txt == "": return 1.0
    try: v = float(txt)
    except ValueError: raise Stop("--size must be a number (1 = automatic size), got %r" % txt)
    if not (SIZE_MIN <= v <= SIZE_MAX): raise Stop("--size must be between %g and %g (got %g)" % (SIZE_MIN, SIZE_MAX, v))
    return v


def own_chains(ba, o, who):
    """(kind, chains, side_ids) of the torso's own piece an own op names: a part (like a donor op: --side, --base-chain) or a bone set (--part piece)"""
    kind = o["part"]; side = o.get("side")
    if kind == GENERIC: return kind, [bone_set_chain(ba, parse_bone_list(o["base_bones"], who), who)], None
    if side: return kind, select_side(ba, kind, o.get("base_chain"), who, side), [SIDE_INDEX[side]]
    return kind, select(ba, kind, o.get("base_chain"), who), None


def scale_own(new, ba, base, kind, chains, side_ids, S):
    """JOB 1: grow (or shrink) the torso's own piece by S at its joint, in `new`. Every bone of the piece: its mesh x S; every bone of the piece that hangs
    on another bone of the piece: its joint offset x S too (every key). The bones whose parent is outside the piece keep their joint (gap 0), so the piece
    stays attached; no rotation changes (the directions stay). Parts that hang on the piece but are not in it keep their own offset (and mesh)
    and move with the bone they hang on. Returns the build_info entry (the same shape a swapped piece has, so the checks read it)."""
    mode = "blob" if kind == "head" else "chain"
    bones = sorted({b for c in chains for b in group_bones(c)}); inside = set(bones)
    for b in bones:
        nb = new["bones"][b]
        nb["verts"] = [[int(round(c * S)) for c in v] for v in nb["verts"]]
        if ba.par[b] in inside:
            nb["anim"]["ch1"] = [[int(round(k[0] * S)), int(round(k[1] * S)), int(round(k[2] * S))] + list(k[3:]) for k in nb["anim"]["ch1"]]
    inf = dict(kind=kind, mode=mode, scale=S, auto_scale=1.0, size=S, own=True, donor=base.spec, base_bones=chains, donor_bones=chains, src=None,
               slots=[slot_map(ba, c, ba, c, mode) for c in chains], side_ids=list(side_ids) if side_ids is not None else list(range(len(chains))))
    if kind == GENERIC: inf.update(piece_id="piece-%d" % chains[0][0], base_set=group_bones(chains[0]), donor_set=group_bones(chains[0]))
    return inf


# STAGE CACHE (2026-11-25). A rebuild redoes only what changed: each expensive stage of main() (the graft of one piece given everything before
# it, the evening of pairs + riding chains, one piece's size) is stored as the DELTA it made to the model (the bones that changed) plus what it
# returned, under a key = hash of this file, the model files and the recipe up to that stage. A stage whose key is known is replayed from the cache
# instead of calculated; the result is exactly the same (tests compare anim.json and texture.png byte for byte with a full build). A size change
# redoes only the size stage of that piece; a swapped piece redoes that piece and the stages after it, not the pieces before it.
# Private (disc-derived data): $DW3_FUSION_DIR/_cache, newest CACHE_KEEP files kept.
import hashlib, pickle
CACHE = FUS + "/_cache"; CACHE_KEEP = 400
# B081: the key holds the code (this file and every local module it imports) ...
SRC_PARTS = [hashlib.sha1(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f), "rb").read()).hexdigest() for f in (os.path.basename(os.path.abspath(__file__)), "fk.py")]
_SRC_HASH = hashlib.sha1(json.dumps(SRC_PARTS).encode()).hexdigest()


def data_stamp(model_id):
    """... and, per model, the private data the analysis reads for it besides its own files: the hand-marked pieces (part_overrides.json) and
    its bodies.json record. A stage whose model's marks changed is not replayed from an older build."""
    return hashlib.sha1(json.dumps([read_overrides().get(model_id), _bodies_models().get(model_id)], sort_keys=True, default=str).encode()).hexdigest()
CACHE_STATS = dict(hit=0, miss=0)


def file_hash(path):
    with open(path, "rb") as fh: return hashlib.sha1(fh.read()).hexdigest()


def stage_key(*parts):
    return hashlib.sha1(json.dumps([_SRC_HASH] + list(parts), sort_keys=True, default=str).encode()).hexdigest()


def stage_cache(key, new, fn):
    """run fn() (it changes new["bones"] and returns something picklable) unless this key is cached; then replay its delta instead"""
    path = CACHE + "/" + key + ".pkl"
    if os.path.exists(path):
        try:
            with open(path, "rb") as fh: delta, ret = pickle.load(fh)
        except Exception: delta = None
        if delta is not None:
            for i, b in delta.items(): new["bones"][i] = b
            os.utime(path); CACHE_STATS["hit"] += 1; return ret
    CACHE_STATS["miss"] += 1
    before = copy.deepcopy(new["bones"]); ret = fn()
    delta = {i: b for i, b in enumerate(new["bones"]) if b != before[i]}
    try:
        os.makedirs(CACHE, exist_ok=True); tmp = path + ".%d.tmp" % os.getpid()
        with open(tmp, "wb") as fh: pickle.dump((copy.deepcopy(delta), copy.deepcopy(ret)), fh, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, path)
        fs = sorted((os.path.getmtime(CACHE + "/" + f), f) for f in os.listdir(CACHE) if f.endswith(".pkl"))
        for _, f in fs[:-CACHE_KEEP]: os.unlink(CACHE + "/" + f)
    except OSError: pass
    return ret


def hangs_on(par, e, r):
    """op e's bones hang on bones of op r (they share none), and a swap by bones is involved"""
    if GENERIC not in (e["kind"], r["kind"]): return False
    rs, es = set(r["flat"]), set(e["flat"])
    return not (rs & es) and any(par[b] in rs for b in es if par[b] not in es)


def hierarchy_order(par, recs):
    """the ops in the order they are built: an op comes after the op it hangs on (a forearm swap listed before the upper-arm swap goes after it);
    otherwise the order the user gave."""
    out = list(recs)
    for _ in range(len(out) + 1):
        moved = False
        for i in range(len(out)):
            for j in range(i + 1, len(out)):
                if hangs_on(par, out[i], out[j]): out.insert(i, out.pop(j)); moved = True; break
            if moved: break
        if not moved: break
    return out


def snapshot_an(new, ba):
    """the model as it stands now, measured like a base (a copy, so later grafts do not change it); the base's body height is kept"""
    s = Src(); s.m = copy.deepcopy(new); s.fk = FK(s.m); s.spec = s.id = new.get("folder", "new")
    an = analyse(s, units=False); an.H = ba.H
    return an


def attach_for(cur, work, bchs):
    """{chain index: (offset, parent bone)} for the chains whose first bone hangs on a bone that an earlier swap grafted AND is the last bone of that
    swap's part that has a donor mesh: the first bone then joins where the donor's own next bone (the one that hung below the swapped set on the donor)
    sat, scaled and in the grafted bone's frame. Anything else (a bone in the middle of the earlier swap, a travelling bone, a donor set that ends in
    a tip) keeps the base joint: the first bone keeps its world pose, as every other bone that hangs on a swapped piece does."""
    out = {}
    for s_, bch in enumerate(bchs):
        p = cur.par[bch[0]]
        if p < 0: continue
        if any(bch[0] in wb for w in work for wb in w["bch"]):      # replaces bones an earlier swap grafted: the joint stays where that swap put it
            out[s_] = (np.array(cur.src.m["bones"][bch[0]]["anim"]["ch1"][0][:3], float), p); continue
        for w in reversed(work):
            hit = [(c, list(wb).index(p)) for c, wb in enumerate(w["bch"]) if p in wb]
            if not hit: continue
            c, j = hit[0]; slots = w["inf"]["slots"][c]; live = [q for q in range(len(slots)) if slots[q]]
            if not live or j != live[-1]: break
            dc = w["dch"][c]; da = w["da"]; dl = dc[slots[j][-1]]; mine = set(dc) | set(getattr(dc, "app", ()))
            kids = [x for x in da.kids[dl] if x not in mine]
            weight = lambda x: sum(len(da.V[b]) for b in expand_subtree(da.par, x))
            kids = [x for x in kids if weight(x)]
            gauge = next((g for g in w["inf"].get("gauge", []) if g["bone"] == p and g["side"] == c), None)
            if not kids or gauge is None: break
            kid = max(kids, key=lambda x: (weight(x), -x))
            out[s_] = (np.array(gauge["P"], float).T @ (rel(da, dl, kid) * w["inf"]["scale"]), p)
            break
    return out


# ---------------------------------------------------------------- ADD a piece the torso lacks (2026-11-26, Part 2 of the fusion pieces design)
# METHOD (written down before the code; the numbers are measured on the torso, nothing is guessed):
#  - body = every bone with a mesh that belongs to no found part (not the head, arms, legs, tail, wings): the torso mesh, at the rest frame, in world
#    coordinates (vis_v: y down, the model faces +Z, so the BACK is the -Z side).
#  - tail: the lower back = the rearmost 20 percent (smallest z) of the body vertices in the LOWER half (y from the 3rd to the 97th percentile).
#    wings: the upper back = the same in the UPPER 40 percent. The joint P is the mean of those rear vertices. The attach bone is the body bone that
#    owns the body vertex nearest to P.
#  - wings sit left and right of the torso's centre line (mean x of the band) at the donor's OWN half spread (distance of its wing root from the donor
#    body's centre line, measured the same way, x the body scale), kept inside 70 percent of the torso half width there.
#  - the new root bone: parent = attach bone, joint offset = P turned into the attach bone's frame (one constant key). A donor piece with several
#    roots keeps the donor's own spacing between them (scaled). Another bone of the piece: the donor's own joint offset x scale.
#  - scale = torso body height / donor body height (the piece keeps its size relative to ITS body), then x the user's size.
#  - motion: donor frame g(f) for every torso frame f: per timeline table (idle, walk, attacks ...) the torso's frame span of that table is mapped
#    linearly onto the donor's span of the same table (the donor's own tail/wing motion, retimed to the torso's loop length). The first bone plays the
#    donor's local turn M x L(g) (M = rest alignment of the donor's parent frame onto the attach bone's), so it follows the torso's body motion through
#    its parent; the other bones play the donor's local turns. Every integer frame is keyed (as graft does).
ADD_KINDS = ("tail", "wings")


def add_body_bones(a):
    """the torso: bones with a mesh that no found part owns (a = the analysis that has the found parts)"""
    used = set(a.head_sub)
    for k in KINDS:
        for u in a.units[k]:
            for ch in u["chains"]: used |= set(group_bones(ch))
    return [b for b in range(a.n) if b not in used and len(a.V[b])]


def add_band(geo, body, kind):
    """(body vertices, owner bone of each, mask of the back zone, centre line x): tail = lower half, wings = upper 40 percent. geo = any analysis (the geometry)"""
    if not body: raise Stop("this model has no body mesh to attach to")
    v = np.concatenate([geo.V[b] for b in body if len(geo.V[b])]); own = np.concatenate([[b] * len(geo.V[b]) for b in body if len(geo.V[b])])
    y0, y1 = np.percentile(v[:, 1], 3), np.percentile(v[:, 1], 97)
    sel = v[:, 1] >= y0 + 0.5 * (y1 - y0) if kind == "tail" else v[:, 1] <= y0 + 0.4 * (y1 - y0)
    if int(sel.sum()) < 3: sel = np.ones(len(v), bool)
    return v, own, sel, float(v[sel][:, 0].mean())


def add_point(geo, body, kind, half=None, sign=0):
    """the joint on the back of the torso: (P, attach bone, details). half/sign: wings sit at centre line + sign * half (sign +1 = x above the centre)"""
    v, own, sel, xc = add_band(geo, body, kind)
    band = v[sel]; z = band[:, 2]; rear = band[z <= np.percentile(z, 20)]
    P = rear.mean(0); hw = float(np.percentile(np.abs(band[:, 0] - xc), 95))
    x = xc + sign * min(half, 0.7 * hw) if (kind == "wings" and half is not None) else xc
    P = np.array([x, P[1], P[2]])
    j = int(np.argmin(np.linalg.norm(v - P, axis=1)))
    return P, int(own[j]), dict(centre_x=xc, half_width=hw, rear_n=int(len(rear)))


def add_spans(m):
    out = []
    for t in m["timeline"]:
        fr = [e["value"] for e in t["table"] if e["value"] < 0x8000]
        out.append((min(fr), max(fr)) if fr else None)
    return out


def add_frame_map(bm, dm, frames):
    """donor frame for every torso frame: per timeline table the torso's plain-frame span mapped linearly onto the donor's span of that table
    (a frame two tables share keeps the lower table's mapping); a frame no table uses takes the nearest used frame's"""
    sb, sd = add_spans(bm), add_spans(dm); g = {}
    for i in range(min(len(sb), len(sd))):
        if not sb[i]: continue
        a0, a1 = sb[i]
        for f in range(a0, a1 + 1):
            if f in g: continue
            if sd[i]: g[f] = sd[i][0] + (f - a0) / (a1 - a0) * (sd[i][1] - sd[i][0]) if a1 > a0 else float(sd[i][0])
            else: g[f] = float(rest_frame_of(dm))
    keys = sorted(g); out = []
    for f in frames:
        if f in g: out.append(g[f]); continue
        j = bisect.bisect_left(keys, f)
        near = [keys[q] for q in (j - 1, j) if 0 <= q < len(keys)]
        out.append(g[min(near, key=lambda k: abs(k - f))] if near else float(rest_frame_of(dm)))
    return out


def add_local(da, mirrored, b, g):
    """donor bone b's local turn at donor frame g (a mirrored donor: conjugated by the mirror)"""
    sc = getattr(da, "src", da); c = sc.fk._at(sc.fk.k2[b], g); lr = ps1(c[2], c[1], c[0]); Mx = np.diag(MIRROR_X)
    return Mx @ lr @ Mx if mirrored else lr


def add_euler_keys(Ls, P_, FR):
    """ch2 keys (engine euler, unwrapped) of the local turns Ls (one per frame of FR) in the bone frame pre-rotated by P_"""
    ch2 = []; prev = None
    for fi, f in enumerate(FR):
        e, cy = euler(Ls[fi] @ P_); e = e * 4096 / (2 * math.pi)
        if prev is not None: e = e + np.round((prev - e) / 4096) * 4096
        prev = e; ch2.append([int(round(x)) for x in e] + [f])
    return ch2


def rot_to_axis(R):
    """(unit axis, angle in radians) of a rotation matrix"""
    v = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]); sn = float(np.linalg.norm(v)) / 2; cs = (float(np.trace(R)) - 1) / 2
    ang = math.atan2(sn, cs)
    if ang < 1e-9: return np.array([0.0, 0.0, 1.0]), 0.0
    if sn < 1e-7:      # half a turn: the axis is in R + I
        B = (R + np.eye(3)) / 2; i = int(np.argmax(np.diag(B))); return unit(B[:, i] / math.sqrt(max(B[i, i], 1e-12))), ang
    return v / (2 * sn), ang


ADD_STEP_FLOOR = 0.5      # degrees: a donor bone that hardly moves still may turn this much per frame


def add_step_limits(da, mirrored, dbones, dm):
    """per donor bone: its own largest turn (degrees) between two neighbouring frames inside one of its clips (a timeline table's frame span)"""
    spans = sorted({s for s in add_spans(dm) if s})
    out = {}
    for b in dbones:
        w = 0.0; cache = {}
        def L(f):
            if f not in cache: cache[f] = add_local(da, mirrored, b, float(f))
            return cache[f]
        for lo, hi in spans:
            for f in range(lo, hi): w = max(w, math.degrees(rot_to_axis(L(f).T @ L(f + 1))[1]))
        out[b] = max(w, ADD_STEP_FLOOR)
    return out


def add_limit_steps(raw, dbones, lim):
    """The piece never turns, from one frame to the next, further than the donor's own largest step in a clip (lim, per bone). Where the retimed donor
    motion asks for more (a short torso clip squeezing a long flap, a cut between two clips), every bone of the piece moves the same fraction of its way
    towards the asked pose, as far as the strictest bone allows, and catches up over the next frames. raw: {donor bone: [local turn per frame]}.
    Returns (the limited turns, the frame numbers (indexes) where they differ from the asked ones)."""
    n = len(raw[dbones[0]]); out = {b: [raw[b][0]] for b in dbones}; cut = []
    for fi in range(1, n):
        want = {b: rot_to_axis(out[b][-1].T @ raw[b][fi]) for b in dbones}
        a = 1.0
        for b in dbones:
            th = math.degrees(want[b][1])
            if th > lim[b]: a = min(a, lim[b] / th)
        if a < 1.0 - 1e-9: cut.append(fi)
        for b in dbones:
            ax, th = want[b]; out[b].append(out[b][-1] @ rot_axis(ax, th * a) if a < 1.0 - 1e-9 else raw[b][fi])
    return out, cut


ADD_LIFT_K = 3


ADD_LIFT_W = 90      # degrees of lift change allowed between two frames, at most
ADD_LIFT_DIP = 1000.0      # cost of one unit below the floor, against one degree of lift
ADD_DIP_FREE = 0.004      # body heights: a dip this small (a few millimetres of a metre-high body) is not worth a jump; counted as clear


ADD_VOX = 1.0 / 150      # edge of one voxel of a body bone's depth map, in body heights
ADD_CUT_MARGIN = 0.007      # body heights: an added piece may cut into the torso this much deeper than its wing cuts into its own donor body
ADD_JOINT_MARGIN = 0.005      # body heights: the joint may lie this much deeper in the torso than the wing root lay in its donor body
ADD_CUT_COST = 20000.0      # cost of one body height of excess beyond the allowed (against one body height of shift = ADD_SHIFT_COST)
ADD_SHIFT_STEP = 0.01      # body heights: grid of the outward shift (also the most it changes between two frames, along one of the two directions)
ADD_SHIFT_MAX = 0.15      # body heights: the largest outward shift
ADD_SHIFT_SIDE_MAX = 0.10      # body heights: the largest sideways shift
ADD_SHIFT_SIDE_STEP = 0.02      # body heights: grid of the sideways shift (coarser: it is only the second way out)
ADD_SHIFT_COST = 400.0      # cost of one body height of shift (per frame)
ADD_HULL_CAP = 0.019      # body heights: a joint never lies further than this outside the torso's convex hull (the joint gap check allows 0.02)
ADD_SHIFT_REACH = ADD_SHIFT_MAX + ADD_SHIFT_SIDE_MAX      # body heights: no point moves further than this in a slide
ADD_NEAR_VOX = 12      # voxels (0.08 body heights): a point further than this from the inside of every torso bone's depth map is not near the torso's shell
ADD_FLIP = np.array([-1.0, 1.0, -1.0])
ADD_TURN_AXES = [np.array(v) / np.linalg.norm(v) for v in ([1.0, 0, 0], [0, 1.0, 0], [1.0, 1.0, 0], [1.0, -1.0, 0], [0, 0, 1.0], [1.0, 0, 1.0], [1.0, 0, -1.0])]      # turn axes tried for a floor lift, in the torso bone frame: side, up, blends, forward
ADD_AXIS_OK = 0.01      # body heights of cut beyond the allowed that a turn axis may leave to the outward slide
ADD_CUT_ANGLE_STEP = 6.0      # degrees: grid of the cut-into-the-torso cost of a turned root
ADD_TURN_BAND = 30.0      # degrees: the cut into the torso may move the floor lift's turn of a root this far from what the floor alone needs


def add_cached(tag, parts, fn):
    """fn() unless the same measurement was made before (key = this code, fuse_mesh_cut.py, fk.py's hash in SRC_PARTS and `parts`): the donor's own cut and the torso's depth maps depend on the models alone"""
    mc = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fuse_mesh_cut.py")
    path = CACHE + "/add_" + stage_key(tag, hashlib.sha1(open(mc, "rb").read()).hexdigest(), parts) + ".pkl"
    try:
        with open(path, "rb") as fh: ret = pickle.load(fh)
        os.utime(path); return ret
    except Exception: pass
    ret = fn()
    try:
        os.makedirs(CACHE, exist_ok=True); tmp = path + ".%d.tmp" % os.getpid()
        with open(tmp, "wb") as fh: pickle.dump(ret, fh, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, path)
    except OSError: pass
    return ret


def add_depth_grids(m, body, H):
    """cached (add_cached) wrapper of add_depth_grids_calc: the depth maps depend on the body bones' meshes and H alone"""
    key = hashlib.sha1(json.dumps([[m["bones"][b].get("verts"), m["bones"][b].get("faces")] for b in body] + [list(body), round(float(H), 6)], default=str).encode()).hexdigest()
    return add_cached("depthgrids", key, lambda: add_depth_grids_calc(m, body, H))


def add_depth_grids_calc(m, body, H):
    """The depth map of every body bone's real mesh, in the bone's own frame (the mesh moves rigidly with its bone): per bone {b, lo, h, inside, tree}; inside[i,j,k] =
    the voxel lies inside the mesh; tree = the surface points, so a point's depth = its distance to the nearest one (0 outside). A voxel is inside where at least two of the three axis rays through it cross the surface an odd number of
    times (the meshes are open shells, one ray can slip through a hole). m = a model dict (bones with verts and faces), H = its body height."""
    from scipy.spatial import cKDTree
    from scipy.ndimage import binary_dilation
    out = []; h = H * ADD_VOX
    for b in body:
        bb = m["bones"][b]
        v = np.array(bb["verts"], float).reshape(-1, 3); fc = np.array([f[:3] for f in bb.get("faces", [])], int).reshape(-1, 3)
        if len(v) < 4 or not len(fc): continue
        fc = fc[(fc.max(1) < len(v)) & (fc[:, 0] != fc[:, 1]) & (fc[:, 1] != fc[:, 2]) & (fc[:, 0] != fc[:, 2])]
        lo = v.min(0) - 2 * h; n = np.ceil((v.max(0) + 2 * h - lo) / h).astype(int); tri = v[fc]; votes = np.zeros(n, np.int8)
        for ax in range(3):
            u, w = [i for i in range(3) if i != ax]
            gu = lo[u] + (np.arange(n[u]) + 0.5) * h + 0.137 * h; gw = lo[w] + (np.arange(n[w]) + 0.5) * h + 0.291 * h
            PU, PW = np.meshgrid(gu, gw, indexing="ij"); PU = PU.reshape(-1, 1); PW = PW.reshape(-1, 1)
            au, aw, bu, bw, cu, cw = tri[:, 0, u], tri[:, 0, w], tri[:, 1, u], tri[:, 1, w], tri[:, 2, u], tri[:, 2, w]
            den = (bw - cw) * (au - cu) + (cu - bu) * (aw - cw); ok = np.abs(den) > 1e-9; den = np.where(ok, den, 1.0)
            l1 = ((bw - cw) * (PU - cu) + (cu - bu) * (PW - cw)) / den; l2 = ((cw - aw) * (PU - cu) + (au - cu) * (PW - cw)) / den; l3 = 1 - l1 - l2
            hit = ok & (l1 >= 0) & (l2 >= 0) & (l3 >= 0); t = l1 * tri[:, 0, ax] + l2 * tri[:, 1, ax] + l3 * tri[:, 2, ax]
            cen = lo[ax] + (np.arange(n[ax]) + 0.5) * h; occ = np.zeros((len(PU), n[ax]), bool)
            for col in np.nonzero(hit.any(1))[0]:
                ts = np.sort(t[col][hit[col]])
                for q in range(0, len(ts) - 1, 2): occ[col] |= (cen >= ts[q]) & (cen <= ts[q + 1])
            occ = occ.reshape(n[u], n[w], n[ax])      # axes in the order (u, w, ax)
            votes += np.transpose(occ, np.argsort([u, w, ax])).astype(np.int8)
        wts = np.array([[i / 6, j / 6, 1 - i / 6 - j / 6] for i in range(7) for j in range(7 - i)])      # points all over every triangle: the depth is the distance to the nearest one
        inside = votes >= 2; out.append(dict(b=b, lo=lo, h=h, inside=inside, near=binary_dilation(inside, structure=np.ones((3, 3, 3), bool), iterations=ADD_NEAR_VOX), tree=cKDTree(np.einsum("kc,tcx->tkx", wts, tri).reshape(-1, 3))))
    return out


def add_depth_at(grids, R, T, pts):
    """how far every point (n,3, world) lies inside the body's real mesh (0 outside); R, T = the pose of the model at that frame"""
    d = np.zeros(len(pts))
    for g in grids:
        b = g["b"]; v = ((pts - T[b]) * ADD_FLIP) @ R[b]; ix = np.floor((v - g["lo"]) / g["h"]).astype(int)
        ok = np.all((ix >= 0) & (ix < np.array(g["inside"].shape)), axis=1)
        if ok.any():
            ok[ok] = g["inside"][tuple(ix[ok].T)]
            if ok.any(): d[ok] = np.maximum(d[ok], g["tree"].query(v[ok])[0])
    return d


def add_near(grids, R, T, pts, reach):
    """the points (n,3, world) that lie within `reach` of the box of some body bone's depth map: the others can never lie inside that body's mesh (also after a shift of at most reach)"""
    keep = np.zeros(len(pts), bool)
    for g in grids:
        b = g["b"]; v = ((pts - T[b]) * ADD_FLIP) @ R[b]; hi = g["lo"] + np.array(g["inside"].shape) * g["h"]
        keep |= np.all((v >= g["lo"] - reach) & (v <= hi + reach), axis=1)
    return keep


def add_near_shell(grids, R, T, pts):
    """the points (n,3, world) that lie inside the depth map of some body bone widened by ADD_NEAR_VOX voxels: only those can cut into the torso's mesh"""
    keep = np.zeros(len(pts), bool)
    for g in grids:
        b = g["b"]; v = ((pts - T[b]) * ADD_FLIP) @ R[b]; ix = np.floor((v - g["lo"]) / g["h"]).astype(int); ok = np.all((ix >= 0) & (ix < np.array(g["near"].shape)), axis=1)
        if ok.any(): ok[ok] = g["near"][tuple(ix[ok].T)]
        keep |= ok
    return keep


def add_depth_shifted(grids, R, T, pts, sh, reach):
    """for every shift in sh (k,3, world): the deepest of the points pts (n,3, world) after that shift in the body's real mesh (k values, 0 outside). Per bone only the points
    within `reach` of its depth map's box are tried (the shifts are at most that long)."""
    out = np.zeros(len(sh))
    for g in grids:
        b = g["b"]; v = ((pts - T[b]) * ADD_FLIP) @ R[b]; hi = g["lo"] + np.array(g["inside"].shape) * g["h"]
        k = np.all((v >= g["lo"] - reach) & (v <= hi + reach), axis=1)
        if k.any(): out = np.maximum(out, add_depth_at([g], R, T, (pts[k][None] + sh[:, None, :]).reshape(-1, 3)).reshape(len(sh), -1).max(1))
    return out


def add_donor_embed(dm, da, groups):
    """cached (add_cached) wrapper of add_donor_embed_calc: depends on the donor's model alone"""
    key = hashlib.sha1(json.dumps([dm.m["bones"], dm.m.get("total_frames"), groups, da.rf, round(float(da.H), 6)], default=str).encode()).hexdigest()
    return add_cached("donorembed", key, lambda: add_donor_embed_calc(dm, da, groups))


def add_donor_embed_calc(dm, da, groups):
    """How deep the donor's own wings lie in the donor's own body, measured on the real meshes with the SAME ray vote the test uses (fuse_mesh_cut.true_cut), over every
    frame a clip plays (every 4th one) and the rest pose: per group of wing bones in `groups`, (deepest vertex, deepest root joint), in the donor's body heights."""
    from fuse_mesh_cut import uniq_tris, true_cut_fast as true_cut
    body = [b for b in add_body_bones(da) if len(dm.m["bones"][b]["verts"])]
    bv = {b: np.array(dm.m["bones"][b]["verts"], float).reshape(-1, 3) for b in body}; tri = {b: uniq_tris(bv[b], np.array([f[:3] for f in dm.m["bones"][b]["faces"]], int)) for b in body}
    bodies = [b for b in body if len(tri[b])]
    vs = [{b: np.array(dm.m["bones"][b]["verts"], float).reshape(-1, 3) for b in g} for g in groups]; roots = [[b for b in g if da.par[b] not in set(g)] for g in groups]
    out = [[0.0, 0.0] for _ in groups]
    for f in sorted(set(table_frames(dm.m)))[::4] + [da.rf]:
        R, T = dm.fk.pose(f); tw = np.concatenate([vis_v(R[b], T[b], bv[b])[tri[b]] for b in bodies])
        for k in range(len(groups)):
            pts = np.concatenate([vis_v(R[b], T[b], v) for b, v in vs[k].items() if len(v)]); rp = np.array([T[r] for r in roots[k]])
            d = true_cut(np.concatenate([pts, rp]), tw); out[k][0] = max(out[k][0], float(d[:len(pts)].max())); out[k][1] = max(out[k][1], float(d[len(pts):].max()))
    return [(c / da.H, j / da.H) for c, j in out]


def add_shift_path(fk, FR, wing, kids, vs_of, att_bone, e_loc, lim, grids, body, bverts, H, allow_cut, allow_joint, hulls=None):
    """The outward shift of ONE added wing (all its roots together) as ONE smooth path of two numbers per frame, in body heights: along the torso's rear
    direction (e_loc, in the attach bone's frame) and along the torso's side direction pointing away from the body on the wing's own side. The piece slides
    out by the smallest amount that brings it within what its donor allows (no vertex deeper in the torso's real mesh than allow_cut, the wing's first root
    joint no deeper than allow_joint, both in body heights), never lets a joint lie further than ADD_HULL_CAP outside the torso's convex hull, never takes the
    piece lower than the floor lift left it (a body lying on its back has its rear against the floor: there only the sideways slide gets out), and changes by
    at most one grid step (ADD_SHIFT_STEP) per frame. A frame whose unshifted piece is within the allowance needs nothing (moving outward only lowers the
    cut); only the frames around a frame that does need a shift are searched in detail.
    Returns (shift per frame, shape (frames, 2) = (rear, side); worst excess left in body heights; the local side direction used)."""
    from scipy.spatial import ConvexHull
    hulls = {} if hulls is None else hulls
    S1 = np.arange(0.0, ADD_SHIFT_MAX + 1e-9, ADD_SHIFT_STEP); S2 = np.arange(0.0, ADD_SHIFT_SIDE_MAX + 1e-9, ADD_SHIFT_SIDE_STEP); J1 = len(S1); J2 = len(S2); n = len(FR); INF = 1e18
    pose = {}
    def at(fi):
        if fi not in pose:
            R, T = fk.pose(FR[fi]); pose[fi] = (R, T, {r: np.concatenate([vis_v(R[b], T[b], vs_of[b]) for b in kids[r] if len(vs_of[b])]) for r in wing})
        return pose[fi]
    R0, T0, p0 = at(0)
    side_w = vis_v(R0[att_bone], np.zeros(3), np.array([[1.0, 0.0, 0.0]]))[0]
    wc = np.concatenate([p0[r] for r in wing]).mean(0) - np.concatenate([vis_v(R0[b], T0[b], bverts[b]) for b in body if len(bverts[b])]).mean(0)
    e_lat = np.array([1.0 if float(side_w @ wc) >= 0 else -1.0, 0.0, 0.0])
    need = np.zeros(n, bool)

    def need_one(fi):      # every second frame is measured; a frame next to one that needs a slide is searched too (the true-mesh polish afterwards checks the rest)
        R, T, pts = at(fi)
        for r in wing:
            pr = pts[r][add_near(grids, R, T, pts[r], 0.0)]
            d = add_depth_at(grids, R, T, np.concatenate([pr, T[r][None]])) / H
            if max(float(d[:-1].max()) - allow_cut, float(d[-1]) - allow_joint if r == wing[0] else -1.0) > 0: return True
        return False
    for fi, v in zip(range(0, n, 2), add_pmap(need_one, range(0, n, 2))): need[fi] = v
    if not need.any(): return np.zeros((n, 2)), 0.0, e_lat
    need = need | np.roll(need, 1) | np.roll(need, -1)
    reach = int(math.ceil(ADD_SHIFT_MAX / ADD_SHIFT_STEP)) + 1
    hv = {}      # the convex hull of the torso = the hull of the hulls of its bones: only their corner vertices matter
    for b in body:
        v = bverts[b]
        try: hv[b] = v[ConvexHull(v).vertices] if len(v) > 4 else v
        except Exception: hv[b] = v
    near = np.convolve(need.astype(int), np.ones(2 * reach + 1, int), mode="same") > 0
    G1, G2 = np.meshgrid(S1, S2, indexing="ij"); cost = np.zeros((n, J1, J2)); left = np.zeros((n, J1, J2))

    def frame_cost(fi):
        """(cost grid, excess-left grid, the torso's hull of this frame if it was worked out here) of every (rear, side) shift state in frame fi"""
        R, T, pts = at(fi); c = ADD_SHIFT_COST * (G1 + G2); lf = np.zeros((J1, J2)); new_hull = None
        if not near[fi]: return c, lf, new_hull
        dr = vis_v(R[att_bone], np.zeros(3), e_loc[None])[0] * H; dl = vis_v(R[att_bone], np.zeros(3), e_lat[None])[0] * H
        sh = G1.reshape(-1, 1) * dr[None] + G2.reshape(-1, 1) * dl[None]      # world shift of every grid state (J1*J2, 3)
        for r in wing:      # a shift that takes the piece lower than it was (beyond the floor lift's own tolerance) costs as much as a dip in the floor lift
            y0 = float(pts[r][:, 1].max()) - lim[fi]; c = c + ADD_LIFT_DIP * np.maximum(0.0, y0 + sh[:, 1] - max(y0, ADD_DIP_FREE * H)).reshape(J1, J2)
        if fi in hulls: eq = hulls[fi]      # the torso does not move with the wing: its hull of this frame is the same in every call
        else:
            try: eq = ConvexHull(np.concatenate([vis_v(R[b], T[b], hv[b]) for b in body if len(hv[b])])).equations
            except Exception: eq = None
            new_hull = (fi, eq)
        for r in wing:
            if need[fi]:
                dep = add_depth_shifted(grids, R, T, pts[r], sh, ADD_SHIFT_REACH * H) / H - allow_cut
                jd = add_depth_at(grids, R, T, T[r][None] + sh) / H - allow_joint if r == wing[0] else np.zeros(J1 * J2)
                lf = np.maximum(lf, np.maximum(0.0, np.maximum(dep, jd)).reshape(J1, J2))
            if eq is not None:
                gap = np.maximum(0.0, ((T[r][None] + sh) @ eq[:, :3].T + eq[:, 3]).max(1)) / H
                c = c + np.where(gap > ADD_HULL_CAP, INF / 10, 0.0).reshape(J1, J2)
        return c, lf, new_hull
    for fi, (c, lf, nh) in zip(range(n), add_pmap(frame_cost, range(n))):
        cost[fi] = c; left[fi] = lf
        if nh is not None: hulls[nh[0]] = nh[1]
    cost += ADD_CUT_COST * left
    best = cost[0].copy(); back = np.zeros((n, J1, J2), np.int8); moves = [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)]
    for fi in range(1, n):
        nb = np.full((J1, J2), np.inf); arg = np.zeros((J1, J2), np.int8)
        for mi, (d1, d2) in enumerate(moves):      # state (i, j) comes from (i - d1, j - d2)
            cand = np.full((J1, J2), np.inf)
            src = best[max(0, -d1):J1 - max(0, d1), max(0, -d2):J2 - max(0, d2)]
            cand[max(0, d1):J1 - max(0, -d1), max(0, d2):J2 - max(0, -d2)] = src + 5000.0 * (abs(d1) * ADD_SHIFT_STEP + abs(d2) * ADD_SHIFT_SIDE_STEP)
            m = cand < nb; nb = np.where(m, cand, nb); arg = np.where(m, mi, arg).astype(np.int8)
        best = nb + cost[fi]; back[fi] = arg
    k1, k2 = np.unravel_index(int(np.argmin(best)), best.shape); path = np.zeros((n, 2)); idx = np.zeros((n, 2), int)
    for fi in range(n - 1, 0, -1):
        path[fi] = (S1[k1], S2[k2]); idx[fi] = (k1, k2); d1, d2 = moves[int(back[fi][k1, k2])]; k1 -= d1; k2 -= d2
    path[0] = (S1[k1], S2[k2]); idx[0] = (k1, k2)
    return path, float(max(left[fi][idx[fi][0], idx[fi][1]] for fi in range(n))), e_lat


def add_pmap(fn, items):
    """[fn(x) for x in items], the items spread over worker processes (every item alone: the same numbers); in a row when there are few items or one processor"""
    items = list(items); k = min(len(items), os.cpu_count() or 1)
    if len(items) < 24 or k < 2: return [fn(x) for x in items]
    out = [None] * len(items)
    for part in add_parallel([(lambda ix=list(range(i, len(items), k)): [(j, fn(items[j])) for j in ix]) for i in range(k)]):
        for j, v in part: out[j] = v
    return out


def add_lift_pts(fk, FR, sub_, vs, r, att_bone, memo, fi):
    """(world points of the root's mesh, its joint, the attach bone's rotation) in frame index fi; kept in memo, which belongs to one root and one animation of the body"""
    pc = memo.setdefault("pts", {})
    if fi not in pc:
        R, T = fk.pose(FR[fi]); pc[fi] = (np.concatenate([vis_v(R[b], T[b], v) for b, v in zip(sub_, vs) if len(v)]), T[r], R[att_bone])
    return pc[fi]


def add_lift_path(fk, FR, sub_, vs, r, att_bone, lim, Ls, step, free, extra=None, band=None, ax_loc=None, memo=None):
    """The floor lift of one root as ONE smooth path: an angle per frame (whole degrees, on a circle) about the torso's own side-to-side axis, where the
    root's whole turn between two frames (flap and lift together) stays within `step` degrees (the donor's own largest step in a clip). Among the paths
    that are clear of the floor in every frame it takes the smallest total lift. When the floor-clear angles of two frames lie too far apart to reach
    within `step` (a body that lands so that the piece is under it, then rolls off), no such path exists: then the piece dips as little as possible
    into the floor instead of jumping. `free` units of dip count as clear (ADD_DIP_FREE x body height). Returns (angle per frame, units below the floor in the worst frame)."""
    th = np.arange(-180.0, 180.0); K = len(th); n = len(FR); rad = np.radians(th); c, s = np.cos(rad), np.sin(rad); C = 1 - c
    flip = np.array([-1.0, 1.0, -1.0]); ax_loc = np.array([1.0, 0.0, 0.0]) if ax_loc is None else ax_loc
    memo = {} if memo is None else memo; mk = ("ax",) + tuple(np.round(ax_loc, 6)) + (round(float(step), 6),)
    W = ADD_LIFT_W; ds = np.arange(-W, W + 1)
    if mk not in memo:      # the same axis is asked again with the cut term: the floor distances and the allowed turns stay
        raw = np.zeros((n, K))
        for fi in range(n):
            pts, piv, Ra = add_lift_pts(fk, FR, sub_, vs, r, att_bone, memo, fi)
            w = (pts - piv) * flip; x, y, z = Ra @ ax_loc
            row = np.stack([y * x * C + z * s, c + y * y * C, y * z * C - x * s], 1)      # row 1 of the turn by every grid angle
            raw[fi] = np.maximum(0.0, piv[1] + (w @ row.T).max(0) - lim[fi])
        Rd = np.array([rot_axis(ax_loc, math.radians(float(d))) for d in ds])
        allowed = np.empty((n - 1, len(ds)), bool)
        for fi in range(n - 1):
            tr = np.einsum("dii->d", (Ls[fi].T @ Rd) @ Ls[fi + 1]); allowed[fi] = np.degrees(np.arccos(np.clip((tr - 1) / 2, -1, 1))) <= max(step, 1.0) + 0.01
        memo[mk] = (raw, allowed)
    raw, allowed = memo[mk]
    INF = 1e18; ks = np.arange(K)
    ex = np.zeros((n, K)) if extra is None else extra
    bm = np.ones((n, K), bool) if band is None else np.abs((th[None, :] - band[:, None] + 180.0) % 360.0 - 180.0) <= ADD_TURN_BAND      # only angles near the path without the cut term
    def run(soft):
        cost = np.where((soft | (raw[0] <= free)) & bm[0], np.abs(th) + ADD_LIFT_DIP * raw[0] + ex[0], INF); back = np.zeros((n, K), np.int16)
        for fi in range(1, n):
            rows = np.nonzero(allowed[fi - 1])[0]
            feas = (soft | (raw[fi] <= free)) & bm[fi]; dests = np.nonzero(feas)[0]      # only the states of this frame that are allowed at all are worked out
            best = np.full(K, INF); arg = np.zeros(K, np.int16)
            if len(dests):
                C = cost[(dests[None, :] - ds[rows][:, None]) % K] + 0.05 * np.abs(ds[rows])[:, None]      # the grid is a circle: state k comes from state k - d
                a = C.argmin(0); best[dests] = C[a, np.arange(len(dests))]; arg[dests] = ds[rows][a]; dead = best >= INF; best[dead] = INF; arg[dead] = 0
            cost = np.where(feas, best + np.abs(th) + ADD_LIFT_DIP * raw[fi] + ex[fi], INF); back[fi] = arg
            if cost.min() >= INF / 2: return None
        k = int(np.argmin(cost)); path = np.zeros(n)
        for fi in range(n - 1, 0, -1): path[fi] = th[k]; k = (k - int(back[fi][k])) % K
        path[0] = th[k]; return path
    path = run(False)
    if path is None: path = run(True)
    return path, float(max(raw[fi][int(path[fi] + 180) % K] for fi in range(n)))


def add_cut_extra(fk, FR, sub_, vs, r, att_bone, grids, H, allow_cut, frames, ax_loc=None):
    """(frames x 360 angles) cost of the cut into the torso's mesh (beyond allow_cut body heights) when the whole root is turned about the torso's side-to-side
    axis by that angle (-180..179), for the frames in `frames` (the others cost nothing: the outward slide takes care of them)"""
    deg = np.arange(-180.0, 180.0); dc = np.arange(-180.0, 181.0, ADD_CUT_ANGLE_STEP); th = np.radians(dc); c, sn = np.cos(th), np.sin(th); n = len(FR); out = np.zeros((n, len(deg))); ax_loc = np.array([1.0, 0.0, 0.0]) if ax_loc is None else ax_loc
    for fi in frames:
        R, T = fk.pose(FR[fi]); pts = np.concatenate([vis_v(R[b], T[b], v) for b, v in zip(sub_, vs) if len(v)]); piv = T[r]; w = (pts - piv) * ADD_FLIP
        a = R[att_bone] @ ax_loc; Kx = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
        Rk = c[:, None, None] * np.eye(3) + sn[:, None, None] * Kx + (1 - c)[:, None, None] * np.outer(a, a)
        P = np.einsum("kij,nj->kni", Rk, w) * ADD_FLIP + piv
        dep = add_depth_at(grids, R, T, P.reshape(-1, 3)).reshape(len(th), -1).max(1) / H
        out[fi] = np.interp(deg, dc, ADD_CUT_COST * np.maximum(0.0, dep - allow_cut))      # computed every few degrees, in between a straight line (the slide afterwards uses the exact cut)
    return out


ADD_POLISH_ROUNDS = 3
ADD_POLISH_STRIDE = 3      # frames: the polish measures every third frame, and every frame around a measured one that comes within ADD_POLISH_WINDOW of the allowance
ADD_POLISH_WINDOW = 0.006      # body heights
ADD_POLISH_CANDS = [(a * 0.01, b * 0.02, c * 0.02) for a in range(0, 10) for b in range(0, 5) for c in range(-3, 4)]      # (rear, side, up) in body heights
ADD_POLISH_CANDS.sort(key=lambda c: (c[0] ** 2 + c[1] ** 2 + c[2] ** 2, abs(c[2]), c[1]))      # the smallest slides first
ADD_TURN_DEGS = [sg * d for d in (2, 4, 6, 9, 12, 16) for sg in (1, -1)]      # degrees: turns about the joint tried when no slide clears a frame, smallest first
ADD_TURN_SLOPE = 0.5      # degrees per frame: how fast such a turn ramps in and out (the donor's step limit has room for it)
ADD_E_UP = np.array([0.0, 1.0, 0.0])      # the torso's up axis in the attach bone's frame


def add_true_polish(fk, FR, roots, kids, vs_of, att_bone, e_loc, e_lat, lim, grids, body, bverts, bfaces, H, allow_cut, new, log, hulls=None, curL=None, rootL=None):
    """The last word on the torso cut, measured with the SAME real-mesh ray vote the test uses (fuse_mesh_cut.true_cut), on the few wing points near the torso's shell
    (the voxel map the slide above searched with only approximates that vote). Per added root alone: in every frame where its points cut deeper than allow_cut, the smallest
    further slide (rear first, then side) that clears it without lifting its joint further than ADD_HULL_CAP outside the torso's convex hull and without taking it lower
    than it was; the needed slides are then widened so they change by at most one grid step (ADD_SHIFT_STEP) per frame. Up to ADD_POLISH_ROUNDS rounds. Returns (fk, excess left in body heights).
    Where no slide clears a frame (the joint already lies at its hull cap, so moving it any further would pull the wing off the body), the root turns about its joint instead
    (the joint stays; ADD_TURN_DEGS about the first four ADD_TURN_AXES, smallest first, not into the floor; the turn ramps in and out at ADD_TURN_SLOPE degrees per frame); curL = each root's local turns per frame (changed here), rootL = (those before the lift, euler keys' parent data, bone) per root.
    Speed: all roots of a wing are measured in one call per frame, the torso's world triangles and a root's measured cuts are kept between the rounds (a root's cut only changes
    in the frames where its own slide changed), and the ray vote (true_cut_fast) stops early where it is settled."""
    from scipy.spatial import ConvexHull
    from fuse_mesh_cut import uniq_tris, true_cut_fast as true_cut
    tri = {b: uniq_tris(bverts[b], np.array([f[:3] for f in bfaces[b]], int)) for b in body if len(bverts[b])}; tri = {b: t for b, t in tri.items() if len(t)}
    n = len(FR); left = 0.0; meas = {r: {} for r in roots}; twc = {}; flip = ADD_FLIP
    hulls = {} if hulls is None else hulls
    def tw_at(fi, R, T):
        if fi not in twc: twc[fi] = np.concatenate([vis_v(R[b], T[b], bverts[b])[tri[b]] for b in tri])
        return twc[fi]
    def pts_of(r, R, T): return np.concatenate([vis_v(R[b], T[b], vs_of[b]) for b in kids[r] if len(vs_of[b])])
    def measure_calc(fi, rs):
        R, T = fk.pose(FR[fi]); tw = tw_at(fi, R, T); pns = []
        for r in rs: pts = pts_of(r, R, T); pns.append(pts[add_near_shell(grids, R, T, pts)])
        allp = np.concatenate(pns); d = true_cut(allp, tw) if len(allp) else np.zeros(0); o = 0; got = {}
        for r, pn in zip(rs, pns): got[r] = float(d[o:o + len(pn)].max()) / H if len(pn) else 0.0; o += len(pn)
        return got
    def measure(fi, rs):
        rs = [r for r in rs if fi not in meas[r]]
        if rs:
            for r, v in measure_calc(fi, rs).items(): meas[r][fi] = v
    def measure_all(frames, rs):
        """the same as measure() for many frames, spread over worker processes (every frame is measured alone, so the numbers are the same)"""
        todo = [fi for fi in frames if any(fi not in meas[r] for r in rs)]
        if len(todo) < 24:
            for fi in todo: measure(fi, rs)
            return
        k = min(len(todo), os.cpu_count() or 1); chunks = [todo[i::k] for i in range(k)]
        def job(ch): return lambda: [(fi, measure_calc(fi, [r for r in rs if fi not in meas[r]])) for fi in ch]
        for part in add_parallel([job(ch) for ch in chunks]):
            for fi, got in part:
                for r, v in got.items(): meas[r][fi] = v
    for rnd in range(ADD_POLISH_ROUNDS):
        left = 0.0; changed = False
        for r in roots:
            need = np.zeros((n, 3)); bad = 0; seen = meas[r]; turns = {}
            measure_all(range(0, n, ADD_POLISH_STRIDE), roots)
            for fi in [f for f, c in sorted(seen.items()) if c > allow_cut - ADD_POLISH_WINDOW]:      # the frames next to one that is (nearly) over are measured too
                for g in range(max(0, fi - ADD_POLISH_STRIDE + 1), min(n, fi + ADD_POLISH_STRIDE)): measure(g, [r])
            for fi in sorted(seen):
                if seen[fi] <= allow_cut: continue
                R, T = fk.pose(FR[fi]); pts = pts_of(r, R, T); pn = pts[add_near_shell(grids, R, T, pts)]; tw = tw_at(fi, R, T)
                dr = vis_v(R[att_bone], np.zeros(3), e_loc[None])[0] * H; dl = vis_v(R[att_bone], np.zeros(3), e_lat[None])[0] * H; du = vis_v(R[att_bone], np.zeros(3), ADD_E_UP[None])[0] * H
                if fi not in hulls:
                    try:
                        hv = np.concatenate([vis_v(R[b], T[b], bverts[b][ConvexHull(bverts[b]).vertices] if len(bverts[b]) > 4 else bverts[b]) for b in body if len(bverts[b])]); hulls[fi] = ConvexHull(hv).equations
                    except Exception: hulls[fi] = None
                eq = hulls[fi]
                y0 = float(pts[:, 1].max()) - lim[fi]; ymax = max(y0, ADD_DIP_FREE * H); best = None
                for i0 in range(0, len(ADD_POLISH_CANDS), 16):
                    cs = ADD_POLISH_CANDS[i0:i0 + 16]; sh = np.array([c[0] * dr + c[1] * dl + c[2] * du for c in cs])
                    d = true_cut((pn[None] + sh[:, None, :]).reshape(-1, 3), tw).reshape(len(cs), -1).max(1) / H
                    for k, c in enumerate(cs):
                        if y0 + sh[k][1] > ymax: continue
                        if eq is not None and float(np.maximum(0.0, ((T[r] + sh[k]) @ eq[:, :3].T + eq[:, 3]).max())) / H > ADD_HULL_CAP: continue
                        if best is None or d[k] < best[0] - 1e-9: best = (float(d[k]), c)
                        if d[k] <= allow_cut: break
                    if best is not None and best[0] <= allow_cut: break
                if (best is None or best[0] > allow_cut) and curL is not None:      # no slide clears it: turn the root about its joint (the joint itself stays where it is)
                    piv = T[r]; tbest = None
                    for deg in ADD_TURN_DEGS:
                        for ai, axv in enumerate(ADD_TURN_AXES[:4]):
                            rm = rot_axis(R[att_bone] @ axv, math.radians(deg)); pr = piv + ((pts - piv) * flip @ rm.T) * flip
                            if float(pr[:, 1].max()) - lim[fi] > ymax: continue
                            nr_ = add_near_shell(grids, R, T, pr); dd = float(true_cut(pr[nr_], tw).max()) / H if nr_.any() else 0.0
                            if tbest is None or dd < tbest[0] - 1e-9: tbest = (dd, ai, deg)
                            if dd <= allow_cut: break
                        if tbest is not None and tbest[0] <= allow_cut: break
                    if tbest is not None and (best is None or tbest[0] < best[0]):
                        turns[fi] = tbest[1:]; bad += 1; left = max(left, tbest[0] - allow_cut); continue
                if best is None: left = max(left, 1.0); continue
                need[fi] = best[1]
                if best[0] > allow_cut: left = max(left, best[0] - allow_cut)
                bad += 1
            if not bad: continue
            if turns:      # each needed turn ramps in and out along a straight line (ADD_TURN_SLOPE degrees per frame); per axis one layer, the largest turn of a frame wins
                Ls_r = list(curL[r]); idx = np.arange(n); Pt = rootL[r][1]; ni = rootL[r][2]
                for ai in sorted({v[0] for v in turns.values()}):
                    ang = np.zeros(n)
                    for fj, (a_, dg) in turns.items():
                        if a_ != ai: continue
                        ct = dg * np.maximum(0.0, 1.0 - ADD_TURN_SLOPE * np.abs(idx - fj) / abs(dg)); ang = np.where(np.abs(ct) > np.abs(ang), ct, ang)
                    for fi in range(n):
                        if abs(ang[fi]) < 1e-9: continue
                        Rp = fk.bone(FR[fi], att_bone)[0]; Ls_r[fi] = Rp.T @ rot_axis(Rp @ ADD_TURN_AXES[ai], math.radians(float(ang[fi]))) @ Rp @ Ls_r[fi]
                curL[r] = Ls_r; ch2 = add_euler_keys(Ls_r, Pt, FR); new["bones"][ni]["anim"]["ch2"] = ch2 + [ch2[-1][:3] + [SENT]]; seen.clear()
                log.append("  added root %d: true-mesh polish round %d: turned about its joint in %d frames, at most %.0f deg" % (r, rnd + 1, len(turns), max(abs(v[1]) for v in turns.values())))
                fk = fk.derive(roots); changed = True
            if not np.abs(need).max() > 0: continue
            ext = np.zeros((n, 3)); idx = np.arange(n)
            for fj in np.nonzero(np.abs(need).max(1) > 0)[0]:      # each needed slide fades out along a straight line, one grid step per frame; per component the largest wins
                ct = need[fj][None] * np.maximum(0.0, 1.0 - ADD_SHIFT_STEP * np.abs(idx - fj)[:, None] / float(np.abs(need[fj]).max()))
                ext = np.where(np.abs(ct) > np.abs(ext), ct, ext)
            an = new["bones"][r]["anim"]; old = an["ch1"]
            base1 = [np.array(k[:3], float) for k in old[:n]] if len(old) - 1 == n else [np.array(old[0][:3], float)] * n
            c1 = [[int(round(x)) for x in c + float(e[0]) * H * e_loc + float(e[1]) * H * e_lat + float(e[2]) * H * ADD_E_UP] + [f] for c, e, f in zip(base1, ext, FR)]; an["ch1"] = c1 + [c1[-1][:3] + [SENT]]
            for fi in range(n):      # only the frames where this root's slide changed need measuring again
                if len(old) - 1 != n or [int(x) for x in old[fi][:3]] != c1[fi][:3]: seen.pop(fi, None)
            fk = fk.derive(roots); changed = True
            log.append("  added root %d: true-mesh polish round %d: %d frames needed a further slide, at most %.3f rear / %.3f side / %.3f up body heights" % (r, rnd + 1, bad, ext[:, 0].max(), ext[:, 1].max(), np.abs(ext[:, 2]).max()))
        if not changed: break
    return fk, left


def add_parallel(jobs):
    """the results of the zero-argument functions `jobs`, in order: each worked out in its own forked process (at most one per processor at a time) where that is possible, else one
    after the other in this process (the same numbers; a failing job then raises its own error here). A worker hands its result back through a temporary file and leaves with os._exit."""
    n = len(jobs); cpu = os.cpu_count() or 1
    if n < 2 or cpu < 2 or not hasattr(os, "fork"): return [j() for j in jobs]
    import tempfile
    d = tempfile.mkdtemp(prefix="addpar_"); res = [None] * n; running = {}; nxt = 0
    try:
        while nxt < n or running:
            while nxt < n and len(running) < cpu:
                path = os.path.join(d, "%d.pkl" % nxt); sys.stdout.flush(); sys.stderr.flush(); pid = os.fork()
                if pid == 0:
                    code = 1
                    try:
                        with open(path, "wb") as fh: pickle.dump(jobs[nxt](), fh, protocol=pickle.HIGHEST_PROTOCOL)
                        code = 0
                    finally: os._exit(code)
                running[pid] = (nxt, path); nxt += 1
            pid, status = os.wait(); i, path = running.pop(pid)
            if status != 0: raise OSError("a worker process failed")
            with open(path, "rb") as fh: res[i] = pickle.load(fh)
        return res
    except (OSError, EOFError, pickle.UnpicklingError):
        for pid in list(running):
            try: os.kill(pid, 9); os.waitpid(pid, 0)
            except OSError: pass
        return [j() for j in jobs]
    finally: shutil.rmtree(d, ignore_errors=True)


_ADD_LIM = {}


def add_floor_limits(bm_base, FR, an_floor, H):
    """per frame: the lowest point (largest y) of the base's own body in that frame (but never above the floor an_floor) plus ADD_FLOOR_SLACK x H; the same for every piece added to this base, so kept"""
    key = (id(bm_base), tuple(FR[:1]), len(FR), float(an_floor), float(H))
    if key in _ADD_LIM and _ADD_LIM[key][0] is bm_base: return list(_ADD_LIM[key][1])
    bfk = FK(bm_base); bverts = [np.array(b["verts"], float).reshape(-1, 3) for b in bm_base["bones"]]

    def low(f):
        R, T = bfk.pose(f)
        return max([an_floor] + [float(vis_v(R[i], T[i], v)[:, 1].max()) for i, v in enumerate(bverts) if len(v)]) + ADD_FLOOR_SLACK * H
    lim = add_pmap(low, FR)
    _ADD_LIM[key] = (bm_base, list(lim)); return lim


def add_lift(new, bm_base, att_bone, roots, kids, rootL, FR, an_floor, H, log, rlim, body=(), e_loc=None, allow=None):
    """Nothing below the floor: where the added bones would hang lower than the base's own lowest point in that frame (a body knocked onto its back
    puts a tail into the floor), turn each root about its joint, around the torso's own side-to-side axis, by the smallest angle that lifts it clear.
    The angles are widened by ADD_LIFT_K frames each way and smoothed over the same width (so never below what is needed). Returns {root: (frames, max deg)}."""
    fk = FK(new); lim = add_floor_limits(bm_base, FR, an_floor, H)
    out = {}; curL = {}; ax_loc = np.array([1.0, 0.0, 0.0]); K = ADD_LIFT_K; flip = np.array([-1.0, 1.0, -1.0])
    grids = add_depth_grids(new, list(body), H) if (allow is not None and len(body) and e_loc is not None) else []
    axes = ADD_TURN_AXES if grids else ADD_TURN_AXES[:1]
    inf = {}      # per root: (its bones, their meshes, the memo of its floor distances, the frames where it hangs below the floor)
    for r in roots:
        sub_ = kids[r]; vs = [np.array(new["bones"][b]["verts"], float).reshape(-1, 3) for b in sub_]; memo = {}
        inf[r] = (sub_, vs, memo, [fi for fi in range(len(FR)) if float(add_lift_pts(fk, FR, sub_, vs, r, att_bone, memo, fi)[0][:, 1].max()) > lim[fi]])
    def axis_eval(r, ai):
        """(angle per frame, floor dip, cut beyond allowed) of root r's lift about turn axis ai"""
        sub_, vs, memo, late = inf[r]; axv = axes[ai]
        a_ang, a_dep = add_lift_path(fk, FR, sub_, vs, r, att_bone, lim, rootL[r][0], rlim.get(r, 1.0), ADD_DIP_FREE * H, ax_loc=axv, memo=memo)
        a_cut = 0.0
        if grids:      # a lifted root must not turn into the torso: among the lifts about this axis, the one that cuts least (the slide below takes the rest)
            extra = add_cut_extra(fk, FR, sub_, vs, r, att_bone, grids, H, allow[0], late, axv)
            if extra[np.arange(len(FR)), (np.round(a_ang).astype(int) + 180) % 360].max() > 0:
                b_ang, b_dep = add_lift_path(fk, FR, sub_, vs, r, att_bone, lim, rootL[r][0], rlim.get(r, 1.0), ADD_DIP_FREE * H, extra, None, axv, memo)
                if b_dep <= a_dep + 1e-9: a_ang, a_dep = b_ang, b_dep
            a_cut = float(extra[np.arange(len(FR)), (np.round(a_ang).astype(int) + 180) % 360].max()) / ADD_CUT_COST
        return a_ang, a_dep, a_cut
    def judged(v): return not (v[1] > ADD_FLOOR_SLACK * H + 1e-9) and v[2] <= ADD_AXIS_OK      # the same test as the axis loop below uses to stop
    res = {r: {} for r in roots}; todo = [r for r in roots if inf[r][3]]
    for ai in range(len(axes)):      # the axes are worked out in several processes at once, the first axis of every root first, then (only for the roots that need it) the next ones
        if not todo: break
        for r, v in zip(todo, add_parallel([(lambda r=r, ai=ai: axis_eval(r, ai)) for r in todo])): res[r][ai] = v
        todo = [r for r in todo if not judged(res[r][ai])]
        if len(todo) and ai + 1 < len(axes):      # spread the rest of the axes of the roots still searching over the processes in one go
            rest = [(r, aj) for r in todo for aj in range(ai + 1, len(axes))]
            for (r, aj), v in zip(rest, add_parallel([(lambda r=r, aj=aj: axis_eval(r, aj)) for r, aj in rest])): res[r][aj] = v
            break
    for r in roots:
        sub_, vs, memo, late = inf[r]
        def lowest(fi, deg, sg, axis=None):
            R, T = fk.pose(FR[fi]); pts = np.concatenate([vis_v(R[b], T[b], v) for b, v in zip(sub_, vs) if len(v)]); piv = T[r]
            if abs(deg) > 1e-9:
                w = (pts - piv) * flip; pts = piv + (w @ rot_axis(R[att_bone] @ ax_loc if axis is None else axis, sg * math.radians(deg)).T) * flip
            return float(pts[:, 1].max())
        alt = {}
        if not late: curL[r] = rootL[r][0]; continue
        best = None
        for ai, axv in enumerate(axes):
            a_ang, a_dep, a_cut = res[r][ai] if ai in res[r] else axis_eval(r, ai)
            key = (a_dep > ADD_FLOOR_SLACK * H + 1e-9, round(a_dep, 4), round(a_cut, 3), float(np.abs(a_ang).mean()))      # clear of the floor first, then cut least, then turn least
            if grids: log.append("  added root bone %d, turn axis %s: floor dip %.4f, cut beyond allowed %.4f, mean turn %.1f deg" % (r, list(np.round(axv, 2)), a_dep / H, a_cut, key[3]))
            if best is None or key < best[0]: best = (key, a_ang, a_dep, axv)
            if not key[0] and a_cut <= ADD_AXIS_OK: break      # clear of the floor and (all but a sliver the slide takes) of the torso about this axis: the others are not needed
        _, ang, dep, ax_use = best
        if dep > ADD_FLOOR_SLACK * H: log.append("  added root bone %d: the only floor-clear angles of some frames lie too far apart to reach smoothly; it dips at most %.1f units (%.4f body heights) below the floor instead of jumping" % (r, dep, dep / H))
        Ls, P_, ni = rootL[r]; Ls2 = []
        for fi, f in enumerate(FR):
            if fi in alt:
                Rp = fk.bone(f, att_bone)[0]; ax, dg = alt[fi]; Ls2.append(Rp.T @ rot_axis(ax, math.radians(dg)) @ Rp @ Ls[fi]); continue
            if abs(ang[fi]) < 1e-9: Ls2.append(Ls[fi]); continue
            Rp = fk.bone(f, att_bone)[0]
            Ls2.append(Rp.T @ rot_axis(Rp @ ax_use, math.radians(float(ang[fi]))) @ Rp @ Ls[fi])
        ch2 = add_euler_keys(Ls2, P_, FR); new["bones"][ni]["anim"]["ch2"] = ch2 + [ch2[-1][:3] + [SENT]]; curL[r] = Ls2
        out[ni] = ([f for fi, f in enumerate(FR) if abs(ang[fi]) > 1e-9 or fi in alt], float(max([np.abs(ang).max()] + [abs(v[1]) for v in alt.values()])))
        log.append("  added root bone %d: lifted clear of the floor in %d frames, at most %.0f deg" % (ni, len(out[ni][0]), out[ni][1]))
    shift = None
    if allow is not None and len(body) and e_loc is not None:      # then the wing slides out of the torso's mesh (one path for the whole wing), whatever the floor lift turned
        fk = fk.derive(roots)
        vs_of = {b: np.array(new["bones"][b]["verts"], float).reshape(-1, 3) for r in roots for b in kids[r]}
        bverts = {b: np.array(new["bones"][b]["verts"], float).reshape(-1, 3) for b in body}; hulls = {}
        path, left, e_lat = add_shift_path(fk, FR, roots, kids, vs_of, att_bone, e_loc, lim, grids, list(body), bverts, H, allow[0], allow[1], hulls)
        if path.max() > 1e-9:
            for r in roots:
                an = new["bones"][r]["anim"]; c1l = np.array(an["ch1"][0][:3], float)
                c1 = [[int(round(x)) for x in c1l + float(sv[0]) * H * e_loc + float(sv[1]) * H * e_lat] + [f] for sv, f in zip(path, FR)]; an["ch1"] = c1 + [c1[-1][:3] + [SENT]]
            fk = fk.derive(roots); mag = np.linalg.norm(path, axis=1); shift = dict(max_h=float(mag.max()), frames=[f for sv, f in zip(mag, FR) if sv > 1e-9], left=left)
            log.append("  added roots %s: slid out (along the torso's rear and side) in %d frames, at most %.3f body heights, to stay within what the donor's own wing allows (%.3f cut, %.3f joint; excess left %.4f)" % (list(roots), len(shift["frames"]), shift["max_h"], allow[0], allow[1], left))
        if len(roots) > 1 and left > 1e-4:      # a root of a fan still too deep in the torso (its mesh starts inside the shell): it alone slides further, each root on its own smooth path
            moved = []
            for r in roots:
                p2, left2, e_lat2 = add_shift_path(fk, FR, [r], kids, vs_of, att_bone, e_loc, lim, grids, list(body), bverts, H, allow[0], allow[1] if r == roots[0] else 9.0, hulls)
                if p2.max() <= 1e-9: continue
                an = new["bones"][r]["anim"]; c1 = [[int(round(x)) for x in np.array(k[:3], float) + float(sv[0]) * H * e_loc + float(sv[1]) * H * e_lat2] + [k[3]] for k, sv in zip(an["ch1"], p2)]
                an["ch1"] = c1 + [c1[-1][:3] + [SENT]]; fk = fk.derive(roots); moved.append(r)
                m2 = np.linalg.norm(p2, axis=1); log.append("  added root %d alone: slid a further %.3f body heights at most, in %d frames (excess left %.4f)" % (r, m2.max(), int((m2 > 1e-9).sum()), left2))
                left = min(left, left2) if len(moved) == 1 else left; shift = dict(shift or dict(max_h=0.0, frames=[], left=left), left=left, per_root=moved, max_h=max((shift or {}).get("max_h", 0.0), float(m2.max())))
        fk, left_t = add_true_polish(fk, FR, roots, kids, vs_of, att_bone, e_loc, e_lat, lim, grids, list(body), bverts, {b: new["bones"][b]["faces"] for b in body}, H, allow[0], new, log, hulls, curL, rootL)
        if left_t > 1e-4 and shift is not None: shift["left"] = left_t
    return out, shift


def add_piece(new, cur, da, da_use, mirrored, dbones, att_bone, targets, scale, sid, bm_base, log, body=(), allow=None):
    """Append the donor bones dbones (parents first) to `new` as new bones; roots hang on att_bone. targets: {donor root: world rest position of that root
    in the new model}. cur = analysis of `new` as it stands (the attach bone's frame). Returns the build_info entry."""
    dm = da.src.m; par = da.par; inset = set(dbones)
    FR = list(range(0, bm_base["total_frames"] + (1 if max(table_frames(bm_base)) >= bm_base["total_frames"] else 0)))
    gmap = add_frame_map(bm_base, dm, FR)
    first = len(new["bones"]); idx = {}
    steplim = add_step_limits(da, mirrored, dbones, dm)
    turns, cut = add_limit_steps({b: [add_local(da, mirrored, b, g) for g in gmap] for b in dbones}, dbones, steplim)
    Ra, Ta = cur.R[att_bone], cur.T[att_bone]
    Ps = {}; stats = dict(min_cosy=9.0); gauge = []; rootL = {}
    for b in dbones:
        isroot = par[b] not in inset; ni = first + len(idx); idx[b] = ni
        Peff = np.eye(3) if isroot else Ps[par[b]]
        M = Ra.T @ (np.eye(3) if par[b] < 0 else da_use.R[par[b]]) if isroot else None
        Ls = [Peff.T @ ((M @ Lr) if isroot else Lr) for Lr in turns[b]]
        Larr = np.array(Ls)
        def score(P_): return math.sqrt(max(0.0, 1 - float(np.max((Larr @ P_)[:, 2, 0] ** 2))))
        P_ = np.eye(3); sc = score(P_)
        if sc < 0.3:
            for Pc in CUBE:
                s2 = score(Pc)
                if s2 > sc + 1e-9: P_, sc = Pc, s2
            rng = np.random.RandomState(1)
            for it in range(400):
                sg = 0.5 * (1 - it / 400.0) + 0.02; Pc = P_ @ rot_axis(unit(rng.randn(3)), rng.randn() * sg); s2 = score(Pc)
                if s2 > sc + 1e-9: P_, sc = Pc, s2
        Ps[b] = P_; stats["min_cosy"] = min(stats["min_cosy"], sc)
        gauge.append(dict(bone=ni, donor_bone=b, P=P_.round(4).tolist(), min_cos_pitch=sc, M=None if M is None else M.round(6).tolist()))
        ch2 = add_euler_keys(Ls, P_, FR)
        if isroot: rootL[ni] = (Ls, P_, ni)
        if isroot:
            d = targets[b] - Ta; r = np.array([-d[0], d[1], -d[2]]); c1l = [int(round(x)) for x in Ra.T @ r]
            c1 = [c1l + [0], c1l + [SENT]]
        else:
            Pp = Ps[par[b]]; ks = [k for k in dm["bones"][b]["anim"]["ch1"] if k[3] != SENT]
            def tr(v3): return [int(round(x)) for x in Pp.T @ (np.array(v3[:3], float) * (MIRROR_X if mirrored else 1.0) * scale)]
            if len({tuple(k[:3]) for k in ks}) <= 1: c1l = tr(ks[0]); c1 = [c1l + [0], c1l + [SENT]]
            else:
                c1 = [tr(da.src.fk._at(da.src.fk.k1[b], g)) + [f] for f, g in zip(FR, gmap)]; c1.append(c1[-1][:3] + [SENT])
        vs, fcs, nrm = merged_verts(da_use, [b], [0], scale=scale, with_faces=True, P=P_)
        db = dm["bones"][b]
        new["bones"].append({"parent_slot": (att_bone + 1) if isroot else idx[par[b]] + 1, "verts": vs, "faces": fcs, "normals": nrm,
                             "anim_bin": db.get("anim_bin"), "mesh_bin": db.get("mesh_bin"),
                             "anim": {"ch1": c1, "ch2": ch2 + [ch2[-1][:3] + [SENT]], "ch3": [[4096, 4096, 4096, 0], [4096, 4096, 4096, SENT]]}, "_src": sid})
    if "num_bones" in new: new["num_bones"] = len(new["bones"])
    roots = [idx[b] for b in dbones if par[b] not in inset]
    kids = {r: [r] for r in roots}
    for b in dbones:
        if par[b] in inset:
            x = b
            while par[x] in inset: x = par[x]
            kids[idx[x]].append(idx[b])
    lifted, shift = add_lift(new, bm_base, att_bone, roots, kids, rootL, FR, cur.floor, cur.H, log, {idx[b]: steplim[b] for b in dbones if par[b] not in inset},
                             body, Ra.T @ np.array([0.0, 0.0, 1.0]), allow)
    log.append("  added %d bone(s) %s on bone %d (donor bones %s), scale %.4f, lowest cos(pitch) %.3f" % (len(dbones), [idx[b] for b in dbones], att_bone, list(dbones), scale, stats["min_cosy"]))
    return dict(new_bones=[idx[b] for b in dbones], donor_bones=list(dbones), attach_bone=att_bone, src=sid, gauge=gauge,
                roots=roots, mirrored=bool(mirrored), limited=[FR[i] for i in cut], shifted=shift, allowed=allow, lifted={str(k): dict(frames=v[0], max_deg=v[1]) for k, v in lifted.items()})


def add_validate(o):
    """a --add op in plain words (before any model is loaded)"""
    kind = o["part"]
    if not o.get("donor"): raise Stop("--add needs a --donor (the piece comes from it)")
    if kind == GENERIC:
        if o.get("attach_bone") in (None, ""): raise Stop("--part piece --add needs --attach-bone (the torso bone it hangs on)")
        if not o.get("donor_bones"): raise Stop("--part piece --add needs --donor-bones (bone numbers, like 1,2)")
        if o.get("base_bones") or o.get("side") or o.get("donor_side") or o.get("base_chain") or o.get("donor_chain"): raise Stop("--part piece --add takes --attach-bone and --donor-bones only")
    elif kind in ADD_KINDS:
        if o.get("base_bones") or o.get("donor_bones") or o.get("mirror") or o.get("base_chain") or o.get("attach_bone") not in (None, ""): raise Stop("--add %s takes a donor (and --side, --donor-side, --donor-chain, --size), nothing about torso bones" % kind)
        if o.get("side") and kind not in PAIRED: raise Stop("%s has no left and right" % kind)
        if o.get("donor_side") and not o.get("side"): raise Stop("--donor-side needs --side")
    else: raise Stop("--add is for tail, wings or a bone set (--part piece), not %s" % kind)


def add_plan(o, ba, da, who_b, who_d):
    """what one --add op puts on the torso: list of dict(side, dside, mirrored, dbones (parents first), kind)"""
    kind = o["part"]
    if kind == GENERIC:
        dch = bone_set_chain(da, parse_bone_list(o["donor_bones"], who_d), who_d)
        return [dict(side=None, dside=None, mirrored=False, dbones=order_bones(da.par, group_bones(dch)), kind=kind)]
    have = {sd for u in ba.units[kind] for sd in u["sides"]} if kind == "wings" else set()      # a torso with wings on one side only takes the other side
    if ba.units[kind] and not (kind == "wings" and o.get("side") in SIDES and o["side"] not in have):
        raise Stop("%s already has %s%s (found by position and chain structure): replace them with the %s row instead of adding%s" % (
            who_b, kind, (" on the %s side" % sorted(have)[0]) if len(have) == 1 else "", kind, ("; its other side can be added with --side") if len(have) == 1 else ""))
    if kind == "tail":
        ch = select(da, "tail", o.get("donor_chain"), who_d)[0]
        return [dict(side=None, dside=None, mirrored=False, dbones=order_bones(da.par, group_bones(ch)), kind=kind)]
    side = o.get("side"); dside = o.get("donor_side") or side
    if side:
        ch = select_side(da, "wings", o.get("donor_chain"), who_d, dside)[0]
        try: pair = [order_bones(da.par, group_bones(c))[0] for c in select(da, "wings", o.get("donor_chain"), who_d)]      # the donor's own two wing roots: one side takes the same spread as both
        except Stop: pair = None
        return [dict(side=side, dside=dside, mirrored=side != dside, dbones=order_bones(da.par, group_bones(ch)), kind=kind, pair_roots=pair)]
    chs = select(da, "wings", o.get("donor_chain"), who_d)
    return [dict(side=s_, dside=s_, mirrored=False, dbones=order_bones(da.par, group_bones(c)), kind=kind) for s_, c in zip(SIDES, chs)]


def add_run(new, ba, base, o, donor, da, size, sid0, sources, log):
    """build one --add op into `new`; returns the list of build_info entries (one per side)"""
    who_b, who_d = "base " + base.spec, "donor " + donor.spec
    plan = add_plan(o, ba, da, who_b, who_d)
    cur = snapshot_an(new, ba); cur.units = ba.units; cur.head_sub = ba.head_sub
    body = add_body_bones(ba); out = []
    S0 = ba.H / da.H
    if not (0.25 <= S0 <= 4.0): raise Stop("%s is %.2f times the height of %s: a piece from it cannot be scaled to this torso (limit 0.25 to 4)" % (who_d, da.H / ba.H, who_b))
    if o["part"] == "wings":
        dbody = add_body_bones(da)
        own = add_donor_embed(donor, da, [pl["dbones"] for pl in plan])      # the donor's own body: how deep its wings lie in it is how deep they may lie in the new torso
    for k, pl in enumerate(plan):
        da_use = mirror_an(da) if pl["mirrored"] else da
        scale = S0 * size; kind = pl["kind"]; db = pl["dbones"]; root = db[0]
        sid = "%s_%d" % (sid0, k); sources[sid] = donor
        if kind == GENERIC:
            att = int(o["attach_bone"])
            if not (0 <= att < len(new["bones"])): raise Stop("torso bone %d does not exist (the torso has %d bones)" % (att, len(new["bones"])))
            dp = da_use.par[root]; ref = da_use.T[dp] if dp >= 0 else np.concatenate([da_use.V[b] for b in add_body_bones(da) if len(da_use.V[b])]).mean(0)
            P = cur.T[att] + scale * (da_use.T[root] - ref)
            if len(cur.V[att]): P = cur.V[att][int(np.argmin(np.linalg.norm(cur.V[att] - P, axis=1)))].copy()      # the joint sits on the clicked bone's own mesh: its surface vertex nearest to the donor-relative target
            why = "attached to torso bone %d at the donor's own offset from its parent (x scale)" % att
        else:
            half = None; sign = 0
            if kind == "wings":
                xcd = add_band(da_use, dbody, "wings")[3]
                if len(plan) == 2: half = S0 * abs(float(da.T[plan[0]["dbones"][0]][0]) - float(da.T[plan[1]["dbones"][0]][0])) / 2
                elif pl.get("pair_roots") and len(pl["pair_roots"]) == 2: half = S0 * abs(float(da.T[pl["pair_roots"][0]][0]) - float(da.T[pl["pair_roots"][1]][0])) / 2
                else: half = S0 * abs(float(da_use.T[root][0]) - xcd)
                sign = LEFT_SIGN if pl["side"] == "left" else -LEFT_SIGN
            P, att, det = add_point(cur, body, kind, half, sign)
            why = "joint on the back of the torso (%s): centre line x %.0f, rear vertices %d" % ("lower back" if kind == "tail" else "upper back, wing half spread %.0f" % (half or 0), det["centre_x"], det["rear_n"])
        targets = {b: P + scale * (da_use.T[b] - da_use.T[root]) for b in db if da.par[b] not in set(db)}
        log.append("%s%s from %s: %s; joint %s" % (kind, (" " + pl["side"]) if pl["side"] else "", donor.spec, why, [round(float(x)) for x in P]))
        allow = None
        if kind == "wings":
            own_cut, own_joint = own[k]; allow = [own_cut + ADD_CUT_MARGIN, own_joint + ADD_JOINT_MARGIN]
            log.append("  the donor's own wing lies up to %.3f body heights deep in its body (root joint %.3f): allowed here %.3f and %.3f" % (own_cut, own_joint, allow[0], allow[1]))
        inf = add_piece(new, cur, da, da_use, pl["mirrored"], db, att, targets, scale, sid, base.m, log, body if kind == "wings" else (), allow)
        inf.update(add=True, kind=kind, side=pl["side"], donor_side=pl["dside"], donor=donor.spec, donor_path=donor.path, size=size, auto_scale=S0, scale=scale,
                   joint=[float(x) for x in P], donor_height=float(da.H), torso_height=float(ba.H))
        out.append(inf)
        cur = snapshot_an(new, ba); cur.units = ba.units; cur.head_sub = ba.head_sub
    return out


# ---------------------------------------------------------------- numbers of an added piece
ADD_FLOOR_SLACK = 0.002


def add_numbers(new, an_n, base, an_b, info, add, tf, li_b):
    """the numbers of one added piece (units; H = the torso's body height): joint gap, size against the donor's own body, follow error, cut into the body,
    lowest point. new = Src of the finished model."""
    H = an_b.H; nb = add["new_bones"]; att = add["attach_bone"]
    body = [b for b in add_body_bones(an_b)]
    bv = np.concatenate([an_n.V[b] for b in body]); pv = np.concatenate([an_n.V[b] for b in nb if len(an_n.V[b])])
    out = dict(kind=add["kind"], side=add["side"], bones=nb, attach_bone=att, mirrored=add["mirrored"])
    roots = add["roots"]
    # joint gap: first-bone origin to the nearest body vertex, at every table frame (the root rides its attach bone, so it must stay put)
    def near(f):
        R, T = new.fk.pose(f)
        bvf = np.concatenate([vis_v(R[b], T[b], np.array(new.m["bones"][b]["verts"], float).reshape(-1, 3)) for b in body if len(new.m["bones"][b]["verts"])])
        return max(float(np.min(np.linalg.norm(bvf - T[r], axis=1))) for r in roots)
    from scipy.spatial import ConvexHull
    heq = ConvexHull(bv).equations
    def hull_gap(f):
        R, T = new.fk.pose(f)
        bvf = np.concatenate([vis_v(R[b], T[b], np.array(new.m["bones"][b]["verts"], float).reshape(-1, 3)) for b in body if len(new.m["bones"][b]["verts"])])
        h = ConvexHull(bvf).equations
        return max(max(0.0, float(np.max(h[:, :3] @ T[r] + h[:, 3]))) for r in roots)
    gaps = [hull_gap(f) for f in tf[::max(1, len(tf) // 12)]]
    out["gap"] = max(gaps); out["gap_rest"] = hull_gap(an_n.rf); out["gap_heights"] = out["gap"] / H; out["nearest_vertex"] = near(an_n.rf)
    # size against the donor's own body: (piece box length / body height) new over donor; 1.0 = same proportion
    dm = load_model(add["donor"]); da = analyse(dm, units=False)
    en = mesh_box(an_n, nb)[0]; ed = mesh_box(da, add["donor_bones"])[0]
    out["size_ratio"] = float((en / H) / (ed / da.H)); out["scale"] = add["scale"]
    # follow error: the world turn of every new bone against the donor's own motion at the mapped frame (read from the donor, not from the build)
    gm = add_frame_map(base.m, dm.m, tf); gauge = {g["bone"]: g for g in add["gauge"]}; worst = 0.0
    dpar = dm.fk.par; inset = set(add["donor_bones"]); Mx = np.diag(MIRROR_X)
    lifted = {f for v in add.get("lifted", {}).values() for f in v["frames"]}; out["lifted_frames"] = len(lifted); out["lift_max_deg"] = max([v["max_deg"] for v in add.get("lifted", {}).values()] + [0.0])
    limited = set(add.get("limited", [])); out["limited_frames"] = len(limited)
    for f, g in zip(tf, gm):
        if f in lifted or f in limited: continue
        Rn, _ = new.fk.pose(f); W = {}
        for ni, b in zip(nb, add["donor_bones"]):
            L = add_local(dm, add["mirrored"], b, g); gg = gauge[ni]
            if dpar[b] not in inset:
                Rp = Rn[att]; Md = np.array(gg["M"]); W[b] = Rp @ Md @ L
            else: W[b] = W[dpar[b]] @ L
            worst = max(worst, stp(Rn[ni] @ np.array(gg["P"]).T, W[b]))
    out["follow_max_deg"] = worst
    # cut into the body: share of the piece's vertices inside the torso's convex hull and the deepest one
    try:
        eq = ConvexHull(bv).equations; dep = -np.max(pv @ eq[:, :3].T + eq[:, 3], axis=1)
        out["inside_share"] = float((dep > 0).mean()); out["max_depth"] = float(max(0.0, dep.max())); out["max_depth_heights"] = out["max_depth"] / H
    except Exception: out["inside_share"] = out["max_depth"] = out["max_depth_heights"] = None
    # nothing below the floor: at every table frame the piece hangs no lower than the base's own lowest point in that frame (or its idle floor)
    worst = -1e18; low = -1e18; bfk = base.fk
    bv = [np.array(x["verts"], float).reshape(-1, 3) for x in base.m["bones"]]
    for f in tf:
        R, T = new.fk.pose(f); Rb, Tb = bfk.pose(f)
        lim = max([li_b] + [float(vis_v(Rb[i], Tb[i], v)[:, 1].max()) for i, v in enumerate(bv) if len(v)])
        for b in nb:
            v = np.array(new.m["bones"][b]["verts"], float).reshape(-1, 3)
            if len(v):
                y = float(vis_v(R[b], T[b], v)[:, 1].max()); low = max(low, y); worst = max(worst, y - lim)
    out["lowest"] = low; out["below_floor"] = worst; out["below_floor_ok"] = bool(worst <= (ADD_FLOOR_SLACK + ADD_DIP_FREE) * H + 1.0)
    return out


def add_report(out_id, info, base):
    """numbers of every added piece of a finished build (what --check prints, and what the tests read)"""
    new = Src(); new.spec = out_id; new.path = FUS + "/%s/anim.json" % out_id; new.m = json.load(open(new.path)); new.fk = FK(new.m); new.tex = None
    an_n = analyse(new, units=False); an_b = analyse(base); tf = table_frames(base.m)
    li_b = float(an_b.floor)
    return [add_numbers(new, an_n, base, an_b, info, a, tf, li_b) for a in info.get("adds", [])]


def main(argv):
    top, ops = parse_args(argv)
    if not top["out"]: raise Stop("--out <new id> is required")
    if not (top["out"].startswith("m") and top["out"][1:4].isdigit()): raise Stop("--out must look like m990xyz1")
    outdir = FUS + "/" + top["out"]
    if top["check_only"]:
        info = json.load(open(outdir + "/build_info.json")); base = load_model(info["base"])
        run_checks(top["out"], outdir + "/anim.json", info, base, engine=not top["nocheck_engine"], use_cache=not top["nocache"]); return
    if not top["base"]: raise Stop("--base is required")
    adds = [o for o in ops if o.get("add")]; ops = [o for o in ops if not o.get("add")]
    for o in adds:
        if o.get("part") not in ADD_KINDS + (GENERIC,): raise Stop("--add is for tail, wings or a bone set (--part piece), not %s" % o.get("part"))
        o["size"] = parse_size(o.get("size")); add_validate(o)
    if not ops and not adds: raise Stop("give at least one --part <kind> --donor <folder>")
    for o in ops:
        if o.get("part") not in KINDS + (GENERIC,): raise Stop("--part must be one of %s (got %s)" % (", ".join(KINDS + (GENERIC,)), o.get("part")))
        o["size"] = parse_size(o.get("size")); o["own"] = not o.get("donor")
        if o["own"]:
            # JOB 1: no donor = the torso's OWN piece, only its size changes (a part, or any connected bone set for --part piece)
            if abs(o["size"] - 1.0) < 1e-9: raise Stop("every --part needs a --donor (or a --size other than 1 for the torso's own piece, which only changes its size)")
            if o["part"] == GENERIC and not o.get("base_bones"): raise Stop("--part piece needs --base-bones (bone numbers, like 17,18)")
            if o.get("donor_bones") or o.get("mirror") or o.get("donor_side") or o.get("donor_chain") or (o["part"] != GENERIC and o.get("base_bones")) or (o["part"] == GENERIC and (o.get("side") or o.get("base_chain"))):
                raise Stop("a part with no --donor is the torso's own piece: it takes --size (and --side / --base-chain, or --base-bones for --part piece), nothing from a donor")
            continue
        if o["part"] == GENERIC:
            if not o.get("base_bones") or not o.get("donor_bones"): raise Stop("--part piece needs --base-bones and --donor-bones (bone numbers, like 17,18)")
            if o.get("mirror", "auto") not in ("auto", "yes", "no"): raise Stop("--mirror must be auto, yes or no (got %r)" % o.get("mirror"))
            if o.get("side") or o.get("donor_side") or o.get("base_chain") or o.get("donor_chain"): raise Stop("--part piece takes bones (--base-bones, --donor-bones), not --side or a chain")
        elif o.get("base_bones") or o.get("donor_bones") or o.get("mirror"): raise Stop("--base-bones, --donor-bones and --mirror belong to --part piece")
    owns = [o for o in ops if o["own"]]; ops = [o for o in ops if not o["own"]]
    base = load_model(top["base"]); ba = analyse(base)
    print("base %s (%s): %d bones, body height %.0f, rest frame %d, head bone %s (subtree %s)" % (base.spec, base.path, ba.n, ba.H, ba.rf, ba.head, ba.head_sub))
    new = copy.deepcopy(base.m); new["folder"] = top["out"]
    sources = {"base": base}; log = []; opinfo = []; work = []; hidden = []
    sigs = [file_hash(base.path), data_stamp(base.id)]
    recs = []
    for oi, o in enumerate(ops):
        kind = o["part"]; donor = load_model(o["donor"]); da = analyse(donor)
        side = o.get("side"); dside = o.get("donor_side") or side
        if o.get("donor_side") and not side: raise Stop("--donor-side needs --side")
        print("-- part %d: %s%s from %s  (donor %s: %d bones, height %.0f)" % (oi, kind, " " + side if side else "", donor.spec, donor.path, da.n, da.H))
        mirrored = None
        if kind == GENERIC:
            bch = [bone_set_chain(ba, parse_bone_list(o["base_bones"], "base " + base.spec), "base " + base.spec)]
            dch = [bone_set_chain(da, parse_bone_list(o["donor_bones"], "donor " + donor.spec), "donor " + donor.spec)]
            bside = side_of_bones(ba, group_bones(bch[0])); dside = side_of_bones(da, group_bones(dch[0]))
            want = o.get("mirror", "auto")
            mirrored = (want == "yes") or (want == "auto" and bool(bside) and bool(dside) and bside != dside)
            side = None; side_ids = None
            print("   base set on the %s, donor set on the %s: %s" % (bside or "middle", dside or "middle", "mirrored" if mirrored else "not mirrored"))
        elif side:
            bch = select_side(ba, kind, o.get("base_chain"), "base " + base.spec, side)
            dch = select_side(da, kind, o.get("donor_chain"), "donor " + donor.spec, dside)
            side_ids = [SIDE_INDEX[side]]
        else:
            bch = select(ba, kind, o.get("base_chain"), "base " + base.spec)
            dch = select(da, kind, o.get("donor_chain"), "donor " + donor.spec)
            side_ids = None
        if mirrored is None: mirrored = bool(side) and side != dside
        da_use = mirror_an(da) if mirrored else da
        for tag, an, ch in (("base", ba, bch), ("donor", da, dch)):
            print("   %s %s picked: %s" % (tag, kind, describe(an, kind, dict(chains=ch))))
        sig = ([o.get(k) for k in ("part", "side", "donor_side", "base_chain", "donor_chain")] + [file_hash(donor.path), data_stamp(donor.id)]
               + [[[list(c), list(c.app)] for c in bch], [[list(c), list(c.app)] for c in dch], bool(mirrored), side_ids])
        recs.append(dict(oi=oi, o=o, kind=kind, donor=donor, da=da, side=side, dside=dside, bch=bch, dch=dch, side_ids=side_ids, mirrored=mirrored,
                         da_use=da_use, flat=[b for c in bch for b in group_bones(c)], sig=sig, sid="donor%d" % oi))
    recs = hierarchy_order(ba.par, recs)
    # Swaps that touch (one hangs on the grafted bones of another) or overlap (one replaces bones the other replaced) are NESTED: they are built
    # after everything else, on the model as the earlier ones left it, and join at the end of the earlier swap's grafted part.
    done = []
    for rec in recs:
        rec["nested"] = False
        for e in done:
            both = set(e["flat"]) & set(rec["flat"]); gen = GENERIC in (e["kind"], rec["kind"])
            if both and not gen: raise Stop("bones %s already replaced by an earlier part" % sorted(both))
            if gen and (both or touching(ba.par, rec["flat"], set(e["flat"]))): rec["nested"] = True
        done.append(rec)

    def run_rec(rec, an_b, att, key_extra):
        """one op: rank by rank graft (refined), the base's extra chains hidden. an_b = the model it is built on (the base, or a nested swap's snapshot)."""
        o = rec["o"]; kind = rec["kind"]; bch = rec["bch"]; dch = rec["dch"]; side_ids = rec["side_ids"]; da_use = rec["da_use"]; sid = rec["sid"]
        sources[sid] = rec["donor"]
        # A piece is a group of chains per side. The donor's whole group replaces the base's whole group: rank r of the donor goes on rank r of the
        # base (highest first, the main chain first); donor chains beyond the base's count ride on the last base chain of that side; base chains
        # beyond the donor's count lose their mesh (hidden).
        ids0 = list(side_ids) if side_ids is not None else list(range(len(bch)))
        bgs = [branches(c) for c in bch]; dgs = [branches(c) for c in dch]
        nrank = max(min(len(b_), len(d_)) for b_, d_ in zip(bgs, dgs))
        for r in range(nrank):
            idx = [i for i in range(len(bch)) if r < min(len(bgs[i]), len(dgs[i]))]
            bsub = [bgs[i][r] for i in idx]; dsub = []
            for i in idx:
                dc = Chain(dgs[i][r], dgs[i][r].app)
                if r == len(bgs[i]) - 1: dc.ride = tuple(dgs[i][len(bgs[i]):])          # more donor chains than base chains: they ride on this one
                dsub.append(dc)
            att_all = {n: att[i] for n, i in enumerate(idx) if att and i in att}
            # B077: a pair is built with ONE scale (so both sides stay mirror images) only when the donor's two sides are mirror images of each
            # other relative to the base's two sides; otherwise each side gets the scale of its own base side
            own = kind in PAIRED and len(bsub) == 2 and not sides_alike(an_b, bsub, da_use, dsub)
            groups = [[n] for n in range(len(idx))] if own else [list(range(len(idx)))]
            if own: log.append("%s rank %d: the donor's two sides are not mirror images relative to the base's (box length left/right %.3f against the base's %.3f): each side is scaled to its own base side" % (
                kind, r, mesh_box(da_use, dsub[0])[0] / mesh_box(da_use, dsub[1])[0], mesh_box(an_b, bsub[0])[0] / mesh_box(an_b, bsub[1])[0]))
            for grp in groups:
                gb = [bsub[n] for n in grp]; gd = [dsub[n] for n in grp]; att_sub = {k_: att_all[n] for k_, n in enumerate(grp) if n in att_all} or None
                key = stage_key("graft", sigs, r, grp) if key_extra is None else stage_key("graft-nested", key_extra, r, grp)
                inf, lg = stage_cache(key, new, lambda: refined_graft(new, an_b, da_use, kind, gb, gd, sid, side_ids=[ids0[idx[n]] for n in grp], attach=att_sub))
                log.extend(lg)
                inf.update(donor_path=rec["donor"].path, side=rec["side"], donor_side=rec["dside"], mirrored=rec["mirrored"], rank=r, nested=key_extra is not None)
                opinfo.append(inf)
                work.append(dict(inf=inf, da=da_use, bch=gb, dch=gd, sid=sid, kind=kind, rank=r, size=o["size"], ba=an_b, attach=att_sub, own_scale=own))
        for i in range(len(bch)):
            for hc in bgs[i][len(dgs[i]):]:
                hb = list(hc) + list(hc.app)
                for b in hb:
                    nb0 = new["bones"][b]; nb0["verts"] = []; nb0["faces"] = []; nb0["normals"] = []
                hidden.append(dict(kind=kind, side_id=ids0[i], bones=hb))
                log.append("%s side %d: the base has more %s chains than the donor: bones %s lose their mesh (hidden)" % (kind, ids0[i], kind, hb))
    for rec in recs:
        if rec["nested"]: continue
        sigs.append(rec["sig"]); run_rec(rec, ba, None, None)
    def post_stage():
        tmp = []
        for kind in PAIRED:
            for r in sorted({w["rank"] for w in work}):
                ws = [w for w in work if w["kind"] == kind and len(w["bch"]) == 1 and w["rank"] == r and not w.get("own_scale")]
                if {w["inf"]["side_ids"][0] for w in ws} == {0, 1} and len(ws) == 2 and bases_alike(ba, ws): even_pair(new, ba, ws, tmp)
        # now the riding chains (after the sizes are settled: the ride would change the box that is measured)
        for w in work:
            if not any(getattr(c, "ride", ()) for c in w["dch"]): continue
            old = w["inf"]
            inf = graft(new, ba, w["da"], w["kind"], w["bch"], w["dch"], w["sid"], tmp, scale=old["scale"], side_ids=old["side_ids"], with_ride=True)
            for k in ("donor_path", "side", "donor_side", "mirrored", "rank"): inf[k] = old[k]
            old.clear(); old.update(inf)
        return tmp, [dict(w["inf"]) for w in work]
    tmp, infs = stage_cache(stage_key("post", sigs), new, post_stage)
    log.extend(tmp)
    for w, d in zip(work, infs): w["inf"].clear(); w["inf"].update(d)
    # the user's size, on top of the automatic scale. It comes after the evening of a pair and the riding chains, so the automatic part is
    # settled first (one side's size does not change what the other side is evened to). The joint stays where it is; only the mesh scales.
    def apply_sizes(ws, size_key):
        for k, w in enumerate(ws):
            old = w["inf"]; old["auto_scale"] = old["scale"]; old["size"] = w["size"]
            if abs(w["size"] - 1.0) < 1e-9: continue
            ride = any(getattr(c, "ride", ()) for c in w["dch"])
            size_key = stage_key("size", size_key, k, w["size"])
            def size_stage(w=w, old=old, ride=ride):
                inf = graft(new, w.get("ba", ba), w["da"], w["kind"], w["bch"], w["dch"], w["sid"], [], scale=old["scale"] * w["size"], side_ids=old["side_ids"], with_ride=ride, attach=w.get("attach"))
                if w["kind"] == "head":      # JOB 2: a head that was put on the base head's place (free) is put there again at its new size
                    wba = w.get("ba", ba); s_ = Src(); s_.m = new; s_.fk = FK(new); s_.spec = s_.id = new.get("folder", "new")
                    inf, _na, _note = head_floor(new, wba, w["da"], w["bch"], w["dch"], w["sid"], inf, analyse(s_, units=False), old["side_ids"], w.get("attach"))
                for k2 in ("donor_path", "side", "donor_side", "mirrored", "rank", "auto_scale", "size", "nested"):
                    if k2 in old: inf[k2] = old[k2]
                return inf
            inf = stage_cache(size_key, new, size_stage)
            auto = old["auto_scale"]; old.clear(); old.update(inf)
            log.append("%s side(s) %s: user size x%.3f: scale %.4f -> %.4f" % (w["kind"], old["side_ids"], w["size"], auto, old["scale"]))
        return size_key
    size_key = apply_sizes(list(work), stage_key("post", sigs))
    # nested swaps, in hierarchy order: each is built on the model as it stands (a snapshot of it is its "base") and joins at the end of the swap it hangs on
    all_key = [[r["sig"] for r in recs], [r["o"]["size"] for r in recs]]
    for rec in recs:
        if not rec["nested"]: continue
        cur = snapshot_an(new, ba); att = attach_for(cur, work, rec["bch"])
        n0 = len(work)
        run_rec(rec, cur, att, [all_key, rec["oi"], size_key])
        mine = work[n0:]
        for w in mine:      # riding chains, after the sizes of the piece itself are settled (as for the other pieces)
            if not any(getattr(c, "ride", ()) for c in w["dch"]): continue
            old = w["inf"]
            inf = graft(new, w["ba"], w["da"], w["kind"], w["bch"], w["dch"], w["sid"], [], scale=old["scale"], side_ids=old["side_ids"], with_ride=True, attach=w["attach"])
            for k in ("donor_path", "side", "donor_side", "mirrored", "rank", "nested"): inf[k] = old[k]
            old.clear(); old.update(inf)
        size_key = apply_sizes(mine, stage_key("nested-size", size_key, rec["oi"]))
        for w in mine:
            if w["attach"]: log.append("  nested swap %s: first bone joins at the end of the swap it hangs on (bone %s), offset %s" % (w["bch"][0], w["attach"][0][1] if 0 in w["attach"] else None, [round(float(x), 1) for x in w["attach"][0][0]] if 0 in w["attach"] else None))
    # JOB 1: the size of the torso's own pieces, on the finished model (after every swap, so a swap's nested bones are already in place)
    taken = {b: "a swapped part" for r_ in recs for b in r_["flat"]}
    for o in owns:
        kind, chains, side_ids = own_chains(ba, o, "base " + base.spec)
        bones = sorted({b for c in chains for b in group_bones(c)})
        for b in bones:
            if b in taken: raise Stop("bone %d is already %s: give the size on that part, or take it out of the other one" % (b, taken[b]) if taken[b] == "a swapped part" else "bone %d is given twice (%s): one size per bone" % (b, taken[b]))
            taken[b] = "in the size of the own %s" % (o.get("side", "") + " " + kind).strip()
        inf = scale_own(new, ba, base, kind, chains, side_ids, o["size"])
        log.append("%s: the torso's own %s, size x%.3f, bones %s: mesh and offsets grown at the first bone's joint" % (kind, ", ".join(str(list(c)) for c in chains), o["size"], bones))
        opinfo.append(inf)
    add_infos = []
    for ai, o in enumerate(adds):      # Part 2: pieces the torso lacks, added as new bones on the model as it stands (after every swap and size)
        donor = load_model(o["donor"]); da = analyse(donor)
        print("-- add %d: %s%s from %s  (donor %s: %d bones, height %.0f)" % (ai, o["part"], " " + o["side"] if o.get("side") else "", donor.spec, donor.path, da.n, da.H))
        add_infos += add_run(new, ba, base, o, donor, da, o["size"], "add%d" % ai, sources, log)
    for w in work:      # the bones that really carry each piece's mesh (the Lab colours a piece by these)
        w["inf"]["mesh_bones"] = [[b for b in group_bones(c) if new["bones"][b].get("_src") == w["sid"]] for c in w["bch"]]
        if w["kind"] == GENERIC: w["inf"].update(piece_id="piece-%d" % w["bch"][0][0], base_set=group_bones(w["bch"][0]), donor_set=group_bones(w["dch"][0]))
    shift = 0.0
    # legs, and any swapped piece that stands on the floor (an extra leg, a foot): the body is moved so those bones end as low as the base's did
    stand = [b for o in opinfo if o["kind"] == "legs" for ch in o["base_bones"] for b in ch]
    for o in opinfo:
        if o["kind"] != GENERIC: continue
        vs = set_mesh(ba, group_bones(o["base_bones"][0]))
        if vs is not None and float(vs[:, 1].max()) >= ba.floor - 0.05 * ba.H: stand += list(o["base_bones"][0])
    if stand:
        shift = settle_on_floor(new, ba, log, stand)
    for l in log: print(l)
    sheet, tinfo = finish_texture(new, sources)
    os.makedirs(outdir, exist_ok=True)
    json.dump(new, open(outdir + "/anim.json", "w"), separators=(",", ":"))
    sheet.save(outdir + "/texture.png")
    sheet_hd = finish_texture_hd(sources, tinfo)      # the Remaster look's HD sheet: same blocks, same places, x HD_SCALE
    if sheet_hd is not None: sheet_hd.save(outdir + "/texture_hd.png")
    elif os.path.exists(outdir + "/texture_hd.png"): os.remove(outdir + "/texture_hd.png")
    for o in opinfo: o["src"] = None
    info = dict(base=base.spec, base_path=base.path, ops=opinfo, adds=add_infos, hidden=hidden, body_shift_y=shift, **tinfo)
    json.dump(info, open(outdir + "/build_info.json", "w"), default=lambda x: x.tolist() if hasattr(x, "tolist") else str(x))
    print("wrote %s/anim.json and texture.png (sheet %dx%d)" % (outdir, tinfo["sheet"], tinfo["sheet"]))
    print("stage cache: %d stages replayed, %d calculated" % (CACHE_STATS["hit"], CACHE_STATS["miss"]))
    if top["install"]:
        os.makedirs(MODELS + "/" + top["out"], exist_ok=True)
        shutil.copy(outdir + "/anim.json", MODELS + "/%s/anim.json" % top["out"])
        shutil.copy(outdir + "/texture.png", TEXDIR + "/%s.png" % top["out"])
        install_hd(top["out"], sheet_hd)
        print("installed to the game's web/assets (git-ignored); not added to index.json/model_map.json")
    if top["check"]:
        run_checks(top["out"], outdir + "/anim.json", info, base, engine=not top["nocheck_engine"], use_cache=not top["nocache"])


if __name__ == "__main__":
    try: main(sys.argv[1:])
    except Stop as e: print("STOP: %s" % e); sys.exit(2)
