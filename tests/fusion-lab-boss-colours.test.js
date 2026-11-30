// Make boss / Update boss: colour changes that are on show but not kept become a variation first, so the boss fights in the colours shown.
// The real FusionColour and FusionBossForm run on a tiny made-up page (no disc data). The in-game pixel check is done live (see the report of this change).
import { test } from "node:test";
import assert from "node:assert/strict";

class Fake {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.style = {}; this.dataset = {}; this.classes = new Set(); this._text = ""; this.tabIndex = 0; this.disabled = false; this.hidden = false; this.value = ""; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  set className(c) { this.classes = new Set(String(c).split(" ").filter(Boolean)); }
  get className() { return [...this.classes].join(" "); }
  get classList() { return { toggle: (c, on) => { if (on) this.classes.add(c); else this.classes.delete(c); }, add: (c) => this.classes.add(c), remove: (c) => this.classes.delete(c) }; }
  append(...k) { this.children.push(...k); }
  appendChild(k) { this.children.push(k); return k; }
  setAttribute(a, v) { this.attrs[a] = String(v); }
  removeAttribute(a) { delete this.attrs[a]; }
  addEventListener() {}
  focus() {}
  contains() { return false; }
  all() { return this.children.flatMap((c) => [c, ...c.all()]); }
  querySelectorAll(sel) { const role = /\[role=(\w+)\]/.exec(sel)?.[1]; return this.all().filter((e) => e.attrs.role === role); }
}
globalThis.document = { createElement: (t) => new Fake(t), activeElement: null };
globalThis.window = { requestAnimationFrame: (f) => setTimeout(f, 0), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t) };
const { FusionColour } = await import("../web/fusion-lab-colour.js");
const { FusionBossForm } = await import("../web/fusion-lab-bossform.js");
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
const VAR_OK = { ok: true, id: "m1lab1_gold_boss_colours", slug: "gold_boss_colours", report: { applied: [1, 2], missing: [] }, variations: [] };
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

function setup(shownNow, varReply = VAR_OK) {
  const state = { shown: shownNow, shows: [], posts: [] };
  const said = [];
  const notify = new FusionNotify({ show: (kind, text) => said.push([kind, text]) });
  const root = new Fake("div");
  const viewerObj = { model: {}, ready: true, setSheet: () => true, pick: () => {} };
  const fc = new FusionColour({
    root,
    api: async (path, body) => {
      if (path.startsWith("/api/colour?")) return REPLY;
      if (path === "/api/variations") { state.posts.push(body); return varReply; }
      throw new Error("no live sheet in this test");
    },
    model: () => "m1lab1",
    show: (m) => { state.shown = m; state.shows.push(m); },
    shown: () => state.shown,
    viewer: () => viewerObj,
    swapLabel: () => null,
    theme: () => null,
    notify,
  });
  return { state, root, fc, notify, said };
}
const cards = (root) => root.querySelectorAll("[role=option]");

test("nothing changed: nothing is kept, no variation is made", async () => {
  const { state, fc } = setup("m1lab1");
  await fc.load();
  assert.deepEqual(await fc.keepForBoss("Test fusion"), { kind: "none" });
  assert.deepEqual(state.posts, []);
});

test("a palette on show, not kept: it is saved as a variation named after the fusion and shown", async () => {
  const { state, root, fc } = setup("m1lab1");
  await fc.load();
  cards(root)[0].onclick();
  await tick();
  assert.ok(fc.changedCount() > 0);
  const r = await fc.keepForBoss("Test fusion");
  assert.deepEqual(r, { kind: "kept", id: "m1lab1_gold_boss_colours", name: "Test fusion boss colours" });
  assert.equal(state.posts.length, 1);
  assert.equal(state.posts[0].model, "m1lab1");
  assert.equal(state.posts[0].name, "Test fusion boss colours");
  assert.ok(state.posts[0].changes.length > 0);
  assert.deepEqual(state.shows, ["m1lab1_gold_boss_colours"]);
});

test("a variation already on show is not saved again", async () => {
  const { state, root, fc } = setup("m1lab1");
  await fc.load();
  cards(root)[0].onclick();
  await tick();
  state.shown = "m1lab1_other";
  assert.deepEqual(await fc.keepForBoss("Test fusion"), { kind: "none" });
  assert.deepEqual(state.posts, []);
});

test("the helper refusing the variation is reported, nothing is shown", async () => {
  const { state, root, fc } = setup("m1lab1", { ok: false, error: "disk full" });
  await fc.load();
  cards(root)[0].onclick();
  await tick();
  assert.deepEqual(await fc.keepForBoss("Test fusion"), { kind: "failed", error: "disk full" });
  assert.deepEqual(state.shows, []);
});

// ---- the boss form: the boss is made from the variation, with a plain message
function bossSetup(keep, shown = "m1lab1") {
  const posts = [];
  const said = [];
  const notify = new FusionNotify({ show: (kind, text) => said.push([kind, text]) });
  const root = new Fake("div");
  const BOSS = { ok: true, boss: { modelFolder: "m1lab1_gold_boss_colours", balance: { band: "x", label: "Fair", stage_name: "Stage", ratio: 1, strength: 100, hp_pct: 100, dmg_pct: 10, t_win: 5 } } };
  const form = new FusionBossForm({
    root, badge: new Fake("span"), notify,
    api: async (path, body) => { posts.push([path, body]); return BOSS; },
    current: () => "m1lab1",
    shown: () => shown,
    keepColours: keep,
    refresh: async () => {},
    changed: () => {},
  });
  form.update({ favs: [{ model: "m1lab1", name: "Test fusion", recipe: {} }], bossIds: new Set(), info: {}, stages: [{ id: "s1", name: "Stage" }], themes: [], error: null });
  const stage = root.all().find((e) => e.tag === "select");
  stage.value = "s1"; stage.onchange();
  const make = root.all().find((e) => e.tag === "button" && e.textContent === "Make boss");
  return { posts, said, make };
}

test("Make boss with unkept colours: the boss is made from the new variation and the page says so", async () => {
  const { posts, said, make } = bossSetup(async () => ({ kind: "kept", id: "m1lab1_gold_boss_colours", name: "Test fusion boss colours" }));
  make.onclick();
  await tick();
  const call = posts.find((p) => p[0] === "/api/boss");
  assert.equal(call[1].shown, "m1lab1_gold_boss_colours");
  assert.match(said.at(-1)[1], /not kept yet, so they were saved as the variation 'Test fusion boss colours' first/);
});

test("Make boss with nothing to keep behaves as before (the shown model is sent)", async () => {
  const { posts, make } = bossSetup(async () => ({ kind: "none" }), "m1lab1_red");
  make.onclick();
  await tick();
  assert.equal(posts.find((p) => p[0] === "/api/boss")[1].shown, "m1lab1_red");
});

test("Make boss when the colours cannot be saved: no boss is made, the page says why", async () => {
  const { posts, said, make } = bossSetup(async () => ({ kind: "failed", error: "disk full" }));
  make.onclick();
  await tick();
  assert.equal(posts.find((p) => p[0] === "/api/boss"), undefined);
  assert.match(said.at(-1)[1], /colour changes could not be saved first \(disk full\)/);
});
