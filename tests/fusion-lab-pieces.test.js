// Fusion pieces: the Lab server's side fields, per-side candidates, both donors' techniques, and the page's row logic.
// Reads the private game data through python; the data tests are skipped when it is not on this machine.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_pieces_check.py")], { encoding: "utf8", timeout: 600000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;

test("build_args: a pair op is as before; a side op carries --side and --donor-side", { skip }, () => {
  const p = data.pair_args; assert.deepEqual(p.slice(0, 8), ["--base", "m005grey", "--part", "arms", "--donor", "m019kabu", "--donor-chain", "1,2,3;4,5,6"]);
  assert.ok(!p.includes("--side"));
  const s = data.side_args; assert.ok(s.join(" ").includes("--part arms --side left --donor m019kabu --donor-side right"), s.join(" "));
  assert.ok(data.same_side_default.join(" ").includes("--side right"), "donor side defaults to the target side: no --donor-side needed");
});

test("build_args refuses what cannot work, in plain words", { skip }, () => {
  assert.match(data.err_side_on_head, /left and right/);
  assert.match(data.err_bad_side, /bad side/);
  assert.match(data.err_twice, /twice|already/);
  assert.match(data.err_pair_and_side, /already|both sides/);
  assert.match(data.err_two_lists_on_a_side, /one bone list/);
  assert.match(data.err_donor_side_alone, /donor_side needs side/);
});

test("candidates per side: one bone list each, with limits; anatomy ignores the side", { skip }, () => {
  assert.equal(data.cand_side.side, "left"); assert.equal(data.cand_side.one_list, true);
  assert.ok(data.cand_side.n >= 1); assert.equal(data.cand_side.has_limits_key, true);
  assert.equal(data.anat_has_side_ignored, true);
});

test("two donors on one kind: both kept (each donor once), neither silently dropped", { skip }, () => {
  assert.deepEqual(data.donors_by_kind, { arms: ["A", "B"], head: ["C"] });
  if (data.both_donors) { assert.deepEqual(data.both_donors.kept_or_noted, [true, true]); assert.equal(data.both_donors.parts.length >= 3, true); }
});

test("Random gives ops the build accepts", { skip }, () => { assert.deepEqual(data.random_ops_valid, []); });

import { PIECES, emptyChoices, fillBothSides, opsFromChoices, choicesFromOps, opLabel } from "../web/fusion-lab-pieces.js";

test("pieces: head, left/right arm, left/right leg, tail, left/right wing", () => {
  assert.deepEqual(PIECES.map((p) => p.id), ["head", "arms-left", "arms-right", "legs-left", "legs-right", "tail", "wings-left", "wings-right"]);
});

test("empty rows keep the torso's own piece: no ops", () => { assert.deepEqual(opsFromChoices(emptyChoices()), []); });

test("the both-sides shortcut fills both sides and builds ONE pair op, exactly the old recipe shape", () => {
  const c = fillBothSides(emptyChoices(), "arms", "m019kabu");
  assert.deepEqual(opsFromChoices(c), [{ part: "arms", donor: "m019kabu" }]);
  c["arms-left"].donorChain = "1,2,3"; c["arms-right"].donorChain = "4,5,6";
  assert.deepEqual(opsFromChoices(c), [{ part: "arms", donor: "m019kabu", donor_chain: "1,2,3;4,5,6" }]);
});

test("one side changed after the shortcut: two single-side ops", () => {
  const c = fillBothSides(emptyChoices(), "arms", "m019kabu");
  c["arms-right"] = { donor: "m012mtgr", donorSide: "left", baseChain: null, donorChain: null };
  assert.deepEqual(opsFromChoices(c), [
    { part: "arms", side: "left", donor: "m019kabu" },
    { part: "arms", side: "right", donor: "m012mtgr", donor_side: "left" },
  ]);
});

test("a left piece on the right of the SAME donor is not a pair op (it is a mirror)", () => {
  const c = emptyChoices(); c["legs-left"] = { donor: "m012mtgr", donorSide: null, baseChain: null, donorChain: null };
  c["legs-right"] = { donor: "m012mtgr", donorSide: "left", baseChain: null, donorChain: null };
  assert.equal(opsFromChoices(c).length, 2);
});

test("head, tail: no side keys; only one wing: one side op", () => {
  const c = emptyChoices(); c["head"] = { donor: "m026skul", donorSide: null, baseChain: null, donorChain: "9" };
  c["wings-left"] = { donor: "m026skul", donorSide: null, baseChain: null, donorChain: null };
  assert.deepEqual(opsFromChoices(c), [{ part: "head", donor: "m026skul", donor_chain: "9" }, { part: "wings", side: "left", donor: "m026skul" }]);
});

test("old favourites load as both sides from that donor and build the same pair op again", () => {
  const old = [{ part: "arms", donor: "m387pirt", donor_chain: "1,2,3;5,6", base_chain: "2,3,4;11,12,13" }, { part: "legs", donor: "m245infr" }];
  const c = choicesFromOps(old);
  assert.equal(c["arms-left"].donor, "m387pirt"); assert.equal(c["arms-left"].donorChain, "1,2,3"); assert.equal(c["arms-right"].baseChain, "11,12,13");
  assert.deepEqual(opsFromChoices(c), old);
});

test("an old recipe with a keyword chain (upper/lower) comes back as the same pair op", () => {
  const old = [{ part: "arms", donor: "m019kabu", donor_chain: "upper" }, { part: "legs", donor: "m012mtgr", donor_chain: "lower", base_chain: "lower" }];
  assert.deepEqual(opsFromChoices(choicesFromOps(old)), old);
});

test("side ops load into their own rows; labels in plain words", () => {
  const ops = [{ part: "arms", side: "right", donor: "m012mtgr", donor_side: "left" }];
  const c = choicesFromOps(ops);
  assert.equal(c["arms-right"].donor, "m012mtgr"); assert.equal(c["arms-right"].donorSide, "left"); assert.equal(c["arms-left"].donor, null);
  assert.equal(opLabel(ops[0]), "right arm (from its left)");
  assert.equal(opLabel({ part: "arms", donor: "x" }), "arms (both sides)");
  assert.equal(opLabel({ part: "head", donor: "x" }), "head");
});
