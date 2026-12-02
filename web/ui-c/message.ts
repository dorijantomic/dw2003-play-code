// web/ui-c/message.ts -- look C kit render of M-7 (the message windows: C6 balloon + system band, C6b place card, C9 9 help band).
// The reader (read-message.ts) hands the model; this module places the shared kit parts. Pure: the scope's parts + runs (and, where the
// game draws no clip, a small scene the owner hands over) in, descriptors out. Every position is the game's own: the balloon from its
// left / right pieces, the tail from the tail clip the game picked for the quadrant, the band from its two halves (their wipe is the draw
// matrix), the text from the game's widgets with the game's own reveal (typewriter), the place card bars from the card's own quads. Only
// colours and shapes are ours.
import { N, ID, MSG, textPart, plate, rule, tabPlate, typeWord, moreArrow, messageBand, bandLine, balloonPart } from "./base.js";
import { restOfRuns } from "./generic.js";
import { isCursorToken } from "./icons.js";
import { bandRects, moreBox, readBandWindow, readMessage, readPlaceCard } from "./read-message.js";
import type { PlaceCardQuad, PlaceCardScene, TalkOpts } from "./types.js";

import type { UiClaimedPart, UiMatrix, UiPart, UiRun, UiScreenContext } from "./types.js";

/** The name tab over the balloon's top edge (left end; at the right end when a top tail would sit under it). */
function tabRect(body: { x: number; y: number; w: number; }, tail: { side: string; b0: number; b1: number; tip: [number, number]; } | null, nameW: number) {
    const w = Math.max(MSG.tabMinW, nameW * 1.15 + 18);
    let x = body.x + MSG.tabIn;
    if (tail?.side === "top" && Math.min(tail.b0, tail.tip[0]) < x + w + 4 && Math.max(tail.b1, tail.tip[0]) > x - 4) x = body.x + body.w - w - MSG.tabIn;
    return { x, y: body.y - MSG.tabUp, w, h: MSG.tabH14 };
}

/** The C6 name tab: its plate, the glowing sky tick at its left end, then the name. */
function renderNameTab(key: string, text: string, tab: { x: number; y: number; w: number; h: number; }, rel: UiMatrix | undefined, out: UiPart[]) {
    out.push(tabPlate(`${key}.tab`, tab, rel, { edge: "var(--c-live)", part: "nameTab" }));
    out.push(rule(`${key}.tick`, { x: tab.x + N(4), y: tab.y + (tab.h - N(16)) / 2, w: N(6), h: N(16) }, "var(--c-live)", rel ?? ID, "over", "nameTick"));
    const x = tab.x + N(14), w = Math.max(8, tab.w - N(14) - N(4));
    out.push(textPart(`${key}.name`, "label", text, { x, y: tab.y + (tab.h - N(MSG.nameLineDp)) / 2, w, h: N(MSG.nameLineDp) },
        MSG.nameDp, MSG.nameLineDp, { rel, color: "var(--c-bln-name)", maxDp: Math.round(w * 3) }));
}

/**
 * The field conversation box (C6): `parts` / `runs` from the capture scope (web/dialogue-translated.js) or built by the owner (the legacy
 * web/textbox.js). `opt` = { lines: the opening animation's outline lines [{ points }], body: a balloon rect when there are no piece clips,
 * name: the speaker's name when it is not a kind 2 run (null = none) }.
 */
export function composeTalk(sc: UiScreenContext, opt: TalkOpts = {}): UiPart[] {
    const out: UiPart[] = [];
    // the opening: the game grows outline boxes from the speaker to the balloon (raw line primitives) -- drawn as 1 native C edge lines
    (opt.lines ?? []).forEach((l, i) => {
        const x0 = l.points[0], y0 = l.points[1], x1 = l.points[2], y1 = l.points[3];
        if (x0 === undefined || y0 === undefined || x1 === undefined || y1 === undefined) return;
        out.push(rule(`open${i}`, { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0) + 1, h: Math.abs(y1 - y0) + 1 }, "var(--c-bln-edge)", ID, "under", "openLine"));
    });
    const read = readMessage(sc, { body: opt.body, tail: opt.tail, name: opt.name });
    const body = read.body;
    if (body) {
        out.push(balloonPart("bln", body, read.tail, read.capRel));
        if (read.name?.text) renderNameTab("bln", read.name.text, tabRect(body, read.tail, read.name.w), read.capRel, out);
        read.lines.forEach((r, k) => {
            if (isCursorToken(r.text)) return;
            const x = r.x + MSG.textIn, w = Math.max(8, body.x + body.w - x - 4);
            out.push(textPart(`bln.l${k}`, "body", r.text, { x, y: r.y + 4.5 - N(MSG.textLineDp) / 2, w, h: N(MSG.textLineDp) }, MSG.textDp, MSG.textLineDp,
                { rel: read.capRel, color: "var(--c-bln-ink)", maxDp: Math.round(w * 3) }));
        });
    }
    read.bands.forEach((b, i) => {
        messageBand(`band${i}`, b.rect, b.rel, out);
        const right = Math.min(320, b.rect.x + b.rect.w) - 4;
        b.lines.forEach((r, k) => {
            if (!isCursorToken(r.text)) out.push(bandLine(`band${i}.l${k}`, r, right, ID));
        });
    });
    const firstBand = read.bands[0];
    if (read.bandName && firstBand) renderNameTab("band", read.bandName.text, { x: 6, y: firstBand.rect.y - MSG.tabH14 + MSG.tabUp, w: Math.max(MSG.tabMinW, read.bandName.text.length * 6 * 1.15 + 18), h: MSG.tabH14 }, ID, out);
    read.more.forEach((p: UiClaimedPart, i: number) => { out.push(moreArrow(`more${i}`, moreBox(p), p.rel ?? ID, "var(--c-focus)")); });
    restOfRuns(sc.runs, new Set<unknown>(read.usedRuns), ID, out, "msg");
    return out;
}

/**
 * Text in a window that is a message, not a question (the help counter's topic page draws its text in the Yes / No window's frame, no
 * cursor): the C message band on the window's rect, its lines in band text.
 */
export function renderBandWindow(p: UiClaimedPart, i: number, runs: UiRun[], used: Set<unknown>, out: UiPart[]) {
    const read = readBandWindow(p, runs);
    messageBand(`mw${i}`, read.rect, read.rel, out);
    const right = Math.min(320, read.rect.x + read.rect.w) - 4;
    read.lines.filter((m) => !used.has(m)).forEach((m, k) => {
        used.add(m);
        if (!isCursorToken(m.text)) out.push(bandLine(`mw${i}.l${k}`, m, right, read.rel));
    });
}

/**
 * Parts every screen shares, added after the screen's own composer when it did not draw them: the "more" marker (cmfont 7 / 10) as the C
 * arrow, a message band half (cmfont 8 / 9) as the C band. A screen that has its own variant (the balloon) already emitted them.
 */
export function composeShared(parts: UiClaimedPart[], descs: UiPart[]) {
    if (!descs.some((d) => d.part === "more")) parts.forEach((p, i) => { if (p.part === "more") descs.push(moreArrow(`more${i}`, moreBox(p), p.rel ?? ID)); });
    // only the field window's halves (cmfont 8 / 9): the fight report claims its own cyan band (stfrpt 29) under the same part name
    if (!descs.some((d) => d.part === "msgBand")) bandRects(parts.filter((p) => p.pack === "cmfont")).forEach((b, i) => messageBand(`band${i}`, b.r, b.rel, descs));
    return descs;
}

// ------------------------------------------------------------------------------------------------ the place card (C6b)
const PC_COLOURS: Readonly<Record<string, string>> = Object.freeze({ "0,0,128": "var(--c-pc-navy)", "62,62,200": "var(--c-pc-blue)", "0,228,255": "var(--c-pc-cyan)" });
/** The card's three bar colours -> the C6b navy / blue / cyan; any other colour is kept as the game paints it. */
export const pcColour = (c: readonly number[]) => PC_COLOURS[`${c[0]},${c[1]},${c[2]}`] ?? `rgb(${c[0]},${c[1]},${c[2]})`;
export const PLACE = Object.freeze({ thin: 2, line: N(8), lineIn: N(4), narrow: 10, tabW: N(24), tabH: N(54), areaDp: 32, areaLineDp: 44, placeDp: 44, placeLineDp: 58, areaMaxY: 48 });
const isNavy = (q: { c: readonly number[]; }) => pcColour(q.c) === "var(--c-pc-navy)", isBlue = (q: { c: readonly number[]; }) => pcColour(q.c) === "var(--c-pc-blue)";
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * The card's bar quads (the game's own rects and paint order, every frame of the slide) as C parts: the full-width navy band with the
 * drop shadow, a navy plate (the area plate) chamfered, the 1-2 px lines thickened to 8 dp about their centre (4 dp inside a bar
 * narrower than 10 native, as C6b draws the line in the left blue bar; always kept inside the bar they sit in), the orange tab where the left blue bar crosses the band (C6b).
 */
export function renderPlaceCardBars(quads: PlaceCardQuad[], out: UiPart[] = []) {
    const qs = quads.filter((q: { w: number; h: number; }) => q.w > 0 && q.h > 0).map((q) => ({ x: q.x, y: q.y, w: q.w, h: q.h, c: q.colour ?? q.color ?? [0, 0, 0] }));
    qs.forEach((q, i) => {
        let r = { x: q.x, y: q.y, w: q.w, h: q.h };
        let thin = false;
        if (Math.min(q.w, q.h) <= PLACE.thin) {
            thin = true;
            const vertical = q.h > q.w;
            const box = qs.find((o: { x: number; y: number; w: number; h: number; }) => o !== q && o.x <= q.x && o.y <= q.y && o.x + o.w >= q.x + q.w && o.y + o.h >= q.y + q.h && (vertical ? o.w > q.w : o.h > q.h));
            if (vertical) {
                const w = box ? (box.w < PLACE.narrow ? PLACE.lineIn : PLACE.line) : PLACE.line;
                const x = box ? clamp(q.x + q.w / 2 - w / 2, box.x, box.x + box.w - w) : q.x + q.w / 2 - w / 2;
                r = { x, y: q.y, w, h: q.h };
            } else {
                const h = box ? (box.h < PLACE.narrow ? PLACE.lineIn : PLACE.line) : PLACE.line;
                const y = box ? clamp(q.y + q.h / 2 - h / 2, box.y, box.y + box.h - h) : q.y + q.h / 2 - h / 2;
                r = { x: q.x, y, w: q.w, h };
            }
        }
        const col = pcColour(q.c);
        if (isNavy(q) && q.h >= 10 && q.w >= 300) out.push(plate(`pc.q${i}`, "pcBand", r, ID, { shape: "rect", edge: col, body: null, shadow: 6 }));
        else if (isNavy(q) && q.h >= 10 && q.w >= 10) out.push(plate(`pc.q${i}`, "pcPlate", r, ID, { shape: "ch", edge: col, body: null, shadow: 0 }));
        else out.push(rule(`pc.q${i}`, r, thin ? "var(--c-live)" : col, ID, "under", "pcBar"));
    });
    const band = qs.find((q) => isNavy(q) && q.h >= 10 && q.w >= 300);
    const bar = band && qs.find((q) => isBlue(q) && q.h >= 100 && q.w >= 4 && q.y <= band.y && q.y + q.h >= band.y + band.h);
    if (band && bar) {
        const stripe = qs.filter((q) => isBlue(q) && q.w >= 300 && q.y > band.y && q.y < band.y + band.h).sort((a: { y: number; }, b: { y: number; }) => a.y - b.y)[0];
        const h = Math.min(PLACE.tabH, (stripe ? stripe.y : band.y + band.h) - band.y);
        if (h > 0) out.push(rule("pc.tab", { x: bar.x + bar.w / 2 - PLACE.tabW / 2, y: band.y, w: PLACE.tabW, h }, "var(--c-focus)", ID, "under", "pcTab"));
    }
    return out;
}

/**
 * The place card (C6b): `scene` = { quads: [{ x, y, w, h, colour }], names?: [{ text, x, y }] }. The two names are the game's typed runs
 * (the translated card's widgets) or the names the plain-string card hands over; the upper one is the area (Oxanium 32 / 44), the lower
 * the place (Oxanium 44 / 58). The slit is the scope's clip (index.js), not a part.
 */
export function composePlaceCard({ runs }: { runs: UiRun[] }, scene: PlaceCardScene = {}) {
    const read = readPlaceCard({ runs }, scene);
    const out = renderPlaceCardBars(read.quads);
    read.names.forEach((n, k) => {
        const area = n.y < PLACE.areaMaxY;
        const size = area ? PLACE.areaDp : PLACE.placeDp, line = area ? PLACE.areaLineDp : PLACE.placeLineDp;
        const host = area ? read.plates.find((q) => n.x >= q.x && n.x < q.x + q.w && n.y + 4.5 >= q.y && n.y + 4.5 < q.y + q.h) : null;
        const w = Math.max(8, (host ? host.x + host.w : 320) - n.x - 3);
        if (area) out.push(textPart(`pc.area${k}`, "label", n.text, { x: n.x, y: n.y + 4.5 - N(line) / 2, w, h: N(line) }, size, line,
            { color: "var(--c-ink)", maxDp: Math.round(w * 3) }));
        // C6b: the place name is Oxanium 800 italic, inked (outline typeWord), centred on the game's own line
        else out.push(typeWord(`pc.place${k}`, n.text, { x: n.x, y: n.y + 4.5 - size / 2, w, h: size }, ID, size, "var(--c-ink)", false, true));
    });
    return out;
}
