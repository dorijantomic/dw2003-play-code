#!/usr/bin/env python3
"""diff_fusion.py <dirA> <dirB>: compare two fusion outputs. Everything except UVs must be identical; UVs are
compared by the texel colour each face corner samples (NEAREST, texel = floor(uv/256*size))."""
import sys, json, numpy as np
from PIL import Image
A, B = sys.argv[1], sys.argv[2]
ma, mb = json.load(open(A + "/anim.json")), json.load(open(B + "/anim.json"))
ta, tb = np.array(Image.open(A + "/texture.png").convert("RGBA")), np.array(Image.open(B + "/texture.png").convert("RGBA"))
print("top-level keys equal except folder:", {k for k in ma if ma[k] != mb[k]})
diff = {}
for i, (a, b) in enumerate(zip(ma["bones"], mb["bones"])):
    for k in ("parent_slot", "verts", "normals", "anim_bin", "mesh_bin"):
        if a[k] != b[k]: diff.setdefault(i, []).append(k)
    for ch in ("ch1", "ch2", "ch3"):
        if a["anim"][ch] != b["anim"][ch]: diff.setdefault(i, []).append(ch)
    if [f[:3] for f in a["faces"]] != [f[:3] for f in b["faces"]]: diff.setdefault(i, []).append("face indices")
print("bones with differences (non-UV):", diff if diff else "none")
def tex(t, uv):
    N = t.shape[0]; x = min(N - 1, int(np.floor(uv[0] / 256 * N))); y = min(N - 1, int(np.floor(uv[1] / 256 * N))); return tuple(t[y, x])
bad = 0; n = 0
for a, b in zip(ma["bones"], mb["bones"]):
    for fa, fb in zip(a["faces"], b["faces"]):
        for c in range(3):
            n += 1
            if tex(ta, fa[3 + 2*c:5 + 2*c]) != tex(tb, fb[3 + 2*c:5 + 2*c]): bad += 1
print("face corners %d, sampled texel differs: %d" % (n, bad))
print("sheet sizes", ta.shape[:2], tb.shape[:2])
# world-space comparison: every vertex of every bone, visual frame, at sampled frames, with the real forward kinematics
sys.path.insert(0, __import__("os").path.dirname(__import__("os").path.abspath(__file__)))
import fuse
fa, fb = fuse.FK(ma), fuse.FK(mb)
worst = 0.0; worst_at = None
for f in list(range(0, ma["total_frames"], 7)) + [10, 339, 340, 341]:
    Ra, Ta = fa.pose(f); Rb, Tb = fb.pose(f)
    for i, (a, b) in enumerate(zip(ma["bones"], mb["bones"])):
        va = np.array(a["verts"], float).reshape(-1, 3); vb = np.array(b["verts"], float).reshape(-1, 3)
        if len(va) != len(vb): print("vertex count differs bone", i); continue
        if not len(va): continue
        d = np.linalg.norm(fuse.vis_v(Ra[i], Ta[i], va) - fuse.vis_v(Rb[i], Tb[i], vb), axis=1).max()
        if d > worst: worst, worst_at = d, (f, i)
print("max world-position difference of any vertex over sampled frames: %.2f units (frame, bone) %s" % (worst, worst_at))
