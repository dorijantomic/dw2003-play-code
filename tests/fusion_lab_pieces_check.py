"""Helper for tests/fusion-lab-pieces.test.js: prints JSON about the fusion pieces rules of tools/fusion_lab_server.py and tools/fusion_battle.py.
Prints {"skip": true} when the private data is absent. No disc numbers are stored here."""
import json, os, random, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb
if not os.path.exists(fb.DATA + "/enemies.json") or not os.path.exists(fb.GAME + "/battle/model_map.json"):
    print(json.dumps({"skip": True})); sys.exit(0)
import fusion_lab_server as srv
out = {}


def err(fn):
    try: fn(); return None
    except ValueError as e: return str(e)


out["pair_args"] = srv.build_args({"base": "m005grey", "ops": [{"part": "arms", "donor": "m019kabu", "donor_chain": "1,2,3;4,5,6"}]})
out["side_args"] = srv.build_args({"base": "m005grey", "ops": [{"part": "arms", "side": "left", "donor": "m019kabu", "donor_side": "right", "donor_chain": "1,2,3"}]})
out["same_side_default"] = srv.build_args({"base": "m005grey", "ops": [{"part": "legs", "side": "right", "donor": "m012mtgr"}]})
base_op = {"part": "arms", "side": "left", "donor": "m019kabu"}
out["err_side_on_head"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [{"part": "head", "side": "left", "donor": "m019kabu"}]}))
out["err_bad_side"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [dict(base_op, side="up")]}))
out["err_twice"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [base_op, dict(base_op, donor="m012mtgr")]}))
out["err_pair_and_side"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [{"part": "arms", "donor": "m012mtgr"}, base_op]}))
out["err_two_lists_on_a_side"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [dict(base_op, donor_chain="1,2;3,4")]}))
out["err_donor_side_alone"] = err(lambda: srv.build_args({"base": "m005grey", "ops": [{"part": "arms", "donor_side": "left", "donor": "m019kabu"}]}))
c = srv.api_candidates("m005grey", "arms", "left")
out["cand_side"] = {"side": c["side"], "one_list": all(";" not in x["spec"] for x in c["candidates"]), "n": len(c["candidates"]),
                    "has_limits_key": all("limits" in x for x in c["candidates"])}
out["anat_has_side_ignored"] = srv.anat_has({"arms": [{"side": "left"}]}, "arms", "right") is True
out["donors_by_kind"] = fb.donors_by_kind([{"part": "arms", "side": "left", "donor": "A"}, {"part": "arms", "side": "right", "donor": "B"},
                                          {"part": "arms", "donor": "A"}, {"part": "head", "donor": "C"}])
# both donors' techniques kept: find two species with an arm technique, base with none
mm = fb.model_map(); arm = {}
for name, f in mm.items():
    if not (srv.is_model(f) and fb.species_block(f) is None): continue
    try: nd = fb.species_node(f)
    except Exception: continue
    ms = [m for m in nd["moves"] if m["group"] == "arms"]
    if ms and f not in arm.values(): arm[name] = f
    if len(arm) >= 2: break
if len(arm) >= 2:
    (na, fa), (nb, fb_) = list(arm.items())[:2]
    base = next(f for f in mm.values() if srv.is_model(f) and f not in (fa, fb_) and fb.species_block(f) is None
                and not [m for m in fb.species_node(f)["moves"] if m["group"] == "arms"])
    r = fb.compute_node(base, [{"part": "arms", "side": "left", "donor": fa}, {"part": "arms", "side": "right", "donor": fb_}])
    ids = {m["id"] for m in r["moves"]}
    want = [next(m["id"] for m in fb.species_node(f)["moves"] if m["group"] == "arms") for f in (fa, fb_)]
    out["both_donors"] = {"want": want, "kept_or_noted": [(w in ids) or any("left out" in n and str(w) in n for n in r["notes"]) for w in want],
                          "parts": [p["folder"] for p in r["participants"]]}
rng = random.Random(7); bad = []
for _ in range(6):
    try: d = srv.api_random(rng)
    except ValueError as e: bad.append(str(e)); continue
    e = err(lambda: srv.build_args({"base": d["base"], "ops": d["ops"]}))
    if e: bad.append(e)
out["random_ops_valid"] = bad
print(json.dumps(out))
