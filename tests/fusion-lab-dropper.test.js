// Fusion Lab job: the dropper takes the colour the 3D view shows (also on a saved variation) and picks the face the card draws.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickUv, shownColour } from "../web/fusion-lab-pick.js";

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const tri = (z) => [-1, -1, z, 1, -1, z, 0, 1, z];
const uvA = [0, 0, 0.5, 0, 0.25, 0.5], uvB = [0.5, 0.5, 1, 0.5, 0.75, 1];

test("two faces at the same depth on the card (24-bit depth buffer, LEQUAL): the face drawn later wins", () => {
  const pos = [...tri(0.2), ...tri(0.2 + 1e-9)];
  const h = pickUv(I, pos, [...uvA, ...uvB], 0, -0.5);
  assert.ok(h); assert.equal(h.face, 1, "the later face is the one on screen");
  const pos2 = [...tri(0.2 + 1e-9), ...tri(0.2)];
  assert.equal(pickUv(I, pos2, [...uvA, ...uvB], 0, -0.5)?.face, 1);
});

test("a clearly nearer face wins whatever its place in the list", () => {
  assert.equal(pickUv(I, [...tri(0.1), ...tri(0.2)], [...uvA, ...uvB], 0, -0.5)?.face, 0);
  assert.equal(pickUv(I, [...tri(0.2), ...tri(0.1)], [...uvA, ...uvB], 0, -0.5)?.face, 1);
});

test("shownColour: the RGBA the viewer reports; see-through or nothing = no colour", () => {
  assert.deepEqual(shownColour([173, 55, 79, 255]), [173, 55, 79]);
  assert.equal(shownColour([173, 55, 79, 0]), null);
  assert.equal(shownColour(null), null);
  assert.equal(shownColour(undefined), null);
  assert.equal(shownColour([1, 2]), null);
});
