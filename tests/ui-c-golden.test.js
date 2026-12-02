// Look C golden numbers (story 4.1): before stories 4.2 and 4.3 rewrite the home and picker composers, the old output is recorded
// per fixture and per window size: every outer box (part kind + part name + snapped page rect, in draw order), every art slot (the
// game's own picture anchors, keyed by the claimed clip) and every text string in reading order. Node has no layout, so nothing
// inside a part is recorded; the browser tools measure that. Fixtures hold ids, positions and strings only (no image, no disc data).
//
//   node --test tests/ui-c-golden.test.js              compare the composers with tests/ui-c-golden.json
//   node tests/ui-c-golden.test.js --write             regenerate tests/ui-c-golden.json from the old composers
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { composePauseHome } from "../web/ui-c/home.js";
import { composePausePage } from "../web/ui-c/pages.js";
import { renderWindowPage } from "../web/ui-c/kit-window-page.js";
import { composeTalk, composePlaceCard } from "../web/ui-c/message.js";
import { composeListPageKit } from "../web/ui-c/lists.js";
import { composeStatusPage } from "../web/ui-c/screens.js";
import { composeReport } from "../web/ui-c/sheets.js";
import { composeNameEntry, composeMemcard, composeNet, composeWizard, composeMapPage, composeLanguage, composeEnd } from "../web/ui-c/fullpages.js";
import { composeBook } from "../web/ui-c/books.js";
import { IDENTITY, placement, snapRect } from "../web/ui-c/geometry.js";
import { clipRect } from "../web/ui-c/generic.js";

const GOLDEN = new URL("./ui-c-golden.json", import.meta.url);
const TOLERANCE = 0.5;
const WRITE = process.argv.includes("--write");
const SIZES = Object.freeze(["1280x720", "1920x1080", "2576x927", "720x1280"]);
const BOX_SKIP = new Set(["text", "type", "wash", "stripes"]);

// ------------------------------------------------------------------------------------------------ fixtures (ids, positions, strings only)
const part = (name, x, y, extra = {}) => ({ part: name, x, y, rel: IDENTITY, ...extra });
const clip = (name, x, y, w, h, extra = {}) => part(name, x, y, { w, h, bx: 0, by: 0, ...extra });
const run = (text, x, y, extra = {}) => ({ text, kind: 2, clut: 0, x, y, right: null, glyphs: [], ...extra });
const cardRuns = (y, name, lv, hp, hpm, mp, mpm) => [
    run(name, 55, y + 2), run("LV", 16, y + 11), run(String(lv), 37, y + 11, { right: 44 }),
    run("HP", 16, y + 20), run(String(hp), 45, y + 20, { right: 59 }), run("/", 61, y + 20), run(String(hpm), 80, y + 20, { right: 94 }),
    run("MP", 16, y + 29), run(String(mp), 45, y + 29, { right: 59 }), run("/", 61, y + 29), run(String(mpm), 80, y + 29, { right: 94 }),
];
const LABELS = ["ITEMS", "SORT", "MAP", "TECHNIQUES", "STATUS", "CARD FOLDERS", "QUESTS", "GLOSSARY", "OPTIONS"];
const homeParts = () => [
    part("card", 0, 17), part("cardName", 0, 17), part("card", 0, 63), part("cardName", 0, 63), part("card", 0, 109), part("cardName", 0, 109),
    part("header", 34, 13), part("panel", 168, 40), part("money", 0, 158),
];
const homeRuns = () => [
    ...cardRuns(17, "Kotemon", 1, 86, 86, 38, 38), ...cardRuns(63, "Renamon", 1, 80, 80, 40, 40), ...cardRuns(109, "Patamon", 1, 45, 90, 55, 55),
    run("[triangle]Button: Close Status", 152, 19),
    ...LABELS.map((l, i) => run(l, 189, 49 + 14 * i)), run("[enter]", 176, 49),
    run("500", 45, 166, { right: 66 }), run("BIT", 70, 166),
];
// The same home with the third slot empty: the game draws no card runs there, so the composer shows the C9 empty card.
const homeEmptyRuns = () => [
    ...cardRuns(17, "Kotemon", 1, 86, 86, 38, 38), ...cardRuns(63, "Renamon", 1, 80, 80, 40, 40),
    run("[triangle]Button: Close Status", 152, 19),
    ...LABELS.map((l, i) => run(l, 189, 49 + 14 * i)), run("[enter]", 176, 49),
    run("500", 45, 166, { right: 66 }), run("BIT", 70, 166),
];
const pickerParts = () => {
    const parts = [part("backdrop", 0, 0, { w: 320, h: 240 }), part("header", 34, 13, { w: 200, h: 22 }), part("footer", 0, 194, { w: 320, h: 38 })];
    for (const y of [17, 63, 109]) parts.push(clip("card", 0, y, 160, 42), clip("portrait", 156, y + 2, 42, 42));
    // card 0 locked (palette row 8 = the held card), card 1 on (the cursor's card)
    parts.push(clip("highlight", 0, 17, 160, 42, { row: 8 }), clip("highlight", 0, 63, 160, 42, { row: 0 }));
    return parts;
};
const pickerRuns = () => [
    run("Choose Digimon", 120, 13), run("Change formation", 80, 198),
    ...cardRuns(17, "Kotemon", 1, 80, 80, 40, 40), ...cardRuns(63, "Renamon", 1, 80, 80, 40, 40), ...cardRuns(109, "Patamon", 1, 80, 80, 40, 40),
];
// M-5 info sheets: status, See Digivolve, See Equipment (strings and clip positions only).
const snum = (text, right, y) => run(text, right - text.length * 6, y, { right });
const sheetStats = (y0, rightA, rightB) => {
    const out = [];
    for (let i = 0; i < 6; i++) out.push(snum(String(10 + i), rightA, y0 + 14 * i));
    for (let i = 0; i < 7; i++) out.push(snum(String(i), rightB, y0 + 14 * i));
    return out;
};
const statusParts = () => [part("backdrop", 0, 0, { w: 320, h: 240 }), clip("expPlate", 0, 61, 108, 21), clip("statWin", 0, 84, 108, 109), clip("tpPlate", 0, 196, 76, 25)];
const statusRuns = () => [snum("1234", 66, 69), run("EXP", 70, 69), ...sheetStats(91, 50, 91), run("STR", 4, 91), run("DEF", 4, 105), run("TP", 16, 203), snum("40", 45, 203)];
const digiParts = () => [part("backdrop", 0, 0, { w: 320, h: 240 }), clip("headerWin", 0, 20, 220, 24), clip("formSheet", 72, 97, 256, 132), clip("formList", 168, 40, 254, 56)];
const digiRuns = () => [run("See Digivolve", 8, 24), run("Kotemon", 79, 104), run("Skill LV", 235, 104), snum("3", 305, 104), ...sheetStats(125, 205, 250), run("Tech A", 196, 134), run("Tech B", 196, 148), run("Tech C", 196, 162), run("Tech D", 196, 176), run("Tech E", 196, 190), run("Skill", 196, 204), run("Form", 190, 48), run("Now", 94, 77)];
const equipParts = () => [part("backdrop", 0, 0, { w: 320, h: 240 }), clip("headerWin", 0, 20, 220, 24), clip("statWin", 0, 84, 108, 109), clip("slotWin", 150, 60, 170, 80), clip("tabPanel", 160, 119, 208, 107), clip("tpPlate", 0, 196, 76, 25)];
const equipRuns = () => [run("See Equipment", 8, 24), ...sheetStats(91, 50, 91), run("Head", 154, 64), run("Body", 154, 78), run("Hands", 154, 92), run("Equip", 167, 121), run("Head", 192, 137), run("Body", 192, 151), run("TP", 16, 203), snum("40", 45, 203)];
const listLines = () => Array.from({ length: 6 }, (_, r) => [part("rowLine", 41, 37 + 14 * r), part("rowLine", 172, 37 + 14 * r)]).flat();
const listParts = () => [
    part("backdrop", 0, 0, { w: 320, h: 240 }), clip("listWin", -2, 96, 180, 136), clip("tabHdr", 99, 16, 100, 14),
    ...listLines(), clip("detail", 0, 160, 320, 20),
];
const listRuns = () => [
    ...Array.from({ length: 12 }, (_, i) => {
        const x = i % 2 ? 172 : 41, y = 37 + 14 * Math.floor(i / 2), focus = i === 3;
        return [run(`Item ${i}`, x + 2, y), run(String(i + 1), x + 90, y, { right: x + 105 }), ...(focus ? [run("[enter]", x - 8, y)] : [])];
    }).flat(),
    run("Items", 110, 18), run("2", 148, 121, { right: 155, w: 7 }), run("/", 158, 121, { w: 8 }), run("5", 171, 121, { right: 178, w: 7 }),
    run("R1", 258, 196),
    run("Power Charge", 20, 162), run("Equip", 210, 162), run("Items", 280, 162), run("0", 240, 162, { right: 250 }), run("2", 300, 162, { right: 310 }),
];
const windowParts = () => [
    part("backdrop", 0, 0, { w: 320, h: 240 }), clip("header", 200, 0, 120, 22), clip("info", 0, 0, 190, 60, { shape: "sr" }),
    clip("money", 0, 160, 110, 22), clip("hint", 0, 200, 320, 38), clip("window", 0, 70, 120, 60),
];
const windowRuns = () => [
    run("Kotemon", 30, 6), run("LV", 30, 20), run("1", 46, 20),
    run("HP", 30, 32), run("40", 76, 32, { right: 86, w: 10 }), run("/", 87, 32), run("86", 92, 32, { right: 104, w: 12 }),
    run("MP", 30, 41), run("38", 76, 41), run("/", 87, 41), run("38", 92, 41),
    run("250 BIT", 210, 4), run("500", 45, 164, { right: 66 }), run("BIT", 70, 164),
    run("[circle]Button: Back", 10, 205), run("ITEM", 12, 74), run("USE", 12, 88), run("[enter]", 2, 74),
];
// M-7 messages: the C6 balloon and band, the help topic band, the C6b place card (strings and clip positions only).
const balloonParts = () => [
    clip("balloonCap", 137, 17, 111, 63), clip("balloonCap", 248, 17, 13, 63),
    clip("balloonTail", 232, 75, 20, 16, { base: 3 }), clip("more", 248, 50, 5, 20, { box: [0, 10, 5, 10] }),
];
const balloonRuns = () => [run("Junior", 143, 20), run("Hello there,", 150, 33, { kind: 0 }), run("Kid.", 150, 47, { kind: 0 })];
const msgBandParts = () => [clip("msgBand", 160, 166, 160, 60), clip("msgBand", 0, 166, 160, 60)];
const msgBandRuns = () => [run("You got a Meat.", 18, 176, { kind: 0 }), run("Wow.", 18, 190, { kind: 0 })];
const helpBandParts = () => [clip("question", 0, 172, 320, 50, { layer: "over" })];
const helpBandRuns = () => [run("Press the button", 18, 176, { kind: 0 }), run("to use it.", 18, 190, { kind: 0 })];
const PLACE_CARD = [
    { x: 0, y: 66, w: 320, h: 31, colour: [0, 0, 128] }, { x: 125, y: 16, w: 116, h: 31, colour: [0, 0, 128] },
    { x: 27, y: 0, w: 9, h: 240, colour: [62, 62, 200] }, { x: 0, y: 81, w: 320, h: 12, colour: [62, 62, 200] }, { x: 124, y: 40, w: 196, h: 3, colour: [62, 62, 200] },
    { x: 227, y: 0, w: 1, h: 240, colour: [0, 228, 255] }, { x: 31, y: 0, w: 1, h: 240, colour: [0, 228, 255] }, { x: 0, y: 86, w: 320, h: 2, colour: [0, 228, 255] },
];
const placeCardRuns = () => [run("Kusanagi", 128, 26, { kind: 0 }), run("Street Corner", 40, 68, { kind: 0 })];
// M-6 fight report: three cards, two form bars and a message band (strings and clip positions only).
const rnum = (text, right, y) => run(text, right - text.length * 6, y, { right });
const reportParts = () => {
    const cards = [38, 88, 138].map((y) => clip("reportCard", 17, y, 116, 45));
    return [part("backdrop", 38, 38, { w: 0, h: 0 }), clip("expPlate", 0, 15, 108, 21), ...cards,
        clip("formBar", 135, 38, 172, 18), clip("formBar", 135, 60, 172, 18), clip("msgBand", 11, 188, 296, 38),
        clip("reportHl", 17, 38, 104, 43, { row: 0, layers: [{ x: 0, y: 0, w: 44, h: 43 }, { x: 44, y: 0, w: 48, h: 16 }] })];
};
const reportRuns = () => {
    const names = ["Kotemon", "Renamon", "Patamon"], exps = [12, 34, 56], out = [rnum("89", 66, 23), run("EXP", 69, 23)];
    [38, 88, 138].forEach((y, i) => out.push(run(names[i], 61, y + 2), run("LV", 62, y + 18), rnum(String(7 + i), 91, y + 18),
        run("EXP", 106, y + 31), rnum(String(exps[i]), 103, y + 31)));
    out.push(run("Form", 140, 42), rnum("3", 280, 42), run("Form2", 140, 64), rnum("5", 280, 64));
    out.push(run("Line one", 20, 194), run("Line two", 20, 208));
    return out;
};
const confirmParts = () => [clip("confirm", 100, 60, 120, 40, { layer: "over" })];
const confirmRuns = () => [run("Buy", 130, 68), run("No", 130, 82), run("[enter]", 120, 82)];
const quantityParts = () => [clip("spinner", 200, 100, 60, 20), clip("spinArrows", 256, 97, 8, 20)];
const quantityRuns = () => [run("X", 210, 105), run("12", 238, 105, { right: 250 })];
// M-8 name entry: chooser, three slots, the keyboard, the buttons (strings and clip positions only).
const NAME_KB_LAYERS = [
    { x: 18, y: 6, w: 72, h: 54 }, { x: 18, y: 60, w: 72, h: 54 }, { x: 18, y: 114, w: 72, h: 18 },
    { x: 96, y: 6, w: 72, h: 54 }, { x: 96, y: 60, w: 72, h: 54 }, { x: 96, y: 114, w: 72, h: 18 },
    { x: 174, y: 6, w: 72, h: 54 }, { x: 0, y: 0, w: 266, h: 4 },
];
const nameEntryParts = () => [
    part("backdrop", -3, 0, { w: 0, h: 0 }), clip("nameHdr", 0, 0, 320, 21), clip("hint", 0, 200, 320, 38),
    clip("pickRow", 20, 52, 160, 42), clip("pickRow", 20, 95, 160, 42), clip("pickRow", 20, 138, 160, 42),
    clip("pickCursor", 16, 48, 162, 46),
    clip("nameSlots", 75, 64, 57, 20, { layers: [{ x: 0, y: 0, w: 20, h: 20 }, { x: 19, y: 0, w: 20, h: 20 }, { x: 38, y: 0, w: 20, h: 20 }] }),
    clip("slotCursor", 75 + 19, 64, 20, 20),
    part("keyboard", 29, 84, { w: 266, h: 139, layers: NAME_KB_LAYERS }), part("keyCursor", 47 + 14, 90 + 18, { w: 16, h: 18 }),
    part("keyButton", 203, 153, { w: 72, h: 19, id: 44, base: 44 }),
    part("keyButton", 20, 153, { w: 72, h: 19, id: 45, base: 45 }),
    part("keyButton", 280, 153, { w: 40, h: 19, id: 78, base: 78 }),
    part("keyButton", 203, 153, { w: 72, h: 19, id: "44#0", base: 44 }),
];
const nameEntryRuns = () => [
    run("Enter Name", 32, 26, { kind: 1, clut: 2 }), run("[triangle]Button: Back", 10, 205),
    run("Kotemon", 24, 56), run("Renamon", 24, 99), run("Patamon", 24, 142),
    run("KOT", 75, 64, { glyphs: [{ ch: "K", x: 75 }, { ch: "O", x: 94 }, { ch: "T", x: 113 }] }),
    run("ABCDE", 47, 91, { glyphs: [{ ch: "A", x: 47 }, { ch: "B", x: 61 }, { ch: "C", x: 75 }, { ch: "D", x: 89 }, { ch: "E", x: 103 }] }),
    run("FGHIJ", 47, 109, { glyphs: [{ ch: "F", x: 47 }, { ch: "G", x: 61 }, { ch: "H", x: 75 }, { ch: "I", x: 89 }, { ch: "J", x: 103 }] }),
    run("-~・?!", 203, 127, { glyphs: [{ ch: "-", x: 203 }, { ch: "~", x: 217 }, { ch: "・", x: 231 }, { ch: "?", x: 245 }, { ch: "!", x: 259 }] }),
];
// M-8 memory card, wizard step, net window, map page, language and END (strings and clip positions only).
const MC_SLOTS = [158, 172, 186];
const memcardParts = () => [
    clip("backdrop", 29, 0, 320, 240),
    clip("mcPipe", 25, 0, 20, 240),
    clip("mcPanel", 5, 89, 312, 146, { layers: [
        { x: 0, y: 0, w: 16, h: 146 }, { x: 296, y: 0, w: 16, h: 146 },
        { x: 11, y: 11, w: 160, h: 2 }, { x: 11, y: 99, w: 288, h: 2 }, { x: 11, y: 132, w: 288, h: 2 },
    ] }),
    ...MC_SLOTS.map((y) => clip("mcSlots", 20, y, 280, 13)),
    clip("mcInfo", 5, 210, 312, 26, { layers: [
        { x: 4, y: 4, w: 108, h: 2 }, { x: 120, y: 4, w: 180, h: 2 }, { x: 4, y: 4, w: 4, h: 18 }, { x: 8, y: 8, w: 48, h: 32 },
    ] }),
];
const memcardRuns = () => [
    run("SAVE", 205, 98), run("SAVING", 20, 113),
    run("Choose slot.", 20, 148),
    run("File 1", 30, 159), run("File 2", 30, 173), run("File 3", 30, 187),
    run("[enter]", 22, 187),
    run("[cross] Save   [triangle] Back", 20, 206),
    run("LV 1", 30, 214), run("BIT 500", 130, 214),
];
const STEP_LAYERS = [{ x: 0, y: 0, w: 16, h: 22 }, { x: 16, y: 0, w: 40, h: 21 }, { x: 176, y: -7, w: 96, h: 28 }];
const steps = (id) => part("wizSteps", 24, 21, { w: 272, h: 29, id: String(id), base: id, layers: STEP_LAYERS });
const digits = [run("1", 228, 18), run("2", 256, 18), run("3", 284, 18)];
const PACK_LAYERS = [
    { x: 0, y: 4, w: 28, h: 20 }, { x: 0, y: 28, w: 28, h: 20 }, { x: 0, y: 52, w: 28, h: 20 },
    { x: 33, y: 0, w: 8, h: 182 }, { x: 280, y: 0, w: 8, h: 182 },
    { x: 56, y: 12, w: 44, h: 8 }, { x: 100, y: 12, w: 44, h: 8 }, { x: 42, y: 26, w: 48, h: 32 },
];
const wizardParts = () => [
    clip("backdrop", 0, 0, 320, 240), steps(13),
    clip("packWin", 16, 44, 288, 182, { layers: PACK_LAYERS }), clip("packSel", 16, 72, 28, 20),
];
const wizardRuns = () => [
    run("Choose a Starter Pack", 32, 26), ...digits,
    run("A", 24, 52), run("B", 24, 76), run("C", 24, 100), run("Balanced Pack", 64, 56),
];
const netParts = () => [
    clip("netWin", 56, 47, 320, 58, { bx: -56, by: 3, layers: [
        { x: -56, y: 3, w: 56, h: 58 }, { x: 0, y: 3, w: 16, h: 58 }, { x: 16, y: 3, w: 192, h: 58 }, { x: 208, y: 3, w: 56, h: 58 },
    ] }),
];
const netRuns = () => [run("Welcome to Digimon Online.", 66, 59), run("_", 215, 59)];
const mapParts = () => [clip("mapName", 0, 20, 244, 40, { bx: 9 })];
const mapRuns = () => [run("Asuka City", 16, 25)];
const languageParts = () => [
    clip("backdrop", 89, 89, 432, 336), clip("langHeader", 0, 20, 320, 28),
    clip("langColumn", 148, 0, 172, 240), clip("langBand", 0, 158, 336, 64), clip("langCursor", 167, 85, 136, 32),
];
const languageRuns = () => [run("ENGLISH", 180, 90), run("FRANCAIS", 180, 110)];
const endParts = () => [];
const endRuns = () => [run("THE END", 120, 120)];
// M-9 books: OPTIONS, GLOSSARY (with a strength bar) and the World Globe map book (rows: false). Strings and clip positions only.
const bookHeaderParts = () => [clip("backdrop", 12, 0, 320, 240), clip("header", 34, 13, 288, 25), clip("footer", 0, 194, 320, 38)];
const bookHeaderRuns = (title, tabs, active) => [
    run(title, 44, 16, { w: 52 }), run("L1", 97, 16, { w: 12 }),
    ...tabs.map(([t, x]) => run(t, x, 16, { w: t.length * 7, clut: t === active ? 0 : 7 })),
    run("R1", 306, 16, { w: 12 }),
];
const bookOptionsParts = () => [...bookHeaderParts(), clip("window", 0, 40, 160, 140)];
const bookOptionsRuns = () => [
    ...bookHeaderRuns("OPTIONS", [["GAME", 120], ["SCREEN", 156], ["SOUND", 206], ["EFFECTS", 249]], "GAME"),
    run("Choose a setting", 56, 49), run("[enter]", 60, 63), run("Display", 98, 63), run("Sound", 98, 77), run("Battle", 98, 91),
    run("L1 / R1: section", 24, 198), run("Button: Back", 24, 212),
];
const bookGlossaryParts = () => [...bookHeaderParts(), clip("window", 20, 40, 260, 140), { part: "bookBar", x: 200, y: 60, w: 80, h: 6, ratio: 0.25, rel: IDENTITY }];
const bookGlossaryRuns = () => [
    ...bookHeaderRuns("GLOSSARY", [["DIGIMON", 130], ["ITEMS", 190]], "DIGIMON"),
    run("Met 6/240 Beaten 1", 56, 49), run("[enter]", 60, 63), run("Kotemon", 98, 63), run("Kumamon", 98, 77),
    run("R1 Strength", 260, 212, { w: 40, right: 300 }), run("◀", 230, 49, { w: 7 }),
];
const bookMapParts = () => [clip("backdrop", 12, 0, 320, 240), clip("header", 34, 13, 288, 25), clip("window", 20, 40, 260, 140), clip("footer", 0, 194, 320, 38)];
const bookMapRuns = () => [
    ...bookHeaderRuns("MAP", [["WORLD", 120]], "WORLD"),
    run("[enter]", 100, 100), run("Central Park", 24, 198), run("▼", 280, 160, { w: 7 }),
];
const FIXTURES = Object.freeze({
    home: Object.freeze({ compose: (c) => composePauseHome(c), parts: homeParts, runs: homeRuns, art: () => [] }),
    "home-empty": Object.freeze({ compose: (c) => composePauseHome(c), parts: homeParts, runs: homeEmptyRuns, art: () => [] }),
    picker: Object.freeze({
        compose: (c) => composePausePage(c, { word: "PARTY" }), parts: pickerParts, runs: pickerRuns,
        art: (parts) => parts.filter((p) => p.part === "portrait").map((p) => ({ clip: p.part, rect: clipRect(p) })),
    }),
    list: Object.freeze({
        compose: (c) => composeListPageKit(c, { word: "ITEMS", caption: "BAG" }), parts: listParts, runs: listRuns,
        art: () => listLines().map((u) => ({ clip: "itemIcon", rect: { x: u.x - 1, y: u.y - 1, w: 14, h: 14 } })),
    }),
    status: Object.freeze({ compose: (c) => composeStatusPage(c), parts: statusParts, runs: statusRuns, art: () => [] }),
    digivolve: Object.freeze({ compose: (c) => composeStatusPage(c), parts: digiParts, runs: digiRuns, art: () => [] }),
    equipment: Object.freeze({ compose: (c) => composeStatusPage(c), parts: equipParts, runs: equipRuns, art: () => [] }),
    window: Object.freeze({ compose: (c) => renderWindowPage(c), parts: windowParts, runs: windowRuns, art: () => [] }),
    "name-entry": Object.freeze({ compose: (c) => composeNameEntry(c, { word: "NAME" }), parts: nameEntryParts, runs: nameEntryRuns, art: () => [] }),
    memcard: Object.freeze({ compose: (c) => composeMemcard(c), parts: memcardParts, runs: memcardRuns, art: () => [] }),
    wizard: Object.freeze({ compose: (c) => composeWizard(c), parts: wizardParts, runs: wizardRuns, art: () => [] }),
    net: Object.freeze({ compose: (c) => composeNet(c), parts: netParts, runs: netRuns, art: () => [] }),
    map: Object.freeze({ compose: (c) => composeMapPage(c), parts: mapParts, runs: mapRuns, art: () => [] }),
    language: Object.freeze({ compose: (c) => composeLanguage(c), parts: languageParts, runs: languageRuns, art: () => [] }),
    end: Object.freeze({ compose: (c) => composeEnd(c), parts: endParts, runs: endRuns, art: () => [] }),
    // the recorded book numbers are the old composer's: it called the footer without the stage, so the fixtures pin that call (the live
    // screen passes the real stage, which drops the off-screen sky wedge on a tall stage; the rendered text and rows are unchanged)
    "book-options": Object.freeze({ compose: (c) => composeBook({ ...c, stage: undefined }, { dimClut: true }), parts: bookOptionsParts, runs: bookOptionsRuns, art: () => [] }),
    "book-glossary": Object.freeze({ compose: (c) => composeBook({ ...c, stage: undefined }, { dimClut: true }), parts: bookGlossaryParts, runs: bookGlossaryRuns, art: () => [] }),
    "book-map": Object.freeze({ compose: (c) => composeBook({ ...c, stage: undefined }, { dimClut: true, rows: false }), parts: bookMapParts, runs: bookMapRuns, art: () => [] }),
    balloon: Object.freeze({ compose: (c) => composeTalk(c), parts: balloonParts, runs: balloonRuns, art: () => [] }),
    band: Object.freeze({ compose: (c) => composeTalk(c, { name: "Sign" }), parts: msgBandParts, runs: msgBandRuns, art: () => [] }),
    help: Object.freeze({ compose: (c) => renderWindowPage(c, { messageWindow: true }), parts: helpBandParts, runs: helpBandRuns, art: () => [] }),
    placecard: Object.freeze({ compose: (c) => composePlaceCard(c, { quads: PLACE_CARD }), parts: () => [], runs: placeCardRuns, art: () => [] }),
    report: Object.freeze({ compose: (c) => composeReport(c), parts: reportParts, runs: reportRuns, art: () => [] }),
    confirm: Object.freeze({ compose: (c) => renderWindowPage(c), parts: confirmParts, runs: confirmRuns, art: () => [] }),
    quantity: Object.freeze({ compose: (c) => renderWindowPage(c), parts: quantityParts, runs: quantityRuns, art: () => [] }),
});

// ------------------------------------------------------------------------------------------------ what node can measure
/** The page: placement, bleed limit and visible native stage at one window size (the same maths the overlay uses). */
function pageOf(size) {
    const [W, H] = size.split("x").map(Number);
    const s = Math.min(W / 320, H / 240);
    const ox = (W - 320 * s) / 2, oy = (H - 240 * s) / 2;
    return { pl: { s, sy: s, ox, oy }, limit: { left: 0, top: 0, right: W, bottom: H }, stage: { x0: -ox / s, y0: -oy / s, x1: (W - ox) / s, y1: (H - oy) / s } };
}
const snap = (rect, page) => {
    const r = snapRect(rect, page.pl, { x: 0, y: 0 }, page.limit);
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
};
/** One fixture at one size: outer boxes in draw order, art slots keyed by the claimed clip, strings in reading order. */
function project(fixture, size) {
    const page = pageOf(size);
    const parts = fixture.parts(), runs = fixture.runs();
    const out = fixture.compose({ parts, runs, stage: page.stage });
    const boxes = out.filter((p) => p.rect && !BOX_SKIP.has(p.kind))
        .map((p) => ({ kind: p.kind, part: p.part ?? null, rect: snap(p.rect, page) }));
    const art = fixture.art(parts).map((a) => ({ clip: a.clip, rect: snap(a.rect, page) }));
    const strings = out.filter((p) => p.kind === "text" && typeof p.text === "string")
        .map((p, i) => ({ text: p.text, y: p.rect.y, x: p.rect.x, i }))
        .sort((a, b) => a.y - b.y || a.x - b.x || a.i - b.i)
        .map((s) => s.text);
    return { boxes, art, strings };
}

function buildGolden() {
    const fixtures = {};
    for (const [name, fixture] of Object.entries(FIXTURES)) {
        fixtures[name] = {};
        for (const size of SIZES) fixtures[name][size] = project(fixture, size);
    }
    return { version: 1, tolerance: TOLERANCE, sizes: [...SIZES], fixtures };
}

// ------------------------------------------------------------------------------------------------ the gates
const near = (a, b) => Math.abs(a - b) <= TOLERANCE;
function sameRect(label, want, got) {
    for (const k of ["left", "top", "right", "bottom", "width", "height"]) {
        assert.ok(near(want[k], got[k]), `${label}: ${k} ${want[k]} -> ${got[k]}`);
    }
}
function compareGolden(golden, actual) {
    assert.deepEqual(actual.sizes, golden.sizes, "the four plan sizes");
    for (const [name, fixture] of Object.entries(FIXTURES)) {
        for (const size of SIZES) {
            const want = golden.fixtures[name][size], got = project(fixture, size);
            assert.equal(got.boxes.length, want.boxes.length, `${name} ${size}: outer box count`);
            want.boxes.forEach((b, i) => {
                const g = got.boxes[i];
                assert.equal(g.kind, b.kind, `${name} ${size}: boxes[${i}] kind`);
                assert.equal(g.part, b.part, `${name} ${size}: boxes[${i}] part`);
                sameRect(`${name} ${size}: boxes[${i}]`, b.rect, g.rect);
            });
            assert.equal(got.art.length, want.art.length, `${name} ${size}: art slot count`);
            want.art.forEach((a, i) => {
                assert.equal(got.art[i].clip, a.clip, `${name} ${size}: art[${i}] clip`);
                sameRect(`${name} ${size}: art[${i}]`, a.rect, got.art[i].rect);
            });
            assert.equal(got.strings.length, want.strings.length, `${name} ${size}: string count`);
            want.strings.forEach((s, i) => assert.equal(got.strings[i], s, `${name} ${size}: strings[${i}]`));
        }
    }
}

if (WRITE) {
    writeFileSync(GOLDEN, `${JSON.stringify(buildGolden(), null, 2)}\n`);
} else {
    test("golden: the old home and picker output matches tests/ui-c-golden.json at the four plan sizes", () => {
        const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
        compareGolden(golden, buildGolden());
    });
}
