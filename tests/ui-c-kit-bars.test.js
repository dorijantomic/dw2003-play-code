// Look C kit bars, dials, crests and keycaps (web/ui-c/kit-bars-dials-crests-keycaps.js, story 3.5): KP-5 to KP-8 and the one
// number test. Fake DOM, no browser: one filler per part, variants are options, ratios are computed in the kit and every state is
// a class of the one keycap filler.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

class El {
    constructor(tag) {
        this.tag = tag; this.children = []; this.parentNode = null; this.dataset = {}; this.className = ""; this._text = "";
        this.style = { values: {}, setProperty(k, v) { this.values[k] = String(v); }, removeProperty(k) { delete this.values[k]; } };
    }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    replaceChildren(...c) { this.children.splice(0).forEach((x) => { x.parentNode = null; }); c.forEach((x) => this.appendChild(x)); }
    set textContent(v) { this._text = String(v); }
    get textContent() { return this._text; }
}
globalThis.document = { createElement: (t) => new El(t) };

const { kitBar, kitDial, kitCrest, kitKeycap, elementToken, keyGlyph, KIT_PARTS } =
    await import("../web/ui-c/kit-parts.js");
const { isNum } = await import("../web/ui-c/kit-number.js");
const all = (e) => [e, ...e.children.flatMap((c) => all(c))];
const hasClass = (e, cls) => String(e.className).split(/\s+/).includes(cls);
const find = (e, cls) => all(e).find((c) => hasClass(c, cls));
const texts = (e) => all(e).filter((c) => c.dataset.uicText !== undefined).map((c) => c.dataset.uicText);

test("one filler per part: KP-5 to KP-8 are four distinct functions in the part table", () => {
    const keys = ["KP-5", "KP-6", "KP-7", "KP-8"];
    for (const key of keys) assert.equal(typeof KIT_PARTS[key], "function", key);
    const fns = keys.map((key) => KIT_PARTS[key]);
    assert.equal(new Set(fns).size, 4);
    assert.deepEqual(fns, [kitBar, kitDial, kitCrest, kitKeycap]);
});

test("bar from numbers: HP 43 of 86 is 0.5 and a long bar has 10 notch elements; the model stores no ratio", () => {
    const model = { value: 43, max: 86, rect: { x: 10, y: 20, w: 300, h: 12 } };
    const el = kitBar(model, { tone: "hp", segments: 10 });
    assert.equal(el.dataset.uicRatio, "0.5");
    assert.equal(Number(el.dataset.uicRatio), 0.5);
    assert.equal(all(el).filter((c) => hasClass(c, "kp-bar__notch")).length, 10);
    assert.ok(find(el, "kp-bar__track"));
    assert.ok(find(el, "kp-bar__fill"));
    assert.equal(find(el, "kp-bar__fill").style.values["--kp-fill"], "50%");
    assert.equal("ratio" in model, false, "the ratio is computed by the kit, never stored in the model");
    assert.equal(el.style.values.width, "calc(300 * var(--d))");
});

test("bar variants are options: MP and stat paints, a slanted stat bar and a right-to-left enemy fill", () => {
    const mp = kitBar({ value: 1, max: 4 }, { tone: "mp" });
    const stat = kitBar({ value: 1, max: 2 }, { tone: "stat", slant: 6 });
    const rtl = kitBar({ value: 1, max: 2 }, { dir: "rtl" });
    assert.ok(hasClass(mp, "kp-bar--mp"));
    assert.ok(hasClass(stat, "kp-bar--stat"));
    assert.ok(hasClass(stat, "kp-bar--slanted"));
    assert.equal(stat.style.values["--kp-slant"], "6");
    assert.ok(hasClass(rtl, "kp-bar--rtl"));
    assert.equal(new Set([mp, stat, rtl].map((e) => e.className)).size, 3);
});

test("dial: the outer arc carries the HP ratio, the inner arc the MP ratio, both computed by the kit", () => {
    const rect = { x: 4, y: 8, w: 40, h: 40 };
    const el = kitDial({ hp: 43, maxHp: 86, mp: 19, maxMp: 38, rect }, { size: "card" });
    const hp = find(el, "kp-dial__arc--hp"), mp = find(el, "kp-dial__arc--mp");
    assert.equal(hp.dataset.uicArc, "hp");
    assert.equal(hp.dataset.uicRatio, "0.5");
    assert.equal(mp.dataset.uicArc, "mp");
    assert.equal(mp.dataset.uicRatio, "0.5");
    assert.equal(el.dataset.uicHp, "0.5");
    assert.equal(el.dataset.uicMp, "0.5");
    assert.equal(el.dataset.uicKind, "icon", "check() measures the ring like an art slot");
    assert.deepEqual(JSON.parse(el.dataset.uicNative), rect);
    assert.ok(hasClass(el, "kp-dial--card"));
});

test("dial options: the parts ring, the big battle dial and the DV arc are options of the one filler", () => {
    const model = { hp: 1, maxHp: 2, mp: 1, maxMp: 4 };
    const parts = kitDial(model, { size: "parts" });
    const battle = kitDial(model, { size: "dial", dv: 0.5 });
    assert.ok(hasClass(parts, "kp-dial--parts"));
    assert.ok(hasClass(battle, "kp-dial--dial"));
    assert.equal(find(battle, "kp-dial__arc--dv").dataset.uicRatio, "0.5");
    assert.equal(find(parts, "kp-dial__arc--dv"), undefined);
});

test("one number test: the comma form wins; words, blanks and dashes are not numbers", () => {
    assert.equal(isNum("123"), true);
    assert.equal(isNum("1,234"), true);
    assert.equal(isNum(" 1,234 "), true);
    assert.equal(isNum("12 BIT"), false);
    assert.equal(isNum(""), false);
    assert.equal(isNum("--"), false);
    assert.equal(isNum(undefined), false);
    const src = readFileSync(new URL("../web/ui-c/kit-number.ts", import.meta.url), "utf8");
    assert.equal([...src.matchAll(/export const isNum\b/g)].length, 1, "the kit holds exactly one number test");
});

test("crest: element, label and value are options of the one filler; the badge carries the element token", () => {
    const el = kitCrest({ element: "fire", label: "FIRE", value: "85", rect: { x: 1, y: 2, w: 170, h: 34 } });
    assert.equal(el.dataset.uicElement, "fire");
    assert.equal(el.style.values["--kp-el"], "var(--c-el-fire)");
    assert.equal(elementToken("water"), "var(--c-el-water)");
    assert.ok(find(el, "kp-crest__edge"));
    assert.ok(find(el, "kp-crest__body"));
    assert.ok(find(el, "kp-crest__gem"));
    assert.ok(texts(el).includes("FIRE"));
    assert.ok(texts(el).includes("85"));
    for (const label of all(el).filter((c) => c.dataset.uicText !== undefined)) assert.equal(label.dataset.uicFits, "1");
    const bare = kitCrest({ element: "dark" });
    assert.deepEqual(texts(bare), []);
});

test("keycap states: on, off and empty are distinct classes; on is lit, not focused", () => {
    const on = kitKeycap({ token: "A", state: "on" });
    const off = kitKeycap({ token: "A", state: "off" });
    const empty = kitKeycap({ token: "A", state: "empty" });
    for (const s of ["on", "off", "empty"]) assert.ok(hasClass([on, off, empty][["on", "off", "empty"].indexOf(s)], `kp-key--${s}`));
    assert.equal(new Set([on.className, off.className, empty.className]).size, 3);
    assert.equal(on.dataset.uicFocus, undefined, "state on is lit, not focused");
    assert.equal(off.dataset.uicFocus, undefined);
    assert.equal(empty.dataset.uicFocus, undefined);
    assert.deepEqual(texts(empty), []);
    assert.deepEqual(texts(on), ["A"]);
    const cursor = kitKeycap({ token: "B", state: "on", focus: true });
    assert.equal(cursor.dataset.uicFocus, "cursor", "the name-entry cursor key goes through the one focus function");
});

test("keycap width and tokens: a letter, a word and a pad hint are options; a pad token becomes its glyph", () => {
    const letter = kitKeycap({ token: "A", state: "off", width: "letter" });
    const word = kitKeycap({ text: "OK", state: "off", width: "word" });
    const pad = kitKeycap({ token: "[triangle]", state: "off", width: "pad" });
    assert.ok(hasClass(letter, "kp-key--letter"));
    assert.ok(hasClass(word, "kp-key--word"));
    assert.ok(hasClass(pad, "kp-key--pad"));
    assert.deepEqual(texts(word), ["OK"]);
    assert.deepEqual(texts(pad), ["\u25B3"]);
    assert.equal(keyGlyph("[circle]"), "\u25CB");
    assert.equal(keyGlyph("Q"), "Q");
});

test("the new files hold no hex colour, no backdrop-filter and no placement calls", () => {
    const ts = readFileSync(new URL("../web/ui-c/kit-parts.ts", import.meta.url), "utf8");
    const css = readFileSync(new URL("../web/ui-c/kit.css", import.meta.url), "utf8");
    for (const raw of [ts, css]) {
        const s = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
        assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b/, "no hex colour");
        assert.doesNotMatch(s, /backdrop-filter/, "no backdrop-filter");
    }
    assert.doesNotMatch(ts, /applyRel\(|\bdx\(|\bdy\(/, "placement code lives in geometry.ts / base.ts / kit.ts only");
});

test("when kit-parts.ts exists it imports the one number test and defines none of its own", () => {
    const parts = new URL("../web/ui-c/kit-parts.ts", import.meta.url);
    if (!existsSync(parts)) return;
    const s = readFileSync(parts, "utf8");
    assert.doesNotMatch(s, /const isNum\b/);
    assert.match(s, /kit-number/);
});
