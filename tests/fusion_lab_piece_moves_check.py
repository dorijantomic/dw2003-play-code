"""Helper for tests/fusion-lab-piece-moves.test.js: a swap-by-bones piece brings its donor techniques into battle by what the donor bones are.
Reads the private game data; prints {"skip": true} when it is absent. Relations only, no disc numbers stored here."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb

if not os.path.exists(fb.DATA + "/enemies.json") or not os.path.exists(fb.MOVES) or not os.path.exists(fb.HOME + "/dw3-knowledge/bodies.json"):
    print(json.dumps({"skip": True})); sys.exit(0)
CLOCK, GREY, DINO, KOGU, SIRA = "m143clok", "m005grey", "m386dino", "m385kogu", "m049sira"


def piece(donor, dbones, bbones, **kw):
    return dict({"part": "piece", "donor": donor, "donor_bones": dbones, "base_bones": bbones}, **kw)


def show(base, ops):
    d = fb.battle_data(base, ops)
    return {"moves": [{"slot": m["slot"], "id": m["id"], "emitter": m["emitter"], "from": m["from"], "reason": m["reason"]} for m in d["moves"]],
            "notes": d.get("notes", [])}


out = {}
out["right_to_right"] = show(CLOCK, [piece(DINO, [10, 11], [14, 15], mirror="no")])      # Clockmon right forearm+hand <- Dino right forearm+hand
out["right_onto_left"] = show(CLOCK, [piece(DINO, [10, 11], [17, 18], mirror="yes")])    # the same donor piece onto the LEFT arm
out["old_arms_kind"] = show(CLOCK, [{"part": "arms", "donor": DINO}])
out["head_piece"] = show(GREY, [piece(SIRA, [3], [2])])
out["cape_piece"] = show(CLOCK, [piece(SIRA, [10], [1])])
out["two_donors"] = show(CLOCK, [piece(DINO, [10, 11], [14, 15], mirror="no"), piece(KOGU, [14, 15], [17, 18], mirror="no")])
out["no_arm_technique"] = show(CLOCK, [piece(GREY, [5, 6], [14, 15])])
try:
    nd = fb.node("m890lab1") if os.path.exists(fb.FUS + "/m890lab1/build_info.json") else None
    out["fusion_with_piece"] = {"ok": True, "has_node": nd is not None}
except Exception as e:      # reported by the test
    out["fusion_with_piece"] = {"ok": False, "error": repr(e)}
print(json.dumps(out))
