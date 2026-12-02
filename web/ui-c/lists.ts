// web/ui-c/lists.ts -- look C kit: the paged lists (the bag, the shop buy / sell lists, the card album) and the picture grids.
// The reader (read-list) turns the frame into the M-3 model; this file renders that model with the KP-13 list part and the KP-18 grid
// part (kit-parts), from mock C3's design px. The game's pictures (item icons, card faces) are moved onto the kit slots with moveArt or
// stay the game's pixels on the art canvas. Every string is the game's own run; nothing comes from game state.
import { design, inside, keycapSvg, ORB_SVG } from "./home.js";
import { ID, plate, rule, corners, stripes, textPart, typeWord, badgeText } from "./base.js";
import { clipRect, restOfRuns } from "./generic.js";
import { moveArt } from "./capture.js";
import { KP13, iconDp, slotOf } from "./kit-parts.js";
import { readList } from "./read-list.js";
import type { ListRead } from "./read-list.js";
import type { UiClaimedPart, UiMatrix, UiPart, UiRun, UiScreenContext } from "./types.js";

/** The list page's options: the kit's faint word and its caption (kit constants, never game data). */
export interface ListPageCfg {
    word?: string | null | undefined;
    caption?: string | null | undefined;
}
/** The grid render's options: the colour cycle for a cursor's palette row. */
export interface ListGridOpts {
    pulse?: ((row: number) => string) | null | undefined;
}

/** C3's own design layout (identity: the window bleeds to the stage edge; the content fits the 320 box). */
const IS = Object.freeze({ k: 1, E: 0 });
const colX = (i: number) => KP13.cols[i >= 1 ? 1 : 0] ?? KP13.cols[0] ?? 0;

/** Concept B C3 list canvas: item lists float directly over cyberspace (no outer giant box); Card Album keeps a rounded binder card. */
function listWindow(rel: UiMatrix, winH: number, cfg: ListPageCfg, word: string, caption: string | null, out: UiPart[], boxed = false) {
    const f = design(rel, IS), y = KP13.win.y;
    if (boxed) out.push(plate("lw.plate", "listWindow", f(KP13.win.x, y, KP13.win.w, winH), rel, { shape: "ch", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }));
    if (cfg.word !== null) out.push(typeWord("lw.type", word, f(KP13.word.x, y + winH / 2 - 20, KP13.word.w, KP13.word.h), rel, 150, null, false, true));
    if (caption) out.push(textPart("lw.caption", "label", caption, f(KP13.cap.x, KP13.cap.y, 140, 20), 14, 20, { color: "var(--c-caption)", rel, spacing: 5.9, cls: "uic-plain", minPx: 8 }));
}

/** Concept B C3 slanted white title ribbon with electric-cyan left accent (keeps orange strictly for the focused item). */
function listTab(rel: UiMatrix, title: string, out: UiPart[]) {
    const f = design(rel, IS), g = inside(f);
    out.push({ ...plate("tab.plate", "tab", f(KP13.tab.x, KP13.tab.y, KP13.tab.w, KP13.tab.h), rel, { shape: "ribbon", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
    out.push({ ...rule("tab.accent", f(KP13.tab.x + 14, KP13.tab.y + 8, 6, KP13.tab.h - 16), "#00c8ff", rel, "over"), nb: true });
    if (title) out.push(textPart("tab.text", "label", title, g(KP13.tab.x + 30, KP13.tab.y, KP13.tab.w - 48, KP13.tab.h), 26, KP13.tab.h, { color: "var(--c-ink)", rel, spacing: 0.5, maxDp: KP13.tab.w - 56, minPx: 8 }));
}

/** Concept B two-column floating rounded white item strips with ice-blue icon wells; focused item breaks out as a bold Safety Orange ribbon. */
function listCells(model: ListRead, rel: UiMatrix, out: UiPart[]) {
    const f = design(rel, IS), g = inside(f), have = new Set<string>();
    model.cells.forEach((cell, i) => {
        const column = cell.column, row = cell.row, key = `cell${column}.${row}`, on = cell.focus;
        have.add(`${column},${row}`);
        const left = colX(column) + (on ? KP13.focusDx : 0), top = KP13.firstTop + KP13.pitch * row - (on ? KP13.focusLift : 0);
        const w = on ? KP13.focusW - 18 : KP13.cellW, h = on ? KP13.focusH : KP13.cellH;
        out.push({ ...plate(`${key}.plate`, "cell", f(left, top, w, h), rel, on
            ? { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }
            : { shape: "row", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true, ...(on ? { focus: true } : {}) });
        const icDp = iconDp(cell, i, 2);
        // Rounded icon well behind pixel icon (ice-blue on white strip, crisp pure white on Safety Orange focus ribbon)
        out.push({ ...plate(`${key}.well`, "iconWell", f(icDp.x - 3, icDp.y - 2, icDp.w + 6, icDp.h + 4), rel, { shape: "chip", edge: on ? "#ffffff" : "#d8ebff", body: on ? "#ffffff" : "#eaf3ff", shadow: 0 }), nb: true });
        const slot = slotOf(icDp, IS);
        moveArt(cell.icon, { x: slot.x, y: slot.y }, 2 / 3);
        if (on) out.push({ key: `${key}.orb`, kind: "icon", part: "orb", layer: "over", rect: f(left - 31, top + 7, 30, 30), svg: ORB_SVG, sx: rel.a, sy: rel.d });
        const nameX = on ? 66 : 58;
        if (cell.name) out.push(textPart(`${key}.name`, "label", cell.name, g(left + nameX, top, w - nameX - 100, h), on ? 24 : 18, h, { color: on ? "var(--c-gold)" : null, rel, spacing: on ? 0.48 : 0.36, maxDp: w - nameX - 110, minPx: 8, cls: on ? "uic-on-focus" : undefined }));
        cell.numbers.forEach((n, k) => out.push(textPart(`${key}.n${k}`, "number", n, g(left + w - 110, top, 90, h), on ? 22 : 18, h, { align: "right", color: on ? "var(--c-gold)" : "var(--c-ink)", rel, maxDp: 90, minPx: 8, cls: on ? "uic-on-focus" : undefined })));
    });
    for (let row = 0; row < model.rows; row++) for (const [column, x] of KP13.cols.entries()) {
        if (have.has(`${column},${row}`)) continue;
        out.push({ ...plate(`cell.empty${column}.${row}`, "cellEmpty", f(x, KP13.firstTop + KP13.pitch * row, KP13.cellW, KP13.cellH), rel, { shape: "row", edge: "var(--c-empty-edge)", body: "var(--c-empty-body)", shadow: 0 }), nb: true });
    }
}

/** Concept B centered floating white capsule pager pill grouping L1 · page / total · R1. */
function listPager(model: ListRead, rel: UiMatrix, top: number, out: UiPart[]) {
    const pg = model.pager;
    if (!pg) return;
    const f = design(rel, IS);
    out.push({ ...plate("pager.pill", "pagerPill", f(484, top - 3, 304, 40), rel, { shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 4 }), nb: true });
    out.push(textPart("pager.text", "number", `${pg.page} / ${pg.total}`, f(KP13.count.x, top, KP13.count.w, KP13.count.h), 24, KP13.count.h, { align: "center", color: "var(--c-ink)", rel, minPx: 8 }));
    for (const [id, x, on] of [["L1", 500, pg.l1], ["R1", 732, pg.r1]] as const) {
        if (!on) continue;
        const r = f(x, top + KP13.chip.y, KP13.chip.w, KP13.chip.h);
        out.push({ ...plate(`pager.${id}`, "pageChip", r, rel, { shape: "chip", edge: "var(--c-live)", body: "#eaf6ff", shadow: 0, layer: "over" }), nb: true });
        out.push(textPart(`pager.${id}.t`, "number", id, r, 12, KP13.chip.h, { align: "center", color: "var(--c-ink)", rel, minPx: 8 }));
    }
}

/** Concept B floating rounded item detail card with ice-blue icon well, name, counts, and shop price. */
function listStrip(model: ListRead, rel: UiMatrix, top: number, out: UiPart[]) {
    const s = model.strip;
    if (!s) return;
    const f = design(rel, IS), H = KP13.strip.h, slot = slotOf({ x: 228, y: top + 16, w: KP13.strip.w, h: H }, IS);
    out.push({ ...plate("strip.plate", "detail", f(KP13.strip.x, top, Math.min(KP13.strip.w, 1052), H), rel, { shape: "card", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
    out.push({ ...plate("strip.well", "iconWell", f(224, top + 12, 34, 34), rel, { shape: "chip", edge: "#d8ebff", body: "#eaf3ff", shadow: 0 }), nb: true });
    moveArt(s.icon, { x: slot.x, y: slot.y }, 2 / 3);
    if (s.name) out.push(textPart("strip.name", "label", s.name, f(270, top, 340, H), 22, H, { rel, spacing: 0.44, maxDp: 340, minPx: 8 }));
    s.labels.slice(0, 2).forEach((label, k) => out.push(textPart(`strip.l${k}`, "label", label.toUpperCase(), f(k ? 860 : 640, top, 160, H), 15, H, { color: "var(--c-dim-label)", rel, spacing: 3, cls: "uic-plain", maxDp: 160, minPx: 8 })));
    s.numbers.slice(0, 2).forEach((n, k) => out.push(textPart(`strip.n${k}`, "number", n, f((k ? 1030 : 810) - 120, top, 120, H), 26, H, { align: "right", color: k ? "var(--c-gold)" : "var(--c-ink)", rel, maxDp: 120, minPx: 8 })));
    if (s.price != null) out.push(textPart("strip.price", "number", s.price, f(KP13.priceRight - 130, top, 130, H), 26, H, { align: "right", color: "var(--c-gold)", rel, maxDp: 130, minPx: 8 }));
    if (s.unit != null) out.push(textPart("strip.unit", "label", s.unit, f(KP13.unitX, top, 90, H), 15, H, { color: "var(--c-dim-label)", rel, spacing: 3, cls: "uic-plain", maxDp: 90, minPx: 8 }));
}

/** Concept B floating white capsule BIT pill and button hint pill. */
function listMoneyHint(model: ListRead, rel: UiMatrix, out: UiPart[]) {
    const f = design(rel, IS), M = KP13.money;
    if (model.money) {
        out.push({ ...plate("money.plate", "money", f(M.x, M.y, M.w - 28, M.h), rel, { shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
        out.push({ ...rule("money.accent", f(M.x + 24, M.y + 10, 5, M.h - 20), "#00c8ff", rel, "over"), nb: true });
        if (model.money.amount) out.push(textPart("money.amount", "number", model.money.amount, f(KP13.moneyAmountRight - 190, M.y, 190, M.h), 28, M.h, { align: "right", color: "var(--c-gold)", rel, maxDp: 190, minPx: 8 }));
        if (model.money.unit) out.push(textPart("money.unit", "label", model.money.unit, f(KP13.moneyUnitX, M.y, 110, M.h), 20, M.h, { color: "var(--c-live)", rel, spacing: 4, cls: "uic-plain", maxDp: 110, minPx: 8 }));
    }
    if (model.hint) {
        const { badge, txt } = badgeText(model.hint.text);
        out.push({ ...plate("hint.plate", "hint", f(620, KP13.tab.y, 240, KP13.tab.h), rel, { shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
        if (badge) out.push({ key: "hint.key", kind: "icon", part: "hintIcon", layer: "over", rect: f(642, KP13.tab.y + 8, 32, 26), svg: keycapSvg(badge), sx: rel.a, sy: rel.d });
        out.push(textPart("hint.text", "body", txt.replace(/^Button:\s*/i, ""), f(badge ? 684 : 646, KP13.tab.y, 160, KP13.tab.h), 22, KP13.tab.h, { rel, maxDp: 160, minPx: 8 }));
    }
}

/**
 * Render the list-specific parts of a frame: the window, word, caption, tab, cells, pager, strip, money and hint. Other parts of the
 * page (backdrop, footer, plain windows) are the caller's. `used` receives every run the render took.
 */
export function composeListPieces(parts: UiClaimedPart[], runs: UiRun[], used: Set<UiRun>, out: UiPart[], cfg: ListPageCfg = {}) {
    const model = readList({ parts, runs }, used);
    model.usedRuns.forEach((r) => used.add(r));
    if (!model.listWinPart && !model.album) return;
    const rel = model.rel;
    const winH = model.album ? model.album.winH : KP13.win.headH + KP13.win.rowH * model.rows;
    const winBottom = KP13.win.y + winH;
    const pagerTop = model.album ? model.album.pagerTop : winBottom - KP13.pagerFromBottom;
    const word = model.album ? "ALBUM" : cfg.word ?? "ITEMS";
    listWindow(rel, winH, cfg, word, model.album ? null : cfg.caption ?? "SHOP", out, !!model.album);
    if (model.tabPart && model.title) listTab(rel, model.title, out);
    if (!model.album) listCells(model, rel, out);
    listPager(model, rel, pagerTop, out);
    listStrip(model, rel, winBottom + KP13.strip.gap, out);
    listMoneyHint(model, rel, out);
}

/** The KP-18 grid: frames under the game's picture art, empty slots, cell frames with their connector stubs, cursor corners. */
export function composeListGrid(parts: UiClaimedPart[], runs: UiRun[], used: Set<UiRun>, out: UiPart[], o: ListGridOpts = {}) {
    void runs; void used;
    const cellRect = (p: UiClaimedPart, x: number, y: number, w: number, h: number) => clipRect({ ...p, x, y, w, h, bx: 0, by: 0 });
    parts.forEach((p, i) => {
        if (p.part === "gridArt") {
            const r = clipRect(p), g = 2;
            out.push(plate(`gf${i}`, "gridFrame", { x: r.x - g * p.rel.a, y: r.y - g * p.rel.d, w: r.w + 2 * g * p.rel.a, h: r.h + 2 * g * p.rel.d }, p.rel, { shape: "chip", edge: "var(--c-line)", shadow: 4 }));
        } else if (p.part === "gridCell") {
            const r = clipRect(p);
            out.push(plate(`ge${i}`, "cellEmpty", r, p.rel, { shape: "chip", edge: "var(--c-empty-edge)", body: "var(--c-empty-body)", shadow: 0 }));
        } else if (p.part === "cellFrame") {
            const L = p.layers ?? [];
            let big = L[0];
            if (big) for (const l of L) if (l.w * l.h > big.w * big.h) big = l;
            const cell = big ? cellRect(p, p.x + big.x, p.y + big.y, big.w, big.h) : clipRect(p);
            out.push(plate(`gc${i}`, "gridFrame", cell, p.rel, { shape: "chip", shadow: 4 }));
            for (const [k, l] of L.entries()) if (l !== big) out.push(linkLine(`gc${i}.c${k}`, cellRect(p, p.x + l.x, p.y + l.y, l.w, l.h), p.rel));
        } else if (p.part === "connector") out.push(linkLine(`cn${i}`, clipRect(p), p.rel));
    });
    parts.forEach((p, i) => {
        if (p.part === "cursorBox") out.push(corners(`cb${i}`, clipRect(p), p.row && o.pulse ? o.pulse(p.row) : "var(--c-focus)", p.rel));
    });
}

/** A connector line: a thin bar centred in the game's piece. */
const linkLine = (key: string, r: { x: number; y: number; w: number; h: number; }, rel: UiMatrix): UiPart =>
    rule(key, { x: r.x, y: r.y + r.h / 2 - rel.d, w: r.w, h: 2 * rel.d }, "var(--c-line)", rel, "under", "connector");

/** The whole paged-list page (the bag): the backdrop, the kit list and any text no part took. */
export function composeListPageKit({ parts, runs }: UiScreenContext, cfg: ListPageCfg = {}): UiPart[] {
    const out: UiPart[] = [], used = new Set<UiRun>(), back = parts.find((p) => p.part === "backdrop");
    out.push(back ? stripes(back.x) : { key: "wash", kind: "wash", part: "wash", layer: "under", full: true });
    composeListPieces(parts, runs, used, out, cfg);
    composeListGrid(parts, runs, used, out);
    restOfRuns(runs, used, ID, out, "page");
    return out;
}
