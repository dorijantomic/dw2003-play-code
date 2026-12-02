// Look C M-6 (web/ui-c/read-report.js): the fight report reader. Pure: synthetic draw parts and text runs in, the model out.
// Victory pages keep their own reader in sheets.js, so this file only covers the report cards, the form bars and the band.
import test from "node:test";
import assert from "node:assert/strict";
import { readReport, REPORT } from "../web/ui-c/read-report.js";
import { composeReport } from "../web/ui-c/sheets.js";

const ID = { a: 1, d: 1, e: 0, f: 0 };
const part = (name, x, y, extra = {}) => ({ part: name, x, y, w: 0, h: 0, bx: 0, by: 0, rel: ID, ...extra });
const clip = (name, x, y, w, h, extra = {}) => part(name, x, y, { w, h, ...extra });
const run = (text, x, y, extra = {}) => ({ text, x, y, right: null, ...extra });
const num = (text, right, y) => run(text, right - text.length * 6, y, { right });

const parts = () => [
    part("backdrop", 38, 38), clip("expPlate", 0, 15, 108, 21),
    ...[38, 88, 138].map((y) => clip("reportCard", 17, y, 116, 45)),
    clip("formBar", 135, 38, 172, 18), clip("formBar", 135, 60, 172, 18),
    clip("msgBand", 11, 188, 296, 38),
    clip("reportHl", 17, 38, 104, 43, { row: 0, layers: [{ x: 0, y: 0, w: 44, h: 43 }, { x: 44, y: 0, w: 48, h: 16 }] }),
];
const runs = () => {
    const out = [num("89", 66, 23), run("EXP", 69, 23)];
    const names = ["Kotemon", "Renamon", "Patamon"], exps = [12, 34, 56];
    [38, 88, 138].forEach((y, i) => out.push(run(names[i], 61, y + 2), run("LV", 62, y + 18), num(String(7 + i), 91, y + 18), run("EXP", 106, y + 31), num(String(exps[i]), 103, y + 31)));
    out.push(run("Form", 140, 42), num("3", 280, 42), run("Form2", 140, 64), num("5", 280, 64));
    out.push(run("Line one", 20, 194), run("Line two", 20, 208));
    return out;
};

test("readReport: three cards (name, LV, EXP), two form bars and the band lines from the game's runs", () => {
    const read = readReport({ parts: parts(), runs: runs() });
    assert.equal(read.cards.length, 3);
    assert.deepEqual(read.cards.map((c) => c.name), ["Kotemon", "Renamon", "Patamon"]);
    assert.deepEqual(read.cards.map((c) => c.lv), ["7", "8", "9"]);
    assert.deepEqual(read.cards.map((c) => c.exp), ["12", "34", "56"]);
    assert.equal(read.formBars.length, 2);
    assert.deepEqual(read.formBars.map((b) => b.rect), [{ x: 135, y: 38, w: 172, h: REPORT.barH }, { x: 135, y: 60, w: 172, h: REPORT.barH }]);
    assert.deepEqual(read.bandLines, ["Line one", "Line two"]);
    assert.equal(read.pieces.filter((p) => p.kind === "card").length, 3);
    assert.equal(read.pieces.filter((p) => p.kind === "formBar").length, 2);
    assert.equal(read.highlights.length, 1);
    assert.deepEqual(read.highlights[0].big, { x: 0, y: 0, w: 44, h: 43 }, "the biggest sheet layer");
    assert.equal(read.usedRuns.length, runs().length, "every run is taken exactly once");
});

test("readReport: a card keeps the portrait frame and its LV box (the render places no design numbers)", () => {
    const read = readReport({ parts: parts(), runs: runs() });
    const c = read.cards[0];
    assert.deepEqual(c.portraitFrame, { x: 17, y: 38, w: REPORT.portraitW, h: 45 });
    assert.deepEqual(c.lvRect, { x: 17 + REPORT.lvX, y: 38 + REPORT.lvY, w: REPORT.lvW, h: REPORT.lvH });
    assert.deepEqual(c.nameRect, { x: 17 + REPORT.nameX, y: 38, w: REPORT.nameW, h: REPORT.nameH });
});

test("readReport: empty claims give empty lists and never throw", () => {
    const read = readReport({ parts: [], runs: [] });
    assert.deepEqual(read.cards, []);
    assert.deepEqual(read.formBars, []);
    assert.deepEqual(read.bandLines, []);
    assert.equal(read.band, null);
    assert.deepEqual(read.pieces, []);
    assert.deepEqual(read.highlights, []);
    assert.deepEqual(read.usedRuns, []);
});

test("composeReport on the kit: the same parts and strings, nothing left over", () => {
    const out = composeReport({ parts: parts(), runs: runs() });
    const byPart = (p) => out.filter((d) => d.part === p);
    assert.equal(byPart("card").length, 3);
    assert.equal(byPart("portrait").length, 3);
    assert.equal(byPart("cardName").length, 3);
    assert.equal(byPart("cardLv").length, 3);
    assert.equal(byPart("formBar").length, 2);
    assert.equal(byPart("msgBand").length, 1);
    assert.equal(byPart("expPlate").length, 1);
    assert.equal(out.filter((d) => d.kind === "corners").length, 1);
    assert.equal(out.filter((d) => String(d.key).startsWith("rp")).length, 0, "no run left over");
    assert.equal(out.filter((d) => d.kind === "text").length, 23);
});

test("composeReport keeps the victory page: one vic part, page exp, two rings", () => {
    const band = { part: "msgBand", x: 20, y: 180, w: 280, h: 40, rel: ID, bx: 0, by: 0 };
    const view = { progress: [{ index: 0, xp: 40, oldLevel: 4, newLevel: 5, levelUp: true, ringA: 0.5, ringB: 1, learnedTechs: [], unlocked: [] }], reward: null, rows: [],
        partners: [{ pos: 0, name: "Kotemon", level: 4 }, { pos: 1, name: "Monmon", level: 3 }] };
    const out = composeReport({ parts: [band], runs: [run("EXP gained:", 30, 190), run("40 EXP", 30, 202)], stage: { x0: 0, y0: 0, x1: 320, y1: 240 } }, { view });
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "vic");
    assert.equal(out[0].page, "exp");
    assert.equal(out[0].rings.length, 2);
});
