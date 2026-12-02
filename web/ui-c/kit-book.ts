// web/ui-c/kit-book.ts -- look C kit render for M-9 (the books: OPTIONS, GLOSSARY, the World Globe MAP book, FLY, QUESTS). The reader
// (read-book.ts) hands the model and the claimed anchors; this file lays them out with the kit parts: KP-1 header plate, KP-2 blade rows,
// KP-4 tabs and chips, KP-5 strength bars, KP-9 confirm rows (the memory card) and KP-12 footer. Pure: claims and runs in, part
// descriptors out. No game state. The row and footer renders live here because the last old callers (the books and composePausePage)
// moved with story 5.8; their bodies are the earlier shared composers', so the look does not move.
import { applyRel, dx } from "./geometry.js";
import { N, ID, textPart, plate, rule, cursor, chip, tabPlate, tokenLine, stripes, typeWord, cardBar, triangle, TRIANGLE, PAGE_KEY, TAB, tabTitle, CONFIRM, badgeText } from "./base.js";
import { design, through, keycapSvg, ORB_SVG } from "./home.js";
import { clipRect, restOfRuns, runText } from "./generic.js";
import { takeIn } from "./read-window.js";
import { isCursorToken } from "./icons.js";
import { isDimRun } from "./read-book.js";
import type { BookRead, BookPanelRead } from "./read-book.js";
import type { HomeLayout } from "./home.js";
import type { BookOpts, UiClaimedPart, UiPart, UiRun, UiScreenContext, UiStage, UiTextOpts } from "./types.js";

/** Sizes (design px unless named): title Oxanium 26 / 36, tabs 20 / 30, the L1 / R1 chip 52 x 32. */
export const BOOK = Object.freeze({ titleDp: 26, titleLineDp: 36, tabDp: 20, tabLineDp: 30, tabIn: N(16), tabOut: N(26), chipW: N(52), chipH: N(32), chipMaxX: 318 });
const DIM = "var(--c-dim-label)";

/** The options of the row render: the title strip height and the confirm / question box flags. */
export interface BookRowsOpts {
    titleH?: number;
    confirm?: boolean;
    question?: boolean;
}

/** The C4 tab panel's title strip: the window plate starts 9 native under its top, the tab 18 dp left of it. */
export const WIN_TITLE = Object.freeze({ bodyDy: 9, tabDx: N(18) });

const lbl = (key: string, str: string | undefined, rect: { x: number; y: number; w: number; h: number; }, sizeDp: number, lineDp: number, o: UiTextOpts = {}) => textPart(key, o.role ?? "label", str ?? "", rect, sizeDp, lineDp, { color: o.color ?? null, align: o.align ?? "left", maxDp: o.maxDp ?? 0, rel: o.rel, spacing: o.spacing, ...(o.cls ? { cls: o.cls } : {}) });

/** The Concept B M-9 sleek white book header bar with slanted orange active tab and pill L1 / R1 badges. */
export function renderBookHeader(read: BookRead, out: UiPart[]) {
    const p = read.headerPart;
    if (!p) return;
    const rel = p.rel, r = clipRect(p), mid = r.y + r.h / 2;
    out.push(plate("book.header", "header", r, rel, { shape: "band", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 4 }));
    out.push(rule("book.header.line", applyRel({ x: r.x, y: r.y + r.h - N(3), w: r.w, h: N(3) }, rel), "#00c8ff", rel, "over"));
    const mine = read.headerRuns;
    const isPage = (m: UiRun) => PAGE_KEY.test(String(m.text).trim());
    // an L1 / R1 chip, centred on the game's word but kept inside x 318: a plate that reaches the screen edge bleeds to it
    const chipX = (m: UiRun) => Math.min(m.x + Math.max(6, m.w ?? 8) / 2 - BOOK.chipW / 2, BOOK.chipMaxX - BOOK.chipW);
    const startOf = (m: UiRun) => (isPage(m) ? Math.min(m.x, chipX(m)) : m.x);
    mine.forEach((m, k: number) => {
        const key = `book.hdr${k}`, next = mine[k + 1] ? startOf(mine[k + 1]!) : r.x + r.w, room = Math.max(8, next - m.x - 2), w = Math.max(6, m.w ?? 8);
        if (isPage(m)) {
            const rc = { x: chipX(m), y: mid - BOOK.chipH / 2, w: BOOK.chipW, h: BOOK.chipH };
            out.push(chip(`${key}.chip`, applyRel(rc, rel), rel));
            out.push(textPart(`${key}.text`, "label", m.text.trim(), applyRel({ x: rc.x, y: mid - N(14), w: rc.w, h: N(28) }, rel), 16, 28, { align: "center", color: "var(--c-ink)", rel }));
            return;
        }
        if (k === 0) {          // the title (or the QUESTS prompt with its button badge)
            tokenLine(key, m.text, m.x, mid - N(BOOK.titleLineDp) / 2, rel, out, { role: "label", sizeDp: BOOK.titleDp, lineDp: BOOK.titleLineDp, w: room });
            return;
        }
        const lineN = N(BOOK.tabLineDp), top = mid - lineN / 2;
        if (isDimRun(m)) {
            out.push(textPart(key, "label", m.text, applyRel({ x: m.x, y: top, w: room, h: lineN }, rel), BOOK.tabDp, BOOK.tabLineDp, { color: DIM, rel, maxDp: Math.round(room * 3) }));
            return;
        }
        // the active section: an orange C tab behind the game's word, never over the next word
        const tx = m.x - BOOK.tabIn, tw = Math.min(w * 1.15 + BOOK.tabIn + BOOK.tabOut, next - 1 - tx), th = N(BOOK.tabLineDp + 6);
        out.push(tabPlate(`${key}.tab`, applyRel({ x: tx, y: mid - th / 2, w: tw, h: th }, rel), rel, { edge: "var(--c-focus)", part: "bookTab" }));
        out.push(textPart(key, "label", m.text, applyRel({ x: m.x, y: top, w: Math.max(8, tx + tw - m.x - BOOK.tabOut / 2), h: lineN }, rel), BOOK.tabDp, BOOK.tabLineDp,
            { color: null, rel, maxDp: Math.round(Math.max(8, tx + tw - m.x - BOOK.tabOut / 2) * 3), cls: "uic-on-focus" }));
    });
}

/** One panel: a C window; a list when the cursor is in it (see the file header). */
export function renderBookPanel(panel: BookPanelRead, runs: UiRun[], used: Set<UiRun>, out: UiPart[], cfg: BookOpts = {}) {
    const p = panel.part, r = clipRect(p);
    if (panel.cursor && cfg.rows !== false) {
        panel.headLines.forEach((m, k) => out.push(runText(m, `win${panel.index}.head${k}`, ID, { color: DIM })));
        renderBookRows(p, panel.index, runs, used, out);
        return;
    }
    out.push(plate(`win${panel.index}.plate`, "window", r, p.rel, { shape: "ch" }));
    if (panel.cursor) {
        used.add(panel.cursor);
        const ch = cursor(`win${panel.index}.cursor`, panel.cursor.text, panel.cursor.x + 5, panel.cursor.y + 4.5, ID, "var(--c-focus)");
        if (ch) out.push(ch);
    }
}

/**
 * The window of rows (KP-2 blade rows over KP-9 confirm rows): the window plate, one plate per label (pitch read from the labels), the
 * cursor row the amber blade pushed out, the chevron in the pose the game's cursor glyph says. `win` is the claimed window part;
 * labels = the runs inside it below `titleH`. Shared with the cards page, the sidebar pages and the window page.
 */
export function renderBookRows(win: UiClaimedPart, i: string | number, runs: UiRun[], used: Set<unknown>, out: UiPart[], opt: BookRowsOpts = {}) {
    const rel = win.rel, wr = clipRect(win), titleH = opt.titleH ?? 0;
    const body = { x: wr.x, y: wr.y + titleH, w: wr.w, h: wr.h - titleH };
    // a titled window (CARD FOLDERS, the techniques list, the equipment item grid) = the C4 tab panel: the window from WIN_TITLE.bodyDy below
    // the title strip's top, the shared title tab 18 dp left of it over its top edge (drawn last, over the window)
    const frame = titleH ? { x: wr.x, y: wr.y + WIN_TITLE.bodyDy, w: wr.w, h: wr.h - WIN_TITLE.bodyDy } : body;
    const titles = titleH ? takeIn(runs, { x: wr.x, y: wr.y, w: wr.w, h: titleH }, used) : [];
    // a confirm box keeps its claim's layer (over the pictures); its rows follow it
    const winLayer = opt.confirm ? win.layer ?? "under" : "under";
    out.push({ key: `win${i}.plate`, kind: "plate", part: "window", layer: winLayer, rect: applyRel(frame, rel), shape: "ch", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 6, sx: rel.a, sy: rel.d });
    if (titleH) {
        const tab = { x: wr.x - WIN_TITLE.tabDx, y: wr.y, w: Math.min(TAB.w, wr.w + WIN_TITLE.tabDx), h: TAB.h };
        out.push(tabPlate(`win${i}.title`, applyRel(tab, rel), rel, { part: "windowTitle" }));
        titles.forEach((t, j) => out.push(tabTitle(`win${i}.titletext${j || ""}`, t, tab, rel)));
    }
    const inside = takeIn(runs, body, used);
    const cur = inside.find((r) => isCursorToken(r.text));
    const plain = inside.filter((r) => !isCursorToken(r.text) && r.right == null).sort((a: { y: number; x: number; }, b: { y: number; x: number; }) => a.y - b.y || a.x - b.x);
    // one row per pen line: the leftmost run is its label, any other run on the same line (the "X 1" count of an item row) is drawn in it
    const rows: UiRun[] = [], extras: UiRun[] = [];
    for (const r of plain) (rows.some((q) => Math.abs(q.y - r.y) <= 2) ? extras : rows).push(r);
    const onRowY = (r: { y: number; }) => rows.some((q) => Math.abs(q.y - r.y) <= 2);
    inside.filter((r) => !isCursorToken(r.text) && r.right != null).forEach((r) => { if (onRowY(r)) extras.push(r); else used.delete(r); });   // other numbers stay generic text
    // a question box (C9: the field Yes / No, the choice box): the top line without the cursor is the prompt, Oxanium 26 / 36 at the game's x
    if (opt.question && rows.length > 1 && !(cur && Math.abs(rows[0]!.y - cur.y) <= 2)) {
        const q = rows.shift()!;
        tokenLine(`win${i}.prompt`, q.text, q.x, q.y + 4.5 - N(36) / 2, rel, out, { w: body.x + body.w - q.x - 4 });
    }
    if (!rows.length) return;
    const gaps = rows.slice(1).map((r, k) => r.y - rows[k]!.y).filter((d) => d > 3);
    const pitch = gaps.length ? Math.min(...gaps) : 14;
    // the confirm box (C5): 40 dp rows centred on the game's pen line (9 native glyph rows), Oxanium 26 / 40, the focused row pushed out
    const c = opt.confirm ? CONFIRM : null, h = c ? Math.min(c.rowH, pitch - 2) : pitch - 2;
    const selected = cur ? rows.reduce((b, r) => (Math.abs(r.y - cur.y) < Math.abs(b.y - cur.y) ? r : b), rows[0]!) : null;
    rows.forEach((r: UiRun, k) => {
        const on = r === selected, top = c ? r.y + 4.5 - h / 2 : r.y - 1, px = body.x + 10;
        const left = c ? body.x + (on ? c.onIn : c.plainIn) : on ? px - 6 : px;
        // C9 9 / C3: a plain row is the cp plate (36 dp), the focused one the gold blade (44 dp) with its ENTER hint and the orb at its left
        const grow = on ? N(4) : 0, rect = applyRel({ x: left, y: top - grow, w: body.x + body.w - left + 1, h: h + 2 * grow }, rel);
        if (on) {
            out.push({ ...plate(`win${i}.row${k}.plate`, "row", rect, rel, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7, layer: winLayer }), nb: true, focus: true });
        } else if (k < rows.length - 1) {
            // Concept B clean editorial hairline divider instead of box-in-box white plates
            out.push({ ...rule(`win${i}.row${k}.div`, applyRel({ x: body.x + 8, y: top + h + 0.5, w: Math.max(4, body.w - 16), h: N(1.5) }, rel), "rgba(13,43,122,.10)", rel, winLayer), nb: true });
        }
        out.push(lbl(`win${i}.row${k}.label`, r.text, applyRel({ x: r.x, y: top, w: 150, h }, rel), on ? 26 : 20, c ? c.lineDp : h * 3, { color: on ? "var(--c-gold)" : (r.face ?? null), rel, spacing: on ? 0.52 : 0.4, maxDp: 440, cls: on ? "uic-on-focus" : undefined }));
        if (on && cur && cursor(`win${i}.cursor`, cur.text, 0, 0, rel)) out.push({ key: `win${i}.orb`, kind: "icon", part: "orb", layer: "over", rect: applyRel({ x: left - N(31), y: top - grow + N(7), w: N(30), h: N(30) }, rel), svg: ORB_SVG, sx: rel.a, sy: rel.d });
        for (const m of extras.filter((e) => Math.abs(e.y - r.y) <= 2)) {
            const ink = on ? "var(--c-gold)" : null;
            if (m.right != null) out.push(lbl(`win${i}.row${k}.n${Math.round(m.right)}`, m.text, applyRel({ x: m.right - N(80), y: top, w: N(80), h }, rel), 22, h * 3, { role: "number", align: "right", color: ink ?? "var(--c-ink)", rel, maxDp: 80, cls: on ? "uic-on-focus" : undefined }));
            else out.push(lbl(`win${i}.row${k}.x${Math.round(m.x)}`, m.text, applyRel({ x: m.x, y: top, w: 30, h }, rel), 20, h * 3, { color: ink ?? "var(--c-dim-label)", rel, maxDp: 90, cls: on ? "uic-on-focus" : undefined }));
        }
    });
}

// ------------------------------------------------------------------------------------------------ the footer (KP-12)
/** The footer page transform: an identity matrix (only translation-free placements accepted by applyRel). */
const PICK_L: HomeLayout = Object.freeze({ k: 1, E: 0 });

/** One game line of the footer: its pen y and its runs (never empty). */
interface FootLine {
    y: number;
    runs: UiRun[];
}

/** A footer number (digits with their separators); a right-anchored run with letters is a word. */
const FOOT_NUMBER = /^[0-9][0-9,./ ]*$/;
const footRight = (lineRuns: UiRun[], j: number) => (lineRuns[j + 1] ? lineRuns[j + 1]!.x - 1 : j ? 318 : dx(1060));

/**
 * The alloy footer (C2 / C3, KP-12): a hairline plate under the page (sky edge, obsidian body), an amber rule on its top-left, the game's
 * text on it. The first line is Oxanium 28 / 40, 18 dp under the plate's top; a line with a button token is the keycap + Oxanium 22 / 32
 * (the "Button: " word the game prints before the name is dropped). A line that starts in the right half (the technique cost "MP 16")
 * keeps the game's own x, its number right-anchored on the game's right edge.
 */
export function renderBookFooter(foot: UiClaimedPart, runs: UiRun[], used: Set<unknown>, out: UiPart[], stage?: UiStage) {
    const rel = foot.rel, r = clipRect(foot), f = design(rel, PICK_L), m = through(rel, PICK_L);
    const mine = takeIn(runs, { x: -9999, y: r.y, w: 99999, h: r.h }, used).sort((a: { y: number; x: number; }, b: { y: number; x: number; }) => a.y - b.y || a.x - b.x);
    const lines: FootLine[] = [];
    for (const q of mine) { const l = lines.find((e) => Math.abs(e.y - q.y) <= 2); if (l) l.runs.push(q); else lines.push({ y: q.y, runs: [q] }); }
    const many = lines.length > 2, single = lines.length < 2;
    const top = many ? r.y * 3 : r.y * 3 + (single ? 6 : -8), height = many ? r.h * 3 : single ? 110 : 118;
    out.push(plate("footer.plate", "footer", f(-4, top, 1288, height), m, { shape: "band", edge: "var(--c-live)", body: "var(--c-body)", shadow: 0 }));
    out.push(rule("footer.tab", f(-4, top, 180, 4), "#ff6a00", m, "over"));
    // three lines or more (the QUESTS description): Oxanium 22 / 32, spread evenly down the band
    const body = many ? { size: 22, line: 32 } : { size: 28, line: 40 };
    const gap = many ? (height - 8 - body.line) / (lines.length - 1) : 38;
    lines.forEach((l, i) => {
        l.runs.sort((a, b) => a.x - b.x);
        const y0 = many ? top + 4 + i * gap : i === 0 ? top + 18 : top + 56;
        if (l.runs[0]!.x < 160) {
            l.runs.forEach((q, j) => {
                const { badge, txt } = badgeText(q.text), label = txt.replace(/^Button:\s*/i, "");
                const x0 = j ? q.x : dx(214), room = footRight(l.runs, j) - x0;
                if (!badge) {
                    out.push(textPart(j ? `footer.l${i}.${j}` : `footer.l${i}`, "body", label, f(160 + x0 * 3, y0, room * 3, body.line), body.size, body.line, { rel: m, maxDp: Math.max(40, room * 3) }));
                    return;
                }
                out.push({ key: `footer.l${i}.${j}.key`, kind: "icon", part: "hintIcon", layer: "over", rect: f(160 + x0 * 3, y0 + 4, 32, 26), svg: keycapSvg(badge), sx: m.a, sy: m.d });
                out.push(textPart(`footer.l${i}.${j}`, "body", label, f(160 + x0 * 3 + 44, y0, room * 3 - 44, 32), 22, 32, { rel: m, maxDp: Math.max(40, room * 3 - 44) }));
            });
            return;
        }
        l.runs.forEach((q, j) => {
            // a number: right-anchored, 120 dp. A word the game ends at the right divider (the GLOSSARY hints, hintRight 300 = 1060 dp): right-
            // aligned there, growing left as far as the previous run. Any other word: the room up to the next run or the divider, >= 80 dp.
            // (the game right-anchors words too, e.g. that hint: a right-anchored run is a number only when its text is one)
            const isNum = q.right != null && FOOT_NUMBER.test(String(q.text).trim());
            const edge = isNum ? null : q.right ?? (!l.runs[j + 1] && q.x + (q.w ?? 0) >= dx(1060) - 2 ? dx(1060) : null);
            const left = j ? l.runs[j - 1]!.x + (l.runs[j - 1]!.w ?? 0) + 2 : dx(214);
            const x = isNum ? q.right! - N(120) : edge != null ? Math.max(left, edge - N(320)) : q.x;
            const room = isNum ? N(120) : edge != null ? edge - x : Math.max(N(80), (l.runs[j + 1]?.x ?? dx(1060)) - q.x - 1);
            out.push(textPart(`footer.l${i}.${j}`, isNum ? "number" : "body", q.text, f(160 + x * 3, y0, room * 3, body.line), body.size, body.line, { align: isNum || edge != null ? "right" : "left", rel: m, maxDp: Math.round(room * 3) }));
        });
    });
}

/** The M-9 render: the reader's model and anchors, then the kit parts in the old composer's paint order. */
export function renderBook({ parts, runs, stage }: UiScreenContext, read: BookRead, cfg: BookOpts = {}): UiPart[] {
    const out: UiPart[] = [], used = new Set<UiRun>();
    read.arrows.forEach((r) => used.add(r));
    const back = read.backdropPart;
    if (back) {
        out.push(stripes(back.x));
        if (cfg.word) out.push(typeWord("backdrop.type", cfg.word, { x: 12, y: N(390), w: 308, h: N(140) }, ID, 140, null, false, true));
    }
    const focusYs = read.panelReads.map((p) => p.cursor?.y).filter((y): y is number => y != null);
    read.arrows.forEach((r) => {
        const dir = (TRIANGLE as Readonly<Record<string, string | undefined>>)[String(r.text).trim()];
        const onFocus = focusYs.some((y) => Math.abs(r.y - y) <= 2);
        if (dir) out.push(triangle(`arrow.${dir}@${Math.round(r.x)},${Math.round(r.y)}`, r.x + Math.max(6, r.w ?? 7) / 2, r.y + 4.5, dir, ID, onFocus ? "#ffffff" : "var(--c-focus)"));
    });
    if (read.headerPart) {
        read.headerRuns.forEach((r) => used.add(r));
        renderBookHeader(read, out);
    }
    read.panelReads.forEach((panel) => {
        panel.headLines.forEach((r) => used.add(r));
        renderBookPanel(panel, runs, used, out, cfg);
    });
    read.barReads.forEach((bar) => out.push(cardBar(`bar${bar.index}@${Math.round(bar.part.x)},${Math.round(bar.part.y)}`, applyRel({ x: bar.part.x, y: bar.part.y, w: bar.part.w, h: bar.part.h }, bar.part.rel), bar.ratio, "var(--c-hp)", bar.part.rel)));
    if (read.footerPart) renderBookFooter(read.footerPart, runs, used, out, stage);
    restOfRuns(runs, used, ID, out, "book");
    return out;
}
