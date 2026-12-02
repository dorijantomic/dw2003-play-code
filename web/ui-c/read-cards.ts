// web/ui-c/read-cards.ts -- look C reader for M-2 (the cards page, mock C2): the pause sidebar / partner pickers. Claims and runs in,
// plain data out: no placement, no DOM. The card state is the palette row of the claimed highlight clip; the strings are the game's
// own runs. Nothing is taken from game state.
import { badgeText } from "./base.js";
import { clipRect } from "./generic.js";
import { isCursorToken } from "./icons.js";
import { inRegion, isEmptyCard, readCardRuns } from "./read-home.js";
import type { UiCardRuns } from "./read-home.js";
import type { UiClaimedPart, UiMatrix, UiMoneyModel, UiRect, UiReportContext, UiRun } from "./types.js";

/** The palette row the game draws the highlight with: 8 = the held partner (SORT, blue-cyan), 0..7 = the cursor's colour cycle. */
export const LOCKED_ROW = 8;

/** A party card's state: the cursor's ("on"), SORT's held partner ("locked") or neither ("normal"). */
export type CardState = "normal" | "on" | "locked";

/**
 * The state of every card from the highlight parts: "on" (the cursor), "locked" (SORT holds this partner) or "normal". The palette
 * row of the draw call decides (row 8 = locked); a highlight without a row is the cursor.
 */
export function cardStates(cards: { y: number; }[], highlights: { y: number; row?: number; }[]): CardState[] {
    const st: CardState[] = cards.map(() => "normal");
    for (const h of highlights) {
        const i = cards.findIndex((c) => Math.abs(c.y - h.y) < 3);
        if (i < 0) continue;
        st[i] = (h.row ?? 0) === LOCKED_ROW ? "locked" : "on";
    }
    return st;
}

/** One party card of a cards page plus the claimed anchors the kit render places it from. */
export interface CardsCardRead {
    slot: number;
    y: number;
    rel: UiMatrix;
    runs: UiCardRuns;
    state: CardState;
    /** the game's portrait picture stays where it drew it: this is its anchor rect, never a slot */
    portrait: UiRect | null;
    /** the game drew no member in this slot (dash glyphs only) */
    empty: boolean;
}

/** One label of the home-style list panel plus its game pen y and the cursor line. */
export interface CardsCommandRead {
    label: string;
    y: number;
    focus: boolean;
}

/** The header title of a cards page: the badge token and the plain strings the game drew in the header region. */
export interface CardsHeaderRead {
    badge: string;
    title: string;
    titles: string[];
}

/** The M-2 cards page model plus the claimed clips' anchors the kit render places from. */
export interface CardsRead {
    backdrop: "stripes" | "wash";
    header: CardsHeaderRead;
    cards: CardsCardRead[];
    commands: CardsCommandRead[];
    /** the game's cursor token among the panel rows; null when none is drawn */
    cursor: string | null;
    money: UiMoneyModel;
    /** the SORT swap bracket, when the page draws one */
    bracket: UiRect | null;
    panelPart: UiClaimedPart | null;
    headerPart: UiClaimedPart | null;
    moneyPart: UiClaimedPart | null;
    backdropPart: UiClaimedPart | null;
    bracketPart: UiClaimedPart | null;
}

/** Split a header run into its first badge token and its plain text (as the home reader does). */
function headerParts(text: string): { badge: string; text: string; } {
    const split = badgeText(text);
    return { badge: split.badge ?? "", text: split.txt };
}

/**
 * Read the M-2 cards page from a scope: the claimed clips (backdrop, panel, header, money, cards, portraits, highlights, bracket) and the
 * text runs. Pure; on missing claims it returns empty lists and never throws. No placement, no design-px number.
 */
export function readCards({ parts, runs }: UiReportContext): CardsRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const backdropPart = of("backdrop")[0] ?? null;
    const panelPart = of("panel")[0] ?? null;
    const headerPart = of("header")[0] ?? null;
    const moneyPart = of("money")[0] ?? null;
    const bracketPart = of("bracket")[0] ?? null;

    let badge = "", title = "", titles: string[] = [];
    if (headerPart) {
        const mine = runs.filter((r) => inRegion(r, 100, 400, headerPart.y, headerPart.y + 22));
        const split = mine.map((r) => headerParts(r.text));
        titles = split.map((s) => s.text);
        badge = split.find((s) => s.badge)?.badge ?? "";
        title = titles[0] ?? "";
    }

    let amount = "", unit = "";
    if (moneyPart) {
        const mine = runs.filter((r) => inRegion(r, 0, 110, moneyPart.y, moneyPart.y + 22));
        amount = mine.find((r) => r.right != null)?.text ?? "";
        unit = mine.find((r) => r.right == null)?.text ?? "";
    }

    let cursor: string | null = null, commands: CardsCommandRead[] = [];
    if (panelPart) {
        const labels = runs.filter((r) => r.right == null && !isCursorToken(r.text) && r.x >= panelPart.x + 12 && r.y >= panelPart.y + 4)
            .sort((a, b) => a.y - b.y);
        const cur = runs.find((r) => isCursorToken(r.text) && r.x >= panelPart.x) ?? null;
        cursor = cur ? cur.text : null;
        commands = labels.map((r) => ({ label: r.text, y: r.y, focus: !!cur && Math.abs(r.y - cur.y) <= 1 }));
    }

    const cards = of("card").sort((a, b) => a.y - b.y), portraits = of("portrait"), states = cardStates(cards, of("highlight"));
    const read: CardsCardRead[] = cards.map((c, i) => {
        const card = readCardRuns(runs, c.y);
        const portrait = portraits.find((p) => Math.abs(p.y - c.y - 2) < 3) ?? null;
        return {
            slot: i, y: c.y, rel: c.rel, runs: card, state: states[i] ?? "normal",
            portrait: portrait ? clipRect(portrait) : null, empty: isEmptyCard(card),
        };
    });

    return {
        backdrop: backdropPart ? "stripes" : "wash",
        header: { badge, title, titles },
        cards: read, commands, cursor,
        money: { amount, unit },
        bracket: bracketPart ? clipRect(bracketPart) : null,
        panelPart, headerPart, moneyPart, backdropPart, bracketPart,
    };
}
