// Fusion Lab Part 2: ADD a tail / wings the torso lacks, or any donor bone set on a torso bone ("Add here"): the recipe ops, the rows, favourites, live size.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { choicesFromOps, emptyChoices, opLabel, opsFromChoices, isAddBonesOp, isBuildOp, isSwapOp, isOwnBonesOp } from "../web/fusion-lab-pieces.js";
import { copyToOtherSide, torsoMisfits } from "../web/fusion-lab-logic.js";
import { LiveSize } from "../web/fusion-lab-size.js";
import { addAddOp, addBonesOp, addPieceIdOf, addWords, copyAdd, setAddSize, splitOps } from "../web/fusion-lab-swap.js";

const pick = (donor, extra = {}) => ({ donor, donorSide: null, baseChain: null, donorChain: null, ...extra });

test("a tail on a torso without one is an op with add:true", () => {
  const c = { ...emptyChoices(), tail: pick("m026skul", { add: true }) };
  assert.deepEqual(opsFromChoices(c), [{ part: "tail", donor: "m026skul", add: true }]);
});

test("wings added on both sides from one donor are one pair op; different sizes or donors split into sides; a replace row stays a replace", () => {
  const both = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true }), "wings-right": pick("m007aird", { add: true }) };
  assert.deepEqual(opsFromChoices(both), [{ part: "wings", donor: "m007aird", add: true }]);
  const sized = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true, size: 1.5 }), "wings-right": pick("m007aird", { add: true }) };
  assert.deepEqual(opsFromChoices(sized), [
    { part: "wings", side: "left", donor: "m007aird", add: true, size: 1.5 },
    { part: "wings", side: "right", donor: "m007aird", add: true },
  ]);
  const mixed = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true }), "wings-right": pick("m007aird") };
  assert.deepEqual(opsFromChoices(mixed).map((o) => [o.side, !!o.add]), [["left", true], ["right", false]]);
});

test("an added wing keeps its donor side and chain in the op", () => {
  const c = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true, donorSide: "right", donorChain: "7,8,9" }) };
  assert.deepEqual(opsFromChoices(c), [{ part: "wings", side: "left", donor: "m007aird", add: true, donor_side: "right", donor_chain: "7,8,9" }]);
});

test("choicesFromOps reads added tail and wings back (a favourite), pair and side ops", () => {
  const c = choicesFromOps([{ part: "tail", donor: "m026skul", add: true, size: 1.25 }, { part: "wings", donor: "m007aird", add: true }]);
  assert.equal(c.tail.add, true); assert.equal(c.tail.size, 1.25);
  assert.equal(c["wings-left"].add, true); assert.equal(c["wings-right"].add, true); assert.equal(c["wings-left"].donor, "m007aird");
  const s = choicesFromOps([{ part: "wings", side: "right", donor: "m007aird", add: true }]);
  assert.equal(s["wings-right"].add, true); assert.equal(s["wings-left"].donor, null);
  assert.equal(choicesFromOps([{ part: "tail", donor: "m026skul" }]).tail.add, undefined);
});

test("one side only: a single added wing is one side op, and a favourite gives back that side alone; a torso with a wing on the other side mixes replace and add", () => {
  const one = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true }) };
  assert.deepEqual(opsFromChoices(one), [{ part: "wings", side: "left", donor: "m007aird", add: true }]);
  const back = choicesFromOps(opsFromChoices(one));
  assert.equal(back["wings-left"].add, true); assert.equal(back["wings-left"].donor, "m007aird"); assert.equal(back["wings-right"].donor, null);
  const mirrored = { ...emptyChoices(), "wings-right": pick("m007aird", { add: true, donorSide: "left" }) };
  assert.deepEqual(opsFromChoices(mirrored), [{ part: "wings", side: "right", donor: "m007aird", add: true, donor_side: "left" }]);
  const bast = { ...emptyChoices(), "wings-left": pick("m012mtgr"), "wings-right": pick("m007aird", { add: true }) };
  assert.deepEqual(opsFromChoices(bast).map((o) => [o.side, !!o.add]), [["left", false], ["right", true]]);
});

test("copy to the other side keeps the add mark", () => {
  const c = { ...emptyChoices(), "wings-left": pick("m007aird", { add: true, size: 1.5 }) };
  const out = copyToOtherSide(c, "wings-left");
  assert.equal(out["wings-right"].add, true); assert.equal(out["wings-right"].size, 1.5); assert.equal(out["wings-right"].donor, "m007aird");
});

test("a torso without a tail or wings is not flagged for a tail or wings piece (they are added); arms and legs still are", () => {
  const c = { ...emptyChoices(), "wings-left": pick("b"), tail: pick("b"), "arms-left": pick("b"), "legs-left": pick("b") };
  const bad = torsoMisfits(c, "Greymon", { arms: false, legs: true, wings: false, tail: false });
  assert.deepEqual(Object.keys(bad), ["arms-left"]);
});

test("add here: the op, its id, its words, its size", () => {
  const op = addBonesOp(12, "m026skul", [3, 1, 2, 2]);
  assert.deepEqual(op, { part: "piece", add: true, donor: "m026skul", attach_bone: 12, donor_bones: [1, 2, 3] });
  assert.equal(addPieceIdOf(op), "add-12-1");
  assert.equal(addWords(op, (id) => "Skull"), "added: Skull bones 1, 2, 3 on torso bone 12");
  assert.equal(setAddSize(op, 1.5).size, 1.5);
  assert.equal("size" in setAddSize(setAddSize(op, 1.5), null), false);
  assert.equal(setAddSize(op, 9).size, 2);
  assert.equal(opLabel(op), "added bones 1, 2, 3 on bone 12");
  assert.equal(opLabel({ part: "tail", donor: "x", add: true }), "tail (added)");
});

test("add here: the guards tell it apart from a swap and an own size", () => {
  const op = addBonesOp(12, "m026skul", [1, 2]);
  assert.equal(isAddBonesOp(op), true); assert.equal(isSwapOp(op), false); assert.equal(isOwnBonesOp(op), false); assert.equal(isBuildOp(op), false);
  const swap = { part: "piece", base_bones: [4], donor: "m1", donor_bones: [1], mirror: "auto" };
  assert.equal(isAddBonesOp(swap), false); assert.equal(isSwapOp(swap), true);
  assert.equal(isBuildOp({ part: "tail", donor: "x", add: true }), true);
});

test("add here: the same attach bone and donor bones replace the old row; others stay", () => {
  const a = addBonesOp(12, "m1", [1, 2]), b = addBonesOp(12, "m1", [5]), a2 = { ...addBonesOp(12, "m2", [1, 2]), size: 1.2 };
  assert.deepEqual(addAddOp([a, b], a2), [b, a2]);
});

test("add here: splitOps hands the add rows out; swaps and own rows are not mixed with them", () => {
  const add = addBonesOp(12, "m1", [1, 2]);
  const { adds, swaps, owns, pairs } = splitOps([{ part: "tail", donor: "x", add: true }, add, { part: "piece", donor: null, base_bones: [4], size: 2 }]);
  assert.deepEqual(adds, [add]); assert.equal(swaps.length, 0); assert.equal(owns.length, 1); assert.equal(pairs.length, 1);
});

test("add here: copy to the other side = the twin torso bone and the donor's twin bones; a middle donor part keeps its bones", () => {
  const op = { ...addBonesOp(12, "m1", [1, 2]), size: 1.3 };
  assert.deepEqual(copyAdd(op, 20, [5, 6]), { part: "piece", add: true, donor: "m1", attach_bone: 20, donor_bones: [5, 6], size: 1.3 });
  assert.deepEqual(copyAdd(op, 20, null), { part: "piece", add: true, donor: "m1", attach_bone: 20, donor_bones: [1, 2], size: 1.3 });
});

test("live size works on an added piece: the chain of its new bones scales around its first bone", () => {
  const model = { bones: [
    { parent_slot: 0, verts: [[0, 0, 0]], anim: { ch1: [[0, 0, 0, 0]] } },
    { parent_slot: 1, verts: [[0, 10, 0]], anim: { ch1: [[0, 5, 0, 0]] } },
    { parent_slot: 2, verts: [[0, 10, 0]], anim: { ch1: [[0, 8, 0, 0]] } },
  ] };
  const live = new LiveSize(model, { tail: { chains: [[1, 2]], size: 1 } });
  assert.equal(live.set("tail", 2), true);
  assert.deepEqual(model.bones[1].verts, [[0, 20, 0]]); assert.deepEqual(model.bones[1].anim.ch1, [[0, 5, 0, 0]]);
  assert.deepEqual(model.bones[2].verts, [[0, 20, 0]]); assert.deepEqual(model.bones[2].anim.ch1, [[0, 16, 0, 0]]);
});

// the helper side, with real builds (private disc models; skipped when absent): piece ids of added pieces in the size list and the colour list
const helper = spawnSync("python3", [fileURLToPath(new URL("./fusion_lab_add_check.py", import.meta.url))], { encoding: "utf8", timeout: 300000 });
const py = (() => { try { return JSON.parse(helper.stdout.trim().split(String.fromCharCode(10)).pop() ?? ""); } catch { return { skip: true, why: helper.stderr.slice(-300) }; } })();
const skip = py.skip ? "private disc models or the Lab tools are not here" : false;

test("pieceinfo lists an added tail with its new bones and the size it was built with; added wings are one piece per side", { skip }, () => {
  assert.deepEqual(py.tail_piece, { tail: { n_chains: 1, size: 1.25, first: py.tail_piece.tail.first } });
  assert.ok(py.tail_piece.tail.first.length >= 1);
  assert.deepEqual(py.wing_ids, ["wings-left", "wings-right"]);
  assert.deepEqual(py.installed_fusion_pieces, ["wings-left", "wings-right"], "a fusion installed as a model folder keeps its pieces (live size)");
  assert.deepEqual(py.here_ids, ["add-0-1"]);
});

test("the colour list gives an added piece its own bones (the torso keeps none of them); an add-here piece is add-<torso bone>-<first donor bone>", { skip }, () => {
  for (const k of ["colour_tail", "colour_wings", "colour_here"]) {
    const c = py[k];
    assert.deepEqual(c.torso_has_added, [], k + ": the torso card must not hold the added bones");
    assert.deepEqual(Object.values(c.added_bones_in_own_piece).flat().sort((a, b) => a - b), c.new_bones, k + ": every new bone belongs to one piece");
  }
  assert.deepEqual(py.colour_here.added_bones_in_own_piece["add-0-1"], py.colour_here.new_bones);
  assert.deepEqual(py.ids, ["add-0-1"]);
  assert.equal(py.generate_accepts_add_id, true);
});

test("the check summary tells the numbers of an added piece in plain words", { skip }, () => {
  assert.equal(py.summary_line.length, 1);
  const t = py.summary_line[0];
  assert.match(t, /^Added left wing \(on torso bone 1\):/);
  assert.match(t, /joint gap 0\.0 units \(0\.0% of body height\)/);
  assert.match(t, /size against the donor's own body x1\.000 \(1 = the same proportion\)/);
  assert.match(t, /follows the donor's movement to within 0\.16 degrees/);
  assert.match(t, /9% of its vertices are inside the torso \(deepest 80\.7 units\)/);
  assert.match(t, /stays above the floor/);
  assert.match(py.summary_bad[0], /goes 90\.0 units below the floor/);
  assert.match(py.summary_none[0], /^Added tail \(on torso bone 1\):/);
  assert.match(py.summary_none[0], /how far it cuts into the torso could not be measured/);
});
