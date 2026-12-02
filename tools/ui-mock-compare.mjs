#!/usr/bin/env node
// Dev tool (not shipped): the mock-compare script (story 4.6). It compares the overlay's outer part boxes with the boxes of the design's own
// render HTML (C:\Users\dorij\scratch\ui-alloy\design\render\C*.html, the 1280x720 mocks) at 1280x720, the size of the mock box, and prints
// one difference in design px per matched part, the number matched and the unmatched parts by name.
//   run (Windows node, it attaches to the shared warm Chrome on the AMD GPU):
//     node tools/ui-mock-compare.mjs --ids=home --sizes=1280x720 [--tol=1] [--dump] [--tab=<name>]
//   ids: the lab ids to compare (default: every non-pixel id in MOCK_OF); sizes: only 1280x720 is compared, the mock box size; tol: the
//   per-part tolerance in design px (default TOLERANCE); dump: include the raw mock and overlay boxes in the JSON file. The server on
//   localhost:8090 must already be up ("server down", exit 2). Raw CDP over WebSocket (no Playwright), attached to the shared warm Chrome
//   (tools/ui-warm.mjs), own tab; a named tab (--tab) is reused already booted and left open. The first lines are the Chrome version and the WebGL renderer; SwiftShader / llvmpipe / anything that is not the AMD
//   GPU = "STOP: not the AMD GPU", exit 3. Output: the per-part lines on stdout and every result in
//   C:\Users\dorij\scratch\ui-alloy\mock-compare.json (outside the repo). Exit 0 only when every matched part is inside the tolerance.
// Exit codes: 0 ok, 1 a part is outside the tolerance (or an error), 2 server down, 3 not the AMD GPU.
//
// How a part is matched (rule fixed on the C1..C8 render files): every mock part is given the identity of the design part it is (card0,
// card0.portrait, row3, cell0.4, slot2, key17, ...) from its shape and place in its family render; every overlay part is given the same
// identity from its data-uic-part role and its key (card0, row3, cell0.4, slot2, key17, ...). Only parts with the same identity are paired,
// so a whole-family mock part the screen does not draw (a picker portrait, a keyboard, a footer) is "not drawn here", never a difference.
// A missing slot inside an identity group the screen does draw (card0 and card2 but no card1) is a failure. A screen whose mock shares no
// identity with it is "not compared", never "inside". Text and full-canvas svg backdrops are not compared here: the string runs are graded
// by tests/ui-c-golden.test.js and __uiC.texts()/layout(), and a full-canvas svg is the mock's backdrop, not a part.
// A box-shadow with no blur (the keycap's 4 px ledge) is part of the mock box; soft glows and filter shadows are not.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { rendererOk } from "./ui-screens.mjs";
import { attachTab, closeTab } from "./ui-warm.mjs";

/**
 * @typedef {{ left: number, top: number, right: number, bottom: number, width: number, height: number }} Rect
 * @typedef {{ name: string, kind: string, rect: Rect, cls?: string, text?: string, id?: string | null }} MockRect
 * @typedef {{ key: string, kind: string, part?: string, rect: Rect, id?: string | null }} OverlayRect
 * @typedef {{ kind: string, name: string, key: string, diff: number, mock: Rect, overlay: Rect }} RectPair
 * @typedef {{ pairs: RectPair[], matched: number, unmatchedMock: { kind: string, name: string }[], unmatchedOverlay: { kind: string, key: string }[],
 *   missing: { kind: string, name: string }[], worst: number, worstName: string, status: "inside" | "outside" | "not compared", withinTol: boolean }} RectCompare
 * @typedef {{ id: string, task: string, parent?: string | null, steps: readonly (readonly unknown[])[] | null, needs?: readonly string[] }} LabRow
 */

/** The lab id -> mock render file (the mock column of the data map, story 2.1). One entry for every non-pixel lab id. */
export const MOCK_OF = Object.freeze({
    home: "C1", items: "C2", folders: "C2", demo: "C5", help: "C5",
    inn: "C5", lab: "C5", counter: "C5", sellCat: "C5", cardShop: "C5",
    deck: "C3", formation: "C2", swap: "C2", techPartner: "C2", techList: "C2",
    statusPartner: "C2", labPartner: "C5", gym: "C5", itemTarget: "C2", equipWho: "C2",
    switch: "C5", bag: "C3", techTarget: "C2", equipGrid: "C4", buy: "C5",
    sellList: "C5", pawnBuy: "C5", album: "C3", deckActions: "C5", deckGrid: "C3",
    cardBuy: "C5", chart: "C3", drill: "C3", statusSheet: "C4", digivolve: "C4",
    equipment: "C4", effects: "C5", pawnEffects: "C5", gymResult: "C5", report: "C4",
    reportLevel: "C4", battleWon: "C8", buyQty: "C5", buyConfirm: "C5", equip: "C5",
    equipped: "C5", sellQty: "C5", sellConfirm: "C5", refusal: "C5", cardBuyConfirm: "C5",
    gymConfirm: "C5", saveConfirm: "C7", loadConfirm: "C7", yesno: "C5", choice: "C5",
    itemUse: "C3", placecard: "C6b", talk: "C6", talkPlain: "C6", talkLegacy: "C6",
    helpPage: "C6", map: "C7", deckRename: "C7", language: "C7", registration: "C7",
    name: "C7", nameKeys: "C7", assetmode: "C7", end: "C7", save: "C7",
    load: "C7", commands: "C8", battleMsg: "C8", tech: "C8", dv: "C8",
    tag: "C8", dna: "C8", item: "C8", quests: "C7", glossary: "C7", glossary2: "C7",
    glossaryItems: "C7", optGame: "C7", optScreen: "C7", optSound: "C7", optEffects: "C7",
    optEffectsCat: "C7", mapscreen: "C7", fly: "C7", savequad: "C7", status: "C4",
    cardalbum: "C3",
});

/** The tolerance in design px: the old pause home's largest matched difference (0.98) rounded up to 1. Recorded in the plan file. */
export const TOLERANCE = 1;

/** The graphic kinds the compare grades. Text (kind text / type), backdrops and art are not part of this compare. */
const SHAPE_KINDS = Object.freeze(["plate", "bar", "icon", "ringGauge"]);

const MOCK_DIR = "C:\\Users\\dorij\\scratch\\ui-alloy\\design\\render";
// B131: a WSL/Linux node must not treat the Windows path as a relative name and write "C:\Users\..." files into the repo root.
const WIN_OUT = "C:\\Users\\dorij\\scratch\\ui-alloy";
const OUT = process.platform === "win32" ? WIN_OUT : path.join(os.homedir(), "scratch", "ui-alloy");
/** The result file; off Windows it lives in the WSL home, never as a literal "C:\..." name in the repo (B131). */
export const JSON_OUT = path.join(OUT, "mock-compare.json");
const MOCK_SIZE = "1280x720";
const BASE = "http://localhost:8090/";
const GAME = BASE + "index.html?skipTitle=1&noEncounters=1";
const HOST = BASE + "__screens-host";
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
/** One option value of the command line, or the fallback. */
const opt = (/** @type {string} */ name, /** @type {string} */ fallback) => { const a = process.argv.slice(2).find((x) => x.startsWith("--" + name + "=")); return a ? a.slice(name.length + 3) : fallback; };
/** A boolean flag on the command line. */
const flag = (/** @type {string} */ name) => process.argv.slice(2).includes("--" + name);
const round2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;

// ------------------------------------------------------------------------------------------------ pure helpers (tested)

/** The larger of the four edge differences of two boxes, in page px (the mock is 1280x720, so page px = design px). */
export function rectDiff(/** @type {Rect} */ a, /** @type {Rect} */ b) {
    return round2(Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.right - b.right), Math.abs(a.bottom - b.bottom)));
}

/** Sort by top then left; a stable sort keeps the caller's order for boxes at the same spot. */
const byTopLeft = (/** @type {{ rect: Rect }} */ a, /** @type {{ rect: Rect }} */ b) => a.rect.top - b.rect.top || a.rect.left - b.rect.left;

/** A per-role counter: the first part of a role is slot 0, the next slot 1, and so on (DOM order inside one render file is stable). */
const slots = () => {
    /** @type {Record<string, number>} */
    const n = {};
    return (/** @type {string} */ role) => {
        const k = n[role] ?? 0;
        n[role] = k + 1;
        return role + k;
    };
};

/** The row/col of a C3 cell from its place in the render: col 0 starts at x 248 (row 0 at y 110), col 1 at x 660 (row 0 at y 116). */
function cellId(/** @type {Rect} */ r) {
    if (r.width === 396 && r.height === 44) return "cell0.0";
    if (r.width === 372 && r.height === 32) {
        const col = r.left < 600 ? 0 : 1;
        const row = col === 0 ? Math.round((r.top - 156) / 40) + 1 : Math.round((r.top - 116) / 40);
        return `cell${col}.${row}`;
    }
    return null;
}

/**
 * Give every mock box its design identity from the family render it comes from. A box with no identity is still listed (not drawn here);
 * it is never paired by position. The family rules read the render's own shapes: cards and portraits are 488x120 / 100x100, lists are
 * 372x32 cells, the C7 keyboard is 45x52 slots and 36x44 keys, and so on.
 * @param {string} family C1..C8, C6b
 * @param {readonly MockRect[]} parts
 * @returns {MockRect[]}
 */
export function identifyMock(family, parts) {
    const next = slots();
    let row = 0, card = 0, portrait = 0, ring = 0, bar = 0, key = 0, special = 0, slot = 0;
    return parts.map((p) => {
        const r = p.rect, w = r.width, h = r.height;
        let id = null;
        if (family === "C1") {
            if (p.kind === "plate") {
                if (w >= 480 && h >= 118) id = "card" + card++;
                else if (w === 408 && h === 62) id = "money";
                else if (w === 720 && h === 60) id = "header";
                else if (h === 52 || h === 38) id = "row" + row++;
            } else if (p.kind === "bar") id = "bar" + bar++;
            else if (p.kind === "icon" && p.name.startsWith("keycap")) id = "badge";
            else if (p.kind === "ringGauge") id = "ring" + ring++;
            else if (p.kind === "icon") id = w <= 14 && h >= 60 ? "row.bracket" : w >= 30 && w <= 38 && h >= 30 && h <= 38 ? "row.orb" : null;
        } else if (family === "C2") {
            if (p.kind === "plate") {
                if (w >= 600 && h >= 118) id = "card" + card++;
                else if (w === 100 && h === 100) id = "portrait" + portrait++;
                else if (w >= 600 && h === 66) id = "header";
            } else if (p.kind === "bar") id = "bar" + bar++;
            else if (p.kind === "icon" && p.name.startsWith("keycap")) id = "badge";
            else if (p.kind === "ringGauge") id = "ring" + ring++;
            else if (p.kind === "icon") id = w === 16 && h === 120 ? "card0.bracket" : w >= 24 && w <= 36 && h >= 30 && h <= 36 ? "card0.orb" : null;
        } else if (family === "C3") {
            if (p.kind === "plate") {
                if (w === 1280 && h === 408) id = "window0";
                else if (w === 300 && h === 42) id = "tab";
                else if (w === 1084 && h === 56) id = "strip";
                else id = cellId(r);
            } else if (p.kind === "icon" && p.name.startsWith("keycap")) id = next("key");
            else if (p.kind === "icon") id = w === 30 && h === 30 ? "orb0" : null;
        } else if (family === "C4") {
            if (p.kind === "plate") {
                if (w === 608 && h === 120) id = "card" + card++;
                else if (w === 100 && h === 100) id = "portrait" + portrait++;
            } else if (p.kind === "bar" && w === 150 && h === 9) id = "bar" + bar++;
            else if (p.kind === "ringGauge") id = "ring" + ring++;
        } else if (family === "C5") {
            if (p.kind === "plate") {
                if (w === 410 && h === 56) id = "name";
                else if (w >= 470 && h === 56 && r.left >= 700) id = "money";
                else if (w >= 700 && h === 62 && r.left > 400) id = "priceWin";
                else if (w >= 580 && h === 122) id = "window0";
                else if (w >= 540 && h === 46) id = "window0.row0";
                else if (w >= 500 && h === 38) id = "window0.row1";
                else if (w === 444 && h === 56) id = "info";
                else if (w === 228 && h === 84) id = "qty";
                else if (w >= 1000 && h === 62) id = "detail";
                else if (w >= 600 && h === 52 && r.left < 100) id = "footerRow";
                else if (w >= 470 && h === 52 && r.left >= 700) id = "total";
            } else if (p.kind === "icon" && p.name.startsWith("keycap")) id = "badge";
            else if (p.kind === "icon") id = w === 28 && h === 28 ? "window0.orb" : w === 24 && h === 56 ? "spinArrows" : null;
        } else if (family === "C6") {
            if (p.kind === "plate" && w === 180 && h === 36) id = "nameTab";
        } else if (family === "C6b") {
            if (p.kind === "plate") id = "placePlate";
        } else if (family === "C7") {
            if (p.kind === "plate") {
                if (w === 816 && h === 66) id = "header";
                else if (w === 108 && h === 106) id = "portrait";
                else if (w === 783 && h === 404) id = "keyboard";
            } else if (p.kind === "icon" && p.name.startsWith("keycap")) {
                if (w === 36) id = "key" + key++;
                else if (r.top < 260 && w >= 40 && w <= 46) id = "slot" + slot++;
                else id = "special" + special++;
            } else if (p.kind === "icon" && w === 24 && h === 24) id = "orb0";
        }
        return { ...p, id };
    });
}

/** True when a C7 page is the keyboard page the C7 render shows (the book pages and the chooser are not that page). */
const isKeyboardPage = (/** @type {readonly OverlayRect[]} */ parts) =>
    parts.some((p) => p.part === "keyboard" || /^kb0\.key\d+\.plate$/.test(p.key) || /^slot0\.\d+\.plate$/.test(p.key));

/**
 * Give every overlay box the same design identity as its mock. The identity comes from the part role the composer wrote (data-uic-part)
 * plus the slot in its key (card0, win0.row2, cell0.4, slot3, kb0.key17...), never from its position among other kinds.
 * @param {string} family C1..C8, C6b
 * @param {readonly OverlayRect[]} parts
 * @returns {OverlayRect[]}
 */
export function identifyOverlay(family, parts) {
    const keyboardPage = isKeyboardPage(parts);
    const c3List = parts.some((p) => p.part === "cell" || p.part === "cellEmpty");
    // C5's render is the two-row confirm box. Only a window with rows 0 and 1 and no row 2 is that box; a topic/list window is another page.
    /** @type {Map<number, Set<number>>} */
    const c5WindowRows = new Map();
    for (const p of parts) {
        const m = /^win(\d+)\.row(\d+)/.exec(p.key);
        if (m) {
            const i = Number(m[1]), r = Number(m[2]);
            const set = c5WindowRows.get(i) ?? new Set();
            set.add(r);
            c5WindowRows.set(i, set);
        }
    }
    /** The live window plate width of a C5 window index (the render's confirm box is 590 wide; a full-width band is another page). */
    /** @type {Map<number, number>} */
    const c5WindowWidth = new Map();
    for (const p of parts) {
        const m = /^win(\d+)\.plate$/.exec(p.key);
        if (m) c5WindowWidth.set(Number(m[1]), p.rect.width);
    }
    const c5Confirm = (/** @type {number} */ i) => {
        const rows = c5WindowRows.get(i);
        return !!rows && rows.has(1) && !rows.has(2) && (c5WindowWidth.get(i) ?? 0) <= 700;
    };
    const c5Rows = [...c5WindowRows.keys()].some(c5Confirm);
    const identified = parts.map((p) => {
        const k = p.key, part = p.part ?? "";
        let id = null;
        if (part === "card") id = "card" + (/(\d+)/.exec(k)?.[1] ?? "");
        else if (part === "portrait") {
            if (family === "C7" && !keyboardPage) id = null;
            else id = "portrait" + (/(\d+)/.exec(k)?.[1] ?? "");
        } else if (part === "cardRing") id = "ring" + (/(\d+)/.exec(k)?.[1] ?? "");
        else if (part === "cardBar") { const n = Number(/(\d+)/.exec(k)?.[1] ?? 0); id = "bar" + (2 * n + (/hp/.test(k) ? 0 : 1)); }
        else if (part === "header") id = family === "C7" && !keyboardPage ? null : "header";
        else if (part === "money") id = family === "C5" ? (c5Rows ? "money" : null) : "money";
        else if (part === "name") id = family === "C5" ? (c5Rows ? "name" : null) : "name";
        else if (part === "priceWin") id = family === "C5" ? (c5Rows ? "priceWin" : null) : null;
        else if (part === "window") {
            if (family === "C5") { const n = /^win(\d+)/.exec(k)?.[1]; id = n != null && c5Confirm(Number(n)) ? "window" + n : null; }
            else if (family === "C3") id = c3List ? "window0" : null;
            else if (family === "C7" && keyboardPage) id = "keyboard";
        } else if (part === "keyboard") id = family === "C7" ? "keyboard" : null;
        else if (part === "row") {
            const m = /^win(\d+)\.row(\d+)/.exec(k);
            if (m && family === "C5" && c5Confirm(Number(m[1]))) id = `window${m[1]}.row${m[2]}`;
            else if (family === "C1" && /^row(\d+)/.test(k)) id = "row" + /^row(\d+)/.exec(k)?.[1];
        } else if (part === "cell" || part === "cellFrame" || part === "cellEmpty") {
            const m = /cell(?:\.empty)?(\d+)\.(\d+)/.exec(k);
            if (m) id = `cell${m[1]}.${m[2]}`;
        } else if (part === "strip" || (part === "detail" && family === "C3")) id = family === "C3" ? (c3List ? "strip" : null) : "strip";
        else if (part === "detail" && family === "C5") id = c5Rows ? "detail" : null;
        else if (part === "tab" || part === "bookTab") id = family === "C3" ? (c3List ? "tab" : null) : null;
        else if (part === "listWin" || part === "listWindow") id = family === "C3" ? (c3List ? "window0" : null) : null;
        else if (part === "orb") {
            const card = /^card(\d+)/.exec(k);
            if (family === "C5") { const n = /^win(\d+)\.orb/.exec(k)?.[1]; id = n != null && c5Confirm(Number(n)) ? "window" + n + ".orb" : null; }
            else if (family === "C3") id = c3List ? "orb0" : null;
            else if (family === "C1" || family === "C2") id = k.startsWith("row.") ? "row.orb" : card ? "card" + card[1] + ".orb" : null;
            else if (family === "C7" && keyboardPage) id = "orb0";
        } else if (part === "bracket") {
            const card = /^card(\d+)/.exec(k);
            if (family === "C1") id = k.startsWith("row.") ? "row.bracket" : card ? "card" + card[1] + ".bracket" : null;
            else if (family === "C2") id = card ? "card" + card[1] + ".bracket" : k.startsWith("row.") ? "row.bracket" : null;
        }
        else if (part === "badge" || part === "headerIcon") id = family === "C1" ? "badge" : null;
        else if (part === "hintIcon") {
            if (family === "C2") id = k.startsWith("footer.") ? "badge" : null;
            else if (family === "C1" && k.startsWith("footer.")) id = "badge";
        }
        else if (part === "nameTab") id = family === "C6" && k.startsWith("bln.") ? "nameTab" : null;
        else if (part === "pcPlate") id = family === "C6b" ? "placePlate" : null;
        else if (/^slot0\.\d+\.plate$/.test(k)) id = "slot" + k.split(".")[1];
        else if (/^kb0\.key\d+\.plate$/.test(k)) id = "key" + /key(\d+)/.exec(k)?.[1];
        else if (k.startsWith("btn@")) id = "special";
        return { ...p, id };
    });
    const specials = identified.filter((p) => p.id === "special").sort(byTopLeft);
    specials.forEach((p, i) => { p.id = "special" + i; });
    return identified;
}

/**
 * Compare the mock boxes with the overlay's boxes by design identity. Each matched part carries one difference in page px; extras on
 * either side are "not drawn here" (mock) or "not compared" (overlay); a gap in a slot group the screen does draw is a missing part.
 * A screen with no shared identity is "not compared", never "inside". Boxes of different identities are never paired.
 * @param {readonly MockRect[]} mockRects
 * @param {readonly OverlayRect[]} overlayRects
 * @param {number} tol tolerance in design px
 * @returns {RectCompare}
 */
export function compareRects(mockRects, overlayRects, tol) {
    /** @type {Map<string, MockRect>} */
    const mockById = new Map();
    for (const r of mockRects) if (r.id && !mockById.has(r.id)) mockById.set(r.id, r);
    // an identity that two overlay parts claim is ambiguous (a band split into three plates): do not pair either side.
    /** @type {Map<string, number>} */
    const idCount = new Map();
    for (const r of overlayRects) if (r.id) idCount.set(r.id, (idCount.get(r.id) ?? 0) + 1);
    /** @type {Map<string, OverlayRect>} */
    const overlayById = new Map();
    for (const r of overlayRects) if (r.id && idCount.get(r.id) === 1) overlayById.set(r.id, r);
    /** @type {RectPair[]} */
    const pairs = [];
    for (const [id, a] of mockById) {
        const b = overlayById.get(id);
        if (b) pairs.push({ kind: a.kind, name: a.name, key: b.key, diff: rectDiff(a.rect, b.rect), mock: a.rect, overlay: b.rect });
    }
    /** @type {{ kind: string, name: string, id: string }[]} */
    const unmatchedMock = mockRects.filter((r) => !r.id || !overlayById.has(r.id)).map((r) => ({ kind: r.kind, name: r.name, id: r.id ?? "-" }));
    /** @type {{ kind: string, key: string, id: string }[]} */
    const unmatchedOverlay = overlayRects.filter((r) => !r.id || !mockById.has(r.id) || overlayById.get(r.id) !== r).map((r) => ({ kind: r.kind, key: r.key, id: r.id ?? "-" }));
    // a missing slot: the screen has slot 0 and slot 2 of an identity group but no slot 1 (trailing slots are just a shorter screen).
    /** @type {{ kind: string, name: string }[]} */
    const missing = [];
    /** @type {Map<string, { mock: Map<number, MockRect>, live: Set<number> }>} */
    const groups = new Map();
    for (const r of mockRects) {
        const m = /^(.*?)(\d+)$/.exec(r.id ?? "");
        if (!m) continue;
        const g = groups.get(m[1]) ?? { mock: new Map(), live: new Set() };
        g.mock.set(Number(m[2]), r);
        groups.set(m[1], g);
    }
    for (const r of overlayRects) {
        const m = /^(.*?)(\d+)$/.exec(r.id ?? "");
        if (!m) continue;
        groups.get(m[1])?.live.add(Number(m[2]));
    }
    for (const g of groups.values()) {
        const live = [...g.live].sort((a, b) => a - b);
        if (live.length < 2) continue;
        const lo = live[0] ?? 0, hi = live[live.length - 1] ?? 0;
        for (const [n, r] of g.mock) if (n > lo && n < hi && !g.live.has(n)) missing.push({ kind: r.kind, name: r.name });
    }
    let worst = 0, worstName = "";
    for (const p of pairs) if (p.diff > worst) { worst = p.diff; worstName = p.name + "~" + p.key; }
    for (const m of missing) if (!worstName) worstName = m.name + "~missing";
    const status = pairs.length === 0 && missing.length === 0 ? "not compared" : worst <= tol && missing.length === 0 ? "inside" : "outside";
    return { pairs, matched: pairs.length, unmatchedMock, unmatchedOverlay, missing, worst: round2(worst), worstName, status, withinTol: status === "inside" };
}

// ------------------------------------------------------------------------------------------------ page-side extraction
// Both builders are stringified and evaluated in the page; they must not use anything of this file. Text and full-canvas svgs are left out.

/** The mock's graphic part boxes: .pl plates, .tr bars, .kc keycaps, and svg icons / ring gauges that are not the full-canvas backdrop. */
function mockPartsInPage() {
    const cv = document.querySelector(".cv");
    if (!cv) return { box: null, parts: [] };
    const box = cv.getBoundingClientRect();
    const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
    /** A solid box-shadow (blur 0, not inset) is part of the visible box (the keycap ledge); soft glows are not. */
    const ledge = (/** @type {Element} */ el) => {
        const exp = { left: 0, top: 0, right: 0, bottom: 0 };
        const sh = getComputedStyle(el).boxShadow;
        if (!sh || sh === "none") return exp;
        for (const part of sh.split(/,(?![^(]*\))/)) {
            if (/inset/.test(part)) continue;
            const nums = part.match(/-?\d+(?:\.\d+)?px/g);
            if (!nums || nums.length < 2) continue;
            const [x, y, blur = 0, spread = 0] = nums.map(parseFloat);
            if (blur > 0) continue;
            exp.right = Math.max(exp.right, x + spread);
            exp.left = Math.max(exp.left, -(x - spread));
            exp.bottom = Math.max(exp.bottom, y + spread);
            exp.top = Math.max(exp.top, -(y - spread));
        }
        return exp;
    };
    /** @type {{ name: string, kind: string, rect: { left: number, top: number, right: number, bottom: number, width: number, height: number } }[]} */
    const parts = [];
    const add = (/** @type {string} */ name, /** @type {string} */ kind, /** @type {Element} */ el) => {
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height) return;
        const sh = ledge(el);
        const left = Math.max(box.left, b.left - sh.left), top = Math.max(box.top, b.top - sh.top);
        const right = Math.min(box.right, b.right + sh.right), bottom = Math.min(box.bottom, b.bottom + sh.bottom);
        if (right <= left || bottom <= top) return;
        parts.push({ name, kind, rect: { left: r2(left), top: r2(top), right: r2(right), bottom: r2(bottom), width: r2(right - left), height: r2(bottom - top) } });
    };
    cv.querySelectorAll(".pl").forEach((el, i) => add("plate#" + i, "plate", el));
    cv.querySelectorAll(".tr").forEach((el, i) => add("bar#" + i, "bar", el));
    cv.querySelectorAll(".kc").forEach((el, i) => add("keycap#" + i, "icon", el));
    cv.querySelectorAll("svg").forEach((el, i) => {
        const b = el.getBoundingClientRect();
        if (b.width >= box.width - 0.5 && b.height >= box.height - 0.5) return;     // a full-canvas svg is the mock's backdrop
        add("svg#" + i, b.width >= 80 && b.height >= 80 ? "ringGauge" : "icon", el);
    });
    return { box: { left: r2(box.left), top: r2(box.top), width: r2(box.width), height: r2(box.height) }, parts };
}

/** The topmost overlay scope's graphic part boxes (the newly opened screen), with keys and kinds from the DOM. */
function overlayPartsInPage() {
    const W = window;
    const ui = W.__uiC;
    if (!ui) return { scope: null, parts: [] };
    const keys = ui.layers();
    if (!keys.length) return { scope: null, parts: [] };
    const key = keys[keys.length - 1];
    const root = document.querySelector("#ui-c-root");
    const scope = root && root.querySelector('[data-uic-scope="' + key + '"]');
    if (!scope) return { scope: key, parts: [] };
    const rr = root.getBoundingClientRect();
    const shape = { plate: 1, bar: 1, icon: 1, ringGauge: 1 };
    const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
    const parts = [...scope.querySelectorAll("[data-uic-native]")]
        .filter((e) => shape[e.dataset.uicKind])
        .map((e) => {
            const r = e.getBoundingClientRect();
            return { key: e.dataset.uicKey, kind: e.dataset.uicKind, part: e.dataset.uicPart,
                rect: { left: r2(r.left - rr.left), top: r2(r.top - rr.top), right: r2(r.right - rr.left), bottom: r2(r.bottom - rr.top), width: r2(r.width), height: r2(r.height) } };
        });
    return { scope: key, parts };
}

// ------------------------------------------------------------------------------------------------ warm chrome + cdp
/** @type {Awaited<ReturnType<typeof attachTab>> | null} */
let tab = null;
/** @type {Awaited<ReturnType<typeof attachTab>>["client"] | null} */
let client = null;
/** @type {{ client: Awaited<ReturnType<typeof attachTab>>["client"], ephemeral: boolean, targetId: string, port: number } | null} a throwaway tab for the local mock files */
let mockTab = null;
const send = (/** @type {string} */ method, /** @type {object} */ params = {}) => client.send(method, params);
/** Evaluate in the page; the value comes back by value. @param {string} expr @param {number} [ms] */
const ev = (expr, ms = 120000) => client.ev(expr, ms, 300);
/** Close this run's own fresh tab; a named tab and the warm browser stay. */
async function cleanup() {
    try { client?.close(); } catch {}
    try { mockTab?.client.close(); } catch {}
    if (mockTab?.ephemeral && mockTab.targetId) await closeTab(mockTab.targetId, mockTab.port);
    if (tab?.ephemeral && tab.targetId) await closeTab(tab.targetId, tab.port);
}
async function serverUp() {
    try { const r = await fetch(BASE + "index.html"); return r.ok; } catch { return false; }
}

/** One key with the lab page's timing: 60 ms down, 140 ms up. */
async function press(/** @type {string} */ key) {
    const letter = key.length === 1;
    const init = `{ key: ${JSON.stringify(letter ? key.toLowerCase() : key)}, code: ${JSON.stringify(letter ? "Key" + key.toUpperCase() : key)}, bubbles: true, cancelable: true }`;
    await ev(`document.dispatchEvent(new KeyboardEvent("keydown", ${init}))`);
    await sleep(60);
    await ev(`document.dispatchEvent(new KeyboardEvent("keyup", ${init}))`);
    await sleep(140);
}
/** The layers the overlay shows right now. */
const layersNow = () => ev("window.__uiC ? window.__uiC.layers() : []");
/** Close the open screen: __labClose, then Escape up to 3 times, then __labClose again. */
async function closeAll() {
    await ev("window.__labClose && window.__labClose(); true");
    if (!(await layersNow()).length) return;
    for (let i = 0; i < 3; i++) {
        await press("Escape");
        // eslint-disable-next-line no-await-in-loop
        if (!(await layersNow()).length) return;
    }
    await ev("window.__labClose && window.__labClose(); true");
}

// ------------------------------------------------------------------------------------------------ main
async function main() {
    process.on("SIGINT", () => { try { client?.close(); } catch {} process.exit(2); });
    const tol = Number(opt("tol", String(TOLERANCE)));
    const sizes = opt("sizes", MOCK_SIZE).split(",").map((s) => s.trim()).filter(Boolean);
    const wanted = opt("ids", "").split(",").map((s) => s.trim()).filter(Boolean);
    const dump = flag("dump");
    /** @type {{ when: string, chrome: string, renderer: string, tolerance: number, sizes: Record<string, any> }} */
    const out = { when: new Date().toISOString(), chrome: "", renderer: "", tolerance: tol, sizes: {} };
    if (!(await serverUp())) { console.log("server down"); process.exit(2); }
    try {
        /** @type {Record<string, LabRow>} */
        const table = {};
        const tableMod = await import(pathToFileURL(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../web/ui-lab-screens.js")).href);
        for (const r of /** @type {LabRow[]} */ (tableMod.LAB_SCREENS)) table[r.id] = r;
        const ids = (wanted.length ? wanted : Object.keys(MOCK_OF)).filter((id) => MOCK_OF[id]);
        for (const id of ids) if (!table[id] || !table[id].steps) console.log(`skip ${id}: no key script`);

        tab = await attachTab(opt("tab", ""), {});
        client = tab.client;
        out.chrome = tab.browser;
        console.log("chrome: " + out.chrome);
        await send("Runtime.enable"); await send("Page.enable");
        const gl = await ev(`(()=>{const g=document.createElement('canvas').getContext('webgl'); const e=g&&g.getExtension('WEBGL_debug_renderer_info'); return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'';})()`);
        out.renderer = String(gl);
        console.log("renderer: " + gl);
        if (!rendererOk(gl)) { console.log("STOP: not the AMD GPU"); process.exitCode = 3; return; }

        // the mock boxes: each render file once, at the mock box size. A reused game tab is left alone: the local mock files get a throwaway
        // tab of their own, closed again after the measurement.
        let mockClient = client;
        if (!tab.isNew) {
            const m = await attachTab("", {});
            mockTab = { client: m.client, ephemeral: m.ephemeral, targetId: m.targetId, port: m.port };
            mockClient = m.client;
            await mockClient.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
            await mockClient.send("Runtime.enable"); await mockClient.send("Page.enable");
        }
        const msend = (/** @type {string} */ method, /** @type {object} */ params = {}) => mockClient.send(method, params);
        const mev = (/** @type {string} */ expr, /** @type {number} */ ms = 120000) => mockClient.ev(expr, ms, 300);
        /** @type {Map<string, MockRect[]>} */
        const mockParts = new Map();
        for (const m of [...new Set(ids.map((id) => MOCK_OF[id]))]) {
            const url = "file:///" + MOCK_DIR.replace(/\\/g, "/") + "/" + m + ".html";
            await msend("Page.navigate", { url });
            await sleep(900);
            const got = await mev(`(${mockPartsInPage.toString()})()`);
            mockParts.set(m, got && got.parts ? got.parts : []);
            if (dump) out.sizes[`mock-${m}`] = got;
        }
        if (mockTab) {
            try { mockTab.client.close(); } catch {}
            await closeTab(mockTab.targetId, mockTab.port);
            mockTab = null;
        }
        /** The design identity of every mock box, computed once per family render file. */
        /** @type {Map<string, MockRect[]>} */
        const mockIds = new Map();
        for (const [fam, parts] of mockParts) mockIds.set(fam, identifyMock(fam, parts).filter((p) => SHAPE_KINDS.includes(p.kind)));

        // the game: boot only when this tab is not already showing it in the HD look (a reused named tab keeps its running game)
        const gameReady = await ev(`!!(window.__labOpen && window.__state && window.__state.started && window.__uiC)`, 10000).catch(() => false);
        const modeOk = await ev(`localStorage.getItem("assetMode")==="hd"`, 5000).catch(() => false);
        if (!gameReady || !modeOk) {
            // clear the emulated size: a fresh game document does not start under a metrics override
            await send("Emulation.clearDeviceMetricsOverride");
            await send("Page.navigate", { url: HOST }); await sleep(900);
            await ev(`localStorage.setItem("assetMode","hd"); localStorage.setItem("dw2003.windowFill","1");`);
            await send("Page.navigate", { url: GAME });
            const ready = await ev(`(async () => { for (let i = 0; i < 400 && !(window.__labOpen && window.__state && window.__uiC); i++) await new Promise((r) => setTimeout(r, 50)); return !!(window.__labOpen && window.__state && window.__uiC); })()`, 90000);
            if (!ready) throw new Error("the game did not become ready in 60 s");
            await ev(`(async () => { for (let i = 0; i < 400; i++) { if (window.__uiC.layers().length === 0) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })()`, 60000);
        }
        await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });

        for (const size of sizes) {
            if (size !== MOCK_SIZE) { console.log(`${size}: skipped (the mock box is ${MOCK_SIZE})`); continue; }
            /** @type {Record<string, any>} */
            const results = {};
            for (const id of ids) {
                const row = table[id];
                if (!row || !row.steps) continue;
                await closeAll();
                for (const n of tableMod.needsFor(id)) {
                    const seed = tableMod.SEEDS[n];
                    if (seed) await ev(seed, 120000);
                }
                for (const s of tableMod.stepsFor(id) ?? []) {
                    if (s[0] === "eval") await ev(s[1], 120000);
                    else if (s[0] === "wait") await sleep(Number(s[1]));
                    else if (s[0] === "press") for (let i = 0, n = Number(s[2] ?? 1); i < n; i++) await press(String(s[1]));
                }
                const opened = await ev(`(async () => { for (let i = 0; i < 200; i++) { if (window.__uiC.layers().length > 0) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })()`, 30000);
                if (!opened) { console.log(`skip ${id}: no look C layer appeared`); continue; }
                // the scope can be in the layer list a frame before its parts are built (a fold); wait for the first part, but let a
                // screen with no native part of its own (the fight report, the battle panels) go through after 1.5 s.
                await ev(`(async () => { for (let i = 0; i < 120; i++) { const ks = window.__uiC ? window.__uiC.layers() : []; const k = ks.length ? ks[ks.length - 1] : ""; const e = k ? document.querySelector('#ui-c-root [data-uic-scope="' + k.replace(/"/g, '\\"') + '"]') : null; if (e && e.querySelector('[data-uic-native][data-uic-kind=\"plate\"], [data-uic-native][data-uic-kind=\"bar\"], [data-uic-native][data-uic-kind=\"icon\"], [data-uic-native][data-uic-kind=\"ringGauge\"]')) return true; await new Promise((r) => setTimeout(r, 50)); } return false; })()`, 8000).catch(() => false);
                let ov = await ev(`(${overlayPartsInPage.toString()})()`);
                if (!ov || !ov.parts || !ov.parts.length) { await sleep(250); ov = await ev(`(${overlayPartsInPage.toString()})()`); }
                const mock = mockIds.get(MOCK_OF[id]) ?? [];
                const overlay = identifyOverlay(MOCK_OF[id], ov && ov.parts ? ov.parts : []).filter((p) => SHAPE_KINDS.includes(p.kind));
                const cmp = compareRects(mock, overlay, tol);
                results[id] = { mock: MOCK_OF[id], scope: ov && ov.scope ? ov.scope : null, ...cmp };
                const few = (/** @type {{ kind: string, name?: string, key?: string }[]} */ list) => {
                    const names = list.map((u) => u.kind + ":" + (u.name ?? u.key ?? ""));
                    return names.length <= 12 ? names.join(", ") : names.slice(0, 6).join(", ") + `, +${names.length - 6}`;
                };
                console.log(`${id} ${MOCK_OF[id]} ${size}`);
                for (const p of cmp.pairs) console.log(`  ${p.kind} ${p.name} ${p.key} ${p.diff}`);
                console.log(`  matched ${cmp.matched}`);
                console.log(`  not drawn here (mock): ${cmp.unmatchedMock.length ? few(cmp.unmatchedMock) : "none"}`);
                console.log(`  not compared (overlay): ${cmp.unmatchedOverlay.length ? few(cmp.unmatchedOverlay) : "none"}`);
                if (cmp.missing.length) console.log(`  missing (should be drawn): ${few(cmp.missing)}`);
                console.log(`  worst ${cmp.worst} (${cmp.worstName || "-"}) tolerance ${tol}`);
                console.log(`  verdict ${cmp.status}`);
                if (cmp.status !== "inside") process.exitCode = 1;
                if (dump) results[id] = { ...results[id], raw: { mock, overlay } };
            }
            out.sizes[size] = results;
        }
        console.log("result: " + JSON_OUT);
    } catch (e) {
        console.log("ERROR " + (e instanceof Error ? e.message : String(e)));
        process.exitCode ||= 1;
    } finally {
        fs.mkdirSync(OUT, { recursive: true });
        fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
        await cleanup();
    }
}

// main guard: the test imports this file for MOCK_OF, TOLERANCE and compareRects and must not start Chrome
const norm = (/** @type {string} */ p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) await main();
