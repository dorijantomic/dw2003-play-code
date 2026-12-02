// Look C reader M-9 (the books): claims and runs in, the book model out. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readBook, isDimRun } from "../web/ui-c/read-book.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, extra = {}) => ({ part: name, x, y, rel: IDENTITY, ...extra });
const clip = (name, x, y, w, h, extra = {}) => part(name, x, y, { w, h, bx: 0, by: 0, ...extra });
const run = (text, x, y, extra = {}) => ({ text, kind: 2, clut: 0, x, y, right: null, w: text.length * 7, glyphs: [], ...extra });
const parts = () => [
    clip("backdrop", 12, 0, 320, 240), clip("header", 34, 13, 288, 25),
    clip("window", 0, 40, 160, 140), clip("footer", 0, 194, 320, 38),
    { part: "bookBar", x: 200, y: 60, w: 80, h: 6, ratio: 0.25, rel: IDENTITY },
];
const runs = () => [
    run("OPTIONS", 44, 16), run("L1", 97, 16),
    run("GAME", 120, 16), run("SCREEN", 156, 16, { clut: 7 }), run("SOUND", 206, 16, { clut: 7 }), run("R1", 306, 16),
    run("Met 6/240 Beaten 1", 56, 49), run("Settings", 98, 63), run("Display", 98, 77), run("Sound", 98, 91), run("[enter]", 60, 91),
    run("L1 / R1: section", 24, 198), run("Button: Back", 24, 212),
];

test("read: the title, three tabs with one active, L1 / R1 and the footer lines", () => {
    const model = readBook({ parts: parts(), runs: runs() });
    assert.equal(model.header.title, "OPTIONS");
    assert.deepEqual(model.header.tabs.map((t) => t.label), ["GAME", "SCREEN", "SOUND"]);
    assert.deepEqual(model.header.tabs.map((t) => t.active), [true, false, false]);
    assert.equal(model.header.l1, "L1");
    assert.equal(model.header.r1, "R1");
    assert.deepEqual(model.footer.lines, ["L1 / R1: section", "Button: Back"]);
    assert.equal(model.bars.length, 1);
    assert.equal(model.bars[0].ratio, 0.25);
});

test("read: one panel holds the cursor, its rows start right of the cursor column and the counts line is a head line", () => {
    const model = readBook({ parts: parts(), runs: runs() });
    assert.equal(model.panels.length, 1);
    assert.equal(model.panels.filter((p) => p.focus).length, 1);
    assert.deepEqual(model.panels[0].headLines, ["Met 6/240 Beaten 1"]);
    assert.deepEqual(model.panels[0].rows, ["Settings", "Display", "Sound"]);
});

test("read: the map book (rows: false) keeps its panels but has no rows", () => {
    const model = readBook({ parts: parts(), runs: runs() }, { rows: false });
    assert.equal(model.panels.length, 1);
    assert.deepEqual(model.panels[0].rows, []);
    assert.equal(model.panels[0].focus, true);
});

test("read: isDimRun is the game font's dim row (clut 7)", () => {
    assert.equal(isDimRun({ clut: 7 }), true);
    assert.equal(isDimRun({ clut: 0 }), false);
    assert.equal(isDimRun({}), false);
});

test("read: no claims gives empty lists and never throws", () => {
    const model = readBook({ parts: [], runs: [] });
    assert.equal(model.header.title, "");
    assert.deepEqual(model.header.tabs, []);
    assert.deepEqual(model.panels, []);
    assert.deepEqual(model.bars, []);
    assert.deepEqual(model.footer.lines, []);
    assert.deepEqual(model.panelReads, []);
});
