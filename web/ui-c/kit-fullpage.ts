// web/ui-c/kit-fullpage.ts -- look C kit render for M-8's remaining pages: the memory card (SAVE / LOAD and their confirms), the
// registration wizard pages (step header, pack window, confirm boxes, the Digimon Online window), the pause MAP place window, the
// language page and the END card. The reader (read-page.ts) hands the claimed anchors and the strings; this module places the shared
// parts from them. Pure: model and runs in, part descriptors out. No game state.
import { applyRel } from "./geometry.js";
import { N, ID, textPart, plate, rule, corners, cursor, stripes, tokenLine, TAB, tabPlate, tabTitle, FAMILY_C, cWindow, moreArrow } from "./base.js";
import { restOfRuns } from "./generic.js";
import { renderBookRows } from "./kit-book.js";
import { slotPart } from "./kit-name.js";
import { NAME_GEOM, panelFrame, lineArt, runSegments } from "./read-page.js";
import { runIn, takeIn } from "./read-window.js";
import { isCursorToken } from "./icons.js";
import type { MemcardRead, MapPageRead as MapRead, NetPageRead, LanguageRead, EndRead } from "./read-page.js";
import type { UiClaimedPart, UiMatrix, UiPart, UiRect, UiRun, UiScreenContext } from "./types.js";

/** The native rect of a part's pixels (draw position + the clip's bounds), before its matrix. */
const nat = (p: UiClaimedPart) => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });
const rel = (p: UiClaimedPart): UiMatrix => p.rel ?? ID;
const R = (r: UiRect, p: UiClaimedPart) => applyRel(r, rel(p));
const of = (parts: UiClaimedPart[], n: string) => parts.filter((p) => p.part === n);

/** The C7 title plate (a family C window 63 dp tall) and its title run, 36 dp in, in the game's face colour (green when the game tints it). */
export function renderTitle(p: UiClaimedPart, i: string | number, runs: UiRun[], used: Set<unknown>, out: UiPart[], hdrH: number, hdrTextIn: number, hdrDp: number, hdrLineDp: number) {
    const n = nat(p), r = { x: n.x, y: n.y, w: n.w, h: hdrH };
    out.push(cWindow(`hdr${i}`, R(r, p), rel(p), { part: "header" }));
    for (const m of takeIn(runs, n, used)) {
        const x = Math.max(m.x, n.x + hdrTextIn), h = N(hdrLineDp);
        out.push(textPart(`hdr${i}.t`, "label", m.text, R({ x, y: m.y + 4.5 - h / 2, w: n.x + n.w - x - 4, h }, p), hdrDp, hdrLineDp,
            { rel: rel(p), color: m.clut ? "var(--c-c-title)" : null, maxDp: Math.round((n.x + n.w - x - 4) * 3) }));
    }
}

/**
 * The wizard's step header (stnmet 12 / 13 / 14 = step 1 / 2 / 3): three C7 keys with the game's own digits, the current step in the
 * focus colour, a short rule between them. Positions are the clip's own pieces (its 96 x 28 piece holds the three: pitch 28, 16 wide).
 * Returns the chips: the caller adds them AFTER the title plate (plates stack in the order they are pushed).
 */
export function renderSteps(p: UiClaimedPart, i: number, parts: UiClaimedPart[], runs: UiRun[], used: Set<unknown>, out: UiPart[], geo: { hdrH: number; hdrTextIn: number; hdrDp: number; hdrLineDp: number }) {
    const step = (p.base ?? Number(p.id)) - 12, big = (p.layers ?? []).find((l) => l.w === 96 && l.h === 28), chips: UiPart[] = [];
    if (!big) return chips;
    const ox = p.x + big.x, oy = p.y + big.y, rl = rel(p);
    for (let k = 0; k < 3; k++) {
        const r = { x: ox + 24 + 28 * k, y: oy + 7.5, w: 16, h: 16 };
        const ch = takeIn(runs, r, used)[0]?.text ?? "";
        slotPart(`steps${i}.${k}`, R(r, p), ch, k === step, rl, chips);
        if (k < 2) chips.push(rule(`steps${i}.link${k}`, R({ x: r.x + r.w, y: r.y + r.h / 2 - N(2), w: 12, h: N(4) }, p), FAMILY_C.keyEdge, rl));
    }
    // the pack list and the confirm page have no title clip of their own: the step clip's left pieces ARE the title band (x 0..176, then
    // under the chips), so the C title plate sits on them (the name keyboard has its own, namedt 29)
    if (!parts.some((q) => q.part === "nameHdr")) renderTitle({ ...p, bx: 0, by: 0, w: 272, h: 21 }, `w${i}`, runs, used, out, geo.hdrH, geo.hdrTextIn, geo.hdrDp, geo.hdrLineDp);
    return chips;
}

/** The starter pack list (stnmet 7): the C window on the clip's frame columns, its rules from the clip's thin pieces, the A / B / C tabs
 *  (the chosen one = the game's marker clip 50, orange). The partner pedestals and the partners stay pictures. */
export function renderPackWin(p: UiClaimedPart, i: number, parts: UiClaimedPart[], runs: UiRun[], used: Set<unknown>, out: UiPart[]) {
    const b = panelFrame(p), body = { x: p.x + b.x, y: p.y + b.y, w: b.w, h: b.h }, rl = rel(p);
    out.push(cWindow(`pk${i}.win`, R(body, p), rl, { part: "window" }));
    for (const l of lineArt(p, [[48, 32]]).rows.filter((q) => q.x >= b.x + 4 && q.y >= b.y + 4 && q.y + q.h <= b.y + b.h - 2))
        out.push(rule(`pk${i}.rule${l.y}`, R({ x: p.x + l.x, y: p.y + l.y + l.h - N(4), w: l.w, h: N(4) }, p), "var(--c-under)", rl));
    const sel = of(parts, "packSel")[0];
    (p.layers ?? []).filter((l) => l.x === 0 && l.w === 28 && l.h === 20).sort((a, c) => a.y - c.y).forEach((l, k) => {
        const r = { x: p.x + l.x, y: p.y + l.y, w: l.w, h: l.h };
        const on = !!sel && Math.abs(sel.x - r.x) < 3 && Math.abs(sel.y - r.y) < 3;
        slotPart(`pk${i}.tab${k}`, R(r, p), takeIn(runs, r, used)[0]?.text ?? "", on, rl, out);
    });
}

/** The confirm page's name window (stnmet 2 + its portrait frame 6) and pack window (9). */
export function renderConfirmBoxes(parts: UiClaimedPart[], out: UiPart[]) {
    of(parts, "cfPortrait").forEach((p, i) => out.push(plate(`cf${i}.portrait`, "portrait", R({ x: p.x, y: p.y, w: 36, h: 36 }, p), rel(p), { shape: "key", underEdge: "all", edge: FAMILY_C.edge, body: FAMILY_C.body, shadow: 0 })));
    of(parts, "cfName").forEach((p, i) => out.push(cWindow(`cfn${i}`, R({ x: p.x + 36, y: p.y + 15, w: 176, h: 21 }, p), rel(p), { shape: "frame" })));
    of(parts, "cfPack").forEach((p, i) => {
        const r = { x: p.x, y: p.y, w: 212, h: 62 };
        out.push(cWindow(`cfp${i}`, R(r, p), rel(p), { shape: "frame" }));
        out.push(rule(`cfp${i}.rule`, R({ x: p.x + 7, y: p.y + 21, w: 198, h: N(4) }, p), "var(--c-under)", rel(p)));
    });
}

/**
 * SAVE / LOAD: the stripes, the panel (family A window on the clip's frame), the title in a C tab ("SAVE" / "LOAD"), the big word
 * ("SAVING"), the dividers from the panel's line art (the prompt divider with the orange lead), the prompt lines (badges + text, pieces at
 * the game's x), the slot box rows (KP-9 confirm rows), the slot info line art with its pictures, the info texts (units orange).
 */
export function renderMemcard({ parts, runs }: UiScreenContext, read: MemcardRead): UiPart[] {
    const out: UiPart[] = [], used = new Set<unknown>();
    const back = of(parts, "backdrop")[0];
    if (back) out.push(stripes(back.x));
    // the pipe behind the panel: a C column (edge + body), composed before the panel so the panel covers it
    of(parts, "mcPipe").forEach((p, i) => out.push(plate(`mc${i}.pipe`, "pipe", R(nat(p), p), rel(p), { shape: "frame", shadow: 0 })));
    of(parts, "mcPanel").forEach((p, i) => {
        const b = panelFrame(p), body = { x: p.x + b.x, y: p.y + b.y, w: b.w, h: b.h }, rl = rel(p);
        out.push(plate(`mc${i}.panel`, "window", R(body, p), rl, { shape: "ch" }));
        // the title tab: the run in the top strip, right half
        const title = runs.find((m) => !used.has(m) && m.y < body.y + 16 && m.x > body.x + body.w / 2);
        let tab: UiRect | null = null;
        if (title) {
            used.add(title);
            const x = title.x - TAB.inset;
            tab = { x, y: title.y + 4.5 - TAB.h / 2, w: Math.min(TAB.w, body.x + body.w - 6 - x), h: TAB.h };
            out.push(tabPlate(`mc${i}.tab`, R(tab, p), rl, { part: "windowTitle", edge: "var(--c-focus)" }));
            out.push(tabTitle(`mc${i}.tabtext`, title, tab, rl));
        }
        const art = lineArt(p);
        const inside = (l: UiRect) => l.y >= b.y + 4 && l.y + l.h <= b.y + b.h - 4 && l.x >= b.x + 4;
        const rows = art.rows.filter(inside).filter((l) => !tab || !(p.y + l.y >= tab.y - 2 && p.y + l.y <= tab.y + tab.h + 3));
        // the prompt divider = the widest rule in the lower half; it gets the orange lead (C9 band language)
        const lower = rows.filter((l) => l.y > b.y + b.h / 2).sort((a, c) => a.y - c.y)[0];
        rows.forEach((l, k) => {
            out.push(rule(`mc${i}.rule${k}`, R({ x: p.x + l.x, y: p.y + l.y, w: l.w, h: N(4) }, p), "var(--c-under)", rl));
            if (l === lower) out.push(rule(`mc${i}.lead`, R({ x: p.x + l.x, y: p.y + l.y, w: Math.min(l.w, N(206)), h: N(4) }, p), "var(--c-focus)", rl));
        });
        const promptTop = lower ? p.y + lower.y : body.y + body.h;
        // the big word ("SAVING" / "LOADING"): a run in the upper half, left
        for (const m of runs) {
            if (used.has(m) || m.y >= promptTop || m.y > body.y + 30 || m.x > body.x + body.w / 2 || m.kind !== 1 || /^-+$/.test(m.text)) continue;
            used.add(m);
            const h = N(44);
            out.push(textPart(`mc${i}.word`, "label", m.text, R({ x: m.x, y: m.y + 4.5 - h / 2, w: 150, h }, p), 32, 44, { rel: rl, maxDp: 450 }));
        }
        // the prompt lines under the divider: each run cut at its wide gaps, each piece at the game's x (badge + text)
        const slots = of(parts, "mcSlots").map(nat);
        for (const m of runs) {
            if (used.has(m) || m.y < promptTop || m.y > body.y + body.h || slots.some((s) => runIn(m, s))) continue;
            used.add(m);
            const segs = runSegments(m);
            segs.forEach((s, k) => {
                const end = segs[k + 1]?.x ?? (slots.find((q) => q.y <= m.y + 9 && q.y + q.h >= m.y)?.x ?? body.x + body.w);
                tokenLine(`mc${i}.p${Math.round(m.y)}.${k}`, s.text, s.x, m.y + 4.5 - N(36) / 2, rl, out, { w: Math.max(20, end - s.x - 4) });
            });
        }
    });
    // the slot box rows: the kit's KP-9 confirm rows (the focused slot's word is the highlighted one)
    of(parts, "mcSlots").forEach((p, i) => renderBookRows(p, `s${i}`, runs, used, out, { confirm: true }));
    of(parts, "mcInfo").forEach((p, i) => {
        const art = lineArt(p, [[48, 32]]), rl = rel(p);
        art.rows.forEach((l, k) => out.push(rule(`info${i}.r${k}`, R({ x: p.x + l.x, y: p.y + l.y, w: l.w, h: N(4) }, p), "var(--c-under)", rl)));
        art.cols.forEach((l, k) => out.push(rule(`info${i}.c${k}`, R({ x: p.x + l.x, y: p.y + l.y, w: N(4), h: l.h }, p), "var(--c-under)", rl)));
        art.boxes.forEach((l, k) => out.push(plate(`info${i}.b${k}`, "infoBox", R({ x: p.x + l.x, y: p.y + l.y, w: l.w, h: l.h }, p), rl, { shape: "frame", edge: "var(--c-under)", shadow: 0 })));
    });
    // the info texts: the units the game draws small (BIT, LV) in orange, the rest by the generic roles
    restOfRuns(runs, used, ID, out, "mc", (r) => (r.kind === 3 && r.right == null && /^[A-Z]+$/.test(r.text) ? { color: "var(--c-focus)" } : {}));
    return out;
}

/** The Digimon Online message window: a family C window on the clip's body pieces (the circuit wires stay pictures), the text Plus Jakarta Sans 30.
 *  Also the wizard's other pages (step header, pack list, confirm boxes), which are all drawn inside this one scope. */
export function renderNet({ parts, runs }: UiScreenContext, _read: NetPageRead): UiPart[] {
    const out: UiPart[] = [], used = new Set<unknown>();
    const back = of(parts, "backdrop")[0];
    if (back) out.push(stripes(back.x, "backdrop.stripes", { light: FAMILY_C.stripe, dark: FAMILY_C.stripeDark }));
    const chips = of(parts, "wizSteps").flatMap((p, i) => renderSteps(p, i, parts, runs, used, out, NAME_GEOM));
    of(parts, "nameHdr").forEach((p, i) => renderTitle(p, i, runs, used, out, NAME_GEOM.hdrH, NAME_GEOM.hdrTextIn, NAME_GEOM.hdrDp, NAME_GEOM.hdrLineDp));
    out.push(...chips);
    of(parts, "packWin").forEach((p, i) => renderPackWin(p, i, parts, runs, used, out));
    renderConfirmBoxes(parts, out);
    of(parts, "netWin").forEach((p, i) => {
        // stnmet 15 (the message window): every piece but the 56 wide wires; stnmet 1 (the wire band holding the Register box): the 54 tall
        // box pieces only (its 16 wide pieces join the wires to the box, outside it)
        const body = (p.layers ?? []).filter((l) => (p.base === 1 ? l.h === 54 : l.w < 56 || l.x >= 0 && l.x + l.w <= 208 && l.w !== 56));
        if (!body.length) return;
        const x0 = Math.min(...body.map((l) => l.x)), y0 = Math.min(...body.map((l) => l.y));
        const r = { x: p.x + x0, y: p.y + y0, w: Math.max(...body.map((l) => l.x + l.w)) - x0, h: Math.max(...body.map((l) => l.y + l.h)) - y0 };
        // over the art: the wires and the logo are pictures, and art sits above the under layer
        out.push(cWindow(`net${i}`, R(r, p), rel(p), { layer: "over" }));
        const mine = takeIn(runs, r, used);
        for (const m of mine) {
            // the wizard's own glyph (a lone "_"): the "wait for a key" blink at the end of a page = the C "more" arrow. Never a text line
            // (its key used to equal the message line's: same y, so the glyph replaced the message in the DOM)
            // the game's list cursor glyph beside a choice (YES / NO): the C chevron in the pose the game is showing
            if (isCursorToken(m.text)) { const c = cursor(`net${i}.cursor`, m.text, m.x + 5, m.y + 4.5, rel(p), "var(--c-focus)"); if (c) out.push(c); continue; }
            if (m.text === "_") {
                out.push(moreArrow(`net${i}.more`, { x: m.x - 1, y: m.y - 2, w: 8, h: 12 }, rel(p), "var(--c-focus)"));
                continue;
            }
            const h = N(42);
            out.push(textPart(`net${i}.t${Math.round(m.y)}.${Math.round(m.x)}`, "body", m.text, R({ x: m.x, y: m.y + 4.5 - h / 2, w: r.x + r.w - m.x - 4, h }, p), 30, 42, { rel: rel(p), color: FAMILY_C.keyInk, maxDp: Math.round((r.x + r.w - m.x - 4) * 3) }));
        }
    });
    restOfRuns(runs, used, ID, out, "net");
    return out;
}

/** The pause MAP page: the place-name window (family A, the chamfered C frame) and its name in Oxanium 30. The map is the game's picture. */
export function renderMapPage({ parts, runs }: UiScreenContext, _read: MapRead): UiPart[] {
    const out: UiPart[] = [], used = new Set<unknown>();
    of(parts, "mapName").forEach((p, i) => {
        // the frame without the clip's own drop shadow (measured on the game's pixels: frame 10..246 x 20..56 of the 9..253 x 20..60 clip)
        const n = nat(p), r = { x: n.x + 1, y: n.y, w: n.w - 8, h: n.h - 4 };
        // over the art: the map under it is a picture, and art sits above the under layer
        out.push(plate(`map${i}.win`, "window", R(r, p), rel(p), { shape: "ch", layer: "over" }));
        for (const m of takeIn(runs, r, used)) {
            const h = N(44);
            out.push(textPart(`map${i}.name`, "label", m.text, R({ x: m.x, y: m.y + 4.5 - h / 2, w: r.x + r.w - m.x - 6, h }, p), 32, 44, { rel: rel(p), maxDp: Math.round((r.x + r.w - m.x - 6) * 3) }));
        }
    });
    restOfRuns(runs, used, ID, out, "map");
    return out;
}

/**
 * The language page: C7 stripes, the header band, the right column and the logo band as family C plates (square: they run off the
 * screen), the cursor's row as the C7 focus plate (orange edge, amber body) under the flag and word pictures, orange corners round it.
 */
export function renderLanguage({ parts, runs }: UiScreenContext, _read: LanguageRead): UiPart[] {
    const out: UiPart[] = [];
    const back = of(parts, "backdrop")[0];
    if (back) out.push(stripes(back.x, "backdrop.stripes", { light: FAMILY_C.stripe, dark: FAMILY_C.stripeDark }));
    // the game's order: the logo band under the column, the header band over both
    for (const n of ["langBand", "langColumn", "langHeader"]) of(parts, n).forEach((p, i) => out.push(cWindow(`${n}${i}`, R(nat(p), p), rel(p), { part: n, shape: "frame" })));
    of(parts, "langCursor").forEach((p, i) => {
        const r = R(nat(p), p);
        out.push(plate(`lang${i}.on`, "langCursor", r, rel(p), { shape: "ch", edge: "var(--c-focus)", body: FAMILY_C.slotOn, shadow: 0 }));
        out.push(corners(`lang${i}.corners`, r, "var(--c-focus)", rel(p)));
    });
    restOfRuns(runs, null, ID, out, "lang");
    return out;
}

/** The END card: its only clip is the END logo, a picture (kept in its own pixels by the scope); its text runs are the rest. */
export function renderEnd({ runs }: UiScreenContext, _read: EndRead): UiPart[] {
    const out: UiPart[] = [];
    restOfRuns(runs, null, ID, out, "end");
    return out;
}
