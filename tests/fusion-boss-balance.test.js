// Fair boss strength (tools/balance_band.py + fusion_battle.fair_numbers): the stage ladder, the numbers computed to sit in the
// band, and the gate that refuses a boss outside it. Reads the private game data through python; skipped when it is not on this
// machine. The blends below are made-up round numbers, no disc stat block is stored here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const CODE = `import sys, json
sys.path.insert(0, ${JSON.stringify(join(root, "tools"))})
import balance_band as bb, fusion_battle as fb
if not bb.available():
    print(json.dumps({"skip": True})); sys.exit(0)
MOVES = [277, 398, 209]
out = {"stages": bb.stage_list(), "solved": {}, "old": {}, "err": {}}
for st in bb.STAGES:
    bd = bb.band(st)
    per = bd["total_max"] * 0.8 / 5
    blend = {k: per for k in bb.KEYS}
    r = bb.fit(blend, MOVES, st["id"])
    out["solved"][st["id"]] = {"numbers": r["numbers"], "band": {k: bd[k] for k in ("dmg", "t_win", "ratio", "total_max", "level")}}
old = bb.judge({k: 700 for k in bb.KEYS}, MOVES, "north", 58, 33, 3258)
out["old"] = {"ok": old["ok"], "reasons": old["reasons"]}
for name, fn in {
    "nostage": lambda: fb.fair_numbers({k: 300 for k in bb.KEYS}, MOVES, None),
    "badstage": lambda: fb.fair_numbers({k: 300 for k in bb.KEYS}, MOVES, "nowhere"),
}.items():
    try: fn(); out["err"][name] = None
    except ValueError as e: out["err"][name] = str(e)
# never refuse: a boss far too big for its stage, and Thunderhook's shape (big stats, soft moves)
def pick(r):
    n = r["numbers"]
    return {k: n.get(k) for k in ("scale", "hp", "dmg_pct", "t_win", "ratio", "total", "label", "strength", "hp_pct", "fair_scale", "fair_hp")} | {"reasons": r["reasons"], "gave_up": r["gave_up"], "safe": r["safe"], "band": {k: r["band"][k] for k in ("dmg", "t_win", "ratio", "total_max")}}
SOFT = [10, 157, 62]
B3 = {k: 300 for k in bb.KEYS}
out["fit"] = {
    "toobig": pick(bb.fit({k: 900 for k in bb.KEYS}, MOVES, "suzaku")),
    "soft": pick(bb.fit({k: 680 for k in bb.KEYS}, SOFT, "amaterasu")),
    "fair": pick(bb.fit(B3, MOVES, "north")),
    "s50": pick(bb.fit(B3, MOVES, "north", strength=50)),
    "s150": pick(bb.fit(B3, MOVES, "north", strength=150)),
    "s200": pick(bb.fit(B3, MOVES, "north", strength=200)),
    "hp50": pick(bb.fit(B3, MOVES, "north", hp_pct=50)),
}
# every label reachable: the picker solves for it; the sliders (25-1000% strength, up to 1000% HP) reach it too
def reach(blend, moves, stage):
    got = {}
    for L in bb.LABELS:
        n = bb.fit(blend, moves, stage, label=L)["numbers"]
        got[L] = {"label": n["label"], "strength": n["strength"], "hp_pct": n["hp_pct"], "hp": n["hp"], "scale": n["scale"]}
    sl = {}
    for st in (25, 100, 1000):
        for hp in (10, 100, 1000):
            sl["%d/%d" % (st, hp)] = bb.fit(blend, moves, stage, strength=st, hp_pct=hp)["numbers"]["label"]
    return {"picker": got, "sliders": sl, "default": bb.fit(blend, moves, stage)["numbers"]["label"]}
out["reach"] = {"soft": reach({k: 680 for k in bb.KEYS}, SOFT, "amaterasu"), "normal": reach(B3, MOVES, "north"), "early": reach({k: 150 for k in bb.KEYS}, MOVES, "east")}
e1 = bb.evaluate({"str": 700, "def": 800, "spt": 500, "wis": 500, "spd": 400}, 1, 100, [266, 0, 0], 47)       # scale s 1: the moves round to no damage; the hit counts as at least 1
out["tiny"] = {"t_lose": e1["t_lose"], "ratio": e1["ratio"]}
out["fn"] = fb.fair_numbers({k: 900 for k in bb.KEYS}, MOVES, "suzaku")["numbers"]["label"]
print(json.dumps(out))`;
const run = spawnSync("python3", ["-c", CODE], { encoding: "utf8", timeout: 300000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
test("the python helper ran", () => { assert.ok(data, run.stderr); });

test("the stage ladder has the nine stages with plain names and the party level", { skip }, () => {
  assert.equal(data.stages.length, 9);
  for (const s of data.stages) assert.match(s.name, /\(party ~L\d+\)$/);
  assert.ok(data.stages.some((s) => s.name === "Suzaku Hall (party ~L15)"));
  assert.deepEqual(data.stages.map((s) => s.party), [10, 15, 25, 29, 32, 37, 43, 47, 50]);
});

test("every stage: a boss of a fitting size is solved inside the whole band", { skip }, () => {
  for (const [id, r] of Object.entries(data.solved)) {
    assert.ok(r.numbers, id + ": " + r.error);
    const n = r.numbers, b = r.band;
    assert.ok(n.dmg_pct >= b.dmg[0] && n.dmg_pct <= b.dmg[1], id + " dmg " + n.dmg_pct);
    assert.ok(n.t_win >= b.t_win[0] - 0.06 && n.t_win <= b.t_win[1] + 0.06, id + " t_win " + n.t_win);
    assert.ok(n.ratio >= b.ratio[0] && n.ratio <= b.ratio[1], id + " ratio " + n.ratio);
    assert.ok(n.total <= b.total_max, id + " total " + n.total);
    assert.equal(n.level, b.level, id + ": the level is the stage's, not the highest of the parts");
  }
});

test("today's too-strong boss (scale 33, HP 3258, level 58) is still judged in plain words", { skip }, () => {
  assert.equal(data.old.ok, false);
  assert.ok(data.old.reasons.some((t) => t.includes("hits too hard")), data.old.reasons.join(" | "));
  assert.ok(data.old.reasons.some((t) => t.includes("lose")), data.old.reasons.join(" | "));
});

test("no stage or an unknown stage is the only thing Make boss still asks for", { skip }, () => {
  assert.match(data.err.nostage, /pick the stage/);
  assert.match(data.err.badstage, /pick the stage/);
});

const RANK_NAMES = ["Easy", "Fair", "Hard", "Very hard", "Not winnable"];
const RANK = ["Easy", "Fair", "Hard", "Very hard", "Not winnable"];

test("never refuse: a boss far too big for its stage still gets numbers and reads Fair", { skip }, () => {
  const f = data.fit.toobig, b = f.band;
  assert.ok(f.dmg_pct <= b.dmg[1], "hit " + f.dmg_pct);
  assert.ok(f.total <= b.total_max, "total " + f.total);
  assert.ok(f.ratio >= b.ratio[0], "ratio " + f.ratio);
  assert.equal(f.label, "Fair");
  assert.equal(data.fn, f.label, "the make-boss path gives the same fit");
});

test("big stats with soft moves (Thunderhook): reads Fair at the default, stats under the cap, and says what it gave up", { skip }, () => {
  const f = data.fit.soft, b = f.band;
  assert.equal(f.label, "Fair");
  assert.ok(f.total <= b.total_max && f.ratio >= b.ratio[0], JSON.stringify(f));
  assert.ok(f.gave_up.some((t) => t.includes("hits softly")), f.gave_up.join(" | "));
  assert.ok(RANK.indexOf(f.label) <= 1, f.label);
});

test("strength scaler: 100% is the fair fit, more is harder, less is easier, and the numbers say how scaled", { skip }, () => {
  const { fair, s50, s150, s200 } = data.fit;
  assert.equal(fair.strength, 100);
  assert.equal(fair.scale, fair.fair_scale);
  assert.equal(s150.fair_scale, fair.fair_scale);
  assert.equal(s150.scale, Math.round(fair.fair_scale * 1.5));
  assert.ok(s50.scale < fair.scale && s150.scale > fair.scale && s200.scale > s150.scale);
  assert.ok(s50.ratio > fair.ratio && fair.ratio > s150.ratio && s150.ratio > s200.ratio);
  assert.ok(s150.dmg_pct > fair.dmg_pct);
  assert.ok(RANK.indexOf(s50.label) <= RANK.indexOf(fair.label) && RANK.indexOf(fair.label) <= RANK.indexOf(s150.label) && RANK.indexOf(s150.label) <= RANK.indexOf(s200.label));
  assert.ok(RANK.indexOf(s200.label) > RANK.indexOf(fair.label), "200% must read harder than fair");
  assert.equal(s200.safe, false, "above fair on purpose is allowed but flagged");
});

test("HP slider: 50% of the fair HP halves the boss turns to beat it", { skip }, () => {
  const { fair, hp50 } = data.fit;
  assert.equal(fair.hp_pct, 100);
  assert.equal(hp50.fair_hp, fair.hp);
  assert.ok(Math.abs(hp50.hp - Math.round(fair.hp / 2)) <= 1);
  assert.ok(Math.abs(hp50.t_win - fair.t_win / 2) < 0.2, hp50.t_win + " vs " + fair.t_win);
});

test("a scale so low that the moves round to nothing still evaluates (a hit is at least 1)", { skip }, () => {
  assert.ok(Number.isFinite(data.tiny.t_lose) && Number.isFinite(data.tiny.ratio), JSON.stringify(data.tiny));
});

test("every difficulty label is reachable by the picker, for a soft-move boss and for normal ones, at several stages", { skip }, () => {
  for (const [name, r] of Object.entries(data.reach)) {
    for (const L of RANK_NAMES) assert.equal(r.picker[L].label, L, name + ": picking " + L);
    assert.equal(r.default, "Fair", name + ": the default reads Fair");
    assert.ok(r.picker["Not winnable"].hp <= 9999);
  }
});

test("the sliders alone reach Not winnable and Easy, no hidden stop", { skip }, () => {
  for (const [name, r] of Object.entries(data.reach)) {
    const seen = new Set(Object.values(r.sliders));
    assert.ok(seen.has("Not winnable"), name + ": " + [...seen].join(","));
    assert.ok(seen.has("Easy"), name + ": " + [...seen].join(","));
  }
});

test("Thunderhook shape (soft moves, big stats) reads Fair by default, not Easy", { skip }, () => {
  assert.equal(data.reach.soft.default, "Fair");
});
