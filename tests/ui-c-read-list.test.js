// Look C reader M-3 (paged lists, C3): the reader turns the scope's claims and runs into plain data. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readList, findPager, pageRows } from "../web/ui-c/read-list.js";
import { composeListPageKit } from "../web/ui-c/lists.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, w = 0, h = 0) => ({ part: name, x, y, w, h, bx: 0, by: 0, rel: IDENTITY });
const run = (text, x, y, right = null) => ({ text, kind: 2, clut: 0, x, y, right, glyphs: [] });
const ROWS = 6, PITCH = 14, COL0 = 41, COL1 = 172, TOP = 37;
const lines = () => Array.from({ length: ROWS }, (_, r) => [part("rowLine", COL0, TOP + PITCH * r), part("rowLine", COL1, TOP + PITCH * r)]).flat();
const cellRuns = (i, x, y, focus) => [
    run(`Item ${i}`, x + 2, y), run(String(i + 1), x + 90, y, x + 105),
    ...(focus ? [run("[enter]", x - 8, y)] : []),
];
const runs = (pager = true) => [
    ...Array.from({ length: 12 }, (_, i) => {
        const x = i % 2 ? COL1 : COL0, y = TOP + PITCH * Math.floor(i / 2);
        return cellRuns(i, x, y, i === 3);
    }).flat(),
    run("Items", 110, 18),
    ...(pager ? [run("2", 148, 121, 155), run("/", 158, 121), run("5", 171, 121, 178), run("R1", 258, 196)] : []),
];
const parts = () => [part("listWin", -6, 96, 160, 60), part("tabHdr", 99, 16, 100, 14), ...lines(), part("detail", 0, 160, 320, 20)];

test("read: 12 cells on page 2 of 5, exactly one focused (cell 3), L1 and R1 known", () => {
    const model = readList({ parts: parts(), runs: runs(true) });
    assert.equal(model.pager.page, 2);
    assert.equal(model.pager.total, 5);
    assert.equal(model.rows, 6);
    assert.equal(model.cells.length, 12);
    assert.deepEqual(model.cells.map((c) => [c.column, c.row]), Array.from({ length: 12 }, (_, i) => [i % 2, Math.floor(i / 2)]));
    assert.equal(model.cells.filter((c) => c.focus).length, 1);
    assert.equal(model.cells.find((c) => c.focus).name, "Item 3");
    assert.equal(model.pager.l1, false);
    assert.equal(model.pager.r1, true);
    assert.deepEqual(model.cells[3].numbers, ["4"]);
    assert.deepEqual(model.cells[0].icon, { x: COL0 - 1, y: TOP - 1, w: 14, h: 14 });
});

test("read: both page arrows are read when the game draws them", () => {
    const model = readList({ parts: parts(), runs: [...runs(true), run("L1", 300, 196)] });
    assert.equal(model.pager.l1, true);
    assert.equal(model.pager.r1, true);
});

test("read: no pager run means the pager is absent and nothing throws", () => {
    const model = readList({ parts: parts(), runs: runs(false) });
    assert.equal(model.pager, null);
    assert.equal(model.cells.length, 12);
    assert.equal(model.cells.filter((c) => c.focus).length, 1);
});

test("read: no claims gives empty lists, no pager and never throws", () => {
    const model = readList({ parts: [], runs: [] });
    assert.deepEqual(model.cells, []);
    assert.equal(model.rows, 0);
    assert.equal(model.pager, null);
    assert.equal(model.strip, null);
    assert.equal(model.money, null);
    assert.equal(model.hint, null);
    assert.equal(model.album, null);
});

test("read: the strip, money and hint strings are the game's runs", () => {
    const p = [...parts(), part("money", 90, 10, 80, 14), part("hint", 200, 10, 90, 14)];
    const r = [...runs(true),
        run("Power Charge", 20, 162), run("Equip", 210, 162), run("Items", 280, 162), run("0", 240, 162, 250), run("2", 300, 162, 310),
        run("12", 100, 12, 120), run("BIT", 130, 12), run("[triangle] Button: Effects", 204, 12)];
    const model = readList({ parts: p, runs: r });
    assert.equal(model.strip.name, "Power Charge");
    assert.deepEqual(model.strip.labels, ["Equip", "Items"]);
    assert.deepEqual(model.strip.numbers, ["0", "2"]);
    assert.equal(model.money.amount, "12");
    assert.equal(model.money.unit, "BIT");
    assert.equal(model.hint.text, "[triangle] Button: Effects");
});

test("findPager / pageRows: the counter sits on one line; the rows end above it", () => {
    const pg = findPager([run("2", 100, 200, 106), run("/", 107, 200), run("5", 114, 200)]);
    assert.equal(pg.total, "5");
    assert.deepEqual(pageRows([{ x: 41, y: 37 }, { x: 41, y: 51 }], 65), { rows: 2, x0: 41, y0: 37 });
    assert.equal(findPager([]), null);
});

test("kit render: the reader's model reaches the KP-13 parts (one focus, the pager text, the cell names)", () => {
    const out = composeListPageKit({ parts: parts(), runs: runs(true) });
    assert.equal(out.filter((d) => d.kind === "plate" && d.part === "cell").length, 12);
    assert.equal(out.filter((d) => d.focus === true).length, 1);
    assert.ok(out.some((d) => d.kind === "text" && d.text === "2 / 5"));
    assert.ok(out.some((d) => d.kind === "text" && d.text === "Item 3"));
    assert.ok(out.some((d) => d.kind === "text" && d.text === "Items"));
    assert.equal(out.filter((d) => d.part === "orb").length, 1);
});
