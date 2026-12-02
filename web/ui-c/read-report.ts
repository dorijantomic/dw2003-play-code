// web/ui-c/read-report.ts -- look C reader for M-6 (the fight report, C4). Claims and runs in, plain data out: no placement, no DOM.
// It reads the report cards (portrait frame, name, LV, EXP), the form bars, the message band and the highlight clips, and keeps the
// runs the kit render places from. The victory page is not read here: composeVictory keeps its own reader (sheets.ts).
import { isCursorToken } from "./icons.js";
import { isNum } from "./kit-number.js";
import type { UiClaimedPart, UiMatrix, UiRect, UiReportContext, UiRun } from "./types.js";

/** Report sizes (native, relative to the group plate): portrait frame 39 x the plate, name tab 38..106 x 0..15, LV tab 41..80 x 16..27. */
export const REPORT = Object.freeze({ portraitW: 39, nameX: 38, nameW: 68, nameH: 15, lvX: 41, lvY: 16, lvW: 40, lvH: 12, barH: 14, barLv: 120 });

/** The native rect of a claimed clip before its matrix (the game's draw position + the clip's pixel bounds). */
const localRect = (p: UiClaimedPart): UiRect => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });
const mid = (r: { y: number; }) => r.y + 4.5;
const inside = (r: { x: number; y: number; }, rc: UiRect) => r.x >= rc.x - 1 && r.x < rc.x + rc.w && mid(r) >= rc.y && mid(r) < rc.y + rc.h;
const take = (runs: UiRun[], used: Set<UiRun>, rc: UiRect) => runs.filter((r) => !used.has(r) && inside(r, rc));

/** One report card of the fight report: its claimed clip, the portrait frame and the name / LV / EXP boxes, and the game's runs. */
export interface ReportCardRead {
    kind: "card";
    index: number;
    part: UiClaimedPart;
    rect: UiRect;
    rel: UiMatrix;
    portraitFrame: UiRect;
    nameRect: UiRect;
    lvRect: UiRect;
    /** the runs the game drew inside the card, in pen order (the kit render places them) */
    runs: UiRun[];
    name: string;
    lv: string;
    exp: string;
}

/** One form bar: the slanted plate, its live rail and the divider at `barLv`, with the game's runs. */
export interface ReportFormBarRead {
    kind: "formBar";
    index: number;
    part: UiClaimedPart;
    rect: UiRect;
    rel: UiMatrix;
    runs: UiRun[];
}

/** The report's message band (the lines the page says) and the game's runs. */
export interface ReportBandRead {
    kind: "band";
    index: number;
    part: UiClaimedPart;
    rect: UiRect;
    rel: UiMatrix;
    runs: UiRun[];
    lines: string[];
}

/** The report's EXP badge: the claimed plate and the number / label runs. */
export interface ReportExpRead {
    kind: "exp";
    index: number;
    part: UiClaimedPart;
    rect: UiRect;
    rel: UiMatrix;
    runs: UiRun[];
}

/** The scrolling diamond backdrop (drawn at the game's own scroll counter). */
export interface ReportBackdropRead {
    kind: "backdrop";
    part: UiClaimedPart;
}

/** One renderable piece of the report, in the game's draw order. */
export type ReportPiece = ReportExpRead | ReportCardRead | ReportFormBarRead | ReportBandRead | ReportBackdropRead;

/** The highlight clip of the partner the page is about: the biggest sheet layer and the palette row the game cycles. */
export interface ReportHighlightRead {
    index: number;
    part: UiClaimedPart;
    rel: UiMatrix;
    big: UiRect;
    row: number | null;
}

/** The M-6 report model plus the pieces and runs the kit render places from. */
export interface ReportRead {
    cards: ReportCardRead[];
    formBars: ReportFormBarRead[];
    /** the band's lines in reading order (the model's `band.lines`) */
    bandLines: string[];
    band: ReportBandRead | null;
    backdrop: ReportBackdropRead[];
    pieces: ReportPiece[];
    highlights: ReportHighlightRead[];
    /** every run this read consumed, so the page's rest-text part never draws it twice */
    usedRuns: UiRun[];
}

/** The biggest sheet layer of a highlight clip, else its own box (the focus corners go round it). */
function bigLayer(p: UiClaimedPart): UiRect {
    const layers = p.layers ?? [];
    const first = layers[0];
    let big: UiRect = first ? { ...first } : { x: 0, y: 0, w: p.w, h: p.h };
    for (const c of layers) if (c.w * c.h > big.w * big.h) big = c;
    return big;
}

function readCard(p: UiClaimedPart, index: number, runs: UiRun[], used: Set<UiRun>): ReportCardRead {
    const rel = p.rel, b = localRect(p), R = REPORT;
    const nameRect = { x: b.x + R.nameX, y: b.y, w: R.nameW, h: R.nameH };
    const lvRect = { x: b.x + R.lvX, y: b.y + R.lvY, w: R.lvW, h: R.lvH };
    const mine = take(runs, used, b);
    mine.forEach((m) => used.add(m));
    const name = mine.find((m) => !isCursorToken(m.text) && inside(m, nameRect))?.text ?? "";
    const lvNum = mine.find((m) => inside(m, lvRect) && m.right != null && isNum(m.text));
    const lvWord = mine.find((m) => inside(m, lvRect) && m.right == null);
    const exp = mine.find((m) => !isCursorToken(m.text) && !inside(m, nameRect) && !inside(m, lvRect) && m.right != null && isNum(m.text))?.text ?? "";
    return {
        kind: "card", index, part: p, rect: b, rel,
        portraitFrame: { x: b.x, y: b.y, w: R.portraitW, h: b.h }, nameRect, lvRect, runs: mine,
        name, lv: lvNum?.text ?? lvWord?.text ?? "", exp,
    };
}

function readFormBar(p: UiClaimedPart, index: number, runs: UiRun[], used: Set<UiRun>): ReportFormBarRead {
    const rel = p.rel, b = localRect(p), bar = { x: b.x, y: b.y, w: b.w, h: REPORT.barH };
    const mine = take(runs, used, { x: b.x, y: b.y - 1, w: b.w, h: REPORT.barH + 1 });
    mine.forEach((m) => used.add(m));
    return { kind: "formBar", index, part: p, rect: bar, rel, runs: mine };
}

function readBand(p: UiClaimedPart, index: number, runs: UiRun[], used: Set<UiRun>): ReportBandRead {
    const rel = p.rel, b = localRect(p), mine = take(runs, used, b);
    mine.forEach((m) => used.add(m));
    const lines = mine.filter((m) => !isCursorToken(m.text)).sort((a, c) => a.y - c.y || a.x - c.x).map((m) => m.text);
    return { kind: "band", index, part: p, rect: b, rel, runs: mine, lines };
}

function readExp(p: UiClaimedPart, index: number, runs: UiRun[], used: Set<UiRun>): ReportExpRead {
    const rel = p.rel, rect = localRect(p), mine = take(runs, used, rect);
    mine.forEach((m) => used.add(m));
    return { kind: "exp", index, part: p, rect, rel, runs: mine };
}

/**
 * Read M-6 (the fight report) from a scope: the claimed clips and the text runs. Pure; on missing claims it returns empty lists and
 * never throws. `already` = runs an earlier composer took (they are never read twice).
 */
export function readReport({ parts, runs }: UiReportContext, already: Set<UiRun> = new Set()): ReportRead {
    const used = new Set(already), pieces: ReportPiece[] = [], backdrops: ReportBackdropRead[] = [], highlights: ReportHighlightRead[] = [];
    parts.forEach((p, index) => {
        switch (p.part) {
            case "backdrop": {
                const read: ReportBackdropRead = { kind: "backdrop", part: p };
                backdrops.push(read); pieces.push(read); break;
            }
            case "expPlate": pieces.push(readExp(p, index, runs, used)); break;
            case "reportCard": pieces.push(readCard(p, index, runs, used)); break;
            case "formBar": pieces.push(readFormBar(p, index, runs, used)); break;
            case "msgBand": pieces.push(readBand(p, index, runs, used)); break;
            case "reportHl": highlights.push({ index, part: p, rel: p.rel, big: bigLayer(p), row: p.row ?? null }); break;
            default: break;
        }
    });
    const cards = pieces.filter((p): p is ReportCardRead => p.kind === "card");
    const formBars = pieces.filter((p): p is ReportFormBarRead => p.kind === "formBar");
    const band = pieces.find((p): p is ReportBandRead => p.kind === "band") ?? null;
    return { cards, formBars, bandLines: band?.lines ?? [], band, backdrop: backdrops, pieces, highlights, usedRuns: [...used] };
}
