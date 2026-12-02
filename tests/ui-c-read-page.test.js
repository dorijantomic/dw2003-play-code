// Look C reader M-8 (the full-page model, name entry first): claims and runs in, plain data out. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readNameEntry, runSegments, keyCells, slotRects, lineArt, NAME_GEOM } from "../web/ui-c/read-page.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, extra = {}) => ({ part: name, x, y, rel: IDENTITY, ...extra });
const clip = (name, x, y, w, h, extra = {}) => part(name, x, y, { w, h, bx: 0, by: 0, ...extra });
const run = (text, x, y, extra = {}) => ({ text, kind: 2, clut: 0, x, y, right: null, glyphs: [], ...extra });
const grun = (text, x, y, pitch, extra = {}) => run(text, x, y, { glyphs: [...text].map((ch, k) => ({ ch, x: x + pitch * k })), ...extra });

const KB_LAYERS = [
    { x: 18, y: 6, w: 72, h: 54 }, { x: 18, y: 60, w: 72, h: 54 }, { x: 18, y: 114, w: 72, h: 18 },
    { x: 96, y: 6, w: 72, h: 54 }, { x: 96, y: 60, w: 72, h: 54 }, { x: 96, y: 114, w: 72, h: 18 },
    { x: 174, y: 6, w: 72, h: 54 }, { x: 0, y: 0, w: 266, h: 4 },
];
const DEL = 60;
const chooserParts = () => [
    clip("pickRow", 20, 52, 160, 42), clip("pickRow", 20, 95, 160, 42), clip("pickCursor", 16, 48, 162, 46),
];
const parts = () => [
    clip("nameSlots", 75, 64, 57, 20, { layers: [{ x: 0, y: 0, w: 20, h: 20 }, { x: 19, y: 0, w: 20, h: 20 }, { x: 38, y: 0, w: 20, h: 20 }] }),
    clip("slotCursor", 75 + 38, 64, 20, 20),
    part("keyboard", 29, 84, { w: 266, h: 139, layers: KB_LAYERS }),
    part("keyCursor", 47, 90, { w: 16, h: 18 }),
    part("keyButton", 203, 153, { w: 72, h: 19, id: `${DEL}#4`, base: DEL }),
    part("keyButton", 203, 153, { w: 72, h: 19, id: `${DEL}`, base: DEL }),
    part("keyButton", 20, 153, { w: 72, h: 19, id: 45, base: 45 }),
];
const chooserRuns = () => [run("Kotemon", 24, 56), run("Renamon", 24, 99)];
const runs = () => [
    grun("KOT", 75, 64, 19),
    grun("K", 47, 91, 14), grun("LMNOP", 47, 109, 14),
];

test("read: the chooser's names and the row under the game's cursor frame", () => {
    const model = readNameEntry({ parts: chooserParts(), runs: chooserRuns() });
    assert.deepEqual(model.chooser.map((r) => r.name), ["Kotemon", "Renamon"]);
    assert.deepEqual(model.chooser.map((r) => r.focus), [true, false]);
});

test("read: the slot letters come from the glyph x, with exactly one slot focused (slot 2)", () => {
    const model = readNameEntry({ parts: parts(), runs: runs() });
    assert.deepEqual(model.slots.map((s) => s.letter), ["K", "O", "T"]);
    assert.equal(model.slots.filter((s) => s.focus).length, 1);
    assert.equal(model.slots.find((s) => s.focus).index, 2);
});

test("read: the key glyphs come from the key cells, with exactly one key focused (K)", () => {
    const model = readNameEntry({ parts: parts(), runs: runs() });
    const focused = model.keys.filter((k) => k.focus);
    assert.equal(focused.length, 1);
    assert.equal(focused[0].glyph, "K");
    assert.equal(model.keys.filter((k) => k.glyph).length, 6);
});

test("read: the DEL button drawn twice is the focused button; the others are not", () => {
    const model = readNameEntry({ parts: parts(), runs: runs() });
    const focused = model.buttons.filter((b) => b.focus);
    assert.equal(focused.length, 1);
    assert.equal(focused[0].part.base, DEL);
    assert.equal(model.buttons.length, 2, "one button per position");
});

test("read: no claims gives empty lists, no focus and never throws", () => {
    const model = readNameEntry({ parts: [], runs: [] });
    assert.deepEqual(model.chooser, []);
    assert.deepEqual(model.slots, []);
    assert.deepEqual(model.keys, []);
    assert.deepEqual(model.buttons, []);
    assert.deepEqual(model.usedRuns, []);
    assert.equal(model.backdrop, null);
});

test("helpers: run segments, key cells, slot rects and line art stay the reader's", () => {
    const segs = runSegments(grun("[x] Save   [t] Back", 20, 206, 6));
    assert.deepEqual(segs.map((s) => s.text), ["[x] Save", "[t] Back"]);
    const cells = keyCells(part("keyboard", 29, 84, { layers: KB_LAYERS }));
    assert.equal(cells.length, 85);
    const slots = slotRects(clip("nameSlots", 75, 64, 57, 20, { layers: [{ x: 0, y: 0, w: 20, h: 20 }, { x: 19, y: 0, w: 20, h: 20 }] }));
    assert.deepEqual(slots[1].rect, { x: 94, y: 64, w: NAME_GEOM.slotW, h: NAME_GEOM.slotH });
    const art = lineArt({ layers: [{ x: 11, y: 99, w: 100, h: 2 }, { x: 111, y: 99, w: 100, h: 2 }, { x: 8, y: 43, w: 120, h: 15 }] });
    assert.deepEqual(art.rows, [{ x: 11, y: 99, w: 200, h: 2 }]);
    assert.equal(art.boxes.length, 1);
});
