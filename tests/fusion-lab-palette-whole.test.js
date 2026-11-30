// Fusion Lab: WHOLE-CREATURE PALETTES (web/fusion-lab-palette-whole.ts). Made-up colours (no disc data), shaped like a mixed fusion:
// a blue torso, a green head with a pink mouth and yellow eyes, a dark green foot, a red leg, and two grey arms (with a blue patch) that mirror each other.
import { test } from "node:test";
import assert from "node:assert/strict";
import { HUE_TONE, MAIN_SPREAD_MAX, OWN_COPY, SCHEME_OWN, TOUCH_WANT, applyRoles, assignRoles, copyShare, looksAlike, meanAfter, suggestWhole, visibleWeights, warmFloor } from "../web/fusion-lab-palette-whole.js";
import { deltaE, lchOf, rgbOfLch } from "../web/fusion-lab-palette.js";
import { makeTransform, relLum } from "../web/fusion-lab-recolour.js";

const fam = (piece, kind, shades, detail = false) => {
  const w = shades.reduce((a, s) => a + s[3], 0);
  const mean = [0, 1, 2].map((i) => Math.round(shades.reduce((a, s) => a + s[i] * s[3], 0) / w));
  return { piece, kind, mean, texels: w, shades, detail };
};
const arm = (piece) => [
  fam(piece, "neutral", [[200, 196, 188, 500], [150, 146, 140, 700]]),                  // grey armour, over 40% of the arm: the arm's skin (a grey piece on a blue torso: a metal of the second colour)
  fam(piece, "chromatic", [[70, 90, 150, 200], [50, 66, 112, 260]]),                    // blue patch = the arm's second colour (keeps its own lightness)
  fam(piece, "dark", [[24, 24, 28, 120]]),                                              // small near-black = keep
];
const GROUPS = [
  fam("torso", "chromatic", [[100, 130, 190, 500], [76, 100, 150, 700], [52, 70, 110, 300]]),       // 0 blue: main
  fam("torso", "chromatic", [[60, 54, 100, 600], [44, 40, 76, 500]]),                               // 1 dark blue-violet: shade of main
  fam("torso", "neutral", [[246, 246, 250, 200], [232, 232, 240, 100]]),                            // 2 white: keep
  fam("torso", "dark", [[26, 26, 32, 300]]),                                                        // 3 near-black: keep
  fam("head", "chromatic", [[90, 140, 60, 700], [64, 104, 40, 900], [40, 70, 26, 400]]),            // 4 green: the head's skin, far from the torso's hue: second colour
  fam("head", "chromatic", [[170, 90, 110, 200], [130, 66, 86, 160]]),                              // 5 pink: the head's other colour: main colour at its own lightness
  fam("head", "chromatic", [[200, 210, 150, 60]], true),                                            // 6 yellow eye (detail): keep
  fam("head", "dark", [[30, 36, 24, 300]]),                                                         // 7 near-black mouth: keep
  fam("piece-16", "dark", [[40, 52, 30, 800], [30, 40, 22, 700]]),                                  // 8 dark green foot, covers the piece: its skin, far hue: second colour
  fam("piece-16", "chromatic", [[80, 96, 50, 200]]),                                                // 9 light green on the foot: shade of the foot's skin
  fam("piece-12", "chromatic", [[170, 40, 36, 900], [130, 28, 26, 1500], [90, 20, 20, 700]]),       // 10 red leg: far hue: second colour
  fam("piece-12", "neutral", [[220, 220, 200, 120]]),                                               // 11 claws: keep
  ...arm("arms-left"),                                                                              // 12-14
  ...arm("arms-right"),                                                                             // 15-17
];

test("roles: the torso's skin is the main colour; pieces in another colour (and grey armour) take the second colour; details and small near-blacks are kept", () => {
  const roles = assignRoles(GROUPS), r = roles.map((x) => x.role);
  assert.deepEqual(r.slice(0, 4), ["main", "main", "keep", "keep"]);
  assert.deepEqual(r.slice(4, 8), ["second", "main", "keep", "keep"]);           // the green head takes the second colour, its pink the main colour (the two swap)
  assert.deepEqual(r.slice(8, 12), ["second", "second", "second", "keep"]);      // the foot (and its shade) and the red leg: far hues
  assert.deepEqual(r.slice(12, 15), ["second", "main", "keep"]);                // grey armour: a metal of the second colour; its blue patch is in the body hue: body colour (pass 6)
  assert.deepEqual(r.slice(15, 18), r.slice(12, 15));
  assert.equal(roles[1]?.tone, true);                           // the dark blue-violet is a shade of the torso's main skin
  assert.equal(roles[9]?.tone, true);
  assert.equal(roles[0]?.tone, false);
  // each keeps its own relation to the body: far pieces their lightness step, grey armour and its patch their own lightness
  assert.deepEqual([4, 8, 10].map((i) => roles[i]?.turn?.mode), ["far", "far", "far"]);
  assert.deepEqual([5, 12, 13, 15, 16].map((i) => roles[i]?.turn?.mode), ["light", "metal", "light", "metal", "light"]);
  assert.equal(roles[0]?.turn, null);
  // the "From <piece>" palettes start from each piece's own skin and second colour
  assert.deepEqual([0, 4, 5, 8, 10, 12, 13].map((i) => roles[i]?.slot), ["skin", "skin", "patch", "skin", "skin", "skin", "patch"]);
});

/** main skins that take the palette's main colour itself (no distance of their own to keep) */
const plainMains = (roles) => roles.map((r, i) => (r.role === "main" && !r.tone && !r.turn ? i : -1)).filter((i) => i >= 0);

test("every whole palette: main skins that share the main colour and pieces that keep their distance land within MAIN_SPREAD_MAX, kept families untouched", () => {
  const s = suggestWhole(GROUPS);
  assert.ok(s.palettes.length >= 8, "palettes offered: " + s.palettes.map((p) => p.id).join(","));
  const roles = assignRoles(GROUPS);
  for (const p of s.palettes) {
    assert.ok((p.mainSpread ?? 1) < MAIN_SPREAD_MAX, p.id + " main spread " + p.mainSpread);
    GROUPS.forEach((g, i) => {
      if (roles[i]?.role === "keep") assert.equal(p.targets[i], null, p.id + " group " + i + " must stay");
      else assert.ok(p.targets[i], p.id + " group " + i + " needs a colour");
    });
    const means = plainMains(roles).map((i) => meanAfter(GROUPS[i], p.targets[i]));
    for (let i = 0; i < means.length; i++) for (let j = i + 1; j < means.length; j++) assert.ok(deltaE(means[i], means[j]) < MAIN_SPREAD_MAX, p.id + " main " + i + "/" + j);
    // the second colour and the accent differ from the main skin
    assert.ok(p.minDelta >= 0.06, p.id + " roles too close: " + p.minDelta);
  }
});

test("left and right arms (same structure) get the same colours; grey armour and its patch keep their own lightness, the patch stays darker", () => {
  const s = suggestWhole(GROUPS);
  for (const p of s.palettes) {
    for (let k = 0; k < 3; k++) assert.deepEqual(p.targets[12 + k], p.targets[15 + k], p.id);
    const armour = lchOf(meanAfter(GROUPS[12], p.targets[12])).L, patch = lchOf(meanAfter(GROUPS[13], p.targets[13])).L;
    assert.ok(Math.abs(armour - lchOf(GROUPS[12].mean).L) < 0.03, p.id + " armour L " + armour);
    assert.ok(Math.abs(patch - lchOf(GROUPS[13].mean).L) < 0.03, p.id + " patch L " + patch);
    assert.ok(patch < armour - 0.1, p.id + " the patch stays darker than the armour");
  }
});

test("shading survives: inside a family the order of the lightness steps is kept", () => {
  const s = suggestWhole(GROUPS);
  const p = s.palettes[0];
  assert.ok(p);
  GROUPS.forEach((g, i) => {
    const t = p.targets[i];
    if (!t || g.shades.length < 2) return;
    const cols = g.shades.map((x) => [x[0], x[1], x[2]]);
    const out = makeTransform({ kind: g.kind, shades: g.shades.map((x) => [...x]) }, t)(cols);
    const before = cols.map((c) => relLum(c[0], c[1], c[2])), after = out.map((c) => relLum(c[0], c[1], c[2]));
    for (let a = 0; a < before.length; a++) for (let b = a + 1; b < before.length; b++) assert.ok((before[a] - before[b]) * (after[a] - after[b]) >= 0, "group " + i + " shades " + a + "," + b);
  });
});

test("a fusion with nothing to recolour gives no palettes; a piece with no second colour still gets palettes", () => {
  assert.equal(suggestWhole([fam("torso", "dark", [[10, 10, 12, 500]])]).palettes.length, 0);
  const one = suggestWhole(GROUPS.slice(0, 4));
  assert.ok(one.palettes.length > 0);
});

test("applyRoles reports the role colours it measured: the main skin lands on the wanted colour", () => {
  const roles = assignRoles(GROUPS);
  const rc = { main: { L: 0.45, C: 0.09, h: 40 }, second: { L: 0.72, C: 0.05, h: 80 }, accent: { L: 0.6, C: 0.12, h: 200 } };
  const r = applyRoles(GROUPS, roles, rc);
  for (let i = 0; i < GROUPS.length; i++) {
    const a = r.after[i];
    if (roles[i]?.role === "main" && !roles[i]?.tone && !roles[i]?.turn && a) assert.ok(Math.abs(lchOf(a).L - 0.45) < 0.03, "main " + i + " L " + lchOf(a).L);
  }
  assert.ok(r.mainSpread < MAIN_SPREAD_MAX);
});

test("every palette reaches the main-skin lightness it promises on every piece (a dark red leg can be made brighter, a bright one darker)", () => {
  const roles = assignRoles(GROUPS);
  const s = suggestWhole(GROUPS);
  assert.ok(s.palettes.length >= 8);
  let worst = 0;
  for (const p of s.palettes) {
    const want = lchOf(p.roles.main).L;
    GROUPS.forEach((g, i) => {
      const t = p.targets[i];
      if (roles[i]?.role !== "main" || roles[i]?.tone || roles[i]?.turn || !t) return;
      const err = Math.abs(lchOf(meanAfter(g, t)).L - want);
      worst = Math.max(worst, err);
      assert.ok(err < 0.03, p.id + " group " + i + " L " + lchOf(meanAfter(g, t)).L + " wanted " + want);
    });
  }
  console.log("main lightness: worst miss over all palettes and pieces " + worst.toFixed(4));
});

test("makeTransform reaches a much brighter and a much darker mean: no flat white, the shades keep their order", () => {
  const red = { kind: "chromatic", shades: [[90, 20, 20, 700], [130, 28, 26, 1500], [170, 40, 36, 900], [230, 120, 110, 60]] };
  const cols = red.shades.map((x) => [x[0], x[1], x[2]]);
  const meanL = (to) => { const out = makeTransform(red, to)(cols); return { out, L: lchOf(meanAfter({ ...red, mean: [0, 0, 0], texels: 1, piece: "x" }, to)).L }; };
  const light = meanL([150, 180, 225]), dark = meanL([20, 30, 60]);
  assert.ok(light.L > 0.7, "light " + light.L);
  assert.ok(dark.L < 0.3, "dark " + dark.L);
  for (const r of [light, dark]) {
    const ys = r.out.map((c) => relLum(c[0], c[1], c[2]));
    for (let k = 1; k < ys.length; k++) assert.ok(ys[k] >= ys[k - 1], "order kept");
    assert.equal(new Set(r.out.map((c) => c.join())).size, 4, "four different colours, none flat");
  }
});

// ---- colour boxes: change one palette colour, every family that follows it changes (recolourRole)
import { linkedFamilies, recolourRole, roleColoursOf } from "../web/fusion-lab-palette-whole.js";

test("a palette colour box: every family of that colour changes, the other colours and kept families do not, shades keep their light / dark relation", () => {
  const roles = assignRoles(GROUPS);
  const p = suggestWhole(GROUPS).palettes.find((x) => x.id === "fire");
  assert.ok(p && p.roles);
  const rc = roleColoursOf(p.roles);
  for (const role of ["main", "second", "accent"]) {
    const want = [40, 160, 90];                                        // a green picked by the user
    const res = recolourRole(GROUPS, roles, rc, role, want, new Set());
    const follow = linkedFamilies(roles, new Set())[role];
    assert.deepEqual([...res.targets.keys()].sort((a, b) => a - b), follow, role + ": exactly the families of this colour change");
    GROUPS.forEach((g, i) => { if (roles[i].role === "keep") assert.ok(!res.targets.has(i), "kept family " + i + " untouched"); });
    // an anchor lands on the picked colour; a shade keeps its lighter / darker step to its anchor
    for (const i of follow) {
      const r = roles[i], t = res.targets.get(i);
      const got = meanAfter(GROUPS[i], t);
      if (!r.tone && !r.turn) assert.ok(deltaE(got, rgbOfWant(want)) < 0.04, role + " anchor " + i + " reaches the picked colour: " + deltaE(got, rgbOfWant(want)).toFixed(3));
      else if (r.tone) {
        const a = r.anchor, ta = res.targets.get(a);
        const dBefore = lchOf(GROUPS[i].mean).L - lchOf(GROUPS[a].mean).L, dAfter = lchOf(got).L - lchOf(meanAfter(GROUPS[a], ta)).L;
        assert.ok(Math.abs(dAfter - dBefore) < 0.12, role + " shade " + i + " keeps its step to its anchor: " + dBefore.toFixed(3) + " -> " + dAfter.toFixed(3));
      }
    }
    // the colours the palette gave the other roles are not recomputed
    for (const i of linkedFamilies(roles, new Set())[role === "main" ? "second" : "main"]) assert.ok(!res.targets.has(i));
  }
});

test("a family changed by hand leaves the palette: it is not recoloured by a colour box, the others still are", () => {
  const roles = assignRoles(GROUPS);
  const p = suggestWhole(GROUPS).palettes.find((x) => x.id === "ice");
  const rc = roleColoursOf(p.roles);
  const all = linkedFamilies(roles, new Set()).main;
  const hand = new Set([all[0]]);
  assert.deepEqual(linkedFamilies(roles, hand).main, all.slice(1));
  const res = recolourRole(GROUPS, roles, rc, "main", [200, 120, 30], hand);
  assert.ok(!res.targets.has(all[0]));
  assert.equal(res.targets.size, all.length - 1);
});

function rgbOfWant(c) { return c; }

// ---- the accent: one hue of the whole Digimon
const plain = (extra) => [
  fam("torso", "chromatic", [[70, 90, 150, 2500], [50, 66, 112, 2000]]),                     // blue main
  fam("torso", "neutral", [[210, 208, 200, 900], [180, 178, 170, 600]]),                    // cream second
  fam("head", "chromatic", [[66, 100, 160, 1500], [48, 72, 120, 1200]]),                    // blue head
  fam("head", "dark", [[24, 24, 28, 300]]),                                                  // near-black: keep
  ...extra,
];

test("a small saturated trim (0.5..1.5% of the Digimon, its hue counted over every piece) is the Digimon's own accent", () => {
  const G = plain([fam("torso", "chromatic", [[200, 40, 40, 40], [160, 30, 30, 30]]), fam("head", "chromatic", [[196, 44, 40, 30]])]);
  const all = G.reduce((a, g) => a + g.texels, 0), roles = assignRoles(G);
  assert.ok((G[4].texels + G[5].texels) / all > 0.005 && (G[4].texels + G[5].texels) / all < 0.015);
  assert.deepEqual([roles[4]?.role, roles[5]?.role], ["accent", "accent"]);
  assert.equal(roles[4]?.made, false);
  // the colour-wheel palettes keep the Digimon's own red accent
  const p = suggestWhole(G).palettes.find((x) => x.id === "analogous");
  assert.ok(p && p.roles && Math.abs(lchOf(p.roles.accent).h - lchOf(G[4].mean).h) < 15, "own accent kept");
});

test("no accent of its own: the strongest small family carries the accent a palette makes, so every palette shows main, second and accent", () => {
  const G = plain([fam("head", "chromatic", [[150, 140, 96, 120], [120, 112, 76, 90]])]);       // a dull olive trim (chroma under the accent's 0.06)
  const roles = assignRoles(G);
  assert.equal(roles[4]?.role, "accent");
  assert.equal(roles[4]?.made, true);
  for (const p of suggestWhole(G).palettes) {
    const t = p.targets[4];
    assert.ok(t && p.roles, p.id + ": the trim takes the accent");
    assert.ok(deltaE(meanAfter(G[4], t), p.roles.accent) < 0.06, p.id + " accent lands: " + deltaE(meanAfter(G[4], t), p.roles.accent).toFixed(3));
  }
});

test("B090: grey armour with a dark patch and near-black seams keeps the touching contrast in every palette", () => {
  const G = [
    fam("torso", "chromatic", [[70, 90, 150, 2500], [50, 66, 112, 2000]]),                     // 0 blue torso
    fam("arms-left", "neutral", [[168, 166, 172, 900], [136, 134, 140, 800]]),                 // 1 grey armour (main, tint)
    fam("arms-left", "chromatic", [[96, 74, 118, 220], [74, 56, 94, 160]]),                   // 2 dark purple patch (second)
    fam("arms-left", "chromatic", [[238, 236, 190, 120]]),                                    // 3 light yellow trim
    fam("arms-left", "dark", [[30, 30, 34, 300]]),                                            // 4 near-black seams (keep)
  ];
  const sh = (g, k) => G[g].shades[k].slice(0, 3);
  const touches = [
    { a: 1, b: 2, ca: sh(1, 1), cb: sh(2, 0), n: 90 }, { a: 1, b: 3, ca: sh(1, 0), cb: sh(3, 0), n: 60 }, { a: 1, b: 4, ca: sh(1, 1), cb: sh(4, 0), n: 120 },
    { a: 2, b: 4, ca: sh(2, 1), cb: sh(4, 0), n: 50 }, { a: 1, b: 1, ca: sh(1, 0), cb: sh(1, 1), n: 140 }, { a: 2, b: 2, ca: sh(2, 0), cb: sh(2, 1), n: 40 },
  ];
  const s = suggestWhole(G, touches);
  assert.ok(s.palettes.length >= 10, "offered " + s.palettes.length);
  for (const p of s.palettes) assert.ok(p.worstTouch >= TOUCH_WANT, p.id + " keeps " + p.worstTouch.toFixed(3));
});

test("a saturated trim 30..40 degrees from the main skin (a bright green on a yellow head) is the Digimon's own accent, not a shade of the main", () => {
  const G = plain([fam("torso", "chromatic", [[140, 90, 210, 50], [112, 72, 168, 30]])]);
  const main = lchOf(G[0].mean), trim = lchOf(G[4].mean), gap = Math.abs(((trim.h - main.h + 540) % 360) - 180);
  assert.ok(gap >= 30 && gap < 40 && trim.C >= 0.1, "precondition: saturated, 30..40 degrees from the main skin");
  const roles = assignRoles(G);
  assert.equal(roles[4]?.role, "accent");
  assert.equal(roles[4]?.made, false);
});

test("themes read as three colours: second and accent stand well apart from the main hue (Ice, Shadow, Toxic, Water, Wind, Thunder)", () => {
  const ps = suggestWhole(plain([])).palettes;
  const gap = (a, b) => Math.abs(((lchOf(a).h - lchOf(b).h + 540) % 360) - 180);
  for (const id of ["ice", "shadow", "toxic", "water", "wind", "thunder"]) {
    const p = ps.find((x) => x.id === id);
    assert.ok(p && p.roles, id + " offered");
    assert.ok(gap(p.roles.main, p.roles.second) >= 35 && gap(p.roles.main, p.roles.accent) >= 35, id + ": main / second / accent hues apart");
  }
});

test("pass 4: a grey Digimon's colour-wheel schemes tint its armour (own lightness kept) with four different hues", () => {
  const G = [
    fam("torso", "neutral", [[170, 170, 172, 3000], [130, 130, 132, 2000]]),                  // 0 grey armour: the body
    fam("torso", "chromatic", [[60, 80, 170, 900], [44, 60, 130, 600]]),                       // 1 blue: its colour
    fam("arms-left", "neutral", [[160, 160, 162, 1500]]),                                      // 2 grey arm
    fam("torso", "dark", [[24, 24, 28, 300]]),                                                 // 3 near-black: keep
  ];
  const s = suggestWhole(G), L0 = lchOf(meanAfter(G[0], G[0].mean)).L, hues = [];
  for (const id of ["analogous", "complementary", "split", "triadic"]) {
    const p = s.palettes.find((x) => x.id === id);
    assert.ok(p && p.targets[0], id + " offered");
    const a = lchOf(meanAfter(G[0], p.targets[0]));
    // (pass 6: a warm tint stands on its warm floor instead: a yellow metal at the armour lightness is khaki)
    assert.ok(a.C >= 0.04 && (Math.abs(a.L - L0) < 0.06 || (WARM(a) && a.L >= warmFloor(a.h) - 0.01)), id + " armour tinted, lightness kept: " + a.L.toFixed(2) + "/" + a.C.toFixed(3));
    hues.push(a.h);
  }
  for (let i = 0; i < hues.length; i++) for (let j = i + 1; j < hues.length; j++) assert.ok(Math.abs(((hues[i] - hues[j] + 540) % 360) - 180) >= 20, "schemes " + i + "/" + j + " differ");
});

test("pass 4: no palette adds hues of its own: every recoloured colour sits near the main, second or accent hue (or is a metal)", () => {
  const roles = assignRoles(GROUPS);
  for (const p of suggestWhole(GROUPS).palettes) {
    const own = ["main", "second", "accent"].map((k) => lchOf(p.roles[k]).h);
    GROUPS.forEach((g, i) => {
      if (!p.targets[i] || roles[i]?.role === "keep") return;
      const c = lchOf(meanAfter(g, p.targets[i]));
      if (c.C < 0.06) return;
      const gap = Math.min(...own.map((h) => Math.abs(((c.h - h + 540) % 360) - 180)));
      assert.ok(gap <= 50, p.id + " group " + i + " hue " + Math.round(c.h) + " is " + Math.round(gap) + " degrees from every palette colour");
    });
  }
});

test("pass 4: wings in another colour take the second colour; a grey piece's palette is a tinted metal; identical pieces give one card", () => {
  const G = [
    fam("torso", "chromatic", [[200, 170, 60, 3000], [160, 136, 48, 2000]]),                   // 0 yellow body
    fam("wings-left", "chromatic", [[150, 60, 40, 1500], [110, 44, 30, 900]]),                 // 1 red wing, under PIECE_TURN from the body
    fam("piece-1", "neutral", [[180, 180, 184, 900]]),                                         // 2 grey swapped piece
    fam("piece-1", "chromatic", [[60, 120, 200, 300]]),                                        // 3 its blue
    fam("piece-2", "chromatic", [[200, 170, 60, 800]]),                                        // 4 a piece like the body
    fam("piece-3", "chromatic", [[200, 170, 60, 800]]),                                        // 5 the same again
  ];
  const roles = assignRoles(G);
  assert.equal(roles[1]?.role, "second");
  assert.equal(roles[1]?.turn?.mode, "far");
  const s = suggestWhole(G, [], (p) => p), grey = s.palettes.find((x) => x.id === "own-piece-1");
  assert.ok(grey && grey.roles && lchOf(grey.roles.main).C >= 0.04, "From piece-1: a tinted metal main");
  assert.ok(!(s.palettes.some((x) => x.id === "own-piece-2") && s.palettes.some((x) => x.id === "own-piece-3")), "piece-2 and piece-3 give one card");
});

// ---- pass 5 and pass 6 rules (judged on pictures of real fusions; the fixtures below are made-up colours) ----
const WARM = (c) => c.C >= 0.06 && c.h >= 40 && c.h <= 128;
const hueApart = (a, b) => Math.abs(((a - b + 540) % 360) - 180);

test("pass 5: the theme table reads as distinct cards (Water is not Ice, Wind is not Toxic, Thunder is not Holy)", () => {
  const s = suggestWhole(GROUPS), main = (id) => s.palettes.find((p) => p.id === id)?.roles?.main;
  for (const [a, b] of [["water", "ice"], ["wind", "toxic"], ["thunder", "holy"], ["shadow", "ice"]]) {
    const ma = main(a), mb = main(b);
    if (ma && mb) assert.ok(deltaE(ma, mb) >= 0.08, a + " vs " + b + ": " + deltaE(ma, mb).toFixed(3));
  }
});

test("pass 5: the four colour-wheel schemes stand 60 degrees apart when nothing else holds them", () => {
  const G = [fam("torso", "chromatic", [[70, 100, 190, 3000], [52, 76, 150, 2000]]), fam("arms-left", "neutral", [[170, 170, 172, 900]])];
  const s = suggestWhole(G), hues = ["analogous", "complementary", "split", "triadic"].map((id) => s.palettes.find((p) => p.id === id)?.roles?.second);
  assert.ok(hues.every((c) => c), "all four schemes offered");
  const h = hues.map((c) => lchOf(c).h);
  for (let i = 0; i < h.length; i++) for (let j = i + 1; j < h.length; j++) assert.ok(hueApart(h[i], h[j]) >= 59, "schemes " + i + "/" + j + ": " + hueApart(h[i], h[j]).toFixed(0));
});

test("pass 5/6: a big warm colour is never khaki or olive: it stands on its warm floor (yellow needs more light than red) with chroma 0.09 below L 0.8", () => {
  assert.equal(warmFloor(40), 0.6);
  assert.ok(Math.abs(warmFloor(90) - 0.74) < 1e-9 && Math.abs(warmFloor(108) - 0.86) < 1e-9 && Math.abs(warmFloor(125) - 0.74) < 1e-9);
  assert.ok(warmFloor(75) > warmFloor(60) && warmFloor(100) > warmFloor(90) && warmFloor(118) < warmFloor(112));
  // an olive-yellow Digimon (L 0.62, h ~105) with a red arm
  const G = [fam("torso", "chromatic", [[150, 140, 40, 3000], [120, 112, 30, 2000]]), fam("arms-left", "chromatic", [[170, 40, 36, 900]]), fam("torso", "dark", [[24, 24, 28, 200]])];
  // (the colours made from the Digimon; the theme table is designed: its Holy gold 0.68/0.11 reads gold)
  for (const p of suggestWhole(G, [], (x) => x).palettes.filter((x) => x.kind === "scheme")) for (const k of ["main", "second"]) {
    const c = lchOf(p.roles[k]);
    if (!WARM(c)) continue;
    assert.ok(c.L >= warmFloor(c.h) - 0.01, p.id + " " + k + " " + c.L.toFixed(2) + "/" + c.C.toFixed(2) + "/" + c.h.toFixed(0) + " under its warm floor");
    assert.ok(c.L >= 0.8 || c.C >= 0.085, p.id + " " + k + " khaki chroma " + c.C.toFixed(3));
  }
});

test("pass 5/6: no palette leaves a big dark warm colour (brown, olive): dark warm pieces fade to a neutral", () => {
  for (const p of suggestWhole(GROUPS).palettes) GROUPS.forEach((g, i) => {
    if (!p.targets[i] || g.texels < 500) return;
    const c = lchOf(meanAfter(g, p.targets[i]));
    if (c.L < 0.45 && c.h >= 40 && c.h <= 128) assert.ok(c.C <= 0.06, p.id + " group " + i + " dark warm " + c.L.toFixed(2) + "/" + c.C.toFixed(3) + "/" + c.h.toFixed(0));
  });
});

test("pass 6: a theme whose main is the body colour trades places only with a neutral second (Holy on a gold body: cream body; Fire on a red body stays red)", () => {
  const gold = rgbOfLch(0.72, 0.11, 85), red = rgbOfLch(0.48, 0.15, 30);
  const one = (rgb) => [fam("torso", "chromatic", [[...rgb, 3000]]), fam("arms-left", "chromatic", [[60, 90, 180, 900]])];
  const holy = suggestWhole(one(gold)).palettes.find((p) => p.id === "holy"), fire = suggestWhole(one(red)).palettes.find((p) => p.id === "fire");
  assert.ok(holy && lchOf(holy.roles.main).C < 0.06, "Holy on a gold body: cream main");
  assert.ok(fire && lchOf(fire.roles.main).C >= 0.1 && hueApart(lchOf(fire.roles.main).h, 30) < 20, "Fire on a red body keeps its red main");
});

test("pass 6: a neutral theme (Metal) on a grey Digimon is the original look and is not offered", () => {
  const G = [fam("torso", "neutral", [[170, 170, 172, 3000], [130, 130, 132, 2000]]), fam("torso", "chromatic", [[60, 80, 170, 900]]), fam("arms-left", "neutral", [[160, 160, 162, 1500]])];
  assert.ok(!suggestWhole(G).palettes.some((p) => p.id === "metal"));
});

test("pass 6: own cards: the original look is not offered; a grey piece takes a second colour in another hue, or gives no card", () => {
  const body = [fam("torso", "chromatic", [[200, 170, 60, 3000], [160, 136, 48, 2000]]), fam("wings-left", "chromatic", [[150, 60, 40, 1500], [110, 44, 30, 900]])];
  const piece = [fam("piece-1", "neutral", [[180, 180, 184, 900]]), fam("piece-1", "chromatic", [[60, 120, 200, 300]])];
  const s = suggestWhole([...body, ...piece], [], (p) => p);
  assert.ok(!s.palettes.some((p) => p.id === "own-torso"), "From torso = the original look");
  const grey = s.palettes.find((p) => p.id === "own-piece-1");
  assert.ok(grey && hueApart(lchOf(grey.roles.main).h, lchOf(grey.roles.second).h) >= HUE_TONE, "From piece-1: second colour in another hue");
  const blue = [fam("torso", "chromatic", [[60, 110, 200, 3000]]), ...piece];
  assert.ok(!suggestWhole(blue, [], (p) => p).palettes.some((p) => p.id === "own-piece-1"), "a grey piece with only the body hue: no card");
});

test("pass 6: a scheme does not turn its second colour onto a clear colour the Digimon already has", () => {
  // blue body, yellow wings: the complementary of blue would be the wings' own yellow
  const G = [fam("torso", "chromatic", [[60, 90, 200, 3000], [44, 66, 150, 2000]]), fam("wings-left", "chromatic", [[220, 190, 60, 1500]])];
  const own = lchOf([220, 190, 60]).h, s = suggestWhole(G);
  for (const id of ["analogous", "complementary", "split", "triadic"]) {
    const p = s.palettes.find((x) => x.id === id);
    if (p) assert.ok(hueApart(lchOf(p.roles.second).h, own) >= SCHEME_OWN - 1, id + " second " + lchOf(p.roles.second).h.toFixed(0) + " on the own yellow " + own.toFixed(0));
  }
});

test("pass 6: a dark limb with a neutral second colour becomes a metal at its own lightness step; wings take the neutral as it is", () => {
  const G = [fam("torso", "chromatic", [[70, 100, 190, 3000], [52, 76, 150, 2000]]), fam("arms-left", "chromatic", [[90, 24, 24, 1200]]), fam("wings-left", "chromatic", [[90, 24, 24, 1200]])];
  const roles = assignRoles(G), holy = suggestWhole(G).palettes.find((p) => p.id === "holy");
  assert.equal(roles[1]?.turn?.mode, "far");
  assert.ok(holy, "Holy offered");
  const arm = lchOf(meanAfter(G[1], holy.targets[1])), wing = lchOf(meanAfter(G[2], holy.targets[2]));
  assert.ok(wing.L - arm.L >= 0.15, "arm " + arm.L.toFixed(2) + " (metal) below the cream wing " + wing.L.toFixed(2));
});

test("pass 7: a scheme turn exactly SCHEME_APART from an earlier one counts as apart, whatever the last bits of the measured hue (page = tools)", () => {
  // a gold body with red wings: complementary sits at +180, so the 120 turns of split and triadic stand exactly 60 from it. Unrounded, the last bits of the
  // body hue (they differ between Node and the browser) widened one of them in one place and not in the other (Bug Emperor: Split and Triadic swapped)
  // (the pass-6 code widened these five golds in Node: 388 of 1092 golds in a scan; the rounded gaps: none)
  for (const gold of [[150, 128, 30], [150, 138, 41], [150, 146, 30], [171, 139, 41], [180, 146, 42]]) {
    const G = [fam("torso", "chromatic", [[...gold, 5000]]), fam("wings-left", "chromatic", [[127, 33, 16, 2400]])];
    const s = suggestWhole(G, [], (p) => p);
    const body = lchOf(s.palettes.find((p) => p.id === "complementary")?.roles.main ?? [0, 0, 0]).h;
    const hues = ["split", "triadic"].map((id) => s.palettes.find((p) => p.id === id)).map((p) => (p ? lchOf(p.roles.second).h : NaN));
    const turns = hues.map((h) => hueApart(h, body + 120) <= 2 ? 120 : hueApart(h, body - 120) <= 2 ? -120 : NaN).sort((a, b) => a - b);
    assert.deepEqual(turns, [-120, 120], "gold " + gold + ": split / triadic seconds " + hues.map((h) => h.toFixed(1)).join(" / ") + " on a body at " + body.toFixed(2));
  }
});

test("pass 8: one colour family looks the same to the eye (the picture verdicts of pass 6)", () => {
  const c = (L, C, h) => rgbOfLch(L, C, h);
  assert.ok(looksAlike(c(0.69, 0.13, 79), c(0.77, 0.09, 94)), "Guagreymon From torso / From head bodies: the same pale gold");
  assert.ok(looksAlike(c(0.40, 0.07, 197), c(0.49, 0.08, 209)), "Bug Emperor Ice / Split wings: the same teal");
  assert.ok(looksAlike(c(0.74, 0.13, 125), c(0.83, 0.11, 115)), "Bug Emperor Analogous / Wind wings: the same lime");
  assert.ok(!looksAlike(c(0.61, 0.13, 145), c(0.70, 0.10, 165)), "Guadromon Toxic / Wind bodies: green and mint are two colours");
  assert.ok(!looksAlike(c(0.64, 0.06, 215), c(0.64, 0.06, 274)), "Guadromon Complementary / Triadic: two tints 59 degrees apart");
  assert.ok(!looksAlike(c(0.64, 0.06, 215), c(0.63, 0.10, 205)), "a steel-blue tint and a cyan of 1.7 times its chroma");
  assert.ok(looksAlike(c(0.47, 0.01, 286), c(0.47, 0.02, 123)), "two greys of one lightness");
  assert.ok(!looksAlike(c(0.77, 0.06, 254), c(0.48, 0.09, 254)), "one hue, light and dark: two colours");
});

test("pass 8: the eye weighs a family by its piece's share of the surface, not by texels (Bug Emperor: wings 55% of the surface, 12% of the texels)", () => {
  const G = [fam("torso", "chromatic", [[180, 146, 42, 8800]]), fam("wings-left", "chromatic", [[127, 33, 16, 900], [90, 20, 12, 300]])];
  const w = visibleWeights(G, { torso: 0.45, "wings-left": 0.55 });
  assert.ok(Math.abs(w[0] - 0.45) < 1e-9 && Math.abs(w[1] - 0.55) < 1e-9, "weights " + w);
  const t = visibleWeights(G, null), u = visibleWeights(G, { torso: 1 });
  assert.ok(Math.abs(t[1] - 0.12) < 1e-9 && Math.abs(u[1] - 0.12) < 1e-9, "no surface (or not for every piece): texel shares " + t + " / " + u);
});

test("pass 8: copy share = the share of what two looks change that looks the same in both", () => {
  const c = (L, C, h) => rgbOfLch(L, C, h);
  const orig = [c(0.40, 0.13, 33), c(0.67, 0.12, 90), c(0.2, 0.01, 100)], w = [0.5, 0.3, 0.2];
  const lime = [c(0.74, 0.13, 125), c(0.74, 0.12, 90), orig[2]], paleLime = [c(0.83, 0.11, 115), c(0.70, 0.10, 165), orig[2]];
  assert.ok(Math.abs(copyShare(lime, paleLime, orig, w) - 0.5 / 0.8) < 1e-9, "the wings alike, the body changed by one of them: 0.5 of 0.8");
  assert.equal(copyShare(orig, orig, orig, w), 1, "neither changes anything");
  assert.equal(copyShare(lime, [c(0.40, 0.10, 255), orig[1], orig[2]], orig, w), 0, "the only change differs");
});

test("pass 8: no two offered own-colours cards look the same on the surface the eye sees", () => {
  const pieces = [...new Set(GROUPS.map((g) => g.piece))];
  const surfaces = [null, Object.fromEntries(pieces.map((p) => [p, 1 / pieces.length])), Object.fromEntries(pieces.map((p) => [p, p === "torso" ? 0.6 : 0.4 / (pieces.length - 1)]))];
  for (const surface of surfaces) {
    const s = suggestWhole(GROUPS, [], (p) => p, surface), w = visibleWeights(GROUPS, surface), orig = GROUPS.map((g) => g.mean);
    const own = s.palettes.filter((p) => p.id.startsWith("own-")).map((p) => ({ id: p.id, look: GROUPS.map((g, i) => (p.targets[i] ? meanAfter(g, p.targets[i]) : g.mean)) }));
    assert.ok(own.length > 0, "own cards offered");
    for (let a = 0; a < own.length; a++) for (let b = a + 1; b < own.length; b++) {
      const share = copyShare(own[a].look, own[b].look, orig, w);
      assert.ok(share < OWN_COPY, own[a].id + " / " + own[b].id + ": " + share.toFixed(3) + " of their changes look the same");
    }
  }
});
