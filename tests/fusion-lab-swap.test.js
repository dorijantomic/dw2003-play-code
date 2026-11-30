// Fusion Lab: swap by bones, the rules behind the clicking screen (no page, no helper).
import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyChoices, choicesFromOps, opsFromChoices, isSwapOp } from "../web/fusion-lab-pieces.js";
import {
  addSwap, copyOp, overlaps, pieceIdOf, plainWhy, rootOf, setSwapSize, splitOps, swapOp, swapWords, toggleBones, twinOf,
} from "../web/fusion-lab-swap.js";

// a small body: 0 root, 1 chest (0), 2 left arm top (1), 3 left hand (2), 4 right arm top (1), 5 right hand (4), 6 cape (1), 7 cape end (6)
const par = [-1, 0, 1, 2, 1, 4, 1, 6];

test("a click on an unlit bone lights it and everything below; a click on a lit bone removes just that bone", () => {
  assert.deepEqual(toggleBones([], 4, [4, 5], false), [4, 5]);
  assert.deepEqual(toggleBones([4, 5], 5, [5], false), [4]);
  assert.deepEqual(toggleBones([4, 5], 4, [4, 5], false), [5]);
});

test("an unlit click replaces the selection, shift adds to it", () => {
  assert.deepEqual(toggleBones([4, 5], 2, [2, 3], false), [2, 3]);
  assert.deepEqual(toggleBones([4, 5], 2, [2, 3], true), [2, 3, 4, 5]);
});

test("the top bone of a set is the one whose parent is not in it; the row id is piece-<that bone>", () => {
  assert.equal(rootOf(par, [5, 4]), 4);
  assert.equal(pieceIdOf(par, [3, 2]), "piece-2");
  assert.equal(pieceIdOf(par, [5]), "piece-5");
  assert.equal(pieceIdOf(par, []), null);
});

test("overlaps: sets sharing a bone", () => {
  assert.equal(overlaps([1, 2], [2, 3]), true);
  assert.equal(overlaps([1, 2], [3]), false);
});

test("the op is what /api/build takes", () => {
  assert.deepEqual(swapOp([5, 4], "m005grey", [14, 13]), { part: "piece", base_bones: [4, 5], donor: "m005grey", donor_bones: [13, 14], mirror: "auto" });
  assert.deepEqual(setSwapSize(swapOp([4], "d", [1]), 1.5).size, 1.5);
  assert.equal("size" in setSwapSize(setSwapSize(swapOp([4], "d", [1]), 1.5), null), false);
  assert.equal("size" in setSwapSize(swapOp([4], "d", [1]), 1), false, "1 = automatic");
  assert.equal(setSwapSize(swapOp([4], "d", [1]), 9).size, 2, "the page range");
});

test("a new swap on exactly the bones already swapped replaces that swap; others stay (touching ones nest: fusion-lab-swap-nested)", () => {
  const a = swapOp([2, 3], "d1", [9, 10]), b = swapOp([6, 7], "d2", [1, 2]);
  const out = addSwap([a, b], swapOp([6, 7], "d3", [5]));
  assert.deepEqual(out.map((o) => o.donor), ["d1", "d3"]);
});

test("recipes: swaps are kept apart from the nine pieces and old favourites still load", () => {
  const ops = [{ part: "arms", donor: "m019kabu" }, swapOp([6, 7], "m066vand", [3, 4])];
  const { pairs, swaps } = splitOps(ops);
  assert.equal(pairs.length, 1); assert.equal(swaps.length, 1); assert.equal(isSwapOp(swaps[0]), true);
  const c = choicesFromOps(ops);
  assert.equal(c["arms-left"].donor, "m019kabu");
  assert.deepEqual(Object.keys(c), Object.keys(emptyChoices()), "no stray piece key from the swap");
  assert.deepEqual(opsFromChoices(c).length, 1);
});

test("words for a row", () => {
  const o = swapOp([5, 6], "m005grey", [13, 14]);
  assert.equal(swapWords(o, (id) => (id === "m005grey" ? "Greymon" : id)), "bones 5, 6 <- Greymon bones 13, 14");
});

test("the helper's reasons lose the 'base:' / 'donor:' start", () => {
  assert.equal(plainWhy("base: the bones [1, 7] are not connected"), "the bones [1, 7] are not connected");
  assert.equal(plainWhy("donor: bone 0 is a root"), "bone 0 is a root");
  assert.equal(plainWhy(null), "");
});

test("the twin on the other side: a close mirrored suggestion with as many bones; none for a middle piece", () => {
  const sug = (bones, score, mirror) => ({ bones, score, mirror, reason: "" });
  assert.deepEqual(twinOf([sug([5, 6], 0, false), sug([2, 3], 0.051, true), sug([7, 8], 0.999, true)], [5, 6]), [2, 3]);
  assert.equal(twinOf([sug([5, 6], 0, false), sug([7, 8], 0.999, true)], [5, 6]), null, "too far off to be the twin");
  assert.equal(twinOf([sug([6, 7], 0, false)], [6, 7]), null, "a cape has no mirrored twin");
  assert.equal(twinOf([sug([2], 0.05, true)], [5, 6]), null, "different bone count");
});

test("copy to the other side: same donor and bones, the twin as the torso set, size kept, mirror auto", () => {
  const o = setSwapSize(swapOp([5, 6], "m005grey", [13, 14]), 1.4);
  assert.deepEqual(copyOp(o, [2, 3]), { part: "piece", base_bones: [2, 3], donor: "m005grey", donor_bones: [13, 14], mirror: "auto", size: 1.4 });
});
