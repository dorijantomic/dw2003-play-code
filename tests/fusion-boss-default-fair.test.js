// Every way to make a Fusion Lab boss reads Fair by default (Bug Emperor shape: big stats, ONE soft move, saved at Amaterasu).
// Make boss, Update boss (same call again), the stage change of a saved boss and a retune with no sliders all give a Fair boss whose
// fight is as short as Fair allows, not the 14-turn sponge. Reads the private game data through python; skipped when absent.
// The blend below is made-up round numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CODE = `import sys, json, os, tempfile
sys.path.insert(0, ${JSON.stringify(join(root, "tools"))})
import balance_band as bb, fusion_battle as fb
if not bb.available():
    print(json.dumps({"skip": True})); sys.exit(0)
tmp = tempfile.mkdtemp(prefix="bossfair")
fb.DATA = tmp; fb.BOSS_FILE = tmp + "/fusion_lab_bosses.json"
BLEND = {"str": 800, "def": 680, "spt": 760, "wis": 700, "spd": 900}
MOVES = [334, 0, 0]
def pick(n):
    return {k: n.get(k) for k in ("label", "t_win", "ratio", "dmg_pct", "total", "strength", "hp_pct")}
out = {}
# Make boss and Update boss: the same call (stage only, the page sends no strength)
out["make"] = pick(fb.fair_numbers(BLEND, MOVES, "amaterasu", {})["numbers"])
out["make_authored_none"] = pick(fb.fair_numbers(BLEND, MOVES, "amaterasu")["numbers"])
# a saved boss: retune with no sliders, then a stage change, then back
rec = {"id": "lab_m999test", "level": 1, "hp": 1, "statScale": 1, "moves": MOVES, "stage": "amaterasu", "preview": {"stats": BLEND}, "authored": {"strength": 100, "hpPct": 100}}
fb.update_bosses(lambda b: b.__setitem__(rec["id"], rec))
out["retune"] = pick(fb.retune_boss("lab_m999test")["new"])
out["stage_change"] = {st: pick(fb.retune_boss("lab_m999test", stage=st)["new"]) for st in ("east", "control", "amaterasu")}
out["after_hard"] = pick(fb.retune_boss("lab_m999test", label="Hard")["new"])
out["back_to_fair"] = pick(fb.retune_boss("lab_m999test", label="Fair")["new"])
print(json.dumps(out))`;
const run = spawnSync("python3", ["-c", CODE], { encoding: "utf8", timeout: 300000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
test("the python helper ran", () => { assert.ok(data, run.stderr); });

test("Make boss / Update boss: the default reads Fair, its win ratio inside 1.8-5, and the fight is no longer than 10 boss turns", { skip }, () => {
  for (const k of ["make", "make_authored_none"]) {
    const n = data[k];
    assert.equal(n.label, "Fair", k);
    assert.ok(n.ratio >= 1.8 && n.ratio <= 5, k + " ratio " + n.ratio);
    assert.ok(n.t_win <= 10, k + " t_win " + n.t_win);
    assert.equal(n.strength, 100);
    assert.equal(n.hp_pct, 100);
  }
});

test("a saved boss refit with no sliders, a stage change or the Fair pick reads Fair at every stage", { skip }, () => {
  assert.equal(data.retune.label, "Fair");
  for (const [st, n] of Object.entries(data.stage_change)) assert.equal(n.label, "Fair", st);
  assert.equal(data.after_hard.label, "Hard");
  assert.equal(data.back_to_fair.label, "Fair");
  assert.ok(data.back_to_fair.t_win <= 10, "t_win " + data.back_to_fair.t_win);
});
