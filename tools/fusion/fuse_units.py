#!/usr/bin/env python3
"""Paint UNITS of a model: the smallest pieces the Fusion Lab can recolour on their own. Part of the Fusion Lab tools (tools/fusion).

A colour PIECE (head, left arm, ..., torso = the rest; fuse_colour.piece_bone_map) is made of units:
  * every bone of the piece that has mesh is a unit (hand, forearm, upper arm, foot, shin, thigh, head, jaw, a tail or wing segment, a horn bone ...);
  * a part that has no bone of its own (horns on most models, spikes, claws) is a connected island of triangles (triangles that share vertices) of a
    bone's mesh. An island is a unit of its own when it is NOT the bone's biggest island, has at least ISLAND_MIN_FACES triangles, at most ISLAND_MAX_SHARE
    of the bone's triangles, sticks out (its centre is at least ISLAND_MIN_OUT mean radii of the biggest island away from that island's centre) and is
    pointed (its longest extent is at least ISLAND_MIN_ELONG times its mean thickness).
A unit id is "<piece id>:<bone>" (the bone's mesh without its island units) or "<piece id>:<bone>.<k>" (island k of the bone, k from 1, biggest first).
The ids come from the mesh only, so they stay the same from one run to the next.
"""
import os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse

ISLAND_MIN_FACES = 4
ISLAND_MAX_SHARE = 0.5
ISLAND_MIN_ELONG = 2.0
ISLAND_MIN_OUT = 1.0
UP_SHARE = 0.02          # an island whose centre is higher than the bone's main mesh by this share of the body height is a horn, else a spike


def islands(bone):
    """the triangle islands of one bone: lists of face indices (faces that share a vertex index), biggest first (a tie: the one with the lowest face index first)"""
    faces = bone["faces"]; par = list(range(len(faces))); owner = {}
    def root(x):
        while par[x] != x: par[x] = par[par[x]]; x = par[x]
        return x
    for fi, f in enumerate(faces):
        for v in f[:3]:
            if v in owner: par[root(fi)] = root(owner[v])
            else: owner[v] = fi
    groups = {}
    for fi in range(len(faces)): groups.setdefault(root(fi), []).append(fi)
    return sorted(groups.values(), key=lambda g: (-len(g), g[0]))


def island_units(bone, world, height):
    """[(k, faces, up, out, elong)] the island units of one bone (k from 1). world (n,3): the bone's vertices in the rest pose (y down); height: the body height."""
    isl = islands(bone)
    if len(isl) < 2: return []
    faces = bone["faces"]; total = len(faces)
    def verts(fl): return sorted({int(v) for fi in fl for v in faces[fi][:3]})
    vm = world[verts(isl[0])]; cm = vm.mean(0); rm = float(np.linalg.norm(vm - cm, axis=1).mean()) + 1e-6
    out = []
    for k, fl in enumerate(isl[1:], 1):
        if len(fl) < ISLAND_MIN_FACES or len(fl) / total > ISLAND_MAX_SHARE: continue
        v = world[verts(fl)]; ci = v.mean(0)
        reach = float(np.linalg.norm(ci - cm)) / rm
        x = v - ci; vt = np.linalg.svd(x, full_matrices=False)[2]; ext = [float((x @ vt[i]).max() - (x @ vt[i]).min()) for i in range(min(3, len(vt)))]
        ext += [1e-6] * (3 - len(ext))
        elong = ext[0] / max((ext[1] + ext[2]) / 2.0, 1e-6)
        if reach < ISLAND_MIN_OUT or elong < ISLAND_MIN_ELONG: continue
        out.append((k, sorted(fl), float(cm[1] - ci[1]) / max(height, 1e-9), reach, elong))
    return out


def unit_map(src, pm):
    """src: fuse.Src (model json, rest pose), pm {piece id: [bones]} (fuse_colour.piece_bone_map) ->
    (order [unit ids: pieces in pm order, bones ascending, a bone's islands after its rest], units {id: dict(piece, bone, island (0 = the bone's own mesh), faces [(bone, face index)], up, out)})"""
    m = src.m; R, T = src.fk.pose(fuse.rest_frame_of(m))
    world = {}
    for bi, bone in enumerate(m["bones"]):
        if bone["faces"]: world[bi] = fuse.vis_v(R[bi], T[bi], np.array(bone["verts"], float).reshape(-1, 3))
    ys = np.concatenate(list(world.values()))[:, 1]; height = float(ys.max() - ys.min())
    order, units = [], {}
    for pid, bones in pm.items():
        for b in sorted(bones):
            bone = m["bones"][b]
            if not bone["faces"]: continue
            isl = island_units(bone, world[b], height)
            taken = set(fi for _, fl, _, _, _ in isl for fi in fl)
            uid = "%s:%d" % (pid, b)
            units[uid] = dict(piece=pid, bone=b, island=0, faces=[(b, fi) for fi in range(len(bone["faces"])) if fi not in taken], up=0.0, out=0.0)
            order.append(uid)
            for k, fl, up, out, _ in isl:
                uid = "%s:%d.%d" % (pid, b, k)
                units[uid] = dict(piece=pid, bone=b, island=k, faces=[(b, fi) for fi in fl], up=up, out=out); order.append(uid)
    return order, units


def island_word(bone_word, up, piece="torso"):
    """the Lab's word for an island: a claw on a hand, foot or toe; a horn when it points up from the main mesh of a head or torso bone; else a spike"""
    if bone_word in ("Hand", "Foot", "Toe"): return "Claw"
    return "Horn" if up >= UP_SHARE and piece.split("-")[0] in ("head", "torso") else "Spike"
