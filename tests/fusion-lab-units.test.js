// Fusion Lab: paint units (a bone of a piece, or a horn / spike / claw island) as pure data, and the live sheet that recolours a unit on texels of its own.
import { test } from "node:test";
import assert from "node:assert/strict";
import { flatSelections, groupUnits, isUnitId, moveKey, onlyUnit, pieceOfId, pieceOfKey, sameSelection, selectionPath, stepSelection, unitKeys, widen } from "../web/fusion-lab-units.js";
import { DIM_KEEP, LIGHTEN, LiveColour } from "../web/fusion-lab-recolour.js";

const unit = (id, piece, label, island = 0) => ({ id, piece, bone: Number(id.split(":")[1]), island, label, texels: 10, shared: 0, groups: [] });
const UNITS = [
  unit("head:5", "head", "Head"), unit("head:5.1", "head", "Horn 1", 1), unit("head:5.2", "head", "Horn 2", 2),
  unit("arms-left:8", "arms-left", "Forearm"), unit("arms-left:9", "arms-left", "Hand"),
  unit("tail:3", "tail", "Tail"),
];

test("a unit id names its piece; a piece id has no colon", () => {
  assert.equal(pieceOfId("arms-left:9"), "arms-left");
  assert.equal(pieceOfId("head:5.1"), "head");
  assert.equal(pieceOfId("torso"), "torso");
  assert.equal(isUnitId("arms-left:9"), true);
  assert.equal(isUnitId("arms-left"), false);
});

test("units are grouped by piece in the order they come", () => {
  const g = groupUnits(UNITS);
  assert.deepEqual(g.map((x) => x.piece), ["head", "arms-left", "tail"]);
  assert.deepEqual(g[0].units.map((u) => u.label), ["Head", "Horn 1", "Horn 2"]);
});

test("the list has the piece first, then its units; a piece of one unit is listed once", () => {
  const flat = flatSelections(groupUnits(UNITS));
  assert.deepEqual(flat.map((s) => s.kind + ":" + s.id), ["piece:head", "unit:head:5", "unit:head:5.1", "unit:head:5.2", "piece:arms-left", "unit:arms-left:8", "unit:arms-left:9", "piece:tail"]);
  assert.equal(onlyUnit(groupUnits(UNITS), "tail"), true);
  assert.equal(onlyUnit(groupUnits(UNITS), "head"), false);
});

test("widening goes from a unit to its whole piece, and stops there", () => {
  assert.deepEqual(widen({ kind: "unit", id: "arms-left:9" }), { kind: "piece", id: "arms-left" });
  assert.equal(widen({ kind: "piece", id: "arms-left" }), null);
});

test("the keys step through the list and wrap round", () => {
  const flat = flatSelections(groupUnits(UNITS));
  assert.deepEqual(stepSelection(flat, null, 1), { kind: "piece", id: "head" });
  assert.deepEqual(stepSelection(flat, null, -1), { kind: "piece", id: "tail" });
  assert.deepEqual(stepSelection(flat, { kind: "unit", id: "head:5" }, 1), { kind: "unit", id: "head:5.1" });
  assert.deepEqual(stepSelection(flat, { kind: "piece", id: "head" }, -1), { kind: "piece", id: "tail" });
  assert.deepEqual(stepSelection(flat, { kind: "piece", id: "tail" }, 1), { kind: "piece", id: "head" });
  assert.equal(stepSelection([], null, 1), null);
});

test("the path says piece and part", () => {
  const label = (p) => ({ "arms-left": "Left arm", head: "Head" })[p] ?? p;
  assert.equal(selectionPath({ kind: "unit", id: "arms-left:9" }, label, UNITS), "Left arm > Hand");
  assert.equal(selectionPath({ kind: "piece", id: "arms-left" }, label, UNITS), "Left arm");
  assert.equal(sameSelection({ kind: "unit", id: "a:1" }, { kind: "unit", id: "a:1" }), true);
  assert.equal(sameSelection({ kind: "unit", id: "a:1" }, { kind: "piece", id: "a" }), false);
});

// ---- the live sheet: a 6 x 2 sheet. Left half (x 0..2) = unit "p:1", right half (x 3..5) = unit "p:2"; both are the piece "p". Every texel is red (200,40,40) or grey (128,128,128).
const W = 6, H = 2;
function sheet() {
  const px = new Uint8ClampedArray(W * H * 4);
  for (let t = 0; t < W * H; t++) { const red = t % 2 === 0; px.set(red ? [200, 40, 40, 255] : [128, 128, 128, 255], t * 4); }
  return px;
}
const key = (r, g, b) => (r << 16) | (g << 8) | b;
const bytes = (bits) => { const out = new Uint8Array(Math.ceil(bits.length / 8)); bits.forEach((b, i) => { if (b) out[i >> 3] |= 1 << (7 - (i & 7)); }); return out; };
const groups = () => [
  { id: 0, kind: "chromatic", mean: [200, 40, 40], keys: [key(200, 40, 40)], shades: [[200, 40, 40, 6]] },
  { id: 1, kind: "neutral", mean: [128, 128, 128], keys: [key(128, 128, 128)], shades: [[128, 128, 128, 6]] },
];
// the piece holds all texels; unit 1 the x 0..2 rectangle (box [0,0,3,2]); unit 2 the x 3..5 rectangle (box [3,0,3,2])
function live() {
  const all = Array(W * H).fill(true);
  const left = Array(6).fill(true), right = Array(6).fill(true);
  const reg = new Map([["all", all], ["l", left], ["r", right]]);
  return new LiveColour(sheet(), W, H, { p: { mask: "all", groups: groups() } }, (b64) => bytes(reg.get(b64)), {
    "p:1": { piece: "p", mask: "l", box: [0, 0, 3, 2], groups: groups() },
    "p:2": { piece: "p", mask: "r", box: [3, 0, 3, 2], groups: groups() },
  });
}
const at = (c, x, y) => Array.from(c.pixels.slice((y * W + x) * 4, (y * W + x) * 4 + 3));

test("a unit's family is recoloured on the unit's texels only", () => {
  const c = live();
  assert.equal(c.set("p:2", 0, [0, 0, 255]), true);
  assert.deepEqual(at(c, 0, 0), [200, 40, 40]);          // left half: red stays
  assert.notDeepEqual(at(c, 3, 1), [200, 40, 40]);       // right half: the red texel (x 3, y 1: t = 9 odd = grey; x 4, y 1 = t 10 red) changed
  assert.notDeepEqual(at(c, 4, 1), [200, 40, 40]);
  assert.deepEqual(at(c, 3, 1), [128, 128, 128]);        // grey texels are another family: untouched
});

test("the piece's change and then the unit's change: the unit wins where it changes, the piece shows through elsewhere", () => {
  const c = live();
  c.set("p", 0, [0, 255, 0]);                            // the whole piece's red family goes green
  const green = at(c, 0, 0);
  assert.notDeepEqual(green, [200, 40, 40]);
  c.set("p:2", 0, [0, 0, 255]);                          // the right unit's red family goes blue
  assert.deepEqual(at(c, 0, 0), green);                  // left unit keeps the piece's green
  assert.notDeepEqual(at(c, 4, 1), green);               // right unit's red is blue now
  assert.ok((at(c, 4, 1)[2] ?? 0) > (at(c, 4, 1)[0] ?? 0));
  assert.deepEqual(at(c, 5, 1), [128, 128, 128]);        // a family the unit did not change is the piece's (here unchanged)
});

test("a texel's owners are pieces, not units", () => {
  const c = live();
  assert.deepEqual(c.ownersAt(0).map((o) => o.piece), ["p"]);
});

test("the lit view dims everything but the selected unit and leaves the sheet itself alone", () => {
  const c = live();
  const v = c.view("p:2");
  assert.notEqual(v, c.pixels);
  assert.deepEqual(Array.from(v.slice(0, 3)), [Math.floor(200 * DIM_KEEP), Math.floor(40 * DIM_KEEP), Math.floor(40 * DIM_KEEP)]);    // x 0: not selected: dimmed
  const o = (4 + 1 * W) * 4;                                                                                                         // x 4, y 1: selected red texel: lightened
  assert.deepEqual(Array.from(v.slice(o, o + 3)), [Math.round(200 + 55 * LIGHTEN), Math.round(40 + 215 * LIGHTEN), Math.round(40 + 215 * LIGHTEN)]);
  assert.deepEqual(at(c, 0, 0), [200, 40, 40]);                                          // the real pixels are not dimmed
  assert.equal(c.view(null), c.pixels);
  assert.equal(c.view("nope"), c.pixels);
});

test("a piece lit lights all of its units", () => {
  const c = live(), v = c.view("p");
  assert.deepEqual(Array.from(v.slice(0, 3)), [Math.round(200 + 55 * LIGHTEN), Math.round(40 + 215 * LIGHTEN), Math.round(40 + 215 * LIGHTEN)]);
});

test("a unit key names a unit by piece, word, bone or island, and order: the same in a rebuilt model whose bone numbers changed", () => {
  const keys = unitKeys(UNITS);
  assert.equal(keys.get("arms-left:9"), "arms-left|Hand|bone|1");
  assert.equal(keys.get("head:5.1"), "head|Horn|island|1");
  assert.equal(keys.get("head:5.2"), "head|Horn|island|2");
  assert.equal(keys.get("head:5"), "head|Head|bone|1");
  // the same parts after a rebuild: other bone numbers, same keys
  const again = unitKeys(UNITS.map((u) => ({ ...u, id: u.id.replace(/:\d+/, ":" + (Number(u.id.split(":")[1].split(".")[0]) + 20)), bone: u.bone + 20 })));
  assert.deepEqual([...again.values()], [...keys.values()]);
  // a bone and an island with the same word are not the same key
  const mixed = unitKeys([unit("head:5", "head", "Horn"), unit("head:5.1", "head", "Horn", 1)]);
  assert.deepEqual([...mixed.values()], ["head|Horn|bone|1", "head|Horn|island|1"]);
});

test("a unit key moves to the other side with its piece; a plain piece id moves too, other pieces stay", () => {
  assert.equal(pieceOfKey("arms-left|Hand|bone|1"), "arms-left");
  assert.equal(pieceOfKey("arms-left"), "arms-left");
  assert.equal(moveKey("arms-left|Hand|bone|1", "arms-left", "arms-right"), "arms-right|Hand|bone|1");
  assert.equal(moveKey("arms-left", "arms-left", "arms-right"), "arms-right");
  assert.equal(moveKey("legs-left|Foot|bone|1", "arms-left", "arms-right"), "legs-left|Foot|bone|1");
});
