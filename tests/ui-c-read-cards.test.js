// Look C reader M-2 (the cards page, mock C2): the reader turns the scope's claims and runs into plain data. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { LOCKED_ROW, cardStates, readCards } from "../web/ui-c/read-cards.js";

const ID = Object.freeze({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
const part = (name, x, y, extra = {}) => ({ part: name, x, y, w: 160, h: 42, bx: 0, by: 0, rel: ID, ...extra });
const run = (text, x, y, right = null) => ({ text, kind: 2, clut: 0, x, y, right, glyphs: [] });
const cardRuns = (y, name) => [
    run(name, 55, y + 2), run("LV", 16, y + 11), run("1", 37, y + 11, 44),
    run("HP", 16, y + 20), run("80", 45, y + 20, 59), run("/", 61, y + 20), run("80", 80, y + 20, 94),
    run("MP", 16, y + 29), run("40", 45, y + 29, 59), run("/", 61, y + 29), run("40", 80, y + 29, 94),
];
const cards = () => [part("card", 0, 17), part("card", 0, 63), part("card", 0, 109)];

test("cardStates: row 8 is the held partner, any other row is the cursor", () => {
    assert.equal(LOCKED_ROW, 8);
    const c = [{ y: 17 }, { y: 63 }, { y: 109 }];
    assert.deepEqual(cardStates(c, []), ["normal", "normal", "normal"]);
    assert.deepEqual(cardStates(c, [{ y: 17, row: 8 }, { y: 63, row: 0 }]), ["locked", "on", "normal"]);
    assert.deepEqual(cardStates(c, [{ y: 110, row: 0 }]), ["normal", "normal", "on"], "within 3 native of the card");
    assert.deepEqual(cardStates(c, [{ y: 40, row: 0 }]), ["normal", "normal", "normal"], "between cards = none");
});

test("read: three cards with names, the highlight states, the header title and the portrait anchors", () => {
    const parts = [
        part("backdrop", 0, 0, { w: 320, h: 240 }), part("header", 34, 13, { w: 200, h: 22 }),
        ...cards(),
        part("portrait", 156, 19, { w: 42, h: 42 }), part("portrait", 156, 65, { w: 42, h: 42 }), part("portrait", 156, 111, { w: 42, h: 42 }),
        part("highlight", 0, 17, { row: 8 }), part("highlight", 0, 63, { row: 0 }),
    ];
    const runs = [
        run("Choose Digimon", 120, 13),
        ...cardRuns(17, "Kotemon"), ...cardRuns(63, "Renamon"), ...cardRuns(109, "Patamon"),
    ];
    const model = readCards({ parts, runs });
    assert.deepEqual(model.cards.map((c) => c.slot), [0, 1, 2]);
    assert.deepEqual(model.cards.map((c) => c.runs.name), ["Kotemon", "Renamon", "Patamon"]);
    assert.deepEqual(model.cards.map((c) => c.state), ["locked", "on", "normal"]);
    assert.deepEqual(model.cards[1].portrait, { x: 156, y: 65, w: 42, h: 42 });
    assert.equal(model.header.title, "Choose Digimon");
    assert.equal(model.backdrop, "stripes");
});

test("read: no claims gives empty lists, empty strings and never throws", () => {
    const model = readCards({ parts: [], runs: [] });
    assert.deepEqual(model.cards, []);
    assert.deepEqual(model.commands, []);
    assert.deepEqual(model.header.titles, []);
    assert.equal(model.header.title, "");
    assert.equal(model.money.amount, "");
    assert.equal(model.money.unit, "");
    assert.equal(model.cursor, null);
    assert.equal(model.bracket, null);
    assert.equal(model.backdrop, "wash");
});
