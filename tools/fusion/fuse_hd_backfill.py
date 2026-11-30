#!/usr/bin/env python3
"""Give the fusions built before HD sheets existed their HD sheet (the Remaster look), from their build_info.json alone.
Run: python3 fuse_hd_backfill.py [id ...]     (no ids = every built fusion in $DW3_FUSION_DIR without a texture_hd.png)
A block of the low-res sheet came from `source_rect` of the part Digimon's sheet (base, or donor<i> = ops[i].donor): the same block is cut from that Digimon's
HD sheet and put at the same place, x4 (fuse.finish_texture_hd). It is done only when every block of the low-res sheet is pixel-equal to its source's crop
(proof that the parts are the ones named); else the fusion is left alone and listed. Installed fusions get their HD file + manifest line (fuse.install_hd);
their saved colour variations are made again (fuse_colour.regenerate_all) so they get HD too.
The model's own files (anim.json, texture.png) are never changed."""
import glob, json, os, sys
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import fuse, fuse_colour as fc


def sources_of(info):
    """{block id: Src} for a built fusion's build_info, or raises fuse.Stop"""
    out = {}
    for sid in info["blocks"]:
        spec = info["base"] if sid == "base" else (info["ops"][int(sid[5:])]["donor"] if sid.startswith("donor") and int(sid[5:]) < len(info["ops"]) else None)
        if spec is None: raise fuse.Stop("block %s has no known part" % sid)
        out[sid] = fuse.load_model(spec)
    return out


def blocks_match(info, lo_arr, sources):
    """True when every block of the built low-res sheet equals the crop of its source's low-res sheet"""
    for sid, blk in info["blocks"].items():
        x0, y0, x1, y1 = blk["source_rect"]; px, py = blk["at"]
        a = np.array(sources[sid].tex.crop((x0, y0, x1, y1))); b = lo_arr[py:py + y1 - y0, px:px + x1 - x0]
        if a.shape != b.shape or not (a == b).all(): return False
    return True


def backfill(model_id):
    """'made' | 'none' (no part has an HD sheet) | 'skipped: why'"""
    d = "%s/%s" % (fuse.FUS, model_id)
    info = json.load(open(d + "/build_info.json")); lo = np.array(Image.open(d + "/texture.png").convert("RGBA"))
    try: sources = sources_of(info)
    except fuse.Stop as e: return "skipped: %s" % e
    if not blocks_match(info, lo, sources): return "skipped: the sheet does not match the parts' sheets"
    hd = fuse.finish_texture_hd(sources, info)
    if hd is None: return "none"
    hd.save(d + "/texture_hd.png")
    if os.path.exists(fuse.MODELS + "/%s/anim.json" % model_id):
        fuse.install_hd(model_id, hd)
        if os.path.isdir("%s/%s" % (fc.VARDIR, model_id)): fc.regenerate_all(model_id)
    return "made"


def main(argv):
    ids = argv or [os.path.basename(os.path.dirname(p)) for p in sorted(glob.glob(fuse.FUS + "/m*/build_info.json")) if not os.path.exists(os.path.dirname(p) + "/texture_hd.png")]
    count = {}
    for i in ids:
        r = backfill(i); count[r.split(":")[0]] = count.get(r.split(":")[0], 0) + 1
        if r != "made": print(i, r)
    print(count)


if __name__ == "__main__":
    try: main(sys.argv[1:])
    except fuse.Stop as e: print("STOP: %s" % e); sys.exit(2)
