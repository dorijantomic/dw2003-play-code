// Look C kit boxes (web/ui-c/kit-boxes.js, story 3.6): KP-9 confirm and quantity box, KP-10 message band and balloon,
// KP-11 place card, KP-12 footer with keycaps. Fake DOM, no browser: the fillers build plain elements the test walks.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

class El {
    constructor(tag) {
        this.tag = tag; this.children = []; this.parentNode = null; this.dataset = {}; this.className = "";
        this.attrs = {}; this.text = ""; this.props = {};
        this.style = {
            setProperty: (k, v) => { this.props[k] = String(v); },
            getPropertyValue: (k) => this.props[k] ?? "",
            removeProperty: (k) => { delete this.props[k]; },
        };
        this.classList = {
            add: (...cs) => { for (const c of cs) if (!this.hasClass(c)) this.className = `${this.className} ${c}`.trim(); },
            remove: (...cs) => { for (const c of cs) this.className = String(this.className).split(/\s+/).filter((x) => x && x !== c).join(" "); },
            contains: (c) => this.hasClass(c),
        };
    }
    hasClass(c) { return String(this.className).split(/\s+/).includes(c); }
    set textContent(v) { this.text = String(v); }
    get textContent() { return this.text; }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    append(...cs) { for (const c of cs) this.appendChild(c); }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return this.attrs[k]; }
}
const document = { createElement: (t) => new El(t) };
globalThis.document = document;

const { kitConfirm, kitMessage, kitPlaceCard, kitFooter, KIT_BOX_PARTS } = await import("../web/ui-c/kit-boxes.js");

const walk = (root, out = []) => {
    for (const c of root.children) { out.push(c); walk(c, out); }
    return out;
};
const byClass = (root, cls) => walk(root).filter((e) => e.hasClass(cls));
const byText = (root) => walk(root).filter((e) => e.dataset.uicText !== undefined);

const rows = (label, focus) => ({ label, focus });
const fakeRow = (seen) => (row) => {
    seen.push(row);
    const e = document.createElement("div");
    e.className = "fake-row";
    if (row.focus) e.dataset.uicFocus = "";
    return e;
};
const fakeKeycap = (seen) => (keycap) => {
    seen.push(keycap);
    const e = document.createElement("div");
    e.className = "fake-keycap";
    return e;
};

test("one filler per part: KP-9 to KP-12, nothing else", () => {
    assert.deepEqual(Object.keys(KIT_BOX_PARTS), ["KP-9", "KP-10", "KP-11", "KP-12"]);
    for (const k of Object.keys(KIT_BOX_PARTS)) assert.equal(typeof KIT_BOX_PARTS[k], "function", k);
});

test("confirm box: the focused row is the KP-2 filler, 24 dp in, the plain row 60 dp in", () => {
    const seen = [];
    const root = kitConfirm({ rows: [rows("Yes", true), rows("No", false)] }, { row: fakeRow(seen) });
    assert.equal(root.dataset.uicPart, "confirm");
    assert.equal(seen.length, 2, "one call per row, the focused row first");
    assert.equal(seen[0].focus, true);
    const holders = byClass(root, "uic-kb-confirm-row");
    assert.equal(holders.length, 2);
    assert.equal(holders[0].style.getPropertyValue("left"), "calc(24 * var(--d))");
    assert.equal(holders[1].style.getPropertyValue("left"), "calc(60 * var(--d))");
    assert.equal(holders[0].children[0].dataset.uicFocus, "", "the focused row keeps the KP-2 focus marker");
    assert.equal(holders[1].children[0].dataset.uicFocus, undefined, "the plain row has no focus marker");
});

test("confirm box: the prompt line is a text element and the live edge is the live token", () => {
    const root = kitConfirm({ rows: [rows("Buy", true)], prompt: "Buy this?", live: true }, { row: fakeRow([]) });
    const prompt = byClass(root, "uic-kb-confirm-prompt")[0];
    assert.equal(prompt.dataset.uicText, "Buy this?");
    assert.equal(root.style.getPropertyValue("--uic-confirm-edge"), "var(--c-focus)");
    const plain = kitConfirm({ rows: [rows("No", true)] }, { row: fakeRow([]) });
    assert.equal(plain.style.getPropertyValue("--uic-confirm-edge"), "var(--c-edge)");
});

test("quantity box: the count is text, the live edge is the live token, both arrows exist", () => {
    const root = kitConfirm({ count: 3, live: true });
    assert.equal(root.dataset.uicPart, "quantity");
    const count = byClass(root, "uic-kb-quantity-count")[0];
    assert.equal(count.dataset.uicText, "3");
    assert.equal(root.style.getPropertyValue("--uic-quantity-edge"), "var(--c-focus)");
    assert.equal(byClass(root, "uic-kb-arrow-up").length, 1);
    assert.equal(byClass(root, "uic-kb-arrow-down").length, 1);
    const plain = kitConfirm({ count: 0, live: false });
    assert.equal(plain.style.getPropertyValue("--uic-quantity-edge"), "var(--c-edge)");
});

test("balloon: body and tail are one element, the name tab is part of it, the more arrow is a native element", () => {
    const root = kitMessage({
        kind: "balloon", body: { x: 0, y: 0, w: 120, h: 40 },
        tail: { side: "bottom", b0: 10, b1: 20, tip: [15, 60] }, name: "Kunemon", text: "Hi", more: true,
    });
    assert.equal(root.dataset.uicPart, "balloon");
    assert.equal(root.classList.contains("uic-kb-tail-bottom"), true);
    assert.equal(byClass(root, "uic-kb-balloon-tail").length, 0, "no separate tail element");
    assert.equal(byClass(root, "uic-kb-balloon").length, 0, "the root is the one silhouette");
    const name = byClass(root, "uic-kb-balloon-name")[0];
    assert.equal(name.children[0].dataset.uicText, "Kunemon");
    const more = byClass(root, "uic-kb-more")[0];
    assert.equal(typeof more.dataset.uicNative, "string");
    assert.equal(more.dataset.uicKind, "icon");
    const band = kitMessage({ kind: "band", rect: { x: 0, y: 0, w: 320, h: 40 }, lines: ["One", "Two"] });
    assert.equal(byClass(band, "uic-kb-band-line").length, 2);
});

test("place card: three bars and the two name lines as text", () => {
    const root = kitPlaceCard({
        bars: [
            { x: 0, y: 0, w: 320, h: 20, tone: "navy" },
            { x: 0, y: 20, w: 120, h: 40, tone: "blue" },
            { x: 120, y: 20, w: 200, h: 4, tone: "cyan" },
        ],
        area: "Asuka City", place: "Central Park",
    });
    assert.equal(root.dataset.uicPart, "place");
    assert.equal(byClass(root, "uic-kb-place-bar").length, 3);
    assert.equal(byClass(root, "uic-kb-tone-navy").length, 1);
    assert.equal(byClass(root, "uic-kb-tone-blue").length, 1);
    assert.equal(byClass(root, "uic-kb-tone-cyan").length, 1);
    const names = byText(root).map((e) => e.dataset.uicText);
    assert.deepEqual(names, ["Asuka City", "Central Park"]);
});

test("footer: two lines give two keycaps (KP-8) and two texts, one line gives one of each", () => {
    const seen = [];
    const root = kitFooter({ lines: [{ keycap: { token: "[triangle]", state: "on" }, text: "OK" }, { keycap: { token: "[circle]", state: "off" }, text: "Back" }] }, { keycap: fakeKeycap(seen) });
    assert.equal(root.dataset.uicPart, "footer");
    assert.equal(seen.length, 2);
    assert.equal(byClass(root, "fake-keycap").length, 2);
    assert.equal(byText(root).length, 2);
    const one = kitFooter({ lines: [{ text: "Only" }] }, { keycap: fakeKeycap([]) });
    assert.equal(byClass(one, "fake-keycap").length, 0);
    assert.equal(byText(one).length, 1);
});

test("text floor: every text carries data-uic-min-px at MIN_TEXT_PX and a fits marker", () => {
    const built = [
        kitConfirm({ rows: [rows("Yes", true)], prompt: "Sure?" }, { row: fakeRow([]) }),
        kitConfirm({ count: 3, live: true, prompt: "How many?" }),
        kitMessage({ kind: "balloon", body: { x: 0, y: 0, w: 100, h: 40 }, name: "N", text: "T" }),
        kitMessage({ kind: "band", rect: { x: 0, y: 0, w: 320, h: 40 }, lines: ["L"] }),
        kitPlaceCard({ bars: [], area: "A", place: "P" }),
        kitFooter({ lines: [{ keycap: { token: "[cross]", state: "off" }, text: "T" }] }, { keycap: fakeKeycap([]) }),
    ];
    const texts = built.flatMap((root) => byText(root));
    assert.ok(texts.length >= 8, `${texts.length} text elements`);
    for (const t of texts) {
        assert.equal(t.dataset.uicMinPx, "8", t.dataset.uicText);
        assert.equal(t.dataset.uicFits, "1", t.dataset.uicText);
    }
});

test("css rules: no hex, no backdrop-filter, every length is calc(N * var(--d))", () => {
    const css = readFileSync(new URL("../web/ui-c/kit-boxes.css", import.meta.url), "utf8");
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, "no hex colour");
    assert.doesNotMatch(css, /backdrop-filter/, "no backdrop-filter");
    const calcCount = [...css.matchAll(/calc\(/g)].length;
    assert.ok(calcCount > 0, "the file uses design-px lengths");
    const good = [...css.matchAll(/calc\((-?\d+) \* var\(--d\)\)/g)];
    assert.equal(good.length, calcCount, "every calc is calc(N * var(--d))");
    assert.doesNotMatch(css, /\d+px\b/, "no raw px length");
});
