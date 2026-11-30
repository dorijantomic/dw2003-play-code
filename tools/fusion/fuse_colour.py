#!/usr/bin/env python3
"""Colour groups and colour variations of a fused (or plain) Digimon model. Part of the Fusion Lab tools (tools/fusion).

A PS1 battle texture has few colours. A PIECE (head, left arm, ..., or the torso = everything else) uses some texels of it: those its faces'
UV triangles cover. The piece's colours are grouped into FAMILIES (a hue with all its shades; the greys and whites as one; the near-blacks as one).
A VARIATION says per piece and group "this family becomes that colour". Every shade of the family moves to the new colour KEEPING ITS SHADING:
the relative luminance of the shades keeps its order (all are scaled by one factor) and each shade keeps its hue offset and saturation ratio.
The original texture and model files are never changed: apply_variation() returns a new model json and a new sheet.

A piece whose texels are also used by another piece (the left and right limbs of one Digimon share one UV region) gets its own copy of its
region in the sheet before it is recoloured, so recolouring the left arm does not recolour the right one.
"""
import colorsys, json, math, os, re, sys
import numpy as np
from scipy import ndimage as ndi
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse

HUE_MERGE_DEG = 22.0          # neighbouring hue families closer than this (mean to mean) are one family
MIN_SHARE = 0.015             # a family under this share of the piece's coloured texels joins its nearest hue family
DARK_V = 0.20                 # HSV value under this = "dark" family
NEUTRAL_S = 0.15              # HSV saturation under this (and not dark) = "grey / white" family
SOFT_DE = 0.30                # two touching colours of one family closer than this (OKLab) are one part (a shading step); a harder edge splits the family
MIN_PART = 4                  # a part under this many texels stays in its family (a stray shade is not a part of its own)
DETAIL_SHARE = 0.03           # a part under this share of the piece's texels (and under DETAIL_MIN texels) is a DETAIL: eyes, pupils, small marks; palettes leave it alone
DETAIL_MIN = 12
TOUCH_MIN = 0.06              # touching colours at least this far apart (OKLab) are a contrast the palettes keep
HD_FRINGE_DE = 40.0           # an HD pixel over a texel of another family joins a recoloured family when its colour is this close (RGB) to one of the family's shades and closer than to its own family's shades (B102)
MATCH_DIST = 90.0             # a saved change finds its family again within this RGB distance of the family's mean colour (after a rebuild)


# ---------------------------------------------------------------- colour maths (numpy, vectorised)
def rgb_to_hsv(rgb):
    """rgb (K,3) floats 0..1 -> (h degrees 0..360, s, v)"""
    r, g, b = rgb[:, 0], rgb[:, 1], rgb[:, 2]
    mx = rgb.max(1); mn = rgb.min(1); d = mx - mn
    h = np.zeros(len(rgb))
    nz = d > 1e-12
    rc = np.where(nz & (mx == r), ((g - b) / np.where(nz, d, 1)) % 6, 0)
    gc = np.where(nz & (mx == g) & (mx != r), (b - r) / np.where(nz, d, 1) + 2, 0)
    bc = np.where(nz & (mx == b) & (mx != r) & (mx != g), (r - g) / np.where(nz, d, 1) + 4, 0)
    h = (rc + gc + bc) * 60.0 % 360.0
    s = np.where(mx > 0, d / np.where(mx > 0, mx, 1), 0)
    return h, s, mx


def hsv_to_rgb(h, s, v):
    h = np.asarray(h, float) % 360.0; s = np.asarray(s, float); v = np.asarray(v, float)
    c = v * s; hp = h / 60.0; x = c * (1 - np.abs(hp % 2 - 1)); m = v - c
    z = np.zeros_like(c)
    i = np.floor(hp).astype(int) % 6
    r = np.choose(i, [c, x, z, z, x, c]); g = np.choose(i, [x, c, c, x, z, z]); b = np.choose(i, [z, z, x, c, c, x])
    return np.stack([r + m, g + m, b + m], 1)


def to_lin(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def to_enc(c):
    c = np.clip(c, 0.0, 1.0)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)
def lum_lin(lin): return 0.2126 * lin[:, 0] + 0.7152 * lin[:, 1] + 0.0722 * lin[:, 2]
def rel_lum(rgb255):
    """relative luminance (WCAG: linear light, Rec.709 weights) of colours given as 0..255"""
    return lum_lin(to_lin(np.asarray(rgb255, float).reshape(-1, 3) / 255.0))
def keys_of(rgb): rgb = np.asarray(rgb).astype(np.int64).reshape(-1, 3); return (rgb[:, 0] << 16) | (rgb[:, 1] << 8) | rgb[:, 2]
def oklab(rgb255):
    """(n,3) 0..255 -> OKLab (n,3)"""
    c = np.asarray(rgb255, float).reshape(-1, 3) / 255.0
    lms = np.cbrt(to_lin(c) @ np.array([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]]).T)
    return lms @ np.array([[0.2104542553, 0.7936177850, -0.0040720468], [1.9779984951, -2.4285922050, 0.4505937099], [0.0259040371, 0.7827717662, -0.8086757660]]).T
def touching(arr, use):
    """the colours that sit next to each other (4 neighbours, both texels in `use`): {(key a, key b) with a < b: number of texel edges}"""
    H, W = arr.shape[:2]; key = keys_of(arr[..., :3]).reshape(H, W); out = {}
    for dy, dx in ((0, 1), (1, 0)):
        a = key[:H - dy, :W - dx]; b = key[dy:, dx:]
        ok = use[:H - dy, :W - dx] & use[dy:, dx:] & (a != b)
        if not ok.any(): continue
        pk, n = np.unique(np.stack([np.minimum(a[ok], b[ok]), np.maximum(a[ok], b[ok])], 1), axis=0, return_counts=True)
        for (x, y), c in zip(pk, n): out[(int(x), int(y))] = out.get((int(x), int(y)), 0) + int(c)
    return out
def circ_diff(a, b): return (a - b + 180.0) % 360.0 - 180.0


def circ_mean(h, w):
    r = np.radians(h); return float(math.degrees(math.atan2((w * np.sin(r)).sum(), (w * np.cos(r)).sum())) % 360.0)


HUE_NAMES = [(15, "red"), (40, "orange"), (70, "yellow"), (165, "green"), (200, "cyan"), (255, "blue"), (300, "purple"), (345, "pink"), (361, "red")]


def hue_name(h, s, v):
    for lim, nm in HUE_NAMES:
        if h < lim:
            if nm == "orange" and v < 0.55: return "brown"
            return nm
    return "red"


# ---------------------------------------------------------------- the families of one piece
def find_groups(colours, counts, touch=None):
    """colours (K,3) uint8 distinct colours of a piece, counts (K,) texels each, touch {(key a, key b): n} = the colours that sit next to each other
    (touching(); None = no split) -> list of groups (biggest first):
    dict(name, kind 'chromatic'|'neutral'|'dark', keys (sorted int array), mean [r,g,b], texels, shades [[r,g,b,count]] by luminance, detail bool)
    A hue (or grey) family whose colours are joined only through hard edges (touching colours further apart than SOFT_DE) is split into its PARTS
    (an eye in the colour of the face is a part of its own); a small part (DETAIL_SHARE of the piece) is a detail."""
    colours = np.asarray(colours, np.uint8).reshape(-1, 3); counts = np.asarray(counts, float)
    if not len(colours): return []
    h, s, v = rgb_to_hsv(colours / 255.0); total = counts.sum()
    dark = v < DARK_V
    neut = (~dark) & (s < NEUTRAL_S)
    chrom = ~(dark | neut)
    clusters = []        # (kind, index array)
    if dark.any(): clusters.append(("dark", np.where(dark)[0]))
    if neut.any(): clusters.append(("neutral", np.where(neut)[0]))
    if chrom.any():
        idx = np.where(chrom)[0]
        # hue families: sort around the circle, merge neighbours (mean to mean) while they are closer than HUE_MERGE_DEG
        order = idx[np.argsort(h[idx])]
        cl = [[int(i)] for i in order]
        def mean_h(c): return circ_mean(h[c], counts[c])
        while len(cl) > 1:
            ms = [mean_h(c) for c in cl]
            gaps = [abs(circ_diff(ms[(i + 1) % len(cl)], ms[i])) for i in range(len(cl))]
            i = int(np.argmin(gaps))
            if gaps[i] >= HUE_MERGE_DEG: break
            j = (i + 1) % len(cl)
            merged = cl[i] + cl[j]
            cl = [c for q, c in enumerate(cl) if q not in (i, j)] + [merged]
            cl.sort(key=lambda c: mean_h(c))
        # small families join their nearest big one (so a stray shade does not make a row of its own)
        big = [c for c in cl if counts[c].sum() >= MIN_SHARE * total]
        if not big: big = [max(cl, key=lambda c: counts[c].sum())]
        for c in cl:
            if c in big: continue
            hm = mean_h(c); tgt = min(big, key=lambda b: abs(circ_diff(mean_h(b), hm))); tgt.extend(c)
        for c in big: clusters.append(("chromatic", np.array(c)))
    if touch:
        pos = {int(k): i for i, k in enumerate(keys_of(colours))}; lab = oklab(colours); parts = []
        for kind, ix in clusters:
            ix = np.asarray(ix)
            if kind == "dark" or len(ix) < 2: parts.append((kind, ix)); continue
            par = {int(i): int(i) for i in ix}
            def root(x):
                while par[x] != x: par[x] = par[par[x]]; x = par[x]
                return x
            for (ka, kb), n in touch.items():
                a, b = pos.get(ka), pos.get(kb)
                if a in par and b in par and float(np.linalg.norm(lab[a] - lab[b])) < SOFT_DE: par[root(a)] = root(b)
            comp = {}
            for i in ix: comp.setdefault(root(int(i)), []).append(int(i))
            big = [c for c in comp.values() if counts[c].sum() >= MIN_PART]
            if len(big) < 2: parts.append((kind, ix)); continue
            for c in comp.values():
                if counts[c].sum() >= MIN_PART: continue
                for i in c: min(big, key=lambda b: min(float(np.linalg.norm(lab[i] - lab[j])) for j in b)).append(i)       # a stray shade joins the nearest part
            for c in big:
                parts.append((kind, np.array(sorted(c))))
        clusters = parts
    groups = []
    for kind, ix in clusters:
        ix = np.asarray(ix); w = counts[ix]
        mean = (colours[ix].astype(float) * w[:, None]).sum(0) / w.sum()
        hh, ss, vv = rgb_to_hsv((mean / 255.0).reshape(1, 3))
        name = {"dark": "black / dark", "neutral": "grey / white"}.get(kind) or hue_name(float(hh[0]), float(ss[0]), float(vv[0]))
        yl = rel_lum(colours[ix]); od = np.argsort(yl)
        groups.append(dict(name=name, kind=kind, keys=np.sort(keys_of(colours[ix])), mean=[int(round(x)) for x in mean], texels=int(w.sum()),
                           shades=[[int(colours[ix][o][0]), int(colours[ix][o][1]), int(colours[ix][o][2]), int(w[o])] for o in od], detail=False))
    if touch:                                  # a DETAIL: a small group (eyes, pupils, marks) whose contacts with the rest are on average a hard edge (SOFT_DE)
        pos = {int(k): i for i, k in enumerate(keys_of(colours))}; lab = oklab(colours)
        for g in groups:
            if g["kind"] == "dark" or g["texels"] >= max(DETAIL_MIN, DETAIL_SHARE * total): continue
            own = set(int(k) for k in g["keys"]); hard = []
            for (ka, kb), n in touch.items():
                if (ka in own) == (kb in own): continue
                hard.append((n, float(np.linalg.norm(lab[pos[ka]] - lab[pos[kb]]))))
            g["detail"] = bool(hard) and sum(n * d for n, d in hard) >= SOFT_DE * sum(n for n, _ in hard)       # on average a hard edge to its neighbours
    groups.sort(key=lambda g: -g["texels"])
    seen = {}
    for g in groups:
        if g["detail"]: g["name"] += " detail"
        n = seen.get(g["name"], 0); seen[g["name"]] = n + 1
        if n: g["name"] += " %d" % (n + 1)
    for i, g in enumerate(groups): g["id"] = i
    return groups


# ---------------------------------------------------------------- the colour change of one family
def make_transform(group, target):
    """a function (K,3) uint8 colours of the group -> (K,3) uint8 new colours. Mean of the group -> the target colour;
    shading kept: luminance of every shade x one factor (order unchanged), hue offset and saturation ratio kept."""
    cols = np.array([[sh[0], sh[1], sh[2]] for sh in group["shades"]], float); w = np.array([sh[3] for sh in group["shades"]], float)
    h, s, v = rgb_to_hsv(cols / 255.0)
    y = rel_lum(cols); y0 = float((y * w).sum() / w.sum())
    chromatic = group["kind"] == "chromatic"
    s0 = float((s * w).sum() / w.sum()); h0 = circ_mean(h, w) if chromatic else 0.0
    th, ts, tv = rgb_to_hsv(np.array([target], float).reshape(1, 3) / 255.0); th, ts = float(th[0]), float(ts[0])
    yt = float(rel_lum(np.array(target, float))[0])
    def f(colours):
        c = np.asarray(colours, float).reshape(-1, 3)
        hc, sc, vc = rgb_to_hsv(c / 255.0); yc = rel_lum(c)
        nh = (th + circ_diff(hc, h0)) % 360.0 if chromatic else np.full(len(c), th)
        ns = np.clip(ts * sc / s0, 0, 1) if s0 >= 0.1 else np.clip(ts + (sc - s0), 0, 1)
        if ts < 1e-6: ns = np.zeros(len(c))
        d = hsv_to_rgb(nh, ns, np.ones(len(c)))         # the brightest colour with this hue and saturation
        dl = to_lin(d); yd = lum_lin(dl)
        peak = np.maximum(dl.max(1), 1e-9)
        ceil = yd / peak                                   # the most luminance this hue can reach with no channel above 1
        k = yt / y0 if y0 > 1e-9 else 1.0                  # one factor for the whole family (shading and order kept)
        ny = yc * k
        # a shade this hue cannot reach does not pull the family down: it is mixed towards white by about the missing luminance (the last bit eased)
        t = np.where(ceil < 1, 1.0 - np.exp(-np.maximum(ny - ceil, 0.0) / np.maximum(1 - ceil, 1e-9)), 1.0)    # eases into white: no flat white patch while the shades differ
        lin = np.where((ny <= ceil)[:, None], dl * (ny / np.maximum(yd, 1e-9))[:, None], (dl / peak[:, None]) * (1 - t)[:, None] + t[:, None])
        out = to_enc(lin)
        return np.clip(np.rint(out * 255.0), 0, 255).astype(np.uint8)
    return f


# ---------------------------------------------------------------- texels of a piece
def uv_rows(model, sel):
    """faces as float arrays (n,3,2) in UV units 0..256 (u, v). sel = a list of bones (all their faces) or of (bone, face index) pairs (the faces of a unit)"""
    out = []
    for x in sel:
        if isinstance(x, tuple): fs = [model["bones"][x[0]]["faces"][x[1]]]
        else: fs = model["bones"][x]["faces"]
        for f in fs: out.append([[f[3], f[4]], [f[5], f[6]], [f[7], f[8]]])
    return np.array(out, float).reshape(-1, 3, 2)


def bone_faces(model, bones):
    """the (bone, face index) pairs of every face of these bones"""
    return [(b, fi) for b in bones for fi in range(len(model["bones"][b]["faces"]))]


SAMPLES = np.array([(1 / 3, 1 / 3, 1 / 3), (.8, .1, .1), (.1, .8, .1), (.1, .1, .8)])        # the points of a face that the tests and the 3D view's light read


def texel_mask(uvs, W, H):
    """bool (H,W): the texels covered by these UV triangles (the sheet repeats: a triangle past the edge wraps). The polygon fill can miss the texel of a point of a
    one-texel or sliver triangle (it sets nothing, or the texel next to it): the texels of the sample points of every triangle are always set, so such a face follows
    its own unit and no speck of it lights or paints with another part."""
    m = Image.new("L", (W, H), 0); d = ImageDraw.Draw(m)
    for tri in uvs:
        p = tri * np.array([W / 256.0, H / 256.0]) - 0.5
        sh = np.floor(p.min(0) / np.array([W, H])) * np.array([W, H])
        p = p - sh                                           # bring the triangle's low corner into the first tile
        for ox in (0, -W):
            for oy in (0, -H):
                q = p + np.array([ox, oy])
                if q[:, 0].max() < -1 or q[:, 1].max() < -1 or q[:, 0].min() > W or q[:, 1].min() > H: continue
                d.polygon([(float(a), float(b)) for a, b in q], fill=255)
    out = np.array(m) > 0
    if len(uvs):
        pts = np.einsum("sk,nkc->nsc", SAMPLES, np.asarray(uvs, float)).reshape(-1, 2) * np.array([W / 256.0, H / 256.0])
        out[np.floor(pts[:, 1]).astype(int) % H, np.floor(pts[:, 0]).astype(int) % W] = True
    return out


def edge_rings(masks):
    """{piece id: bool (H,W)}: the texels one step (8 neighbours) outside each piece's mask that no piece uses and no other piece's ring claims.
    A face's edge is drawn with the texels its triangles cover, but the texture filter also reads their neighbours: those keep the old colour as a thin line when only the mask is recoloured (B102).
    Each mask is dilated inside its own bounding box only (a big sheet with many units stays fast)."""
    if not masks: return {}
    ones = np.ones((3, 3), bool); shape = next(iter(masks.values())).shape; used = np.zeros(shape, bool)
    for m in masks.values(): used |= m
    claims = np.zeros(shape, np.int16); rings = {}
    for pid, m in masks.items():
        ys, xs = np.where(m.any(1))[0], np.where(m.any(0))[0]
        r = np.zeros(shape, bool)
        if len(ys):
            y0, y1, x0, x1 = max(ys[0] - 1, 0), min(ys[-1] + 2, shape[0]), max(xs[0] - 1, 0), min(xs[-1] + 2, shape[1])
            r[y0:y1, x0:x1] = ndi.binary_dilation(m[y0:y1, x0:x1], structure=ones) & ~used[y0:y1, x0:x1]
            claims[y0:y1, x0:x1] += r[y0:y1, x0:x1]
        rings[pid] = r
    return {pid: r & (claims == 1) for pid, r in rings.items()}


def piece_groups(arr, use):
    """the colour families of the texels `use` (bool H,W) of the sheet arr, and the contrasts between touching colours:
    (groups, touch [dict(a group id, b group id, ca [r,g,b], cb [r,g,b], n texel edges)] for touching colours more than TOUCH_MIN apart in OKLab)"""
    if not use.any(): return [], []
    cols, cnt = np.unique(arr[use][:, :3], axis=0, return_counts=True)
    tch = touching(arr, use)
    groups = find_groups(cols, cnt, tch)
    gid = {int(k): g["id"] for g in groups for k in g["keys"]}
    rgb = lambda k: [(k >> 16) & 255, (k >> 8) & 255, k & 255]
    out = []
    for (ka, kb), n in sorted(tch.items()):
        if ka in gid and kb in gid and float(np.linalg.norm(oklab(rgb(ka))[0] - oklab(rgb(kb))[0])) > TOUCH_MIN:
            out.append(dict(a=gid[ka], b=gid[kb], ca=rgb(ka), cb=rgb(kb), n=n))
    return groups, out


def piece_report(model, tex, piece_bones):
    """per piece: texel count, how many of them other pieces use too, and its colour families. tex: PIL image."""
    arr = np.array(tex.convert("RGBA")); H, W = arr.shape[:2]
    masks = {pid: texel_mask(uv_rows(model, bs), W, H) for pid, bs in piece_bones.items() if bs}
    out = {}
    for pid, m in masks.items():
        other = np.zeros((H, W), bool)
        for q, mq in masks.items():
            if q != pid: other |= mq
        use = m & (arr[..., 3] > 0)
        groups, touch = piece_groups(arr, use)
        out[pid] = dict(texels=int(use.sum()), shared=int((use & other).sum()), groups=groups, touch=touch)
    return out


# ---------------------------------------------------------------- applying a variation
def family_of_colours(ucol, uk, groups, nearest=False):
    """family id of each distinct colour (ucol (K,3) uint8, uk its keys): the group that has it as a member colour, else -1;
    nearest=True: a colour that is in no group takes the family of the nearest member colour."""
    gid = np.full(len(uk), -1, int)
    members = []
    for g in groups:
        kk = g["keys"]; pos = np.searchsorted(kk, uk); pos[pos >= len(kk)] = 0
        hit = kk[pos] == uk; gid[hit] = g["id"]
        members += [(g["id"], np.stack([(kk >> 16) & 255, (kk >> 8) & 255, kk & 255], 1).astype(float))]
    miss = np.where(gid < 0)[0]
    if nearest and len(miss) and members:
        allc = np.concatenate([m for _, m in members]); allg = np.concatenate([np.full(len(m), i) for i, m in members])
        for b in range(0, len(miss), 2048):
            ix = miss[b:b + 2048]
            d = ((ucol[ix].astype(float)[:, None, :] - allc[None]) ** 2).sum(2)
            gid[ix] = allg[d.argmin(1)]
    return gid


def family_map(lo, groups):
    """(H,W) family id of every texel of the low-res sheet lo (H,W,4): the family of its colour, or the nearest family when its colour is in none; -1 where transparent"""
    px = lo[..., :3].reshape(-1, 3)
    uk, inv = np.unique(keys_of(px), return_inverse=True)
    ucol = np.stack([(uk >> 16) & 255, (uk >> 8) & 255, uk & 255], 1).astype(np.uint8)
    fam = family_of_colours(ucol, uk, groups, nearest=True)[inv.reshape(-1)].reshape(lo.shape[:2])
    return np.where(lo[..., 3] > 0, fam, -1)


def recolour_image(arr, mask, groups, targets, lo=None):
    """arr (H,W,4) uint8 copy -> recoloured: texels in mask whose colour belongs to a group in targets {group id: (r,g,b)}.
    lo (the low-res sheet the groups were measured on; arr = the same sheet at a whole multiple of its size, the HD sheet): a pixel takes the family
    of the low-res texel it covers (its place in the picture), not the family of its own colour: an HD sheet has far more colours than the low-res one,
    and one colour is a different family on the two sides of a hard edge."""
    out = arr.copy()
    if not targets: return out
    if lo is not None:
        k = arr.shape[0] // lo.shape[0]
        if arr.shape[:2] != (lo.shape[0] * k, lo.shape[1] * k): raise ValueError("the HD sheet is not a whole multiple of the low-res sheet")
        fm = family_map(lo, groups); fam = np.repeat(np.repeat(fm, k, 0), k, 1)
        use = mask & (arr[..., 3] > 0)
        for g in groups:
            if g["id"] not in targets: continue
            sel = use & (fam == g["id"])
            if not sel.any(): continue
            uk, inv = np.unique(keys_of(arr[sel][:, :3]), return_inverse=True)
            ucol = np.stack([(uk >> 16) & 255, (uk >> 8) & 255, uk & 255], 1).astype(np.uint8)
            sub = out[sel]; sub[:, :3] = make_transform(g, targets[g["id"]])(ucol)[inv.reshape(-1)]; out[sel] = sub
        # B102: the HD art's edge does not run along the low-res texel grid: pixels of a recoloured family's colour lie over a texel of a NEIGHBOUR family.
        # They join the recoloured family when their colour is close to one of its shades and closer than to the shades of the family they lie over (details stay).
        taken = np.zeros(use.shape, bool)
        for g in groups:
            if g["id"] not in targets: continue
            t_sh = np.array([sh[:3] for sh in g["shades"]], float)
            near = np.repeat(np.repeat(ndi.binary_dilation((fm == g["id"]) & mask[::k, ::k], structure=np.ones((3, 3), bool)), k, 0), k, 1)       # only the art's edge: within one low-res texel of the family
            # a pixel over a TRANSPARENT low-res texel (the HD art runs past the low-res silhouette) has no family of its own: it joins the nearest family by colour
            others = [sh for f in groups if f["id"] != g["id"] for sh in f["shades"]]
            cands = [dict(id=-1, detail=False, shades=others)] if others else []
            for f in cands + [f for f in groups if f["id"] != g["id"] and not f["detail"] and f["id"] not in targets]:
                sel = use & near & (fam == f["id"]) & ~taken
                if not sel.any(): continue
                uk, inv = np.unique(keys_of(arr[sel][:, :3]), return_inverse=True); inv = inv.reshape(-1)
                ucol = np.stack([(uk >> 16) & 255, (uk >> 8) & 255, uk & 255], 1).astype(np.uint8)
                f_sh = np.array([sh[:3] for sh in f["shades"]], float); c = ucol.astype(float)
                dt = np.sqrt(((c[:, None, :] - t_sh[None]) ** 2).sum(2)).min(1); df = np.sqrt(((c[:, None, :] - f_sh[None]) ** 2).sum(2)).min(1)
                join = (dt < df) & (dt <= HD_FRINGE_DE)
                if not join.any(): continue
                new = ucol.copy(); new[join] = make_transform(g, targets[g["id"]])(ucol[join])
                pick = join[inv]; rows, cols = np.where(sel)
                rows, cols = rows[pick], cols[pick]
                out[rows, cols, :3] = new[inv][pick]; taken[rows, cols] = True
        return out
    use = mask & (arr[..., 3] > 0)
    px = arr[use][:, :3]
    if not len(px): return out
    uk, inv = np.unique(keys_of(px), return_inverse=True)
    ucol = np.stack([(uk >> 16) & 255, (uk >> 8) & 255, uk & 255], 1).astype(np.uint8)
    gid = family_of_colours(ucol, uk, groups)
    new = ucol.copy()
    for g in groups:
        if g["id"] not in targets: continue
        sel = gid == g["id"]
        if sel.any(): new[sel] = make_transform(g, targets[g["id"]])(ucol[sel])
    res = px.copy(); res = new[inv]
    sub = out[use]; sub[:, :3] = res; out[use] = sub
    return out


def match_group(groups, frm):
    """the family whose mean colour is nearest to frm (within MATCH_DIST), else None"""
    best, bd = None, 1e9
    for g in groups:
        d = float(np.linalg.norm(np.array(g["mean"], float) - np.array(frm, float)))
        if d < bd: best, bd = g, d
    return best if best is not None and bd <= MATCH_DIST else None


def apply_variation(model, tex, piece_bones, changes, copy_all=False, units=None):
    """model: model json (not changed), tex: PIL sheet (not changed), piece_bones {piece id: [bones]},
    changes [{piece, from: [r,g,b], to: [r,g,b]}] -> (model2, sheet2, report). A piece that shares texels with another piece
    gets a private copy of its region of the sheet first (its UVs change; the others do not).
    units {unit id: dict(piece, faces [(bone, face)])} (fuse_units.unit_map): a change may name a unit instead of a piece (see apply_variation_hd)."""
    m2, t2, _, rep = apply_variation_hd(model, tex, piece_bones, changes, copy_all, units=units)
    return m2, t2, rep


def family_texels(arr, use, groups, ids):
    """bool (H,W): the texels of `use` (not see-through) whose colour is a member colour of one of the families `ids`"""
    out = np.zeros(use.shape, bool); use = use & (arr[..., 3] > 0)
    if not use.any() or not ids: return out
    uk, inv = np.unique(keys_of(arr[use][:, :3]), return_inverse=True)
    ucol = np.stack([(uk >> 16) & 255, (uk >> 8) & 255, uk & 255], 1).astype(np.uint8)
    gid = family_of_colours(ucol, uk, groups)
    out[use] = np.isin(gid[inv.reshape(-1)], list(ids))
    return out


def mask_box(mask, pad=0):
    """(y0, y1, x0, x1) of the smallest rectangle round the True cells of mask, `pad` cells wider on every side (kept inside the picture); None when nothing is True"""
    ys, xs = np.where(mask.any(1))[0], np.where(mask.any(0))[0]
    if not len(ys): return None
    H, W = mask.shape
    return max(int(ys[0]) - pad, 0), min(int(ys[-1]) + 1 + pad, H), max(int(xs[0]) - pad, 0), min(int(xs[-1]) + 1 + pad, W)


def apply_variation_hd(model, tex, piece_bones, changes, copy_all=False, hd=None, units=None):
    """apply_variation, and the same for the HD sheet hd (PIL, a whole multiple of tex in size; None = no HD): the private copies are cut from it at the
    same places, and its pixels are recoloured by the family of the low-res texel they cover. Returns (model2, sheet2, hd sheet2 or None, report).
    A change names a PIECE (every bone of it) or, with `units`, a UNIT of a piece ("<piece>:<bone>" or "<piece>:<bone>.<island>"; its families are the ones
    measured on the unit's own faces). A unit's change wins over the piece's change on the unit's texels of the families it changes: the piece's change reaches
    only what the unit leaves alone. The faces of a piece that has unit changes are split in atoms (each changed unit, and the rest); an atom that shares texels
    with another atom gets its own copy of its region (copy_all: every unit does), so painting one never paints the other."""
    m2 = json.loads(json.dumps(model)); arr = np.array(tex.convert("RGBA")); H, W = arr.shape[:2]
    arr_hd = np.array(hd.convert("RGBA")) if hd is not None else None; K = arr_hd.shape[0] // H if hd is not None else 1
    rep = dict(applied=[], missing=[], copied=[], sheet=W)
    units = units or {}
    pface = {pid: bone_faces(model, bs) for pid, bs in piece_bones.items() if bs}
    masks = {pid: texel_mask(uv_rows(model, fs), W, H) for pid, fs in pface.items()}
    per = {}
    for c in changes:
        k = c["piece"]
        if k not in masks and k not in units: rep["missing"].append(dict(c, why="no such piece in this model")); continue
        per.setdefault(k, []).append(c)
    layers = {}                                   # piece or unit id -> (groups, targets): measured on the original sheet
    for k, cs in per.items():
        if k not in masks: masks[k] = texel_mask(uv_rows(model, units[k]["faces"]), W, H)
        groups = piece_groups(arr, masks[k] & (arr[..., 3] > 0))[0]; targets = {}
        for c in cs:
            g = match_group(groups, c["from"])
            if g is None: rep["missing"].append(dict(c, why="no colour family like that in this piece any more")); continue
            targets[g["id"]] = tuple(int(x) for x in c["to"]); rep["applied"].append(dict(piece=k, group=g["name"], frm=g["mean"], to=list(c["to"]), texels=g["texels"]))
        if targets: layers[k] = (groups, targets)
    atoms = []
    for pid, pf in pface.items():
        cut = [u for u, v in units.items() if v["piece"] == pid and (copy_all or u in layers)]
        pl = [(layers[pid], False)] if pid in layers else []
        if cut:
            covered = set()
            for u in cut:
                covered.update(units[u]["faces"]); atoms.append(dict(key=u, pid=pid, faces=units[u]["faces"], layers=([(layers[u], True)] if u in layers else []) + pl))
            rest = [x for x in pf if x not in covered]
            if rest: atoms.append(dict(key=pid, pid=pid, faces=rest, layers=pl))
        else: atoms.append(dict(key=pid, pid=pid, faces=pf, layers=pl))
    amask = [texel_mask(uv_rows(model, a["faces"]), W, H) for a in atoms]
    count = np.zeros((H, W), np.int32)
    for m in amask: count += m
    for a, m in zip(atoms, amask): a["shared"] = bool((m & (count - m > 0)).any())
    # private copies first (they change the sheet size), then the recolouring on the final sheet
    W0 = W; copies = []
    for a in atoms:
        if not (a["layers"] or copy_all) or not a["shared"]: continue
        uv = uv_rows(model, a["faces"]); sh = np.floor(uv.min(1) / 256.0)
        uvw = uv - sh[:, None, :] * 256.0                                  # each face's low corner inside the first tile
        x0, y0 = np.floor(uvw[..., 0].min() * W / 256.0) - 1, np.floor(uvw[..., 1].min() * H / 256.0) - 1
        x1, y1 = np.ceil(uvw[..., 0].max() * W / 256.0) + 1, np.ceil(uvw[..., 1].max() * H / 256.0) + 1
        copies.append(dict(key=a["key"], faces=a["faces"], rect=(int(max(x0, 0)), int(max(y0, 0)), int(x1), int(y1))))
    if copies:
        blocks = [(W, H)] + [(c["rect"][2] - c["rect"][0], c["rect"][3] - c["rect"][1]) for c in copies]
        if any(w > 3 * W or h > 3 * H for w, h in blocks): raise fuse.Stop("a piece's UV region is larger than the sheet")
        N, pos = fuse.pack(blocks)
        sheet = np.zeros((N, N, 4), np.uint8); sheet[:H, :W] = arr
        sheet_hd = None
        if arr_hd is not None: sheet_hd = np.zeros((N * K, N * K, 4), np.uint8); sheet_hd[:H * K, :W * K] = arr_hd; big_hd = np.tile(arr_hd, (3, 3, 1))
        big = np.tile(arr, (3, 3, 1))                                           # a region that wraps past the sheet edge is read with wrap-around
        copy_of = {}
        for c, (px, py) in zip(copies, pos[1:]):
            x0, y0, x1, y1 = c["rect"]
            sheet[py:py + (y1 - y0), px:px + (x1 - x0)] = big[y0:y1, x0:x1]
            if sheet_hd is not None: sheet_hd[py * K:(py + y1 - y0) * K, px * K:(px + x1 - x0) * K] = big_hd[y0 * K:y1 * K, x0 * K:x1 * K]
            c["at"] = (px, py)
            for x in c["faces"]: copy_of[x] = c
        sc = W0 / N                                                             # untouched faces keep their texels on the bigger sheet
        for b, bone in enumerate(m2["bones"]):
            for fi, f in enumerate(bone["faces"]):
                o = model["bones"][b]["faces"][fi]; cp = copy_of.get((b, fi))
                if cp is None:
                    for i in range(3): f[3 + 2 * i] = _fmt(o[3 + 2 * i] * sc); f[4 + 2 * i] = _fmt(o[4 + 2 * i] * sc)
                    continue
                x0, y0, _, _ = cp["rect"]; px, py = cp["at"]
                shu = math.floor(min(o[3], o[5], o[7]) / 256.0) * 256.0; shv = math.floor(min(o[4], o[6], o[8]) / 256.0) * 256.0
                for i in range(3):
                    f[3 + 2 * i] = _fmt(((o[3 + 2 * i] - shu) * (W0 / 256.0) - x0 + px) * 256.0 / N)
                    f[4 + 2 * i] = _fmt(((o[4 + 2 * i] - shv) * (H / 256.0) - y0 + py) * 256.0 / N)
        for c in copies: rep["copied"].append(c["key"])
        arr, W, H = sheet, N, N
        if sheet_hd is not None: arr_hd = sheet_hd
        rep["sheet"] = N
    # masks on the final sheet
    out = arr.copy(); out_hd = arr_hd.copy() if arr_hd is not None else None
    amf = [texel_mask(uv_rows(m2, a["faces"]), arr.shape[1], arr.shape[0]) for a in atoms]
    rings_a = edge_rings(dict(enumerate(amf)))                             # a unit's edge ring: texels only it touches
    pmask = {}
    for a, m in zip(atoms, amf): pmask[a["pid"]] = (pmask[a["pid"]] | m) if a["pid"] in pmask else m
    rings_p = edge_rings(pmask)                                            # a piece's edge ring (B102): the same as before units existed
    n_atoms = {}
    for a in atoms: n_atoms[a["pid"]] = n_atoms.get(a["pid"], 0) + 1
    ones = np.ones((3, 3), bool)
    done = np.zeros(arr.shape[:2], bool); done_hd = np.zeros(arr_hd.shape[:2], bool) if arr_hd is not None else None      # texels and HD pixels a layer has recoloured: no other layer recolours them again
    for i, a in enumerate(atoms):
        for (groups, targets), is_unit in a["layers"]:      # the unit's own change first: the piece's change reaches what is left
            if is_unit: mk = amf[i] | rings_a[i]
            elif n_atoms[a["pid"]] == 1: mk = amf[i] | rings_p[a["pid"]]
            else: mk = amf[i] | (rings_p[a["pid"]] & ndi.binary_dilation(amf[i], structure=ones))
            mk = mk & ~done
            box = mask_box(mk, 1)                              # B104: only the rectangle the layer touches (a texel wider each side for the HD fringe) is worked on, not the whole sheet
            if box is None: continue
            y0, y1, x0, x1 = box; cut = (slice(y0, y1), slice(x0, x1)); cut_hd = (slice(y0 * K, y1 * K), slice(x0 * K, x1 * K))
            # the groups were measured on the old sheet; the copy holds the same colours, so the same keys apply
            before = out[cut]; res = recolour_image(before, mk[cut], groups, targets)
            touched = (res != before).any(2) | family_texels(before, mk[cut], groups, targets)
            out[cut] = res; done[cut] |= touched
            if out_hd is not None:
                # the HD pixels under the texels just recoloured, each in the family of the texel it covers (the sheet before any recolouring is the family map)
                before_hd = out_hd[cut_hd]
                res_hd = recolour_image(before_hd, np.repeat(np.repeat(mk[cut], K, 0), K, 1) & ~done_hd[cut_hd], groups, targets, lo=arr[cut])
                done_hd[cut_hd] |= (res_hd != before_hd).any(2) | np.repeat(np.repeat(touched, K, 0), K, 1)       # before_hd is a view of out_hd: compare before writing
                out_hd[cut_hd] = res_hd
    return m2, Image.fromarray(out, "RGBA"), (Image.fromarray(out_hd, "RGBA") if out_hd is not None else None), rep


def _fmt(x):
    x = round(float(x), 4); return int(x) if x == int(x) else x


# ---------------------------------------------------------------- which bones are which piece
PAIRED = fuse.PAIRED


def own_piece_bones(a, pid):
    kind, side = fuse.piece_kind_side(pid); bones = []
    for u in a.units.get(kind, []):
        if kind in PAIRED:
            if side in u.get("sides", []): bones += fuse.group_bones(u["chains"][u["sides"].index(side)])
        else:
            for c in u["chains"]: bones += fuse.group_bones(c)
    return sorted(set(bones))


def add_piece_id(a):
    """the piece id of one added piece (an entry of build_info "adds"): a tail is "tail", wings are "wings-left" / "wings-right", a bone set put on a torso bone
    (Add here) is "add-<torso bone>-<its first donor bone>"""
    if a["kind"] == fuse.GENERIC: return "add-%d-%d" % (a["attach_bone"], min(a["donor_bones"]))
    return "%s-%s" % (a["kind"], a["side"]) if a["kind"] in PAIRED else a["kind"]


ADD_ID_RE = re.compile(r"^add-[0-9]+-[0-9]+$")
UNIT_SEP = ":"
UNIT_RE = re.compile(r"^[0-9]+(\.[0-9]+)?$")


def valid_piece_id(pid):
    """a colour change names a piece ("torso", "head", "arms-left", "piece-12", "add-3-5") or one UNIT of a piece ("arms-left:9", "head:5.1" = bone 5's island 1)"""
    base, sep, unit = str(pid).partition(UNIT_SEP)
    if sep and not UNIT_RE.match(unit): return False
    return base in ("torso",) + tuple(fuse.PIECE_IDS) or base.startswith("piece-") or bool(ADD_ID_RE.match(base))


def unit_faces(model_id, pm=None):
    """{unit id: dict(piece, bone, island, faces [(bone, face)], up, out)} of a model (fuse_units.unit_map)"""
    import fuse_units
    pm = pm if pm is not None else piece_bone_map(model_id)[0]
    return fuse_units.unit_map(fuse.load_model(model_id), pm)[1]


def piece_bone_map(model_id):
    """{piece id: [bones]} for a built fusion (the bones that carry each swapped piece's mesh, from build_info.json) or a plain model
    (its own pieces by fuse's finder); 'torso' = every other bone that has faces. Returns (map, model json, PIL sheet)."""
    src = fuse.load_model(model_id)
    bi = fuse.FUS + "/%s/build_info.json" % model_id
    info = json.load(open(bi)) if os.path.exists(bi) else None
    base = fuse.load_model(info["base"]) if info else src
    ba = fuse.analyse(base)
    out = {}
    if info:
        for op in info["ops"]:
            if op.get("own"): continue      # the torso's own piece, only its size changed: its bones stay the torso's own piece
            kind = op["kind"]; ids = op.get("side_ids", list(range(len(op["base_bones"]))))
            for k, bch in enumerate(op["base_bones"]):
                pid = op.get("piece_id") or (kind if kind not in PAIRED else "%s-%s" % (kind, "left" if ids[k] == 0 else "right"))      # a swap by bones is "piece-<first base bone>"
                bones = (op.get("mesh_bones") or [fuse.group_bones(fuse.Chain(bch))] * len(op["base_bones"]))[k]
                out.setdefault(pid, set()).update(bones)
    for a in (info or {}).get("adds", []):      # a piece the torso did not have: its new bones are a piece of their own (the torso's rest bones leave it)
        out.setdefault(add_piece_id(a), set()).update(a["new_bones"])
    for pid in fuse.PIECE_IDS:
        if pid in out: continue
        bs = own_piece_bones(ba, pid)
        if bs: out[pid] = set(bs)
    used = set()
    res = {}
    for pid in [p for p in out if p not in fuse.PIECE_IDS] + list(fuse.PIECE_IDS):      # a bone belongs to the first piece that claims it: a swap by bones ("piece-N") first, so its bones leave the torso own pieces
        if pid in out:
            bs = sorted(b for b in out[pid] if b not in used and src.m["bones"][b]["faces"]); used |= set(bs)
            if bs: res[pid] = bs
    rest = [b for b, bone in enumerate(src.m["bones"]) if b not in used and bone["faces"]]
    res = dict(torso=rest, **res)
    return res, src.m, src.tex


def hd_sheet(model_id):
    """the HD sheet (PIL, fuse.HD_SCALE x the low-res sheet) of a model: its own file in the HD pack, or the texture_hd.png of a built fusion; None when it has none"""
    src = fuse.load_model(model_id)
    if not src.hd_path: return None
    return fuse.enlarge(Image.open(src.hd_path).convert("RGBA"), (src.tex.size[0] * fuse.HD_SCALE, src.tex.size[1] * fuse.HD_SCALE))



# ---------------------------------------------------------------- saved variations
# HOW THE GAME USES ONE: a variation is a model of its own. generate() writes the recoloured copy of the model (anim.json: the same
# skeleton, motion and mesh; UVs only where a piece needed private texels) and its sheet into $DW3_FUSION_DIR/variations/<model>/<slug>/ and installs
# it into the game's git-ignored web/assets as the model folder "<model>_<slug>" (battle/models/<id>/anim.json, battle/textures/<id>.png).
# Anything that takes a model folder (the Lab's viewer, a Lab boss's modelFolder) can use it; the model's own files are never touched.
import re as _re, shutil, time
VARDIR = fuse.FUS + "/variations"


def slug_of(name):
    s = _re.sub(r"[^a-z0-9]+", "", str(name).lower())[:14]
    if not s: raise fuse.Stop("give the colour variation a name (letters or digits)")
    return s


def variation_id(model, slug): return "%s_%s" % (model, slug)


def list_variations(model):
    d = "%s/%s" % (VARDIR, model); out = []
    if not os.path.isdir(d): return out
    for fn in sorted(os.listdir(d)):
        if fn.endswith(".json"):
            try:
                with open(d + "/" + fn) as fh: v = json.load(fh)
            except ValueError: continue
            v["id"] = variation_id(model, v["slug"]); out.append(v)
    return out


def generate(model, name, changes, install=True):
    """make (or remake) the variation `name` of `model`; returns dict(id, slug, report)"""
    slug = slug_of(name); vid = variation_id(model, slug)
    clean = []
    for c in changes:
        if not valid_piece_id(c.get("piece")): raise fuse.Stop("unknown piece %r" % c.get("piece"))
        for k in ("from", "to"):
            if not (isinstance(c.get(k), (list, tuple)) and len(c[k]) == 3 and all(isinstance(x, (int, float)) and 0 <= x <= 255 for x in c[k])): raise fuse.Stop("bad colour in %r" % c)
        clean.append(dict(piece=c["piece"], **{"from": [int(x) for x in c["from"]], "to": [int(x) for x in c["to"]]}))
    pm, mj, tex = piece_bone_map(model)
    units = unit_faces(model, pm) if any(UNIT_SEP in c["piece"] for c in clean) else None
    m2, t2, hd2, rep = apply_variation_hd(mj, tex, pm, clean, hd=hd_sheet(model), units=units)
    m2["folder"] = vid
    od = "%s/%s/%s" % (VARDIR, model, slug); os.makedirs(od, exist_ok=True)
    with open(od + "/anim.json", "w") as fh: json.dump(m2, fh, separators=(",", ":"))
    t2.save(od + "/texture.png")
    if hd2 is not None: hd2.save(od + "/texture_hd.png", compress_level=1)      # B104: the 4096 sheet took 1.1 s to pack at the default level; the pixels are the same
    elif os.path.exists(od + "/texture_hd.png"): os.remove(od + "/texture_hd.png")
    spec = dict(name=str(name)[:60], slug=slug, changes=clean, made=time.strftime("%Y-%m-%d %H:%M"),
                report=dict(applied=rep["applied"], missing=rep["missing"], copied=rep["copied"], sheet=rep["sheet"]))
    with open("%s/%s/%s.json" % (VARDIR, model, slug), "w") as fh: json.dump(spec, fh, indent=1)
    if install:
        os.makedirs(fuse.MODELS + "/" + vid, exist_ok=True)
        shutil.copy(od + "/anim.json", fuse.MODELS + "/%s/anim.json" % vid); shutil.copy(od + "/texture.png", fuse.TEXDIR + "/%s.png" % vid)
        fuse.install_hd(vid, hd2)
    return dict(id=vid, slug=slug, report=rep)


def delete_variation(model, slug):
    slug = slug_of(slug); vid = variation_id(model, slug); gone = False
    for pth in ("%s/%s/%s.json" % (VARDIR, model, slug), fuse.MODELS + "/%s/anim.json" % vid, fuse.TEXDIR + "/%s.png" % vid):
        if os.path.exists(pth): os.remove(pth); gone = True
    for d in (fuse.MODELS + "/" + vid, "%s/%s/%s" % (VARDIR, model, slug)):
        if os.path.isdir(d): shutil.rmtree(d, ignore_errors=True)
    fuse.install_hd(vid, None)
    return gone


def regenerate_all(model):
    """after a rebuild of `model`: make every saved variation of it again from its saved changes"""
    out = []
    for v in list_variations(model):
        r = generate(model, v["name"], v["changes"]); out.append(dict(id=r["id"], missing=r["report"]["missing"]))
    return out


def strip_groups(rep):
    """piece_report() as plain JSON (no numpy)"""
    return {pid: dict(texels=r["texels"], shared=r["shared"], groups=[dict(id=g["id"], name=g["name"], kind=g["kind"], mean=g["mean"], texels=g["texels"], shades=g["shades"], detail=g["detail"]) for g in r["groups"]], touch=r["touch"])
            for pid, r in rep.items()}


def unit_report(model, tex, units):
    """piece_report for the units: per unit id the texels of its own faces, how many another unit uses too, and its colour families"""
    return piece_report(model, tex, {uid: u["faces"] for uid, u in units.items()})


def live_sheet(model_id):
    """What the Lab needs to recolour one colour family at a time in the 3D view with no helper call. Every UNIT (a bone of a piece, or an island of a bone's mesh:
    fuse_units.py) gets its own texels first (apply_variation with copy_all: nothing recoloured, so the model looks the same), so recolouring one piece or unit never
    touches another. The families are measured on the ORIGINAL sheet, exactly as a saved variation measures them, and are applied to the texels of the piece's
    (or unit's) faces on the new sheet: the live colours then equal the saved variation's. Returns plain JSON:
    dict(width, height, png (base64 sheet), uvs {bone: [[u0,v0,u1,v1,u2,v2] per face]},
         pieces {piece id: dict(mask (base64 packed bits, row by row), groups [dict(id, kind, mean, keys, shades)])}, units {unit id: the same + piece, and box [x, y, w, h]: its mask holds only that rectangle of the sheet})"""
    import base64, io
    pm, mj, tex = piece_bone_map(model_id)
    rep = piece_report(mj, tex, pm)                            # the families as a saved variation finds them
    units = unit_faces(model_id, pm)
    urep = unit_report(mj, tex, units)
    m2, t2, _ = apply_variation(mj, tex, pm, [], copy_all=True, units=units)
    arr = np.array(t2.convert("RGBA")); H, W = arr.shape[:2]
    pack = lambda use: base64.b64encode(np.packbits(use.ravel()).tobytes()).decode()
    def pack_box(use):      # a unit covers a small part of the sheet: only the rectangle around it is sent (box [x, y, width, height]; the bits run row by row inside it)
        ys, xs = np.where(use.any(1))[0], np.where(use.any(0))[0]
        if not len(ys): return dict(box=[0, 0, 0, 0], mask="")
        x0, y0, w, h = int(xs[0]), int(ys[0]), int(xs[-1] - xs[0] + 1), int(ys[-1] - ys[0] + 1)
        return dict(box=[x0, y0, w, h], mask=base64.b64encode(np.packbits(use[y0:y0 + h, x0:x0 + w].ravel()).tobytes()).decode())
    fams = lambda r: [dict(id=g["id"], kind=g["kind"], mean=g["mean"], keys=[int(k) for k in g["keys"]], shades=g["shades"]) for g in r["groups"]]
    pieces = {}
    allm = {p: texel_mask(uv_rows(m2, bs), W, H) for p, bs in pm.items() if bs}; rings = edge_rings(allm)       # the same texels as a saved variation recolours (B102)
    for pid, bs in pm.items():
        if not bs or pid not in rep: continue
        pieces[pid] = dict(mask=pack((allm[pid] | rings[pid]) & (arr[..., 3] > 0)), groups=fams(rep[pid]))
    um = {uid: texel_mask(uv_rows(m2, u["faces"]), W, H) for uid, u in units.items()}; urings = edge_rings(um)
    out_units = {uid: dict(piece=u["piece"], groups=fams(urep[uid]), **pack_box((um[uid] | urings[uid]) & (arr[..., 3] > 0))) for uid, u in units.items() if uid in urep}
    buf = io.BytesIO(); t2.convert("RGBA").save(buf, "PNG")
    uvs = {str(b): [[f[3], f[4], f[5], f[6], f[7], f[8]] for f in bone["faces"]] for b, bone in enumerate(m2["bones"]) if bone["faces"]}
    return dict(width=W, height=H, png=base64.b64encode(buf.getvalue()).decode(), uvs=uvs, pieces=pieces, units=out_units)


if __name__ == "__main__":
    mid = sys.argv[1]
    pm, model, tex = piece_bone_map(mid)
    rep = piece_report(model, tex, pm)
    for pid, r in rep.items():
        print("%-12s bones %-3d texels %5d (also used by another piece: %5d)" % (pid, len(pm[pid]), r["texels"], r["shared"]))
        for g in r["groups"]: print("      %-14s %5d texels, %2d shades, mean %s" % (g["name"], g["texels"], len(g["shades"]), g["mean"]))
