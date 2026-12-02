// web/ui-c/read-home.ts -- look C reader for M-1 (the pause home, C1). Claims and runs in, plain data out: no placement, no DOM.
// The strings are the game's own runs (card names, levels, HP / MP numbers, row labels, BIT amount, header text); the focus is the game's
// own cursor token among the row labels. Nothing is taken from game state.
import { hasBadge, isCursorToken, splitTokens } from "./icons.js";
import type { UiClaimedPart, UiHomeCardModel, UiHomeCommandModel, UiHomeModel, UiMatrix, UiReportContext, UiRun } from "./types.js";

const CARD_H = 42, CARD_W_RUNS = 116;

/** One party card's runs (readCardRuns): strings, null where the game draws none. */
export interface UiCardRuns {
    name: string | null;
    lvLabel: string | null;
    lv: string | null;
    hpLabel: string | null;
    hp: [string | null, string | null];
    mpLabel: string | null;
    mp: [string | null, string | null];
}

/** Is a run inside a native box? */
export const inRegion = (r: { x: number; y: number; }, x0: number, x1: number, y0: number, y1: number) => r.x >= x0 && r.x < x1 && r.y >= y0 && r.y < y1;
/** A number from a run's text, or null. */
export const num = (s: string | null | undefined) => { const n = parseInt(String(s).replace(/[^0-9-]/g, ""), 10); return Number.isFinite(n) ? n : null; };

/** Read one party card's runs: { name, lvLabel, lv, hpLabel, hp:[cur,max], mpLabel, mp:[cur,max] } (strings, null where the game draws none). */
export function readCardRuns(runs: UiRun[], cardY: number): UiCardRuns {
    const mine = runs.filter((r: { x: number; y: number; }) => inRegion(r, 0, CARD_W_RUNS, cardY, cardY + CARD_H + 4));
    const row = (dyRun: number): UiRun[] => mine.filter((r: { y: number; }) => Math.abs(r.y - (cardY + dyRun)) <= 1);
    const label = (list: UiRun[]) => list.filter((r) => r.right == null && r.x < 30)[0]?.text ?? null;
    // ETS item 9: the filter keeps only runs with a right edge, so both are numbers in the sort
    const aligned = (list: UiRun[]): string[] => list.filter((r): r is UiRun & { right: number; } => r.right != null).sort((a, b) => a.right - b.right).map((r) => r.text);
    const lvRow = row(11), hpRow = row(20), mpRow = row(29);
    const name = mine.filter((r: { y: number; x: number; }) => Math.abs(r.y - (cardY + 2)) <= 1 && r.x >= 40)[0]?.text ?? null;
    const lvVals = aligned(lvRow);
    const hp = aligned(hpRow), mp = aligned(mpRow);
    return { name, lvLabel: label(lvRow), lv: lvVals[0] ?? null, hpLabel: label(hpRow), hp: [hp[0] ?? null, hp[1] ?? null], mpLabel: label(mpRow), mp: [mp[0] ?? null, mp[1] ?? null] };
}

/** The slot (0..2) a game card clip stands in: the game draws them at native y 17 / 63 / 109. */
export const slotOf = (y: number) => Math.max(0, Math.min(2, Math.round((y - 17) / 46)));

/** The game's card for a slot with no member: no name, or a name made of dash glyphs only. */
export const isEmptyCard = (card: UiCardRuns) => !card.name || /^[ー−\-–—\s]+$/.test(card.name);

/** One party card of the home plus what the kit render needs to place it: the claimed clip's y and matrix, and its runs. */
export interface HomeCardRead extends UiHomeCardModel {
    y: number;
    rel: UiMatrix;
    runs: UiCardRuns;
}

/** One command label of the home plus its game pen y (the row's place). */
export interface HomeCommandRead extends UiHomeCommandModel {
    y: number;
}

/** The M-1 home model plus the claimed clips' anchors the kit render places from (a reader hands native rects, never design px). */
export interface HomeRead extends UiHomeModel {
    cards: HomeCardRead[];
    commands: HomeCommandRead[];
    panelPart: UiClaimedPart | null;
    headerPart: UiClaimedPart | null;
    moneyPart: UiClaimedPart | null;
    backdropPart: UiClaimedPart | null;
    /** the game's cursor token among the panel rows (its pose decides whether the orb shows); null when none is drawn */
    cursor: string | null;
    /** whether the header drew its run at all (a bare header clip still gets its plate) */
    headerRun: boolean;
}

/** Split a header run into its first button badge and its plain text (the game prints "[triangle]Button: Close Status"). */
function headerLabel(text: string): { badge: string; text: string; } {
    let plain = "", badge = "";
    for (const piece of splitTokens(text)) {
        if (piece.tok && hasBadge(piece.tok) && !badge) badge = piece.tok;
        else if (piece.txt) plain += piece.txt;
    }
    return { badge, text: plain.trim().replace(/^Button:\s*/i, "") };
}

/**
 * Read the M-1 home from a scope: the claimed clips (panel, header, money, backdrop, the cards) and the text runs. Pure; on missing
 * claims it returns empty lists and never throws. No placement, no design-px number.
 */
export function readHome({ parts, runs }: UiReportContext): HomeRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const panelPart = of("panel")[0] ?? null;
    const headerPart = of("header")[0] ?? null;
    const moneyPart = of("money")[0] ?? null;
    const backdropPart = of("backdrop")[0] ?? null;

    let badge = "", headerText = "", headerRun = false;
    if (headerPart) {
        const run = runs.find((r) => inRegion(r, 120, 400, headerPart.y, headerPart.y + 22));
        if (run) { headerRun = true; const label = headerLabel(run.text); badge = label.badge; headerText = label.text; }
    }

    let amount = "", unit = "";
    if (moneyPart) {
        const mine = runs.filter((r) => inRegion(r, 0, 110, moneyPart.y, moneyPart.y + 22));
        amount = mine.find((r) => r.right != null)?.text ?? "";
        unit = mine.find((r) => r.right == null)?.text ?? "";
    }

    let cursor: string | null = null, commands: HomeCommandRead[] = [];
    if (panelPart) {
        const labels = runs.filter((r) => r.right == null && !isCursorToken(r.text) && r.x >= panelPart.x + 12 && r.y >= panelPart.y + 4)
            .sort((a, b) => a.y - b.y);
        const cur = runs.find((r) => isCursorToken(r.text) && r.x >= panelPart.x) ?? null;
        cursor = cur ? cur.text : null;
        commands = labels.map((r) => ({ label: r.text, y: r.y, focus: !!cur && Math.abs(r.y - cur.y) <= 1 }));
    }

    const cards: HomeCardRead[] = [], filled = new Set<number>();
    for (const c of of("card").sort((a, b) => a.y - b.y)) {
        const slot = slotOf(c.y), card = readCardRuns(runs, c.y);
        if (isEmptyCard(card) || filled.has(slot)) continue;
        filled.add(slot);
        cards.push({
            slot, y: c.y, rel: c.rel,
            name: card.name ?? "", lv: card.lv ?? "",
            hp: card.hp.filter((v): v is string => v !== null),
            mp: card.mp.filter((v): v is string => v !== null),
            empty: false, runs: card,
        });
    }

    return {
        backdrop: backdropPart ? "stripes" : "wash",
        header: { badge, text: headerText },
        cards, commands,
        money: { amount, unit },
        panelPart, headerPart, moneyPart, backdropPart, cursor, headerRun,
    };
}
