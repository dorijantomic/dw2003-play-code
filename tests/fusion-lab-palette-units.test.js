// Fusion Lab: the paint UNITS of a whole-creature palette (web/fusion-lab-palette-units.ts). Made-up colours (no disc data): a blue torso, a green left arm with a
// dark detail, and units of them (hand, upper arm, claw island, weapon, eyes group).
import { test } from "node:test";
import assert from "node:assert/strict";
import { UNIT_CHANCE, UNIT_DELTA, UNIT_MIN_TEXELS, hash01, planUnitPaints, unitKind, unitStem } from "../web/fusion-lab-palette-units.js";
import { assignRoles, meanAfter, roleColoursOf, suggestWhole } from "../web/fusion-lab-palette-whole.js";
import { deltaE } from "../web/fusion-lab-palette.js";

const fam = (piece, kind, shades, detail = false) => {
  const w = shades.reduce((a, s) => a + s[3], 0);
  const mean = [0, 1, 2].map((i) => Math.round(shades.reduce((a, s) => a + s[i] * s[3], 0) / w));
  return { piece, kind, mean, texels: w, shades, detail };
};
const skin = (piece) => fam(piece, "chromatic", [[120, 160, 70, 400], [90, 124, 50, 500], [60, 90, 36, 200]]);
const GROUPS = [
  fam("torso", "chromatic", [[100, 130, 190, 500], [76, 100, 150, 700], [52, 70, 110, 300]]),         // 0 blue: main
  fam("torso", "dark", [[26, 26, 32, 300]]),                                                          // 1 near-black: keep
  skin("arms-left"),                                                                                  // 2 green arm skin
  fam("arms-left", "dark", [[24, 28, 20, 150]]),                                                      // 3 near-black: keep
  skin("arms-right"),                                                                                 // 4
  fam("arms-right", "dark", [[24, 28, 20, 150]]),                                                     // 5
  fam("head", "chromatic", [[90, 140, 60, 700], [64, 104, 40, 900]]),                                 // 6 green head
];
const unit = (id, piece, label, groups, texels = 600) => ({ id, piece, label, texels, groups: groups.map((g) => ({ ...g, piece: id })) });
const hand = (id, piece) => unit(id, piece, "Hand", [skin(piece), fam(piece, "dark", [[24, 28, 20, 40]]), fam(piece, "chromatic", [[200, 210, 150, 12]], true)]);
const UNITS = [
  hand("arms-left:4", "arms-left"), hand("arms-right:12", "arms-right"),
  unit("arms-left:3", "arms-left", "Upper arm", [skin("arms-left")]),
  unit("head:5.1", "head", "Horn 1", [fam("head", "chromatic", [[90, 140, 60, 80], [64, 104, 40, 90]])], 170),
  unit("head:5.2", "head", "Horn 2", [fam("head", "chromatic", [[90, 140, 60, 80], [64, 104, 40, 90]])], 170),
  unit("arms-left:9", "arms-left", "Weapon", [skin("arms-left")], 800),
  unit("head:5.3", "head", "Horn 3", [fam("head", "chromatic", [[90, 140, 60, 10]])], 10),
];

const roles = assignRoles(GROUPS);
const sug = suggestWhole(GROUPS);
const plan = (pal) => planUnitPaints(UNITS, GROUPS, roles, pal.targets, roleColoursOf(pal.roles), pal.id);

test("the word of a unit decides if it can get a colour of its own", () => {
  assert.deepEqual(["Hand", "Foot", "Toe", "Horn 2", "Spike", "Claw 3", "Weapon", "Upper arm", "Head", "Wing 1", "Body"].map(unitKind),
    ["hand", "foot", "foot", "horn", "horn", "horn", "weapon", null, null, null, null]);
});

test("both sides and every counting number of a word are decided together", () => {
  assert.equal(unitStem(UNITS[0]), unitStem(UNITS[1]));
  assert.equal(unitStem(UNITS[3]), unitStem(UNITS[4]));
  assert.notEqual(unitStem(UNITS[0]), unitStem(UNITS[2]));
  assert.equal(hash01("a|b"), hash01("a|b"));
  assert.ok(hash01("x") >= 0 && hash01("x") < 1);
});

test("a palette gives some units a colour of their own: only hands, feet, horns, weapons that can be seen, never every one, always the same answer", () => {
  assert.ok(sug.palettes.length >= 8);
  let withUnits = 0, withAll = 0, total = 0;
  for (const pal of sug.palettes) {
    const a = plan(pal), b = plan(pal);
    assert.deepEqual(a, b, "the same palette always gives the same answer");
    for (const p of a) {
      assert.ok(unitKind(UNITS.find((u) => u.id === p.id).label), p.id + " is a hand, foot, horn or weapon");
      assert.notEqual(p.id, "arms-left:3", "an upper arm gets no colour of its own");
      assert.notEqual(p.id, "head:5.3", "a unit under " + UNIT_MIN_TEXELS + " texels is too small to see");
    }
    if (a.length) withUnits++;
    if (a.length === UNITS.filter((u) => unitKind(u.label) && u.texels >= UNIT_MIN_TEXELS).length) withAll++;
    total += a.length;
  }
  assert.ok(withUnits >= sug.palettes.length / 2, "most palettes paint a part: " + withUnits + " of " + sug.palettes.length);
  assert.ok(withAll < sug.palettes.length, "not every part in every palette");
  assert.ok(total > 0);
});

test("the share that is painted follows the chances (a horn more often than a hand)", () => {
  let horn = 0, hand = 0; const N = 400;
  for (let i = 0; i < N; i++) { if (hash01("p" + i + "|head|horn|on") < UNIT_CHANCE.horn) horn++; if (hash01("p" + i + "|arms|hand|on") < UNIT_CHANCE.hand) hand++; }
  assert.ok(horn / N > 0.65 && horn / N < 0.85, "horn " + horn / N);
  assert.ok(hand / N > 0.45 && hand / N < 0.65, "hand " + hand / N);
  assert.ok(UNIT_CHANCE.horn > UNIT_CHANCE.hand);
});

test("a painted unit stands out from its piece by UNIT_DELTA or more (measured), its near-black and its detail keep their colour", () => {
  let painted = 0;
  for (const pal of sug.palettes) {
    for (const p of plan(pal)) {
      painted++;
      const u = UNITS.find((x) => x.id === p.id);
      assert.equal(p.targets.length, u.groups.length);
      assert.ok(p.targets[0], "the biggest family is painted");
      assert.equal(p.targets[1] ?? null, null, "a near-black stays");
      assert.equal(p.targets[2] ?? null, null, "a detail stays");
      // the colour the piece has in the palette (its own family's target) against the unit's measured colour
      const j = GROUPS.findIndex((g) => g.piece === u.piece && deltaE(g.mean, u.groups[0].mean) < 0.05);
      const piece = pal.targets[j] ? meanAfter(GROUPS[j], pal.targets[j]) : GROUPS[j].mean;
      const unit0 = meanAfter(u.groups[0], p.targets[0]);
      assert.ok(deltaE(piece, unit0) >= UNIT_DELTA - 0.02, pal.id + " " + p.id + " " + p.mode + ": " + deltaE(piece, unit0).toFixed(3));
    }
  }
  assert.ok(painted >= 10, "painted units over all palettes: " + painted);
});

test("a family the piece palette keeps (role keep) is not painted on a unit either", () => {
  const eyes = GROUPS.map((g) => ({ ...g }));
  eyes[2] = { ...eyes[2], eyes: true };            // the arm's skin measured as eyes: kept
  const r2 = assignRoles(eyes);
  assert.equal(r2[2].role, "keep");
  for (const pal of sug.palettes) assert.deepEqual(planUnitPaints([UNITS[0]], eyes, r2, pal.targets, roleColoursOf(pal.roles), pal.id), [], "a unit whose only colourful family is kept stays as it is");
});
