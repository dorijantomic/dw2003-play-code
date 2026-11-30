"""Helper for tests/fusion-lab-donor-rule.test.js: who the Lab refuses as a donor. Reads the private game data; prints {"skip": true} when absent."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT + "/tools")
import fusion_battle as fb

if not os.path.exists(fb.DATA + "/enemies.json") or not os.path.exists(fb.DATA + "/card_catalog.json"):
    print(json.dumps({"skip": True})); sys.exit(0)
stage = {c["name"]: c["stage"] for c in json.load(open(fb.DATA + "/card_catalog.json"))["cards"] if c.get("stage")}
rows = []
for m in sorted(os.listdir(fb.MODELS)):
    if m[:1] != "m" or not m[1:4].isdigit() or fb.is_fusion_folder(m) or not os.path.exists("%s/%s/anim.json" % (fb.MODELS, m)): continue
    rows.append({"id": m, "names": fb.names_of(m), "blocked": fb.species_block(m), "stages": [stage[n] for n in fb.names_of(m) if n in stage]})
print(json.dumps({"rows": rows, "roots": sorted(fb.rookie_names())}))
