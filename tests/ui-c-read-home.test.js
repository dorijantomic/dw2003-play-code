// Look C reader M-1 (pause home, C1): the reader turns the scope's claims and runs into plain data. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readHome } from "../web/ui-c/read-home.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y) => ({ part: name, x, y, rel: IDENTITY });
const run = (text, x, y, right = null) => ({ text, kind: 2, clut: 0, x, y, right, glyphs: [] });
const cardRuns = (y, name, lv, hp, hpm, mp, mpm) => [
    run(name, 55, y + 2), run("LV", 16, y + 11), run(String(lv), 37, y + 11, 44),
    run("HP", 16, y + 20), run(String(hp), 45, y + 20, 59), run("/", 61, y + 20), run(String(hpm), 80, y + 20, 94),
    run("MP", 16, y + 29), run(String(mp), 45, y + 29, 59), run("/", 61, y + 29), run(String(mpm), 80, y + 29, 94),
];
const LABELS = ["ITEMS", "SORT", "MAP", "TECHNIQUES", "STATUS", "CARD FOLDERS", "QUESTS", "GLOSSARY", "OPTIONS"];
const parts = () => [
    part("card", 0, 17), part("cardName", 0, 17), part("card", 0, 63), part("cardName", 0, 63), part("card", 0, 109), part("cardName", 0, 109),
    part("header", 34, 13), part("panel", 168, 40), part("money", 0, 158),
];
const runs = (cursor = "[enter]", cursorRow = 0) => [
    ...cardRuns(17, "Kotemon", 1, 86, 86, 38, 38), ...cardRuns(63, "Renamon", 1, 80, 80, 40, 40), ...cardRuns(109, "Patamon", 1, 45, 90, 55, 55),
    run("[triangle]Button: Close Status", 152, 19),
    ...LABELS.map((l, i) => run(l, 189, 49 + 14 * i)), run(cursor, 176, 49 + 14 * cursorRow),
    run("500", 45, 166, 66), run("BIT", 70, 166),
];

test("read: three cards with names, nine commands with one focus, and the money amount", () => {
    const model = readHome({ parts: parts(), runs: runs("[enter]", 0) });
    assert.deepEqual(model.cards.map((c) => c.slot), [0, 1, 2]);
    assert.deepEqual(model.cards.map((c) => c.name), ["Kotemon", "Renamon", "Patamon"]);
    assert.deepEqual(model.cards[2].hp, ["45", "90"]);
    assert.equal(model.commands.length, 9);
    assert.deepEqual(model.commands.map((c) => c.label), LABELS);
    assert.equal(model.commands.filter((c) => c.focus).length, 1);
    assert.equal(model.commands.find((c) => c.focus).label, "ITEMS");
    assert.equal(model.money.amount, "500");
    assert.equal(model.money.unit, "BIT");
    assert.equal(model.cursor, "[enter]");
});

test("read: the focus follows the game's cursor token on any row", () => {
    const model = readHome({ parts: parts(), runs: runs("[enter]", 4) });
    assert.deepEqual(model.commands.filter((c) => c.focus).map((c) => c.label), ["STATUS"]);
});

test("read: the header badge and its plain text, with the Button: prefix dropped", () => {
    const model = readHome({ parts: parts(), runs: runs() });
    assert.equal(model.header.badge, "[triangle]");
    assert.equal(model.header.text, "Close Status");
    assert.equal(model.headerRun, true);
});

test("read: no claims gives empty lists, empty strings and never throws", () => {
    const model = readHome({ parts: [], runs: [] });
    assert.deepEqual(model.cards, []);
    assert.deepEqual(model.commands, []);
    assert.equal(model.money.amount, "");
    assert.equal(model.money.unit, "");
    assert.equal(model.cursor, null);
    assert.equal(model.backdrop, "wash");
    assert.equal(model.headerRun, false);
});
