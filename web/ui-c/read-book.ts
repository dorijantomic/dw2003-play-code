// web/ui-c/read-book.ts -- look C reader for M-9 (OPTIONS, GLOSSARY, the World Globe MAP book, FLY, QUESTS). Claims and runs in,
// plain data out: no placement, no DOM. The header's first run is the title, then the section tabs (inactive ones use the game's dim
// colour row, clut 7) and the L1 / R1 page chips. A panel with the list cursor in it is a list; a line left of the cursor column is a
// head line (the GLOSSARY counts). The bars are the claimed `bookBar` clips; the footer is the claimed footer band and its runs.
import { clipRect } from "./generic.js";
import { isCursorToken } from "./icons.js";
import { PAGE_KEY, TRIANGLE } from "./base.js";
import { runIn } from "./read-window.js";
import type { BookOpts, UiBookModel, UiBookPanelModel, UiClaimedPart, UiRun, UiScreenContext } from "./types.js";

/** The game font's dim row (clut 7): inactive tabs, unknown species, "No picture", headings of the GLOSSARY pages. */
// ETS item 9: a run without a clut is not dim (undefined | 0 is 0)
export const isDimRun = (r: { clut?: number; }) => (r.clut! | 0) === 7;

/** One claimed panel of a book plus the runs the kit render lays out. */
export interface BookPanelRead {
    part: UiClaimedPart;
    /** the panel clip's index among the screen's parts (its key) */
    index: number;
    /** the row label runs (the leftmost run of each pen line) */
    rows: UiRun[];
    /** the runs left of the cursor column (the GLOSSARY counts line) */
    headLines: UiRun[];
    /** the game's own cursor token inside the panel, when it draws one */
    cursor: UiRun | null;
    /** the model's panel: rows, head lines and whether this panel holds the one cursor */
    model: UiBookPanelModel;
}

/** One claimed strength bar (GLOSSARY) with its ratio. */
export interface BookBarRead {
    part: UiClaimedPart;
    index: number;
    ratio: number;
}

/** The M-9 book model plus the claimed anchors and raw runs the kit render needs. */
export interface BookRead extends UiBookModel {
    backdropPart: UiClaimedPart | null;
    headerPart: UiClaimedPart | null;
    /** the header runs in pen-x order (title, tabs, page chips) */
    headerRuns: UiRun[];
    panelReads: BookPanelRead[];
    barReads: BookBarRead[];
    footerPart: UiClaimedPart | null;
    /** the footer runs in reading order */
    footerRuns: UiRun[];
    /** the game's ◀ ▶ ▲ ▼ glyph runs (the kit triangles) */
    arrows: UiRun[];
}

/**
 * Read the M-9 book from a scope: the claimed clips (backdrop, header, windows, bars, footer) and the text runs. Pure; on missing
 * claims it returns empty lists and never throws. No placement, no design-px number. `cfg.rows === false` is the World Globe MAP book:
 * its panels have no list rows, though the game may still draw a cursor.
 */
export function readBook({ parts, runs }: UiScreenContext, cfg: BookOpts = {}): BookRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const backdropPart = of("backdrop")[0] ?? null;
    const headerPart = of("header")[0] ?? null;
    const footerPart = of("footer")[0] ?? null;
    const used = new Set<UiRun>();

    // the ◀ ▶ ▲ ▼ glyph runs become the kit triangles first, as the old composer did
    const arrows: UiRun[] = [];
    for (const r of runs) {
        const dir = (TRIANGLE as Readonly<Record<string, string | undefined>>)[String(r.text).trim()];
        if (!dir || used.has(r)) continue;
        used.add(r);
        arrows.push(r);
    }

    let title = "", l1 = "", r1 = "";
    const tabs: UiBookModel["header"]["tabs"] = [];
    const headerRuns: UiRun[] = [];
    if (headerPart) {
        const r = clipRect(headerPart);
        const mine = runs.filter((m) => !used.has(m) && !isCursorToken(m.text) && m.y + 4.5 >= r.y && m.y + 4.5 < r.y + r.h).sort((a, b) => a.x - b.x);
        mine.forEach((m) => used.add(m));
        headerRuns.push(...mine);
        mine.forEach((m, k) => {
            const word = m.text.trim();
            if (PAGE_KEY.test(word)) {
                if (word === "L1") l1 = word;
                else if (word === "R1") r1 = word;
                else if (!l1) l1 = word;
                else r1 = word;
                return;
            }
            if (k === 0) { title = m.text; return; }
            tabs.push({ label: m.text, active: !isDimRun(m) });
        });
    }

    const panelReads: BookPanelRead[] = [];
    parts.forEach((p, index) => {
        if (p.part !== "window") return;
        const r = clipRect(p);
        const inside = runs.filter((m) => !used.has(m) && runIn(m, r));
        const cursor = inside.find((m) => isCursorToken(m.text)) ?? null;
        let headLines: UiRun[] = [], rows: UiRun[] = [];
        if (cursor && cfg.rows !== false) {
            headLines = inside.filter((m) => !isCursorToken(m.text) && m.x < cursor.x - 0.5);
            headLines.forEach((m) => used.add(m));
            rows = inside.filter((m) => !isCursorToken(m.text) && m.right == null && !used.has(m)).sort((a, b) => a.y - b.y || a.x - b.x);
            // the old row composer takes every run in the panel (labels, extras, the cursor) after the head lines
            inside.forEach((m) => used.add(m));
        } else if (cursor) {
            used.add(cursor);
        }
        panelReads.push({
            part: p, index, rows, headLines, cursor,
            model: { rows: rows.map((m) => m.text), headLines: headLines.map((m) => m.text), focus: cursor !== null },
        });
    });

    const barReads: BookBarRead[] = of("bookBar").map((p, index) => ({ part: p, index, ratio: p.ratio ?? 0 }));

    const footerRuns: UiRun[] = [];
    if (footerPart) {
        const r = clipRect(footerPart);
        const mine = runs.filter((m) => !used.has(m) && runIn(m, { x: -9999, y: r.y, w: 99999, h: r.h })).sort((a, b) => a.y - b.y || a.x - b.x);
        mine.forEach((m) => used.add(m));
        footerRuns.push(...mine);
    }

    return {
        header: { title, tabs, l1, r1 },
        panels: panelReads.map((p) => p.model),
        bars: barReads.map((b) => ({ ratio: b.ratio })),
        footer: { lines: footerRuns.map((m) => m.text) },
        backdropPart, headerPart, headerRuns, panelReads, barReads, footerPart, footerRuns, arrows,
    };
}
