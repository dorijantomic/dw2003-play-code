// web/ui-c/read-message.ts -- look C reader for M-7 (the messages: the C6 NPC balloon and system band, the C6b place card, the help
// topic band). Claims and runs in, plain data out: no placement, no DOM. The balloon body comes from its two pieces, the tail from the
// clip the game picked for the quadrant, the band from its two halves (their wipe is the draw matrix), the strings from the game's own
// runs. The place card's bars are the owner-handed quads (read-only data, never game state).
import { ID, MSG } from "./base.js";
import { clipRect, moreBox } from "./kit.js";
import { isCursorToken } from "./icons.js";
import type { PlaceCardQuad, PlaceCardScene, UiBalloonTail, UiClaimedPart, UiMatrix, UiRect, UiRun, UiScreenContext } from "./types.js";

/** The four tail clips (one per balloon quadrant): which edge of the body they hang from and on which side their tip lies. */
export const TAILS: Readonly<Record<number, Readonly<{ side: string; tip: string; }>>> = Object.freeze({
    3: Object.freeze({ side: "bottom", tip: "left" }), 4: Object.freeze({ side: "bottom", tip: "right" }),
    5: Object.freeze({ side: "top", tip: "left" }), 6: Object.freeze({ side: "top", tip: "right" }),
});

/**
 * The C tail for tail clip `id` drawn at native rect `r`: the tip where the clip's tip is (3 px in from its tip side, on its far edge), the
 * base along the body edge over the clip's wide part, widened MSG.tailWiden each side (C6 draws a fuller tail than the 10 px pixel one).
 */
export function tailGeometry(id: number, r: UiRect, body: UiRect): UiBalloonTail | null {
    const d = TAILS[id];
    if (!d || !body || !r) return null;
    const left = d.tip === "left";
    const tip: [number, number] = [left ? r.x + 3 : r.x + r.w - 3, d.side === "bottom" ? r.y + r.h : r.y];
    const b0 = (left ? r.x + r.w * 0.3 : r.x) - MSG.tailWiden, b1 = (left ? r.x + r.w : r.x + r.w * 0.65) + MSG.tailWiden;
    return { side: d.side, b0, b1, tip };
}

export { moreBox };

/** The band halves (cmfont 8 / 9) through their wipe matrices; halves that touch or overlap become one band. */
export function bandRects(parts: UiClaimedPart[]) {
    const list = parts.filter((p: { part: string; }) => p.part === "msgBand").map((p) => ({ r: clipRect(p), rel: p.rel ?? ID })).filter((b: { r: { w: number; h: number; }; }) => b.r.w > 0 && b.r.h > 0).sort((a: { r: { x: number; }; }, b: { r: { x: number; }; }) => a.r.x - b.r.x);
    const out: { r: UiRect; rel: UiMatrix; }[] = [];
    for (const b of list) {
        const last = out[out.length - 1];
        if (last && Math.abs(last.r.y - b.r.y) < 1 && b.r.x <= last.r.x + last.r.w + 0.5) {
            const x1 = Math.max(last.r.x + last.r.w, b.r.x + b.r.w);
            last.r = { ...last.r, w: x1 - last.r.x, h: Math.max(last.r.h, b.r.h) };
        } else out.push({ r: { ...b.r }, rel: { a: 1, d: b.rel.d ?? 1, e: 0, f: 0 } });
    }
    return out;
}

/** A run's pen (its middle row) lies inside a native rect. */
export const centreIn = (r: UiRun, rc: UiRect) => r.y + 4.5 >= rc.y && r.y + 4.5 < rc.y + rc.h;

/** The balloon body from its two pieces (cmfont 0 / 2): their union less the 2 px drop line on the right and the bottom. */
export function balloonBody(parts: UiClaimedPart[]) {
    const caps = parts.filter((p: { part: string; }) => p.part === "balloonCap").map(clipRect);
    if (!caps.length) return null;
    const x0 = Math.min(...caps.map((c) => c.x)), x1 = Math.max(...caps.map((c) => c.x + c.w));
    const y0 = Math.min(...caps.map((c) => c.y)), y1 = Math.max(...caps.map((c) => c.y + c.h));
    return { x: x0, y: y0, w: Math.max(8, x1 - x0 - 2), h: Math.max(8, y1 - y0 - 2) };
}

/** A string the reader hands the render with its measured native width (a game run or the owner's plain name). */
export interface MessageRunLike {
    text: string;
    w?: number | undefined;
}

/** The speaker's name and the tab it sits in (the name's width drives the tab). */
export interface MessageName {
    text: string;
    w: number;
}

/** One band as read from its halves: the joined rect, its wipe transform and the runs on it. */
export interface MessageBandRead {
    rect: UiRect;
    rel: UiMatrix;
    lines: UiRun[];
}

/** The M-7 message model: the balloon (body, tail, name, lines), the bands, the more markers. Messages carry no game cursor. */
export interface MessageRead {
    /** the balloon body rect, or null when this frame has no balloon */
    body: UiRect | null;
    /** the tail from the clip the game picked (its side says which body edge it hangs from) */
    tail: UiBalloonTail | null;
    /** the speaker's name, or null */
    name: MessageName | null;
    /** the body's lines in reading order (a hidden cursor token still counts as a run) */
    lines: UiRun[];
    /** the system band(s): halves that touch or overlap are one band */
    bands: MessageBandRead[];
    /** a legacy band's name tab (the owner's plain name), or null */
    bandName: MessageName | null;
    /** the claimed "more" markers of this frame */
    more: UiClaimedPart[];
    /** the claimed balloon pieces' page transform (the text rides it) */
    capRel: UiMatrix;
    /** every run the message used (name, body lines, band lines), so the rest-text part skips them */
    usedRuns: MessageRunLike[];
    /** messages have no focus: the game draws no cursor here */
    focus: null;
}

/** The owner options of the talk box (web/textbox.js): a balloon rect when the game draws no pieces, a tail, a plain name. */
export interface ReadMessageOptions {
    body?: UiRect | null | undefined;
    tail?: UiBalloonTail | null | undefined;
    name?: string | null | undefined;
}

/**
 * Read a message frame (M-7). `body` when the game draws no balloon pieces, `tail` to override the clip's tail, `name` for a speaker
 * name the runs do not carry. Pure; on no claims it returns an empty model and never throws.
 */
export function readMessage({ parts, runs }: UiScreenContext, opt: ReadMessageOptions = {}): MessageRead {
    const body = opt.body ?? balloonBody(parts);
    const capRel = parts.find((p) => p.part === "balloonCap")?.rel ?? ID;
    const used: MessageRunLike[] = [];
    let name: MessageName | null = null;
    let tail: UiBalloonTail | null = null;
    const lines: UiRun[] = [];
    if (body) {
        const tp = parts.find((p) => p.part === "balloonTail");
        tail = opt.tail ?? (tp ? tailGeometry(tp.base ?? 0, clipRect(tp), body) : null);
        const raw = opt.name !== undefined ? (opt.name ? { text: opt.name, w: opt.name.length * 6 } : null) : runs.find((r) => r.kind === 2) ?? null;
        if (raw) {
            used.push(raw);
            name = { text: raw.text, w: raw.w ?? raw.text.length * 6 };
        }
        runs.filter((r) => !used.includes(r) && r.kind !== 2 && centreIn(r, body)).sort((a, b) => a.y - b.y || a.x - b.x).forEach((r) => {
            used.push(r);
            lines.push(r);
        });
    }
    const bands: MessageBandRead[] = [];
    if (!body) {
        for (const b of bandRects(parts)) {
            const bandLines = runs.filter((r) => !used.includes(r) && centreIn(r, b.r)).sort((a, c) => a.y - c.y || a.x - c.x);
            bandLines.forEach((r) => used.push(r));
            bands.push({ rect: b.r, rel: b.rel, lines: bandLines });
        }
    }
    const bandName = !body && bands.length && opt.name ? { text: opt.name, w: opt.name.length * 6 } : null;
    return { body, tail, name, lines, bands, bandName, more: parts.filter((p) => p.part === "more"), capRel, usedRuns: used, focus: null };
}

/** One window that is a message, not a question (the help counter's topic page): its rect, page transform and runs. */
export interface BandWindowRead {
    rect: UiRect;
    rel: UiMatrix;
    lines: UiRun[];
}

/** Read a message band drawn in a window's rect (the help topic page, cmfont 69 with no cursor): its runs in reading order. Pure. */
export function readBandWindow(p: UiClaimedPart, runs: UiRun[]): BandWindowRead {
    const rect = clipRect(p), rel = p.rel ?? ID;
    return { rect, rel, lines: runs.filter((m) => centreIn(m, rect) && m.x >= rect.x - 1).sort((a, b) => a.y - b.y || a.x - b.x) };
}

/** One name line of the place card: the area (above) or the place, at the game's pen. */
export interface PlaceCardNameRead {
    text: string;
    x: number;
    y: number;
}

/** The place card as read: the owner's bar quads, the two names and the narrow plates an area name sits in. */
export interface PlaceCardRead {
    quads: PlaceCardQuad[];
    names: PlaceCardNameRead[];
    plates: PlaceCardQuad[];
}

/** Read the place card (M-7): the owner-handed quads plus the game's typed runs (or the plain names the string card hands over). */
export function readPlaceCard({ runs }: { runs: UiRun[] }, scene: PlaceCardScene = {}): PlaceCardRead {
    const quads = scene.quads ?? [];
    const names = (scene.names ?? runs ?? []).filter((n) => n.text && !isCursorToken(n.text)).map((n) => ({ text: n.text, x: n.x, y: n.y }));
    return { quads, names, plates: quads.filter((q) => q.w > 0 && q.h >= 10 && q.w < 300) };
}
