// web/ui-c/parts.js -- look C kit: part descriptor -> DOM. The shape maths is pure (tested in node); the element builders use `document`.
// Every polygon is written in design px (the C files at 3 px per native px) times `d` = page px per design px, so one set of numbers
// serves every window size. Edges (e1 / e2) and the drop shadow are whole page px.
import { chevronSvg } from "./icons.js";
import { ROLES, FACE, fitRun, measureText } from "./text.js";
import { fillVic } from "./vic.js";
import { fillRing, fillDock, fillFoe, fillSpine, fillTl, fillPop } from "./hudparts.js";
import type { UiBalloonTail, UiDockPart, UiFoePart, UiPart, UiPopPart, UiRingPart, UiSheetDef, UiSpinePart, UiTlPart } from './types.js';
export { RING_SHAPE, arcDash } from "./hudparts.js";
type BalloonTail = UiBalloonTail;
/** A point in page px. */
type Pt = readonly [number, number];
/** The tail's shape once it is placed on the body: which edge, where it starts and ends, the tip and (when it fits) the inner points. */
interface BalloonTl { top: boolean; b0: number; b1: number; by: number; tip: Pt; inner: [Pt, Pt, Pt] | null; mid: Pt; }

interface PartRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}
interface PartEdges {
  u: number;
  d: number;
  e1: number;
  e2: number;
  sh: number;
}
export interface PartGeom {
  rect: PartRect;
  ed: PartEdges;
  sx: number;
  sy: number;
}


const pt = (list: readonly Pt[]) => `polygon(${list.map(([x, y]) => `${+x.toFixed(3)}px ${+y.toFixed(3)}px`).join(",")})`;
const rnd = (r: number) => `inset(0px round ${+Math.max(0, r).toFixed(2)}px)`;
const rnd4 = (tl: number, tr: number, br: number, bl: number) =>
    `inset(0px round ${+Math.max(0, tl).toFixed(2)}px ${+Math.max(0, tr).toFixed(2)}px ${+Math.max(0, br).toFixed(2)}px ${+Math.max(0, bl).toFixed(2)}px)`;

/**
 * Concept B silhouette of a plate of W x H page px. Returns { outer, inner, box }: outer = clip-path of the edge layer,
 * box = { l, t, r, b } the body inset (page px), inner = clip-path of the body (relative to the body box).
 * Static containers (ch, card, pill, rb, bandCh, row, key, kb, chip, frame) use smooth Bandai rounded geometry;
 * interactive ribbons & editorial headers (bl, ribbon, cp, sr, sl, tab, rowSr, srs) use crisp -12 deg slanted parallelograms.
 */
export function plateShape(shape: string | undefined, W: number, H: number, d: number, e1: number, e2: number, underEdge = "e2") {
    const k = d;
    const slant = Math.min(16 * k, H * 0.28);
    switch (shape) {
        case "pill": {
            const r = H / 2, bw = W - 2 * e1, bh = H - 2 * e1;
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(Math.max(0, bh / 2)) };
        }
        case "card": {
            const r = Math.min(22 * k, H / 2), ri = Math.max(0, r - e1);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(ri) };
        }
        case "ribbon": {
            const bw = W - 2 * e1, bh = H - 2 * e1, sl = Math.min(14 * k, H * 0.28);
            return {
                outer: pt([[sl, 0], [W, 0], [W - sl, H], [0, H]]),
                box: { l: e1, t: e1, r: e1, b: e1 },
                inner: pt([[sl, 0], [bw, 0], [bw - sl, bh], [0, bh]]),
            };
        }
        case "sr": {
            const bw = W - e1, bh = H - 2 * e1, sl = Math.min(14 * k, H * 0.28);
            return { outer: pt([[0, 0], [W, 0], [W - sl, H], [0, H]]), box: { l: 0, t: e1, r: e1, b: e1 }, inner: pt([[0, 0], [bw - 1 * k, 0], [bw - sl, bh], [0, bh]]) };
        }
        case "cp": {
            const sl = Math.min(14 * k, H * 0.26);
            return { outer: pt([[sl, 0], [W, 0], [W - sl, H], [0, H]]), box: null, inner: null };
        }
        case "sl": {
            const bw = W - e1, bh = H - 2 * e1, sl = Math.min(16 * k, H * 0.3);
            return { outer: pt([[sl, 0], [W, 0], [W, H], [0, H]]), box: { l: e1, t: e1, r: 0, b: e1 }, inner: pt([[sl, 0], [bw, 0], [bw, bh], [0, bh]]) };
        }
        case "row": {
            const b = underEdge === "e1" ? e1 : e2, r = Math.min(12 * k, H / 2), ri = Math.max(0, r - 1);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: Math.max(e1, b) }, inner: rnd(ri) };
        }
        case "key": {
            // C7 floating rounded white tactile keycap / name slot
            const all = underEdge === "all", b = all ? e1 : Math.max(e2, Math.round(2 * k)), r = Math.min(10 * k, H / 2);
            return { outer: rnd(r), box: all ? { l: e1, t: e1, r: e1, b: e1 } : { l: e1, t: e1, r: e1, b }, inner: rnd(Math.max(0, r - e1)) };
        }
        case "kb": {
            // C7 keyboard pill action button (DEL / SPC / arrows / OK)
            const r = Math.min(H / 2, 16 * k);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(Math.max(0, r - e1)) };
        }
        case "rowSr": {
            // C8 battle command ribbon: clean slanted editorial parallelogram
            const sl = Math.min(18 * k, H * 0.3), bh = H - e2;
            return { outer: pt([[sl, 0], [W, 0], [W - sl, H], [0, H]]), box: { l: 0, t: 0, r: 0, b: e2 }, inner: pt([[sl, 0], [W - 1 * k, 0], [W - 1 * k - sl * bh / H, bh], [0, bh]]) };
        }
        case "rowSrSolid": {
            const sl = Math.min(18 * k, H * 0.3);
            return { outer: pt([[sl, 0], [W, 0], [W - sl, H], [0, H]]), box: null, inner: null };
        }
        case "srs": {
            // C8 HP plate name slab: slanted right end
            const sl = Math.min(20 * k, H * 0.35);
            return { outer: pt([[0, 0], [W, 0], [W - sl, H], [0, H]]), box: null, inner: null };
        }
        case "rowSolid":
            return { outer: rnd(Math.min(12 * k, H / 2)), box: null, inner: null };
        case "tab": {
            const sl = Math.min(16 * k, H * 0.32);
            return { outer: pt([[sl, 0], [W, 0], [W - sl, H], [0, H]]), box: null, inner: null };
        }
        case "wall":
            return { outer: pt([[60 * k, 0], [W, 0], [W, H], [0, H], [0, 60 * k]]), box: null, inner: null };
        case "wallL":
            return { outer: pt([[120 * k, 0], [W, 0], [W, H], [0, H]]), box: null, inner: null };
        case "frame": {
            const r = Math.min(14 * k, H / 2);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(Math.max(0, r - e1)) };
        }
        case "band": {
            // full-width band, hairline edge on top and bottom
            const bh = H - 2 * e1;
            return { outer: pt([[0, 0], [W, 0], [W, H], [0, H]]), box: { l: 0, t: e1, r: 0, b: e1 }, inner: pt([[0, 0], [W, 0], [W, bh], [0, bh]]) };
        }
        case "rb": {
            // open-left rounded panel
            const r = Math.min(20 * k, H / 2), ri = Math.max(0, r - e1);
            return { outer: rnd4(0, r, r, 0), box: { l: 0, t: e1, r: e1, b: e1 }, inner: rnd4(0, ri, ri, 0) };
        }
        case "bandCh": {
            // rounded bottom window band
            const r = Math.min(20 * k, H / 2), ri = Math.max(0, r - e1);
            return { outer: rnd4(0, 0, r, r), box: { l: 0, t: e1, r: 0, b: e1 }, inner: rnd4(0, 0, ri, ri) };
        }
        case "chip": {
            // pill / rounded keycap chip (L1 / R1, stat chips, badges)
            const r = Math.min(H / 2, 12 * k);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(Math.max(0, r - e1)) };
        }
        case "ch": {
            // Concept B floating rounded white card/window (replaces 4-corner Alloy octagon)
            const r = Math.min(18 * k, Math.min(W, H) / 2), ri = Math.max(0, r - e1);
            return { outer: rnd(r), box: { l: e1, t: e1, r: e1, b: e1 }, inner: rnd(ri) };
        }
        case "bl": {
            // Concept B slanted editorial focus ribbon (clean -12 deg parallelogram)
            const bw = W - 2 * e1, bh = H - 2 * e1;
            return {
                outer: pt([[slant, 0], [W, 0], [W - slant, H], [0, H]]),
                box: { l: e1, t: e1, r: e1, b: e1 },
                inner: pt([[slant, 0], [bw, 0], [bw - slant, bh], [0, bh]]),
            };
        }
        case "blSolid":
            return { outer: pt([[slant, 0], [W, 0], [W - slant, H], [0, H]]), box: null, inner: null };
        default:
            return { outer: pt([[0, 0], [W, 0], [W, H], [0, H]]), box: null, inner: null };
    }
}

/** The alloy tone of a plate, read off the token its composer picked: focus = the orange plate (amber edge, dark amber body, 7 px ledge),
 * live = the cyan HUD edge, empty = the slot with nothing in it, slot = a row / chip sitting on an under-edge (its own surface with the
 * hairline slate edge), base = the slate edge, plain = any other colour, drawn flat as before. */
export type PlateTone = "base" | "focus" | "live" | "empty" | "slot" | "plain";

export function plateTone(edge: string): PlateTone {
    if (edge.includes("orange") || edge.includes("focus")) return "focus";
    if (edge.includes("empty")) return "empty";
    if (edge.includes("cyan") || edge.includes("live")) return "live";
    if (edge.includes("c-edge")) return "base";
    if (edge.includes("under") || edge.includes("ledge")) return "slot";
    return "plain";
}

/**
 * The swap bracket path in page px for a W x H box, `u` page px per native px, `arrows` = arrow centre y (page px). Stroke 2 native,
 * arrow heads 7 native long and 8 native tall with the tip at x 0; the bar runs between the two arrows on the right side.
 */
export function bracketPath(W: number, H: number, u: number, arrows: number[]) {
    const t = Math.max(2, Math.round(2 * u)), head = Math.round(7 * u), half = Math.round(4 * u);
    const barX = Math.round(W - t - 2 * u), ys = arrows.map((a) => Math.round(a));
    if (!ys.length) return "";
    const top = Math.min(...ys), bot = Math.max(...ys), half2 = Math.floor(t / 2);
    let d = `M${barX} ${top - half2}H${barX + t}V${bot + t - half2}H${barX}Z`;
    for (const y of ys) d += `M0 ${y}L${head} ${y - half}V${y - half2}H${barX}V${y - half2 + t}H${head}V${y + half}Z`;
    return d;
}

/**
 * The 135 degree stripe field (C2: 24 dp light, 48 dp dark, period 72 dp) scrolled by the game's counter `scroll` (native px moved along
 * x and y at once). The move is a phase shift of the colour stops along the gradient axis (a diagonal move of (o, o) is o * sqrt 2 along
 * it), so the field never restarts a tile: no seam, whatever the offset.
 */
export function stripesGradient(scroll: number, d: number, light = "var(--c-stripe)", dark = "var(--c-stripe-dark)") {
    const P = 72 * d, L = 24 * d, o = scroll * 3 * d * Math.SQRT2;
    const ph = ((o % P) + P) % P;                     // where the light stripe starts, 0..P
    const f = (n: number) => `${+n.toFixed(2)}px`;
    // one period from 0 to P: light from ph to ph + L (wrapping past P), dark elsewhere
    if (ph + L <= P) return `repeating-linear-gradient(135deg, ${dark} 0 ${f(ph)}, ${light} ${f(ph)} ${f(ph + L)}, ${dark} ${f(ph + L)} ${f(P)})`;
    return `repeating-linear-gradient(135deg, ${light} 0 ${f(ph + L - P)}, ${dark} ${f(ph + L - P)} ${f(ph)}, ${light} ${f(ph)} ${f(P)})`;
}

// ------------------------------------------------------------------------------------------------ the C balloon (C6)
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
/** The line p + t * d moved by `e` along its normal towards `inside`: returns [point, dir]. */
function offsetLine(p: Pt, q: Pt, inside: Pt, e: number): [Pt, Pt] {
    const d = sub(q, p), len = Math.hypot(d[0], d[1]) || 1;
    let n: Pt = [-d[1] / len, d[0] / len];
    const m = sub(inside, p);
    if (n[0] * m[0] + n[1] * m[1] < 0) n = [-n[0], -n[1]];
    return [[p[0] + n[0] * e, p[1] + n[1] * e], d];
}
function cross(a: [Pt, Pt], b: [Pt, Pt]): Pt | null {
    const [p, r] = a, [q, s] = b, den = r[0] * s[1] - r[1] * s[0];
    if (Math.abs(den) < 1e-9) return null;
    const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den;
    return [p[0] + t * r[0], p[1] + t * r[1]];
}
const atY = ([p, d]: [Pt, Pt], y: number): Pt | null => (Math.abs(d[1]) < 1e-9 ? null : [p[0] + (y - p[1]) * d[0] / d[1], y]);

/**
 * The balloon silhouette in page px (C6): body box `b` = { l, t, w, h } with the 24 dp chamfer top-left and bottom-right (`c`), an edge of
 * `e` px, and an optional tail { side, b0, b1, tip } on the top or bottom edge. Returns { outer, inner } as point lists. The inner line runs
 * `e` px inside the outer one everywhere, the tail too (its sides are offset along their normals, so a slanted tail keeps the same edge).
 */
export function balloonShape(b: { l: number; t: number; w: number; h: number; }, tail: BalloonTail | null, e: number, c: number): { outer: Pt[]; inner: Pt[] } {
    const { l, t, w, h } = b, r = l + w, bo = t + h;
    const ci = c - e / 2;   // the inner chamfer (C6: 24 outer, the inner diagonal 22 + 4 down / right)
    const outer: Pt[] = [], inner: Pt[] = [];
    let tl: BalloonTl | null = null;
    if (tail) {
        const top = tail.side === "top";
        const lo = top ? l + c + 1 : l + 2, hi = top ? r - 2 : r - c - 1;
        const b0 = Math.max(lo, Math.min(tail.b0, tail.b1)), b1 = Math.min(hi, Math.max(tail.b0, tail.b1));
        const by = top ? t : bo, tip = tail.tip;
        if (b1 - b0 >= 4 && (top ? tip[1] < t - e : tip[1] > bo + e)) {
            const iy = top ? t + e : bo - e, mid: Pt = [(b0 + b1) / 2, by];
            const A = offsetLine([b0, by], tip, [b1, by], e), B = offsetLine(tip, [b1, by], [b0, by], e);
            const itip = cross(A, B), i0 = atY(A, iy), i1 = atY(B, iy);
            const ok = itip && i0 && i1 && i0[0] < i1[0] && (top ? itip[1] < iy : itip[1] > iy);
            tl = { top, b0, b1, by, tip, inner: ok ? [i0, itip, i1] : null, mid };
        }
    }
    // outer: clockwise from the top-left chamfer
    outer.push([l + c, t]);
    if (tl?.top) outer.push([tl.b0, t], tl.tip, [tl.b1, t]);
    outer.push([r, t], [r, bo - c], [r - c, bo]);
    if (tl && !tl.top) outer.push([tl.b1, bo], tl.tip, [tl.b0, bo]);
    outer.push([l, bo], [l, t + c]);
    // inner: the same path e px in
    inner.push([l + e + ci, t + e]);
    if (tl?.top && tl.inner) inner.push(tl.inner[0], tl.inner[1], tl.inner[2]);
    inner.push([r - e, t + e], [r - e, bo - e - ci], [r - e - ci, bo - e]);
    if (tl && !tl.top && tl.inner) inner.push(tl.inner[2], tl.inner[1], tl.inner[0]);
    inner.push([l + e, bo - e], [l + e, t + e + ci]);
    return { outer, inner };
}

/** Bar fill width in whole page px for ratio 0..1 over a track of `w` px. */
export const barFill = (ratio: number, w: number) => Math.max(0, Math.min(w, Math.round(w * Math.max(0, Math.min(1, ratio)))));

/** The lit fill of a bar (C9 8): a colour that has a `-grad` token paints with that gradient, anything else stays flat. */
export const barFillPaint = (color: string | null | undefined) => {
    const src = color ?? "var(--c-hp)";
    const m = /^var\((--c-[a-z]+)\)$/.exec(src);
    if (!m) return src;
    const name = m[1]!;
    return /^--c-(hp|mpbar|stat|hud-hp)$/.test(name) ? `var(${name}-grad)` : src;
};

/**
 * Concept B party card concentric ring (104 x 104 design px): crisp double electric-cyan & white digital rings
 * with a clean pure-white center well for the slot number and a sleek outer HP accent arc.
 */
export function dialSvg(id: string, hp: number, _mp: number): string {
    const u = id.replace(/[^a-z0-9]/gi, ""), C = 52;
    const rad = 40.5, circ = 2 * Math.PI * rad;
    const off = +(circ * (1 - Math.max(0, Math.min(1, hp)))).toFixed(1), dash = +circ.toFixed(1);
    return `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 104 104" style="display:block;overflow:visible;filter:drop-shadow(0 4px 10px rgba(13,43,122,.14))"><defs>`
        + `<linearGradient id="hp${u}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#00c8ff"/><stop offset=".6" stop-color="#10d878"/><stop offset="1" stop-color="#0cc46b"/></linearGradient></defs>`
        + `<circle cx="${C}" cy="${C}" r="49" fill="#ffffff" stroke="#00c8ff" stroke-width="3.6"/>`
        + `<circle cx="${C}" cy="${C}" r="44.5" fill="none" stroke="rgba(0,200,255,.32)" stroke-width="1.6"/>`
        + `<circle cx="${C}" cy="${C}" r="${rad}" fill="none" stroke="rgba(13,43,122,.08)" stroke-width="3.4"/>`
        + `<circle cx="${C}" cy="${C}" r="${rad}" fill="none" stroke="url(#hp${u})" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="${dash}" stroke-dashoffset="${off}" transform="rotate(-90 ${C} ${C})"/>`
        + `<circle cx="${C}" cy="${C}" r="35" fill="#ffffff" stroke="rgba(0,200,255,.22)" stroke-width="1.4"/>`
        + `</svg>`;
}

/**
 * Concept B concentric digital portrait ring (C2 Partner Picker, C4 Status Hero, C7 Name Entry):
 * pure-white portrait well framed by crisp double electric-cyan (or Safety Orange when focused) rings.
 */
export function portraitRingSvg(focused = false, hero = false): string {
    const outerStroke = focused ? "#ff6a00" : "#00c8ff";
    const innerStroke = focused ? "#ff942e" : "#22d3ee";
    const outerW = hero ? 5.5 : 4.2;
    const innerW = hero ? 8.5 : 4.6;
    const shadow = focused ? "rgba(255,106,0,.32)" : "rgba(0,168,240,.22)";
    return `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 200 200" style="display:block;overflow:visible;filter:drop-shadow(0 8px 18px ${shadow})">`
        + `<circle cx="100" cy="100" r="95" fill="#ffffff" stroke="${outerStroke}" stroke-width="${outerW}"/>`
        + `<circle cx="100" cy="100" r="84" fill="#ffffff" stroke="${innerStroke}" stroke-width="${innerW}"/>`
        + `<circle cx="100" cy="100" r="76" fill="#f7fbff" stroke="rgba(13,43,122,.08)" stroke-width="1.5"/>`
        + `</svg>`;
}

/** Animated translucent 3D-feel Digimon cyberspace floating data cubes (percentage coords + varied sizes/timings). */
const CYBER_CUBES: readonly { l: number; t: number; s: number; d: number; del: number; op: number; alt: boolean }[] = Object.freeze([
    { l: 7, t: 22, s: 26, d: 15, del: -3, op: 0.68, alt: false },
    { l: 17, t: 74, s: 34, d: 19, del: -11, op: 0.54, alt: true },
    { l: 29, t: 14, s: 18, d: 13, del: -6, op: 0.62, alt: false },
    { l: 42, t: 82, s: 24, d: 17, del: -2, op: 0.48, alt: true },
    { l: 55, t: 26, s: 30, d: 21, del: -14, op: 0.56, alt: false },
    { l: 64, t: 66, s: 20, d: 14, del: -8, op: 0.64, alt: true },
    { l: 73, t: 16, s: 38, d: 22, del: -5, op: 0.58, alt: false },
    { l: 81, t: 54, s: 28, d: 16, del: -12, op: 0.62, alt: true },
    { l: 89, t: 30, s: 22, d: 18, del: -4, op: 0.52, alt: false },
    { l: 92, t: 78, s: 32, d: 20, del: -9, op: 0.48, alt: true },
    { l: 35, t: 48, s: 16, d: 12, del: -7, op: 0.45, alt: false },
]);

function ensureCyberCubes(root: HTMLElement) {
    if (root.querySelector(".uic-cubes")) return;
    const wrap = el("uic-cubes", root);
    for (const c of CYBER_CUBES) {
        const cube = el(c.alt ? "uic-cube uic-cube-cyan" : "uic-cube", wrap);
        cube.style.cssText = `left:${c.l}%;top:${c.t}%;width:${c.s}px;height:${c.s}px;--cb-op:${c.op};animation-duration:${c.d}s;animation-delay:${c.del}s;`;
    }
}

/** Concept B light element badge backing tint. */
export const crestDeep = (el: string) => {
    const m = /--c-el-([a-z]+)/.exec(el);
    const tint: Record<string, string> = { fire: "#fff3ee", water: "#eef6ff", ice: "#ecfcff", wind: "#edfdf5", thunder: "#fffbeb", machine: "#f1f5f9", dark: "#f5f0ff" };
    return (m && tint[m[1]!]) || "#ffffff";
};

// ------------------------------------------------------------------------------------------------ DOM
const el = (cls: string, parent?: Element, tag = "div"): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (parent) parent.appendChild(e);
    return e;
};
const px = (n: number) => `${Math.round(n)}px`;
const setBox = (e: HTMLElement, r: PartRect) => { e.style.left = px(r.left); e.style.top = px(r.top); e.style.width = px(r.width); e.style.height = px(r.height); };

const ENTER_LEFT = new Set(["card", "portrait", "portraitFrame", "money", "expPlate", "pcard", "mcSlots", "mcPipe", "nameHdr", "headerWin", "slotWin", "formList"]);
const ENTER_UP = new Set(["footer", "detail", "question", "msgBand", "balloon", "band"]);

function enterAnim(desc: UiPart): { dir: string; delayMs: number } {
    const part = desc.part ?? desc.kind;
    let dir = "uic-enter-right";
    if (desc.kind === "ringGauge" || desc.kind === "icon" || desc.kind === "crest" || desc.kind === "chevron") dir = "uic-enter-pop";
    else if (desc.kind === "balloon" || desc.kind === "band" || ENTER_UP.has(part)) dir = "uic-enter-up";
    else if (desc.kind === "bracket" || ENTER_LEFT.has(part) || ((desc.kind === "plate" || desc.kind === "svg") && !!desc.rect && desc.rect.x < 120 && desc.rect.w < 175)) dir = "uic-enter-left";

    const key = desc.key ?? "";
    let delayMs = 0;
    const cardM = /^(?:card|pcard|slot)(\d+)/.exec(key);
    const seqM = /(?:^|\.)(?:row|tp|stat|el|elem|cell|key|btn|tab)(\d+)/.exec(key);
    if (cardM) delayMs = Math.min(160, Number(cardM[1]) * 45);
    else if (seqM) delayMs = Math.min(170, Number(seqM[1]) * 24);
    else if (key === "status.heroRing") delayMs = 25;
    else if (key === "status.expPill") delayMs = 65;
    else if (key === "status.elemPill") delayMs = 130;
    else if (part === "money" || part === "footer" || part === "detail" || desc.kind === "band") delayMs = 90;
    else if (part === "header" || part === "nameHdr") delayMs = 15;
    return { dir, delayMs };
}

/** Tag a part element to play its entrance choreography (direction + stagger). */
export function markPartEnter(root: HTMLElement, desc: UiPart) {
    if (desc.kind === "stripes" || desc.kind === "wash" || desc.kind === "ring" || desc.kind === "dock" || desc.kind === "pop" || desc.kind === "foe" || desc.kind === "spine" || desc.kind === "tl" || desc.kind === "vic") return;
    const { dir, delayMs } = enterAnim(desc);
    const base = String(root.className ?? "").replace(/\buic-(?:enter(?:-[a-z]+)?|focus-pop|flip)\b/g, "").replace(/\s+/g, " ").trim();
    root.className = `${base} uic-enter ${dir}`.trim();
    root.style.setProperty("--uic-delay", `${delayMs}ms`);
}

/** Tag a part element for a crisp list page-flip / partner-cycle micro-sweep. */
export function markPartFlip(root: HTMLElement, desc: UiPart, index = 0) {
    if (desc.kind !== "text" && desc.kind !== "plate" && desc.kind !== "bar" && desc.kind !== "crest" && desc.kind !== "icon") return;
    const base = String(root.className ?? "").replace(/\buic-(?:enter(?:-[a-z]+)?|focus-pop|flip)\b/g, "").replace(/\s+/g, " ").trim();
    root.className = `${base} uic-flip`.trim();
    root.style.setProperty("--uic-delay", `${Math.min(140, index * 16)}ms`);
}

/** Build the element for `desc` and fill it for the current geometry `g` = { rect (snapped page px), ed (edges), sx, sy (scale vs native) }. */
export function buildPart(desc: UiPart, g: PartGeom) {
    const root = el(`uic-part uic-${desc.kind}`);
    root.dataset.uicKey = desc.key;
    fillPartBody(root, desc, g);
    applyDialTilt(root, desc, g);
    markPartEnter(root, desc);
    return root;
}


/** (Re)write an element for `desc`. Called only when the signature changed. */
export function fillPart(root: HTMLElement, desc: UiPart, g: PartGeom) {
    const wasFocus = root.dataset.uicFocus === "1" || String(root.className ?? "").includes("tone-focus");
    fillPartBody(root, desc, g);
    applyDialTilt(root, desc, g);
    const isFocus = root.dataset.uicFocus === "1" || String(root.className ?? "").includes("tone-focus");
    if (!wasFocus && isFocus && desc.kind === "plate") {
        root.className = `${root.className} uic-focus-pop`.trim();
    }
}
/** A party dial or its text: the group's one tilted plane (ring.css .uic-dial). The origin is the group centre in this element's own box; --dp = the perspective and --dz = the depth, page px. */
function applyDialTilt(root: HTMLElement, desc: UiPart, g: PartGeom) {
    const t = desc.tilt, rn = desc.rect;
    root.classList.toggle("uic-dial", !!t && !!rn && rn.w > 0);
    if (!t || !rn || !(rn.w > 0)) { root.style.removeProperty("transform-origin"); return; }
    const k = g.rect.width / rn.w;                       // page px per native px of this part
    root.style.transformOrigin = `${+((t.cx - rn.x) * k).toFixed(2)}px ${+((t.cy - rn.y) * k).toFixed(2)}px`;
    root.style.setProperty("--dp", `${+(760 * t.n * k).toFixed(2)}px`);
    root.style.setProperty("--dz", `${+(t.z * t.n * k).toFixed(2)}px`);
}
function fillPartBody(root: HTMLElement, desc: UiPart, g: PartGeom) {
    const { rect: r, ed } = g;
    // ETS item 9: a part of kind ring / dock / pop / foe / spine / tl / vic is built by its base.ts / sheets.ts composer with all the members its builder reads
    if (desc.kind === "ring") { fillRing(root, desc as UiRingPart, g); return; }
    if (desc.kind === "dock") { fillDock(root, desc as UiDockPart, g); return; }
    if (desc.kind === "pop") { fillPop(root, desc as UiPopPart, g); return; }
    if (desc.kind === "foe") { fillFoe(root, desc as UiFoePart, g); return; }
    if (desc.kind === "spine") { fillSpine(root, desc as UiSpinePart, g); return; }
    if (desc.kind === "tl") { fillTl(root, desc as UiTlPart, g); return; }
    if (desc.kind === "vic") { fillVic(root, desc as UiSheetDef, g); return; }          // words keep their elements: the slide is a CSS transition          // moves the arcs in place: the tick spin keeps running
    if (desc.kind === "stripes") {
        // Preserve floating cyberspace data cubes across scroll-counter ticks so CSS drift animations never reset
        root.className = "uic-part uic-stripes uic-field";
        root.dataset.uicPart = desc.part ?? desc.kind;
        root.dataset.uicRect = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
        delete root.dataset.uicFocus;
        root.style.position = "absolute";
        setBox(root, r);
        root.style.setProperty("--drift", `${+(((desc.scroll ?? 0) * 0.5) % 90).toFixed(2)}px`);
        ensureCyberCubes(root);
        return;
    }
    root.replaceChildren();
    root.style.cssText = "";
    root.dataset.uicPart = desc.part ?? desc.kind;
    root.dataset.uicRect = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
    // the model's one cursor (a descriptor with `focus`) carries data-uic-focus; its decorations never do (story 3.4 / 4.2)
    if (desc.focus) root.dataset.uicFocus = "1";
    else delete root.dataset.uicFocus;
    root.style.position = "absolute";
    switch (desc.kind) {
        case "wash":
            root.className = desc.cls === "uic-glow-stage" ? "uic-part uic-glow-stage" : "uic-part uic-dim"; setBox(root, r); break;
        case "plate": {
            // C9: the edge is a hairline (1.5 design px) all round, not the game's thick frame; the body sits 1.5 px in on every side
            const hair = Math.max(1, Math.round(1.5 * ed.d));
            const sh = plateShape(desc.shape, r.width, r.height, ed.d, hair, Math.max(1, Math.round(1 * ed.d)), desc.underEdge);
            const edgeCol = desc.edge ?? "transparent", bodyCol = desc.body ?? null;
            const tone = plateTone(edgeCol);
            const sh0 = desc.shadow ?? 0;
            const lifted = sh0 !== 0 && tone !== "empty";   // C9: an empty slot is a dim flat plate, no ledge under it
            root.className = `uic-part uic-box uic-plate tone-${tone}${lifted ? " uic-shadowed uic-alloy" : ""}`;
            setBox(root, r);
            if (lifted) {
                root.style.setProperty("--sx", px(sh0 * ed.d));
                root.style.setProperty("--sy", px(sh0 * ed.d));
                root.style.setProperty("--ledge", px((tone === "focus" ? 6 : 5) * ed.d));
                root.style.setProperty("--blur", px(14 * ed.d));
                root.style.setProperty("--pl-ledge", tone === "focus" ? "var(--c-focus-ledge)" : "var(--c-ledge)");
            }
            const edge = el("uic-fill uic-edge", root);
            edge.style.cssText = `left:0;top:0;width:${px(r.width)};height:${px(r.height)};clip-path:${sh.outer}`;
            if (tone === "plain") edge.style.background = edgeCol;
            else edge.style.setProperty("--pl-edge", edgeCol);
            // the plate body: the edge colour shows round it; a toned plate without a shaped body gets a hairline-inset body so the
            // gradient (C9 .pl / .pl.on / .pl.empty) can be drawn and plain plates keep their flat colour as before
            const bodyShape = sh.box ? { l: sh.box.l, t: sh.box.t, w: r.width - sh.box.l - sh.box.r, h: r.height - sh.box.t - sh.box.b, clip: sh.inner } : null;
            const solidRect = desc.shape === "rect" && bodyCol === null;
            const inset = !solidRect && tone !== "plain" && r.width > 2 * hair && r.height > 2 * hair
                ? { l: hair, t: hair, w: r.width - 2 * hair, h: r.height - 2 * hair, clip: plateShape(desc.shape, r.width - 2 * hair, r.height - 2 * hair, ed.d, hair, ed.e2, desc.underEdge).outer }
                : null;
            const b = bodyShape && (bodyCol || tone !== "plain") ? bodyShape : inset;
            if (b) {
                const body = el("uic-fill uic-body", root);
                body.style.cssText = `left:${px(b.l)};top:${px(b.t)};width:${px(b.w)};height:${px(b.h)};clip-path:${b.clip}`;
                if (bodyCol) body.style.setProperty("--pl-body", bodyCol);
                body.style.setProperty("--bevel", px(Math.max(1, 1.5 * ed.d)));
            }
            break;
        }
        case "balloon": {
            // Concept B C6: smooth rounded pure-white comic speech balloon with crisp electric-cyan stroke & seamless tail
            root.className = "uic-part uic-box uic-balloon";
            setBox(root, r);
            if (desc.shadow) { root.classList.add("uic-shadowed"); root.style.setProperty("--sx", px(desc.shadow * ed.d)); root.style.setProperty("--sy", px(desc.shadow * ed.d)); }
            // ETS item 9: a balloon part always carries its rect and its inner rect (base.balloonPart)
            const kx = desc.rect!.w ? r.width / desc.rect!.w : 0, ky = desc.rect!.h ? r.height / desc.rect!.h : 0;
            const b = { l: desc.inner!.x * kx, t: desc.inner!.y * ky, w: desc.inner!.w * kx, h: desc.inner!.h * ky };
            const tl: UiBalloonTail | null = desc.tail ? { side: desc.tail.side, b0: desc.tail.b0 * kx, b1: desc.tail.b1 * kx, tip: [desc.tail.tip[0] * kx, desc.tail.tip[1] * ky] } : null;
            const rad = Math.min(20 * ed.d, b.w / 2, b.h / 2);
            const sw = Math.max(2, Math.round(3 * ed.d));
            const f = (n: number) => +n.toFixed(2);
            let tailPoly = "";
            if (tl) {
                const top = tl.side === "top";
                const b0 = Math.max(b.l + rad * 0.5, Math.min(tl.b0, tl.b1));
                const b1 = Math.min(b.l + b.w - rad * 0.5, Math.max(tl.b0, tl.b1));
                const by = top ? b.t + sw : b.t + b.h - sw;
                if (b1 - b0 >= 3) tailPoly = `<polygon points="${f(b0)},${f(by)} ${f(tl.tip[0])},${f(tl.tip[1])} ${f(b1)},${f(by)}"/>`;
            }
            const rectSvg = `<rect x="${f(b.l + sw / 2)}" y="${f(b.t + sw / 2)}" width="${f(Math.max(0, b.w - sw))}" height="${f(Math.max(0, b.h - sw))}" rx="${f(rad)}" ry="${f(rad)}"/>`;
            const fill = el("uic-fill", root);
            fill.style.cssText = `left:0;top:0;width:${px(r.width)};height:${px(r.height)};`;
            fill.innerHTML = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 ${f(r.width)} ${f(r.height)}" style="display:block;overflow:visible">`
                + `<g fill="${desc.edge}" stroke="${desc.edge}" stroke-width="${f(sw * 2)}" stroke-linejoin="round">${rectSvg}${tailPoly}</g>`
                + `<g fill="${desc.body}" stroke="none">${rectSvg}${tailPoly}</g>`
                + `</svg>`;
            break;
        }
        case "wall": {
            root.className = "uic-part uic-wall"; setBox(root, r);
            root.style.clipPath = plateShape(desc.shape ?? "wall", r.width, r.height, ed.d, ed.e1, ed.e2).outer;
            if (desc.color) root.style.background = desc.color;
            break;
        }
        case "stripes": {
            // the alloy backdrop: a deep radial field (C9 1) with faint light pillars and crystal shards drawn by frame.css; the game's own
            // scroll counter only drifts it (a focused list still moves the field a little, as before)
            root.className = "uic-part uic-stripes uic-field"; setBox(root, r);
            root.style.setProperty("--drift", `${+(((desc.scroll ?? 0) * 0.5) % 90).toFixed(2)}px`);
            break;
        }
        case "band": {
            // the footer band: edge top and bottom, orange tab top-left, two dividers (C2)
            root.className = "uic-part uic-box uic-band"; setBox(root, r);
            if (desc.shadow) { root.classList.add("uic-shadowed"); root.style.setProperty("--sx", "0px"); root.style.setProperty("--sy", px(desc.shadow * ed.d)); }
            const e = ed.e1, h = r.height;
            const add = (css: string) => { const d = el("uic-fill", root); d.style.cssText = css; return d; };
            add(`left:0;top:0;width:${px(r.width)};height:${px(h)};background:${desc.edge}`);
            add(`left:0;top:${px(e)};width:${px(r.width)};height:${px(h - 2 * e)};background:${desc.body}`);
            if (desc.tabW) add(`left:0;top:0;width:${px(desc.tabW * ed.u)};height:${px(e)};background:var(--c-orange)`);
            for (const dxn of desc.dividers ?? []) add(`left:${px(dxn * ed.u)};top:${px(e)};width:${px(e)};height:${px(h - 2 * e)};background:var(--c-under)`);
            break;
        }
        case "bar": {
            root.className = "uic-part uic-box"; setBox(root, r);
            const slant = desc.slant ? `clip-path:polygon(0 0,100% 0,calc(100% - ${px(desc.slant * ed.d)}) 100%,0 100%);` : "";
            const track = el("uic-bar-track", root);
            // Concept B crisp rounded pill track in deep royal cobalt
            track.style.cssText = `left:0;top:0;width:${px(r.width)};height:${px(r.height)};background:${desc.track};box-shadow:var(--c-track-inset);border-radius:${px(Math.max(3, r.height / 2))};overflow:hidden;${slant}`;
            // ETS item 9: a bar part always carries its ratio (base.cardBar / hudBar)
            const fillW = barFill(desc.ratio!, r.width);
            const fill = el("uic-bar-fill", track);
            // dir "rtl": the fill keeps the bar's right end (the battle's enemy HP bar shrinks towards its right anchor)
            fill.style.cssText = `${desc.dir === "rtl" ? `left:${px(r.width - fillW)};transform-origin:right center;` : ""}width:${px(fillW)};background:${barFillPaint(desc.color)};transition:width 450ms cubic-bezier(.16,1,.3,1),${desc.dir === "rtl" ? "left 450ms cubic-bezier(.16,1,.3,1)," : ""}background-color 220ms linear;border-radius:${px(Math.max(2, r.height / 2))};`;
            if (desc.segs) {
                fill.style.boxShadow = `inset 0 ${px(Math.max(1, 1 * ed.d))} 0 rgba(255,255,255,.35)`;
                const step = r.width / desc.segs;
                for (let i = 1; i < desc.segs; i++) {
                    const cut = el("uic-bar-cut", track);
                    cut.style.cssText = `position:absolute;top:0;bottom:0;left:${px(Math.round(step * i))};width:${px(Math.max(1, ed.d))};background:rgba(255,255,255,.22);`;
                }
            }
            root.dataset.uicFill = String(fillW);
            if (desc.state) root.dataset.hpState = desc.state;
            break;
        }
        case "corners": {
            // four corner brackets around a plate (the selected / locked portrait): bracket length 5 native, edge thick, gold with a soft glow
            root.className = "uic-part uic-corners uic-glow"; setBox(root, r);
            const t = ed.e1, len = Math.round(5 * ed.u), w = r.width, h = r.height;
            const add = (css: string) => { const d = el("uic-fill", root); d.style.cssText = `background:${desc.color};${css}`; };
            for (const [l, tp] of [[0, 0], [w - len, 0], [0, h - t], [w - len, h - t]] as const) add(`left:${px(l)};top:${px(tp)};width:${px(len)};height:${px(t)};box-shadow:0 0 ${px(4 * ed.d)} ${desc.color};`);
            for (const [l, tp] of [[0, 0], [w - t, 0], [0, h - len], [w - t, h - len]] as const) add(`left:${px(l)};top:${px(tp)};width:${px(t)};height:${px(len)};box-shadow:0 0 ${px(4 * ed.d)} ${desc.color};`);
            break;
        }
        case "bracket": {
            // SORT swap bracket: a bar down the right side, an arm to each arrow, arrow heads pointing left (at the two portraits)
            root.className = "uic-part uic-bracket uic-shadowed"; setBox(root, r);
            root.style.setProperty("--sx", px(4 * ed.d)); root.style.setProperty("--sy", px(4 * ed.d));
            const path = bracketPath(r.width, r.height, ed.u, (desc.arrows ?? []).map((a) => a * ed.u));
            root.innerHTML = `<svg aria-hidden="true" width="${Math.round(r.width)}" height="${Math.round(r.height)}" viewBox="0 0 ${Math.round(r.width)} ${Math.round(r.height)}" style="display:block"><path d="${path}" style="fill:${desc.color}"/></svg>`;
            break;
        }
        case "orb": {
            // Concept B cursor: punchy sunflower-yellow right-pointing triangle with subtle cool-cobalt drop shadow.
            root.className = "uic-part uic-orb"; setBox(root, r);
            const w = r.width, h = r.height, tw = Math.min(w, 22 * ed.d) || w, th = Math.min(h * 0.42, 24 * ed.d) || h;
            const cy = h / 2, x0 = Math.max(0, (w - tw) / 2);
            root.innerHTML = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 ${w} ${h || 1}" preserveAspectRatio="none" style="display:block;overflow:visible">`
                + `<polygon points="${x0},${cy - th / 2} ${x0 + tw},${cy} ${x0},${cy + th / 2}" fill="var(--c-orb-hi)" stroke="var(--c-orb-deep)" stroke-width="${Math.max(1, 1.2 * ed.d)}" stroke-linejoin="round"/>`
                + `</svg>`;
            break;
        }
        case "ringGauge": {
            // Concept B concentric electric-cyan & pure-white ring gauge
            root.className = "uic-part uic-gauge"; setBox(root, r);
            if (desc.dial) { root.innerHTML = dialSvg(desc.key, desc.hp ?? 0, desc.mp ?? 0); root.dataset.uicHp = String(desc.hp); root.dataset.uicMp = String(desc.mp); break; }
            const hpA = Math.round(((desc.hp ?? 0) as number) * 1000) / 10, mpA = Math.round(((desc.mp ?? 0) as number) * 1000) / 10;
            const ring = (rad: number, wdt: number, colour: string, pct: number, track: string) =>
                `<circle cx="50" cy="50" r="${rad}" fill="none" style="stroke:${track};stroke-width:${wdt}"/>`
                + `<circle cx="50" cy="50" r="${rad}" pathLength="100" fill="none" transform="rotate(-90 50 50)" stroke-linecap="round"`
                + ` style="stroke:${colour};stroke-width:${wdt};stroke-dasharray:${pct} 100"/>`;
            root.innerHTML = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet" style="display:block">`
                + `<circle cx="50" cy="50" r="46" style="fill:var(--c-body);stroke:var(--c-live);stroke-width:3"/>`
                + ring(38.5, 6, "var(--c-hp)", hpA, "var(--c-ring-trk)")
                + ring(29.5, 4.5, "var(--c-mpbar)", mpA, "var(--c-ring-trk)")
                + `</svg>`;
            root.dataset.uicHp = String(hpA); root.dataset.uicMp = String(mpA);
            break;
        }
        case "crest": {
            // Concept B element crest: crisp circular colored element badge inside a clean light rounded pill
            root.className = "uic-part uic-crest"; setBox(root, r);
            const hx = Math.min(r.height, r.width), ins = Math.max(1, Math.round(1.5 * ed.d));
            const rad = px(Math.round(hx / 2));
            const edge = el("uic-fill uic-crest-edge", root);
            edge.style.cssText = `left:0;top:0;width:${px(hx)};height:${px(r.height)};border-radius:${rad};background:${desc.el};`;
            const body = el("uic-fill uic-crest-body", root);
            body.style.cssText = `left:${px(ins)};top:${px(ins)};width:${px(hx - 2 * ins)};height:${px(r.height - 2 * ins)};border-radius:${rad};background:${crestDeep(desc.el ?? "")};`;
            if (desc.label || desc.value) {
                const gem = el("uic-crest-gem", root);
                const gs = Math.max(4, Math.round(hx * 0.56));
                gem.style.cssText = `left:${px(hx / 2 - gs / 2)};top:${px(r.height / 2 - gs / 2)};width:${px(gs)};height:${px(gs)};border-radius:50%;background:${desc.el};`;
            }
            if (desc.label) {
                const l = el("uic-crest-label", root, "span");
                l.textContent = desc.label;
                l.style.cssText = `position:absolute;left:${px(hx + 9 * ed.d)};top:50%;transform:translateY(-50%);font-family:${FACE.label};font-weight:700;font-size:${px(12 * ed.d)};letter-spacing:${px(1.4 * ed.d)};line-height:1;color:var(--c-ink);white-space:nowrap;`;
            }
            if (desc.value) {
                const v = el("uic-crest-value", root, "span");
                v.textContent = desc.value;
                v.style.cssText = `position:absolute;right:0;top:50%;transform:translateY(-50%);font-family:var(--f-num);font-weight:700;font-size:${px(13 * ed.d)};line-height:1;color:var(--c-num);white-space:nowrap;`;
            }
            break;
        }
        case "svg": {
            // a path in native units (desc.vw x desc.vh) stretched onto the snapped rect
            root.className = "uic-part uic-svg"; setBox(root, r);
            root.innerHTML = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 ${desc.vw} ${desc.vh}" preserveAspectRatio="none" style="display:block"><path d="${desc.d}" style="fill:${desc.fill}${desc.rule ? `;fill-rule:${desc.rule}` : ""}"/></svg>`;
            break;
        }
        case "chevron": {
            root.className = "uic-part uic-chevron"; setBox(root, r);
            root.innerHTML = chevronSvg(desc.fill);
            break;
        }
        case "icon": {
            root.className = "uic-part uic-icon"; setBox(root, r);
            // ETS item 9: an icon part is only made for a token that has a badge (base.tokenLine)
            root.innerHTML = desc.svg!;
            break;
        }
        case "text": {
            const family = desc.role === "label" ? FACE.label : FACE.text;
            const weight = desc.role === "label" ? 700 : desc.role === "number" ? 700 : 600;
            // ETS item 9: a text part always carries its role, text and sizes (base.textPart)
            root.className = `uic-part ${ROLES[desc.role!] ?? ROLES.body}${desc.cls ? " " + desc.cls : ""}`;
            const size = desc.sizeDp! * ed.d * Math.abs(g.sy), line = desc.lineDp! * ed.d * Math.abs(g.sy), sp0 = (desc.spacingDp ?? 0) * ed.d;
            const maxW = desc.maxDp ? desc.maxDp * ed.d * Math.abs(g.sx) : 0;
            const measureRun = (sz: number, sp: number) => measureText(desc.text!, family, weight, sz, sp);
            const fit0 = fitRun(measureRun, size, sp0, maxW);
            // HUD text is never under minPx on screen: the fit may not shrink below it (a run that then spills reports uicFits 0)
            const floored = Math.max(fit0.size, desc.minPx ?? 0);
            const fit = floored === fit0.size ? fit0 : { size: floored, spacing: 0, fits: !(maxW > 0) || measureRun(floored, 0) <= maxW };
            root.textContent = desc.text!;
            root.dataset.uicText = desc.text;
            root.dataset.uicFits = fit.fits ? "1" : "0";
            const s = root.style;
            s.position = "absolute";
            s.fontSize = `${+fit.size.toFixed(2)}px`; s.lineHeight = px(line); s.height = px(line); s.letterSpacing = `${+fit.spacing.toFixed(2)}px`;
            if (desc.color) s.color = desc.color;
            s.top = px(r.top);
            s.left = px(r.left);
            if (desc.align === "right" || desc.align === "center") { s.width = px(r.width); s.textAlign = desc.align; }
            break;
        }
        case "type": {
            root.className = "uic-part uic-type" + (desc.color ? "" : " uic-outline");
            // ETS item 9: a type part always carries its text and size (base.typeWord)
            let size = desc.sizeDp! * ed.d * Math.abs(g.sy), sp = (desc.spacingDp ?? 0) * ed.d;
            if (desc.fit && !desc.vertical) {
                // a watermark that must stay inside its box (the home wall): shrink size and spacing (down to half) until it fits the rect width
                const wide = (sz: number, sg: number) => measureText(desc.text!, FACE.label, 800, sz, sg);
                let k = 1;
                while (k > 0.5 && wide(size * k, sp * k) > r.width) k -= 0.02;
                size *= k; sp *= k;
                root.dataset.uicFits = wide(size, sp) <= r.width + 0.5 ? "1" : "0";
            }
            root.textContent = desc.text!;
            root.dataset.uicText = desc.text;
            // Concept B editorial watermark: bold italic filled typography in translucent cobalt/white
            const ink = desc.color ? `color:${desc.color};` : `color:var(--c-type);`;
            root.style.cssText = `position:absolute;left:${px(r.left)};top:${px(r.top)};font-family:${FACE.label};font-weight:800;font-style:italic;font-size:${+size.toFixed(2)}px;line-height:${+size.toFixed(2)}px;letter-spacing:${+sp.toFixed(2)}px;${ink}${desc.vertical ? "writing-mode:vertical-rl;" : ""}`;
            break;
        }
        default:
            break;
    }
}
