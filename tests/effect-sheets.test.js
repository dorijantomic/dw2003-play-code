// B046: effect sheets are ImageBitmaps made off the main thread; no draw can decode a PNG on it.
import test from "node:test";
import assert from "node:assert/strict";
import { EffectSheets } from "../web/fight/effect-sheets.js";
import { drawEffects } from "../web/fight/effect-player.js";
import { drawUnderEffects } from "../web/fight/effect-under-gl.js";
import { techIdsOf, techEffectTypes } from "../web/battle/core/effect-warm.js";
import { readSource } from "./helpers/source.js";

const manifest = {
  types: { 2: { arch: 0, records: [] }, 4: { arch: 2, records: [] }, 11: { arch: 5, records: [] }, 64: { arch: 9, records: [] } },
  archives: { 0: { sheet: "arch00.png", clips: {} }, 2: { sheet: "arch02.png", clips: {} }, 5: { sheet: "arch05.png", clips: {} }, 9: { sheet: "arch09.png", clips: {} } },
};

function rig() {
  const log = [];
  const pending = [];
  const loadFile = (url) => { log.push(["load", url]); return Promise.resolve({ imgOf: url }); };
  const makeBitmap = (img) => new Promise((res) => {
    log.push(["make", img.imgOf]);
    pending.push(() => res({ closed: false, width: 4, height: 4, from: img.imgOf, close() { this.closed = true; log.push(["close", img.imgOf]); } }));
  });
  const flush = async () => { for (let i = 0; i < 40; i++) { await Promise.resolve(); while (pending.length) { pending.shift()(); await Promise.resolve(); } } };
  return { sheets: new EffectSheets(manifest, "fx", loadFile, makeBitmap), log, flush };
}

test("a sheet that is not ready reads as undefined, its job starts, and the bitmap shows once made", async () => {
  const { sheets, log, flush } = rig();
  assert.equal(sheets.images["0"], undefined);                 // the draw skips this sprite this frame
  assert.deepEqual(log[0], ["load", "fx/arch00.png"]);
  await flush();
  const b = sheets.images["0"];
  assert.equal(b.from, "fx/arch00.png");                       // a bitmap from makeBitmap, never the <img>
  assert.equal(sheets.images["0"], b);                         // same object after: no second decode
  assert.equal(log.filter((c) => c[0] === "make").length, 1);
});

test("jobs run one at a time; a sheet a draw asks for goes to the front", async () => {
  const { sheets, log, flush } = rig();
  sheets.warm(["2", "5"]);                                     // queue: 0 (hit spark), 2, 5; 0 is running
  void sheets.images["9"];                                     // a draw needs 9 now
  await flush();
  const made = log.filter((c) => c[0] === "make").map((c) => c[1]);
  assert.deepEqual(made, ["fx/arch00.png", "fx/arch09.png", "fx/arch02.png", "fx/arch05.png"]);
  let open = 0;
  for (const c of log) {
    if (c[0] === "load") open++;
    if (c[0] === "make") open--;
    assert.ok(open <= 1, "never two sheets in flight");
  }
});

test("warm() releases the sheets the next fight does not use and keeps the hit spark", async () => {
  const { sheets, log, flush } = rig();
  sheets.warm(["2", "5"]); await flush();
  assert.ok(sheets.isReady("2") && sheets.isReady("5") && sheets.isReady("0"));
  sheets.warm(["9"]); await flush();
  assert.ok(sheets.isReady("0"), "hit spark stays");
  assert.ok(!sheets.isReady("2") && !sheets.isReady("5"));
  assert.ok(log.some((c) => c[0] === "close" && c[1] === "fx/arch02.png"));
  assert.ok(sheets.isReady("9"));
});

test("archivesForTypes: the sheet of each effect type; unknown types are left out", () => {
  const { sheets } = rig();
  assert.deepEqual(sheets.archivesForTypes([4, 11, 999]).sort(), ["2", "5"]);
  assert.deepEqual(sheets.universalArchives(), ["0"]);
});

test("a sheet that fails to load stays missing and is not retried every frame", async () => {
  const log = [];
  const sheets = new EffectSheets(manifest, "fx", () => { log.push("load"); return Promise.reject(new Error("404")); }, async () => { throw new Error("no"); });
  void sheets.images["0"]; await new Promise((r) => setTimeout(r, 5));
  void sheets.images["0"]; void sheets.images["0"]; await new Promise((r) => setTimeout(r, 5));
  assert.equal(log.length, 1);
});

test("drawEffects skips a sprite whose bitmap is not ready: no drawImage, no throw", () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => () => { calls.push(k); }, set: () => true });
  const m = { archives: { 3: { clips: { 1: { x: 0, y: 0, w: 8, h: 8, ox: 0, oy: 0 } } } } };
  const s = { arch: 3, frame: 1, clutShift: 0, screen: true, pos: { x: 0, y: 0, z: 32767 }, dx: 0, dy: 0, sx: 1, sy: 1, rotX: 0, rotY: 0, rotZ: 0, type: 1020 };
  drawEffects(ctx, [s], m, { 3: undefined }, { centerX: 160, centerY: 120, pxScale: 1, worldToScreen: () => null });
  assert.ok(!calls.includes("drawImage"));
});

// ── the GL pass: a bitmap sheet is never uploaded whole ───────────────────────
function fakeGl() {
  const calls = [];
  const gl = new Proxy({ calls }, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === "string" && /^[A-Z_0-9]+$/.test(k)) return k;
      return (...a) => {
        calls.push([k, ...a]);
        if (k === "getParameter") return a[0] === "COLOR_WRITEMASK" ? [true, true, true, true] : null;
        if (k === "getVertexAttrib" || k === "isEnabled") return false;
        if (k === "getShaderParameter" || k === "getProgramParameter") return true;
        if (k === "getAttribLocation") return a[1] === "aP" ? 0 : 1;
        return {};
      };
    },
  });
  return { gl, calls };
}

test("GL under pass: a 512 x 35103 bitmap sheet uploads only the clip rect (over the texture limit), mapped back to sheet UV", () => {
  class FakeBitmap { constructor(w, h) { this.width = w; this.height = h; } }
  const cuts = [];
  class FakeCanvas { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { clearRect() {}, drawImage: (...a) => cuts.push(a) }; } }
  globalThis.ImageBitmap = FakeBitmap; globalThis.OffscreenCanvas = FakeCanvas;
  try {
    const sheet = new FakeBitmap(512, 35103);
    const m = { archives: { 0: { clips: { 1: { x: 64, y: 30000, w: 32, h: 16, ox: 0, oy: 0, semi: 1 } } } } };
    const s = { arch: 0, frame: 1, clutShift: 0, screen: true, pos: { x: 0, y: 0, z: -1 }, dx: 0, dy: 0, sx: 1, sy: 1, rotX: 0, rotY: 0, rotZ: 0, type: 1020 };
    const { gl, calls } = fakeGl();
    const view = { centerX: 160, centerY: 120, pxScale: 1, worldToScreen: () => null };
    drawUnderEffects(gl, [s], m, { 0: sheet }, view, 320, 240);
    drawUnderEffects(gl, [s], m, { 0: sheet }, view, 320, 240);       // second frame: texture reused, no new cut
    const up = calls.filter((c) => c[0] === "texImage2D");
    assert.equal(up.length, 1);
    const src = up[0][up[0].length - 1];
    assert.notEqual(src, sheet, "the sheet is never uploaded whole");
    assert.ok(src instanceof FakeCanvas && src.width === 32 && src.height === 16);
    assert.deepEqual(cuts[0].slice(1), [64, 30000, 32, 16, 0, 0, 32, 16]);
    const [box, map] = calls.filter((c) => c[0] === "uniform4f");
    assert.deepEqual(box.slice(2), [(64 + 0.5) / 512, (30000 + 0.5) / 35103, (96 - 0.5) / 512, (30016 - 0.5) / 35103]);   // the frozen sheet-UV clamp
    assert.deepEqual(map.slice(2), [64 / 512, 30000 / 35103, 512 / 32, 35103 / 16]);
    // the rect's corners in sheet UV land on 0 and 1 of the small texture
    assert.ok(Math.abs((64 / 512 - map[2]) * map[4]) < 1e-9 && Math.abs((96 / 512 - map[2]) * map[4] - 1) < 1e-9);
    assert.ok(Math.abs((30016 / 35103 - map[3]) * map[5] - 1) < 1e-9);
  } finally { delete globalThis.ImageBitmap; delete globalThis.OffscreenCanvas; }
});

test("no draw file can decode a PNG on the main thread: no <img>, no Image(), no decode() in the effect draw/sheet files", () => {
  for (const f of ["fight/effect-sheets.js", "fight/effect-under-gl.js"]) {
    const src = readSource(new URL(`../web/${f}`, import.meta.url));
    assert.doesNotMatch(src, /new Image\(|\.decode\(|createElement\("img"\)/, f);
  }
  const sheets = readSource(new URL("../web/fight/effect-sheets.js", import.meta.url));
  assert.match(sheets, /createImageBitmap\(file\)/);
  assert.doesNotMatch(sheets, /createImageBitmap\(img\)/, "from an <img> it blocks the main thread");
  const player = readSource(new URL("../web/fight/effect-player.js", import.meta.url));
  assert.doesNotMatch(player, /loadAssetImage/);
});

test("warm-up sources: the fight's techniques and their effect types come from the tech table rows", () => {
  const ids = techIdsOf([{ techs: [137, 149], tech_basic: 1, tech_signature: 0, tech_dna_dv: 5 }, { attack: 156, move_1: 137, move_2: 0 }, null]);
  assert.deepEqual(ids.sort((a, b) => a - b), [1, 5, 137, 149, 156]);
  assert.deepEqual(techEffectTypes({ effect: 4, sigEffect: 33 }), [4, 33]);
  assert.deepEqual(techEffectTypes({ effect: 4, sigEffect: 0 }), [4]);
  assert.deepEqual(techEffectTypes(undefined), []);
});
