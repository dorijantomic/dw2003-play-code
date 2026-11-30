// Fusion Lab: copy to the other side, colour copy/paste, hex codes and the dropper maths (the rules of the new buttons, no page).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyChoices, withSize } from "../web/fusion-lab-pieces.js";
import { copyToOtherSide } from "../web/fusion-lab-logic.js";
import { applyCarry, carryColours, hexCode, parseHex } from "../web/fusion-lab-copy.js";
import { pickUv, texelColour, texelOf } from "../web/fusion-lab-pick.js";

const own = { donor: null, donorSide: null, baseChain: null, donorChain: null };

test("copy from a piece that keeps the torso's own: the other side goes back to the torso's own", () => {
  const c = { ...emptyChoices(), "legs-right": withSize({ donor: "m019kabu", donorSide: null, baseChain: "1", donorChain: null }, 1.3) };
  const d = copyToOtherSide(c, "legs-left");
  assert.deepEqual(d["legs-right"], own);
  assert.equal(copyToOtherSide(c, "head"), c);
});

test("copy a donor piece with its size to the other side, mirrored", () => {
  const c = { ...emptyChoices(), "arms-left": withSize({ donor: "m019kabu", donorSide: null, baseChain: null, donorChain: "2" }, 1.3) };
  const d = copyToOtherSide(c, "arms-left");
  assert.deepEqual(d["arms-right"], { donor: "m019kabu", donorSide: "left", baseChain: null, donorChain: "2", size: 1.3 });
});

test("hex codes: shown upper case, typed with or without #, 3 or 6 digits", () => {
  assert.equal(hexCode([232, 134, 42]), "#E8862A");
  assert.deepEqual(parseHex("#E8862A"), [232, 134, 42]);
  assert.deepEqual(parseHex("e8862a"), [232, 134, 42]);
  assert.deepEqual(parseHex(" #fa0 "), [255, 170, 0]);
  assert.equal(parseHex("#12345"), null);
  assert.equal(parseHex("orange"), null);
  assert.equal(parseHex(""), null);
});

const ch = (piece, from, to) => ({ piece, from, to });

test("carry colours to the other side: the target takes the source's changes, loses its own, keeps the rest", () => {
  const all = [ch("arms-left", [200, 100, 50], [10, 20, 30]), ch("arms-right", [90, 90, 90], [1, 2, 3]), ch("head", [5, 5, 5], [7, 7, 7])];
  const out = carryColours(all, "arms-left", "arms-right");
  assert.deepEqual(out, [ch("arms-left", [200, 100, 50], [10, 20, 30]), ch("head", [5, 5, 5], [7, 7, 7]), ch("arms-right", [200, 100, 50], [10, 20, 30])]);
  const none = carryColours([ch("arms-right", [90, 90, 90], [1, 2, 3])], "arms-left", "arms-right");
  assert.deepEqual(none, [], "the source has no change: the target's change goes");
});

test("a carried change finds its family again by the nearest mean; far or other piece = not found", () => {
  const picks = [{ piece: "arms-right", mean: [198, 104, 52] }, { piece: "arms-right", mean: [20, 20, 20] }, { piece: "head", mean: [200, 100, 50] }];
  const to = applyCarry(picks, [ch("arms-right", [200, 100, 50], [10, 20, 30])]);
  assert.deepEqual(to, [[10, 20, 30], null, null]);
  assert.deepEqual(applyCarry(picks, [ch("arms-right", [0, 255, 0], [1, 1, 1])]), [null, null, null], "no family within the match distance");
  assert.deepEqual(applyCarry(picks, [ch("legs-left", [200, 100, 50], [1, 1, 1])]), [null, null, null]);
});

// identity matrix (flat view): clip = position
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const tri = [-1, -1, 0, 1, -1, 0, 0, 1, 0];
const triUv = [0, 0, 1, 0, 0.5, 1];

test("dropper maths: the point under the mouse gives its sheet position", () => {
  const h = pickUv(I, tri, triUv, 0, -0.5);
  assert.ok(h);
  assert.ok(Math.abs(h.u - 0.5) < 1e-9 && Math.abs(h.v - 0.25) < 1e-9, `${h.u} ${h.v}`);
  assert.equal(pickUv(I, tri, triUv, 0.9, 0.9), null, "outside the triangle");
});

test("dropper maths: the nearer face wins", () => {
  const two = [...tri, ...tri.map((x, i) => (i % 3 === 2 ? -0.5 : x))];
  const uvs = [...triUv, 0.9, 0.9, 0.9, 0.9, 0.9, 0.9];
  const h = pickUv(I, two, uvs, 0, 0);
  assert.ok(h && h.face === 1 && Math.abs(h.u - 0.9) < 1e-9);
});

test("dropper maths: perspective-correct (w = z), a point at known weights gives its blended uv", () => {
  const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0];     // column-major: clip x = x, y = y, z = z, w = z
  const pos = [-1, -1, 1, 1, -1, 3, 0, 1, 2];
  const uv = [0, 0, 1, 0, 0, 1];
  const w = [0.25, 0.25, 0.5];
  const X = pos[0] * w[0] + pos[3] * w[1] + pos[6] * w[2], Y = pos[1] * w[0] + pos[4] * w[1] + pos[7] * w[2], Z = pos[2] * w[0] + pos[5] * w[1] + pos[8] * w[2];
  const h = pickUv(P, pos, uv, X / Z, Y / Z);
  assert.ok(h);
  assert.ok(Math.abs(h.u - 0.25) < 1e-9 && Math.abs(h.v - 0.5) < 1e-9, `${h.u} ${h.v}`);
});

test("dropper maths: texel and colour; see-through texel = nothing", () => {
  assert.deepEqual(texelOf({ u: 0.5, v: 0.25 }, 256, 256), [128, 64]);
  assert.deepEqual(texelOf({ u: 1, v: 1 }, 256, 256), [255, 255]);
  const px = new Uint8ClampedArray(2 * 1 * 4); px.set([10, 20, 30, 255, 1, 2, 3, 0]);
  assert.deepEqual(texelColour(px, 2, 0, 0), [10, 20, 30]);
  assert.equal(texelColour(px, 2, 1, 0), null);
});

test("copy to the other side carries the colours of the parts too (unit keys): the target's own part colours go, other pieces' parts stay", () => {
  const all = [
    ch("arms-left|Hand|bone|1", [200, 100, 50], [10, 20, 30]), ch("arms-left|Claw|island|2", [90, 90, 90], [4, 5, 6]), ch("arms-left", [1, 2, 3], [7, 8, 9]),
    ch("arms-right|Hand|bone|1", [60, 60, 60], [1, 1, 1]), ch("head|Horn|island|1", [5, 5, 5], [2, 2, 2]),
  ];
  const out = carryColours(all, "arms-left", "arms-right");
  assert.deepEqual(out.map((c) => c.piece), ["arms-left|Hand|bone|1", "arms-left|Claw|island|2", "arms-left", "head|Horn|island|1", "arms-right|Hand|bone|1", "arms-right|Claw|island|2", "arms-right"]);
  assert.deepEqual(out[4].to, [10, 20, 30]);
  assert.deepEqual(out[4].from, [200, 100, 50]);
});

test("a carried part colour finds its family again by key and mean on the rebuilt model", () => {
  const picks = [{ piece: "arms-right|Hand|bone|1", mean: [198, 104, 52] }, { piece: "arms-right|Hand|bone|1", mean: [20, 20, 20] }, { piece: "arms-right", mean: [200, 100, 50] }];
  const to = applyCarry(picks, [ch("arms-right|Hand|bone|1", [200, 100, 50], [10, 20, 30])]);
  assert.deepEqual(to, [[10, 20, 30], null, null], "only the family of that part, not the piece's own family of the same colour");
});
