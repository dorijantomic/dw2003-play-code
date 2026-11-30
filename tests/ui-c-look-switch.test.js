// The Authentic / HD Remaster setting is the look C switch (web/ui-c/index.ts setLook): Authentic = the old pixel menus only and no DOM
// layer ever; HD Remaster = look C. Fake DOM, no browser.
import test from "node:test";
import assert from "node:assert/strict";

class El {
    constructor(tag) { this.tag = tag; this.children = []; this.parentNode = null; this.style = { setProperty() {} }; this.dataset = {}; this.className = ""; this.width = 300; this.height = 150; this.clientLeft = 0; this.clientTop = 0; this.clientWidth = 640; this.clientHeight = 480; this.classList = { contains: () => false }; }
    get isConnected() { let e = this; while (e.parentNode) e = e.parentNode; return e === doc.body; }
    append(...c) { c.forEach((x) => this.appendChild(x)); }
    appendChild(c) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
    remove() { if (this.parentNode) { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; } }
    getBoundingClientRect() { return { left: 0, top: 0, width: this.rw ?? 640, height: this.rh ?? 480, toJSON() { return this; } }; }
    getContext() { return { setTransform() {}, clearRect() {}, getTransform: () => ({ a: 2, d: 2, e: 0, f: 0 }) }; }
    querySelectorAll() { return []; }
}
const body = new El("body");
const stage = new El("div"); stage.id = "stage"; body.appendChild(stage);
const doc = {
    body, documentElement: { classList: { contains: () => false } }, styleSheets: [],
    fonts: { load: async () => [{}] }, fullscreenElement: null,
    getElementById: (id) => (id === "stage" ? stage : null),
    createElement: (t) => new El(t),
};
// what the browser would report for #ui-c-root; each test flips a knob
const css = { display: "block", visibility: "visible", opacity: "1", position: "absolute", zIndex: "12", ok: "1" };
globalThis.document = doc;
globalThis.window = globalThis;
const sibCss = new Map();   // element -> css overrides for a sibling of the root
globalThis.getComputedStyle = (el) => ({ ...css, ...(sibCss.get(el) ?? {}), getPropertyValue: (n) => (n === "--uic-ok" ? css.ok : "") });
globalThis.requestAnimationFrame = () => 1;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "TestChrome/1" }, configurable: true });

let skew = 0; const realNow = performance.now.bind(performance); performance.now = () => realNow() + skew;   // jump the clock instead of waiting
const warns = [];
console.warn = (...a) => warns.push(a.join(" "));

const uiC = await import("../web/ui-c/index.js");
await new Promise((r) => setTimeout(r, 20));    // fonts promise

const canvas = new El("canvas"); canvas.width = 640; canvas.height = 480; canvas.parentNode = body;
const ctx = { canvas, getTransform: () => ({ a: 2, d: 2, e: 0, f: 0 }) };
const run = (key) => { let painted = 0; const drew = uiC.scope(key, ctx, { enable: true, compose: () => [] }, () => { painted++; }); return { drew, painted }; };

test("HD Remaster: look C draws the screen", () => {
    uiC.setLook(true);
    const r = run("hd1");
    assert.equal(r.drew, true);
    assert.equal(uiC.lookOn(), true);
    assert.ok(window.__uiC.layers().includes("hd1"));
});

test("Authentic: look C is off, the screen is drawn as pixels once and no DOM layer exists", () => {
    uiC.setLook(false);
    const r = run("au1");
    assert.equal(r.drew, false);
    assert.equal(r.painted, 1, "the old pixels are drawn");
    assert.equal(uiC.lookOn(), false);
    assert.equal(uiC.available(), false);
    assert.deepEqual(window.__uiC.layers(), [], "the layer of the HD run was taken away too");
});

test("the dev hook (ui-lab look C pane) can turn look C on over the Authentic setting, and off again", () => {
    uiC.setLook(false);
    window.__uiC.setEnabled(true);
    assert.equal(run("lab1").drew, true);
    window.__uiC.setEnabled(false);
    assert.equal(run("lab2").drew, false);
});
