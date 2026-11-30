// Fusion Lab job 4: swaps may touch or overlap (nested): a child swap hangs on the end of its parent swap; removing a parent keeps the child and says so.
import { test } from "node:test";
import assert from "node:assert/strict";
import { addSwap, nestedWords, parentsOf, removeSwap, swapOp } from "../web/fusion-lab-swap.js";

// Greymon (m005grey) parents, read from the helper: the left arm is 4 -> 5 -> 6
const PAR = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 8, -1, 10, 11, 12, 13, 10, 15, 16, 10, 18, 19, 20];
const upper = swapOp([4, 5], "m040andr", [12, 13]);
const fore = swapOp([6], "m019kabu", [9]);

test("a swap on bones another swap already replaced is added, not a replacement", () => {
  const out = addSwap([upper], swapOp([5], "x", [1]));
  assert.equal(out.length, 2);
  assert.equal(addSwap([upper], fore).length, 2);
});

test("the very same torso bones again: that swap is replaced (one swap per exact set)", () => {
  const out = addSwap([upper, fore], swapOp([6], "other", [3]));
  assert.deepEqual(out.map((o) => o.donor), ["m040andr", "other"]);
});

test("parentsOf: a swap whose top bone hangs on bones of another swap hangs on it, whatever the order", () => {
  assert.deepEqual(parentsOf(PAR, [upper, fore]), [-1, 0]);
  assert.deepEqual(parentsOf(PAR, [fore, upper]), [1, -1]);
  assert.deepEqual(parentsOf(PAR, [upper, swapOp([20], "z", [1])]), [-1, -1], "far apart: no parent");
});

test("parentsOf: swaps that replace some of the same bones nest in the order they were made", () => {
  const a = swapOp([4, 5], "a", [1, 2]), b = swapOp([5, 6], "b", [1, 2]);
  assert.deepEqual(parentsOf(PAR, [a, b]), [-1, 0]);
});

test("removing a parent keeps its children, which then hang on the torso; the words say so", () => {
  const r = removeSwap(PAR, [upper, fore], upper);
  assert.deepEqual(r.swaps, [fore]);
  assert.deepEqual(r.kept, [fore]);
  assert.match(nestedWords(r.kept), /^Kept on the torso: bones 6/);
  assert.deepEqual(removeSwap(PAR, [upper, fore], fore).kept, []);
  assert.equal(nestedWords([]), "");
});
