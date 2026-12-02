// web/ui-c/pages.js -- look C kit: the screen composers. Pure: the draw-call parts (claims.js) and the text runs of a scope in, part
// descriptors in native units out. Three families:
//   composePausePage   the party sidebar pages (design C2 partner picker): backdrop + wall, party cards with the portrait plate and the
//                      selection corners, header plate, footer band, money plate, the item list or the folder window on the right
//   composePausePage   also renderHint the kit window page uses (the rows and footer are kit-book.ts)
//   (the window page itself lives in kit-window-page.ts: renderWindowPage / composeCapsule)
// The text strings are the game's own runs; numbers on the cards are parsed back from the runs, never from game state.
import { textPart, design, through, keycapSvg, ORB_SVG, renderPanel, renderPartyCard, renderEmptyPartyCard, renderCardMoney } from "./home.js";
import type { HomeLayout } from "./home.js";
import { portraitRingSvg } from "./parts.js";
import { relRect, PICK_WORD, PICKER_ART_LEFT } from "./kit.js";
import { isCursorToken } from "./icons.js";
import { N, ID, plate, rule, cursor, corners, stripes, typeWord, tokenLine, badgeText, TAB, tabPlate, tabTitle, CONFIRM, cardBar } from "./base.js";
import { clipRect, claimedPlate, restOfRuns } from "./generic.js";
import { takeIn, readWindow } from "./read-window.js";
import { renderArrows, renderBackdrop, renderDetail, renderFolderPlate, renderHeader, renderInfoCard, renderMoneyPlate, renderPartnerCard, renderPickHighlight, renderShopDetail, renderSwitchWindow } from "./kit-window.js";
import { renderConfirm, renderSpinner, renderSpinArrows } from "./kit-confirm.js";
import { renderBookRows, renderBookFooter } from "./kit-book.js";
import { composeListPieces, composeListGrid, composeListPageKit } from "./lists.js";
import { readCards } from "./read-cards.js";
import type { CardsCardRead } from "./read-cards.js";
import { fit, PICKER_CARD, PICKER_SPAN_DP } from "./kit.js";
import type { PausePageOpts, UiStage, UiTextOpts } from "./types.js";


import type { UiRect } from "./types.js";
import type { UiPart, UiRun, UiMatrix, UiFooterRel, UiClaimedPart, UiScreenContext } from "./types.js";
/** The footer page transform: an identity matrix (only translation-free placements accepted by applyRel). */
type FooterRel = UiFooterRel;

/** A footer page part: a drawable part plus its page transform. */
type FooterPart = UiClaimedPart;

/** A text run as these composers read it: the game's string at its pen, with the optional right anchor and face colour. */
type PageRun = UiRun;

/** A claimed capture clip (position, size, layers, row) with its page transform and the part name the claim gave it. */
type PagePart = UiClaimedPart;

/** Anything that carries a page transform (and the layer its claim gave it). */
type RelClip = UiClaimedPart;

/** One game line of the footer: its pen y and its runs (never empty). */
interface FootLine {
    y: number;
    runs: [PageRun, ...PageRun[]];
}

/** The runs of one hint plate line (never empty). */
type HintLine = [PageRun, ...PageRun[]];

/** The backdrop's options: the wall and the faint word (where, how big). */
interface BackdropCfg {
    wall?: boolean | undefined;
    word?: string | null | undefined;
    wordAt?: { x: number; y: number; } | undefined;
    wordDp?: number | undefined;
}

/** One row of the info card's grouping by pen y. */
interface InfoRow {
    y: number;
    runs: PageRun[];
}

/** A stat row of the info card (LV / HP / MP): its label run, the number runs' strings, their right edge. */
interface InfoStat {
    id: string;
    label: PageRun;
    y: number;
    values: string[];
    right: number | null;
    raw: PageRun[];
}

/** The info card's runs: the name run and the stat rows. */
interface InfoCard {
    name: PageRun | null;
    stats: InfoStat[];
}

/** The options of the row render: the title strip height and the confirm / question box flags. */
interface RowsOpts {
    titleH?: number;
    confirm?: boolean;
    question?: boolean;
}

const lbl = (key: string, str: string | undefined, rect: UiRect, sizeDp: number, lineDp: number, o: UiTextOpts = {}) => textPart(key, o.role ?? "label", str!, rect, sizeDp, lineDp, { color: o.color ?? null, align: o.align ?? "left", maxDp: o.maxDp ?? 0, rel: o.rel, spacing: o.spacing, ...(o.cls ? { cls: o.cls } : {}) });
const solid = rule;

// ------------------------------------------------------------------------------------------------ backdrop, footer, hints
export { tokenLine };

/** A footer number (digits with their separators); a right-anchored run with letters is a word. */
const FOOT_NUMBER = /^[0-9][0-9,./ ]*$/;



/**
 * A hint plate ("Button: Back"): chamfered frame, bleeding to the screen edge, the game's text with its button badge. `alloy` (the partner
 * pickers, C2): the `cp` plate, the keycap with the button's glyph and the text in Oxanium 22 ("Button: " dropped, as the footer does).
 */
export function renderHint(p: FooterPart, i: string | number, runs: PageRun[], used: Set<unknown>, out: UiPart[], alloy = false) {
    const rel = p.rel, r = clipRect(p), R = relRect(rel);
    out.push(alloy ? { ...claimedPlate(p, i), shape: "cp", shadow: 5 } : claimedPlate(p, i));
    const mine = takeIn(runs, r, used).sort((a: { y: number; x: number; }, b: { y: number; x: number; }) => a.y - b.y || a.x - b.x);
    // one line per pen line: runs on the same line (the gym's "TP 1  TP 5  TP10" choices) stay side by side at the game's own x
    const lines: HintLine[] = [];
    for (const m of mine) { const l = lines.find((q) => Math.abs(q[0].y - m.y) <= 2); if (l) l.push(m); else lines.push([m]); }
    lines.forEach((line, k) => {
        const y = r.y + (r.h - N(36) * lines.length) / 2 + k * N(36);
        line.forEach((m: PageRun, j) => {
            // the first run: inset 36 dp, or the game's own x when the plate has a lead in front of the text (the drill plate's stripes)
            const x = j ? m.x : Math.max(r.x + N(36), m.x), end = line[j + 1]?.x ?? r.x + r.w;
            const key = j ? `hint${i}.l${k}.${j}` : `hint${i}.l${k}`, w = end - x - (line[j + 1] ? 2 : 8);
            const { badge, txt } = badgeText(m.text);
            if (alloy && badge) {
                out.push({ key: `${key}.key`, kind: "icon", part: "hintIcon", layer: "over", rect: R(x, y + (N(36) - N(26)) / 2, N(32), N(26)), svg: keycapSvg(badge), sx: rel.a, sy: rel.d });
                out.push(textPart(`${key}.text`, "body", txt.replace(/^Button:\s*/i, ""), R(x + N(44), y, w - N(44), N(36)), 22, 36, { rel, maxDp: Math.max(40, Math.round((w - N(44)) * 3)), color: m.face ?? null }));
            } else {
                const darkButton = /^TP\s*\d+$/i.test(m.text.trim());
                tokenLine(key, m.text, x, y, rel, out, { w, color: darkButton ? "#ffffff" : (m.face ?? null) });   // dark PS1 TP buttons keep crisp white ink; other runs keep game face colour
            }
        });
    });
}

// ------------------------------------------------------------------------------------------------ rows in a window
/** A titled window as a C4 tab panel: the window plate starts 9 native under the title strip's top, the tab sits 18 dp left of it. */
export const WIN_TITLE = Object.freeze({ bodyDy: 9, tabDx: N(18) });



// ------------------------------------------------------------------------------------------------ the party sidebar pages
/** The cursor highlight's colour for palette row 0..7: amber, brightening to light gold and back (the game's 8-step cycle, about 4 frames a step). */
export function cyclePulse(row: number) {
    const r = ((row | 0) % 8 + 8) % 8, t = r <= 4 ? r / 4 : (8 - r) / 4;      // 0 -> 1 -> 0
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    return `#${hex(mix(0xf5, 0xfc))}${hex(mix(0x9e, 0xd3))}${hex(mix(0x0b, 0x4d))}`;
}

/**
 * The SORT swap bracket (C style): an amber bar right of the portraits with two arrow heads pointing at the two portraits. `p` = the
 * claimed bracket clip; the arrows sit 7 native below its top and 8 above its bottom (the portrait centres of the two cards).
 */
function renderSwapBracket(p: PagePart, out: UiPart[]) {
    const r = clipRect(p);
    out.push({ key: "swap.bracket", kind: "bracket", part: "swapBracket", layer: "over", rect: r, arrows: [7 * p.rel.d, r.h - 8 * p.rel.d], color: "var(--c-focus)", sx: p.rel.a, sy: p.rel.d });
}

/** The pickers (C2) are placed from C2's design px straight onto the game's native space: the portraits are the game's own pixels, so no fit scale. */
const PICK_L: HomeLayout = Object.freeze({ k: 1, E: 0 });
/**
 * One party card of a picker (C2): the kit partner card (dial, name, LV, HP / MP bars) on its slanted plate, the portrait window round the
 * game's own portrait picture (the sprite is the game's pixels; the window is centred on it), and, on the cursor's card, the gold blade,
 * the amber bracket and the orb. `card` is the reader's card model, its state from the highlight parts.
 */
function composeCardPageCard(i: number, card: CardsCardRead, L: HomeLayout, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const Y = card.y, rel = card.rel, on = card.state === "on", f = design(rel, L), m = through(rel, L), k = `card${i}`, fp = design(rel, PICK_L), mp = through(rel, PICK_L);
    runs.filter((q) => q.x < 116 && q.y >= Y - 1 && q.y < Y + 45).forEach((q) => used.add(q));
    // the card's centre line is the portrait picture's (the game's pixels): scaled about that line when the layout shrinks the card
    const pr = card.portrait, top = 3 * (pr ? pr.y + pr.h / 2 : Y + 22.5) / L.k - 60;
    if (card.empty) { renderEmptyPartyCard(i, rel, L, out, { x: PICKER_CARD.plainX, y: top, w: PICKER_CARD.w }); return; }
    renderPartyCard(i, rel, L, card.runs, out, { x: on ? PICKER_CARD.onX : PICKER_CARD.plainX, y: top, w: PICKER_CARD.w, barW: PICKER_CARD.barW, numDx: PICKER_CARD.numDx, state: card.state === "locked" ? "locked" : on ? "on" : "plain" });
    if (pr) {
        const half = PICKER_CARD.window / 2;
        out.push({ key: `${k}.portrait`, kind: "icon", part: "portrait", layer: "under", rect: fp((pr.x + pr.w / 2) * 3 + 160 - half, (pr.y + pr.h / 2) * 3 - half, PICKER_CARD.window, PICKER_CARD.window), svg: portraitRingSvg(on), nb: true, sx: mp.a, sy: mp.d });
    }
    if (on) {
        out.push({ key: `${k}.orb`, kind: "icon", part: "orb", layer: "over", rect: f(2, top + 45, 28, 28), svg: ORB_SVG, sx: m.a, sy: m.d });
    }
}

/** The header of the sidebar pages (C2): slanted white editorial ribbon with electric-cyan left accent and bold title. */
function renderCardsHeader(part: PagePart, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = part.rel, f = design(rel, PICK_L), m = through(rel, PICK_L);
    out.push(plate("header.plate", "header", f(660, 40, 640, 64), m, { shape: "sl", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }));
    out.push({ ...rule("header.line", f(686, 54, 6, 36), "#00c8ff", m, "over"), nb: true });
    for (const q of takeIn(runs, { x: 100, y: part.y, w: 300, h: 22 }, used)) out.push(textPart("header.t", "label", badgeText(q.text).txt, f(710, 40, 550, 64), 30, 64, { rel: m, spacing: 0.6, maxDp: 550 }));
}

/**
 * The sidebar pages. cfg = { word, wall (override), wordAt / wordDp (where and how big the faint word is) }. The right part follows the clips the game draws: the 5-row list (cmfont panel) gets the home list,
 * the folders page its title + rows window, the partner pickers the big wall and the faint word.
 */
export function composePausePage({ parts, runs, stage }: UiScreenContext, cfg: PausePageOpts = {}): UiPart[] {
    const out: UiPart[] = [], used: Set<UiRun> = cfg.used ?? new Set();
    const model = readCards({ parts, runs });
    const of = (n: string): PagePart[] => parts.filter((p) => p.part === n);
    const back = of("backdrop")[0], panel = of("panel")[0], folder = of("folderWin")[0], header = of("header")[0], money = of("money")[0], foot = of("footer")[0];
    const cards = model.cards;
    if (back) renderBackdrop(back, { wall: cfg.wall ?? (!panel && !folder && !cards.length), word: panel || folder ? null : cfg.word, wordAt: cfg.wordAt ?? (cards.length ? PICK_WORD.at : undefined), wordDp: cfg.wordDp ?? (cards.length ? PICK_WORD.dp : undefined) }, out);
    if (panel) {
        const mine = runs.filter((r) => r.x >= panel.x && r.y >= panel.y && r.y < 160);
        renderPanel(panel, model, cards.length ? { k: 1, E: N(124) } : PICK_L, out, cfg.word ?? "MENU");
        mine.forEach((r) => used.add(r));
    }
    if (folder) renderBookRows(folder, 0, runs, used, out, { titleH: 17 });
    if (header) renderCardsHeader(header, runs, used, out);
    const art = cards[0]?.portrait ?? null, L = fit(stage, PICKER_SPAN_DP, { artLeft: art ? art.x + art.w / 2 - PICKER_CARD.window / 6 : PICKER_ART_LEFT });
    cards.forEach((c, i) => composeCardPageCard(i, c, L, runs, used, out));
    for (const b of of("bracket")) renderSwapBracket(b, out);
    for (const d of of("detail")) renderDetail(d, runs, used, out);
    if (money) { renderCardMoney(money, model.money, out); runs.filter((r) => r.x < 110 && r.y >= money.y && r.y < money.y + 22).forEach((r) => used.add(r)); }
    if (foot) renderBookFooter(foot, runs, used, out, stage);
    composeListGrid(parts, runs, used, out, { pulse: cyclePulse });
    restOfRuns(runs, used, ID, out, "page");
    return out;
}

/** The ITEMS bag (C3): stripes, the full-width list window with the faint word, the tab, item cells, pager, detail line, footer. */
export const composeListPage = (c: UiScreenContext, cfg: { word?: string | null; caption?: string | null; } = {}) => composeListPageKit(c, { word: cfg.word ?? "ITEMS", caption: cfg.caption ?? "BAG" });
