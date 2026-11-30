"""True cut of one mesh into another (ray parity of several rays, distance to the surface): private measuring helper of test_fuse_add_seam (B087)."""
import numpy as np
from scipy.spatial import cKDTree

def uniq_tris(V_all, F_all):
    seen = set(); out = []
    for t in F_all:
        k = tuple(sorted(t))
        if k in seen or len(set(k)) < 3: continue
        seen.add(k); out.append(t)
    return np.array(out, int)

DIRS = [np.array(d, float) / np.linalg.norm(d) for d in ((0.31, 0.83, 0.47), (-0.52, 0.29, 0.80), (0.67, -0.41, -0.61), (0.11, -0.93, 0.35), (-0.77, -0.38, -0.51))]

def ray_inside(P, A, B, C):
    """parity votes of several rays; P (n,3), triangles A,B,C (m,3). returns fraction of rays with odd crossings"""
    e1 = B - A; e2 = C - A; votes = np.zeros(len(P))
    for d in DIRS:
        pv = np.cross(d, e2)                       # (m,3)
        det = np.einsum("mi,mi->m", e1, pv)
        ok = np.abs(det) > 1e-9
        inv = np.where(ok, 1.0 / np.where(ok, det, 1), 0)
        t0 = P[:, None, :] - A[None]               # (n,m,3)
        u = np.einsum("nmi,mi->nm", t0, pv) * inv
        q = np.cross(t0, e1[None])
        v = np.einsum("i,nmi->nm", d, q) * inv
        t = np.einsum("mi,nmi->nm", e2, q) * inv
        hit = ok[None] & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-9)
        votes += (hit.sum(1) % 2)
    return votes / len(DIRS)

def surf_samples(A, B, C, k=6):
    pts = []
    for i in range(k + 1):
        for j in range(k + 1 - i):
            a, b = i / k, j / k; c = 1 - a - b
            pts.append(a * A + b * B + c * C)
    return np.concatenate(pts)

def true_cut(Pw, tris_w):
    """tris_w (m,3,3) world triangles of the torso. returns depth per point (0 outside)"""
    A, B, C = tris_w[:, 0], tris_w[:, 1], tris_w[:, 2]
    frac = ray_inside(Pw, A, B, C); inside = frac > 0.5
    d = np.zeros(len(Pw))
    if inside.any():
        tr = cKDTree(surf_samples(A, B, C)); d[inside] = tr.query(Pw[inside])[0]
    return d


def ray_inside_fast(P, A, B, C):
    """the same vote as ray_inside, but a point is dropped from the later rays as soon as its answer (3 of 5 rays) is settled: the result is only exact for the
    side of 0.5 (> 0.5 = inside), which is all true_cut_fast uses"""
    e1 = B - A; e2 = C - A; votes = np.zeros(len(P)); live = np.arange(len(P)); nd = len(DIRS)
    for k, d in enumerate(DIRS):
        if not len(live): break
        pv = np.cross(d, e2); det = np.einsum("mi,mi->m", e1, pv); ok = np.abs(det) > 1e-9
        inv = np.where(ok, 1.0 / np.where(ok, det, 1), 0)
        t0 = P[live][:, None, :] - A[None]
        u = np.einsum("nmi,mi->nm", t0, pv) * inv; q = np.cross(t0, e1[None])
        v = np.einsum("i,nmi->nm", d, q) * inv; t = np.einsum("mi,nmi->nm", e2, q) * inv
        hit = ok[None] & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-9)
        votes[live] += hit.sum(1) % 2
        left = nd - 1 - k; keep = (votes[live] < 3) & (votes[live] + left >= 3)
        live = live[keep]
    return votes / nd


def true_cut_fast(Pw, tris_w):
    """same result as true_cut (depth per point, 0 outside), cheaper: the ray votes stop when settled"""
    Pw = np.asarray(Pw, float); d = np.zeros(len(Pw))
    if not len(Pw): return d
    A, B, C = tris_w[:, 0], tris_w[:, 1], tris_w[:, 2]
    cand = np.arange(len(Pw))      # no box shortcut: an open shell can give an odd ray vote far from its box, and the test counts that
    frac = ray_inside_fast(Pw[cand], A, B, C); ins = cand[frac > 0.5]
    if len(ins): d[ins] = cKDTree(surf_samples(A, B, C)).query(Pw[ins])[0]
    return d
