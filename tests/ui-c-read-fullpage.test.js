// Look C reader M-8 (the remaining full pages): memory card, map page, language, registration / net and END. Claims and runs in, plain
// data out. No placement, no DOM. Story 5.7.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readMemcard, readMapPage, readLanguage, readNet, readEnd, read } from "../web/ui-c/read-page.js";
import { IDENTITY } from "../web/ui-c/geometry.js";

const part = (name, x, y, extra = {}) => ({ part: name, x, y, rel: IDENTITY, ...extra });
const clip = (name, x, y, w, h, extra = {}) => part(name, x, y, { w, h, bx: 0, by: 0, ...extra });
const run = (text, x, y, extra = {}) => ({ text, kind: 2, clut: 0, x, y, right: null, glyphs: [], ...extra });
const src = (f) => readFileSync(new URL(`../web/ui-c/${f}`, import.meta.url), "utf8");

const mcParts = () => [
    clip("backdrop", 29, 0, 320, 240), clip("mcPipe", 25, 0, 20, 240),
    clip("mcPanel", 5, 89, 312, 146, { layers: [
        { x: 0, y: 0, w: 16, h: 146 }, { x: 296, y: 0, w: 16, h: 146 },
        { x: 11, y: 11, w: 160, h: 2 }, { x: 11, y: 99, w: 288, h: 2 }, { x: 11, y: 132, w: 288, h: 2 },
    ] }),
    clip("mcSlots", 20, 158, 280, 13), clip("mcSlots", 20, 172, 280, 13), clip("mcSlots", 20, 186, 280, 13),
    clip("mcInfo", 5, 210, 312, 26, { layers: [{ x: 4, y: 4, w: 108, h: 2 }, { x: 8, y: 8, w: 48, h: 32 }] }),
];
const mcRuns = () => [
    run("SAVE", 205, 98), run("SAVING", 20, 113), run("Choose slot.", 20, 148),
    run("File 1", 30, 159), run("File 2", 30, 173), run("File 3", 30, 187), run("[enter]", 22, 187),
    run("[cross] Save   [triangle] Back", 20, 206), run("LV 1", 30, 214), run("BIT 500", 130, 214),
];

test("memory card: three slots, exactly one focus (slot 2), the title and every rest run kept", () => {
    const model = readMemcard({ parts: mcParts(), runs: mcRuns() });
    assert.equal(model.slots.length, 3);
    assert.equal(model.slots.filter((s) => s.focus).length, 1);
    assert.equal(model.slots.find((s) => s.focus).index, 2);
    assert.deepEqual(model.slots.map((s) => s.label), ["File 1", "File 2", "File 3"]);
    assert.equal(model.title, "SAVE");
    assert.equal(model.pipes.length, 1);
    assert.equal(model.panels.length, 1);
    const rest = model.rest.map((r) => r.text);
    for (const t of ["Choose slot.", "[cross] Save   [triangle] Back", "LV 1", "BIT 500"]) assert.ok(rest.includes(t), `rest keeps ${t}`);
    assert.equal(model.slots[2].focus, true);
});

test("memory card: no claims gives empty lists, no focus and never throws", () => {
    const model = readMemcard({ parts: [], runs: [] });
    assert.deepEqual(model.slots, []);
    assert.deepEqual(model.panels, []);
    assert.equal(model.title, null);
    assert.deepEqual(model.rest, []);
});

test("language: the four frame families are claimed and the words are kept as rest text (the flags stay pictures)", () => {
    const parts = [
        clip("backdrop", 89, 89, 432, 336), clip("langHeader", 0, 20, 320, 28), clip("langColumn", 148, 0, 172, 240),
        clip("langBand", 0, 158, 336, 64), clip("langCursor", 167, 85, 136, 32),
    ];
    const model = readLanguage({ parts, runs: [run("ENGLISH", 180, 90), run("FRANCAIS", 180, 110)] });
    assert.equal(model.header.length, 1);
    assert.equal(model.column.length, 1);
    assert.equal(model.logo.length, 1);
    assert.equal(model.cursor.length, 1);
    assert.deepEqual(model.rest.map((r) => r.text), ["ENGLISH", "FRANCAIS"]);
});

test("map page: the place-name window and its name", () => {
    const model = readMapPage({ parts: [clip("mapName", 0, 20, 244, 40, { bx: 9 })], runs: [run("Asuka City", 16, 25)] });
    assert.ok(model.name);
    assert.equal(model.placeName, "Asuka City");
    assert.deepEqual(readMapPage({ parts: [], runs: [] }), { name: null, placeName: null, rest: [] });
});

test("registration / net: the step, the message runs and the remaining text", () => {
    const layers = [{ x: 0, y: 0, w: 16, h: 22 }, { x: 6, y: 9, w: 96, h: 28 }];
    const steps = part("wizSteps", 24, 21, { w: 272, h: 29, id: "13", base: 13, layers });
    const win = clip("netWin", 56, 47, 320, 58, { bx: -56, by: 3, layers: [
        { x: -56, y: 3, w: 56, h: 58 }, { x: 0, y: 3, w: 16, h: 58 }, { x: 16, y: 3, w: 192, h: 58 },
    ] });
    const model = readNet({ parts: [steps, win], runs: [run("Welcome to Digimon Online.", 66, 59), run("Choose a Starter Pack", 32, 26)] });
    assert.equal(model.step, 2, "clip 13 = step 2");
    assert.deepEqual(model.messages.map((r) => r.text), ["Welcome to Digimon Online."]);
    assert.ok(model.rest.some((r) => r.text === "Choose a Starter Pack"));
});

test("END: the logo is a picture, its text runs are the model", () => {
    assert.deepEqual(readEnd({ parts: [], runs: [run("THE END", 120, 120)] }).rest.map((r) => r.text), ["THE END"]);
});

test("read dispatches on the claimed page family", () => {
    const mc = read({ parts: mcParts(), runs: mcRuns() });
    assert.ok("slots" in mc, "memory card");
    const lang = read({ parts: [clip("langHeader", 0, 20, 320, 28)], runs: [] });
    assert.ok("header" in lang, "language");
    const map = read({ parts: [clip("mapName", 0, 20, 244, 40)], runs: [] });
    assert.ok("placeName" in map, "map");
    const net = read({ parts: [clip("netWin", 56, 47, 320, 58)], runs: [] });
    assert.ok("windows" in net, "net");
    const end = read({ parts: [], runs: [] });
    assert.ok("rest" in end, "END");
});

test("fullpages keeps the six owner names and holds no placement; the memory-card rows use the kit render (KP-9)", () => {
    const fp = src("fullpages.ts");
    for (const name of ["composeMemcard", "composeNet", "composeWizard", "composeMapPage", "composeLanguage", "composeEnd"]) assert.match(fp, new RegExp(`export (const|function) ${name}\\b`), name);
    assert.doesNotMatch(fp, /applyRel\(/, "Requirement 4: no applyRel in fullpages.ts");
    assert.match(src("kit-fullpage.ts"), /renderBookRows\(p, `s\$\{i\}`, runs, used, out, \{ confirm: true \}\)/, "the memory-card slots are KP-9 rows");
    assert.match(src("read-page.ts"), /export function read\(/, "the dispatcher the story names");
});
