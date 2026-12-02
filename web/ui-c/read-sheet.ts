// web/ui-c/read-sheet.ts -- look C reader for M-5 (the info sheets, C4). Claims and runs in, plain data out: no placement, no DOM.
// The strings are the game's own runs; the cursor token is the focus. It reads the EXP / TP plates, the stat and resistance columns,
// the tab panels and the See Digivolve form sheet + list, and keeps the claimed anchors and the runs the kit render places from.
import { ELEMENTS } from "./base.js";
import { isCursorToken } from "./icons.js";
import { isNum } from "./kit-number.js";
import type { UiClaimedPart, UiMatrix, UiRect, UiReportContext, UiRun } from "./types.js";

/** C4 sizes in native units: the header window starts at 616 dp; tab 390 x 46 dp; the panel body 18 dp right / 9 below the tab; rows 40 dp right / 17 below. */
export const SHEET = Object.freeze({
    headerX: (616 - 160) / 3, tabW: 390 / 3, tabH: 46 / 3, bodyDx: 18 / 3, bodyDy: 9, rowDx: 40 / 3, rowDy: 17, pitch: 14, rowH: 12, push: 12, lead: 8,
});
/** The See Digivolve form sheet (one clip): name tab, skill tab, stat window and technique panel sizes (native). */
export const FORM_SHEET = Object.freeze({ nameW: 124, tabH: 21, skillX: 154, statW: 88, top: 22, techRowX: 110, techRow0: 37, rows: 5, skillRow: 107 });
/** The See Digivolve forms list (three rows from 8 below its top) and the current-form choice plate left of it. */
export const FORM_LIST = Object.freeze({ rows: 3, row0: 8, rowX: 20, choiceX: -94, choiceY: 28, choiceW: 96, choiceH: 28 });

/** The number of rows a tab panel of native height `h` holds (C4: rows from 17 below the tab top, 14 apart, 4 native of frame below). */
export const panelRows = (h: number) => Math.max(0, Math.floor((h - 21) / SHEET.pitch));

/** One game text run as the sheet render places it: the string, its pen, its right anchor and the cursor flag. */
export interface SheetText {
    text: string;
    x: number;
    y: number;
    right: number | null;
    face: string | null;
    cursor: boolean;
}
/** One row of a lined window: its top, its runs and the game's cursor token on it. */
export interface SheetRow {
    top: number;
    texts: SheetText[];
    cursor: SheetText | null;
}
/** One column of stat / resistance numbers (grouped by their right edge). */
export interface SheetColumn {
    right: number;
    values: SheetText[];
    elements: boolean;
}
/** An EXP or TP plate: its claimed clip, rect, runs and the game's strings. */
export interface SheetPlateRead {
    part: UiClaimedPart;
    index: number;
    rect: UiRect;
    rel: UiMatrix;
    runs: UiRun[];
    texts: SheetText[];
}
/** A lined window the render draws: its rect, row x, push and rows. `underEdge` = the row with the orange under-edge. */
export interface SheetWindowRead {
    rect: UiRect;
    rel: UiMatrix;
    rowX: number;
    push: number;
    rows: SheetRow[];
    underEdge: number | null;
}
/** A stat window: its plate rect and the columns of numbers. */
export interface SheetStatRead {
    rect: UiRect;
    rel: UiMatrix;
    columns: SheetColumn[];
}
/** A tab panel: the tab plate, the body window and the game's title runs. */
export interface SheetTabRead {
    rel: UiMatrix;
    tab: UiRect;
    body: SheetWindowRead;
    titles: SheetText[];
}
/** One titled tab of the form sheet (name or skill) with the runs it holds. */
export interface SheetTabText {
    rect: UiRect;
    texts: SheetText[];
}
/** The See Digivolve form sheet: its stat window, technique window and two tabs. */
export interface SheetFormRead {
    rel: UiMatrix;
    stat: SheetStatRead;
    tech: SheetWindowRead;
    nameTab: SheetTabText;
    skillTab: SheetTabText;
}
/** The See Digivolve forms list and the current-form choice plate. */
export interface SheetFormListRead {
    rel: UiMatrix;
    list: SheetWindowRead;
    choice: SheetWindowRead;
}
/** One renderable sheet piece, in the game's draw order. */
export type SheetPiece =
    | { kind: "expPlate"; index: number; read: SheetPlateRead }
    | { kind: "tpPlate"; index: number; read: SheetPlateRead }
    | { kind: "statWin"; index: number; read: SheetStatRead }
    | { kind: "tabPanel"; index: number; read: SheetTabRead }
    | { kind: "headerWin" | "slotWin"; index: number; read: SheetWindowRead }
    | { kind: "formList"; index: number; read: SheetFormListRead }
    | { kind: "formSheet"; index: number; read: SheetFormRead };

/** A label and a number of a plate (the M-5 `exp` / `tp` fields). */
export interface SheetLabelNumber {
    label: string;
    number: string;
}
/** One stat / resistance entry of the M-5 model. */
export interface SheetStatModel {
    number: string;
    chip: string;
}
export interface SheetResistModel {
    number: string;
    chip: string;
    cap: string;
}
/** One tab panel of the M-5 model. */
export interface SheetPanelModel {
    title: string;
    rows: string[];
    focus: boolean;
}
/** The M-5 model plus the pieces and runs the kit render places from. */
export interface SheetRead {
    exp: SheetLabelNumber;
    tp: SheetLabelNumber | null;
    stats: SheetStatModel[];
    resist: SheetResistModel[];
    panels: SheetPanelModel[];
    form: { sheet: string; list: string };
    pieces: SheetPiece[];
    /** every run this read consumed, so the page's rest-text part never draws it twice */
    usedRuns: UiRun[];
}

/** The native rect of a claimed clip before its matrix (the game's draw position + the clip's pixel bounds). */
export const localRect = (p: UiClaimedPart): UiRect => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });
/** A rect that runs on to the right screen edge (the C panels bleed right). */
const toRight = (x: number, y: number, h: number, right = 320): UiRect => ({ x, y, w: Math.max(right, 320) - x, h });
const mid = (r: { y: number; }) => r.y + 4.5;
const inside = (r: UiRun, rc: UiRect) => r.x >= rc.x - 1 && r.x < rc.x + rc.w && mid(r) >= rc.y && mid(r) < rc.y + rc.h;
const takeFree = (runs: UiRun[], used: Set<UiRun>, rc: UiRect) => runs.filter((r) => !used.has(r) && inside(r, rc));
const asText = (r: UiRun): SheetText => ({ text: r.text, x: r.x, y: r.y, right: r.right ?? null, face: r.face ?? null, cursor: isCursorToken(r.text) });

/** Row tops for the text lines inside `win` (one row per pen line; cursor tokens do not make a row). */
export function rowsFromRuns(runs: UiRun[], used: Set<UiRun>, win: UiRect): number[] {
    const ys: number[] = [];
    for (const r of takeFree(runs, used, win)) if (!isCursorToken(r.text) && !ys.some((y) => Math.abs(y - r.y) <= 2)) ys.push(r.y);
    return ys.sort((a, b) => a - b).map((y) => y - 1);
}

/** The TP plate's own runs: its number and the label on the same pen line left of it (not the footer lines drawn over the same strip). */
export function tpRuns(runs: UiRun[], used: Set<UiRun>, r: UiRect): UiRun[] {
    const mine = takeFree(runs, used, r), nums = mine.filter((m) => m.right != null && isNum(m.text));
    return mine.filter((m) => nums.includes(m) || nums.some((n) => Math.abs(m.y - n.y) <= 1 && m.x < n.x));
}

/** Read the rows of fixed tops (`readRows`) or of the game's own text lines (`readTextWindow`); every run on a row is taken. */
function readRows(runs: UiRun[], used: Set<UiRun>, win: UiRect, tops: number[], rowH: number): SheetRow[] {
    const mine = takeFree(runs, used, win);
    return tops.map((top) => {
        const inRow = mine.filter((m) => mid(m) >= top - 1 && mid(m) < top + rowH + 1);
        inRow.forEach((m) => used.add(m));
        const cursor = inRow.find((m) => isCursorToken(m.text)) ?? null;
        return { top, texts: inRow.map(asText), cursor: cursor ? asText(cursor) : null };
    });
}

/** A window whose rows are its own text lines (row x = 8 native left of the leftmost text). */
function readTextWindow(runs: UiRun[], used: Set<UiRun>, win: UiRect, rel: UiMatrix, push: number = SHEET.push): SheetWindowRead {
    const tops = rowsFromRuns(runs, used, win);
    const texts = takeFree(runs, used, win).filter((m) => !isCursorToken(m.text));
    const x0 = texts.length ? Math.min(...texts.map((m) => m.x)) : win.x + 16;
    const rowX = Math.max(win.x + 2, x0 - SHEET.lead);
    return { rect: win, rel, rowX, push, rows: readRows(runs, used, win, tops, SHEET.rowH), underEdge: null };
}

/** A lined window at fixed row tops. */
function readFixedWindow(runs: UiRun[], used: Set<UiRun>, win: UiRect, rel: UiMatrix, tops: number[], rowX: number, underEdge: number | null = null): SheetWindowRead {
    return { rect: win, rel, rowX, push: SHEET.push, rows: readRows(runs, used, win, tops, SHEET.rowH), underEdge };
}

/** The stat / resistance columns inside `rect`: the number runs grouped by their right edge; the second column gets the element caps. */
function readStat(rect: UiRect, rel: UiMatrix, runs: UiRun[], used: Set<UiRun>): SheetStatRead {
    const nums = takeFree(runs, used, rect).filter((m): m is UiRun & { right: number; } => m.right != null && isNum(m.text));
    const cols: { right: number; runs: UiRun[]; }[] = [];
    for (const m of nums) { const c = cols.find((c) => Math.abs(c.right - m.right) <= 2); if (c) c.runs.push(m); else cols.push({ right: m.right, runs: [m] }); }
    cols.sort((a, b) => a.right - b.right);
    nums.forEach((m) => used.add(m));
    const columns = cols.map((c, ci) => ({
        right: c.right,
        values: c.runs.sort((a, b) => a.y - b.y).map(asText),
        elements: ci === 1 && c.runs.length === ELEMENTS.length,
    }));
    return { rect, rel, columns };
}

/** A tab panel: the game's title in the tab, the lined body window bleeding right. */
function readTabPanel(p: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): SheetTabRead {
    const rel = p.rel, b = localRect(p);
    const tab = { x: b.x, y: b.y, w: SHEET.tabW, h: SHEET.tabH };
    const titles = takeFree(runs, used, tab).filter((m) => !isCursorToken(m.text) && mid(m) < b.y + SHEET.bodyDy + 6);
    titles.forEach((m) => used.add(m));
    const bodyRect = toRight(b.x + SHEET.bodyDx, b.y + SHEET.bodyDy, b.h - SHEET.bodyDy, b.x + b.w);
    const tops = Array.from({ length: panelRows(b.h) }, (_, j) => b.y + SHEET.rowDy + j * SHEET.pitch);
    return { rel, tab, body: readFixedWindow(runs, used, bodyRect, rel, tops, b.x + SHEET.rowDx), titles: titles.map(asText) };
}

/** The See Digivolve form sheet: name tab, skill tab, stat window and technique panel with the skill row. */
function readFormSheet(p: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): SheetFormRead {
    const rel = p.rel, b = localRect(p), F = FORM_SHEET, bottom = b.y + b.h - 2;
    const statWin = { x: b.x, y: b.y + F.top, w: F.statW, h: bottom - (b.y + F.top) };
    const stat = readStat(statWin, rel, runs, used);
    const techRect = toRight(b.x + F.statW, b.y + F.top, bottom - (b.y + F.top), b.x + b.w);
    const tops = [...Array.from({ length: F.rows }, (_, j) => b.y + F.techRow0 + j * SHEET.pitch), b.y + F.skillRow];
    const tech = readFixedWindow(runs, used, techRect, rel, tops, b.x + F.techRowX, F.rows);
    const nameTab = { x: b.x, y: b.y, w: F.nameW, h: F.tabH }, skillTab = toRight(b.x + F.skillX, b.y, F.tabH, b.x + b.w);
    const readTab = (rc: UiRect): SheetTabText => { const mine = takeFree(runs, used, rc); mine.forEach((m) => used.add(m)); return { rect: rc, texts: mine.map(asText) }; };
    return { rel, stat, tech, nameTab: readTab(nameTab), skillTab: readTab(skillTab) };
}

/** The See Digivolve forms list and the current-form choice plate. */
function readFormList(p: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): SheetFormListRead {
    const rel = p.rel, F = FORM_LIST;
    const list = toRight(p.x, p.y, 54);
    const listRead = readFixedWindow(runs, used, list, rel, Array.from({ length: F.rows }, (_, j) => p.y + F.row0 + j * SHEET.pitch), p.x + F.rowX);
    const choice = { x: p.x + F.choiceX, y: p.y + F.choiceY, w: F.choiceW, h: F.choiceH };
    return { rel, list: listRead, choice: readTextWindow(runs, used, choice, rel, 6) };
}

/** A plate's taken runs (EXP / TP): every run inside the clip belongs to it. */
function readPlate(p: UiClaimedPart, index: number, runs: UiRun[], used: Set<UiRun>): SheetPlateRead {
    const rect = localRect(p), mine = takeFree(runs, used, rect);
    mine.forEach((m) => used.add(m));
    return { part: p, index, rect, rel: p.rel, runs: mine, texts: mine.map(asText) };
}

const labelNumber = (texts: SheetText[]): SheetLabelNumber => ({
    number: texts.find((t) => t.right != null && isNum(t.text))?.text ?? "",
    label: texts.find((t) => t.right == null)?.text ?? "",
});

/**
 * Read M-5 from a scope: the claimed clips and the text runs. Pure; on missing claims it returns empty lists and never throws.
 * `already` = runs an earlier composer took (they are never read twice). The TP plate is left out when the footer overlaps it.
 */
export function readSheet({ parts, runs }: UiReportContext, already: Set<UiRun> = new Set()): SheetRead {
    const used = new Set(already), foot = parts.find((p) => p.part === "footer"), pieces: SheetPiece[] = [];
    parts.forEach((p, index) => {
        switch (p.part) {
            case "expPlate": pieces.push({ kind: "expPlate", index, read: readPlate(p, index, runs, used) }); break;
            case "tpPlate": {
                const r = localRect(p);
                if (foot && foot.y + (foot.by ?? 0) < r.y + r.h && foot.y + (foot.by ?? 0) + (foot.h ?? 0) > r.y) { tpRuns(runs, used, r).forEach((m) => used.add(m)); break; }
                pieces.push({ kind: "tpPlate", index, read: readPlate(p, index, runs, used) }); break;
            }
            case "statWin": pieces.push({ kind: "statWin", index, read: readStat(localRect(p), p.rel, runs, used) }); break;
            case "tabPanel": pieces.push({ kind: "tabPanel", index, read: readTabPanel(p, runs, used) }); break;
            case "headerWin": {
                const b = localRect(p), x = Math.max(b.x, SHEET.headerX);
                pieces.push({ kind: "headerWin", index, read: readTextWindow(runs, used, toRight(x, b.y, b.h - 2, b.x + b.w), p.rel) }); break;
            }
            case "slotWin": pieces.push({ kind: "slotWin", index, read: readTextWindow(runs, used, localRect(p), p.rel) }); break;
            case "formList": pieces.push({ kind: "formList", index, read: readFormList(p, runs, used) }); break;
            case "formSheet": pieces.push({ kind: "formSheet", index, read: readFormSheet(p, runs, used) }); break;
            default: break;
        }
    });

    const expPiece = pieces.find((p) => p.kind === "expPlate"), tpPiece = pieces.find((p) => p.kind === "tpPlate");
    const stats: SheetStatModel[] = [], resist: SheetResistModel[] = [];
    for (const piece of pieces) {
        const cols = piece.kind === "statWin" ? piece.read.columns : piece.kind === "formSheet" ? piece.read.stat.columns : null;
        if (!cols) continue;
        for (const v of cols[0]?.values ?? []) stats.push({ number: v.text, chip: "" });
        const resistCol = cols[1];
        if (resistCol) resistCol.values.forEach((v, j) => resist.push({ number: v.text, chip: "", cap: resistCol.elements ? ELEMENTS[j] ?? "" : "" }));
    }
    const panels: SheetPanelModel[] = pieces.filter((p) => p.kind === "tabPanel").map((p) => {
        const body = p.kind === "tabPanel" ? p.read.body : null;
        return {
            title: p.kind === "tabPanel" ? p.read.titles[0]?.text ?? "" : "",
            rows: (body?.rows ?? []).flatMap((r) => r.texts.filter((t) => !t.cursor).map((t) => t.text)),
            focus: (body?.rows ?? []).some((r) => !!r.cursor),
        };
    });
    const formPiece = pieces.find((p) => p.kind === "formSheet"), listPiece = pieces.find((p) => p.kind === "formList");
    const firstText = (ts: SheetText[] | undefined) => (ts ?? []).find((t) => !t.cursor)?.text ?? "";
    const form = {
        sheet: formPiece?.kind === "formSheet" ? firstText(formPiece.read.nameTab.texts) : "",
        list: listPiece?.kind === "formList" ? firstText(listPiece.read.list.rows[0]?.texts) : "",
    };

    return {
        exp: expPiece?.kind === "expPlate" ? labelNumber(expPiece.read.texts) : { label: "", number: "" },
        tp: tpPiece?.kind === "tpPlate" ? labelNumber(tpPiece.read.texts) : null,
        stats, resist, panels, form, pieces, usedRuns: [...used],
    };
}
