// Fusion Lab: the parts gallery rules (name search, order, counts, which side a card is used on, the picture camera, the software-renderer refusal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { KIND_CHIPS, PART_CHIPS, PIECE_CHIPS, SWAP_CHIPS, baseSetFor, isPartKind, boundsOf, countByKind, donorSideFor, eyeFor, isSoftwareRenderer, matchesName, shownCards, thumbPath, VIEW_FOV } from "../web/fusion-lab-gallery.js";

const names = { m1: "Greymon", m2: "SkullSatamon", m3: "Kuwagamon", m4: "Garurumon" };
const nameOf = (id) => names[id] ?? id;
const card = (model, fit, extra = {}) => ({ model, kind: "wings", side: "left", spec: "1,2", bones: [1, 2], trusted: true, limits: [], fit, hint: "", size: 0.5, key: "k" + model, cached: false, ...extra });

test("the name search needs every typed word in the name, case ignored", () => {
  assert.equal(matchesName("SkullSatamon", ""), true);
  assert.equal(matchesName("SkullSatamon", "skull"), true);
  assert.equal(matchesName("SkullSatamon", "satamon skull"), true);
  assert.equal(matchesName("SkullSatamon", "skull greymon"), false);
});

test("best fit first, ties by name; by name only when asked; the search narrows the list", () => {
  const list = [card("m1", 0.5), card("m2", 0.9), card("m3", 0.5), card("m4", 0.1)];
  assert.deepEqual(shownCards(list, "", "fit", nameOf).map((c) => c.model), ["m2", "m1", "m3", "m4"]);
  assert.deepEqual(shownCards(list, "", "name", nameOf).map((c) => c.model), ["m4", "m1", "m3", "m2"]);
  assert.deepEqual(shownCards(list, "mon", "name", nameOf).map((c) => c.model), ["m4", "m1", "m3", "m2"]);
  assert.deepEqual(shownCards(list, "guar", "fit", nameOf).map((c) => c.model), []);
  assert.deepEqual(shownCards(list, "gar", "fit", nameOf).map((c) => c.model), ["m4"]);
  assert.equal(list.length, 4, "the list the helper gave is not changed");
});

test("the numbers on the kind chips", () => {
  assert.deepEqual(countByKind([card("m1", 1), card("m2", 1), card("m3", 1, { kind: "head" })]), { wings: 2, head: 1 });
  assert.deepEqual(PIECE_CHIPS.map((k) => k.id), ["head", "arms", "legs", "wings", "tail"]);
});

test("the kind chips: the five pieces, then every part that is no limb; the swap window starts with its own best-fit list", () => {
  assert.deepEqual(PART_CHIPS.map((k) => k.id), ["horn", "mane", "cape", "shell", "hand", "foot", "shoulder", "neck", "jaw", "tentacle", "ornament", "weapon"]);
  assert.deepEqual(KIND_CHIPS.map((k) => k.id), [...PIECE_CHIPS, ...PART_CHIPS].map((k) => k.id));
  assert.deepEqual(SWAP_CHIPS.map((k) => k.id), ["bones", ...PART_CHIPS.map((k) => k.id)]);
  assert.equal(new Set(KIND_CHIPS.map((k) => k.id)).size, KIND_CHIPS.length, "no kind twice");
  assert.equal(isPartKind("horn"), true);
  assert.equal(isPartKind("weapon"), true);
  for (const k of ["head", "arms", "legs", "wings", "tail", "bones", ""]) assert.equal(isPartKind(k), false, k);
});

test("a part card replaces the base's own set on the card's side, else the first set, else nothing is lit", () => {
  const sets = [{ bones: [3, 4], side: "left" }, { bones: [8, 9], side: "right" }];
  assert.deepEqual(baseSetFor({ side: "right" }, sets)?.bones, [8, 9]);
  assert.deepEqual(baseSetFor({ side: "left" }, sets)?.bones, [3, 4]);
  assert.deepEqual(baseSetFor({ side: null }, sets)?.bones, [3, 4], "a middle part: the first set");
  assert.deepEqual(baseSetFor({ side: "right" }, [{ bones: [3, 4], side: "left" }])?.bones, [3, 4], "only the other side exists: it is mirrored onto it");
  assert.equal(baseSetFor({ side: "left" }, []), null);
});

test("a card from the other side is used mirrored; the same side or a part without a side is used as it is", () => {
  assert.equal(donorSideFor({ side: "left" }, "left"), null);
  assert.equal(donorSideFor({ side: "left" }, "right"), "left");
  assert.equal(donorSideFor({ side: "right" }, "right"), null);
  assert.equal(donorSideFor({ side: null }, null), null);
  assert.equal(donorSideFor({ side: null }, "left"), null);
  assert.equal(donorSideFor({ side: "right" }, null), null);
});

test("the picture camera looks at the middle of the part from the front, high enough to hold the whole part", () => {
  assert.equal(boundsOf([]), null);
  // fuse coordinates are y down and front +z: the view turns them to (-x, -y, -z)
  const b = boundsOf([0, 0, 0, 2, 4, 6, -2, -4, -6]);
  assert.ok(b);
  assert.deepEqual([b.cx, b.cy, b.cz], [0, 0, 0]);
  assert.ok(Math.abs(b.radius - Math.hypot(4, 8, 12) / 2) < 1e-9);
  const eye = eyeFor(b);
  assert.ok(eye[2] < 0, "the eye is in front of the part (the model's front looks toward -z in the view)");
  assert.ok(eye[1] > 0, "a little above");
  const dist = Math.hypot(eye[0], eye[1], eye[2]);
  assert.ok(dist * Math.sin((VIEW_FOV * Math.PI) / 360) >= b.radius, "the part's bounding sphere fits inside the view cone");
  const a = eyeFor({ cx: 0, cy: 0, cz: 0, radius: 1 }), c = eyeFor({ cx: 5, cy: 6, cz: 7, radius: 1 });
  assert.deepEqual(c.map((v, i) => Math.round((v - [5, 6, 7][i]) * 1e9)), a.map((v) => Math.round(v * 1e9)), "the same angle for every part");
});

test("a software renderer is refused, the graphics card is not", () => {
  for (const n of ["Google SwiftShader", "llvmpipe (LLVM 15)", "Microsoft Basic Render Driver", "softpipe"]) assert.equal(isSoftwareRenderer(n), true, n);
  for (const n of ["ANGLE (AMD, AMD Radeon RX 9060 XT (0x00007590) Direct3D11 vs_5_0 ps_5_0, D3D11)", "NVIDIA GeForce RTX 4070"]) assert.equal(isSoftwareRenderer(n), false, n);
});

test("the address of a cached picture", () => {
  assert.equal(thumbPath("abc123"), "/api/partthumb?key=abc123");
});

// B098: the role words come corrected (tools/body_roles.py); the Weapon chip never takes a leg, wing, tail, head or neck bone as a prop.
import { readFileSync } from "node:fs";
test("the Weapon chip leaves out props measured on leg, wing, tail, head and neck bones (B098)", () => {
  const src = readFileSync(new URL("../tools/fusion_lab_server.py", import.meta.url), "utf8");
  const words = /NOT_A_WEAPON_WORD = \(([^)]*)\)/.exec(src)?.[1] ?? "";
  for (const w of ["Thigh", "Shin", "Foot", "Toe", "Wing", "Tail", "Head", "Neck"]) assert.ok(words.includes(`"${w}"`), w);
  assert.ok(/props = \{b: s for b, s in arm_props\(\)\.get\(model, \[\]\) if names\.get\(b\) not in NOT_A_WEAPON_WORD\}/.test(src));
});
