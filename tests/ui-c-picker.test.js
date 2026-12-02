// tests/ui-c-picker.test.js -- look C kit, T2 (partner pickers): highlight states by palette row, the cursor colour cycle, the SORT swap
// bracket, the item detail band, the lab / gym info card, the "Switch with who?" window, the shop "Equip who?" parts, the stripe field,
// and the claims for these screens. Synthetic fixtures only (no disc data): sizes are made up, the rules are what is tested.
import test from "node:test";
import assert from "node:assert/strict";
import { claimFor } from "../web/ui-c/claims.js";
import { begin, clipHook, end } from "../web/ui-c/capture.js";
import { cyclePulse, composePausePage } from "../web/ui-c/pages.js";
import { renderWindowPage } from "../web/ui-c/kit-window-page.js";
import { readInfoRuns } from "../web/ui-c/read-window.js";
import { renderDetail, renderInfoCard, renderSwitchWindow, renderArrows, switchTreePath, shopDetailRects } from "../web/ui-c/kit-window.js";
import { bracketPath, stripesGradient } from "../web/ui-c/parts.js";

const ID = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
const part = (o) => ({ bx: 0, by: 0, rel: ID, row: 0, ...o });

// ------------------------------------------------------------------------------------------------ claims
test("claims: the T2 clips are parts, the pictures on them stay art", () => {
    assert.equal(claimFor("ststat", 40).part, "bracket");
    assert.equal(claimFor("ststat", 41).part, "bracket");
    assert.equal(claimFor("ststat", "30#8").part, "highlight", "a palette row id resolves to its base clip");
    assert.equal(claimFor("ststat", 47).part, "detail");
    assert.equal(claimFor("stdglabo", 45).part, "switchWin");
    assert.equal(claimFor("stdglabo", 45).layers, true, "the switch window reads its cells from the sheet layers");
    for (const id of [56, 51, 59]) assert.equal(claimFor("stdglabo", id).part, "art");
    for (const id of [11, 12]) assert.equal(claimFor("cmfont", id).part, "art");
    assert.deepEqual([65, 66, 67, 68, 36].map((id) => claimFor("cmfont", id).part), ["name", "money", "priceWin", "window", "window"]);
    assert.deepEqual([21, 14, 8, 15, 22].map((id) => claimFor("stshop", id).part), ["header", "shopDetail", "pcard", "pickHl", "art"]);
    assert.equal(claimFor("stshop", 14).layers, true);
});

test("capture: a claim with layers: true gets the clip's sheet layers as rects relative to the draw position", () => {
    const ctx = { getTransform: () => ({ a: 3, b: 0, c: 0, d: 3, e: 0, f: 0 }) };
    const pack = { name: "stdglabo", ids: { 45: { layers: [{ dx: 0, dy: 0, w: 100, h: 90 }, { dx: 5.7, dy: 6, w: 40, h: 60 }] } } };
    begin("k", ctx, { a: 3, d: 3, e: 0, f: 0 }, () => null);
    assert.equal(clipHook(ctx, pack, 45, 160, 30, () => assert.fail("claimed")), true);
    const s = end();
    assert.deepEqual(s.parts[0].layers, [{ x: 0, y: 0, w: 100, h: 90 }, { x: 5, y: 6, w: 40, h: 60 }]);
    assert.deepEqual([s.parts[0].w, s.parts[0].h], [100, 90]);
});

// ------------------------------------------------------------------------------------------------ highlight state + colour cycle
test("cyclePulse: amber at row 0, light gold at row 4, back again; period 8", () => {
    assert.equal(cyclePulse(0), "#f59e0b");
    assert.equal(cyclePulse(4), "#fcd34d");
    assert.equal(cyclePulse(8), cyclePulse(0));
    assert.equal(cyclePulse(2), cyclePulse(6), "a triangle wave: up and down the same steps");
    assert.notEqual(cyclePulse(2), cyclePulse(0));
    const g = (row) => parseInt(cyclePulse(row).slice(3, 5), 16);
    assert.ok(g(0) < g(1) && g(1) < g(2) && g(2) < g(3) && g(3) < g(4), "brightens towards row 4");
});

// ------------------------------------------------------------------------------------------------ swap bracket
test("bracketPath: one bar from the top arrow to the bottom arrow, one head per arrow; none without arrows", () => {
    assert.equal(bracketPath(72, 318, 3, []), "");
    const d = bracketPath(72, 318, 3, [21, 294]);
    assert.equal((d.match(/M/g) ?? []).length, 3, "bar + two heads");
    assert.match(d, /^M\d+ \d+H/);
    assert.ok((d.match(/M0 /g) ?? []).length === 2, "each head starts at the left edge (points at the portrait)");
});

// ------------------------------------------------------------------------------------------------ item detail band
test("the item detail band is full width with three dividers; numbers right-anchored, labels past 624 dp dim, the name in Russo 22", () => {
    const runs = [
        { text: "Short Sword", x: 20, y: 101 },
        { text: "Equip", x: 160, y: 101 }, { text: "0", x: 200, y: 101, right: 205, w: 6 },
        { text: "Items", x: 230, y: 101 }, { text: "3", x: 290, y: 101, right: 295, w: 6 },
        { text: "far", x: 10, y: 10 },
    ];
    const out = [], used = new Set();
    renderDetail(part({ part: "detail", x: 0, y: 98, w: 320, h: 16 }), runs, used, out);
    const band = out.find((o) => o.key === "detail.band");
    assert.equal(band.rect.x, 0); assert.equal(band.rect.w, 320);
    assert.equal(out.filter((o) => /^detail\.div/.test(o.key)).length, 3);
    assert.equal(used.size, 5, "only the runs on the line are taken");
    const nums = out.filter((o) => /^detail\.n\d/.test(o.key));
    assert.equal(nums.length, 2);
    for (const n of nums) assert.equal(n.align, "right");
    assert.ok(out.some((o) => o.key === "detail.name"));
});

// ------------------------------------------------------------------------------------------------ lab / gym info card
const infoRuns = () => [
    { text: "Kotemon", x: 104, y: 6 },
    { text: "LV", x: 104, y: 20 }, { text: "1", x: 120, y: 20 },
    { text: "HP", x: 104, y: 32 }, { text: "40", x: 150, y: 32, right: 160, w: 10 }, { text: "/", x: 161, y: 32 }, { text: "86", x: 166, y: 32, right: 178, w: 12 },
    { text: "MP", x: 104, y: 41 }, { text: "38", x: 150, y: 41 }, { text: "/", x: 161, y: 41 }, { text: "38", x: 166, y: 41 },
];

test("readInfoRuns: the name is the top non-label run; LV / HP / MP rows read their numbers in x order", () => {
    const r = readInfoRuns(infoRuns());
    assert.equal(r.name.text, "Kotemon");
    assert.deepEqual(r.stats.map((s) => [s.id, s.values]), [["LV", ["1"]], ["HP", ["40", "86"]], ["MP", ["38", "38"]]]);
    assert.equal(r.stats[1].right, 178);
    const ph = readInfoRuns([{ text: "ーーーーー", x: 104, y: 6 }, { text: "HP", x: 104, y: 32 }, { text: "ーーーー", x: 150, y: 32 }]);
    assert.deepEqual(ph.stats[0].values, [], "placeholder rows carry no numbers");
});

test("composeInfoCard: bars from the drawn numbers, cur/max text, every run on the card used", () => {
    const runs = infoRuns(), used = new Set(), out = [];
    renderInfoCard(part({ part: "info", shape: "sr", x: 0, y: 0, w: 190, h: 60 }), 0, runs, used, out);
    const bars = out.filter((o) => o.kind === "bar");
    assert.equal(bars.length, 2);
    assert.ok(Math.abs(bars[0].ratio - 40 / 86) < 1e-9);
    assert.equal(bars[1].ratio, 1);
    assert.ok(out.some((o) => o.text === "40/86"));
    assert.ok(out.some((o) => o.text === "Kotemon"));
    assert.equal(used.size, runs.length);
});

// ------------------------------------------------------------------------------------------------ "Switch with who?"
test("switchTreePath: one bar plus an arrow per cell; empty without cells", () => {
    assert.equal(switchTreePath([], [], 30), "");
    const d = switchTreePath([10, 58, 106], [58], 30);
    assert.equal((d.match(/M/g) ?? []).length, 5);
    assert.ok(!/NaN/.test(d));
});

test("composeSwitchWindow: window plate, a frame per capsule cell, the tree as an svg path, all from the clip's layers", () => {
    const layers = [
        { x: 0, y: 0, w: 220, h: 180 },
        { x: 10, y: 5, w: 44, h: 71 }, { x: 58, y: 5, w: 44, h: 71 }, { x: 106, y: 5, w: 44, h: 71 },
        { x: 30, y: 78, w: 112, h: 24 },
        { x: 58, y: 104, w: 44, h: 71 },
    ];
    const out = [];
    renderSwitchWindow(part({ part: "switchWin", x: 160, y: 40, w: 220, h: 180, layers }), 0, out);
    assert.equal(out.filter((o) => o.part === "window").length, 1);
    assert.equal(out.filter((o) => o.part === "cell").length, 4);
    const tree = out.find((o) => o.part === "tree");
    assert.equal(tree.kind, "svg");
    assert.deepEqual([tree.vw, tree.vh], [112, 24]);
    assert.equal((tree.d.match(/M/g) ?? []).length, 1 + 3 + 1, "three arrows up, one down");
});

// ------------------------------------------------------------------------------------------------ shop "Equip who?"
test("shopDetailRects: name | stats on the top row, the price plate under the right end, split at the clip's tall layers", () => {
    const L = [{ x: 0, y: 0, w: 60, h: 20 }, { x: 60, y: 0, w: 40, h: 20 }, { x: 100, y: 0, w: 60, h: 34 }, { x: 160, y: 0, w: 40, h: 34 }];
    assert.deepEqual(shopDetailRects(L), [
        { x: 0, y: 0, w: 100, h: 20, shape: "ch" },
        { x: 100, y: 0, w: 100, h: 20, shape: "ch" },
        { x: 160, y: 20, w: 40, h: 14, shape: "sl" },
    ]);
    assert.deepEqual(shopDetailRects([{ x: 0, y: 0, w: 80, h: 20 }]), [{ x: 0, y: 0, w: 80, h: 20, shape: "ch" }], "no split = one plate");
    assert.deepEqual(shopDetailRects([]), []);
});

test("composeArrows: the stat-change token becomes an orange chevron, never raw text", () => {
    const runs = [{ text: "48", x: 50, y: 120 }, { text: "[arrow-right]", x: 70, y: 120 }, { text: "62", x: 90, y: 120 }];
    const used = new Set(), out = [];
    renderArrows(runs, used, out);
    assert.equal(out.length, 1);
    assert.equal(out[0].kind, "chevron");
    assert.ok(used.has(runs[1]) && !used.has(runs[0]));
    const page = renderWindowPage({ parts: [], runs });
    assert.ok(!page.some((o) => o.text === "[arrow-right]"));
    assert.equal(page.filter((o) => o.kind === "chevron").length, 1);
});

test("renderWindowPage: the shop cursor frame is corner brackets in the cycle colour of its palette row", () => {
    const out = renderWindowPage({ parts: [part({ part: "pickHl", layer: "over", x: 10, y: 150, w: 90, h: 73, row: 4 })], runs: [] });
    const c = out.find((o) => o.kind === "corners");
    assert.equal(c.color, cyclePulse(4));
    assert.deepEqual([c.rect.x, c.rect.y, c.rect.w, c.rect.h], [10, 150, 90, 73]);
});

// ------------------------------------------------------------------------------------------------ stripe field
test("stripesGradient: one period is always 24 dp light + 48 dp dark, and a full period of scroll gives the same field (no seam)", () => {
    const d = 3, P = 72 * d;
    const stops = (g) => [...g.matchAll(/(var\(--c-stripe(?:-dark)?\)) ([\d.]+)(?:px)? ([\d.]+)px/g)].map((m) => [m[1].includes("dark") ? "D" : "L", +m[2], +m[3]]);
    for (const scroll of [0, 1, 7.5, 13, 16.9, 40, 123.4]) {
        const s = stops(stripesGradient(scroll, d));
        const light = s.filter((x) => x[0] === "L").reduce((a, x) => a + x[2] - x[1], 0);
        assert.ok(Math.abs(light - 24 * d) < 0.05, `light width at scroll ${scroll}: ${light}`);
        assert.ok(Math.abs(s[s.length - 1][2] - P) < 0.01, "the period ends at 72 dp");
    }
    const period = 24 / Math.SQRT2;                     // native scroll that moves the field one 72 dp period along the 135 degree axis
    assert.equal(stripesGradient(5 + period, d), stripesGradient(5, d));
});

// ------------------------------------------------------------------------------------------------ the C2 picker (alloy)
test("composePausePage: Concept B C2 picker card list - rounded cards, Safety Orange focused card + yellow orb, concentric portrait ring", () => {
    const run = (text, x, y, o = {}) => ({ text, x, y, w: 40, kind: 1, ...o });
    const cardRuns = (y, name) => [run(name, 50, y + 2), run("LV", 10, y + 11, { kind: 3 }), run("1", 30, y + 11, { right: 36 }),
        run("HP", 10, y + 20, { kind: 3 }), run("80", 60, y + 20, { right: 70 }), run("80", 90, y + 20, { right: 100 }),
        run("MP", 10, y + 29, { kind: 3 }), run("40", 60, y + 29, { right: 70 }), run("40", 90, y + 29, { right: 100 })];
    const parts = [part({ part: "backdrop", x: 0, y: 0, w: 320, h: 240 }), part({ part: "header", x: 34, y: 13, w: 200, h: 22 }), part({ part: "footer", x: 0, y: 194, w: 320, h: 38 })];
    for (const y of [17, 63, 109]) parts.push(part({ part: "card", x: 0, y, w: 160, h: 42 }), part({ part: "portrait", x: 156, y: y + 2, w: 42, h: 42 }));
    parts.push(part({ part: "highlight", x: 0, y: 63, w: 160, h: 42, row: 0 }));
    const runs = [run("Choose Digimon", 120, 13), run("Change formation", 80, 198), ...cardRuns(17, "Kotemon"), ...cardRuns(63, "Renamon"), ...cardRuns(109, "Patamon")];
    const out = composePausePage({ parts, runs }, { word: "PARTY" });
    const card = (i) => out.find((d) => d.key === `card${i}.plate`);
    assert.deepEqual([0, 1, 2].map((i) => card(i).shape), ["card", "card", "card"], "Concept B rounded party cards");
    assert.equal(card(1).edge, "var(--c-focus)");
    assert.equal(card(1).nb, true, "the rounded card must not bleed to the screen edge");
    assert.ok(Math.abs(card(1).rect.x - card(0).rect.x - (28 - 12) / 3) < 1e-9, "the focused card shifts 16 dp right of a plain one");
    assert.deepEqual(out.filter((d) => /^card\d\.(orb|bracket)$/.test(d.key)).map((d) => d.key).sort(), ["card1.orb"]);
    assert.equal(out.find((d) => d.key === "card1.name").color, "var(--c-gold)");
    assert.equal(out.find((d) => d.key === "card0.name").color, null);
    const win = out.find((d) => d.key === "card1.portrait");
    assert.equal(win.kind, "icon", "concentric circular SVG portrait ring");
    assert.match(win.svg, /#ff6a00/, "focused portrait ring turns Safety Orange");
    assert.ok(Math.abs(win.rect.x + win.rect.w / 2 - (156 + 21)) < 1e-9 && Math.abs(win.rect.y + win.rect.h / 2 - (63 + 2 + 21)) < 1e-9, "the ring is centred on the game's portrait");
    assert.match(out.find((d) => d.key === "card0.portrait").svg, /#00c8ff/, "plain portrait ring is electric cyan");
    const hp = out.find((d) => d.key === "card0.hpbar"), mp = out.find((d) => d.key === "card0.mpbar");
    assert.deepEqual([hp.segs, mp.segs], [10, undefined], "HP segmented, MP smooth");
    assert.equal(out.some((d) => d.part === "wall"), false, "the picker has no wall");
    assert.deepEqual([out.find((d) => d.key === "header.plate").shape, out.find((d) => d.key === "footer.plate").shape], ["sl", "band"]);
});
