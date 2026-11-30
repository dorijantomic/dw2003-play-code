// Fusion Lab: the size of a piece (a factor on the automatic scale) in the page's row logic, and the colour helpers of the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SIZE_MAX, SIZE_MIN, choicesFromOps, emptyChoices, opsFromChoices, withSize } from "../web/fusion-lab-pieces.js";
import { copyToOtherSide } from "../web/fusion-lab-logic.js";
import { hex, rgbOf } from "../web/fusion-lab-colour.js";

const piece = (donor, size) => withSize({ donor, donorSide: null, baseChain: null, donorChain: null }, size);

test("withSize: automatic has no size key, a size is clamped to the page range, 1 is automatic", () => {
  assert.equal("size" in withSize(piece("m238snai", 1.5), null), false);
  assert.equal("size" in piece("m238snai", 1), false);
  assert.equal(piece("m238snai", 9).size, SIZE_MAX);
  assert.equal(piece("m238snai", 0.01).size, SIZE_MIN);
  assert.equal(piece("m238snai", 0.05).size, 0.05);
  assert.equal(piece("m238snai", 1.234).size, 1.23);
});

test("a head with a size becomes an op with that size; automatic adds no key", () => {
  const c = { ...emptyChoices(), head: piece("m238snai", 1.5) };
  assert.deepEqual(opsFromChoices(c), [{ part: "head", donor: "m238snai", size: 1.5 }]);
  assert.deepEqual(opsFromChoices({ ...emptyChoices(), head: piece("m238snai", null) }), [{ part: "head", donor: "m238snai" }]);
});

test("two sides of one donor with the same size stay one pair op; different sizes split into side ops", () => {
  const same = { ...emptyChoices(), "arms-left": piece("m019kabu", 1.5), "arms-right": piece("m019kabu", 1.5) };
  assert.deepEqual(opsFromChoices(same), [{ part: "arms", donor: "m019kabu", size: 1.5 }]);
  const diff = { ...emptyChoices(), "arms-left": piece("m019kabu", 1.5), "arms-right": piece("m019kabu", null) };
  assert.deepEqual(opsFromChoices(diff), [{ part: "arms", side: "left", donor: "m019kabu", size: 1.5 }, { part: "arms", side: "right", donor: "m019kabu" }]);
});

test("a saved recipe brings its sizes back (a pair op's size goes to both sides)", () => {
  const c = choicesFromOps([{ part: "arms", donor: "m019kabu", size: 0.8 }, { part: "head", donor: "m238snai", size: 1.5 }]);
  assert.equal(c["arms-left"].size, 0.8); assert.equal(c["arms-right"].size, 0.8); assert.equal(c.head.size, 1.5);
  assert.equal("size" in choicesFromOps([{ part: "head", donor: "m238snai" }]).head, false);
});

test("copy to the other side keeps the size", () => {
  const c = copyToOtherSide({ ...emptyChoices(), "arms-left": piece("m019kabu", 1.25) }, "arms-left");
  assert.equal(c["arms-right"].size, 1.25);
});

test("colour helpers: hex and rgbOf are inverse", () => {
  assert.equal(hex([44, 139, 50]), "#2c8b32");
  assert.deepEqual(rgbOf("#2c8b32"), [44, 139, 50]);
  assert.deepEqual(rgbOf("nonsense"), [0, 0, 0]);
});
