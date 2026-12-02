// Look C kit T4 (web/ui-c/sheets.js): the info sheets -- status sheet, See Digivolve, See Equipment, the equipment item grid, the fight
// report, the element chips. Pure: synthetic draw parts and text runs in, part descriptors out. No browser, no DOM, no game data.
import test from "node:test";
import assert from "node:assert/strict";
import { REPORT, renderExpPlate, composeReport } from "../web/ui-c/sheets.js";
import { rowsFromRuns } from "../web/ui-c/read-sheet.js";
import { ID, ELEMENTS, elementChip } from "../web/ui-c/base.js";
import { claimFor, STATUS_CLIPS, STSTAT_DIR, CMFONT_DIR } from "../web/ui-c/claims.js";
import { pickPauseScreen, composeStatusPage, STATUS_WORD } from "../web/ui-c/screens.js";
import { plateShape } from "../web/ui-c/parts.js";
import { dx } from "../web/ui-c/geometry.js";

const run = (text, x, y, o = {}) => ({ text, x, y, kind: "text", face: null, w: text.length * 6, ...o });
const num = (text, right, y) => run(text, right - text.length * 6, y, { right });
const part = (name, x, y, w, h, o = {}) => ({ part: name, x, y, bx: 0, by: 0, w, h, rel: ID, row: 0, ...o });
const call = (dir, id) => ({ method: "drawSprite", args: [dir << 16, id] });
const byPart = (out, p) => out.filter((d) => d.part === p);

// ------------------------------------------------------------------------------------------------ claims + the screen pick
test("claims: the status sheet clips, the See Digivolve icon column as art, the fight report pack", () => {
    const want = { 31: "headerWin", 33: "statWin", 34: "tabPanel", 35: "tabPanel", 44: "tabPanel", 36: "formList", 39: "formSheet", 42: "slotWin", 60: "tpPlate" };
    for (const [id, p] of Object.entries(want)) assert.equal(claimFor("ststat", id).part, p, `ststat ${id}`);
    assert.equal(claimFor("cmfont", 20).part, "art");
    const rpt = { 30: "backdrop", 33: "expPlate", 29: "msgBand", 31: "reportCard", 32: "formBar", 36: "reportHl" };
    for (const [id, p] of Object.entries(rpt)) assert.equal(claimFor("stfrpt", id).part, p, `stfrpt ${id}`);
    assert.equal(claimFor("stfrpt", "36#3").layers, true, "the highlight is split by its own sheet layers");
    assert.equal(claimFor("stfrpt", 8), null, "the portrait stays art");
});

test("pickPauseScreen: a sidebar page with a status clip is the status sheet; without one it stays the PARTY page", () => {
    const side = [call(CMFONT_DIR, 21), call(CMFONT_DIR, 22)];
    for (const id of STATUS_CLIPS) assert.equal(pickPauseScreen([...side, call(STSTAT_DIR, id)]).id, "status", `ststat ${id}`);
    assert.equal(pickPauseScreen(side).id, "sidebar");
    assert.equal(pickPauseScreen([call(STSTAT_DIR, 33)]), null, "no party card = not a sidebar page");
});

// ------------------------------------------------------------------------------------------------ base pieces
test("rb shape: open on the left, one chamfer bottom-right", () => {
    const s = plateShape("rb", 300, 200, 1, 3, 4);
    assert.ok(s.outer && s.inner && s.box);
    assert.equal(s.box.l, 0, "no edge on the left (it bleeds off the screen)");
});

test("elementChip: plain stat chip #10104a body; a cap is the C9 element crest in the element colour; the seven C9 colours in row order", () => {
    assert.equal(ELEMENTS.length, 7);
    assert.equal(ELEMENTS[0], "var(--c-el-fire)");
    assert.equal(ELEMENTS[6], "var(--c-el-dark)");
    const rc = { x: 10, y: 20, w: 40, h: 13 };
    const [crest] = elementChip("c", rc, ELEMENTS[2]);
    assert.equal(crest.kind, "crest");
    assert.equal(crest.part, "crest");
    assert.equal(crest.el, "var(--c-el-ice)");
    assert.deepEqual(crest.rect, rc);
    assert.deepEqual([crest.label, crest.value], ["", ""]);
    const [plain] = elementChip("c", rc);
    assert.equal(elementChip("c", rc).length, 1, "no cap = a plain stat chip");
    assert.equal(plain.shape, "chip");
    assert.equal(plain.edge, "var(--c-chip)");
    assert.equal(plain.body, null);
});

// ------------------------------------------------------------------------------------------------ lined windows
test("rowsFromRuns: one row per text line, 1 native above the pen; cursor glyphs make no row", () => {
    const runs = [run("A", 30, 50), run("9", 80, 51, { right: 86 }), run("[select]", 20, 50), run("B", 30, 64)];
    assert.deepEqual(rowsFromRuns(runs, new Set(), { x: 0, y: 40, w: 200, h: 40 }), [49, 63]);
});

// ------------------------------------------------------------------------------------------------ chips, EXP, TP
test("EXP plate: obsidian plate, gold edge, the number gold right-anchored, label dim", () => {
    const out = [], used = new Set();
    renderExpPlate(part("expPlate", 0, 61, 108, 21), 0, [num("1234", 66, 69), run("EXP", 70, 69)], used, out);
    const pl = out.find((d) => d.part === "expPlate");
    assert.equal(pl.edge, "var(--c-focus-edge)");
    assert.equal(pl.body, "var(--c-body)");
    assert.equal(out.find((d) => d.role === "number").color, "var(--c-num-gold)");
    assert.equal(out.find((d) => d.text === "EXP").color, "var(--c-dim-label)");
    assert.equal(used.size, 2);
});

// ------------------------------------------------------------------------------------------------ the status page
test("status page: the high money plate is the EXP plate, the word STATUS at C4 470 / 600 dp, no wall", () => {
    const parts = [part("backdrop", 5, 5, 0, 0), part("money", 0, 61, 108, 21), part("statWin", 0, 84, 108, 109), part("tpPlate", 0, 196, 76, 25)];
    const runs = [num("0", 66, 69), run("EXP", 70, 69), run("TP", 16, 203), num("3", 45, 203)];
    const out = composeStatusPage({ parts, runs });
    assert.equal(byPart(out, "expPlate").length, 1);
    assert.equal(byPart(out, "money").length, 0);
    const word = out.find((d) => d.kind === "type");
    assert.equal(word.text, "STATUS");
    assert.equal(word.rect.x, dx(470));
    assert.equal(word.sizeDp, STATUS_WORD.sizeDp);
    assert.equal(byPart(out, "wall").length, 0);
    assert.equal(byPart(out, "statWin").length, 1);
    assert.equal(byPart(out, "tpPlate").length, 1);
});

// ------------------------------------------------------------------------------------------------ fight report
test("fight report: card, form bar, message band, highlight corners; every run inside a part is taken", () => {
    const parts = [
        part("backdrop", 38, 38, 0, 0), part("expPlate", 0, 15, 108, 21), part("reportCard", 17, 38, 116, 45), part("formBar", 135, 38, 172, 18),
        part("msgBand", 11, 188, 296, 38), part("reportHl", 17, 38, 104, 43, { layers: [{ x: 0, y: 0, w: 44, h: 43 }, { x: 44, y: 0, w: 48, h: 16 }] }),
    ];
    const runs = [num("89", 66, 23), run("EXP", 69, 23), run("Name", 61, 40), run("LV", 62, 56), num("7", 91, 56), run("EXP", 106, 69),
        num("12", 103, 69), run("Form", 140, 42), num("3", 280, 42), run("Line one", 20, 194), run("Line two", 20, 208)];
    const out = composeReport({ parts, runs });
    for (const p of ["card", "portrait", "cardName", "cardLv", "formBar", "msgBand", "expPlate"]) assert.ok(byPart(out, p).length >= 1, p);
    assert.equal(out.find((d) => d.kind === "stripes").scroll, 38);
    const hl = out.find((d) => d.kind === "corners");
    assert.deepEqual(hl.rect, { x: 17, y: 38, w: 44, h: 43 }, "corners round the biggest highlight piece");
    assert.equal(out.filter((d) => String(d.key).startsWith("rp")).length, 0, "no run left over");
    assert.equal(out.find((d) => d.text === "Line one").role, "body");
    assert.ok(byPart(out, "card").every((d) => d.edge === "var(--c-live)"), "the report rides the live rail");
    assert.equal(REPORT.portraitW, 39);
});
