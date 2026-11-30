// Fusion Lab body picker: the pure rules (search, greyed donors, copy to the other side, torso change).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DOLL, carryOverToTorso, clearPiece, copyToOtherSide, donorSideWords, donorState, isEmptyRecipe, isMirrored, lacksReason, matchEntries, otherSideId, shortBlocked, topUsable, torsoMisfits } from "../web/fusion-lab-logic.js";
import { choicesFromOps, emptyChoices, opsFromChoices, PIECES } from "../web/fusion-lab-pieces.js";

const E = (id, name, blocked = null) => ({ id, name, blocked, fusion: false });
const ENTRIES = [E("a", "Greymon"), E("b", "MetalGreymon"), E("c", "Garurumon"), E("d", "Agumon", "blocked by the line-root rule: Agumon is one of the 8 evolution-line roots"), E("e", "Skull Greymon")];
const HAS = { a: { arms: true, legs: true, wings: false, tail: true }, b: { arms: true, legs: true, wings: true, tail: true }, e: { arms: true, legs: true, wings: false, tail: true } };

test("the body grid has the torso and all nine pieces once, each in its own cell", () => {
  assert.equal(DOLL.length, 9);
  assert.deepEqual([...DOLL.map((c) => c.id)].sort(), ["torso", ...PIECES.map((p) => p.id)].sort());
  assert.equal(new Set(DOLL.map((c) => c.col + "," + c.row)).size, 9);
  const left = DOLL.filter((c) => c.slot && c.slot.side === "left"), right = DOLL.filter((c) => c.slot && c.slot.side === "right");
  assert.ok(left.every((c) => c.col === 1) && right.every((c) => c.col === 3), "left pieces on the viewer's left");
});

test("search: name start first, then word start, then inside; empty shows all", () => {
  assert.equal(matchEntries(ENTRIES, "").length, 5);
  assert.deepEqual(matchEntries(ENTRIES, "grey").map((e) => e.name), ["Greymon", "Skull Greymon", "MetalGreymon"]);
  assert.deepEqual(matchEntries(ENTRIES, "gar").map((e) => e.id), ["c"]);
  assert.deepEqual(matchEntries(ENTRIES, "ymon").map((e) => e.name), ["Greymon", "MetalGreymon", "Skull Greymon"]);
  assert.deepEqual(matchEntries(ENTRIES, "zzz"), []);
});

test("greyed donors: blocked ones and ones that lack the piece, with plain reasons", () => {
  assert.equal(donorState(ENTRIES[0], "wings", HAS).usable, false);
  assert.equal(donorState(ENTRIES[0], "wings", HAS).reason, "Greymon has no wings.");
  assert.equal(donorState(ENTRIES[1], "wings", HAS).usable, true);
  assert.match(donorState(ENTRIES[3], "arms", HAS).reason, /rookie/);
  assert.equal(donorState(ENTRIES[2], "wings", HAS).usable, true, "unknown anatomy = allowed, the build checks");
  assert.equal(lacksReason(HAS.a, "head", "Greymon"), null);
  assert.equal(lacksReason(HAS.a, "tail", "Greymon"), null);
});

test("Enter picks the top match that can be used", () => {
  const m = matchEntries(ENTRIES, "grey");
  assert.equal(topUsable(m, "wings", HAS).id, "b");
  assert.equal(topUsable(matchEntries(ENTRIES, "agu"), "arms", HAS), null);
});

test("short blocked text", () => {
  assert.match(shortBlocked("blocked by the lowest-tier rule: X has an enemy stat total of 570"), /rookie-level/);
  assert.equal(shortBlocked("blocked by the rookie rule: Agumon is a Rookie in the game's own card list (no rookies may be fused)."), "a rookie, so it cannot be fused");
  assert.ok(shortBlocked("blocked: something unusual happened here.").length < 100);
});

test("other side ids", () => {
  assert.equal(otherSideId("arms-left"), "arms-right"); assert.equal(otherSideId("wings-right"), "wings-left");
  assert.equal(otherSideId("head"), null); assert.equal(otherSideId("tail"), null); assert.equal(otherSideId("torso"), null);
});

test("copy to the other side: same donor, its same piece, mirrored; torso chain dropped", () => {
  const c = emptyChoices(); c["arms-left"] = { donor: "m012mtgr", donorSide: null, baseChain: "2,3", donorChain: "1,2,3" };
  const d = copyToOtherSide(c, "arms-left");
  assert.deepEqual(d["arms-right"], { donor: "m012mtgr", donorSide: "left", baseChain: null, donorChain: "1,2,3" });
  assert.equal(isMirrored(PIECES.find((p) => p.id === "arms-right"), d["arms-right"]), true);
  assert.deepEqual(opsFromChoices(d), [
    { part: "arms", side: "left", donor: "m012mtgr", donor_chain: "1,2,3", base_chain: "2,3" },
    { part: "arms", side: "right", donor: "m012mtgr", donor_side: "left", donor_chain: "1,2,3" },
  ]);
  assert.equal(copyToOtherSide(c, "head"), c, "head has no other side");
});

test("copy a mirrored piece back: it keeps coming from the same donor side", () => {
  const c = emptyChoices(); c["legs-right"] = { donor: "x", donorSide: "left", baseChain: null, donorChain: null };
  assert.equal(copyToOtherSide(c, "legs-right")["legs-left"].donorSide, "left");
});

test("words for a piece card", () => {
  const slot = PIECES.find((p) => p.id === "arms-right");
  assert.equal(donorSideWords(slot, { donor: "x", donorSide: null, baseChain: null, donorChain: null }), "its right arm");
  assert.equal(donorSideWords(slot, { donor: "x", donorSide: "left", baseChain: null, donorChain: null }), "its left arm, mirrored");
  assert.equal(donorSideWords(PIECES[0], { donor: "x", donorSide: null, baseChain: null, donorChain: null }), null);
});

test("torso change: pieces the new torso cannot take are flagged; the rest is kept", () => {
  let c = emptyChoices();
  c["wings-left"] = { donor: "b", donorSide: null, baseChain: "5,6", donorChain: null };
  c["arms-left"] = { donor: "b", donorSide: null, baseChain: "2,3", donorChain: null };
  assert.deepEqual(torsoMisfits(c, "Greymon", HAS.a), {});      // wings the torso lacks are ADDED now (fusion-lab-add.test.js), not flagged
  const noArms = torsoMisfits(c, "Greymon", { ...HAS.a, arms: false });
  assert.deepEqual(Object.keys(noArms), ["arms-left"]);
  assert.match(noArms["arms-left"], /Greymon has no arms/);
  assert.deepEqual(torsoMisfits(c, "Metal", HAS.b), {});
  assert.deepEqual(torsoMisfits(c, "Unknown", undefined), {});
  const kept = carryOverToTorso(c);
  assert.equal(kept["arms-left"].donor, "b"); assert.equal(kept["arms-left"].baseChain, null);
});

test("clear and empty", () => {
  let c = emptyChoices(); assert.equal(isEmptyRecipe(c), true);
  c = choicesFromOps([{ part: "head", donor: "x" }]); assert.equal(isEmptyRecipe(c), false);
  assert.equal(isEmptyRecipe(clearPiece(c, "head")), true);
});

test("saveHeadingWords: Step 4 heading follows the build", async () => {
  const { saveHeadingWords } = await import("../web/fusion-lab-logic.js");
  assert.equal(saveHeadingWords(false, false), "Build first, then save.");
  assert.equal(saveHeadingWords(true, true), "Built. Save it below.");
  assert.match(saveHeadingWords(true, false), /build again/);
});

test("sizeWords: a piece card says its size, nothing when automatic", async () => {
  const { sizeWords } = await import("../web/fusion-lab-logic.js");
  assert.equal(sizeWords(1.3), "size 130%");
  assert.equal(sizeWords(0.85), "size 85%");
  for (const none of [null, undefined, 1, Number.NaN]) assert.equal(sizeWords(none), "");
});
