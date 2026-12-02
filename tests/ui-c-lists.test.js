// Look C kit T3 (web/ui-c): paged lists and grids -- list sizes, page slots, the pager, the shared base parts, sheet pieces kept as art,
// and the pause-home test that keeps the back path in look C. Pure: no browser, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findPager, pageRows } from "../web/ui-c/read-list.js";
import { KP13 } from "../web/ui-c/kit-parts.js";
import { N, ID, rowPlate, cursor, corners, typeWord, badgeText, tokenLine, stripes } from "../web/ui-c/base.js";
import { CLAIMS, claimFor, isPauseHome } from "../web/ui-c/claims.js";
import { artPieces, begin, clipHook, end, flushArt, moveArt } from "../web/ui-c/capture.js";
import { readSource } from "./helpers/source.js";

const run = (text, x, y, o = {}) => ({ text, x, y, ...o });

// ------------------------------------------------------------------------------------------------ list sizes (C3)
test("C3 sizes: window -6 / 96 / 1292, rows 40 apart from 116, cells 372 x 32 in columns 248 / 660, the 8-row window is 408 tall", () => {
    assert.deepEqual([KP13.win.x, KP13.win.y, KP13.win.w], [-6, 96, 1292]);
    assert.deepEqual([KP13.firstTop, KP13.pitch, KP13.cellW, KP13.cellH], [116, 40, 372, 32]);
    assert.deepEqual([...KP13.cols], [248, 660]);
    assert.equal(KP13.win.headH + KP13.win.rowH * 8, 408);
});

test("pageRows: the rows of the game's page decide the window height; the pager ends them", () => {
    const lines = [0, 1, 2, 3, 4, 5, 6, 7].flatMap((r) => [{ part: "rowLine", x: 41, y: 37 + 14 * r }, { part: "rowLine", x: 172, y: 37 + 14 * r }]);
    assert.equal(pageRows(lines, 156).rows, 8);
    assert.deepEqual(pageRows([], 156), { rows: 0, x0: 0, y0: 0 });
    assert.equal(pageRows(lines.slice(0, 8), 100).rows, 4);
});

// ------------------------------------------------------------------------------------------------ the pager
test("findPager: 'n' + '/' + 'm' runs on one line; runs already used are never taken", () => {
    const runs = [run("1", 100, 200, { w: 6 }), run("/", 107, 200, { w: 6 }), run("27", 114, 200, { w: 12 })];
    const pg = findPager(runs);
    assert.equal(pg.total, "27");
    assert.equal(findPager(runs, new Set([runs[0]])), null);
});

test("moveArt: the art the game drew inside a rect is drawn at the C3 spot (top-left at `to`, scaled), the rest where the game put it", () => {
    const ctx = { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) };
    const calls = [];
    const art = { setTransform: (...a) => calls.push(a), imageSmoothingEnabled: true };
    const pack = { name: "cmfont", ids: { 95: { layers: [{ dx: 0, dy: 0, w: 12, h: 12 }] }, 96: { layers: [{ dx: 0, dy: 0, w: 12, h: 12 }] } } };
    begin("t", ctx, { a: 1, d: 1, e: 0, f: 0 }, () => art);
    let drew = 0;
    clipHook(ctx, pack, 95, 41, 37, () => { drew++; });
    clipHook(ctx, pack, 96, 100, 100, () => { drew++; });
    moveArt({ x: 40, y: 36, w: 14, h: 14 }, { x: 10, y: 20 }, 2 / 3);
    const s = end(true);
    assert.equal(drew, 0, "icons are kept until flushArt (a composer may move them)");
    flushArt(s);
    assert.equal(drew, 2);
    assert.deepEqual(calls[1], [1, 0, 0, 1, 0, 0], "the second one stays where the game put it");
    const m = calls[0];
    near(m[0], 2 / 3); near(m[3], 2 / 3);
    near(m[4] + m[0] * 41, 10, 1e-6); near(m[5] + m[3] * 37, 20, 1e-6);      // the icon's top-left (41, 37) lands on (10, 20)
});

// ------------------------------------------------------------------------------------------------ the shared base parts
test("rowPlate: the focused row is the amber blade with its ENTER hint, a plain row has the navy under-edge on the body", () => {
    const on = rowPlate("r", { x: 0, y: 0, w: 10, h: 4 }, true), off = rowPlate("r", { x: 0, y: 0, w: 10, h: 4 }, false);
    assert.equal(on.shape, "bl"); assert.equal(on.edge, "var(--c-focus)"); assert.equal(on.body, null);
    assert.equal(on.hint, true, "the focused row carries the small ENTER hint");
    assert.equal(off.shape, "row"); assert.equal(off.edge, "var(--c-under)"); assert.equal(off.body, "var(--c-body)");
});

test("cursor: the gold orb on its amber bracket follows the game's glyph pose; the hidden pose gives no part", () => {
    const c = cursor("c", "[enter]", 50, 20);
    assert.equal(c.kind, "orb");
    near(c.rect.w, N(24)); near(c.rect.h, N(68));
    near(c.rect.x + c.rect.w / 2, 50); near(c.rect.y + c.rect.h / 2, 20);
    assert.equal(c.fill, "var(--c-focus)");
    assert.equal(cursor("c", "[space2]", 50, 20), null);
});

test("corners, stripes and typeWord: one shape each; the bag's darker word colour is an option, not a copy", () => {
    assert.equal(corners("k", { x: 0, y: 0, w: 1, h: 1 }).layer, "over");
    assert.equal(stripes(12).scroll, 12);
    assert.equal(typeWord("t", "ITEMS", { x: 0, y: 0, w: 1, h: 1 }).color, undefined);
    assert.equal(typeWord("t", "ITEMS", { x: 0, y: 0, w: 1, h: 1 }, ID, 150, "var(--c-type-deep)").color, "var(--c-type-deep)");
});

test("badgeText / tokenLine: a '[triangle] Button:Back' run becomes a round badge + text, never the raw token", () => {
    assert.deepEqual(badgeText("[triangle] Button:Back"), { badge: "[triangle]", txt: "Button:Back" });
    const out = [];
    tokenLine("k", "[triangle] Button:Back", 10, 10, ID, out);
    assert.equal(out.length, 2);
    assert.equal(out[0].kind, "icon");
    assert.ok(!JSON.stringify(out[1]).includes("[triangle]"));
});

// ------------------------------------------------------------------------------------------------ sheet pieces kept as art
test("artPieces: only the sheet pieces of the listed sizes (the element cubes, 16 x 16) stay art", () => {
    const layers = [{ w: 200, h: 40 }, { w: 16, h: 16 }, { w: 16, h: 8 }, { w: 16, h: 16 }];
    assert.equal(artPieces(layers, [[16, 16]]).length, 2);
    assert.deepEqual(artPieces(undefined, [[16, 16]]), []);
});

test("claims: the folder rows keep their cubes (artSizes), the album card back stays art on a C frame, the shop L1 arrow is a chip", () => {
    for (const id of [64, 65, 66, 68]) assert.deepEqual(claimFor("stcdsp", id).artSizes, [[16, 16]]);
    assert.equal(claimFor("stalbm", 6)?.keepArt, true);
    assert.equal(claimFor("stshop", 16)?.part, "pageChip");
    assert.equal(claimFor("sttrng3", 35)?.part, "hint", "the drill description plate is a C plate");
    assert.ok(Object.isFrozen(CLAIMS.stcdsp));
});

test("clipHook with artSizes: the frame becomes a part and only the cube pieces are drawn, in their own pixels", () => {
    const ctx = { getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }) };
    const drawn = [];
    const art = { setTransform() {}, drawImage: (...a) => drawn.push(a), imageSmoothingEnabled: true };
    const pack = {
        name: "stcdsp", img: { id: "sheet" },
        ids: { 65: { layers: [{ x: 0, y: 0, dx: 0, dy: 0, w: 200, h: 40 }, { x: 300, y: 10, dx: 12, dy: 20, w: 16, h: 16 }] } },
    };
    begin("t", ctx, { a: 1, d: 1, e: 0, f: 0 }, () => art);
    const took = clipHook(ctx, pack, 65, 5, 7, () => assert.fail("the whole clip is never drawn"));
    const s = end();
    assert.equal(took, true);
    assert.equal(s.parts.length, 1); assert.equal(s.parts[0].part, "folder");
    assert.deepEqual(drawn, [[pack.img, 300, 10, 16, 16, 17, 27, 16, 16]]);
    assert.equal(s.unclaimed.length, 0);
});

// ------------------------------------------------------------------------------------------------ back path (user rule 1)
const sprite = (id, x, y, dir = 0x2860000) => ({ method: "drawSprite", args: [dir, id, x, y] });
test("isPauseHome: backing out keeps look C -- the diamond backdrop (ststat 29) under the home does not hide it", () => {
    const home = [sprite(21, 0, 17), sprite(264, 168, 40), sprite(26, 0, 158)];
    assert.equal(isPauseHome([sprite(29, 0, 0, 0x4040000), ...home]), true, "the game keeps drawing the backdrop on the way back");
    assert.equal(isPauseHome([...home, sprite(22, 0, 30)]), false, "the portrait plates mark a sidebar page (items categories)");
});

test("pickPauseScreen decides from the frame only: the page the menu was opened on is not a test", () => {
    const src = readSource(new URL("../web/ui-c/screens.js", import.meta.url));
    assert.match(src, /export function pickPauseScreen\(calls, _entry\)/);
    assert.match(src, /if \(isPauseHome\(calls\)\) return \{ id: "home"/);
});

test("VRAM pictures (card faces, drill pictures) go through the look C art hook", () => {
    const src = readSource(new URL("../web/native-screen-render.js", import.meta.url));
    assert.match(src, /artHook\(ctx, \(c\) => options\.paintPrim\(c, d\.call\)\)/);
});

function near(a, b, eps = 1e-9) { assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`); }
