// web/ui-c/kit-window.ts -- the kit render of M-4 (the window page: lab, inn, shop root, demo, gym windows). The reader
// (read-window.ts) hands the strings; this module places the shared kit parts from the claimed clips, so every window screen moves the
// same way. Pure: claims and runs in, part descriptors out. No game state.
import { applyRel, dx } from "./geometry.js";
import { N, ID, stripes, textPart, plate, rule, corners, typeWord, cardBar, tokenLine } from "./base.js";
import { isCursorToken } from "./icons.js";
import { focusPulse } from "./kit-parts.js";
import { clipRect, claimedPlate } from "./generic.js";
import { num, ratio } from "./home.js";
import { takeIn, runIn, readInfoRuns, readHeaderRun } from "./read-window.js";
import type { PagePart, PageRun } from "./read-window.js";
import type { UiMatrix, UiPart, UiRect, UiTextOpts } from "./types.js";

/** The backdrop's options: the wall and the faint word (where, how big). */
export interface BackdropCfg {
    wall?: boolean | undefined;
    word?: string | null | undefined;
    wordAt?: { x: number; y: number; } | undefined;
    wordDp?: number | undefined;
}

/** A text part helper: the game's string on a native rect through the page transform. */
const lbl = (key: string, str: string | undefined, rect: UiRect, sizeDp: number, lineDp: number, o: UiTextOpts = {}) =>
    textPart(key, o.role ?? "label", str ?? "", rect, sizeDp, lineDp, { color: o.color ?? null, align: o.align ?? "left", maxDp: o.maxDp ?? 0, rel: o.rel, spacing: o.spacing, ...(o.cls ? { cls: o.cls } : {}) });

/** The scrolling diamond field (stripes over the whole limit, the game's own scroll counter) and, when asked, the right-hand wall + big word. */
export function renderBackdrop(back: { x: number; }, cfg: BackdropCfg, out: UiPart[]) {
    out.push(stripes(back.x));
    if (cfg.wall) out.push({ key: "backdrop.wall", kind: "wall", shape: "wallL", part: "wall", layer: "under", rect: { x: dx(660), y: 0, w: N(620), h: 240 }, color: "var(--c-wall)", sx: 1, sy: 1 });
    if (cfg.word) { const wx = cfg.wordAt?.x ?? dx(640); out.push(typeWord("backdrop.type", cfg.word, { x: wx, y: cfg.wordAt?.y ?? N(400), w: Math.max(40, 320 - wx), h: N(cfg.wordDp ?? 140) }, ID, cfg.wordDp ?? 140, null, false, true)); }
}

/**
 * The item detail line (C3): a full-width band 58 dp tall centred on the game's clip, dividers at 206 / 624 / 846 dp; the item name in
 * Oxanium 22, the cell labels ("Equip", "Items") dim 18, their numbers JetBrains Mono 700 26 right-anchored. The item icon stays art.
 */
export function renderDetail(p: PagePart, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p), h = N(58), y = r.y + (r.h - h) / 2;
    out.push({ key: "detail.band", kind: "band", part: "detail", layer: "under", rect: applyRel({ x: 0, y, w: 320, h }, rel), edge: "var(--c-edge)", body: "var(--c-body)", shadow: 6, sx: rel.a, sy: rel.d });
    for (const [k, d] of [[1, 206], [2, 624], [3, 846]] as const) out.push(rule(`detail.div${k}`, applyRel({ x: dx(d), y: y + N(4), w: N(4), h: h - N(8) }, rel), "var(--c-under)", rel));
    const mine = takeIn(runs, { x: -9999, y: r.y, w: 99999, h: r.h }, used);
    renderDetailTexts(mine, y + h / 2, rel, out, "detail", (m: { x: number; }) => m.x > dx(624));
}

/**
 * The texts of an item detail line (C3), shared by the bag's band and the shop's item line: numbers JetBrains Mono 700 26 right-anchored,
 * the cell labels ("Equip", "Items") dim Oxanium 18, the item name Oxanium 22; all centred on `mid` (native). `isCellLabel(run)` says which
 * plain runs are cell labels (the rest is the name).
 */
export function renderDetailTexts(mine: PageRun[], mid: number, rel: UiMatrix, out: UiPart[], k: string, isCellLabel: (m: { x: number; }) => boolean) {
    for (const m of [...mine].sort((a, b) => a.x - b.x)) {
        const isNumber = m.right != null || /^[0-9]+$/.test(m.text);
        if (isNumber) {
            const right = m.right ?? m.x + (m.w ?? 8);
            out.push(lbl(`${k}.n${Math.round(right)}`, m.text, applyRel({ x: right - N(80), y: mid - N(20), w: N(80), h: N(40) }, rel), 26, 40, { role: "number", align: "right", color: "var(--c-ink)", rel, maxDp: 80 }));
        } else if (isCellLabel(m)) {
            out.push(lbl(`${k}.l${Math.round(m.x)}`, m.text, applyRel({ x: m.x, y: mid - N(14), w: N(100), h: N(28) }, rel), 18, 28, { color: "var(--c-dim-label)", rel, maxDp: 100 }));
        } else {
            out.push(lbl(`${k}.name`, m.text, applyRel({ x: m.x, y: mid - N(18), w: N(340), h: N(36) }, rel), 22, 36, { rel, maxDp: 340 }));
        }
    }
}

/**
 * The navy arrow tree of "Switch with who?" as a path in native units relative to the tree piece: an up arrow under each top cell, a
 * bar joining them, a down arrow to each bottom cell. `cxs` / `downs` = arrow centre x (native, relative to the tree), `h` = tree height.
 */
export function switchTreePath(cxs: number[], downs: number[], h: number) {
    if (!cxs.length) return "";
    const lo = Math.min(...cxs, ...downs), hi = Math.max(...cxs, ...downs), barTop = Math.round(h * 0.38), barBot = barTop + 6;
    let d = `M${lo - 3} ${barTop}H${hi + 3}V${barBot}H${lo - 3}Z`;
    for (const cx of cxs) d += `M${cx - 11} 8L${cx} 0L${cx + 11} 8H${cx + 3}V${barTop}H${cx - 3}V8Z`;
    for (const cx of downs) d += `M${cx - 3} ${barBot}H${cx + 3}V${h - 8}H${cx + 11}L${cx} ${h}L${cx - 11} ${h - 8}H${cx - 3}Z`;
    return d;
}

/**
 * "Switch with who?" (lab): the window plate (bleeds right with the clip), the capsule cells as thin C frames and the inactive arrow tree in
 * navy. Cells and tree come from the clip's own sheet layers: cells = the pieces about 44 x 71, tree = the wide flat piece. The white
 * active arrows and the capsules are other clips (art) and draw over this.
 */
export function renderSwitchWindow(p: PagePart, i: string | number, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p), L = p.layers ?? [];
    out.push({ key: `sw${i}.plate`, kind: "plate", part: "window", layer: "under", rect: r, shape: "ch", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 6, sx: rel.a, sy: rel.d });
    const cells = L.filter((l) => l.w >= 30 && l.w <= 60 && l.h >= 50 && l.h < p.h - 4);
    const tree = L.find((l) => l.w >= 80 && l.h <= 40);
    cells.forEach((c, k) => out.push({ key: `sw${i}.cell${k}`, kind: "plate", part: "cell", layer: "under", rect: applyRel({ x: p.x + c.x, y: p.y + c.y, w: c.w, h: c.h }, rel), shape: "frame", edge: "var(--c-under)", body: "var(--c-body)", shadow: 0, sx: rel.a, sy: rel.d }));
    if (tree) {
        const mid = (c: { x: number; w: number; }) => c.x + c.w / 2 - tree.x;
        const ups = cells.filter((c) => c.y < tree.y).map(mid), downs = cells.filter((c) => c.y > tree.y).map(mid);
        out.push({ key: `sw${i}.tree`, kind: "svg", part: "tree", layer: "under", rect: applyRel({ x: p.x + tree.x, y: p.y + tree.y, w: tree.w, h: tree.h }, rel), vw: tree.w, vh: tree.h, d: switchTreePath(ups, downs, tree.h), fill: "var(--c-under)", sx: rel.a, sy: rel.d });
    }
}

/**
 * The info card of the lab / gym pickers in the alloy card language (C2): the slanted `cp` plate by claim, the name in Oxanium 26, LV as the
 * violet word with a gold number, HP / MP dim letter-spaced labels with the C2 bars (HP segmented, ratio from the two numbers the game drew)
 * and "cur/max" right-anchored (HP white, MP light blue). A row the game draws with placeholders ("----") is shown as its own text, no bar.
 */
export function renderInfoCard(p: PagePart, i: string | number, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p);
    const mine = takeIn(runs, r, used);
    const card = readInfoRuns(mine);
    const k = `info${i}`;
    // a slot the game leaves empty (its rows are dash glyphs): the C9 dim flat plate, no ledge
    const vacant = !card.name || /^[ー−\-–—\s]+$/.test(card.name.text);
    out.push(vacant ? { ...claimedPlate(p, i), shape: "cp", edge: "var(--c-empty-edge)", body: "var(--c-empty-body)", shadow: 0 } : { ...claimedPlate(p, i), shape: "cp", shadow: 5 });
    if (card.name) out.push(lbl(`${k}.name`, card.name.text, applyRel({ x: card.name.x, y: card.name.y + 4.5 - N(16), w: N(330), h: N(32) }, rel), 26, 32, { rel, maxDp: 330, spacing: 0.5 }));
    for (const s of card.stats) {
        const mid = s.y + 4.5, x0 = s.label.x, right = s.right;
        if (s.id === "LV" && s.values.length) {
            const lv = s.values[0];
            out.push(textPart(`${k}.lvword`, "label", s.label.text.trim(), applyRel({ x: x0, y: mid - N(10), w: N(32), h: N(20) }, rel), 16, 20, { color: "var(--c-lv)", rel, spacing: 0.3, maxDp: 32, cls: "uic-plain" }));
            if (lv !== undefined) out.push(textPart(`${k}.lvnum`, "label", lv, applyRel({ x: x0 + N(34), y: mid - N(10), w: N(40), h: N(20) }, rel), 16, 20, { color: "var(--c-gold)", rel, spacing: 0.3, maxDp: 40, cls: "uic-plain" }));
            continue;
        }
        const cur = s.values[0], max = s.values[1];
        if ((s.id === "HP" || s.id === "MP") && cur !== undefined && max !== undefined && right != null) {
            const mp = s.id === "MP", numW = N(96), barX = x0 + N(36), barW = Math.max(4, right - numW - N(8) - barX);
            out.push(textPart(`${k}.${s.id}label`, "label", s.label.text.trim(), applyRel({ x: x0, y: mid - N(8), w: N(34), h: N(16) }, rel), 13, 16, { color: "var(--c-dim-label)", rel, spacing: 2.1, cls: "uic-plain", minPx: 8 }));
            const rt = ratio(num(cur), num(max));
            if (rt !== null) out.push(cardBar(`${k}.${s.id}bar`, applyRel({ x: barX, y: mid - N(4.5), w: barW, h: N(9) }, rel), rt, mp ? "var(--c-mpbar)" : "var(--c-hp)", rel, mp ? 0 : 10));
            out.push(textPart(`${k}.${s.id}num`, "number", `${cur}/${max}`, applyRel({ x: right - numW, y: mid - N(11), w: numW, h: N(22) }, rel), 18, 22, { align: "right", color: mp ? "var(--c-mp)" : "var(--c-num)", rel, maxDp: 96, cls: "uic-plain" }));
            continue;
        }
        // placeholders or an unknown row: the game's own strings, left to right
        s.raw.forEach((m, j) => out.push(lbl(`${k}.${s.id}.${j}`, m.text, applyRel({ x: m.x, y: mid - N(12), w: N(Math.max(40, (m.w ?? 8) * 3.5)), h: N(24) }, rel), 18, 24, { color: j === 0 ? "var(--c-dim-label)" : "var(--c-num)", rel })));
    }
}

/**
 * A header plate (slanted left end; `alloy` = the C2 `cp` plate with its amber rule): the game's title run in Oxanium, 30 dp. `cover` = the plate lies over a list window (the shop's
 * "Not enough BIT." over the buy list): the plate goes over the list (layer "over", above the item icons), its text is the leftmost run
 * column only, and the list texts under it are taken (covered) -- the disc overprints them, unreadable.
 */
export function renderHeader(p: PagePart, i: number, runs: PageRun[], used: Set<unknown>, out: UiPart[], cover = false, alloy = false) {
    const rel = p.rel, r = clipRect(p);
    out.push(cover ? { ...claimedPlate(p, i), layer: "over" } : alloy ? { ...claimedPlate(p, i), shape: "cp", shadow: 5 } : claimedPlate(p, i));
    // the partner pickers (C2): the amber rule under the left part of the header plate
    if (alloy) out.push(rule(`hdr${i}.line`, applyRel({ x: r.x + N(40), y: r.y + r.h, w: N(300), h: N(3) }, rel), "linear-gradient(90deg,#fbbf24,#f59e0b 55%,transparent)", rel));
    let mine = takeIn(runs, r, used);
    if (cover && mine.length) { const x0 = Math.min(...mine.map((m) => m.x)); mine = mine.filter((m) => Math.abs(m.x - x0) <= 2); }
    for (const m of mine) {
        if (isCursorToken(m.text)) continue;
        const read = readHeaderRun(m.text);
        if ("number" in read) {
            // the price on Buy / No (C5): the number JetBrains Mono 700 34 white, the unit Oxanium 24 after it
            const nw = N(21 * read.number.length + 4), mid = r.y + r.h / 2;
            out.push(lbl(`hdr${i}.${m.y}.n`, read.number, applyRel({ x: m.x, y: mid - N(23), w: nw, h: N(46) }, rel), 34, 46, { role: "number", color: "var(--c-ink)", rel, maxDp: Math.round(nw * 3) }));
            out.push(lbl(`hdr${i}.${m.y}.u`, read.unit, applyRel({ x: m.x + nw + N(8), y: mid - N(16) + N(3), w: N(60), h: N(32) }, rel), 24, 32, { rel, maxDp: 60 }));
            continue;
        }
        tokenLine(`hdr${i}.${m.y}`, read.text, m.x, r.y + (r.h - N(40)) / 2, rel, out, { role: "label", sizeDp: 30, lineDp: 40, w: Math.max(40, r.x + r.w - m.x) });
    }
}

/** The money plate of the shop screens: the game's amount (right-anchored, JetBrains Mono 700) and its unit dim. */
export function renderMoneyPlate(p: PagePart, i: number, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p);
    out.push(claimedPlate(p, i));
    const mine = takeIn(runs, r, used);
    const amount = mine.find((m) => m.right != null || /^[0-9,.]+$/.test(m.text)), unit = mine.find((m) => m !== amount);
    const top = r.y + (r.h - N(42)) / 2;
    const edge = amount ? (amount.right ?? amount.x + (amount.w ?? 20)) : 0;
    if (amount) out.push(lbl(`money${i}.amount`, amount.text, applyRel({ x: edge - N(140) - 2, y: top, w: N(140), h: N(42) }, rel), 32, 42, { role: "number", align: "right", color: "var(--c-gold)", rel, maxDp: 140 }));
    if (unit) out.push(lbl(`money${i}.unit`, unit.text, applyRel({ x: unit.x, y: top + N(8), w: N(80), h: N(28) }, rel), 22, 28, { color: "var(--c-dim-label)", rel }));
}

/**
 * The shop item line on "Equip who?" (one clip): name plate | Equip / Items plate, and the price plate under the right end. The split
 * points are the clip's own sheet layers: the first tall layer starts the stats block, the second one starts the price plate.
 */
export function shopDetailRects(layers: UiRect[]) {
    if (!layers.length) return [];
    const tall = layers.filter((l) => l.h > 30).sort((a, b) => a.x - b.x);
    const right = Math.max(...layers.map((l) => l.x + l.w)), top = Math.min(...layers.map((l) => l.h));
    const full = Math.max(...layers.map((l) => l.h));
    const first = tall[0], second = tall[1];
    if (first === undefined || second === undefined) return [{ x: 0, y: 0, w: right, h: full, shape: "ch" }];
    const s = first.x, p = second.x;
    return [
        { x: 0, y: 0, w: s, h: top, shape: "ch" },
        { x: s, y: 0, w: right - s, h: top, shape: "ch" },
        { x: p, y: top, w: right - p, h: full - top, shape: "sl" },
    ];
}

/** The shop item line: the clip's plates and the top row's C3 detail texts (the price plate keeps the generic money text). */
export function renderShopDetail(p: PagePart, i: number, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, rects = shopDetailRects(p.layers ?? []);
    rects.forEach((r, k) => out.push(plate(`p${i}.detail${k}`, "detail", applyRel({ x: p.x + r.x, y: p.y + r.y, w: r.w, h: r.h }, rel), rel, { shape: r.shape })));
    // the name block and the Equip / Items block (the top row): C3 detail texts; the price plate under them keeps the generic money text
    const top = rects[0], second = rects[1];
    if (!top || !second) return;
    const native = { x: p.x, y: p.y + top.y, w: second.x + second.w, h: top.h };
    const mine = takeIn(runs, native, used);
    renderDetailTexts(mine, p.y + top.y + top.h / 2, rel, out, `p${i}.detail`, (m: { x: number; }) => m.x >= p.x + second.x);
}

/**
 * One partner card of "Equip who?" (C2 card language): the window plate (`ch`, the cards abut), the gold `bl` blade on the card the cursor frame (the game's pick
 * highlight) lies on, the name in Oxanium 26 (gold on the blade, the game's own dim colour on a partner who cannot take the item). The
 * stat lines and the pictures inside stay the game's.
 */
export function renderPartnerCard(p: PagePart, i: number, cursors: UiRect[], runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p);
    const on = cursors.some((c) => c.x + c.w / 2 > r.x && c.x + c.w / 2 < r.x + r.w && c.y + c.h / 2 > r.y && c.y + c.h / 2 < r.y + r.h);
    out.push(on ? { ...claimedPlate(p, i), shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 } : { ...claimedPlate(p, i), shape: "ch", shadow: 5 });
    const head = runs.filter((m) => !used.has(m) && runIn(m, r) && m.y < r.y + N(48) && m.right == null).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    if (!head) return;
    used.add(head);
    out.push(textPart(`pcard${i}.name`, "label", head.text, applyRel({ x: head.x, y: head.y + 4.5 - N(16), w: Math.max(40, r.x + r.w - head.x - 4), h: N(32) }, rel), 26, 32, { color: on ? "var(--c-gold)" : head.face ?? null, rel, spacing: 0.5, maxDp: Math.round((r.x + r.w - head.x - 4) * 3) }));
}

/** The shop partner-card cursor frame: C corner brackets in the cursor's colour cycle (the game's palette row). */
export function renderPickHighlight(p: PagePart, i: number, out: UiPart[]) {
    out.push(corners(`p${i}.pick`, clipRect(p), focusPulse(p.row ?? 0), p.rel));
}

/** A deck folder row (card shop / deck editor): the C frame, amber edge on the cursor's folder, sky while it is held for the actions. */
export function renderFolderPlate(p: PagePart, i: number, out: UiPart[]) {
    const edge = p.state === "on" ? "var(--c-focus)" : p.state === "held" ? "var(--c-live)" : "var(--c-edge)";
    out.push({ ...claimedPlate(p, i), edge });
}

/** The game's stat-change arrow token ("48 [arrow-right] 62") as a small amber chevron at the token's pen position. */
export function renderArrows(runs: { text: string; x: number; y: number; }[], used: Set<unknown>, out: UiPart[]) {
    runs.forEach((r, k) => {
        if (used.has(r) || r.text !== "[arrow-right]") return;
        used.add(r);
        const w = N(24), h = N(18);
        out.push({ key: `arrow${k}@${Math.round(r.x)},${Math.round(r.y)}`, kind: "chevron", part: "arrow", layer: "over", rect: { x: r.x + 1, y: r.y + 4.5 - h / 2, w, h }, fill: "var(--c-focus)", sx: 1, sy: 1 });
    });
}
