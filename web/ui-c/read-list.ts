// web/ui-c/read-list.ts -- look C reader for M-3 (the paged lists and the card album). Claims and runs in, plain data out:
// no placement, no DOM. The strings are the game's own runs; the cursor token left of a row is the focus. Every cell keeps the
// game's icon rect (native) so the kit render can move that exact art onto its own slot.
import { clipRect } from "./generic.js";
import { isCursorToken } from "./icons.js";
import type { UiClaimedPart, UiMatrix, UiRect, UiReportContext, UiRun } from "./types.js";

const ROW_PITCH = 14, COL_PITCH = 131, ICON = 14;

/** A run is a number when it is digits (commas allowed) and nothing else. */
const isNum = (t: string) => /^[0-9][0-9,]*$/.test(String(t).trim());

/** One page counter found in the runs: the left number, the slash, the right number (or a "/m" run) and its pen line. */
export interface ListPagerRun {
    a: UiRun;
    slash: UiRun;
    b: UiRun | null;
    total: string;
    y: number;
    cx: number;
}

/** The page counter: a "/" run with a number either side (a "/m" run carries its own total). Runs already used are never taken. */
export function findPager(runs: UiRun[], used: Set<UiRun> = new Set()): ListPagerRun | null {
    const free = runs.filter((r) => !used.has(r));
    for (const s of free) {
        const m = /^\/\s*([0-9]+)?$/.exec(String(s.text).trim());
        if (!m) continue;
        const endOf = (r: UiRun) => r.right ?? r.x + (r.w ?? 0);
        const a = free.find((r) => r !== s && isNum(r.text) && Math.abs(r.y - s.y) <= 1 && endOf(r) <= s.x + 1 && s.x - endOf(r) < 12);
        const b = m[1] ? null : free.find((r) => r !== s && isNum(r.text) && Math.abs(r.y - s.y) <= 1 && r.x >= s.x && r.x - (s.x + (s.w ?? 0)) < 16) ?? null;
        if (!a || (!m[1] && !b)) continue;
        const total = m[1] ?? (b ? b.text.trim() : "");
        return { a, slash: s, b, total, y: s.y, cx: s.x + (s.w ?? 0) / 2 };
    }
    return null;
}

/** The rows a page shows: the row underlines, and the pager's pen y (the rows end above it). */
export function pageRows(lines: { x: number; y: number; }[], pagerY: number | null = null): { rows: number; x0: number; y0: number; } {
    if (!lines.length) return { rows: 0, x0: 0, y0: 0 };
    const x0 = Math.min(...lines.map((u) => u.x)), y0 = Math.min(...lines.map((u) => u.y));
    const rowOf = (y: number) => Math.round((y - y0) / ROW_PITCH);
    const rows = pagerY != null && pagerY > y0 ? Math.max(1, Math.floor((pagerY - y0) / ROW_PITCH)) : Math.max(...lines.map((u) => rowOf(u.y))) + 1;
    return { rows, x0, y0 };
}

/** One item cell: its slot, the game's strings on the row, its focus and the game's own icon rect (native). */
export interface ListCell {
    column: number;
    row: number;
    name: string;
    numbers: string[];
    focus: boolean;
    icon: UiRect;
}

/** The pager the kit render draws: the page and total numbers plus the two arrows the game drew. */
export interface ListPager {
    page: number;
    total: number;
    l1: boolean;
    r1: boolean;
    y: number;
}

/** The item strip under the window (the bag's detail line): its strings and the game's own clip for the item icon. */
export interface ListStrip {
    name: string;
    labels: string[];
    numbers: string[];
    price: string | null;
    unit: string | null;
    icon: UiRect;
}

/** The shop's BIT plate. */
export interface ListMoney {
    amount: string;
    unit: string;
}

/** A hint line: the game's text (a button token in front of the label stays in the raw string). */
export interface ListHint {
    text: string;
}

/** The card-album window: the game's grid ends `bottom` native; the pager and the window follow it (design px). */
export interface ListAlbum {
    winH: number;
    pagerTop: number;
    winBottom: number;
}

/** The M-3 model plus the claimed anchors the kit render places from (a reader hands native rects, never design px). */
export interface ListRead {
    title: string;
    rows: number;
    cells: ListCell[];
    pager: ListPager | null;
    strip: ListStrip | null;
    money: ListMoney | null;
    hint: ListHint | null;
    album: ListAlbum | null;
    rowParts: UiClaimedPart[];
    tabPart: UiClaimedPart | null;
    listWinPart: UiClaimedPart | null;
    backdropPart: UiClaimedPart | null;
    rel: UiMatrix;
    /** every run this read consumed, so the rest-text part never draws it twice */
    usedRuns: UiRun[];
}

/** Is a run inside a native box? */
const inRect = (r: { x: number; y: number; }, rc: UiRect) => r.x >= rc.x && r.x < rc.x + rc.w && r.y + 4 >= rc.y && r.y + 4 < rc.y + rc.h;

/** The strip's runs: the name line, its two labels and numbers, and the shop price below. */
function readStrip(part: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): ListStrip {
    const r = clipRect(part);
    const inClip = runs.filter((q) => !used.has(q) && q.x >= r.x && q.y + 4 >= r.y && q.y + 4 < r.y + r.h + 30);
    const lineY = Math.min(...inClip.filter((q) => q.kind !== 3).map((q) => q.y));
    const mine = inClip.filter((q) => q.kind !== 3 && Math.abs(q.y - lineY) <= 4).sort((a, b) => a.x - b.x);
    const price = inClip.filter((q) => q.kind === 3 && q.x >= 200 && q.y > lineY + 8);
    price.forEach((q) => used.add(q));
    mine.forEach((q) => used.add(q));
    const words = mine.filter((q) => q.right == null && !isNum(q.text)), nums = mine.filter((q) => q.right != null || isNum(q.text));
    const amount = price.find((q) => q.right != null || isNum(q.text)), unit = price.find((q) => q !== amount);
    return {
        name: words[0]?.text ?? "", labels: words.slice(1, 3).map((q) => q.text), numbers: nums.slice(0, 2).map((q) => q.text),
        price: amount?.text ?? null, unit: unit?.text ?? null, icon: { x: part.x, y: part.y, w: 34, h: part.h },
    };
}

/** The shop's amount and unit in the money clip. */
function readMoney(part: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): ListMoney {
    const r = clipRect(part);
    const mine = runs.filter((q) => !used.has(q) && inRect(q, r));
    const amount = mine.find((q) => q.right != null || isNum(q.text)), unit = mine.find((q) => q !== amount);
    mine.forEach((q) => used.add(q));
    return { amount: amount?.text ?? "", unit: unit?.text ?? "" };
}

/** The game's hint run inside the hint clip. */
function readHint(part: UiClaimedPart, runs: UiRun[], used: Set<UiRun>): ListHint {
    const r = clipRect(part);
    const q = runs.find((m) => !used.has(m) && m.x >= r.x - 1 && m.x < r.x + r.w && m.y + 4 >= r.y && m.y + 4 < r.y + r.h);
    if (q) used.add(q);
    return { text: q?.text ?? "" };
}

/**
 * Read M-3 from a scope: the claimed clips and the text runs. Pure; on missing claims it returns empty lists and never throws.
 * No placement and no design-px number. `already` = runs an earlier composer took (they are never read twice).
 */
export function readList({ parts, runs }: UiReportContext, already: Set<UiRun> = new Set()): ListRead {
    const used = new Set(already), of = (name: string) => parts.filter((p) => p.part === name);
    const rowParts = of("rowLine").sort((a, b) => a.y - b.y || a.x - b.x);
    const listWinPart = of("listWin")[0] ?? null, backdropPart = of("backdrop")[0] ?? null;
    const tabPart = of("tabHdr")[0] ?? of("name")[0] ?? of("header")[0] ?? null;
    const rel = listWinPart?.rel ?? tabPart?.rel ?? backdropPart?.rel ?? { a: 1, d: 1, e: 0, f: 0 };

    let title = "";
    if (tabPart) {
        const r = clipRect(tabPart);
        const q = runs.find((m) => !used.has(m) && !isCursorToken(m.text) && m.x >= r.x - 2 && m.x < r.x + r.w
            && Math.abs(m.y + 4.5 - (r.y + r.h / 2)) <= r.h / 2 + 2);
        if (q) { used.add(q); title = q.text; }
    }

    const pg = findPager(runs, used);
    if (pg) {
        for (const r of [pg.a, pg.slash, pg.b]) if (r) used.add(r);
        for (const r of runs) if (!used.has(r) && /^(L1|R1)$/.test(String(r.text).trim()) && Math.abs(r.y - pg.y) <= 4) used.add(r);
    }
    const { rows, x0, y0 } = pageRows(rowParts, pg?.y ?? null);

    const cells: ListCell[] = rowParts.map((u) => {
        const column = Math.max(0, Math.min(1, Math.round((u.x - x0) / COL_PITCH)));
        const row = Math.max(0, Math.round((u.y - y0) / ROW_PITCH));
        const cur = runs.find((r) => !used.has(r) && isCursorToken(r.text) && Math.abs(r.y - u.y) <= 2 && r.x < u.x && r.x >= u.x - 18) ?? null;
        if (cur) used.add(cur);
        const mine = runs.filter((q) => !used.has(q) && !isCursorToken(q.text) && Math.abs(q.y - u.y) <= 3 && q.x >= u.x && q.x < u.x - 14 + 120);
        mine.forEach((q) => used.add(q));
        const name = mine.find((q) => q.right == null)?.text ?? "";
        const numbers = mine.filter((q) => q.right != null && isNum(q.text)).sort((a, b) => (a.right ?? 0) - (b.right ?? 0)).map((q) => q.text);
        return { column, row, name, numbers, focus: !!cur, icon: { x: u.x - 1, y: u.y - 1, w: ICON, h: ICON } };
    });

    const stripPart = of("detail")[0] ?? of("shopDetail")[0] ?? null;
    const moneyPart = of("money")[0] ?? null, hintPart = of("hint")[0] ?? null;
    const strip = stripPart ? readStrip(stripPart, runs, used) : null;

    const grid = of("gridArt");
    const album: ListAlbum | null = !listWinPart && grid.length
        ? (() => {
            const bottom = Math.max(...grid.map((p) => (p.y + (p.h ?? 0)) * 3));
            const pagerTop = bottom + 14, winBottom = pagerTop + 58;
            return { winH: Math.max(88, winBottom - 96), pagerTop, winBottom };
        })()
        : null;

    return {
        title, rows, cells,
        pager: pg ? { page: parseInt(pg.a.text.trim(), 10) || 0, total: parseInt(pg.total, 10) || 0, l1: runs.some((r) => String(r.text).trim() === "L1"), r1: runs.some((r) => String(r.text).trim() === "R1"), y: pg.y } : null,
        strip, money: moneyPart ? readMoney(moneyPart, runs, used) : null, hint: hintPart ? readHint(hintPart, runs, used) : null,
        album, rowParts, tabPart, listWinPart, backdropPart, rel, usedRuns: [...used],
    };
}
