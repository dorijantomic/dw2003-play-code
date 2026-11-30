#!/usr/bin/env python3
"""sweep.py - does graft() run on every piece the finder gives? Each model's pieces (pairs of arms/legs/wings, tail, head; and
one mirrored side) are grafted onto the model itself. Records Stop reasons / exceptions and the lowest cos(pitch) of the keys.
  python3 sweep.py out.json [first_folder_prefix]"""
import os, sys, json, copy, time, traceback
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse
def run(out):
    res = {}
    for f in sorted(os.listdir(fuse.MODELS)):
        if not f[1:4].isdigit() or int(f[1:4]) >= 800 or not os.path.exists(fuse.MODELS + "/%s/anim.json" % f): continue
        rec = {}
        try:
            base = fuse.load_model(f); ba = fuse.analyse(base)
        except Exception as e:
            res[f] = {"error": "%s: %s" % (type(e).__name__, e)}; continue
        for kind in fuse.KINDS:
            for ui, u in enumerate(fuse.pair_list(ba, kind)[:2]):
                key = "%s#%d" % (kind, ui); t0 = time.time()
                try:
                    new = copy.deepcopy(base.m); new["folder"] = "sweep"
                    inf, lg = fuse.refined_graft(new, ba, ba, kind, u["chains"], u["chains"], "base")
                    rec[key] = {"ok": True, "cos": min(g["min_cos_pitch"] for g in inf.get("gauge", [{"min_cos_pitch": 1}])), "hub": inf.get("hub"), "s": round(time.time() - t0, 1)}
                except fuse.Stop as e: rec[key] = {"ok": False, "stop": str(e)[:160]}
                except Exception as e: rec[key] = {"ok": False, "error": "%s: %s" % (type(e).__name__, str(e)[:120])}
            if kind in fuse.PAIRED:
                us = fuse.pair_list(ba, kind)[:1]
                for u in us:
                    key = "%s#mirror" % kind
                    try:
                        new = copy.deepcopy(base.m); new["folder"] = "sweep"
                        dm = fuse.mirror_an(ba)
                        inf, lg = fuse.refined_graft(new, ba, dm, kind, [u["chains"][1]], [u["chains"][0]], "base", side_ids=[1])
                        rec[key] = {"ok": True}
                    except fuse.Stop as e: rec[key] = {"ok": False, "stop": str(e)[:160]}
                    except Exception as e: rec[key] = {"ok": False, "error": "%s: %s" % (type(e).__name__, str(e)[:120])}
        res[f] = rec
        json.dump(res, open(out, "w"))
    return res
if __name__ == "__main__":
    run(sys.argv[1])
