// Fusion Lab: real part names in colour names (partWordOf), the bone -> part-word map of /api/partnames (plain Digimon, built fusion mapped back to
// its sources), and deleting a colour variation (everything it made goes; never one a boss uses). The python parts skip when the private data is missing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { partWordOf, familyName } from "../web/fusion-lab-colour-names.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const hasLab = existsSync(join(homedir(), "dw3-fusion", "tools", "fuse.py")) && existsSync(join(root, "web", "assets", "battle", "models", "m136tusk", "anim.json"));

test("a family sitting mostly on bones of one part word takes that word", () => {
  const names = { 3: "Horn", 4: "Horn", 5: "Hand" };
  assert.equal(partWordOf(new Map([[3, 5], [4, 4], [5, 1]]), names), "Horn");
  assert.equal(partWordOf(new Map([[3, 3], [5, 3]]), names), null, "an even split names nothing");
  assert.equal(partWordOf(new Map([[3, 5], [9, 6]]), names), null, "bones with no known name count against the word");
  assert.equal(partWordOf(new Map(), names), null);
  assert.equal(familyName(partWordOf(new Map([[3, 2]]), names), "accent", "gold"), "Horn - accent, gold");
});

function py(code) {
  const pre = `import sys, json, os\nsys.path.insert(0, ${JSON.stringify(join(root, "tools"))})\nimport fusion_lab_server as S\n`;
  const r = spawnSync("python3", ["-c", pre + code], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split("\n").pop());
}

test("part names of a built fusion go back to the bones they came from", { skip: !hasLab }, () => {
  const r = py(`
S.bodies_record = lambda m: {"A": {"boneList": [{"i": 0, "r": "root"}, {"i": 1, "r": "torso"}, {"i": 2, "r": "head"}, {"i": 3, "r": "hand"}]},
                             "D": {"boneList": [{"i": 0, "r": "root"}, {"i": 1, "r": "horn"}, {"i": 2, "r": "wing-tip"}, {"i": 3, "r": "tail-seg"}]}}.get(m)
S.read_json = lambda p, d=None: ({"base": "A", "ops": [{"donor": "D", "base_bones": [[2]], "donor_bones": [[1, 2]], "slots": [[[0, 1]]]},
                                                       {"donor": "D", "base_bones": [[3]], "donor_bones": [[1, 3]], "slots": [[[0, 1]]]}],
                                 "adds": [{"donor": "D", "new_bones": [4], "donor_bones": [2]}]} if p == "FUSBI" else {})
S._build_info_path = lambda m: "FUSBI" if m == "F" else None
S.fuse.overrides_path = lambda: "none"
print(json.dumps(S._part_names("F", [])))`);
  // bone 2 took donor bones 1 (Horn) and 2 (Wing): two words = no name; bone 3 took Horn and Tail = no name; bone 4 is the donor's wing; bone 3 of A (Hand) is gone
  assert.deepEqual(r, { 4: "Wing" });
});

test("a plain model's names come from its bone roles; the endpoint answers for a variation id too", { skip: !hasLab }, () => {
  const r = py(`print(json.dumps([S.api_partnames("m136tusk"), S.api_partnames("m136tusk_nosuchvariation")["of"]]))`);
  const n = Object.values(r[0].names);
  assert.ok(n.includes("Head") && n.includes("Hand"), "Tusrumon has a head and hands by bodies.json");
  assert.equal(r[0].bones, 23);
  assert.ok(!n.includes("Eyes"), "no eyes word exists in the data: none is made up");
  assert.equal(r[1], "m136tusk");
});

test("deleting a variation removes its folder, installed model, sheet, HD sheet and manifest line; a boss's variation is refused", { skip: !hasLab }, () => {
  const r = py(`
m = "m136tusk"; slug = "zzdeltest"; vid = m + "_" + slug
c = S.api_colour(m)["pieces"]
pid, pc = next((k, v) for k, v in c.items() if v["groups"])
ch = [{"piece": pid, "from": pc["groups"][0]["mean"], "to": [200, 30, 30]}]
S.api_variation_save({"model": m, "name": slug, "changes": ch})
made = S.variation_leftovers(vid)
vdir = os.path.join(S.fcol.VARDIR, m, slug); vjson = vdir + ".json"
before = [os.path.exists(vdir), os.path.exists(vjson)]
real = S.fb.read_bosses
S.fb.read_bosses = lambda: {"lab_x": {"id": "lab_x", "displayName": "Test boss", "modelFolder": vid}}
try: S.api_variation_delete({"model": m, "slug": slug}); refused = None
except ValueError as e: refused = str(e)
still = [os.path.exists(vdir), os.path.exists(vjson)] + [bool(S.variation_leftovers(vid))]
S.fb.read_bosses = real
S.api_variation_delete({"model": m, "slug": slug})
print(json.dumps(dict(made=len(made), before=before, refused=refused, still=still, after=S.variation_leftovers(vid), vdir=[os.path.exists(vdir), os.path.exists(vjson)])))`);
  assert.ok(r.made >= 2, "the installed model folder and sheet exist after saving: " + r.made);
  assert.deepEqual(r.before, [true, true]);
  assert.match(r.refused, /Test boss/);
  assert.deepEqual(r.still, [true, true, true], "a refused delete changed nothing");
  assert.deepEqual(r.after, []);
  assert.deepEqual(r.vdir, [false, false]);
});
