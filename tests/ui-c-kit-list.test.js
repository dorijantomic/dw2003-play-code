// Look C kit paged list and cell grid (story 3.8): KP-13 and KP-18 on a fake DOM, no browser.
// Fixtures hold only strings, numbers and positions; nothing here is disc data.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

class Style {
    constructor() { this.setProperty = (n, v) => { this[n] = v; }; this.removeProperty = (n) => { delete this[n]; }; }
    set cssText(v) { if (v === "") for (const k of Object.keys(this)) if (typeof this[k] !== "function") delete this[k]; }
    get cssText() { return ""; }
}
class ClassList {
    constructor() { this.set = new Set(); }
    add(n) { this.set.add(n); }
    remove(n) { this.set.delete(n); }
    toggle(n, on) { if (on) this.set.add(n); else this.set.delete(n); }
    contains(n) { return this.set.has(n); }
}
class El {
    constructor(tag) {
        this.tag = tag; this.children = []; this.parentNode = null; this.style = new Style(); this.dataset = {};
        this.className = ""; this.classList = new ClassList(); this.textContent = ""; this.innerHTML = "";
    }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    replaceChildren(...c) { this.children = []; for (const x of c) this.appendChild(x); }
    getContext() {
        return {
            font: "",
            measureText(t) {
                const m = /(\d+(?:\.\d+)?)px/.exec(this.font);
                return { width: String(t).length * (m ? parseFloat(m[1]) : 10) * 0.6 };
            },
        };
    }
}
const document = { createElement: (tag) => new El(tag) };
globalThis.document = document;

const kit = existsSync(new URL("../web/ui-c/kit-parts.js", import.meta.url))
    ? await import("../web/ui-c/kit-parts.js")
    : await import("../web/ui-c/kit-list.js");
const { fillKP13, fillKP18, iconDp } = kit;
const { slot } = await import("../web/ui-c/kit.js");
const at = (name) => new URL(`../web/ui-c/${name}`, import.meta.url);
const firstOf = (...names) => names.map(at).find((f) => existsSync(f));

const geom = (s = 2, fit = { k: 1, E: 0 }) => ({ s, fit });
const all = (e) => [e, ...e.children.flatMap(all)];
const withKey = (root, key) => all(root).filter((e) => e.dataset.uicKey === key);
const withPart = (root, part) => all(root).filter((e) => e.dataset.uicPart === part);
const texts = (root) => all(root).filter((e) => e.dataset.uicText !== undefined).map((e) => e.dataset.uicText);
const focus = (root) => all(root).filter((e) => e.dataset.uicFocus !== undefined);
const near = (a, b, eps = 0.5) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const page = (n, columns = 2) => ({ rows: 6, columns, cells: Array.from({ length: n }, (_, i) => ({ name: `Item ${i}`, numbers: [String(i)], focus: i === 3 })) });

test("one filler per part in the table", () => {
    const table = kit.KIT_PARTS ?? kit.KIT_LIST_PARTS;
    assert.ok(table, "one part table");
    for (const id of ["KP-13", "KP-18"]) assert.equal(table[id], kit[id === "KP-13" ? "fillKP13" : "fillKP18"], id);
});

test("the pager reads n / m in one element and its chips exist only where the arrow is drawn", () => {
    const on = fillKP13({ rows: 6, cells: [], pager: { page: 2, total: 5, l1: true, r1: true } }, geom());
    assert.ok(texts(on).includes("2 / 5"));
    assert.equal(withKey(on, "pager.text").length, 1);
    assert.equal(withPart(on, "pageChip").length, 2);
    assert.equal(withKey(on, "pager.L1").length, 1);
    assert.equal(withKey(on, "pager.R1").length, 1);
    const off = fillKP13({ rows: 6, cells: [], pager: { page: 2, total: 5, l1: false, r1: true } }, geom());
    assert.equal(withKey(off, "pager.L1").length, 0);
    assert.equal(withKey(off, "pager.R1").length, 1);
    assert.equal(withPart(off, "pageChip").length, 1);
});

test("12 cells with focus on cell 3 count one cursor; a 4-cell last page fills the rest dim and nothing moves", () => {
    const full = fillKP13(page(12), geom());
    assert.equal(focus(full).length, 1);
    assert.equal(focus(full)[0].dataset.uicKey, "cell1.1");
    assert.equal(withPart(full, "cellEmpty").length, 0);
    const last = fillKP13(page(4), geom());
    assert.equal(focus(last).length, 1);
    assert.equal(withPart(last, "cellEmpty").length, 8);
    for (const e of withPart(last, "cellEmpty")) assert.match(e.className, /tone-empty/);
    const a = withKey(full, "cell0.0")[0], b = withKey(last, "cell0.0")[0];
    assert.deepEqual([a.style.left, a.style.top, a.style.width, a.style.height], [b.style.left, b.style.top, b.style.width, b.style.height]);
});

test("an item icon slot's declared native rect equals slot() at two stage sizes", () => {
    const cell = { name: "Item", numbers: ["1"] };
    for (const g of [geom(2, { k: 1, E: 0 }), geom(1.5, { k: 0.75, E: 44.9 })]) {
        const root = fillKP13({ rows: 6, cells: [cell] }, g);
        const marker = all(root).find((e) => e.dataset.uicKind === "icon");
        assert.ok(marker, "one icon slot");
        const want = slot(iconDp(cell, 0, 2), g.fit);
        const got = JSON.parse(marker.dataset.uicNative);
        near(got.x, want.x); near(got.y, want.y); near(got.w, want.w); near(got.h, want.h);
    }
});

test("the strip has seven texts and the money plate is the KP-1 money option", () => {
    const root = fillKP13({
        rows: 6,
        cells: [],
        strip: { name: "Power Charge", labels: ["Equip", "Items"], numbers: ["0", "2"], price: "12", unit: "BIT" },
        money: { amount: "999", unit: "BIT" },
    }, geom());
    const stripTexts = all(root).filter((e) => typeof e.dataset.uicKey === "string" && e.dataset.uicKey.startsWith("strip.") && e.dataset.uicText !== undefined);
    assert.equal(stripTexts.length, 7);
    assert.deepEqual(stripTexts.map((e) => e.dataset.uicText), ["Power Charge", "EQUIP", "ITEMS", "0", "2", "12", "BIT"]);
    const money = all(root).filter((e) => typeof e.className === "string" && e.className.split(" ").includes("kp-money"));
    assert.equal(money.length, 1, "the KP-1 money option");
    assert.equal(money[0].children.filter((e) => typeof e.className === "string" && e.className.includes("kp-money__amount")).length, 1);
});

test("the cell grid builds one element each and only the cursor corners carry the focus mark", () => {
    const root = fillKP18({
        frames: [{ x: 10, y: 10, w: 40, h: 30 }],
        empties: [{ x: 60, y: 10, w: 40, h: 30 }],
        connectors: [{ x: 52, y: 20, w: 8, h: 4 }],
        cursors: [{ rect: { x: 10, y: 50, w: 40, h: 30 }, cell: { x: 12, y: 52, w: 36, h: 26 } }],
    }, geom());
    assert.equal(withPart(root, "gridFrame").length, 2, "the art frame and the cell under the corners");
    assert.equal(withPart(root, "cellEmpty").length, 1);
    assert.equal(withPart(root, "connector").length, 1);
    assert.equal(withPart(root, "selection").length, 1);
    const focused = focus(root);
    assert.equal(focused.length, 1, "the cursor counts once");
    assert.equal(focused[0].dataset.uicPart, "selection");
    assert.equal(withKey(root, "cb0.cell")[0].dataset.uicFocus, undefined);
});

test("the new files add no placement code and no hex, and no backdrop-filter", () => {
    const tsFile = firstOf("kit-list.ts", "kit-parts.ts"), cssFile = firstOf("kit-list.css", "kit.css");
    assert.ok(tsFile && cssFile, "the kit files exist");
    const ts = readFileSync(tsFile, "utf8");
    const css = readFileSync(cssFile, "utf8");
    for (const re of [/applyRel\(/, /(^|[^a-z])dx\(/, /(^|[^a-z])dy\(/]) assert.doesNotMatch(ts, re);
    assert.doesNotMatch(ts, /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}/);
    assert.doesNotMatch(css, /backdrop-filter/);
});
