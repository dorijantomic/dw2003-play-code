// B087: clicking a suggested palette must recolour the 3D model on screen, also while a saved variation is on show.
// The real FusionColour class runs on a tiny made-up page (no disc data): a click on a suggestion card must end in the colour
// sheet of the model itself being fetched and written into the 3D window, the same as a hand-picked colour.
import { test } from "node:test";
import assert from "node:assert/strict";

class Fake {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.style = {}; this.classes = new Set(); this._text = ""; this.tabIndex = 0; this.disabled = false; this.hidden = false; this.value = ""; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set className(c) { this.classes = new Set(String(c).split(" ").filter(Boolean)); }
  get className() { return [...this.classes].join(" "); }
  get classList() { return { toggle: (c, on) => { if (on) this.classes.add(c); else this.classes.delete(c); }, add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c) }; }
  append(...k) { this.children.push(...k); }
  appendChild(k) { this.children.push(k); return k; }
  setAttribute(a, v) { this.attrs[a] = String(v); }
  addEventListener() {}
  focus() {}
  contains() { return false; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) { const role = /\[role=(\w+)\]/.exec(sel)?.[1]; return this.all().filter((e) => e.attrs.role === role); }
}
globalThis.document = { createElement: (t) => new Fake(t), activeElement: null };
globalThis.window = { requestAnimationFrame: (f) => setTimeout(f, 0), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) };
const { FusionColour, hex } = await import("../web/fusion-lab-colour.js");
const { FusionNotify } = await import("../web/fusion-lab-notify.js");

const fam = (id, name, kind, shades) => {
  const w = shades.reduce((a, s) => a + s[3], 0);
  const mean = [0, 1, 2].map((i) => Math.round(shades.reduce((a, s) => a + s[i] * s[3], 0) / w));
  return { id, name, kind, mean, texels: w, shades, detail: false };
};
const GROUPS = [
  fam(0, "skin", "chromatic", [[210, 150, 110, 400], [170, 115, 80, 600], [120, 80, 55, 300]]),
  fam(1, "blue", "chromatic", [[60, 90, 170, 500], [40, 62, 120, 800], [24, 36, 76, 300]]),
  fam(2, "red", "chromatic", [[200, 50, 50, 200], [150, 30, 32, 300], [96, 20, 22, 120]]),
  fam(3, "gold", "chromatic", [[230, 190, 70, 90], [180, 140, 40, 120]]),
];
const REPLY = { model: "m1lab1", sheet: 256, colours: 4, variations: [], pieces: { torso: { texels: 2000, shared: 0, groups: GROUPS, touch: [] } } };

function setup(shownNow) {
  const state = { shown: shownNow, shows: [], apiCalls: [], sheets: 0 };
  const said = [];
  const notify = new FusionNotify({ show: (kind, text) => said.push([kind, text]) });
  const root = new Fake("div");
  const viewerObj = { model: {}, ready: true, setSheet: () => { state.sheets++; return true; }, pick: () => {} };
  const fc = new FusionColour({
    root,
    api: async (path) => { state.apiCalls.push(path); if (path.startsWith("/api/colour?")) return REPLY; throw new Error("no live sheet in this test"); },
    model: () => "m1lab1",
    show: (m) => { state.shows.push(m); state.shown = m; },
    shown: () => state.shown,
    viewer: () => viewerObj,
    swapLabel: () => null,
    theme: () => null,
    notify,
  });
  return { state, root, fc, notify, said };
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const cards = (root) => root.querySelectorAll("[role=option]");

test("a suggestion click while the model itself is on show goes to the live colour at once", async () => {
  const { state, root, fc } = setup("m1lab1");
  await fc.load();
  assert.ok(cards(root).length > 0, "palettes offered");
  cards(root)[0].onclick();
  await tick();
  assert.deepEqual(state.shows, [], "the model is already on show: no reload");
  assert.ok(state.apiCalls.some((p) => p.startsWith("/api/colourlive?model=m1lab1")), "the live colour sheet was asked for");
});

test("a suggestion click while a saved variation is on show shows the model itself, and the colours go on when it has loaded", async () => {
  const { state, root, fc } = setup("m1lab1_complementary");
  await fc.load();
  cards(root)[1].onclick();
  await tick();
  assert.deepEqual(state.shows, ["m1lab1"], "the variation gives way to the model itself");
  assert.equal(state.sheets, 0, "nothing is written into the 3D window before it has loaded");
  fc.viewerLoaded();                                                // the 3D window finished loading the model
  await tick();
  assert.ok(state.apiCalls.some((p) => p.startsWith("/api/colourlive?model=m1lab1")), "now the live colours are put on it");
});

test("opening a saved variation by itself (a load of the 3D window, no colour change) is never switched back", async () => {
  const { state, root, fc } = setup("m1lab1");
  await fc.load();
  state.shown = "m1lab1_complementary";
  fc.viewerLoaded();
  await tick();
  assert.deepEqual(state.shows, []);
  assert.equal(root.querySelectorAll("[role=option]").length > 0, true);
});

test("the swatches hold the palette that was clicked", async () => {
  const { root, fc } = setup("m1lab1");
  await fc.load();
  const picks = root.all().filter((e) => e.tag === "input" && e.type === "color");
  const before = picks.map((p) => p.value);
  cards(root)[0].onclick();
  assert.notDeepEqual(picks.map((p) => p.value), before);
  assert.ok(picks.every((p) => /^#[0-9a-f]{6}$/.test(p.value)) && hex([1, 2, 3]) === "#010203");
});
