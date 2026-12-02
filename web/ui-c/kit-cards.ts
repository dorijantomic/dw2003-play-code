// web/ui-c/kit-cards.ts -- look C kit: KP-14 partner card, KP-15 sheet, KP-16 watermark word and KP-17 backdrop.
// One DOM filler per part; a variant is an option of that filler, never a second function. The filler only writes DOM and CSS variables;
// it reads no layout, no game state and no look flag (AD-3, AD-9, AD-10). Story 3.7 (split mode) keeps the part in this file; the merge
// step imports these fillers into the one part table of kit-parts.ts (see merge-3.7.md).
import type { UiCardsPageCardModel, UiRect, UiSheetModel } from "./types.js";

/** The two sizes the partner card is built for: the pause home (C1) and the nine pickers (C2). */
export type PartnerCardSize = "home" | "picker";
/** The three game states plus the empty slot the game leaves when no member fills it. */
export type PartnerCardState = "plain" | "on" | "locked" | "empty";

/** Options of the one KP-14 filler. `size` picks the C1 or C2 numbers; `state` overrides the model's own state (an empty slot). */
export interface PartnerCardOptions {
    size?: PartnerCardSize;
    state?: PartnerCardState;
    slot?: number;
    portrait?: UiRect | null;
}

/** Options of the one KP-15 filler: how many stat rows to draw and the tab title above them. */
export interface SheetOptions {
    rows?: number;
    title?: string;
}

/** Options of the one KP-16 filler: the word, its design-px size and whether it reads down the page. */
export interface WatermarkOptions {
    word: string;
    sizeDp?: number;
    vertical?: boolean;
}

/** Options of the one KP-17 filler: the three layers are options of the backdrop, never three functions. */
export interface BackdropOptions {
    stripes?: boolean;
    wall?: boolean;
    wash?: boolean;
    scroll?: number;
}

/** The C1 / C2 card sizes in design px (spec KP-14). */
interface CardSize {
    w: number;
    barW: number;
    numDx: number;
}
const HOME_SIZE: CardSize = Object.freeze({ w: 500, barW: 170, numDx: 350 });
const PICKER_SIZE: CardSize = Object.freeze({ w: 620, barW: 150, numDx: 330 });

/** A new element with a class under `parent`. */
function mk(cls: string, parent?: HTMLElement, tag = "div"): HTMLElement {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
}

/** A text run: the element the checks read back (`data-uic-text`, `data-uic-fits`). */
function textEl(cls: string, text: string, parent: HTMLElement): HTMLElement {
    const e = mk(cls, parent, "span");
    e.textContent = text;
    e.dataset.uicText = text;
    e.dataset.uicFits = "1";
    return e;
}

/** A CSS length variable on the part root, in design px (CSS writes `calc(N * var(--d))`). */
function cssVar(e: HTMLElement, name: string, value: string | number): void {
    e.style.setProperty(name, String(value));
}

/** "43 / 86" -> 43 / 86, or 0 when the run is not a pair of numbers. The kit computes the dial here, never in the model. */
function ratio(run: string): number {
    const m = /^\s*([0-9]+)\s*\/\s*([0-9]+)\s*$/.exec(run.trim());
    if (!m) return 0;
    const cur = Number(m[1]), max = Number(m[2]);
    if (!Number.isFinite(cur) || !Number.isFinite(max) || max <= 0) return 0;
    return Math.max(0, Math.min(1, cur / max));
}

/** The bar / dial ratio of a pair run, clamped to 0..1 (the same numbers the old alloyCard computed). */
const pairRatio = (run: string): number => ratio(run);

/** KP-14: the partner card. The dial (HP outer, MP inner), name, LV, HP / MP bars and numbers on the slanted plate. `state` on writes
 *  `data-uic-focus` on the card itself; its blade and corners are decorations and never carry the attribute, so one cursor counts once.
 *  The portrait is an anchor (kind `icon`, `data-uic-native`) at the claimed clip's rect: the game's art does not move. */
export function fillPartnerCard(root: HTMLElement, model: UiCardsPageCardModel, o: PartnerCardOptions = {}): void {
    const size = o.size ?? "home", dims = size === "picker" ? PICKER_SIZE : HOME_SIZE;
    const state = o.state ?? model.state, on = state === "on", empty = state === "empty", locked = state === "locked";
    root.className = `uic-part uic-card uic-card-${state} uic-card-${size}`;
    root.replaceChildren();
    root.dataset.uicPart = "partnerCard";
    root.dataset.uicSize = size;
    if (on) root.dataset.uicFocus = "1"; else delete root.dataset.uicFocus;
    cssVar(root, "--uic-card-w", dims.w);
    cssVar(root, "--uic-card-bar", dims.barW);
    cssVar(root, "--uic-card-num", dims.numDx);
    mk(`uic-card-plate${on ? " uic-card-blade" : empty ? " uic-card-dim" : locked ? " uic-card-locked-plate" : ""}`, root);
    if (on) mk("uic-card-corners", root);
    const hp = pairRatio(model.hp), mp = pairRatio(model.mp);
    const ring = mk("uic-card-ring", root);
    ring.dataset.uicHp = String(hp);
    ring.dataset.uicMp = String(mp);
    cssVar(ring, "--uic-ring-hp", hp);
    cssVar(ring, "--uic-ring-mp", mp);
    if (empty) return;                                  // the empty slot: dim plate and dial, no text at all
    const slot = o.slot ?? model.slot;
    textEl("uic-card-slot", String(slot + 1).padStart(2, "0"), root);
    if (model.name) textEl("uic-card-name", model.name, root);
    textEl("uic-card-lv-word", "LV", root);
    if (model.lv) textEl("uic-card-lv", model.lv, root);
    textEl("uic-card-hp-word", "HP", root);
    textEl("uic-card-mp-word", "MP", root);
    if (model.hp) textEl("uic-card-hp", model.hp, root);
    if (model.mp) textEl("uic-card-mp", model.mp, root);
    const hpBar = mk("uic-card-bar uic-card-hp-bar", root);
    hpBar.dataset.uicRatio = String(hp);
    cssVar(hpBar, "--uic-bar-ratio", hp);
    const mpBar = mk("uic-card-bar uic-card-mp-bar", root);
    mpBar.dataset.uicRatio = String(mp);
    cssVar(mpBar, "--uic-bar-ratio", mp);
    if (locked) root.dataset.uicLocked = "1";
    const portrait = o.portrait ?? model.portrait;
    if (portrait) {
        const a = mk("uic-card-portrait uic-anchor", root);
        a.dataset.uicKind = "icon";
        a.dataset.uicNative = JSON.stringify(portrait);
        a.dataset.uicKey = "card.portrait";
    }
}

/** KP-15: the sheet. The lined window, its tab title, the stat rows, the seven resistance chips and the EXP / TP plates. Every number is
 *  a text element with `data-uic-text`; options are the row count and the tab title. */
export function fillSheet(root: HTMLElement, model: UiSheetModel, o: SheetOptions = {}): void {
    root.className = "uic-part uic-sheet";
    root.replaceChildren();
    root.dataset.uicPart = "sheet";
    mk("uic-sheet-window", root);
    const title = o.title ?? model.panels[0]?.title ?? "";
    if (title) textEl("uic-sheet-tab", title, root);
    const stats = o.rows === undefined ? model.stats : model.stats.slice(0, o.rows);
    let rowIndex = 0;
    for (const stat of stats) {
        const row = mk("uic-sheet-stat", root);
        cssVar(row, "--uic-row", rowIndex++);
        if (stat.chip) textEl("uic-sheet-chip", stat.chip, row);
        textEl("uic-sheet-num", stat.number, row);
    }
    rowIndex = 0;
    for (const resist of model.resist) {
        const row = mk("uic-sheet-resist", root);
        cssVar(row, "--uic-row", rowIndex++);
        if (resist.chip) textEl("uic-sheet-chip", resist.chip, row);
        if (resist.cap) {
            const cap = mk("uic-sheet-cap", row, "i");
            cap.dataset.uicCap = resist.cap;
            cssVar(cap, "--uic-cap", resist.cap);
        }
        textEl("uic-sheet-num", resist.number, row);
    }
    for (const panel of model.panels) {
        for (const line of panel.rows) textEl("uic-sheet-panel-row", line, root);
    }
    const exp = mk("uic-sheet-exp", root);
    textEl("uic-sheet-exp-word", model.exp.label, exp);
    textEl("uic-sheet-exp-num", model.exp.number, exp);
    const tp = mk("uic-sheet-tp", root);
    textEl("uic-sheet-tp-word", model.tp.label, tp);
    textEl("uic-sheet-tp-num", model.tp.number, tp);
}

/** KP-16: the watermark word. One element (the part root itself) with `data-uic-text`; options are word, size and vertical. The word is
 *  the kit's own constant handed in by the screen, never game data read here. */
export function fillWatermark(root: HTMLElement, o: WatermarkOptions): void {
    root.className = `uic-part uic-watermark${o.vertical ? " uic-watermark-vertical" : ""}`;
    root.replaceChildren();
    root.dataset.uicPart = "watermark";
    root.dataset.uicWord = o.word;
    root.dataset.uicText = o.word;
    root.dataset.uicFits = "1";
    root.textContent = o.word;
    cssVar(root, "--uic-word-size", o.sizeDp ?? 150);
}

/** KP-17: the backdrop. The diamond field, the wall and the wash are options of the one filler; the game's own scroll counter only
 *  drifts the field (`--uic-scroll`). */
export function fillBackdrop(root: HTMLElement, o: BackdropOptions = {}): void {
    root.className = "uic-part uic-backdrop";
    root.replaceChildren();
    root.dataset.uicPart = "backdrop";
    if (o.stripes) {
        const stripes = mk("uic-backdrop-stripes", root);
        stripes.dataset.uicScroll = String(o.scroll ?? 0);
        cssVar(stripes, "--uic-scroll", o.scroll ?? 0);
    }
    if (o.wall) mk("uic-backdrop-wall", root);
    if (o.wash) mk("uic-backdrop-wash", root);
}

/** The four fillers of this file, keyed by part, ready for the one part table of kit-parts.ts. One entry per part; variants stay options. */
export const KIT_CARD_FILLERS = Object.freeze({
    "KP-14": fillPartnerCard,
    "KP-15": fillSheet,
    "KP-16": fillWatermark,
    "KP-17": fillBackdrop,
});
