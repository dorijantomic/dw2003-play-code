// Look C reader M-5 (the info sheets, C4): the reader turns the scope's claims and runs into plain data. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readSheet } from "../web/ui-c/read-sheet.js";
import { composeSheetKit } from "../web/ui-c/sheets.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, w = 0, h = 0) => ({ part: name, x, y, bx: 0, by: 0, w, h, rel: IDENTITY });
const run = (text, x, y, right = null) => ({ text, kind: 2, clut: 0, x, y, right, glyphs: [] });
const num = (text, right, y) => run(text, right - text.length * 6, y, right);

const statRuns = (y0, rightA, rightB) => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push(num(String(10 + i), rightA, y0 + 14 * i));
    for (let i = 0; i < 7; i++) out.push(num(String(i), rightB, y0 + 14 * i));
    return out;
};
const statusParts = () => [part("backdrop", 0, 0, 320, 240), part("expPlate", 0, 61, 108, 21), part("statWin", 0, 84, 108, 109), part("tpPlate", 0, 196, 76, 25)];
const statusRuns = () => [num("1234", 66, 69), run("EXP", 70, 69), ...statRuns(91, 50, 91), run("TP", 16, 203), num("40", 45, 203)];

test("read: six stat rows, seven resistance chips, the EXP and TP plates with their numbers", () => {
    const model = readSheet({ parts: statusParts(), runs: statusRuns() });
    assert.deepEqual(model.stats.map((s) => s.number), ["10", "11", "12", "13", "14", "15"]);
    assert.deepEqual(model.resist.map((r) => r.number), ["0", "1", "2", "3", "4", "5", "6"]);
    assert.equal(model.resist.length, 7);
    assert.equal(model.resist[0].cap, "var(--c-el-fire)");
    assert.equal(model.resist[6].cap, "var(--c-el-dark)");
    assert.deepEqual(model.exp, { label: "EXP", number: "1234" });
    assert.deepEqual(model.tp, { label: "TP", number: "40" });
});

test("read: the TP plate is left out when the footer overlaps it, and its text is taken", () => {
    const parts = [...statusParts(), part("footer", 0, 190, 320, 40)];
    const model = readSheet({ parts, runs: statusRuns() });
    assert.equal(model.tp, null);
    assert.equal(model.pieces.some((p) => p.kind === "tpPlate"), false);
    assert.ok(model.usedRuns.some((r) => r.text === "TP"));
    assert.ok(model.usedRuns.some((r) => r.text === "40"));
});

test("read: a tab panel's rows, the game's cursor on one and the tab title", () => {
    const parts = [part("backdrop", 0, 0, 320, 240), part("tabPanel", 160, 119, 208, 107)];
    const runs = [run("Equip", 167, 121), run("Head", 192, 137), run("Body", 192, 151), run("[enter]", 180, 151)];
    const model = readSheet({ parts, runs });
    assert.equal(model.panels.length, 1);
    assert.equal(model.panels[0].title, "Equip");
    assert.deepEqual(model.panels[0].rows, ["Head", "Body"]);
    assert.equal(model.panels[0].focus, true);
});

test("read: no claims gives empty lists, empty strings and never throws", () => {
    const model = readSheet({ parts: [], runs: [] });
    assert.deepEqual(model.stats, []);
    assert.deepEqual(model.resist, []);
    assert.deepEqual(model.panels, []);
    assert.deepEqual(model.exp, { label: "", number: "" });
    assert.equal(model.tp, null);
    assert.deepEqual(model.pieces, []);
    assert.deepEqual(model.usedRuns, []);
});

test("kit render: the status model reaches the EXP, stat and TP plates and the seven element crests", () => {
    const out = composeSheetKit(readSheet({ parts: statusParts(), runs: statusRuns() }));
    const count = (p) => out.filter((d) => d.part === p).length;
    assert.equal(count("expPlate"), 1);
    assert.equal(count("statWin"), 1);
    assert.equal(count("statChip"), 6);
    assert.equal(count("crest"), 7);
    assert.equal(count("tpPlate"), 1);
    assert.deepEqual(out.filter((d) => d.part === "crest").map((d) => d.el), ["var(--c-el-fire)", "var(--c-el-water)", "var(--c-el-ice)", "var(--c-el-wind)", "var(--c-el-thunder)", "var(--c-el-machine)", "var(--c-el-dark)"]);
});
