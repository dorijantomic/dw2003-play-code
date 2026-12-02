// window.__uiC.layout(): the smallest text size, below-floor ids, overlapping text pairs, art slots off their snapped rect, cut text
// and the focus count. Fake DOM, no browser: the querySelectorAll gives real elements whose boxes and font sizes the test sets.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

class El {
    constructor(tag) {
        this.tag = tag; this.children = []; this.parentNode = null; this.style = { setProperty() {} };
        this.dataset = {}; this.className = ""; this.id = ""; this.box = null; this.computed = null;
        this.width = 300; this.height = 150; this.clientLeft = 0; this.clientTop = 0; this.clientWidth = 640; this.clientHeight = 480;
        this.classList = { contains: () => false };
    }
    get isConnected() { let e = this; while (e.parentNode) e = e.parentNode; return e === doc.body; }
    append(...c) { c.forEach((x) => this.appendChild(x)); }
    appendChild(c) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; this.children.push(c); return c; }
    insertBefore(c, ref) { c.parentNode?.children.splice(c.parentNode.children.indexOf(c), 1); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
    remove() { if (this.parentNode) { this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; } }
    getBoundingClientRect() {
        const r = this.box ?? { left: 0, top: 0, width: this.rw ?? 640, height: this.rh ?? 480 };
        return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height, toJSON() { return this; } };
    }
    getContext() { return { setTransform() {}, clearRect() {}, getTransform: () => ({ a: 2, d: 2, e: 0, f: 0 }) }; }
    querySelectorAll(sel) {
        const out = [];
        const matches = (e) => {
            if (sel === "[data-uic-text]") return e.dataset.uicText !== undefined;
            if (sel === "[data-uic-native]") return e.dataset.uicNative !== undefined;
            if (sel === "[data-uic-focus]") return e.dataset.uicFocus !== undefined;
            if (sel === "[data-uic-fits='0']") return e.dataset.uicFits === "0";
            return false;
        };
        const walk = (e) => { for (const c of e.children) { if (matches(c)) out.push(c); walk(c); } };
        walk(this);
        return out;
    }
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
globalThis.getComputedStyle = (el) => ({ ...css, ...(el.computed ?? {}), ...(sibCss.get(el) ?? {}), getPropertyValue: (n) => (n === "--uic-ok" ? css.ok : "") });
globalThis.requestAnimationFrame = () => 1;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "TestChrome/1" }, configurable: true });

let skew = 0; const realNow = performance.now.bind(performance); performance.now = () => realNow() + skew;   // jump the clock instead of waiting
const warns = [];
console.warn = (...a) => warns.push(a.join(" "));

const uiC = await import("../web/ui-c/index.js");
await new Promise((r) => setTimeout(r, 20));    // fonts promise

const canvas = new El("canvas"); canvas.width = 640; canvas.height = 480; canvas.parentNode = body;
const ctx = { canvas, getTransform: () => ({ a: 2, d: 2, e: 0, f: 0 }) };
const drew = uiC.scope("layout", ctx, { enable: true, compose: () => [] }, () => {});
assert.equal(drew, true, "the geo scope draws so lastPl / lastGeo are set");
const root = () => stage.children.find((c) => c.id === "ui-c-root");
const clearRoot = () => { const r = root(); if (r) r.children.splice(0).forEach((c) => { c.parentNode = null; }); };

const rect = (left, top, width, height) => ({ left, top, width, height });
const textEl = (text, fontSize, box) => {
    const e = new El("div"); e.dataset.uicText = text; e.computed = { fontSize: `${fontSize}px` }; e.box = box; return e;
};
const slotEl = (key, native, box) => {
    const e = new El("div"); e.dataset.uicKey = key; e.dataset.uicKind = "icon"; e.dataset.uicNative = JSON.stringify(native); e.box = box; return e;
};
const add = (...els) => { const r = root(); for (const e of els) r.appendChild(e); return r; };

test("no document: window.__uiC is not defined, as before", () => {
    const indexPath = fileURLToPath(new URL("../web/ui-c/index.js", import.meta.url));
    const script = `globalThis.window = {}; await import(${JSON.stringify(pathToFileURL(indexPath).href)}); if (window.__uiC !== undefined) { console.error("window.__uiC was defined without a document"); process.exit(3); }`;
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8", stdio: "pipe" });
});

test("the old names are unchanged and layout is the twelfth", () => {
    const old = ["check", "coverage", "setEnabled", "enabled", "ready", "off", "texts", "overflow", "layers", "dump", "cost"];
    const keys = Object.keys(window.__uiC);
    for (const n of old) assert.equal(typeof window.__uiC[n], "function", `${n} is a function`);
    assert.equal(typeof window.__uiC.layout, "function", "layout is a function");
    assert.equal(keys.length, 12, "eleven old names plus layout");
});

test("smallest text: minTextPx is the minimum and a run under 8 px is below the floor", () => {
    clearRoot();
    add(textEl("twelve", 12, rect(0, 0, 60, 20)), textEl("nine", 9, rect(0, 40, 40, 20)), textEl("tiny", 7, rect(0, 80, 30, 20)));
    const id = root().children[2]; id.id = "tiny";
    const r = window.__uiC.layout();
    assert.equal(r.minTextPx, 7);
    assert.deepEqual(r.belowFloor, ["tiny"]);
});

test("overlaps: intersecting boxes are one pair by data-uic-text, a box touching none is not listed", () => {
    clearRoot();
    add(textEl("A", 12, rect(0, 0, 100, 20)), textEl("B", 12, rect(50, 0, 100, 20)), textEl("C", 12, rect(300, 100, 50, 10)));
    const r = window.__uiC.layout();
    assert.deepEqual(r.overlaps, [{ a: "A", b: "B" }]);
});

test("art slots: a [data-uic-native] icon 1 px off its snapped rect is listed, an exact one is not", () => {
    clearRoot();
    const native = { x: 0, y: 0, w: 10, h: 10 };
    add(slotEl("exact", native, rect(0, 0, 20, 20)), slotEl("off", native, rect(1, 0, 20, 20)));
    const r = window.__uiC.layout();
    assert.equal(r.slots.length, 1);
    assert.equal(r.slots[0].key, "off");
    assert.equal(r.slots[0].kind, "icon");
    assert.equal(r.slots[0].err, 1);
});

test("cut: a text box 3 px past the right edge of the root is listed, one inside it is not", () => {
    clearRoot();
    add(textEl("inside", 12, rect(10, 10, 100, 20)), textEl("past", 12, rect(600, 10, 43, 20)));
    const r = window.__uiC.layout();
    assert.deepEqual(r.cut, ["past"]);
});

test("focus: the count is the number of [data-uic-focus] elements", () => {
    clearRoot();
    const a = new El("div"), b = new El("div");
    a.dataset.uicFocus = "1"; b.dataset.uicFocus = "1";
    add(a, b);
    assert.equal(window.__uiC.layout().focus, 2);
    clearRoot();
    assert.equal(window.__uiC.layout().focus, 0);
});
