"""Helper for tests/fusion-lab-dna-forms.test.js: the three Jogress-only forms (Agunimon, BladeGarurumon, AncientGreymon) as torso and as donor.
Reads the private game data; prints {"skip": true} when absent."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb

if not os.path.exists(fb.DATA + "/enemies.json") or not os.path.exists(fb.DATA + "/jogress_scripts.json"):
    print(json.dumps({"skip": True})); sys.exit(0)
NAMES = ("Agunimon", "BladeGarurumon", "AncientGreymon")
mm = fb.model_map()
other = mm["Airdramon"]          # a Champion with an enemies.json row: the other end of every test fusion
out = {"other": other, "rows": {}, "medians": {k: v[0] for k, v in fb.stage_medians().items()}, "roots": sorted(fb.rookie_names())}
for n in NAMES:
    f = mm[n]
    row = fb.form_row(n)
    clean = None if row is None else {k: v for k, v in row.items() if k != "_form"}
    torso = fb.battle_data(f, [{"part": "head", "donor": other}])
    donor = fb.battle_data(other, [{"part": "head", "donor": f}, {"part": "arms", "donor": f}])
    out["rows"][n] = {"folder": f, "block": fb.species_block(f), "row": clean, "form": None if row is None else row["_form"],
                      "torso": torso, "donor": donor}
print(json.dumps(out))
