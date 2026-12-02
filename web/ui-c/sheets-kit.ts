// web/ui-c/sheets-kit.ts -- look C kit renders for the info sheets (C4) and the fight report (M-6). The reader models come from
// read-sheet.ts / read-report.ts; this file only turns them into the base kit parts. No game state, no DOM.
import { applyRel } from "./geometry.js";
import { isCursorToken } from "./icons.js";
import { isNum } from "./kit-number.js";
import { N, ID, textPart, plate, rule, rowPlate, cursor, corners, cardBar, elementChip, ELEMENTS, stripes, tabPlate, tabTitle, typeWord } from "./base.js";
import { moveArt } from "./capture.js";
import { design, inside as insideBox, num, ratio, ORB_SVG } from "./home.js";
import { portraitRingSvg } from "./parts.js";
import { readCards } from "./read-cards.js";
import { restOfRuns } from "./generic.js";
import { SHEET } from "./read-sheet.js";
import type { SheetRead, SheetText, SheetWindowRead, SheetStatRead, SheetTabText, SheetFormRead, SheetFormListRead, SheetPlateRead } from "./read-sheet.js";
import { readReport, REPORT } from "./read-report.js";
import type { ReportCardRead, ReportFormBarRead, ReportBandRead, ReportHighlightRead } from "./read-report.js";
import type { UiClaimedPart, UiPart, UiReportCfg, UiReportContext, UiRect, UiRun, UiScreenContext } from "./types.js";
import type { UiMatrix } from "./types.js";

/** The native rect of a claimed clip before its matrix (the game's draw position + the clip's pixel bounds). */
export const localRect = (p: UiClaimedPart): UiRect => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });

// ------------------------------------------------------------------------------------------------ the M-5 kit render
/** The one placement call of this file: a native rect through the game call's matrix. */
const at = (r: UiRect, rel: UiMatrix) => applyRel(r, rel);
/** The run shape both the reader's text and the game's runs share. */
interface SheetRunLike {
    text: string;
    x: number;
    y: number;
    right?: number | null;
    face?: string | null;
}
const mid = (r: { y: number; }) => r.y + 4.5;
const inside = (r: { x: number; y: number; }, rc: UiRect) => r.x >= rc.x - 1 && r.x < rc.x + rc.w && mid(r) >= rc.y && mid(r) < rc.y + rc.h;
/** A label in a native rect (the run's string and face colour, the game's run taken). */
const labelPart = (key: string, t: SheetRunLike, rect: UiRect, rel: UiMatrix, o: { sizeDp?: number; lineDp?: number; color?: string | null; maxDp?: number; cls?: string; } = {}) =>
    textPart(key, "label", t.text, at(rect, rel), o.sizeDp ?? 24, o.lineDp ?? 36, { color: o.color ?? t.face ?? null, rel, maxDp: o.maxDp ?? 0, ...(o.cls ? { cls: o.cls } : {}) });
/** A number in a fixed-width box, right-anchored where the game ends it. */
const numberPart = (key: string, t: SheetRunLike, right: number, y: number, h: number, rel: UiMatrix, o: { sizeDp?: number; lineDp?: number; color?: string | null; wDp?: number; cls?: string; } = {}) =>
    textPart(key, "number", t.text, at({ x: right - N(o.wDp ?? 90), y, w: N(o.wDp ?? 90), h }, rel), o.sizeDp ?? 22, o.lineDp ?? Math.round(h * 3), { align: "right", color: o.color ?? t.face ?? "var(--c-ink)", rel, maxDp: o.wDp ?? 90, ...(o.cls ? { cls: o.cls } : {}) });
/** One text run in a row of `top` / `h` (native): numbers right-anchored at the game's right edge, the rest a label at the pen x. */
function rowText(key: string, t: SheetRunLike, top: number, h: number, right: number, rel: UiMatrix, ink: string | null, out: UiPart[]) {
    const cls = ink === "var(--c-focus)" ? "uic-on-focus" : undefined;
    if (t.right != null && isNum(t.text)) out.push(numberPart(`${key}.n${Math.round(t.right)}`, t, t.right, top, h, rel, { color: ink ?? t.face ?? "var(--c-ink)", ...(cls ? { cls } : {}) }));
    else out.push(labelPart(`${key}.t${Math.round(t.x)}`, t, { x: t.x, y: top, w: Math.max(8, right - t.x), h }, rel, { color: ink ?? t.face ?? null, maxDp: Math.max(40, (right - t.x) * 3 - 8), ...(cls ? { cls } : {}) }));
}

/** Concept B lined sheet window: rounded white card with clean hairline dividers; ONLY focused/skill rows pop as ribbons. */
function renderWindow(w: SheetWindowRead, key: string, out: UiPart[]) {
    const rel = w.rel, right = w.rect.x + w.rect.w, h = SHEET.rowH;
    out.push(plate(`${key}.plate`, "window", at(w.rect, rel), rel, { shape: "ch" }));
    w.rows.forEach((row, k) => {
        const on = !!row.cursor, skill = w.underEdge === k, x = on ? w.rowX - w.push : w.rowX;
        if (on) {
            out.push({ ...rowPlate(`${key}.row${k}`, at({ x, y: row.top, w: right - x, h }, rel), true, rel, "row"), nb: true, focus: true });
        } else if (skill) {
            out.push({ ...plate(`${key}.row${k}`, "row", at({ x, y: row.top, w: right - x, h }, rel), rel, { shape: "row", edge: "var(--c-focus)", body: null, shadow: 4 }), nb: true });
        } else if (k < w.rows.length - 1) {
            out.push({ ...rule(`${key}.div${k}`, at({ x: w.rect.x + 8, y: row.top + h + 0.5, w: Math.max(4, w.rect.w - 16), h: N(1.5) }, rel), "rgba(13,43,122,.10)", rel), nb: true });
        }
        const tx = row.texts.filter((t) => !t.cursor).reduce((a, t) => Math.min(a, t.x), Infinity);
        if (row.cursor) { const ch = cursor(`${key}.cursor`, row.cursor.text, Math.min(x + 9, tx - 8), row.top + h / 2, rel); if (ch) out.push(ch); }
        for (const t of row.texts) if (!t.cursor) rowText(`${key}.row${k}`, t, row.top, h, right, rel, on || skill ? "var(--c-focus)" : null, out);
    });
}

/** The stat / resistance columns: one chip per number (the game's icon sits on the chip as art), the second column with the element caps. */
function renderStat(read: SheetStatRead, plateKey: string, chipKey: string, out: UiPart[]) {
    out.push(plate(plateKey, "statWin", at(read.rect, read.rel), read.rel, { shape: "rb" }));
    read.columns.forEach((c, ci) => {
        c.values.forEach((v, j) => {
            const top = v.y - 2, rc = { x: c.right - 37, y: top, w: 40, h: 13 };
            for (const d of elementChip(`${chipKey}.c${ci}.${j}`, at(rc, read.rel), c.elements ? ELEMENTS[j] ?? null : null, read.rel)) out.push(d);      // ETS item 9: j is below ELEMENTS.length when `elements` holds
            out.push(numberPart(`${chipKey}.c${ci}.${j}.n`, v, c.right, top + 0.5, 12, read.rel, { sizeDp: 24, lineDp: 36, color: "var(--c-num-gold)", wDp: 70 }));
        });
    });
}

/** The TP plate: slanted right end, "TP" dim, the number gold and big, right-anchored where the game ends it. */
function renderTp(piece: { index: number; read: SheetPlateRead; }, out: UiPart[]) {
    const { rel, rect: r, texts } = piece.read, k = `tp${piece.index}p`;
    out.push(plate(`${k}.plate`, "tpPlate", at(r, rel), rel, { shape: "sr" }));
    const lineN = N(44), top = r.y + (r.h - lineN) / 2;
    for (const t of texts) {
        if (t.right != null && isNum(t.text)) out.push(numberPart(`${k}.n`, t, t.right, top, lineN, rel, { sizeDp: 34, lineDp: 44, color: "var(--c-num-gold)", wDp: 120 }));
        else out.push(labelPart(`${k}.l`, t, { x: t.x, y: top + N(3), w: N(60), h: N(38) }, rel, { sizeDp: 26, lineDp: 38, color: "var(--c-dim-label)" }));
    }
}

/** Concept B C4 tab panel ("Digivolve", "Equip"): royal-navy slanted header with cyan accent (keeps orange strictly for focus!). */
function renderTab(piece: { index: number; read: { rel: UiMatrix; tab: UiRect; body: SheetWindowRead; titles: SheetText[]; }; }, out: UiPart[]) {
    const k = `tp${piece.index}`, rel = piece.read.rel;
    renderWindow(piece.read.body, k, out);
    out.push(tabPlate(`${k}.tab`, at(piece.read.tab, rel), rel, { edge: "var(--c-live)", part: "sheetTab" }));
    piece.read.titles.forEach((t, j) => out.push(tabTitle(`${k}.title${j}`, { text: t.text, x: t.x, y: t.y }, piece.read.tab, rel)));
}

/** The runs of the name / skill tab (the skill number gold, the names in their game face). */
function renderTabTexts(tab: SheetTabText, tag: "name" | "skill", key: string, rel: UiMatrix, out: UiPart[]) {
    for (const t of tab.texts) {
        if (t.cursor) continue;
        const top = tab.rect.y + (tab.rect.h - N(36)) / 2;
        if (tag === "skill" && t.right != null) out.push(numberPart(`${key}.n`, t, t.right, top, N(36), rel, { sizeDp: 24, lineDp: 36, color: "var(--c-num)" }));
        else out.push(labelPart(`${key}.t${Math.round(t.x)}`, t, { x: t.x, y: top, w: tab.rect.x + tab.rect.w - t.x, h: N(36) }, rel, { sizeDp: tag === "name" ? 26 : 22, color: tag === "skill" ? "var(--c-dim-label)" : null, maxDp: Math.round((tab.rect.x + tab.rect.w - t.x) * 3 - 30) }));
    }
}

/** The See Digivolve form sheet: stat window, technique panel with the skill row (orange under-edge), name and skill tabs. */
function renderFormSheet(read: SheetFormRead, index: number, out: UiPart[]) {
    const k = `fs${index}`, rel = read.rel;
    renderStat(read.stat, `${k}.stats`, `${k}.st`, out);
    renderWindow(read.tech, `${k}.tech`, out);
    out.push(plate(`${k}.name`, "nameTab", at(read.nameTab.rect, rel), rel, { shape: "sr" }));
    out.push(plate(`${k}.skill`, "skillTab", at(read.skillTab.rect, rel), rel, { shape: "sl" }));
    renderTabTexts(read.nameTab, "name", `${k}.name`, rel, out);
    renderTabTexts(read.skillTab, "skill", `${k}.skill`, rel, out);
}

/** The See Digivolve forms list (bleeds right) and the current-form choice plate left of it. */
function renderFormList(read: SheetFormListRead, index: number, out: UiPart[]) {
    const k = `fl${index}`;
    renderWindow(read.list, `${k}.list`, out);
    renderWindow(read.choice, `${k}.choice`, out);
}

/**
 * Concept B C4 Open Editorial Status Sheet: box-free cyberspace layout matching the approved Bandai North Star —
 * giant concentric double electric-cyan/white hero ring framing Kotemon's crisp scaled PS1 pixel sprite, compact top-left
 * 01 · EXP · TP pill, huge italic KOTEMON + LV scale contrast, emerald HP & cyan MP bars, 6 stat icons with horizontal
 * deep-navy progress bars, unified floating white 7-element pill, and unboxed slanted action ribbons over Digivolve/Equip cards.
 */
export function composeOpenStatusSheet(ctx: UiScreenContext, read: SheetRead): UiPart[] | null {
    const cardsModel = readCards({ parts: ctx.parts, runs: ctx.runs });
    const card = cardsModel.cards[0];
    const statPiece = read.pieces.find((p) => p.kind === "statWin");
    const headerPiece = read.pieces.find((p) => p.kind === "headerWin");
    const tabPieces = read.pieces.filter((p) => p.kind === "tabPanel");
    const hasSubSheet = read.pieces.some((p) => p.kind === "formSheet" || p.kind === "formList" || p.kind === "slotWin");
    if (!card || card.empty || !statPiece || statPiece.kind !== "statWin" || !headerPiece || headerPiece.kind !== "headerWin" || !tabPieces.length || hasSubSheet) {
        return null;
    }

    const out: UiPart[] = [];
    const used = new Set<UiRun>(read.usedRuns);
    // Mark all card runs consumed so restOfRuns never duplicates them
    ctx.runs.filter((q) => q.x < 120 && q.y >= card.y - 2 && q.y < card.y + 46).forEach((q) => used.add(q));

    const f = design(ID, { k: 1, E: 0 }), g = insideBox(f);
    const stageW = ctx.stage ? ctx.stage.x1 - ctx.stage.x0 : 426;
    const wide = stageW >= 380;

    // 1. Animated Digimon cyberspace backdrop + editorial STATUS watermarks (top-left & bottom-left)
    const back = ctx.parts.find((p) => p.part === "backdrop");
    out.push(back ? stripes(back.x) : { key: "wash", kind: "wash", part: "wash", layer: "under", full: true });
    out.push(typeWord("status.wmTop", "STATUS", f(wide ? 120 : 168, 6, 720, 175), ID, 175, null, false, true));
    out.push(typeWord("status.wmBot", "STATUS", f(wide ? 36 : 168, 578, 560, 132), ID, 132, null, false, true));

    // 2. Compact floating white top-left capsule pill: 01 · EXP · TP
    const pillX = wide ? 84 : 168, pillY = 30, pillW = wide ? 358 : 276, pillH = 54;
    out.push({ ...plate("status.pill", "expPlate", f(pillX, pillY, pillW, pillH), ID, { shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
    out.push({ ...plate("status.slotChip", "pageChip", f(pillX + 14, pillY + 10, 44, 34), ID, { shape: "pill", edge: "var(--c-live)", body: "#eaf6ff", shadow: 0, layer: "over" }), nb: true });
    out.push(textPart("status.slotNum", "label", `0${card.slot + 1}`, f(pillX + 14, pillY + 10, 44, 34), 19, 34, { align: "center", color: "var(--c-ink)", spacing: 0.4, cls: "uic-plain" }));
    if (read.exp.label || read.exp.number) {
        out.push(textPart("status.expLbl", "label", read.exp.label || "EXP", f(pillX + 70, pillY + 14, 46, 26), 15, 26, { color: "var(--c-dim-label)", spacing: 1.6, cls: "uic-plain" }));
        out.push(textPart("status.expNum", "number", read.exp.number || "0", f(pillX + 112, pillY + 10, 88, 34), 24, 34, { align: "right", color: "var(--c-gold)", maxDp: 88 }));
    }
    if (read.tp && (read.tp.label || read.tp.number)) {
        const tpX = pillX + (wide ? 216 : 180);
        out.push(textPart("status.tpLbl", "label", read.tp.label || "TP", f(tpX, pillY + 14, 34, 26), 15, 26, { color: "var(--c-dim-label)", spacing: 1.6, cls: "uic-plain" }));
        out.push(textPart("status.tpNum", "number", read.tp.number || "0", f(tpX + 32, pillY + 10, wide ? 86 : 52, 34), 24, 34, { align: "right", color: "var(--c-ink)", maxDp: wide ? 86 : 52 }));
    }

    // 3. Giant concentric double electric-cyan & white Hero Ring framing Kotemon's crisp scaled PS1 pixel sprite
    const ringX = 166, ringY = 176, ringSize = 278;
    out.push({ key: "status.heroRing", kind: "icon", part: "portrait", layer: "under", rect: f(ringX, ringY, ringSize, ringSize), svg: portraitRingSvg(false, true), nb: true, sx: 1, sy: 1 });
    if (card.portrait) {
        const pr = card.portrait;
        const scale = 2.0;
        const cxN = (ringX + ringSize / 2 - 160) / 3;
        const cyN = (ringY + ringSize / 2) / 3;
        const dstX = cxN - (pr.w * scale) / 2 + 12;
        const dstY = cyN - (pr.h * scale) / 2 + 4;
        moveArt({ x: pr.x - 4, y: pr.y - 4, w: pr.w + 8, h: pr.h + 8 }, { x: dstX, y: dstY }, scale);
    }

    // 4. Open box-free Center Editorial Column directly over cyberspace (KOTEMON, huge LV, HP/MP bars, 6 stats + bars, 7-element pill)
    const colX = 472, colW = 340;
    if (card.runs.name) {
        out.push(textPart("status.name", "label", card.runs.name.toUpperCase(), f(colX, 102, colW, 48), 40, 48, { color: "var(--c-ink)", spacing: 1.2, maxDp: colW }));
    }
    if (card.runs.lvLabel) {
        out.push(textPart("status.lvLbl", "label", card.runs.lvLabel, f(colX, 174, 46, 36), 28, 36, { color: "var(--c-lv)", spacing: 0.6 }));
    }
    if (card.runs.lv) {
        out.push(textPart("status.lvNum", "label", card.runs.lv, f(colX + 52, 146, 130, 70), 64, 70, { color: "var(--c-ink)", spacing: 0.5 }));
    }
    const hpR = ratio(num(card.runs.hp[0]), num(card.runs.hp[1]));
    const mpR = ratio(num(card.runs.mp[0]), num(card.runs.mp[1]));
    if (card.runs.hpLabel) out.push(textPart("status.hpLbl", "label", card.runs.hpLabel, f(colX, 224, 48, 28), 20, 28, { color: "var(--c-ink)", spacing: 1.4 }));
    if (card.runs.hp[0] !== null && card.runs.hp[1] !== null) {
        out.push(textPart("status.hpNum", "number", `${card.runs.hp[0]}/${card.runs.hp[1]}`, f(colX + 90, 218, colW - 90, 34), 30, 34, { align: "right", color: "var(--c-num)", maxDp: colW - 90 }));
    }
    if (hpR !== null) out.push(cardBar("status.hpBar", f(colX, 256, colW, 11), hpR, "var(--c-hp)", ID, 0));

    if (card.runs.mpLabel) out.push(textPart("status.mpLbl", "label", card.runs.mpLabel, f(colX, 276, 48, 28), 20, 28, { color: "var(--c-ink)", spacing: 1.4 }));
    if (card.runs.mp[0] !== null && card.runs.mp[1] !== null) {
        out.push(textPart("status.mpNum", "number", `${card.runs.mp[0]}/${card.runs.mp[1]}`, f(colX + 90, 270, colW - 90, 34), 30, 34, { align: "right", color: "var(--c-num)", maxDp: colW - 90 }));
    }
    if (mpR !== null) out.push(cardBar("status.mpBar", f(colX, 308, colW, 11), mpR, "var(--c-mpbar)", ID, 0));

    // 6 Stats: crisp moved PS1 stat icons + horizontal deep-navy progress bars + bold tabular numbers
    const statCol = statPiece.read.columns[0];
    if (statCol) {
        const vals = statCol.values.map((v) => num(v.text) ?? 0);
        const maxRef = Math.max(100, ...vals) * 1.15;
        statCol.values.forEach((v, j) => {
            const sy = 340 + j * 35;
            const srcIcon = { x: statCol.right - 39, y: v.y - 3, w: 18, h: 15 };
            moveArt(srcIcon, { x: (colX - 160) / 3, y: (sy - 1) / 3 }, 0.85);
            const r = Math.min(1, Math.max(0.08, (vals[j] ?? 0) / maxRef));
            out.push(cardBar(`status.st${j}.bar`, f(colX + 42, sy + 9, colW - 122, 9), r, "var(--c-stat)", ID, 0));
            out.push(textPart(`status.st${j}.num`, "number", v.text, f(colX + colW - 74, sy - 2, 74, 30), 24, 30, { align: "right", color: "var(--c-ink)", maxDp: 74 }));
        });
    }

    // Unified Floating White 7-Element Capsule Pill directly under stats
    const elCol = statPiece.read.columns[1];
    if (elCol && elCol.values.length) {
        const pillElX = colX - 10, pillElY = 564, pillElW = colW + 24, pillElH = 88;
        out.push({ ...plate("status.elPill", "statWin", f(pillElX, pillElY, pillElW, pillElH), ID, { shape: "card", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
        const count = elCol.values.length;
        const step = (pillElW - 24) / Math.max(1, count);
        elCol.values.forEach((v, j) => {
            const ex = pillElX + 12 + j * step + (step - 32) / 2;
            if (elCol.elements && ELEMENTS[j]) {
                for (const d of elementChip(`status.el${j}.ring`, f(ex - 1, pillElY + 10, 34, 34), ELEMENTS[j]!, ID)) out.push(d);
            }
            const srcIcon = { x: elCol.right - 39, y: v.y - 3, w: 18, h: 15 };
            moveArt(srcIcon, { x: (ex + 3 - 160) / 3, y: (pillElY + 14) / 3 }, 0.72);
            out.push(textPart(`status.el${j}.num`, "number", v.text, f(ex - 8, pillElY + 50, 48, 28), 19, 28, { align: "center", color: "var(--c-ink)", maxDp: 48 }));
        });
    }

    // 5. Right Side: Unboxed floating slanted action ribbons (See Digivolve / See Equipment) + rounded Digivolve & Equip cards
    const rx = wide ? 856 : 828;
    const rw = wide ? 378 : 276;
    headerPiece.read.rows.forEach((row, k) => {
        const on = !!row.cursor;
        const ry = 48 + k * 56;
        const label = row.texts.filter((t) => !t.cursor).map((t) => t.text).join(" ").trim();
        if (on) {
            out.push({ ...plate(`hw0.row${k}`, "row", f(rx - 14, ry - 4, rw + 14, 48), ID, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }), nb: true, focus: true });
            out.push({ key: `hw0.orb`, kind: "icon", part: "orb", layer: "over", rect: f(rx - 48, ry + 5, 30, 30), svg: ORB_SVG, sx: 1, sy: 1 });
            if (label) out.push(textPart(`hw0.row${k}.t`, "label", label, g(rx + 18, ry - 4, rw - 34, 48), 26, 48, { color: "var(--c-gold)", spacing: 0.6, maxDp: rw - 34, cls: "uic-on-focus" }));
        } else {
            out.push({ ...plate(`hw0.row${k}`, "row", f(rx, ry, rw, 42), ID, { shape: "ribbon", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
            if (label) out.push(textPart(`hw0.row${k}.t`, "label", label, g(rx + 28, ry, rw - 44, 42), 22, 42, { color: "var(--c-ink)", spacing: 0.5, maxDp: rw - 44 }));
        }
    });

    // Digivolve & Equip summary cards cleanly stacked top-to-bottom below the action ribbons
    const sortedTabs = [...tabPieces].sort((a, b) => (a.kind === "tabPanel" && b.kind === "tabPanel" ? a.read.tab.y - b.read.tab.y : 0));
    let curY = 194;
    sortedTabs.forEach((piece, idx) => {
        if (piece.kind !== "tabPanel") return;
        const t = piece.read;
        const rowCount = Math.max(2, t.body.rows.length);
        const rowPitch = rowCount > 4 ? 38 : 42;
        const cardH = 34 + rowCount * rowPitch + 12;
        const k = `tp${piece.index}`;
        out.push({ ...plate(`${k}.plate`, "window", f(rx, curY, rw, cardH), ID, { shape: "card", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
        out.push({ ...tabPlate(`${k}.tab`, f(rx - 10, curY - 16, Math.min(220, rw), 38), ID, { edge: "var(--c-live)", part: "sheetTab" }), nb: true });
        t.titles.forEach((ttl, j) => {
            out.push(textPart(`${k}.title${j}`, "label", ttl.text, f(rx + 18, curY - 16, 180, 38), 22, 38, { color: "var(--c-focus-ink)", spacing: 0.6, cls: "uic-on-focus" }));
        });
        t.body.rows.forEach((row, rk) => {
            const ry = curY + 32 + rk * rowPitch;
            const nonCursor = row.texts.filter((x) => !x.cursor);
            if (rk < rowCount - 1) {
                out.push({ ...rule(`${k}.div${rk}`, f(rx + 20, ry + rowPitch - 3, rw - 40, 1.5), "rgba(13,43,122,.10)", ID), nb: true });
            }
            const leftTexts = nonCursor.filter((x) => x.right == null);
            const rightTexts = nonCursor.filter((x) => x.right != null);
            if (leftTexts.length) {
                const str = leftTexts.map((x) => x.text).join("  ");
                out.push(textPart(`${k}.r${rk}.l`, "label", str, f(rx + 24, ry, rw - (rightTexts.length ? 120 : 48), rowPitch - 4), 21, rowPitch - 4, { color: "var(--c-ink)", spacing: 0.4, maxDp: rw - (rightTexts.length ? 120 : 48) }));
            }
            if (rightTexts.length) {
                const str = rightTexts.map((x) => x.text).join(" ");
                out.push(textPart(`${k}.r${rk}.n`, "number", str, f(rx + rw - 110, ry, 86, rowPitch - 4), 21, rowPitch - 4, { align: "right", color: "var(--c-ink)", maxDp: 86 }));
            }
        });
        curY += cardH + (idx === 0 ? 34 : 24);
    });

    restOfRuns(ctx.runs, used, ID, out, "status");
    return out;
}

/**
 * The status sheet family (status, See Digivolve, See Equipment, the equipment item grid): the reader's M-5 model and pieces rendered
 * with the base parts. The TP plate is absent from the model when the footer overlaps it (read-sheet owns that rule).
 */
export function composeSheetKit(read: SheetRead): UiPart[] {
    const out: UiPart[] = [];
    for (const piece of read.pieces) {
        switch (piece.kind) {
            case "expPlate": renderExpPlate(piece.read.part, piece.index, piece.read.runs, new Set(), out); break;
            case "tpPlate": renderTp(piece, out); break;
            case "statWin": renderStat(piece.read, `sw${piece.index}.plate`, `sw${piece.index}`, out); break;
            case "tabPanel": renderTab(piece, out); break;
            case "headerWin": renderWindow(piece.read, `hw${piece.index}`, out); break;
            case "slotWin": renderWindow(piece.read, `sl${piece.index}`, out); break;
            case "formList": renderFormList(piece.read, piece.index, out); break;
            case "formSheet": renderFormSheet(piece.read, piece.index, out); break;
            default: break;
        }
    }
    return out;
}

/** The obsidian EXP plate body (C4): alloy body, gold edge, slanted right end; the number gold, its label dim. */
function renderExpense(key: string, rel: UiMatrix, r: UiRect, runs: UiRun[], out: UiPart[], edge = "var(--c-focus-edge)") {
    out.push(plate(`${key}.plate`, "expPlate", applyRel(r, rel), rel, { shape: "sr", edge, body: "var(--c-body)" }));
    const lineN = N(40), top = r.y + (r.h - lineN) / 2;
    for (const m of runs) {
        if (m.right != null && isNum(m.text)) out.push(numberPart(`${key}.n`, m, m.right, top, lineN, rel, { sizeDp: 30, lineDp: 40, color: "var(--c-num-gold)", wDp: 200 }));
        else out.push(labelPart(`${key}.l${Math.round(m.x)}`, m, { x: m.x, y: top + N(4), w: N(80), h: N(32) }, rel, { sizeDp: 22, lineDp: 32, color: "var(--c-dim-label)" }));
    }
}

/** The status sheet's EXP plate (C4): the claimed clip's runs, taken from the scope's set (story 5.3 keeps this caller). */
export function renderExpPlate(p: UiClaimedPart, i: number, runs: UiRun[], used: Set<UiRun>, out: UiPart[], o: { edge?: string; } = {}) {
    const r = localRect(p);
    const mine = runs.filter((q) => !used.has(q) && q.x >= r.x - 1 && q.x < r.x + r.w && q.y + 4.5 >= r.y && q.y + 4.5 < r.y + r.h);
    mine.forEach((m) => used.add(m));
    renderExpense(`exp${i}`, p.rel, r, mine, out, o.edge ?? "var(--c-focus-edge)");
}

// ------------------------------------------------------------------------------------------------ fight report
const LIVE = "var(--c-live)";

/** One partner group: card plate, portrait frame, name tab, LV tab (focus edge, the LV word violet over a gold number), EXP gold. */
function renderReportCard(card: ReportCardRead, out: UiPart[]) {
    const rel = card.rel, b = card.rect, R = REPORT, k = `rc${card.index}`, name = card.nameRect, lv = card.lvRect;
    out.push(plate(`${k}.plate`, "card", applyRel(b, rel), rel, { shape: "sr", edge: LIVE }));
    out.push(plate(`${k}.portrait`, "portrait", applyRel(card.portraitFrame, rel), rel, { shape: "ch", edge: LIVE, shadow: 0 }));
    out.push(plate(`${k}.name`, "cardName", applyRel(name, rel), rel, { shape: "row", underEdge: "e1", edge: LIVE, body: "var(--c-name-body)", shadow: 4 }));
    out.push(plate(`${k}.lvtab`, "cardLv", applyRel(lv, rel), rel, { shape: "tab", edge: "var(--c-focus-edge)", layer: "under", shadow: 0 }));
    for (const m of card.runs) {
        if (isCursorToken(m.text)) continue;
        if (inside(m, name)) out.push(labelPart(`${k}.nm`, m, { x: m.x, y: name.y + (name.h - N(36)) / 2, w: name.x + name.w - m.x, h: N(36) }, rel, { sizeDp: 24, maxDp: Math.round((name.x + name.w - m.x) * 3), cls: "uic-on-focus" }));
        else if (inside(m, lv)) {
            if (m.right != null) out.push(numberPart(`${k}.lv.n`, m, m.right, lv.y, lv.h, rel, { sizeDp: 22, lineDp: 36, color: "var(--c-num-gold)", wDp: 60, cls: "uic-on-focus" }));
            else out.push(labelPart(`${k}.lv.t`, m, { x: m.x, y: lv.y, w: N(40), h: lv.h }, rel, { sizeDp: 18, lineDp: 36, color: "var(--c-lv)", cls: "uic-on-focus" }));
        } else if (m.right != null && isNum(m.text)) out.push(numberPart(`${k}.n${Math.round(m.right)}`, m, m.right, m.y - 1.5, 12, rel, { sizeDp: 26, lineDp: 36, color: "var(--c-num-gold)" }));
        else out.push(labelPart(`${k}.t${Math.round(m.x)}.${Math.round(m.y)}`, m, { x: m.x, y: m.y - 1.5, w: N(80), h: 12 }, rel, { sizeDp: 20, lineDp: 36, color: "var(--c-dim-label)" }));
    }
}

/** A form bar: slanted plate on the live rail, the form name, the form level gold right-anchored behind a divider. */
function renderReportFormBar(bar: ReportFormBarRead, out: UiPart[]) {
    const rel = bar.rel, b = bar.rect, R = REPORT, k = `fb${bar.index}`;
    out.push(plate(`${k}.plate`, "formBar", applyRel(b, rel), rel, { shape: "sr", edge: LIVE, shadow: 4 }));
    out.push(rule(`${k}.div`, applyRel({ x: b.x + R.barLv, y: b.y + 1, w: 1, h: R.barH - 2 }, rel), LIVE, rel));
    for (const m of bar.runs) rowText(k, m, b.y + 1, R.barH - 2, b.x + R.barLv, rel, m.right != null ? "var(--c-num-gold)" : null, out);
}

/** The report highlight (the partner the page is about): focus corners round the portrait piece, a gold line under the name tab. */
function renderReportHl(hl: ReportHighlightRead, out: UiPart[], pulse: ((row: number) => string) | null) {
    const p = hl.part;
    out.push(corners(`hl${hl.index}`, applyRel({ x: p.x + hl.big.x, y: p.y + hl.big.y, w: hl.big.w, h: hl.big.h }, hl.rel), pulse && hl.row != null ? pulse(hl.row) : "var(--c-focus)", hl.rel));
    out.push(rule(`hl${hl.index}.name`, applyRel({ x: p.x + REPORT.nameX, y: p.y + REPORT.nameH - 1, w: REPORT.nameW, h: 1 }, hl.rel), "var(--c-focus)", hl.rel, "over"));
}

/** The message band: a chamfered window on the live rail, the game's lines in body text. */
function renderReportBand(band: ReportBandRead, out: UiPart[]) {
    const rel = band.rel, b = band.rect, k = `mb${band.index}`;
    out.push(plate(`${k}.plate`, "msgBand", applyRel(b, rel), rel, { shape: "ch", edge: LIVE }));
    for (const m of band.runs.filter((r) => !isCursorToken(r.text)).sort((a, c) => a.y - c.y)) {
        out.push(textPart(`${k}.t${Math.round(m.y)}`, "body", m.text, applyRel({ x: m.x, y: m.y + 4.5 - N(36) / 2, w: b.x + b.w - m.x - 4, h: N(36) }, rel), 26, 36, { rel, maxDp: Math.round((b.x + b.w - m.x - 4) * 3) }));
    }
}

export function renderReport(ctx: UiReportContext, cfg: UiReportCfg = {}): UiPart[] {
    const read = readReport(ctx), out: UiPart[] = [];
    for (const piece of read.pieces) {
        switch (piece.kind) {
            case "backdrop": out.push(stripes(piece.part.x)); break;
            case "exp": renderExpense(`exp${piece.index}`, piece.rel, piece.rect, piece.runs, out); break;
            case "card": renderReportCard(piece, out); break;
            case "formBar": renderReportFormBar(piece, out); break;
            case "band": renderReportBand(piece, out); break;
            default: break;
        }
    }
    for (const hl of read.highlights) renderReportHl(hl, out, cfg.pulse ?? null);
    restOfRuns(ctx.runs, new Set(read.usedRuns), ID, out, "rp");
    return out;
}
