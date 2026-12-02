// web/ui-c/read-window.ts -- look C reader for M-4 (the window page: lab, inn, shop root, demo, gym windows). Claims and runs in,
// plain data out: no placement, no DOM. The strings are the game's own runs; numbers are parsed back from the runs, never game state.
// The pure run readers (runIn, takeIn, readInfoRuns) and the header price split live here so the render (kit-window.ts) and the
// screen composers share one reading of the frame.
import { badgeText } from "./base.js";
import { clipRect } from "./generic.js";
import { isCursorToken } from "./icons.js";
import type { UiClaimedPart, UiRect, UiRun, UiScreenContext } from "./types.js";

/** A text run as the window page reads it: the game's string at its pen, with the optional right anchor and face colour. */
export type PageRun = UiRun;
/** A claimed capture clip (position, size, layers, row) with its page transform and the part name the claim gave it. */
export type PagePart = UiClaimedPart;

/** The run's text anchor (pen x, middle of the 9 native rows) lies inside the native rect. */
export const runIn = (r: { x: number; y: number; }, rc: UiRect, pad = 0) =>
    r.x >= rc.x - pad && r.x < rc.x + rc.w + pad && r.y + 4 >= rc.y - pad && r.y + 4 < rc.y + rc.h + pad;

/** The runs inside a native rect that no earlier part has taken, marked used. */
export const takeIn = <R extends { x: number; y: number; }>(runs: R[], rc: UiRect, used: Set<unknown>, pad = 0): R[] => {
    const r = runs.filter((x) => runIn(x, rc, pad) && !used.has(x));
    r.forEach((x) => used.add(x));
    return r;
};

/** One row of a confirm / question box: its label run, the same-line extras and whether the game's cursor is on it. */
export interface ConfirmRowRead {
    label: PageRun;
    extras: PageRun[];
    focus: boolean;
}

/**
 * A confirm / question box as read from its claim: the optional prompt line (the top line without the cursor), the rows in pen order
 * with the pitch of the smallest gap, and the cursor run. Pure; no placement.
 */
export interface ConfirmBoxRead {
    prompt: PageRun | null;
    rows: ConfirmRowRead[];
    pitch: number;
    cursor: PageRun | null;
}

/** A number spinner as read from its claim: the "X" run, the right-anchored count run and every run inside the clip. */
export interface QuantityRead {
    x: PageRun | null;
    count: PageRun | null;
    runs: PageRun[];
}

/** One row of the info card's grouping by pen y. */
export interface InfoRow {
    y: number;
    runs: PageRun[];
}

/**
 * Read a confirm / question box's runs (KP-9 / C5): one row per pen line, the leftmost run its label, any other run on the line its
 * extra; the cursor run picks the focused row. With `question`, the top line is the prompt when the cursor is not on it. The pitch is
 * the smallest positive gap between rows, else 14 (the two-row confirm's own pitch). Pure; empty rows on no runs, never throws.
 */
export function readConfirm(part: PagePart, runs: PageRun[], question = false): ConfirmBoxRead {
    const rc = clipRect(part);
    const inside = runs.filter((r) => runIn(r, rc));
    const cursor = inside.find((r) => isCursorToken(r.text)) ?? null;
    const plain = inside.filter((r) => !isCursorToken(r.text) && r.right == null).sort((a, b) => a.y - b.y || a.x - b.x);
    const rows: PageRun[] = [], extras: PageRun[] = [];
    for (const r of plain) (rows.some((q) => Math.abs(q.y - r.y) <= 2) ? extras : rows).push(r);
    const onRow = (r: PageRun) => rows.some((q) => Math.abs(q.y - r.y) <= 2);
    for (const r of inside) if (!isCursorToken(r.text) && r.right != null && onRow(r)) extras.push(r);
    let prompt: PageRun | null = null;
    const first = rows[0];
    if (question && rows.length > 1 && first && !(cursor && Math.abs(first.y - cursor.y) <= 2)) prompt = rows.shift() ?? null;
    const gaps = rows.slice(1).map((r, k) => r.y - (rows[k]?.y ?? r.y)).filter((d) => d > 3);
    const pitch = gaps.length ? Math.min(...gaps) : 14;
    let selected: PageRun | null = null;
    if (cursor && rows.length) {
        let best = rows[0];
        for (const r of rows) if (best && Math.abs(r.y - cursor.y) < Math.abs(best.y - cursor.y)) best = r;
        selected = best ?? null;
    }
    return { prompt, rows: rows.map((label) => ({ label, extras: extras.filter((e) => Math.abs(e.y - label.y) <= 2), focus: label === selected })), pitch, cursor };
}

/** Read a number spinner's runs (KP-9 / C5): the count is the right-anchored or all-digit run inside the clip, the rest is its "X". */
export function readQuantity(part: PagePart, runs: PageRun[]): QuantityRead {
    const rc = clipRect(part);
    const mine = runs.filter((r) => runIn(r, rc));
    const count = mine.find((r) => r.right != null || /^[0-9]+$/.test(r.text)) ?? null;
    const x = mine.find((r) => r !== count) ?? null;
    return { x, count, runs: mine };
}

/** A stat row of the info card (LV / HP / MP): its label run, the number runs' strings, their right edge. */
export interface InfoStat {
    id: string;
    label: PageRun;
    y: number;
    values: string[];
    right: number | null;
    raw: PageRun[];
}

/** The info card's runs: the name run and the stat rows. */
export interface InfoCard {
    name: PageRun | null;
    stats: InfoStat[];
}

const isNumText = (t: string) => /^[0-9]+$/.test(t);

/**
 * Read the info card's runs (lab / gym partner pickers): rows grouped by pen y; a row whose first word is LV / HP / MP is a stat row,
 * its number runs (sorted by x) are its values. The name is the top run that is not a stat label. Strings only, as the game drew them.
 */
export function readInfoRuns(runs: PageRun[]): InfoCard {
    const rows: InfoRow[] = [];
    for (const r of [...runs].sort((a, b) => a.y - b.y || a.x - b.x)) {
        const row = rows.find((g) => Math.abs(g.y - r.y) <= 2);
        if (row) row.runs.push(r); else rows.push({ y: r.y, runs: [r] });
    }
    const out: InfoCard = { name: null, stats: [] };
    for (const g of rows) {
        g.runs.sort((a, b) => a.x - b.x);
        const label = g.runs.find((r) => !isNumText(r.text) && r.text !== "/");
        const head = label ? /^(LV|HP|MP)/i.exec(label.text.trim()) : null;
        if (head && label) {
            const nums = g.runs.filter((r) => isNumText(r.text));
            const right = nums.length ? Math.max(...nums.map((n) => n.right ?? n.x + (n.w ?? 8))) : null;
            out.stats.push({ id: (head[1] ?? "").toUpperCase(), label, y: g.y, values: nums.map((n) => n.text), right, raw: g.runs });
        } else if (!out.name && label) out.name = label;
    }
    return out;
}

/** A header title run split into its parts: a "250 BIT" price or the plain title string. */
export interface HeaderPrice {
    number: string;
    unit: string;
}
/** A header title run that is a plain word (never a price). */
export interface HeaderText {
    text: string;
}
/** The read header run: a price or a plain title. */
export type HeaderRun = HeaderPrice | HeaderText;

/** Read one header run: "250 BIT" becomes a number and its unit, anything else stays the title string. */
export function readHeaderRun(text: string): HeaderRun {
    const price = /^([0-9]+) (BIT)$/.exec(text);
    if (price) return { number: price[1] ?? "", unit: price[2] ?? "" };
    return { text };
}

/** One line of a hint plate: its first button badge (or null), the plain text, and the runs it was built from. */
export interface WindowHintLine {
    badge: string | null;
    text: string;
    raw: PageRun[];
}

/** A hint plate of the window page: the claimed clip and its lines. */
export interface WindowHint {
    part: PagePart;
    lines: WindowHintLine[];
}

/** The header plate of the window page: its claim, the title run and the read header. */
export interface WindowHeaderRead {
    part: PagePart;
    run: PageRun | null;
    header: HeaderRun | null;
}

/** A money plate of the window page: its claim, the amount string and its unit. */
export interface WindowMoneyRead {
    part: PagePart;
    amount: string;
    unit: string;
}

/** A number spinner of the window page: its claim, the read "X" and count runs and every run inside it. */
export interface WindowSpinnerRead {
    part: PagePart;
    x: PageRun | null;
    count: PageRun | null;
    runs: PageRun[];
}

/** The info card of the window page: its claimed clip and the read card. */
export interface WindowInfoRead {
    part: PagePart;
    card: InfoCard;
}

/** The M-4 window page model: every claim grouped by its part and the text the game drew on it. */
export interface WindowRead {
    /** the claimed parts in draw order */
    parts: readonly PagePart[];
    backdrop: PagePart | null;
    header: WindowHeaderRead | null;
    infos: WindowInfoRead[];
    hints: WindowHint[];
    money: WindowMoneyRead | null;
    spinners: WindowSpinnerRead[];
    /** an info card or a partner card is drawn: the C2 alloy header, hints and cards */
    picker: boolean;
}

const linesOf = (runs: PageRun[]): WindowHintLine[] => {
    const lines: WindowHintLine[] = [];
    for (const r of [...runs].sort((a, b) => a.y - b.y || a.x - b.x)) {
        const { badge, txt } = badgeText(r.text);
        const line = lines.find((l) => Math.abs((l.raw[0]?.y ?? r.y) - r.y) <= 2);
        if (line) {
            line.raw.push(r);
            line.text += txt;
            if (!line.badge && badge) line.badge = badge;
        } else lines.push({ badge, text: txt, raw: [r] });
    }
    return lines;
};

/**
 * Read the M-4 window page from a scope: the claimed clips (header, info cards, hint plates, money, spinners, backdrop) and the text
 * runs. Pure; on missing claims it returns empty lists and never throws. No placement.
 */
export function readWindow({ parts, runs }: UiScreenContext): WindowRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const backdrop = of("backdrop")[0] ?? null;

    const headerPart = of("header")[0] ?? null;
    let header: WindowHeaderRead | null = null;
    if (headerPart) {
        const rc = clipRect(headerPart);
        const run = runs.find((r) => runIn(r, rc) && !isCursorToken(r.text)) ?? null;
        header = { part: headerPart, run, header: run ? readHeaderRun(run.text) : null };
    }

    const infos = of("info").map((part) => ({ part, card: readInfoRuns(runs.filter((r) => runIn(r, clipRect(part)))) }));

    const hints = of("hint").map((part) => ({ part, lines: linesOf(runs.filter((r) => runIn(r, clipRect(part)))) }));

    const moneyPart = of("money")[0] ?? null;
    let money: WindowMoneyRead | null = null;
    if (moneyPart) {
        const mine = runs.filter((r) => runIn(r, clipRect(moneyPart)));
        const amount = mine.find((r) => r.right != null || /^[0-9,.]+$/.test(r.text));
        const unit = mine.find((r) => r !== amount);
        money = { part: moneyPart, amount: amount?.text ?? "", unit: unit?.text ?? "" };
    }

    const spinners: WindowSpinnerRead[] = of("spinner").map((part) => {
        const q = readQuantity(part, runs);
        return { part, x: q.x, count: q.count, runs: q.runs };
    });

    return {
        parts,
        backdrop,
        header,
        infos,
        hints,
        money,
        spinners,
        picker: parts.some((p) => p.part === "info" || p.part === "pcard"),
    };
}
