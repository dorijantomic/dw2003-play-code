// B060: a Lab boss made while a colour variation is on show fights in that variation's model folder.
// The rule is tools/fusion_battle.py boss_model_folder; run through python, no disc data needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
function folder(model, shown, available) {
  const code = `import sys, json; sys.path.insert(0, ${JSON.stringify(join(root, "tools"))})
import fusion_battle as fb
a = json.loads(sys.argv[1])
print(json.dumps(fb.boss_model_folder(a[0], a[1], a[2])))`;
  const r = spawnSync("python3", ["-c", code, JSON.stringify([model, shown, available])], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test("a shown variation of this fusion that is installed becomes the boss model", () => {
  assert.equal(folder("m899test1", "m899test1_red", ["m899test1_red"]), "m899test1_red");
});
test("the plain fusion shown (or nothing shown) keeps the plain folder", () => {
  assert.equal(folder("m899test1", "m899test1", ["m899test1_red"]), "m899test1");
  assert.equal(folder("m899test1", null, ["m899test1_red"]), "m899test1");
});
test("another fusion, a deleted or an uninstalled variation falls back to the plain folder", () => {
  assert.equal(folder("m899test1", "m899test2_red", ["m899test1_red"]), "m899test1");
  assert.equal(folder("m899test1", "m899test1_gone", ["m899test1_red"]), "m899test1");
  assert.equal(folder("m899test1", "m899test1_red", []), "m899test1");
});
