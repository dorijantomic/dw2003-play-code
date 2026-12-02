// Look C reader M-4 (the window page, C5) and the kit render it feeds: synthetic frames only. The reader turns the scope's claims
// and runs into plain data (no placement, no DOM); kit-window places the shared kit parts from the same numbers. No game data.
import test from "node:test";
import assert from "node:assert/strict";
import { IDENTITY } from "../web/ui-c/geometry.js";
import { readInfoRuns, readHeaderRun, readWindow, runIn, takeIn } from "../web/ui-c/read-window.js";
import {
    renderArrows, renderDetail, renderHeader, renderInfoCard, renderPartnerCard, renderPickHighlight,
    renderSwitchWindow, shopDetailRects, switchTreePath,
} from "../web/ui-c/kit-window.js";
import { focusPulse } from "../web/ui-c/kit-parts.js";

const part = (name, x, y, w, h, o = {}) => ({ part: name, x, y, w, h, bx: 0, by: 0, rel: IDENTITY, row: 0, ...o });
const run = (text, x, y, o = {}) => ({ text, x, y, kind: 2, clut: 0, right: null, glyphs: [], ...o });

const infoRuns = () => [
    run("Kotemon", 30, 6),
    run("LV", 30, 20), run("1", 46, 20),
    run("HP", 30, 32), run("40", 76, 32, { right: 86, w: 10 }), run("/", 87, 32), run("86", 92, 32, { right: 104, w: 12 }),
    run("MP", 30, 41), run("38", 76, 41), run("/", 87, 41), run("38", 92, 41),
];
const windowFrame = () => ({
    parts: [
        part("backdrop", 0, 0, 320, 240),
        part("header", 200, 0, 120, 22),
        part("info", 0, 0, 190, 60, { shape: "sr" }),
        part("money", 0, 160, 110, 22),
        part("hint", 0, 200, 320, 38),
    ],
    runs: [
        ...infoRuns(),
        run("250 BIT", 210, 4),
        run("500", 45, 164, { right: 66 }), run("BIT", 70, 164),
        run("[circle]Button: Back", 10, 205),
    ],
});

test("readWindow: the info card fields, the header price and unit, and one hint line with its keycap", () => {
    const model = readWindow(windowFrame());
    assert.equal(model.infos.length, 1);
    const card = model.infos[0].card;
    assert.equal(card.name.text, "Kotemon");
    assert.deepEqual(card.stats.map((s) => [s.id, s.values]), [["LV", ["1"]], ["HP", ["40", "86"]], ["MP", ["38", "38"]]]);
    assert.ok(model.header);
    assert.deepEqual(model.header.header, { number: "250", unit: "BIT" });
    assert.equal(model.hints.length, 1);
    assert.equal(model.hints[0].lines.length, 1);
    assert.equal(model.hints[0].lines[0].badge, "[circle]");
    assert.match(model.hints[0].lines[0].text, /Back/);
    assert.equal(model.money.amount, "500");
    assert.equal(model.money.unit, "BIT");
    assert.equal(model.picker, true);
    assert.equal(model.backdrop.part, "backdrop");
});

test("readWindow: no claims gives empty lists, no header and no throw", () => {
    const model = readWindow({ parts: [], runs: [] });
    assert.deepEqual(model.infos, []);
    assert.deepEqual(model.hints, []);
    assert.equal(model.header, null);
    assert.equal(model.money, null);
    assert.equal(model.backdrop, null);
    assert.equal(model.picker, false);
});

test("readHeaderRun splits a price, keeps a title, and never guesses", () => {
    assert.deepEqual(readHeaderRun("250 BIT"), { number: "250", unit: "BIT" });
    assert.deepEqual(readHeaderRun("Not enough BIT."), { text: "Not enough BIT." });
    assert.deepEqual(readHeaderRun("12 BIT"), { number: "12", unit: "BIT" });
});

test("runIn and takeIn keep the run at the box edge and never take a run twice", () => {
    const r = run("A", 10, 10);
    assert.equal(runIn(r, { x: 0, y: 0, w: 20, h: 20 }), true);
    const used = new Set();
    assert.deepEqual(takeIn([r], { x: 0, y: 0, w: 20, h: 20 }, used), [r]);
    assert.deepEqual(takeIn([r], { x: 0, y: 0, w: 20, h: 20 }, used), []);
});

test("readInfoRuns: name is the top non-label run; a placeholder row carries no numbers", () => {
    const r = readInfoRuns(infoRuns());
    assert.equal(r.name.text, "Kotemon");
    assert.deepEqual(r.stats.map((s) => [s.id, s.values]), [["LV", ["1"]], ["HP", ["40", "86"]], ["MP", ["38", "38"]]]);
    assert.equal(r.stats[1].right, 104);
    const ph = readInfoRuns([run("ーーーーー", 30, 6), run("HP", 30, 32), run("ーーーー", 76, 32)]);
    assert.deepEqual(ph.stats[0].values, []);
});

test("renderHeader: a price becomes the number and unit parts; a title is a token line", () => {
    const price = [];
    renderHeader(part("header", 0, 0, 120, 22), 0, [run("250 BIT", 20, 4)], new Set(), price);
    assert.ok(price.some((d) => d.text === "250" && d.role === "number"));
    assert.ok(price.some((d) => d.text === "BIT"));
    const title = [];
    renderHeader(part("header", 0, 0, 120, 22), 1, [run("Buy", 20, 4)], new Set(), title);
    assert.ok(title.some((d) => d.part === "header" || d.kind === "plate"));
});

test("renderInfoCard: bars from the drawn numbers, cur/max text, every run on the card used", () => {
    const runs = infoRuns(), used = new Set(), out = [];
    renderInfoCard(part("info", 0, 0, 190, 60, { shape: "sr" }), 0, runs, used, out);
    const bars = out.filter((o) => o.kind === "bar");
    assert.equal(bars.length, 2);
    assert.ok(Math.abs(bars[0].ratio - 40 / 86) < 1e-9);
    assert.equal(bars[1].ratio, 1);
    assert.ok(out.some((o) => o.text === "40/86"));
    assert.ok(out.some((o) => o.text === "Kotemon"));
    assert.equal(used.size, runs.length);
});

test("switchTreePath: one bar plus an arrow per cell; empty without cells", () => {
    assert.equal(switchTreePath([], [], 30), "");
    const d = switchTreePath([10, 58, 106], [58], 30);
    assert.equal((d.match(/M/g) ?? []).length, 5);
    assert.ok(!/NaN/.test(d));
});

test("renderSwitchWindow: window plate, a frame per capsule cell, the tree from the clip's layers", () => {
    const layers = [
        { x: 0, y: 0, w: 220, h: 180 },
        { x: 10, y: 5, w: 44, h: 71 }, { x: 58, y: 5, w: 44, h: 71 }, { x: 106, y: 5, w: 44, h: 71 },
        { x: 30, y: 78, w: 112, h: 24 },
        { x: 58, y: 104, w: 44, h: 71 },
    ];
    const out = [];
    renderSwitchWindow(part("switchWin", 160, 40, 220, 180, { layers }), 0, out);
    assert.equal(out.filter((o) => o.part === "window").length, 1);
    assert.equal(out.filter((o) => o.part === "cell").length, 4);
    const tree = out.find((o) => o.part === "tree");
    assert.equal(tree.kind, "svg");
    assert.deepEqual([tree.vw, tree.vh], [112, 24]);
    assert.equal((tree.d.match(/M/g) ?? []).length, 5);
});

test("shopDetailRects: name | stats on the top row, the price plate under the right end", () => {
    const L = [{ x: 0, y: 0, w: 60, h: 20 }, { x: 60, y: 0, w: 40, h: 20 }, { x: 100, y: 0, w: 60, h: 34 }, { x: 160, y: 0, w: 40, h: 34 }];
    assert.deepEqual(shopDetailRects(L), [
        { x: 0, y: 0, w: 100, h: 20, shape: "ch" },
        { x: 100, y: 0, w: 100, h: 20, shape: "ch" },
        { x: 160, y: 20, w: 40, h: 14, shape: "sl" },
    ]);
    assert.deepEqual(shopDetailRects([]), []);
});

test("renderDetail: full-width band with three dividers; numbers right-anchored, labels past 624 dp dim", () => {
    const runs = [
        run("Short Sword", 20, 101), run("Equip", 160, 101), run("0", 200, 101, { right: 205, w: 6 }),
        run("Items", 230, 101), run("3", 290, 101, { right: 295, w: 6 }), run("far", 10, 10),
    ];
    const out = [], used = new Set();
    renderDetail(part("detail", 0, 98, 320, 16), runs, used, out);
    const band = out.find((o) => o.key === "detail.band");
    assert.equal(band.rect.x, 0);
    assert.equal(band.rect.w, 320);
    assert.equal(out.filter((o) => /^detail\.div/.test(o.key)).length, 3);
    assert.equal(used.size, 5);
    assert.equal(out.filter((o) => /^detail\.n\d/.test(o.key)).length, 2);
    assert.ok(out.some((o) => o.key === "detail.name"));
});

test("renderArrows: the stat-change token becomes one chevron, never raw text", () => {
    const runs = [run("48", 50, 120), run("[arrow-right]", 70, 120), run("62", 90, 120)];
    const used = new Set(), out = [];
    renderArrows(runs, used, out);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "chevron");
    assert.ok(used.has(runs[1]) && !used.has(runs[0]));
});

test("renderPickHighlight: the shop cursor frame is the corner brackets in the palette row's colour", () => {
    const out = [];
    renderPickHighlight(part("pickHl", 10, 150, 90, 73, { layer: "over", row: 4 }), 0, out);
    const c = out.find((o) => o.kind === "corners");
    assert.equal(c.color, focusPulse(4));
    assert.deepEqual([c.rect.x, c.rect.y, c.rect.w, c.rect.h], [10, 150, 90, 73]);
});

test("renderPartnerCard: the cursor's card is the gold blade, its name gold; the others keep the plain plate", () => {
    const runs = [run("Kotemon", 12, 20)];
    const on = [], off = [];
    const card = part("pcard", 0, 10, 90, 70);
    renderPartnerCard(card, 0, [{ x: 0, y: 10, w: 90, h: 70 }], runs, new Set(), on);
    renderPartnerCard(card, 1, [], runs, new Set(), off);
    assert.equal(on[0].shape, "bl");
    assert.equal(on[0].edge, "var(--c-focus)");
    assert.equal(on.find((o) => o.key === "pcard0.name").color, "var(--c-gold)");
    assert.equal(off[0].shape, "ch");
});
