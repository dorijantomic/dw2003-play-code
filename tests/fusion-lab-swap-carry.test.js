// Fusion Lab job: "Copy to other side" on a swap-by-bones row carries its colour changes to the twin (ids piece-N), and a carried change never gets lost to a clash.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pieceIdOf } from "../web/fusion-lab-swap.js";
import { applyCarry, carryColours } from "../web/fusion-lab-copy.js";

// Clockmon (m143clok) parents, read from the helper: the lower arms are bones 8 (left) and 10 (right)
const PAR = [-1, 0, 1, 2, 0, 4, 5, 0, 7, 0, 9, 0, 11, 11, 13, 14, 11, 16, 17, 11];
const ch = (piece, from, to) => ({ piece, from, to });

test("swap rows carry like own rows: piece-8 -> piece-10 takes its changes, loses its own, others stay", () => {
  const src = pieceIdOf(PAR, [8]), dst = pieceIdOf(PAR, [10]);
  assert.equal(src, "piece-8"); assert.equal(dst, "piece-10");
  const all = [ch("piece-8", [170, 130, 40], [0, 0, 255]), ch("piece-8", [176, 176, 176], [0, 255, 0]), ch("piece-10", [10, 10, 10], [9, 9, 9]), ch("head", [5, 5, 5], [7, 7, 7])];
  const out = carryColours(all, src, dst);
  assert.deepEqual(out.filter((c) => c.piece === "piece-10").map((c) => c.to), [[0, 0, 255], [0, 255, 0]]);
  assert.equal(out.filter((c) => c.piece === "piece-8").length, 2);
  assert.equal(out.filter((c) => c.piece === "head").length, 1);
});

test("two carried changes that are both nearest to the same family: each still lands on a family of its own", () => {
  const picks = [{ piece: "piece-10", mean: [170, 40, 40] }, { piece: "piece-10", mean: [200, 60, 60] }];
  const carry = [ch("piece-10", [190, 50, 50], [1, 1, 1]), ch("piece-10", [205, 62, 62], [2, 2, 2])];
  assert.deepEqual(applyCarry(picks, carry), [[1, 1, 1], [2, 2, 2]]);
});

test("one change and one family: the change is used once, not twice", () => {
  const picks = [{ piece: "piece-10", mean: [200, 60, 60] }, { piece: "piece-10", mean: [205, 62, 62] }];
  const out = applyCarry(picks, [ch("piece-10", [203, 61, 61], [3, 3, 3])]);
  assert.equal(out.filter((x) => x !== null).length, 1);
});
