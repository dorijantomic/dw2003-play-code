// web/ui-c/kit.ts -- the shared-parts kit maths: one stage fit, one place, one slot. Pure: no DOM, no game state.
// Placement code may live in geometry.ts, base.ts and kit.ts only (AD-6). The design unit is the mock's design px, 3 per native px.
import { applyRel, dx, dy, snapRect } from "./geometry.js";
import type { Placement } from "./geometry.js";
import type { UiClaimedPart, UiMatrix, UiRect, UiStage } from "./types.js";

/** The stage fit: the design scale `k` (0.5 to 1) and the native shift `E` of the design origin. */
export interface Fit { k: number; E: number; }
/** The picker form's input: the portrait window's left edge in native units. */
export interface FitOpts { artLeft: number; }
/** A point in the root's own units. */
export interface Point { x: number; y: number; }
/** The bleed limit: the page px of the stage's four edges, relative to the overlay root. */
export interface Limit { left: number; top: number; right: number; bottom: number; }
/** A snapped page box. */
export interface PageBox { left: number; top: number; right: number; bottom: number; width: number; height: number; }
/** A rect in design px (3 per native px). */
export interface DpRect { x: number; y: number; w: number; h: number; }

/** Design px per native px (the mock's 3:1 unit). */
const DESIGN_PER_NATIVE = 3;
/** The home form's span: the widest thing in C1 (the PAUSE caption / MENU word) ends here. */
export const HOME_SPAN_DP = 1140;
/** The picker form's span: where the cards end (the focused card's number box + 2). */
export const PICKER_SPAN_DP = 458;
/** C7 name entry: the faint NAME word sits at design x 1090, y 120 (the watermark's one position; C7 has no wordAt). */
export const NAME_WORD_AT = Object.freeze({ x: dx(1090), y: dy(120) });
/** C4 sheet word: the faint STATUS sits at design x 470, y 600 (the status sheet's watermark position). */
export const SHEET_WORD_AT = Object.freeze({ x: dx(470), y: dy(600) });

/** design px -> native units. */
const N = (dp: number) => dp / DESIGN_PER_NATIVE;
/** The one clamp of the fit: a part never shrinks below half nor grows past its design size. */
const clampK = (raw: number) => Math.max(0.5, Math.min(1, raw));

/**
 * The one narrow-stage fit (AD-8). The home form (no `opts`) fits the C1 design span between the stage's two edges and has no early
 * return, so a stage wider than 16:9 gives k = 1 and a negative E. The picker form (`opts.artLeft`) returns the identity when the stage
 * is not narrower than the design, else it scales the C2 cards about the stage's left edge until their numbers end before the portrait
 * window. `x0` defaults to `dx(0)` and `x1` to `dx(1280)`.
 */
export function fit(stage: UiStage | undefined, spanDp: number, opts?: FitOpts): Fit {
    const x0 = stage?.x0 ?? dx(0);
    if (opts) {
        if (x0 <= dx(0)) return { k: 1, E: 0 };
        const k = clampK((opts.artLeft - x0 - 2) * DESIGN_PER_NATIVE / spanDp);
        return { k, E: x0 - dx(0) * k };
    }
    const x1 = stage?.x1 ?? dx(1280);
    const k = clampK((x1 - x0) / N(spanDp));
    return { k, E: x0 - dx(0) * k };
}

/**
 * The one place (AD-6 / AD-5): a native rect to a whole-pixel page box, exactly `snapRect` (floor the left/top, round the right/bottom,
 * so touching parts stay flush). With `o.fit` the root box is first mapped through the stage fit (x' = k x + E, y' = k y, w' = k w,
 * h' = k h) and then snapped the same way. `o.bleed: false` stops a box that touches the native edge from bleeding to the stage edge.
 */
export function place(r: UiRect, pl: Placement, rootOrigin: Point, limit: Limit, o: { bleed?: boolean; fit?: Fit } = {}): PageBox {
    const bleed = o.bleed ?? true;
    const box = o.fit ? { x: o.fit.k * r.x + o.fit.E, y: o.fit.k * r.y, w: o.fit.k * r.w, h: o.fit.k * r.h } : r;
    return snapRect(box, pl, rootOrigin, limit, bleed);
}

/**
 * The native rect of an art target from the design-px constants (AD-7): x' = k dx(dp.x) + E, y' = k dy(dp.y), w' = k N(dp.w),
 * h' = k N(dp.h). The matching CSS length is `calc(N * var(--d))`, with `--d = k * s / 3` on a fitted part root.
 */
export function slot(dp: DpRect, f: Fit): UiRect {
    return { x: f.k * dx(dp.x) + f.E, y: f.k * dy(dp.y), w: f.k * N(dp.w), h: f.k * N(dp.h) };
}

/** C2: the picker card is 594 dp wide, its HP / MP bar 144, its number box 324 in, its circular portrait ring 116; the focused card shifts right to 28. */
export const PICKER_CARD = Object.freeze({ plainX: 12, onX: 28, w: 594, barW: 144, numDx: 324, window: 116 });
/** The faint page word behind a picker (C2): 140 dp tall, at design (600, 410). */
export const PICK_WORD = Object.freeze({ at: Object.freeze({ x: dx(600), y: dy(410) }), dp: 140 });
/** The picker fit's fallback portrait edge when the page has no portrait: design x 477. */
export const PICKER_ART_LEFT = dx(477);

/** The identity page transform (the fallback when a claim carries no `rel`). */
const ID: UiMatrix = Object.freeze({ a: 1, d: 1, e: 0, f: 0 });

/** A native rect builder through one draw call's matrix (the game's fold / slide). */
export type RectAt = (x: number, y: number, w: number, h: number) => UiRect;

/** A native rect through a draw call's matrix: the one translation-free placement primitive the composers call. */
export const relRect = (rel: UiMatrix): RectAt => (x, y, w, h) => applyRel({ x, y, w, h }, rel);

/** The native rect of a claimed clip through the matrix of its draw call. */
export const clipRect = (p: UiClaimedPart): UiRect => relRect(p.rel ?? ID)(p.x + (p.bx ?? 0), p.y + (p.by ?? 0), p.w ?? 0, p.h ?? 0);

/** The native box of a "more" marker: the claim's `box` inside the clip (the arrow head of cmfont 7), else the clip itself. */
export const moreBox = (p: UiClaimedPart): UiRect => (p.box ? relRect(p.rel ?? ID)(p.x + p.box[0], p.y + p.box[1], p.box[2], p.box[3]) : clipRect(p));

/** How the C1 / C2 design lands on the visible stage: x' = k * x + E (native), y' = k * y. */
export interface HomeLayout {
    k: number;
    E: number;
}

/** The layout after the game call's matrix (fold / slide): a native design point p lands at rel(k p + E). */
export const through = (rel: UiMatrix, L: HomeLayout): UiMatrix => ({ a: rel.a * L.k, d: rel.d * L.k, e: rel.a * L.E + (rel.e ?? 0), f: rel.f ?? 0 });

/** A rect builder in design px (x, y, w, h) -> native rect through the layout and the game call's matrix. */
export const design = (rel: UiMatrix, L: HomeLayout): RectAt => {
    const m = through(rel, L);
    return (px, py, pw, ph) => applyRel({ x: dx(px), y: dy(py), w: N(pw), h: N(ph) }, m);
};

/** Elements the mock puts inside a plate's body sit 1.5 dp in from the plate's edge (the body is inset by the hairline). */
export const inside = (f: RectAt): RectAt => (px, py, pw, ph) => f(px + 1.5, py + 1.5, pw, ph);

/** A rect builder for design coordinates offset by an anchor: design x / y become native, then move by (ox, oy) and the call's matrix. */
export const at = (rel: UiMatrix, ox = 0, oy = 0): RectAt => (px, py, pw, ph) => applyRel({ x: dx(px) + ox, y: dy(py) + oy, w: N(pw), h: N(ph) }, rel);
