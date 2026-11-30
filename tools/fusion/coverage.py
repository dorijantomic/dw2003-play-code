#!/usr/bin/env python3
"""coverage.py - for every game model: which pieces fuse.py finds (as a donor piece) and which it can replace (as a torso).
  python3 coverage.py out.json
Per model, per kind (arms legs wings tail head), per side (left right; tail/head: 'one'):
  found = chain list the finder returns; limits = part_limits() reasons (empty = graftable as torso)
  oracle = what digimon-bonemap.ts says (aL aR lL lR wL wR tl) for comparison."""
import os, sys, json, re, traceback
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
BONEMAP = fuse.GAME + "/web/fight/digimon-bonemap.ts"
def bonemap_rows():
    rows = {}
    for m in re.finditer(r'^\s*"(m[0-9a-z_]+)":(\{.*\}),\s*$', open(BONEMAP).read(), re.M):
        try: rows[m.group(1)] = json.loads(m.group(2))
        except ValueError: pass
    return rows
ORACLE = {"arms": ("aL", "aR"), "legs": ("lL", "lR"), "wings": ("wL", "wR")}
def run(out):
    rows = bonemap_rows(); res = {}
    for f in sorted(os.listdir(fuse.MODELS)):
        if not os.path.exists(fuse.MODELS + "/%s/anim.json" % f): continue
        rec = {}
        try:
            a = fuse.analyse(fuse.load_model(f))
        except Exception as e:
            res[f] = {"error": "%s: %s" % (type(e).__name__, e)}; continue
        r = rows.get(f, {})
        for kind in fuse.KINDS:
            k = {}
            if kind in fuse.PAIRED:
                for si, side in enumerate(fuse.SIDES):
                    ch = None
                    for u in a.units[kind]:
                        if side in u["sides"]: ch = u["chains"][u["sides"].index(side)]; break
                    o = r.get(ORACLE[kind][0 if side == "left" else 1])
                    k[side] = dict(found=list(ch) if ch else None, app=list(ch.app) if ch else None, limits=fuse.part_limits(a, kind, [ch]) if ch else None, oracle=o or None,
                                   hub=[x for b in ch for x in a.kids[b] if x not in ch and x not in ch.app] if ch else None)
            elif kind == "tail":
                ch = a.units["tail"][0]["chains"][0] if a.units["tail"] else None
                k["one"] = dict(found=list(ch) if ch else None, app=list(ch.app) if ch else None, limits=fuse.part_limits(a, kind, [ch]) if ch else None, oracle=r.get("tl") or None,
                                hub=[x for b in ch for x in a.kids[b] if x not in ch and x not in ch.app] if ch else None)
            else:
                ch = a.units["head"][0]["chains"][0] if a.units["head"] else None
                k["one"] = dict(found=list(ch) if ch else None, app=None, limits=fuse.part_limits(a, kind, [ch]) if ch else None, oracle=[r["h"]] if "h" in r else None, hub=None)
            rec[kind] = k
        res[f] = rec
    json.dump(res, open(out, "w"), indent=0, default=lambda x: x.tolist() if hasattr(x, "tolist") else str(x))
    return res
def table(res):
    print("%-8s %6s %6s %6s %6s %6s %6s %6s %6s" % ("kind", "donor", "torso", "donorL", "donorR", "torsoL", "torsoR", "oracle", "ora+nf"))
    for kind in fuse.KINDS:
        d = t = dl = dr = tl = tr = orc = onf = 0
        for f, rec in res.items():
            if "error" in rec: continue
            for s, v in rec[kind].items():
                if v["oracle"]: orc += 1
                if v["oracle"] and not v["found"]: onf += 1
            ss = rec[kind]
            ok = lambda v: bool(v["found"])
            gr = lambda v: bool(v["found"]) and not v["limits"]
            if all(ok(v) for v in ss.values()): d += 1
            if all(gr(v) for v in ss.values()): t += 1
            if kind in fuse.PAIRED:
                dl += ok(ss["left"]); dr += ok(ss["right"]); tl += gr(ss["left"]); tr += gr(ss["right"])
        print("%-8s %6d %6d %6d %6d %6d %6d %6d %6d" % (kind, d, t, dl, dr, tl, tr, orc, onf))
    print("models:", len(res), "errors:", [f for f, r in res.items() if "error" in r])
if __name__ == "__main__":
    table(run(sys.argv[1]))
