// Look C story 5.9: the battle pickers run on the kit -- the picker rows are KP-2 blade rows, the picker
// selector keys are KP-8 keycaps and the Tag partner HP / MP boxes are KP-5 bars. The old C8 key box, row
// chevron and chip box are gone from these rows, and a full-screen picker (state 13 DV, state 15 DNA) no
// longer clears its panels against a ring it does not draw.
import test from "node:test";
import assert from "node:assert/strict";
import { composeBattle, BATTLE } from "../web/ui-c/battlehud.js";

const part = (name, x, y, w, h, o = {}) => ({ part: name, x, y, bx: 0, by: 0, w, h, rel: { a: 1, d: 1, e: 0, f: 0 }, ...o });
const run = (text, x, y, o = {}) => ({ text, x, y, kind: 1, clut: 0, face: null, right: null, w: text.length * 6, ...o });
const num = (text, right, y) => run(text, right - text.length * 5, y, { kind: 3, right, w: text.length * 5 });
const focus = (x, y) => part("focus", x, y, 12, 12);
const byPart = (out, p) => out.filter((d) => d.part === p);
const byKey = (out, k) => out.find((d) => d.key === k);
const data = (st) => part("battleData", 0, 0, 0, 0, { st, name: "Kotemon", level: 12, hp: 640, maxHp: 999, mp: 420, maxMp: 999, gauge: 500, maxGauge: 1000, others: [], enemy: { name: "Kunemon", level: 1, hp: 90, maxHp: 90 } });

test("Tag partner rows: KP-8 keycaps, KP-2 rows and KP-5 HP / MP tracks (one lit key and one focus mark per picked row)", () => {
    const parts = [part("tagRow", 16, 77, 186, 31, { by: -3 }), part("tagRow", 16, 109, 186, 31, { by: -3 }), focus(17, 78)];
    const runs = [
        run("Kotemon", 36, 77), run("HP", 108, 78, { kind: 3 }), num("86", 152, 78), run("/", 153, 78, { kind: 3 }), num("90", 187, 78),
        run("MP", 108, 92, { kind: 3 }), num("38", 152, 92), run("/", 153, 92, { kind: 3 }), num("40", 187, 92),
        run("Agumon", 36, 109), run("HP", 108, 110, { kind: 3 }), num("0", 152, 110), run("/", 153, 110, { kind: 3 }), num("90", 187, 110),
        run("MP", 108, 124, { kind: 3 }), num("20", 152, 124), run("/", 153, 124, { kind: 3 }), num("40", 187, 124),
    ];
    const out = composeBattle({ parts, runs });
    const keys = byPart(out, "keycap");
    assert.equal(keys.length, 2, "one KP-8 key per partner row");
    assert.deepEqual(keys.map((k) => k.edge), ["var(--c-focus)", "var(--c-key-edge)"], "the picked row's key is lit, the other keeps the key hairline");
    assert.deepEqual(keys.map((k) => k.body), ["var(--c-focus-body)", "var(--c-key-body)"]);
    const rows = byPart(out, "tagRow");
    assert.deepEqual(rows.map((r) => r.shape), ["bl", "row"], "KP-2: the focused blade and the plain row");
    assert.deepEqual(rows.map((r) => !!r.focus), [true, false], "only the marker row carries the focus mark");
    assert.equal(byPart(out, "keyBox").length, 0, "no C8 key box");
    assert.equal(byPart(out, "rowChevron").length, 0, "no C8 row chevron");
    assert.equal(byPart(out, "tagStats").length, 0, "no C8 chip box");
    const hp = byPart(out, "tagHp"), mp = byPart(out, "tagMp");
    assert.deepEqual(hp.map((b) => +b.ratio.toFixed(4)), [+(86 / 90).toFixed(4), 0], "HP ratios from the game's own numbers");
    assert.deepEqual(mp.map((b) => +b.ratio.toFixed(4)), [+(38 / 40).toFixed(4), +(20 / 40).toFixed(4)]);
    assert.equal(hp[0].color, "var(--c-hp)"); assert.equal(mp[0].color, "var(--c-mpbar)");
    assert.equal(hp[0].track, "var(--c-track)");
    const text = Object.fromEntries(out.filter((d) => d.kind === "text").map((d) => [d.text, d]));
    assert.equal(text.Kotemon.color, "var(--c-orange-ink)", "the picked row's label is gold");
    assert.equal(text.Agumon.color, null);
});

test("tech / item list rows: the 12 x 12 selector key is a KP-8 keycap and the row is the KP-2 row", () => {
    const layers = [{ x: 0, y: 0, w: 154, h: 113 }, ...[0, 1, 2].map((i) => ({ x: 6, y: 7 + 14 * i, w: 12, h: 12 })), ...[0, 1, 2].map((i) => ({ x: 6, y: 19 + 14 * i, w: 132, h: 1 }))];
    const out = composeBattle({ parts: [part("listWin", 8, 62, 154, 113, { layers }), focus(14, 83)], runs: [run("Hot Head", 42, 69), run("Blaze", 42, 83), num("20", 150, 83)] });
    const keys = byPart(out, "keycap");
    assert.equal(keys.length, 3, "one selector key per list row");
    assert.deepEqual(keys.map((k) => k.edge), ["var(--c-key-edge)", "var(--c-focus)", "var(--c-key-edge)"]);
    const rows = byPart(out, "listRow");
    assert.deepEqual(rows.map((r) => r.shape), ["row", "bl", "row"]);
    assert.deepEqual(rows.map((r) => !!r.focus), [false, true, false]);
    assert.equal(byPart(out, "keyBox").length, 0);
});

test("DNA species strip: the KP-2 blade row with the one focus mark, not the C8 slanted strip", () => {
    const out = composeBattle({ parts: [data(15), part("strip", 164, 158, 142, 16), focus(170, 160)], runs: [run("Agumon", 188, 160)] });
    const strip = byPart(out, "strip");
    assert.equal(strip.length, 1);
    assert.equal(strip[0].shape, "bl");
    assert.equal(strip[0].focus, true);
    assert.equal(byPart(out, "ring").length, 0, "a whole-screen picker draws no party rings");
});

test("full-screen DV picker (state 13): the form rows are KP-2 blades and there is no dock or ring", () => {
    const parts = [data(13), ...[0, 1, 2, 3].map((i) => part("cmdRow", 167, 146 + 19 * i, 144, 19, { by: -3, base: 36 })), focus(168, 165)];
    const runs = ["Agumon", "Greymon", "MetalGreymon", "WarGreymon"].map((t, i) => run(t, 187, 146 + 19 * i));
    const out = composeBattle({ parts, runs });
    const rows = byPart(out, "cmdRow");
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map((r) => r.shape), ["row", "bl", "row", "row"]);
    assert.equal(byPart(out, "dock").length, 0);
    assert.equal(byPart(out, "ring").length, 0);
    assert.equal(byPart(out, "keyBox").length, 0);
});

test("full-screen pickers do not shift their panels away from a ring they do not draw", () => {
    const panel = () => part("statPanel", 20, 100, 40, 20);
    const dv = composeBattle({ parts: [data(13), panel()], runs: [] });
    const battle = composeBattle({ parts: [data(3), panel()], runs: [] });
    assert.equal(byPart(dv, "statPanel")[0].rect.x, 20, "state 13 has no ring: the panel stays at the game's x");
    assert.ok(byPart(battle, "statPanel")[0].rect.x > 20, "in a battle with a ring the panel still clears it");
    assert.ok(BATTLE.rowH > 0);
});

test("Tag list on the wheel: the rows read top to bottom by the game's y, whatever order the game drew them in (B114)", () => {
    // the lower partner row is drawn FIRST; the marker sits in the upper row, so the upper row is first in the list and is the focused one
    const parts = [data(11), part("tagRow", 16, 109, 186, 31, { by: -3 }), part("tagRow", 16, 77, 186, 31, { by: -3 }), focus(17, 78)];
    parts[0].others = [{ name: "Monmon", level: 4, hp: 80, maxHp: 80 }, { name: "Kumamon", level: 5, hp: 90, maxHp: 90 }];
    const runs = [
        run("Kumamon", 36, 109), run("HP", 108, 110, { kind: 3 }), num("90", 152, 110), run("/", 153, 110, { kind: 3 }), num("90", 187, 110),
        run("Monmon", 36, 77), run("HP", 108, 78, { kind: 3 }), num("80", 152, 78), run("/", 153, 78, { kind: 3 }), num("80", 187, 78),
    ];
    const list = composeBattle({ parts, runs }).find((d) => d.key === "dock.list");
    assert.ok(list, "the Tag list is one dock list");
    assert.deepEqual(list.words.map((w) => w.t), ["Monmon", "Kumamon"], "top row first");
    assert.equal(list.on, 0, "the marker row is the first one");
    // the cursor moves down: the marker lands in the lower row and the focus follows it
    const down = composeBattle({ parts: [data(11), parts[1], parts[2], focus(17, 110)], runs }).find((d) => d.key === "dock.list");
    assert.deepEqual(down.words.map((w) => w.t), ["Monmon", "Kumamon"]);
    assert.equal(down.on, 1, "the focus follows the marker down");
});
