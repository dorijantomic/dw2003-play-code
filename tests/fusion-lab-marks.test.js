// Fusion Lab, marking a piece by hand: the pure rules (toggle, the chain between two bones, undo, clear, depth order, spec bones).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bonesText, chainBetween, clearMark, clickBone, depthOrder, emptyMark, markFrom, shiftClickBone, specBones, splitChains, undoMark } from "../web/fusion-lab-marks.js";

// m376skya's own bone tree: 0 root with legs 1-4 and 5-8; 9 root with arms and head
const PAR = [-1, 0, 1, 2, 3, 0, 5, 6, 7, -1, 9, 10, 11, 9, 13, 14, 15, 15, 9, 18, 19, 20, 21, 21, 21, 21];

test("chainBetween: the bones from one to the other, the higher first, in either click order", () => {
  assert.deepEqual(chainBetween(PAR, 1, 4), [1, 2, 3, 4]);
  assert.deepEqual(chainBetween(PAR, 4, 1), [1, 2, 3, 4]);
  assert.deepEqual(chainBetween(PAR, 5, 5), [5]);
  assert.deepEqual(chainBetween(PAR, 9, 12), [9, 10, 11, 12]);
});

test("chainBetween: two bones on different branches, or out of range, give null", () => {
  assert.equal(chainBetween(PAR, 4, 8), null);
  assert.equal(chainBetween(PAR, 2, 6), null);
  assert.equal(chainBetween(PAR, 1, 99), null);
  assert.equal(chainBetween(PAR, -1, 2), null);
  assert.equal(chainBetween(PAR, 0, 9), null);
});

test("click toggles a bone in and out, one undo step each", () => {
  let s = clickBone(emptyMark(), 3);
  s = clickBone(s, 4);
  assert.deepEqual(s.sel, [3, 4]);
  s = clickBone(s, 3);
  assert.deepEqual(s.sel, [4]);
  assert.equal(s.anchor, 3);
  s = undoMark(s); assert.deepEqual(s.sel, [3, 4]);
  s = undoMark(s); assert.deepEqual(s.sel, [3]);
  s = undoMark(s); assert.deepEqual(s.sel, []);
  assert.equal(undoMark(s), s, "nothing left to undo");
});

test("shift-click adds every bone between the last click and this one, once", () => {
  let s = clickBone(emptyMark(), 1);
  s = shiftClickBone(s, PAR, 4);
  assert.deepEqual([...s.sel].sort((a, b) => a - b), [1, 2, 3, 4]);
  s = shiftClickBone(s, PAR, 2);
  assert.deepEqual([...s.sel].sort((a, b) => a - b), [1, 2, 3, 4], "no bone twice");
  assert.equal(s.note, "");
});

test("shift-click across branches changes nothing and says why; with no first click it only adds that bone", () => {
  let s = clickBone(emptyMark(), 4);
  const t = shiftClickBone(s, PAR, 8);
  assert.deepEqual(t.sel, [4]);
  assert.match(t.note, /not on one chain/);
  assert.equal(t.undo.length, s.undo.length, "a refused shift-click is no undo step");
  const u = shiftClickBone(emptyMark(), PAR, 6);
  assert.deepEqual(u.sel, [6]);
  assert.match(u.note, /first bone/);
});

test("clear empties the selection and can be undone; clearing an empty one is no step", () => {
  let s = shiftClickBone(clickBone(emptyMark(), 5), PAR, 8);
  assert.equal(s.sel.length, 4);
  const c = clearMark(s);
  assert.deepEqual(c.sel, []);
  assert.equal(undoMark(c).sel.length, 4);
  assert.equal(clearMark(emptyMark()).undo.length, 0);
});

test("markFrom starts from saved bones; depthOrder and bonesText put the highest bone first", () => {
  assert.deepEqual(markFrom([4, 2, 3, 1]).sel, [4, 2, 3, 1]);
  assert.deepEqual(depthOrder(PAR, [4, 2, 3, 1, 2]), [1, 2, 3, 4]);
  assert.equal(bonesText(PAR, [8, 5, 7, 6]), "5, 6, 7, 8");
  assert.equal(bonesText(PAR, []), "none yet");
});

test("specBones reads every bone number of a candidate spec, and nothing for a keyword", () => {
  assert.deepEqual(specBones("1,2,3,4"), [1, 2, 3, 4]);
  assert.deepEqual(specBones("18,19,20,21+22,23;5,6"), [18, 19, 20, 21, 22, 23, 5, 6]);
  assert.deepEqual(specBones("upper"), []);
  assert.deepEqual(specBones(null), []);
});

test("splitChains: a piece can be several chains (two wings on a side); a fork is one tree", () => {
  // Kabuterimon-like tree: root 0 carries the wings 3 4 5 6 as one-bone branches and the arm chains 7-9 and 11-12
  const KABU = [-1, 0, 1, 0, 0, 0, 0, 0, 7, 8, 0, 10, 11];
  assert.deepEqual(splitChains(KABU, [3, 5]), { chains: [[3], [5]], reason: null });
  assert.deepEqual(splitChains(KABU, [9, 7, 8, 3]), { chains: [[3], [7, 8, 9]], reason: null });
  assert.deepEqual(splitChains(KABU, [1, 2]), { chains: [[1, 2]], reason: null });
  assert.deepEqual(splitChains(KABU, [0, 3, 4, 1, 2]), { chains: [[0, 1, 3, 4, 2]], reason: null });     // a fork is one tree, never refused
  assert.deepEqual(splitChains(KABU, []), { chains: [], reason: null });
});

test("specBones reads the branches of a group spec", () => {
  assert.deepEqual(specBones("3/5;4/6"), [3, 5, 4, 6]);
});
