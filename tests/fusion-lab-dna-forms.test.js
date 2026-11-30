// Fusion Lab: the three Jogress-only forms (Agunimon, BladeGarurumon, AncientGreymon) have no enemies.json row, no level in the evolution lines
// and an all-1 stat stub in digimon.json. They are not rookies, so the lab must let them be torso and donor, with battle data worked out from
// the disc data of the Digimon that fuse into them (jogress_scripts.json + digimon.json), and say so in plain words.
// Private game data via python; skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_dna_forms_check.py")], { encoding: "utf8", timeout: 120000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
const NAMES = ["Agunimon", "BladeGarurumon", "AncientGreymon"];
const LEVEL = { Agunimon: 5, BladeGarurumon: 5, AncientGreymon: 99 };
const STAGE = { Agunimon: "champion", BladeGarurumon: "champion", AncientGreymon: "mega" };
const STATS = ["str", "def", "spt", "wis", "spd"];

test("the helper ran", { skip }, () => assert.ok(data, run.stderr));
test("none of the three is refused", { skip }, () => {
  for (const n of NAMES) assert.equal(data.rows[n].block, null, n);
});
test("each has a form row: the level and stage of the Digimon that fuse into it", { skip }, () => {
  for (const n of NAMES) {
    const f = data.rows[n].form;
    assert.ok(f, n);
    assert.equal(f.level, LEVEL[n], n);
    assert.equal(f.stage, STAGE[n], n);
  }
});
test("the stat total is the stage median (rounded per stat) and every stat is above the stub's 1", { skip }, () => {
  for (const n of NAMES) {
    const row = data.rows[n].row;
    const total = STATS.reduce((s, k) => s + row[k], 0);
    assert.ok(Math.abs(total - data.medians[STAGE[n]]) <= 3, `${n} total ${total} vs median ${data.medians[STAGE[n]]}`);
    for (const k of STATS) assert.ok(row[k] > 1, `${n} ${k}`);
  }
});
test("the shares come from the fusing Digimon, not a flat split", { skip }, () => {
  for (const n of NAMES) {
    const row = data.rows[n].row;
    assert.ok(new Set(STATS.map((k) => row[k])).size > 1, n);
  }
});
test("each has a Fight and a special 1 worked out from its sources, with a known emitter", { skip }, () => {
  for (const n of NAMES) {
    const row = data.rows[n].row;
    assert.ok(row.attack > 0 && row.move_1 > 0, n);
    const mv = data.rows[n].torso.moves;
    assert.ok(mv.length >= 2, n);
    for (const m of mv) assert.notEqual(m.emitter, "unknown", n + " " + m.name);
  }
});
test("as torso: /api/battle data says where each number came from, in words about the DNA fusion", { skip }, () => {
  for (const n of NAMES) {
    const t = data.rows[n].torso;
    assert.equal(t.ok, true);
    assert.deepEqual(t.eligibility.map((e) => e.blocked), [null, null], n);
    assert.equal(t.unavailable, undefined, n);
    const src = t.sources.find((s) => s.name === n);
    assert.equal(src.kind, "form");
    assert.match(src.text, /Jogress|DNA/, n);
    assert.match(src.text, /no enemies\.json row/, n);
    assert.equal(src.stats.length, 5, n);
    assert.ok(t.level && t.level.level >= LEVEL[n], n);
    assert.equal(t.boss_ready, true, n + " " + JSON.stringify(t.blockers));
  }
});
test("as donor: the same, and the donor's parts are named", { skip }, () => {
  for (const n of NAMES) {
    const d = data.rows[n].donor;
    assert.deepEqual(d.eligibility.map((e) => e.blocked), [null, null], n);
    assert.ok(d.participants.includes(n), n);
    assert.ok(d.sources.some((s) => s.name === n && /Jogress|DNA/.test(s.text)), n);
    assert.equal(d.boss_ready, true, n + " " + JSON.stringify(d.blockers));
  }
});
