// Look C kit cards (web/ui-c/kit-cards.js, story 3.7): KP-14 partner card, KP-15 sheet, KP-16 watermark word and KP-17 backdrop.
// Fake DOM, no browser: one filler per part, variants are options, the dial ratios are computed in the kit and one cursor counts once.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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

const { fillPartnerCard, fillSheet, fillWatermark, fillBackdrop, KIT_CARD_FILLERS } = await import("../web/ui-c/kit-cards.js");
const root = () => new El("div");
const all = (e) => [e, ...e.children.flatMap((c) => all(c))];
const texts = (e) => all(e).filter((c) => c.dataset.uicText !== undefined).map((c) => c.dataset.uicText);
const hasClass = (e, cls) => String(e.className).split(/\s+/).includes(cls);
const find = (e, cls) => all(e).find((c) => hasClass(c, cls));

const card = () => ({ slot: 0, name: "Agumon", lv: "5", hp: "43 / 86", mp: "19 / 38", state: "on", portrait: { x: 4, y: 18, w: 24, h: 24 } });
const sheet = () => ({
    exp: { label: "EXP", number: "120" },
    tp: { label: "TP", number: "34" },
    stats: Array.from({ length: 6 }, (_, i) => ({ number: String(10 + i), chip: `S${i}` })),
    resist: Array.from({ length: 7 }, (_, i) => ({ number: String(20 + i), chip: `R${i}`, cap: ["fire", "water", "ice", "wind", "thunder", "machine", "dark"][i] })),
    panels: [{ title: "Digivolve", rows: ["Agumon", "Greymon"], focus: false }],
    form: { sheet: "Agumon", list: "" },
});

test("one filler per part: KP-14 to KP-17 are four distinct functions in the part table", () => {
    assert.deepEqual(Object.keys(KIT_CARD_FILLERS), ["KP-14", "KP-15", "KP-16", "KP-17"]);
    const fns = Object.values(KIT_CARD_FILLERS);
    assert.equal(new Set(fns).size, 4);
    for (const fn of fns) assert.equal(typeof fn, "function");
});

test("partner card from numbers: HP and MP dials are 0.5 computed by the kit, the strings are text elements, the card is the one cursor", () => {
    const el = root();
    fillPartnerCard(el, card(), { state: "on" });
    assert.equal(Number(find(el, "uic-card-ring").dataset.uicHp), 0.5);
    assert.equal(Number(find(el, "uic-card-ring").dataset.uicMp), 0.5);
    const t = texts(el);
    for (const s of ["Agumon", "LV", "5", "HP", "43 / 86", "MP", "19 / 38"]) assert.ok(t.includes(s), s);
    assert.equal(el.dataset.uicFocus, "1", "the card is the picker's cursor");
    assert.equal(all(el).filter((c) => c.dataset.uicFocus !== undefined).length, 1, "blade and corners never carry the attribute");
});

test("home size and picker size are options of the one partner-card filler", () => {
    const home = root(), picker = root();
    fillPartnerCard(home, card(), { size: "home" });
    fillPartnerCard(picker, card(), { size: "picker" });
    assert.equal(home.dataset.uicSize, "home");
    assert.equal(picker.dataset.uicSize, "picker");
    assert.equal(home.style.values["--uic-card-w"], "500");
    assert.equal(picker.style.values["--uic-card-w"], "620");
    assert.equal(home.style.values["--uic-card-bar"], "170");
    assert.equal(picker.style.values["--uic-card-bar"], "150");
    assert.equal(home.style.values["--uic-card-num"], "350");
    assert.equal(picker.style.values["--uic-card-num"], "330");
});

test("empty card: no text and the dim tone; locked card: the locked class and no focus", () => {
    const empty = root();
    fillPartnerCard(empty, card(), { state: "empty" });
    assert.equal(texts(empty).length, 0);
    assert.ok(hasClass(empty, "uic-card-empty"));
    assert.ok(hasClass(find(empty, "uic-card-plate"), "uic-card-dim"));
    assert.equal(empty.dataset.uicFocus, undefined);
    const locked = root();
    fillPartnerCard(locked, card(), { state: "locked" });
    assert.ok(hasClass(locked, "uic-card-locked"));
    assert.equal(locked.dataset.uicFocus, undefined);
    assert.ok(texts(locked).includes("Agumon"));
});

test("portrait anchor: one element of kind icon at the claimed rect, the art is not moved", () => {
    const el = root(), rect = { x: 4, y: 18, w: 24, h: 24 };
    fillPartnerCard(el, card(), { portrait: rect });
    const anchors = all(el).filter((c) => c.dataset.uicNative !== undefined);
    assert.equal(anchors.length, 1);
    assert.equal(anchors[0].dataset.uicKind, "icon");
    assert.deepEqual(JSON.parse(anchors[0].dataset.uicNative), rect);
    assert.ok(hasClass(anchors[0], "uic-anchor"));
});

test("watermark word: MENU horizontal and ITEMS vertical are one text element each", () => {
    const menu = root(), items = root();
    fillWatermark(menu, { word: "MENU" });
    fillWatermark(items, { word: "ITEMS", sizeDp: 130, vertical: true });
    assert.equal(menu.dataset.uicText, "MENU");
    assert.equal(items.dataset.uicText, "ITEMS");
    assert.equal(menu.style.values["--uic-word-size"], "150");
    assert.equal(items.style.values["--uic-word-size"], "130");
    assert.ok(hasClass(menu, "uic-watermark"));
    assert.ok(hasClass(items, "uic-watermark-vertical"));
    assert.deepEqual(texts(items), ["ITEMS"]);
});

test("backdrop: stripes, wall and wash are options of the one KP-17 filler", () => {
    const none = root();
    fillBackdrop(none);
    assert.equal(none.children.length, 0);
    const all3 = root();
    fillBackdrop(all3, { stripes: true, wall: true, wash: true, scroll: 7 });
    assert.ok(find(all3, "uic-backdrop-stripes"));
    assert.ok(find(all3, "uic-backdrop-wall"));
    assert.ok(find(all3, "uic-backdrop-wash"));
    assert.equal(find(all3, "uic-backdrop-stripes").dataset.uicScroll, "7");
});

test("sheet: six stat rows and seven resist chips, every number a text element", () => {
    const el = root();
    fillSheet(el, sheet(), { rows: 6, title: "Status" });
    const stats = all(el).filter((c) => hasClass(c, "uic-sheet-stat"));
    const resist = all(el).filter((c) => hasClass(c, "uic-sheet-resist"));
    assert.equal(stats.length, 6);
    assert.equal(resist.length, 7);
    for (const row of [...stats, ...resist]) {
        const nums = all(row).filter((c) => hasClass(c, "uic-sheet-num"));
        assert.equal(nums.length, 1);
        assert.equal(typeof nums[0].dataset.uicText, "string");
    }
    assert.ok(texts(el).includes("Status"));
    assert.ok(texts(el).includes("120"));
    assert.ok(texts(el).includes("34"));
    const rows = all(el).filter((c) => hasClass(c, "uic-sheet-panel-row"));
    assert.equal(rows.length, 2);
});

test("the new files hold no hex colour, no backdrop-filter and no placement calls", () => {
    const ts = readFileSync(new URL("../web/ui-c/kit-cards.ts", import.meta.url), "utf8");
    const css = readFileSync(new URL("../web/ui-c/kit-cards.css", import.meta.url), "utf8");
    for (const s of [ts, css]) {
        assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b/, "no hex colour");
        assert.doesNotMatch(s, /backdrop-filter/, "no backdrop-filter");
    }
    assert.doesNotMatch(ts, /applyRel\(|\bdx\(|\bdy\(/, "placement code lives in geometry.ts / base.ts / kit.ts only");
});
