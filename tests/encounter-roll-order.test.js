// B051: the random encounter is rolled where it always was (when the field hand-off ends), so the random stream is drawn in the
// same order as before the speed work. Warming the fight's sheets at the trigger uses candidateEnemies, which draws nothing.
//
// Old order (read from git HEAD web/battle/core/start.ts and web/game/battle-launch.ts):
//   trigger        triggerRandomEncounter -> startFieldBattle(...)           (no draw)
//   wipe ticks     ambient stage actors draw (engine/systems/point-record-actor/triple.ts)
//   wipe ends      startRandom: await loadData(); B.pickEnemy(...)           (exactly ONE RAND_U16, after the ambient draws)
// The roll reads the table word at (index + 1) of the stream state it meets, so "draws before it" decide the enemy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { RAND_U16, randU16Index, randU16SetSeed } from "../web/vendor/engine.js";
import { makeLoad } from "../web/battle/core/load.js";
import { makeStart } from "../web/battle/core/start.js";

const read = (p) => JSON.parse(readFileSync(p, "utf8"));
const stageEncDB = read("web/assets/data/stage_encounters.json");
const fieldEncDB = read("web/assets/data/field_encounters.json");
const zoneGridDB = read("web/assets/data/zone_grids.json");

function context() {
  const B = { stageEncDB, fieldEncDB, zoneGridDB, storyOrdinal: () => 0, entryKey: () => undefined, loadData: async () => {} };
  Object.assign(B, makeLoad(B));
  Object.assign(B, makeStart(B));
  return B;
}

// a spot of each map that has a zone (the first grid cell holding a zone number)
function spotOf(mapId) {
  const look = zoneGridDB.stages[mapId.replace(/\D/g, "")];
  if (!look) return null;
  if ("uniform" in look) return [0, 0];
  const i = look.grid.findIndex((z) => z > 0);
  return i < 0 ? null : [(i % look.w) * look.cell + 1, Math.floor(i / look.w) * look.cell + 1];
}

// s330 and s455/s465 have an encounter table with ambient stage actors around; s460 has none (see the last test but one).
for (const map of ["s330", "s455", "s465"]) {
  test(`${map}: ambient draws during the hand-off come BEFORE the roll, as before the speed work`, async () => {
    const [x, y] = spotOf(map) ?? [0, 0];
    for (const start of [0, 1, 777, 2048, 4000]) {
      for (const ambient of [0, 4]) {
        randU16SetSeed(start);
        const B = context();
        const calls = [];
        const real = B.pickEnemy;
        B.pickEnemy = (...a) => { calls.push(["roll", randU16Index()]); return real(...a); };
        B.candidateEnemies(map, x, y);                    // the trigger's prewarm: must draw nothing
        assert.equal(randU16Index(), start, "the trigger draws no random number");
        for (let i = 0; i < ambient; i++) { calls.push(["ambient", randU16Index()]); RAND_U16(); }
        await B.startRandom(map, x, y, () => {}, null, () => {}).catch(() => {});   // the hand-off ended (startParty fails on the stub: after the roll)
        assert.deepEqual(calls.map((c) => c[0]), [...Array(ambient).fill("ambient"), "roll"]);
        assert.equal(calls.at(-1)[1], (start + ambient) & 0xfff, "the roll is the draw after the ambient ones");
        assert.equal(randU16Index(), (start + ambient + (stageEncDB.stages[map.slice(1)] ? 1 : 0)) & 0xfff, "exactly one draw for the roll");
      }
    }
  });

  test(`${map}: the enemy of every possible roll is among the candidates that were warmed`, () => {
    const [x, y] = spotOf(map) ?? [0, 0];
    const B = context();
    const names = new Set(B.candidateEnemies(map, x, y).map((e) => e.name));
    for (let s = 0; s < 4096; s++) {
      randU16SetSeed(s);
      const roll = B.pickEnemy(map, x, y);
      if (roll?.party?.[0]) assert.ok(names.has(roll.party[0].name), `${map} stream ${s}: ${roll.party[0].name}`);
    }
  });
}

test("s460 has no encounter table: no candidates and the roll draws nothing", async () => {
  randU16SetSeed(10);
  const B = context();
  assert.deepEqual(B.candidateEnemies("s460", 100, 100), []);
  assert.equal(B.pickEnemy("s460", 100, 100), null);
  assert.equal(randU16Index(), 10);
});

test("the trigger rolls nothing and the hand-off's roll is startRandom's own pickEnemy (source)", () => {
  const launch = readFileSync("web/game/battle-launch.ts", "utf8");
  assert.match(launch, /void battle\.prewarmFight\(mapId, x, y\)/);
  assert.doesNotMatch(launch, /rolled/);
  const start = readFileSync("web/battle/core/start.ts", "utf8");
  assert.match(start, /await B\.loadData\(\);\r?\n\s*const roll = B\.pickEnemy\(mapId, x, y\);/);
  const body = start.slice(start.indexOf("async function prewarmFight"), start.indexOf("// Start a random encounter"));
  assert.doesNotMatch(body, /pickEnemy|rollEncounter|RAND_U16/);
  const load = readFileSync("web/battle/core/load.ts", "utf8");
  const cand = load.slice(load.indexOf("function candidateEnemies"), load.indexOf("// The encounter-rate level"));
  assert.doesNotMatch(cand, /RAND_U16|B\.pickEnemy/);
});
