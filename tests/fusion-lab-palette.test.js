// Fusion Lab: SUGGESTED PALETTES maths (web/fusion-lab-palette.ts). Made-up colour families (no disc data).
import { test } from "node:test";
import assert from "node:assert/strict";
import { CONTRAST_MIN, deltaE, familiesOf, lchOf, oklabOf, rgbOfLch, suggestPalettes } from "../web/fusion-lab-palette.js";
import { makeTransform, relLum } from "../web/fusion-lab-recolour.js";

// a family as the helper sends it: a mean colour and its shades [r, g, b, texels]
const fam = (kind, shades) => {
  const w = shades.reduce((a, s) => a + s[3], 0);
  const mean = [0, 1, 2].map((i) => Math.round(shades.reduce((a, s) => a + s[i] * s[3], 0) / w));
  return { kind, mean, texels: w, shades };
};
// a small made-up fusion: skin, armour blue, red trim, gold, leather, a grey metal, eye white, near-black; the arm repeats the skin and the red
const GROUPS = [
  fam("chromatic", [[210, 150, 110, 400], [170, 115, 80, 600], [120, 80, 55, 300]]),      // 0 skin (torso)
  fam("chromatic", [[60, 90, 170, 500], [40, 62, 120, 800], [24, 36, 76, 300]]),          // 1 blue armour
  fam("chromatic", [[200, 50, 50, 200], [150, 30, 32, 300], [96, 20, 22, 120]]),          // 2 red trim
  fam("chromatic", [[230, 190, 70, 90], [180, 140, 40, 120]]),                            // 3 gold
  fam("chromatic", [[110, 80, 40, 200], [80, 56, 28, 260]]),                              // 4 leather
  fam("neutral", [[170, 172, 176, 150], [120, 122, 128, 260], [80, 82, 88, 140]]),        // 5 grey metal
  fam("neutral", [[248, 248, 248, 60], [236, 236, 238, 40]]),                             // 6 eye white
  fam("dark", [[20, 18, 22, 300], [10, 10, 12, 200]]),                                    // 7 near-black
  fam("chromatic", [[212, 151, 111, 150], [171, 116, 81, 200], [121, 81, 56, 90]]),       // 8 skin on the arm (same colour as 0)
  fam("chromatic", [[202, 52, 51, 60], [151, 31, 33, 90], [97, 21, 23, 40]]),             // 9 red trim on the arm
];
const lumOrder = (cols) => cols.map((c) => relLum(c[0], c[1], c[2]));

test("OKLab: white is L 1, black L 0, and a colour at the same lightness and hue comes back", () => {
  assert.ok(Math.abs(oklabOf([255, 255, 255]).L - 1) < 1e-3);
  assert.ok(Math.abs(oklabOf([0, 0, 0]).L) < 1e-3);
  const c = [200, 60, 90], l = lchOf(c), back = rgbOfLch(l.L, l.C, l.h);
  assert.ok(deltaE(c, back) < 0.004, "round trip " + deltaE(c, back));
  const vivid = rgbOfLch(0.5, 0.4, 140);                                  // too much chroma for sRGB: reduced, still a real colour
  assert.ok(vivid.every((v) => v >= 0 && v <= 255));
});

const s = suggestPalettes(GROUPS);
test("every wheel scheme and theme is offered or listed as skipped, with a reason", () => {
  const ids = [...s.palettes.map((p) => p.id), ...s.skipped.map((p) => p.id)].sort();
  assert.deepEqual(ids, ["analogous", "complementary", "fire", "holy", "ice", "metal", "shadow", "split", "thunder", "toxic", "triadic", "water", "wind"]);
  for (const k of s.skipped) assert.ok(k.reason.length > 5);
  assert.ok(s.palettes.length >= 6, "only " + s.palettes.length + " palettes fit");
  console.log("palettes: " + s.palettes.map((p) => p.id + " " + p.minDelta.toFixed(3)).join(", ") + (s.skipped.length ? "; skipped " + s.skipped.map((k) => k.id).join(", ") : ""));
});

test("shading order kept: in every palette each family keeps the lightness order of its shades", () => {
  let checked = 0;
  for (const p of s.palettes) {
    GROUPS.forEach((g, i) => {
      const t = p.targets[i];
      if (!t) return;
      const cols = g.shades.map((x) => [x[0], x[1], x[2]]);
      const out = makeTransform(g, t)(cols);
      const a = lumOrder(cols), b = lumOrder(out);
      for (let x = 0; x < cols.length; x++) for (let y = 0; y < cols.length; y++) if (a[x] < a[y]) assert.ok(b[x] <= b[y] + 1e-9, p.id + " group " + i + " shade order broken");
      checked++;
    });
  }
  assert.ok(checked > 20);
});

test("contrast: no two families that were apart end up closer than the threshold", () => {
  const fams = familiesOf(GROUPS);
  let worst = Infinity;
  for (const p of s.palettes) {
    const now = (f) => p.targets[f.members[0]] ?? f.mean;
    for (let i = 0; i < fams.length; i++) for (let j = i + 1; j < fams.length; j++) {
      const d = deltaE(now(fams[i]), now(fams[j])), was = deltaE(fams[i].mean, fams[j].mean);
      assert.ok(d >= Math.min(CONTRAST_MIN, 0.8 * was) - 1e-9, p.id + " families " + i + "/" + j + " " + d.toFixed(3));
      worst = Math.min(worst, d);
    }
  }
  console.log("contrast: threshold " + CONTRAST_MIN + " (OKLab), closest pair over all palettes " + worst.toFixed(3));
});

test("untouched groups unchanged: eye white and near-black get no new colour; a colour in two pieces gets one colour", () => {
  for (const p of s.palettes) {
    assert.equal(p.targets[6], null, p.id + " white");
    assert.equal(p.targets[7], null, p.id + " near-black");
    assert.deepEqual(p.targets[0], p.targets[8], p.id + " skin");
    assert.deepEqual(p.targets[2], p.targets[9], p.id + " red");
    assert.ok(p.targets[0] && p.targets[1] && p.targets[2], p.id + " main colours change");
  }
  assert.equal(s.protectedFamilies, 2);
});

test("a palette that cannot keep 20 same-lightness families apart is skipped, not offered", () => {
  const many = [];
  for (let i = 0; i < 20; i++) { const c = rgbOfLch(0.6, 0.12, i * 18); many.push(fam("chromatic", [[c[0], c[1], c[2], 100]])); }
  const r = suggestPalettes(many);
  assert.ok(r.skipped.some((k) => k.id === "metal"), "metal should be skipped");
  for (const p of r.palettes) assert.ok(p.targets.every((t) => t === null || t.length === 3));
  assert.deepEqual(suggestPalettes([fam("neutral", [[250, 250, 250, 10]])]).palettes, []);
});

// ---- touching colours and hue relationships (made-up fusion: a face with eyes in the face's own hue, helmet and wings in one blue, a red cape, ...)
const FACE = fam("chromatic", [[232, 172, 122, 300], [192, 136, 96, 420], [142, 96, 66, 200]]);   // 0
const EYES = { ...fam("chromatic", [[252, 218, 152, 6], [255, 238, 192, 4]]), detail: true };         // 1 small, light, same hue as the face, touches it hard
const HELM = fam("chromatic", [[70, 100, 180, 260], [48, 72, 140, 380], [28, 44, 96, 160]]);         // 2
const WING = fam("chromatic", [[71, 101, 181, 120], [49, 73, 141, 160], [29, 45, 97, 80]]);          // 3 the helmet's blue on another piece
const SWORD = fam("neutral", [[200, 202, 208, 90], [140, 142, 150, 120], [96, 98, 106, 60]]);        // 4
const CAPE = fam("chromatic", [[205, 54, 58, 220], [150, 34, 40, 300], [100, 22, 28, 100]]);         // 5
const GOLD = fam("chromatic", [[236, 196, 74, 60], [186, 146, 44, 80]]);                             // 6
const BOOT = fam("chromatic", [[70, 160, 90, 120], [44, 110, 62, 180], [26, 70, 40, 60]]);           // 7
const G2 = [FACE, EYES, HELM, WING, SWORD, CAPE, GOLD, BOOT];
const sh = (g, k) => g.shades[k].slice(0, 3);
const T2 = [
  [0, 1, 0, 0], [0, 1, 1, 0], [0, 1, 2, 1], [0, 0, 1, 0], [0, 0, 2, 1],          // face: eyes sit on the skin; skin steps
  [0, 2, 0, 1], [0, 2, 1, 2], [2, 2, 0, 1], [2, 2, 1, 2], [2, 3, 0, 0], [2, 3, 1, 1],       // face/helmet, helmet steps, helmet/wings
  [2, 5, 1, 1], [5, 5, 0, 1], [5, 5, 1, 2], [4, 6, 0, 0], [4, 6, 1, 1], [6, 7, 0, 0], [7, 7, 0, 1], [7, 7, 1, 2], [3, 5, 2, 2], [0, 5, 0, 0],
].map(([a, b, ka, kb]) => ({ a, b, ca: sh(G2[a], ka), cb: sh(G2[b], kb), n: 4 }));
const s2 = suggestPalettes(G2, T2);

// the touching-pair ratio of a palette, measured with the real colour change on every shade (independent of the palette code)
function worstTouch(p) {
  const cache = new Map();
  const col = (gi, c) => {
    const t = p.targets[gi];
    if (!t) return c;
    if (!cache.has(gi)) { const cols = G2[gi].shades.map((x) => x.slice(0, 3)); const out = makeTransform(G2[gi], t)(cols); cache.set(gi, new Map(cols.map((c2, k) => [c2.join(), out[k]]))); }
    return cache.get(gi).get(c.join());
  };
  let worst = Infinity;
  for (const t of T2) { const was = deltaE(t.ca, t.cb); if (was > CONTRAST_MIN) worst = Math.min(worst, deltaE(col(t.a, t.ca), col(t.b, t.cb)) / was); }
  return worst;
}
const hueBins = (p) => {
  const free = familiesOf(G2).filter((f) => !f.protectedFamily);
  const bins = new Map();
  let n = 0;
  for (const f of free) { const l = lchOf(p.targets[f.members[0]] ?? f.mean); if (l.C < 0.04) continue; const k = Math.floor(l.h / 30); bins.set(k, (bins.get(k) ?? 0) + 1); n++; }
  return { n, bins, top: Math.max(...bins.values()) / n };
};

test("touching pairs: every offered palette keeps 0.8 of every clear contrast between colours that touch (eye vs face too)", () => {
  assert.ok(s2.palettes.length >= 4, "only " + s2.palettes.length + " palettes offered");
  let worst = Infinity;
  for (const p of s2.palettes) {
    const w = worstTouch(p);
    assert.ok(w >= 0.8 - 1e-9, p.id + " touching pair kept only " + w.toFixed(3));
    assert.ok(p.worstTouch >= 0.8 - 1e-9, p.id + " reports " + p.worstTouch);
    worst = Math.min(worst, w);
  }
  console.log("touching: families " + familiesOf(G2).length + ", offered " + s2.palettes.length + " (" + s2.palettes.map((p) => p.id).join(", ") + "), worst touching-pair ratio " + worst.toFixed(3));
});

test("small detail groups (eyes) keep their own colour in every palette", () => {
  for (const p of s2.palettes) assert.equal(p.targets[1], null, p.id + " eyes");
});

test("hue relationships kept: no palette puts more than half the families in one hue, and different families keep different hues", () => {
  for (const p of s2.palettes) {
    const h = hueBins(p);
    assert.ok(h.top <= 0.5 + 1e-9, p.id + " puts " + Math.round(h.top * 100) + "% of the families in one hue");
    if (p.kind === "theme") assert.ok(h.bins.size >= 2 || p.id === "metal", p.id + " only one hue");
  }
  // complementary turns every family by 180: the hue gaps between families stay
  const comp = s2.palettes.find((p) => p.id === "complementary");
  if (comp && comp.targets[2] && comp.targets[5]) {
    const hd = (a, b) => { const d = Math.abs(lchOf(a).h - lchOf(b).h) % 360; return d > 180 ? 360 - d : d; };
    const was = hd(HELM.mean, CAPE.mean), now = hd(comp.targets[2], comp.targets[5]);
    assert.ok(Math.abs(was - now) < 60, "helmet/cape hue gap " + was.toFixed(0) + " -> " + now.toFixed(0));
  }
  console.log("hue: most crowded 30-degree bin holds " + Math.max(...s2.palettes.map((p) => hueBins(p).top)).toFixed(2) + " of the families");
});

test("shading order kept in the touching fusion too, and one colour for the helmet's blue on both pieces", () => {
  for (const p of s2.palettes) {
    G2.forEach((g, i) => {
      const t = p.targets[i];
      if (!t) return;
      const cols = g.shades.map((x) => [x[0], x[1], x[2]]);
      const a = lumOrder(cols), b = lumOrder(makeTransform(g, t)(cols));
      for (let x = 0; x < cols.length; x++) for (let y = 0; y < cols.length; y++) if (a[x] < a[y]) assert.ok(b[x] <= b[y] + 1e-9, p.id + " group " + i);
    });
    assert.deepEqual(p.targets[2], p.targets[3], p.id + " helmet and wings");
  }
});

test("a palette that would blur a touching pair is adjusted or skipped, never offered", () => {
  // two big families that touch with a strong edge and cannot both move without blurring it: face against a near-same-lightness green
  const a = fam("chromatic", [[200, 80, 80, 400]]), b = fam("chromatic", [[80, 140, 80, 400]]);
  const t = [{ a: 0, b: 1, ca: [200, 80, 80], cb: [80, 140, 80], n: 40 }];
  const r = suggestPalettes([a, b], t);
  for (const p of r.palettes) {
    const out = [0, 1].map((i) => (p.targets[i] ? makeTransform([a, b][i], p.targets[i])([[...[a, b][i].shades[0].slice(0, 3)]])[0] : [a, b][i].shades[0].slice(0, 3)));
    assert.ok(deltaE(out[0], out[1]) >= 0.8 * deltaE(t[0].ca, t[0].cb) - 1e-9, p.id);
  }
});
