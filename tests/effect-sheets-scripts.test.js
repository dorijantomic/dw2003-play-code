// B048: the effect sheets a fight needs are read from the clip scripts' op3 records, and an action whose sheet is
// not ready yet waits a short time at its start instead of skipping its sprites.
import test from "node:test";
import assert from "node:assert/strict";
import { scriptEffectTypes } from "../web/fight/script-effect-types.js";
import { EffectSheets, effectSheetStats, effectSheetsNow, loadEffectAssets } from "../web/fight/effect-sheets.js";
import { ActorAnimator, SHEET_HOLD_MAX_MS } from "../web/fight/actor-animator.js";
import { warmModelEffectSheets, warmEffectSheetsFor } from "../web/battle/core/effect-warm.js";

const manifest = {
  types: { 2: { arch: 0, records: [] }, 4: { arch: 2, records: [] }, 1009: { arch: 3, records: [] }, 46: { arch: 5, records: [] } },
  archives: { 0: { sheet: "arch00.png", clips: {} }, 2: { sheet: "arch02.png", clips: {} }, 3: { sheet: "arch03.png", clips: {} }, 5: { sheet: "arch05.png", clips: {} } },
};

test("scriptEffectTypes: op3 spawns and preloads, 9999 is the technique's own effect, other ops are ignored", () => {
  const ops = [
    { op: 3, words: [0, 2, 0, -896, 5120] },
    { op: 3, words: [0, 9999, 0, 0, 0] },
    { op: 3, words: [1, 1009] },            // a preload still names a sheet the clip will draw
    { op: 3, words: [0, -1, 0, 0, 0] },
    { op: 6, words: [0, 220, 0, 0, 0, 0, 0, 0] },
    { op: 3, words: [0, 2, 1, 1, 1] },      // once only
  ];
  assert.deepEqual(scriptEffectTypes(ops, 4).sort((a, b) => a - b), [2, 4, 1009]);
  assert.deepEqual(scriptEffectTypes(ops, null).sort((a, b) => a - b), [2, 1009]);   // no current effect: the faithful skip
  assert.deepEqual(scriptEffectTypes(null), []);
});

function sheetsWithJobs() {
  const jobs = [];
  const sheets = new EffectSheets(manifest, "fx", () => Promise.resolve({}), () => new Promise((res) => { jobs.push(() => res({ width: 2, height: 2, close() {} })); }));
  const flush = async () => { for (let i = 0; i < 20; i++) { await Promise.resolve(); while (jobs.length) { jobs.shift()(); await Promise.resolve(); } } };
  return { sheets, flush };
}

test("pending(): names the sheets not drawable yet, starts them at the front, leaves out failed and unknown sheets", async () => {
  const { sheets, flush } = sheetsWithJobs();
  assert.deepEqual(sheets.pending(["3", "7"]), ["3"]);          // 7 has no sheet: it would never come
  await flush();
  assert.deepEqual(sheets.pending(["3"]), []);
  assert.ok(sheets.isReady("3"));
});

function animatorHolding(archs) {
  const a = Object.create(ActorAnimator.prototype);
  a._sheetHold = { archs, since: performance.now() };
  return a;
}

test("a sheet that failed or does not exist never holds an action", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => manifest });
  try {
    const { sheets } = await loadEffectAssets("fx-hold-test");
    assert.equal(effectSheetsNow() !== null, true);
    const a = animatorHolding(["2"]);
    // the shared sheets object is the one loadEffectAssets made: its jobs run through the real fetch/createImageBitmap, which node lacks,
    // so the sheet fails; a failed sheet must not hold an action forever
    sheets.pending(["2"]);
    for (let i = 0; i < 50; i++) await new Promise((r) => setTimeout(r, 0));
    assert.equal(a._sheetsHeld(), false, "a failed or missing sheet does not hold");
    assert.equal(a._sheetHold, null);
  } finally { globalThis.fetch = realFetch; }
});

test("the hold ends at the limit even when the sheet never arrives", () => {
  const { sheets } = sheetsWithJobs();
  const a = animatorHolding(["3"]);
  a._sheetHold.since = performance.now() - SHEET_HOLD_MAX_MS - 1;
  const before = effectSheetStats.heldMs;
  // effectSheetsNow() is the shared one; pending() on it would be empty or failed, so force the time limit path
  assert.equal(a._sheetsHeld(), false);
  assert.ok(effectSheetStats.heldMs >= before + SHEET_HOLD_MAX_MS);
  assert.ok(sheets);
});

test("the longest wait is within half a second", () => { assert.ok(SHEET_HOLD_MAX_MS <= 500); });

test("warmModelEffectSheets: every op3 type of the body's scripts plus each technique's own script, one technique a task", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: true, json: async () => manifest, blob: async () => ({}) });
  try {
    await warmEffectSheetsFor([{ techs: [1, 53] }], {}, [{ attack: 220 }]);
    const asked = [];
    const body = {
      model: { actions: [{ ops: [{ op: 3, words: [0, 46, 0, 0, 0] }] }, null] },
      techEffectTypes: (id) => { asked.push(id); return id === 53 ? [4, 1009] : [2]; },
    };
    await warmModelEffectSheets("player", body);
    assert.deepEqual(asked, [1, 53], "the player's techs, not the enemy's");
    await warmModelEffectSheets("enemy", { model: { actions: [] }, techEffectTypes: (id) => { asked.push(id); return []; } });
    assert.deepEqual(asked, [1, 53, 220]);
  } finally { globalThis.fetch = realFetch; }
});
