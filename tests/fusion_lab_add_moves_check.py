"""Helper for tests/fusion-lab-add-moves.test.js: a piece ADDED to a torso (fuse.py --add: tail, wings, or a bone set on a bone) brings its donor's
techniques into battle by the kinds of part it is, like a swapped piece. Reads the private game data; prints {"skip": true} when it is absent."""
import json, os, shutil, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb

if not os.path.exists(fb.DATA + "/enemies.json") or not os.path.exists(fb.MOVES) or not os.path.exists(fb.HOME + "/dw3-knowledge/bodies.json"):
    print(json.dumps({"skip": True})); sys.exit(0)
ANGE, SKUL, KYUB, GREY, AIRD = "m020ange", "m026skul", "m374kybi", "m005grey", "m007aird"
FAKE = "m899addmv1"


def show(base, ops):
    d = fb.battle_data(base, ops)
    return {"moves": [{"slot": m["slot"], "id": m["id"], "name": m["name"], "emitter": m["emitter"], "from": m["from"], "reason": m["reason"]} for m in d["moves"]],
            "notes": d.get("notes", [])}


def tail_bones(folder):
    return sorted(next(b for k, s, b in fb.piece_parts(folder) if k == "tail"))


out = {}
out["tail_with_technique"] = show(ANGE, [{"part": "tail", "add": True, "donor": KYUB}])
out["tail_without_technique"] = show(ANGE, [{"part": "tail", "add": True, "donor": SKUL}])
out["wings_pair"] = show(GREY, [{"part": "wings", "add": True, "donor": AIRD, "side": "left", "donor_side": "left"},
                                {"part": "wings", "add": True, "donor": AIRD, "side": "right", "donor_side": "right"}])
out["add_here_tail_bones"] = show(ANGE, [{"part": "piece", "add": True, "donor": KYUB, "donor_bones": tail_bones(KYUB), "attach_bone": 0}])
out["swap_still_replaces"] = show(GREY, [{"part": "head", "donor": AIRD}])
# a saved fusion: build_info.json with "adds" only (no model files needed for the battle side)
fdir = "%s/%s" % (fb.FUS, FAKE)
try:
    os.makedirs(fdir, exist_ok=True)
    json.dump({"base": ANGE, "ops": [], "adds": [{"kind": "tail", "side": None, "donor_side": None, "donor": KYUB, "donor_path": "/x/%s/anim.json" % KYUB,
                                                   "donor_bones": [], "mirrored": False, "attach_bone": 3}]}, open(fdir + "/build_info.json", "w"))
    out["saved_fusion"] = {"moves": [(m["slot"], m["name"], m["emitter"]) for m in fb.node(FAKE)["moves"]]}
finally:
    shutil.rmtree(fdir, ignore_errors=True)
out["fake_gone"] = not os.path.exists(fdir)
print(json.dumps(out))
