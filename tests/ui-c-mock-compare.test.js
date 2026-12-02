// tools/ui-mock-compare.mjs (story 4.6, B128): the lab id -> mock table is complete for every non-pixel id, and the pure compare grades
// boxes by design identity (card0, row3, cell0.4, key17...), never by kind+order: a family mock part the screen does not draw is "not
// drawn here", a screen with no shared identity is "not compared" (never inside), and a gap in a drawn slot group is a missing part.
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { LAB_SCREENS } from "../web/ui-lab-screens.js";
import { MOCK_OF, TOLERANCE, JSON_OUT, compareRects, identifyMock, identifyOverlay } from "../tools/ui-mock-compare.mjs";

const rect = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
const mock = (id, name, kind, box) => ({ id, name, kind, rect: box });
const overlay = (id, key, kind, box) => ({ id, key, kind, rect: box });

test("every non-pixel lab id has one MOCK_OF entry, and the five story-6.1 rows are in it", () => {
    const ids = LAB_SCREENS.filter((r) => r.task !== "pixel").map((r) => r.id);
    assert.equal(ids.length, 91, "91 scripted non-pixel rows: the tree now marks assetmode pixel (B108), the 92nd mapped row; the dna row was 86 -> 92");
    for (const id of ids) assert.match(MOCK_OF[id] ?? "", /^C[1-8]b?$/, id + " has a mock render file");
    for (const id of ["gymResult", "battleWon", "savequad", "status", "cardalbum"]) assert.ok(MOCK_OF[id], id + " has an entry (story 6.1 rows)");
});

test("MOCK_OF has no extra entry: every key is a non-pixel lab id, and pixel ids need none", () => {
    const ids = new Set(LAB_SCREENS.filter((r) => r.task !== "pixel").map((r) => r.id));
    for (const id of Object.keys(MOCK_OF)) assert.ok(ids.has(id) || id === "assetmode", id + " is a non-pixel lab id (assetmode is kept mapped as the known pixel exception, B108)");
    assert.equal(Object.keys(MOCK_OF).length, 92);
    for (const id of ["field", "title", "cardduel"]) assert.equal(MOCK_OF[id], undefined, id + " is pixel by design");
});

test("compareRects pairs by identity, catches a part 10 design px off its mock and names it", () => {
    const mockRects = [mock("header", "header#0", "plate", rect(560, 42, 720, 60)), mock("row0", "row#0", "plate", rect(553, 122, 330, 52))];
    const overlayRects = [overlay("row0", "row0.plate", "plate", rect(543, 122, 330, 52)), overlay("header", "header.plate", "plate", rect(560, 42, 720, 60))];
    const cmp = compareRects(mockRects, overlayRects, TOLERANCE);
    const moved = cmp.pairs.find((p) => p.name === "row#0");
    assert.ok(moved, "the moved part is paired and named, even though the overlay order is reversed");
    assert.equal(moved.diff, 10);
    assert.ok(moved.diff > TOLERANCE, "10 design px is above the recorded tolerance");
    assert.equal(cmp.status, "outside");
    assert.match(cmp.worstName, /row#0/);
    assert.equal(cmp.matched, 2);
});

test("compareRects never pairs different identities and lists the extras by name", () => {
    const mockRects = [mock("card0", "plate#0", "plate", rect(0, 0, 100, 50)), mock("card1", "plate#1", "plate", rect(0, 60, 100, 50)), mock("card2", "plate#2", "plate", rect(0, 120, 100, 50)), mock("bar0", "bar#0", "bar", rect(10, 10, 80, 7))];
    const overlayRects = [overlay("card0", "card0.plate", "plate", rect(0, 0, 100, 50)), overlay("card2", "card2.plate", "plate", rect(0, 120, 100, 50)), overlay("bar0", "card0.hpbar", "bar", rect(10, 10, 80, 7)), overlay("bar1", "card0.mpbar", "bar", rect(10, 30, 80, 7)), overlay("icon0", "card0.orb", "icon", rect(5, 5, 10, 10))];
    const cmp = compareRects(mockRects, overlayRects, TOLERANCE);
    assert.equal(cmp.matched, 3, "card0, card2 and one bar, never card1~bar1");
    assert.deepEqual(cmp.unmatchedMock.map((u) => u.name), ["plate#1"]);
    assert.deepEqual(cmp.unmatchedOverlay.map((u) => u.key), ["card0.mpbar", "card0.orb"]);
    assert.equal(cmp.status, "outside", "card1 sits between the drawn card0 and card2, so the screen should draw it");
    assert.deepEqual(cmp.missing.map((m) => m.name), ["plate#1"]);
});

test("a mock family part the screen does not own is not drawn here, not a difference", () => {
    const mockRects = [mock("card0", "card#0", "plate", rect(0, 0, 100, 50)), mock("portrait0", "portrait#0", "plate", rect(120, 0, 40, 40))];
    const overlayRects = [overlay("card0", "card0.plate", "plate", rect(0, 0, 100, 50))];
    const cmp = compareRects(mockRects, overlayRects, TOLERANCE);
    assert.equal(cmp.status, "inside");
    assert.deepEqual(cmp.unmatchedMock.map((u) => u.name), ["portrait#0"]);
    assert.equal(cmp.missing.length, 0, "a part the screen does not draw at all is not a missing part");
});

test("matched 0 is not compared, never inside", () => {
    const cmp = compareRects([mock("keyboard", "plate#0", "plate", rect(0, 0, 100, 50))], [overlay("header", "book.header", "plate", rect(0, 0, 100, 50))], TOLERANCE);
    assert.equal(cmp.matched, 0);
    assert.equal(cmp.status, "not compared");
    assert.equal(cmp.withinTol, false);
    assert.deepEqual(cmp.pairs, []);
});

test("mock and overlay get the same identity for the C1 cards/rows/header and the C3 cells", () => {
    const c1 = identifyMock("C1", [
        { kind: "plate", name: "plate#0", rect: rect(0, 44, 488, 120), cls: "pl on" },
        { kind: "plate", name: "plate#1", rect: rect(560, 42, 720, 60) },
        { kind: "plate", name: "plate#2", rect: rect(553, 122, 330, 52) },
        { kind: "plate", name: "plate#3", rect: rect(560, 174, 270, 38) },
    ]);
    assert.deepEqual(c1.map((p) => p.id), ["card0", "header", "row0", "row1"]);
    const liveHome = identifyOverlay("C1", [
        { key: "row1.plate", part: "row", kind: "plate", rect: rect(560, 174, 270, 38) },
        { key: "card0.plate", part: "card", kind: "plate", rect: rect(0, 44, 488, 120) },
        { key: "header.plate", part: "header", kind: "plate", rect: rect(560, 42, 720, 60) },
    ]);
    assert.deepEqual(liveHome.map((p) => p.id), ["row1", "card0", "header"]);

    const c3 = identifyMock("C3", [
        { kind: "plate", name: "plate#0", rect: rect(0, 96, 1280, 408) },
        { kind: "plate", name: "plate#1", rect: rect(270, 110, 396, 44) },
        { kind: "plate", name: "plate#2", rect: rect(248, 156, 372, 32) },
        { kind: "plate", name: "plate#3", rect: rect(660, 196, 372, 32) },
    ]);
    assert.deepEqual(c3.map((p) => p.id), ["window0", "cell0.0", "cell0.1", "cell1.2"]);
    const liveBag = identifyOverlay("C3", [
        { key: "cell1.2.plate", part: "cell", kind: "plate", rect: rect(660, 196, 372, 32) },
        { key: "lw.plate", part: "listWin", kind: "plate", rect: rect(0, 96, 1280, 408) },
        { key: "cell0.0.plate", part: "cell", kind: "plate", rect: rect(270, 110, 396, 44) },
    ]);
    assert.deepEqual(liveBag.map((p) => p.id), ["cell1.2", "window0", "cell0.0"]);
});

test("C7 keyboard slots/keys are matched by slot, and a book page (no keyboard) is not compared to the keyboard mock", () => {
    const keycap = (name, box) => ({ kind: "icon", name, rect: box });
    const c7 = identifyMock("C7", [
        { kind: "plate", name: "plate#0", rect: rect(232, 56, 816, 66) },
        { kind: "plate", name: "plate#2", rect: rect(250, 262, 783, 404) },
        keycap("keycap#0", rect(385, 194, 45, 52)),
        keycap("keycap#1", rect(442, 194, 45, 52)),
        keycap("keycap#2", rect(303, 280, 36, 44)),
        keycap("keycap#3", rect(345, 280, 36, 44)),
    ]);
    assert.deepEqual(c7.map((p) => p.id), ["header", "keyboard", "slot0", "slot1", "key0", "key1"]);
    const nameKeys = identifyOverlay("C7", [
        { key: "slot0.1.plate", part: "plate", kind: "plate", rect: rect(238, 194, 45, 52) },
        { key: "kb0.key0.plate", part: "plate", kind: "plate", rect: rect(303, 280, 36, 44) },
        { key: "kb0", part: "keyboard", kind: "plate", rect: rect(250, 252, 783, 411) },
    ]);
    assert.deepEqual(nameKeys.map((p) => p.id), ["slot1", "key0", "keyboard"]);
    const glossary = identifyOverlay("C7", [
        { key: "book.header", part: "header", kind: "plate", rect: rect(262, 39, 1018, 75) },
        { key: "win1.plate", part: "window", kind: "plate", rect: rect(544, 120, 736, 420) },
    ]);
    assert.deepEqual(glossary.map((p) => p.id), [null, null], "the C7 render is the name-entry keyboard page, not the book page");
});

test("an identity claimed by two overlay parts is ambiguous and is not paired", () => {
    const mockRects = [mock("detail", "plate#8", "plate", rect(200, 336, 1080, 62)), mock("card0", "plate#0", "plate", rect(0, 0, 100, 50))];
    const overlayRects = [overlay("detail", "p2.detail0", "plate", rect(205, 450, 408, 78)), overlay("detail", "p2.detail1", "plate", rect(613, 450, 667, 78)), overlay("card0", "card0.plate", "plate", rect(0, 0, 100, 50))];
    const cmp = compareRects(mockRects, overlayRects, TOLERANCE);
    assert.equal(cmp.matched, 1, "only the one-part card pair is a pair");
    assert.equal(cmp.pairs[0]?.name, "plate#0");
    assert.deepEqual(cmp.unmatchedOverlay.map((u) => u.key), ["p2.detail0", "p2.detail1"]);
});

test("the recorded tolerance is a whole number of design px above zero and below the 10 px fixture", () => {
    assert.ok(Number.isInteger(TOLERANCE), "whole design px");
    assert.ok(TOLERANCE > 0 && TOLERANCE < 10, "a 10 px move is caught");
});

test("B131: the result path is a real path on this OS, never a literal C:\\ name inside the repo", () => {
    if (process.platform === "win32") assert.match(JSON_OUT, /^C:\\Users\\dorij\\scratch\\ui-alloy\\mock-compare\.json$/);
    else {
        assert.ok(JSON_OUT.startsWith(path.join(os.homedir(), "scratch", "ui-alloy")), "off Windows the result goes to the WSL home");
        assert.equal(JSON_OUT.includes("\\"), false, "no backslashes in a Linux path");
    }
});
