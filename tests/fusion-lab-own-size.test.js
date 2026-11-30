// Fusion Lab: the size of the torso's OWN pieces (no donor): the recipe ops, the rows, copy to the other side, and the live maths of a chain made from a bone set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { choicesFromOps, emptyChoices, opsFromChoices, withSize, isOwnBonesOp, isOwnOp, isSwapOp, isBuildOp } from "../web/fusion-lab-pieces.js";
import { copyToOtherSide, isEmptyRecipe } from "../web/fusion-lab-logic.js";
import { LiveSize, chainsOfSet } from "../web/fusion-lab-size.js";
import { addOwn, ownBonesOp, setOwnSize, copyOwn, splitOps } from "../web/fusion-lab-swap.js";

const own = (size) => withSize({ donor: null, donorSide: null, baseChain: null, donorChain: null }, size);

test("an own right arm with a size is an op with no donor; a size of 1 or none is no op", () => {
  const c = { ...emptyChoices(), "arms-right": own(1.5), "arms-left": own(null) };
  assert.deepEqual(opsFromChoices(c, () => ["7,8,9"]), [{ part: "arms", side: "right", donor: null, base_chain: "7,8,9", size: 1.5 }]);
  assert.deepEqual(opsFromChoices(emptyChoices(), () => null), []);
});

test("an own piece with several parts on that side gets one op per part; the head and the tail carry no side", () => {
  const c = { ...emptyChoices(), tail: own(0.7), head: own(1.2) };
  assert.deepEqual(opsFromChoices(c, (id) => (id === "tail" ? ["15,16,17", "20"] : null)), [
    { part: "head", donor: null, size: 1.2 },
    { part: "tail", donor: null, base_chain: "15,16,17", size: 0.7 },
    { part: "tail", donor: null, base_chain: "20", size: 0.7 },
  ]);
});

test("a donor piece and an own piece stay apart in the recipe and come back as the same choices", () => {
  const c = { ...emptyChoices(), head: withSize({ donor: "m020ange", donorSide: null, baseChain: null, donorChain: null }, null), "arms-right": own(1.5) };
  const ops = opsFromChoices(c, () => ["7,8,9"]);
  assert.equal(ops.length, 2);
  const back = choicesFromOps(ops);
  assert.equal(back.head.donor, "m020ange");
  assert.equal(back["arms-right"].donor, null);
  assert.equal(back["arms-right"].size, 1.5);
  assert.equal(back["arms-right"].baseChain, "7,8,9");
});

test("the type guards tell the four op shapes apart", () => {
  const o = { part: "arms", side: "right", donor: null, size: 1.5 }, b = { part: "piece", donor: null, base_bones: [4, 5], size: 0.7 };
  const s = { part: "piece", donor: "m1", base_bones: [4], donor_bones: [2] }, d = { part: "head", donor: "m1" };
  assert.deepEqual([o, b, s, d].map((x) => [isOwnOp(x), isOwnBonesOp(x), isSwapOp(x), isBuildOp(x)]), [
    [true, false, false, false], [false, true, false, false], [false, false, true, false], [false, false, false, true]]);
});

test("copy to the other side copies an own size; an own piece with no size clears the other side", () => {
  const c = { ...emptyChoices(), "arms-right": own(1.5) };
  assert.equal(copyToOtherSide(c, "arms-right")["arms-left"].size, 1.5);
  assert.equal(copyToOtherSide(c, "arms-right")["arms-left"].donor, null);
  assert.equal("size" in copyToOtherSide({ "arms-right": own(null), "arms-left": own(1.3) }, "arms-right")["arms-left"], false);
});

test("a recipe with only an own size is not empty", () => {
  assert.equal(isEmptyRecipe(emptyChoices()), true);
  assert.equal(isEmptyRecipe({ ...emptyChoices(), tail: own(0.7) }), false);
});

test("own bone rows: one row per bone set, a size, copy, and the recipe keeps only the ones with a size", () => {
  let rows = addOwn([], ownBonesOp([5, 4]));
  rows = addOwn(rows, ownBonesOp([4, 5]));
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].base_bones, [4, 5]);
  rows = [setOwnSize(rows[0], 1.5)];
  assert.equal(rows[0].size, 1.5);
  assert.equal("size" in setOwnSize(rows[0], null), false);
  assert.deepEqual(copyOwn(rows[0], [8, 9]), { part: "piece", donor: null, base_bones: [8, 9], size: 1.5 });
  const { owns, swaps, pairs } = splitOps([{ part: "head", donor: "m1" }, { part: "piece", donor: null, base_bones: [4, 5], size: 1.5 }]);
  assert.equal(owns.length, 1); assert.equal(swaps.length, 0); assert.equal(pairs.length, 1);
});

test("chainsOfSet: one chain per top bone of the set, the top first", () => {
  const par = [-1, 0, 1, 2, 1, 4, 0];
  assert.deepEqual(chainsOfSet(par, [3, 2]), [[2, 3]]);
  assert.deepEqual(chainsOfSet(par, [2, 3, 4, 5]), [[2, 3], [4, 5]]);
});

test("live size of an own piece: mesh and the offsets of its later bones grow, the first bone keeps its joint", () => {
  const key = (x) => [x, 2 * x, 3 * x, 0];
  const model = { bones: [0, 1, 2].map((i) => ({ parent_slot: i, verts: [[10 * (i + 1), 0, 0]], anim: { ch1: [key(i + 1)] } })) };
  const live = new LiveSize(model, { "arms-right": { chains: chainsOfSet([-1, 0, 1], [1, 2]), size: 1 } });
  assert.equal(live.set("arms-right", 1.5), true);
  assert.deepEqual(model.bones[0].verts, [[10, 0, 0]]);
  assert.deepEqual(model.bones[1].verts, [[30, 0, 0]]);
  assert.deepEqual(model.bones[1].anim.ch1[0], [2, 4, 6, 0]);              // the first bone of the piece: its joint
  assert.deepEqual(model.bones[2].anim.ch1[0], [4.5, 9, 13.5, 0]);          // the next bone: 1.5 x
  live.set("arms-right", 1);
  assert.deepEqual(model.bones[2].anim.ch1[0], [3, 6, 9, 0]);
});
