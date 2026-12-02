// Look C reader M-7 (the messages: C6 balloon + system band, C6b place card, the help topic band): the reader turns the scope's claims
// and runs into plain data. No placement, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { TAILS, tailGeometry, moreBox, bandRects, balloonBody, readMessage, readBandWindow, readPlaceCard } from "../web/ui-c/read-message.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, w, h, extra = {}) => ({ part: name, x, y, w, h, bx: 0, by: 0, rel: IDENTITY, ...extra });
const run = (text, x, y, extra = {}) => ({ text, kind: 0, clut: 0, x, y, right: null, glyphs: [], ...extra });
const texts = (runs) => runs.map((r) => r.text);

test("read: a balloon with two cap pieces, a bottom tail, a name and two lines, and no focus", () => {
    const parts = [part("balloonCap", 137, 17, 111, 63), part("balloonCap", 248, 17, 13, 63), part("balloonTail", 232, 75, 20, 16, { base: 3 }), part("more", 248, 50, 5, 20, { box: [0, 10, 5, 10] })];
    const runs = [run("Junior", 143, 20, { kind: 2 }), run("Hello there,", 150, 33), run("Kid.", 150, 47)];
    const m = readMessage({ parts, runs });
    assert.deepEqual(m.body, { x: 137, y: 17, w: 122, h: 61 });
    assert.equal(m.tail.side, "bottom");
    assert.equal(m.name.text, "Junior");
    assert.deepEqual(texts(m.lines), ["Hello there,", "Kid."]);
    assert.equal(m.focus, null);
    assert.equal(m.bands.length, 0);
    assert.equal(m.more.length, 1, "the more marker is kept for the render");
    assert.equal(m.usedRuns.length, 3, "the name and both lines are used");
});

test("read: a band of two halves joined, its lines and a legacy band name", () => {
    const parts = [part("msgBand", 160, 166, 160, 60), part("msgBand", 0, 166, 160, 60)];
    const runs = [run("You got a Meat.", 18, 176), run("Wow.", 18, 190)];
    const m = readMessage({ parts, runs });
    assert.equal(m.body, null);
    assert.equal(m.bands.length, 1, "the touching halves are one band");
    assert.deepEqual(m.bands[0].rect, { x: 0, y: 166, w: 320, h: 60 });
    assert.deepEqual(texts(m.bands[0].lines), ["You got a Meat.", "Wow."]);
    assert.equal(m.bandName, null, "no owner name, no tab");
    assert.equal(m.focus, null);
    assert.equal(readMessage({ parts, runs }, { name: "Sign" }).bandName.text, "Sign");
});

test("read: the band halves' wipe matrix gives each half's own rect (not one joined band)", () => {
    const wiping = [part("msgBand", 160, 166, 160, 60, { rel: { a: 0.5, d: 1, e: 160, f: 0 } }), part("msgBand", 0, 166, 160, 60, { rel: { a: 0.5, d: 1, e: 0, f: 0 } })];
    assert.deepEqual(bandRects(wiping).map((b) => b.r), [{ x: 0, y: 166, w: 80, h: 60 }, { x: 240, y: 166, w: 80, h: 60 }]);
    const m = readMessage({ parts: wiping, runs: [] });
    assert.deepEqual(m.bands.map((b) => b.rect), [{ x: 0, y: 166, w: 80, h: 60 }, { x: 240, y: 166, w: 80, h: 60 }]);
});

test("reader keeps the pure geometry: tails, the body union and the more box", () => {
    assert.deepEqual([TAILS[3].side, TAILS[3].tip, TAILS[6].side, TAILS[6].tip], ["bottom", "left", "top", "right"]);
    const body = { x: 138, y: 17, w: 121, h: 61 };
    const t3 = tailGeometry(3, { x: 232, y: 75, w: 20, h: 16 }, body);
    assert.deepEqual(t3.tip, [235, 91]);
    assert.equal(tailGeometry(9, { x: 0, y: 0, w: 1, h: 1 }, body), null);
    assert.deepEqual(balloonBody([part("balloonCap", 137, 17, 111, 63), part("balloonCap", 248, 17, 13, 63)]), { x: 137, y: 17, w: 122, h: 61 });
    assert.deepEqual(moreBox(part("more", 248, 50, 5, 20, { box: [0, 10, 5, 10] })), { x: 248, y: 60, w: 5, h: 10 });
    assert.deepEqual(moreBox(part("more", 291, 214, 12, 12)), { x: 291, y: 214, w: 12, h: 12 });
});

test("read: the help topic band reads the runs in a window rect in reading order", () => {
    const win = part("question", 0, 172, 320, 50, { layer: "over" });
    const b = readBandWindow(win, [run("to use it.", 18, 190), run("Press the button", 18, 176), run("elsewhere", 10, 10)]);
    assert.deepEqual(texts(b.lines), ["Press the button", "to use it."]);
    assert.deepEqual(b.rect, { x: 0, y: 172, w: 320, h: 50 });
});

test("read: the place card's quads, its two names and the plate the area name sits in", () => {
    const quads = [
        { x: 0, y: 66, w: 320, h: 31, colour: [0, 0, 128] }, { x: 125, y: 16, w: 116, h: 31, colour: [0, 0, 128] },
        { x: 27, y: 0, w: 9, h: 240, colour: [62, 62, 200] },
    ];
    const m = readPlaceCard({ runs: [run("Kusanagi", 128, 26), run("Street Corner", 40, 68)] }, { quads });
    assert.equal(m.quads.length, 3);
    assert.deepEqual(m.names.map((n) => n.text), ["Kusanagi", "Street Corner"]);
    assert.deepEqual(m.plates.map((q) => [q.x, q.w]), [[125, 116], [27, 9]], "the narrow plates the area name may sit in, not the full-width band");
    assert.deepEqual(readPlaceCard({ runs: [] }, { quads: [], names: [{ text: "Park", x: 128, y: 26 }] }).names.map((n) => n.text), ["Park"]);
});

test("read: no claims gives an empty model and never throws", () => {
    const m = readMessage({ parts: [], runs: [] });
    assert.equal(m.body, null);
    assert.equal(m.name, null);
    assert.deepEqual(m.lines, []);
    assert.deepEqual(m.bands, []);
    assert.equal(m.bandName, null);
    assert.equal(m.focus, null);
});
