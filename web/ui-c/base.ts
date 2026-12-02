// web/ui-c/base.js -- look C kit: the base components, defined ONCE. Every composer (home, pages, lists, generic) builds its parts
// with these; a screen that needs a variant passes an option, it never copies the descriptor. Pure: native rects in, descriptors out.
//   textPart     a DOM text run (label / number / body)
//   plate        a C frame or plate (chamfer shapes from parts.js), edge + body + drop shadow
//   rule         a flat bar (dividers, tabs on bands, connectors)
//   rowPlate     a list row: plain (obsidian plate) or focused (amber blade, gold ink, ENTER hint)
//   cursor       the gold orb on its amber bracket, in the pose of the game's cursor glyph (hidden pose = nothing)
//   corners      the focus corners around a picture / card / grid cell (gold, soft glow)
//   cardBar      a card / list bar (track + fill); triangle = the small orange scroll / value arrow (the game's ◀ ▶ ▲ ▼)
//   chip         a small slanted chip (L1 / R1, page plates)
//   elementChip  a stat / resistance chip, with the C9 element colour cap (ELEMENTS)
//   stripes      the scrolling diamond backdrop (the game's own scroll counter)
//   typeWord     the big faint word behind a page
//   tokenLine    one text line with its button badge (the game's [triangle] / [circle] ... tokens)
//   messageBand  the C9 9 system band (navy body, orange rule tab, left slab when it bleeds); bandLine = its text line
//   balloonPart  the C6 speech balloon (chamfered body + tail, parts.js balloonShape); moreArrow = the orange "more" double arrow
//   ringFrame    the C8 close-up bezel -- the one C8 helper still called (web/ui-c/battlehud.ts, the user's box kept as decided)
//   ringGauge    a small party HP / MP ring gauge (rings on the party cards)
//   crest        an element crest: hex badge, element edge over a deep tint, glowing gem, label + value
import { applyRel } from "./geometry.js";
import { MIN_TEXT_PX } from "./text.js";
import { CURSOR_POSES, splitTokens, hasBadge, badgeSvg } from "./icons.js";
import type { UiBalloonTail, UiDockOpts, UiMatrix, UiPart, UiPlateOpts, UiPopOpts, UiRect, UiRingOpts, UiRingShape, UiRingValues, UiRingVariant, UiRun, UiTextOpts } from "./types.js";

export const N = (designPx: number | undefined) => designPx! / 3;             // design px (3 per native) -> native units
export const ID: UiMatrix = Object.freeze({ a: 1, d: 1, e: 0, f: 0 });

/** A text run. `o` = { color, align, spacing, maxDp, rel }. Labels get 2 dp letter spacing by default. */
export const textPart = (key: string, role: string, str: string, rect: UiRect, sizeDp: number, lineDp: number, o: UiTextOpts = {}): UiPart => ({
    key, kind: "text", layer: "text", role, text: str, rect, sizeDp, lineDp,
    color: o.color ?? null, align: o.align ?? "left", spacingDp: o.spacing ?? (role === "label" ? 2 : 0), maxDp: o.maxDp ?? 0,
    sx: o.rel?.a ?? 1, sy: o.rel?.d ?? 1, ...(o.cls ? { cls: o.cls } : {}), ...(o.minPx ? { minPx: o.minPx } : {}),
});

/** A plate. o = { shape ("ch"), edge, body, shadow (6), layer ("under"), underEdge }. */
export const plate = (key: string, part: string, rect: UiRect, rel = ID, o: UiPlateOpts = {}): UiPart => ({
    key, kind: "plate", part, layer: o.layer ?? "under", rect, shape: o.shape ?? "ch",
    edge: o.edge ?? "var(--c-edge)", ...(o.body !== undefined ? { body: o.body } : { body: "var(--c-body)" }),
    shadow: o.shadow ?? 6, ...(o.underEdge ? { underEdge: o.underEdge } : {}), sx: rel.a, sy: rel.d,
});

/** The C4 title tab ("Digivolve", "Equip", a window title): 390 x 46 dp, slanted right end; the title 36 dp in, Oxanium 24 / 34. */
export const TAB = Object.freeze({ w: N(390), h: N(46), inset: N(36), sizeDp: 24, lineDp: 34 });

/** A title tab plate (C4 #2c2c8a by default; o.edge = another tab colour, o.part = another part name). */
export const tabPlate = (key: string, rect: UiRect, rel = ID, o: UiPlateOpts = {}) => plate(key, o.part ?? "tab", rect, rel, { shape: "tab", edge: o.edge ?? "var(--c-focus)", layer: o.layer });

/** The title of a tab: the game's run `m`, never on the slant (at least TAB.inset in), centred in the tab (`tab` native, before `rel`). */
export function tabTitle(key: string, m: UiRun, tab: UiRect, rel = ID) {
    const x = Math.max(m.x, tab.x + TAB.inset), w = Math.max(8, tab.x + tab.w - x);
    return textPart(key, "label", m.text, applyRel({ x, y: tab.y + (tab.h - N(TAB.lineDp)) / 2, w, h: N(TAB.lineDp) }, rel), TAB.sizeDp, TAB.lineDp, { color: "var(--c-gold)", rel, maxDp: Math.max(40, Math.round(w * 3 - 40)), cls: "uic-on-focus" });
}

/**
 * The C5 confirm box (Buy / No, Yes / No, Sell / No ...): rows 40 dp tall on the game's own pitch; the focused row pushed out to 24 dp
 * from the box's left edge, plain rows from 60 dp; the chevron 10 dp into the focused row; labels Oxanium 26 / 40.
 */
export const CONFIRM = Object.freeze({ onIn: N(24), plainIn: N(60), rowH: N(40), chevIn: N(10), sizeDp: 26, lineDp: 40 });

/** A flat bar in one colour. */
export const rule = (key: string, rect: UiRect, color: string, rel = ID, layer = "under", part = "rule"): UiPart => ({ key, kind: "plate", part, layer, rect, shape: "rect", edge: color, shadow: 0, sx: rel.a, sy: rel.d });

/** Colours of a focused vs plain row: the focused row's label is gold on the amber blade (never dark ink). */
export const ROW_INK = Object.freeze({ on: "var(--c-focus)" });

/** Focused-row options: `hint` = the small "ENTER" hint at the row's right edge (rows only, never cells). */
export interface UiRowOpts {
  hint?: boolean | undefined;
}

/**
 * A list row plate: plain = an obsidian plate on its under-edge; `on` = the focused row, the C9 amber blade (shape "bl") pushed out as
 * the game already places it, its label gold (ROW_INK) and a small "ENTER" hint at its right (rows only; a cell passes part "cell").
 * `under` = another under-edge colour for a plain row that stands out (the skill row of a Digivolve sheet).
 */
export const rowPlate = (key: string, rect: UiRect, on: boolean, rel = ID, part = "row", under: string = "var(--c-under)", o: UiRowOpts = {}): UiPart =>
    on
        ? { ...plate(key, part, rect, rel, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }), hint: o.hint ?? part === "row" }
        : plate(key, part, rect, rel, { shape: "row", edge: under, body: "var(--c-body)" });

/**
 * The cursor's own box in native units: the orb (a gold ball, ~7 native across) on an amber bracket 68 design px tall (C9 3). The pose
 * squashes the bracket, never the orb.
 */
export const CURSOR = Object.freeze({ w: N(24), h: N(68) });

/**
 * The cursor: a gold orb on a short amber bracket, in the pose of the game's cursor glyph `glyph` (the game swaps four glyphs on its own
 * timer; hidden pose = no part). The orb keeps its size, the bracket takes the pose ([enter] full, [select] flat / half). Returns the
 * descriptor or null.
 */
export function cursor(key: string, glyph: string, cx: number, cy: number, rel = ID, fill: string = ROW_INK.on): UiPart | null {
    const pose = CURSOR_POSES[glyph] ?? CURSOR_POSES["[enter]"];
    if (!pose || pose.hidden) return null;
    const w = CURSOR.w * pose.sx, h = CURSOR.h * pose.sy;
    return { key, kind: "orb", part: "cursor", layer: "over", rect: applyRel({ x: cx - w / 2, y: cy - h / 2, w, h }, rel), fill, sx: rel.a, sy: rel.d };
}

/** The C card bar (party cards, info cards, the GLOSSARY strength bars): recessed trough, gradient fill at `ratio` (0..1), easing 450 ms.
 *  `rect` is already through `rel`. */
export const cardBar = (key: string, rect: UiRect, ratio: number, color = "var(--c-hp)", rel = ID, segs = 0): UiPart => ({
    key, kind: "bar", part: "cardBar", layer: "over", rect, ratio, track: "var(--c-track)", color, sx: rel.a, sy: rel.d, ...(segs ? { segs } : {}),
});

/** The scroll / value arrows (the game's ◀ ▶ ▲ ▼ glyphs): a small solid orange triangle centred on (cx, cy) native, `dir` = its point. */
/** The game's page-key words (shoulder buttons) that look C turns into a page chip. One test for every screen. */
export const PAGE_KEY = /^(L1|R1|L2|R2)$/;

export const TRIANGLE = Object.freeze({ "◀": "left", "▶": "right", "▲": "up", "▼": "down" });
const TRI_PATH: Readonly<Record<string, string> & { right: string; }> = Object.freeze({ left: "M12 0V12L0 6Z", right: "M0 0V12L12 6Z", up: "M0 12H12L6 0Z", down: "M0 0H12L6 12Z" });
export const triangle = (key: string, cx: number, cy: number, dir: string, rel = ID, fill = "var(--c-focus)"): UiPart => ({
    key, kind: "svg", part: "arrow", layer: "over", vw: 12, vh: 12, d: TRI_PATH[dir] ?? TRI_PATH.right, fill,
    rect: applyRel({ x: cx - 3, y: cy - 3, w: 6, h: 6 }, rel), sx: rel.a, sy: rel.d,
});

/** Focus corners around a rect (already in native units, through the matrix): gold with a soft glow. */
export const corners = (key: string, rect: UiRect, color = "var(--c-focus)", rel = ID, part = "selection"): UiPart => ({ key, kind: "corners", part, layer: "over", rect, color, sx: rel.a, sy: rel.d });

/** A small slanted chip (L1 / R1 page keys, small plates) drawn as an alloy keycap. `on` = the game draws the key's arrow (bright). */
export const chip = (key: string, rect: UiRect, rel = ID, o: UiPlateOpts = {}) => plate(key, o.part ?? "pageChip", rect, rel, { shape: "chip", edge: o.edge ?? "var(--c-key-edge)", body: o.body ?? "var(--c-key-body)", shadow: 0, layer: o.layer ?? "over" });

/** The seven element colours of the C9 chips, in the order of the game's resistance rows (fire, water, ice, wind, thunder, machine, dark). */
export const ELEMENTS = Object.freeze(["fire", "water", "ice", "wind", "thunder", "machine", "dark"].map((k) => `var(--c-el-${k})`));

/** The element names, in the same order (a crest takes a name or a colour token). */
export const ELEMENT_KEYS = Object.freeze(["fire", "water", "ice", "wind", "thunder", "machine", "dark"]);

/** The colour token of an element: a bare name ("fire") becomes its token, anything already a colour is kept. */
export const elColour = (el: string) => (/^(var\(|#|rgb|hsl)/.test(el) ? el : `var(--c-el-${el})`);

/**
 * A party ring gauge (C9 6, hud-PartyRadialHUD): the HP outer ring and the MP inner ring over an obsidian disc with a thin bezel, drawn
 * round whatever box it is given. `hpRatio` / `mpRatio` are 0..1 (clamped). `o.part` = another part name. Pure descriptor; parts.js draws
 * it. The game's own party cards keep their bar layout — this is for the compact ring rows.
 */
export const ringGauge = (key: string, rect: UiRect, hpRatio: number, mpRatio: number, rel = ID, o: { part?: string; dial?: boolean } = {}): UiPart => ({
    key, kind: "ringGauge", part: o.part ?? "ringGauge", layer: "over", rect, ...(o.dial ? { dial: true } : {}),
    hp: Math.max(0, Math.min(1, hpRatio)), mp: Math.max(0, Math.min(1, mpRatio)), sx: rel.a, sy: rel.d,
});

/**
 * An element crest (C9 7): a hex badge of the element colour over a deep tint, a small glowing diamond, the label in Oxanium 12 with
 * .16 em tracking and the value in mono at the right edge. `element` is an element name ("fire") or a colour token; `label` / `value`
 * are optional (a bare badge still draws). Pure descriptor; parts.js draws the badge.
 */
export const crest = (key: string, rect: UiRect, element: string, label = "", value = "", rel = ID): UiPart => ({
    key, kind: "crest", part: "crest", layer: "over", rect, el: elColour(element), label, value, sx: rel.a, sy: rel.d,
});

/**
 * A stat / element chip: without `cap` the plain alloy chip body (10 dp chamfer); with `cap` (an element colour or name) the element crest
 * of the C9 kit. Returns the descriptor (a crest is one part, a plain chip one plate).
 */
export function elementChip(key: string, rect: UiRect, cap: string | null = null, rel = ID) {
    if (cap) return [{ ...crest(key, rect, cap, "", "", rel), layer: "under" }];
    return [plate(key, "statChip", rect, rel, { shape: "chip", edge: "var(--c-chip)", body: null, shadow: 0 })];
}

/** The scrolling diamond field over the whole limit; `scroll` = the game's own counter (the call's x). */
export const stripes = (scroll: number, key = "backdrop.stripes", o: { light?: string; dark?: string } = {}): UiPart => ({ key, kind: "stripes", part: "backdrop", layer: "under", full: true, scroll, ...(o.light ? { light: o.light, dark: o.dark } : {}) });

/** The big faint word behind a page (Oxanium, `sizeDp` tall). `color` = a C variant (C3 bag uses a darker ink). */
export const typeWord = (key: string, text: string, rect: UiRect, rel = ID, sizeDp = 140, color: string | null = null, vertical = false, fit = false): UiPart => ({ key, kind: "type", part: "typeWord", layer: "under", text, rect, sizeDp, spacingDp: 6, sx: rel.a, sy: rel.d, ...(color ? { color } : {}), ...(vertical ? { vertical: true } : {}), ...(fit ? { fit: true } : {}) });

// ------------------------------------------------------------------------------------------------ messages (C6, C6b, C9 9)
/**
 * The message parts (C6 / C9 9). Band: full width, 4 dp edges, orange tab on its top edge up to 206 dp (= native 46 dp right of x 0),
 * the slanted dark slab left of the text (14 dp below the band top, 152 dp tall, 40 dp slant), text Plus Jakarta Sans 600 32 / 42.
 * Balloon: body #E6F0FB, edge #2A5A9A, name tab #0C5A8A 16 dp in and 4 native above the body, text 30 / 42 #0A2A6A, name Oxanium 22 / 34.
 * More arrow: the down double chevron, 20 x 30 dp.
 */
export const MSG = Object.freeze({
    bandDp: 32, bandLineDp: 42, tabEnd: N(46), tabH: N(4), slabTop: N(14), slabH: N(152),
    textDp: 30, textLineDp: 42, textIn: 2, nameDp: 22, nameLineDp: 34, tabIn: N(16), tabUp: 4, tabMinW: 60, tabH14: 14, nameIn: 6,
    moreW: N(20), moreH: N(30), tailWiden: 4,
});
export const MORE_PATH = "M0 0L10 10L20 0V6L10 16L0 6Z M0 14L10 24L20 14V20L10 30L0 20Z";

/** The "more" arrow (C9 9) centred in the native box the game's own marker occupies. */
export const moreArrow = (key: string, box: UiRect, rel = ID, fill = "var(--c-focus)"): UiPart => ({
    key, kind: "svg", part: "more", layer: "over", vw: 20, vh: 30, d: MORE_PATH, fill,
    rect: { x: box.x + box.w / 2 - MSG.moreW * rel.a / 2, y: box.y + box.h / 2 - MSG.moreH * rel.d / 2, w: MSG.moreW * rel.a, h: MSG.moreH * rel.d }, sx: rel.a, sy: rel.d,
});

/**
 * The message band (C9 9) on native `rect` (already through its matrix): edge top and bottom, navy body, drop shadow down. A band that
 * starts at the left screen edge also gets the orange tab on its top edge and the slanted slab left of the text (both bleed left).
 */
export function messageBand(key: string, rect: UiRect, rel: UiMatrix | undefined, out: UiPart[]) {
    out.push({ key, kind: "band", part: "msgBand", layer: "under", rect, edge: "var(--c-edge)", body: "var(--c-body)", shadow: 6, sx: rel!.a, sy: rel!.d });
    if (rect.x > 0.5 || rect.w < 1) return;
    out.push(plate(`${key}.slab`, "msgSlab", { x: 0, y: rect.y + MSG.slabTop * rel!.d, w: 0, h: Math.max(0, Math.min(MSG.slabH * rel!.d, rect.h - 2 * MSG.slabTop * rel!.d)) }, rel, { shape: "sr", edge: "var(--c-wall)", body: null, shadow: 0 }));
    out.push(rule(`${key}.tab`, { x: 0, y: rect.y, w: Math.min(MSG.tabEnd, rect.w), h: MSG.tabH * rel!.d }, "var(--c-orange)", rel, "under", "msgTab"));
}

/** A band text line: the game's run at its own pen, Plus Jakarta Sans 600 32 / 42, never wider than the band (`right` native). */
export const bandLine = (key: string, r: { text: string; x: number; y: number; }, right: number, rel = ID, o: UiTextOpts = {}) => textPart(key, "body", r.text,
    { x: r.x, y: r.y + 4.5 - N(o.lineDp ?? MSG.bandLineDp) / 2, w: Math.max(8, right - r.x), h: N(o.lineDp ?? MSG.bandLineDp) },
    o.sizeDp ?? MSG.bandDp, o.lineDp ?? MSG.bandLineDp, { rel, color: o.color ?? null, maxDp: Math.round(Math.max(8, right - r.x) * 3) });

/**
 * The C balloon (C6): one silhouette of body + tail. `body` = native rect, `tail` = { side: "top" | "bottom", b0, b1, tip: [x, y] }
 * (native, or null). The descriptor keeps both relative to its own rect (the bounding box), so the DOM side scales them with the rect.
 */
export function balloonPart(key: string, body: UiRect, tail: UiBalloonTail | null, rel = ID): UiPart {
    let x0 = body.x, y0 = body.y, x1 = body.x + body.w, y1 = body.y + body.h;
    if (tail) { x0 = Math.min(x0, tail.tip[0]); x1 = Math.max(x1, tail.tip[0]); y0 = Math.min(y0, tail.tip[1]); y1 = Math.max(y1, tail.tip[1]); }
    const rect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    return {
        key, kind: "balloon", part: "balloon", layer: "under", rect, edge: "var(--c-bln-edge)", body: "var(--c-bln-body)", shadow: 6,
        inner: { x: body.x - x0, y: body.y - y0, w: body.w, h: body.h },
        tail: tail ? { side: tail.side, b0: tail.b0 - x0, b1: tail.b1 - x0, tip: [tail.tip[0] - x0, tail.tip[1] - y0] } : null,
        sx: rel.a, sy: rel.d,
    };
}

/** Split a run into its first button badge token and the plain text. */
export function badgeText(str: string) {
    let txt = "", badge: string | null = null;
    for (const piece of splitTokens(str)) {
        if (piece.tok && hasBadge(piece.tok) && !badge) badge = piece.tok;
        else if (piece.txt) txt += piece.txt;
    }
    return { badge, txt: txt.trim() };
}

/** One text line that may start with a button token: round badge + text. (x, y) = top-left of the line, native. */
export function tokenLine(key: string, str: string, x: number, y: number, rel: UiMatrix, out: UiPart[], o: UiTextOpts = {}) {
    const sizeDp = o.sizeDp ?? 26, lineDp = o.lineDp ?? 36, role = o.role ?? "body";
    const { badge, txt } = badgeText(str);
    const lineN = N(lineDp);
    let tx = x;
    if (badge) { out.push({ key: `${key}.badge`, kind: "icon", part: "hintIcon", layer: "over", rect: applyRel({ x, y: y + (lineN - N(32)) / 2, w: N(32), h: N(32) }, rel), svg: badgeSvg(badge), sx: rel.a, sy: rel.d }); tx = x + N(44); }
    const w = o.right != null ? Math.max(8, o.right - tx) : (o.w ?? 150);     // o.right = the line's right edge (native); else o.w wide
    out.push(textPart(`${key}.text`, role, txt, applyRel({ x: tx, y, w, h: lineN }, rel), sizeDp, lineDp, { rel, maxDp: w * 3, color: o.color ?? null }));
}

// ------------------------------------------------------------------------------------------------ full-screen pages (C7)
/**
 * The C7 family C colours (name entry keyboard): window edge / body, key edge / body / ink, the empty key, the focused name slot, the
 * button body. One table; every key, slot and button takes its colours from here.
 */
export const FAMILY_C = Object.freeze({
    edge: "var(--c-key-edge)", body: "var(--c-body)", keyEdge: "var(--c-key-edge)", keyBody: "var(--c-key-body)", keyInk: "var(--c-key-ink)",
    emptyEdge: "var(--c-key-empty-edge)", emptyBody: "var(--c-key-empty-body)", slotOn: "var(--c-focus-body)", slotInk: "var(--c-focus-hint)",
    stripe: "var(--c-c-stripe)", stripeDark: "var(--c-c-stripe-dark)", word: "var(--c-c-word)",
});

/** A family C window (C7: the alloy window, --c-live hairline edge, chamfer 24 / 22, drop shadow 6). */
export const cWindow = (key: string, rect: UiRect, rel = ID, o: UiPlateOpts = {}): UiPart => plate(key, o.part ?? "window", rect, rel, { shape: o.shape ?? "ch", edge: o.edge ?? "var(--c-live)", body: FAMILY_C.body, layer: o.layer });

// ------------------------------------------------------------------------------------------------ the battle HUD (C8)
/** C8 colours: cyan edge, navy body, the dark name slab / key box body, the bar track, the gauge well. */
export const HUD = Object.freeze({ edge: "var(--c-cyan)", body: "var(--c-hud-body)", slab: "var(--c-hud-slab)", track: "var(--c-hud-track)", well: "var(--c-hud-well)" });

/**
 * Concept B C8 close-up Face-Cam bezel: sleek thin rectangular electric-cyan & pure-white frame around `hole`
 * so the live 3D Digimon close-up shines cleanly through with zero heavy Alloy octagons.
 */
export function ringFrame(key: string, rect: UiRect, hole: UiRect, rel: UiMatrix, out: UiPart[]) {
    const W = rect.w, H = rect.h, c = N(4), e = N(2.5), ci = N(3);
    const hx = hole.x - rect.x, hy = hole.y - rect.y, hw = hole.w, hh = hole.h;
    const f = (n: number) => +n.toFixed(3);
    const poly = (pts: readonly (readonly [number, number])[]) => `M${pts.map(([x, y]) => `${f(x)} ${f(y)}`).join("L")}Z`;
    const outer = poly([[c, 0], [W, 0], [W, H - c], [W - c, H], [0, H], [0, c]]);
    const inner = poly([[e + ci, e], [W - e, e], [W - e, H - e - ci], [W - e - ci, H - e], [e, H - e], [e, e + ci]]);
    const win = poly([[hx, hy], [hx + hw, hy], [hx + hw, hy + hh], [hx, hy + hh]]);
    const r = applyRel(rect, rel);
    out.push({ key: `${key}.body`, kind: "svg", part: "ringBody", layer: "under", vw: W, vh: H, d: `${inner} ${win}`, rule: "evenodd", fill: "var(--c-body)", rect: r, sx: rel.a, sy: rel.d });
    out.push({ key: `${key}.edge`, kind: "svg", part: "ringEdge", layer: "under", vw: W, vh: H, d: `${outer} ${inner}`, rule: "evenodd", fill: "var(--c-live)", rect: r, sx: rel.a, sy: rel.d });
}

// ------------------------------------------------------------------------------------------------ the living ring (battle "dock" look)
/** A fraction 0..1 of `v` over `max` (a bad or empty max is 0), rounded to 4 places so the part signature only moves with the data. */
export const frac = (v: number | undefined, max: number) => (max > 0 ? Math.round(Math.min(1, Math.max(0, Number(v) / max)) * 1e4) / 1e4 : 0);

/** Ring sizes in design px (the C file, 3 per native unit): box side `vb`, the arcs' [radius, width], the core disc radius, the core text rows
 *  [x, y, w, lineHeight, size] inside the ring's own box. The numbers are the mock's dial (hud-PartyRadialHUD: outer .455, HP .372, MP .304, DV .248,
 *  core .218 of the box for the main dial; .355 / .278 / .228 for a small one) scaled to the viewBox. */
export const RING: Readonly<Record<UiRingVariant, UiRingShape>> = Object.freeze({
    main: Object.freeze<UiRingShape>({ vb: 360, dvR: 89.3, hp: [133.9, 17.8], mp: [109.4, 12.2], core: 78.5, ticks: 163.8,
        text: { nm: [90, 122, 180, 26, 21], lv: [145, 150, 30, 22, 16], lvn: [177, 150, 44, 22, 17], hn: [66, 173, 228, 40, 33], mn: [108, 216, 144, 24, 19] } }),
    mini: Object.freeze<UiRingShape>({ vb: 150, dvR: 0, hp: [53.3, 8], mp: [41.7, 5.5], core: 34.2, ticks: 68.3,
        text: { nm: [25, 47, 100, 16, 13.6], hn: [16, 63, 118, 19, 15], mn: [26, 84, 98, 15, 12.4] } }),
});

/** The ring as one part (parts.js builds it once and only moves the arcs afterwards). rect = native square. */
export const ringPart = (key: string, rect: { x: number; y: number; w: number; h: number; cx: number; cy: number; R: number; } | undefined, variant: UiRingVariant, v: UiRingValues, menu = false, o: UiRingOpts = {}): UiPart => ({
    key, kind: "ring", part: "ring", layer: "over", rect, variant, menu: !!menu,
    ...(o.tilt ? { tilt: o.tilt } : {}), ...(o.act ? { act: true } : {}), ...(o.struts ? { struts: o.struts } : {}), ...(o.real != null ? { real: o.real, eReal: o.eReal } : {}), ...(o.mpPrev != null ? { mpPrev: frac(Math.max(0, v.mp - o.mpPrev), v.maxMp) } : {}),
    hp: frac(v.hp, v.maxHp), mp: frac(v.mp, v.maxMp), dv: variant === "main" ? frac(v.gauge, v.maxGauge ?? 1000) : 0,
    dvFull: variant === "main" && Number(v.gauge) >= (v.maxGauge ?? 1000), down: !(Number(v.hp) > 0), sx: 1, sy: 1,
});

/** The core text of a ring (name, LV, HP and MP numbers), native rects inside `rect`; the text shrinks with the ring (rel). */
export function ringTexts(key: string, rect: { w: number; x: number; y: number; }, variant: UiRingVariant, v: UiRingValues, o: UiRingOpts = {}) {
    const g = RING[variant], u = rect.w / (g.vb / 3), rel = { a: u, d: u };
    const tilt = o.tilt;
    const row = (id: string, role: string, str: string, o: UiTextOpts = {}) => {
        // ETS item 9: the ids are the five rows the main ring carries; the mini ring is only asked for nm, hn, mn
        const [x, y, w, h, size] = g.text[id]!;
        return { ...textPart(`${key}.${id}`, role, str, { x: rect.x + x / 3 * u, y: rect.y + y / 3 * u, w: w / 3 * u, h: h / 3 * u }, size, h, { maxDp: w, rel, minPx: MIN_TEXT_PX, ...o }), ...(tilt ? { tilt } : {}) };
    };
    const hp = `${Math.round(v.hp)}/${Math.round(v.maxHp)}`, mp = `${Math.round(v.mp)}/${Math.round(v.maxMp)}`;
    const out = [row("nm", "label", String(v.name ?? ""), { align: "center", color: "var(--c-ink)", spacing: 0 })];
    if (variant === "main") {
        out.push(row("lv", "label", "LV", { color: "var(--c-lv)", spacing: 0 }), row("lvn", "number", String(v.level ?? ""), { color: "var(--c-focus)" }));
    }
    const mpShown = o.mpPrev != null ? `${Math.max(0, Math.round(v.mp - o.mpPrev))}/${Math.round(v.maxMp)}` : mp;
    out.push(row("hn", "number", hp, { align: "center", color: "var(--c-num)" }), row("mn", "number", mpShown, { align: "center", color: o.mpPrev != null ? "var(--c-hot-ink)" : "var(--c-mp)" }));
    return out;
}

// ------------------------------------------------------------------------------------------------ the command wheel (battle "Command Arc")
/**
 * The mock's canvas (hud-CommandArcMenu): the whole battle HUD is laid out in design px on a 1440 x 900 stage and mapped onto the real stage. One design px is
 * `designUnit(stage)` native units. A tall stage (a phone) is scaled by its width instead (1000 design px wide), so the HUD stays readable. `navDx` / `navDy` =
 * where the wheel's 580 x 360 box sits, from the main dial's centre.
 */
export const DESIGN = Object.freeze({ w: 1440, h: 900, tallW: 1000, navDx: -11, navDy: -265 });
export function designUnit(stage: { x0: number; y0: number; x1: number; y1: number; } | null | undefined): number {
    const S = stage ?? { x0: 0, y0: 0, x1: 320, y1: 240 }, W = S.x1 - S.x0, H = S.y1 - S.y0;
    return W / H >= 1.2 ? Math.min(W / DESIGN.w, H / DESIGN.h) : W / DESIGN.tallW;
}
/** The wheel's box: its top left in native and the design unit `n` (native per design px). */
export interface DockNav { x: number; y: number; n: number; }
/** The command wheel / the list as one part: `labels` = the game's words in row order, `on` = the focused index or -1, `nav` = the wheel box (see dockLayout). */
export const dockPart = (key: string, stage: { x0: number; y0: number; x1: number; y1: number; }, nav: DockNav, labels: readonly string[], on: number, o: UiDockOpts = {}): UiPart => {
    const S = stage ?? { x0: 0, y0: 0, x1: 320, y1: 240 }, rows = o.rows;
    return { key, kind: "dock", part: "dock", layer: "over", rect: { x: S.x0, y: S.y0, w: S.x1 - S.x0, h: S.y1 - S.y0 }, nav: { x: nav.x, y: nav.y }, n: nav.n,
        words: labels.map((t, i) => ({ t: String(t), ...(rows ? { chip: rows[i]!.chip ?? "", el: rows[i]!.el ?? "", r: rows[i]!.r ?? "", dis: !!rows[i]!.dis } : {}) })),
        on, ...(o.dvPct != null ? { dvPct: o.dvPct } : {}),
        ...(rows ? { list: true, title: o.title ?? "", pager: !!o.pager, idx: o.idx ?? 0, total: o.total ?? rows.length } : {}), sx: 1, sy: 1 };
};
/** The damage number that pops at a hit: shown while the game's own "N damage!" line is up; `side` = who was hit. The DOM plays the CSS pop once per element. */
export const popPart = (key: string, rect: UiRect, n: number | string, side: string, o: UiPopOpts = {}): UiPart => ({ key, kind: "pop", part: "pop", layer: "over", rect, n, side, o, evt: o.evt ?? "", sx: 1, sy: 1 });
/** The enemy plate (hud-EnemyTargetHUD): `rect` native, `dw` = its width in design px, `ratio` = HP over the maximum, `state` = ok | mid | low, `pips` = the party markers. */
export const foePart = (key: string, rect: UiRect, o: { name: string; level: string; hp: number; maxHp: number; ratio: number; state: string; dw: number; hot: boolean; pips: { state: number; active: boolean; }[]; }): UiPart => ({
    key, kind: "foe", part: "foe", layer: "over", rect, text: o.name, label: o.level, value: o.maxHp > 0 ? `${Math.round(o.hp)}/${Math.round(o.maxHp)}` : "", ratio: Math.round(o.ratio * 1e4) / 1e4, state: o.state, dw: o.dw, hot: o.hot, pips: o.pips, nb: true, sx: 1, sy: 1,
});
/** One node of the turn spine: `turn` = "now" | "next" | "later", `side` = "player" | "enemy", `letter` = the name's initial. */
export interface SpineNode { side: string; turn: string; letter: string; }
/** The turn spine (hud-TurnOrder): the caption over a vertical rail with the nodes top to bottom (the last one is acting now). */
export const spinePart = (key: string, rect: UiRect, nodes: SpineNode[]): UiPart => ({ key, kind: "spine", part: "spine", layer: "over", rect, label: "TURN", nodes, nb: true, sx: 1, sy: 1 });
/** The top-left plate (hud-TopLeft): `mode` = status (the game's line) | ambush (the opening line) | tech (the description under a crystal of the element) | desc (a description without a crystal); `dw` = the box's width in design px. */
export const tlPart = (key: string, rect: UiRect, mode: "status" | "ambush" | "tech" | "desc", text: string, dw: number, el = ""): UiPart => ({ key, kind: "tl", part: "tl", layer: "over", rect, mode, text, dw, ...(el ? { el } : {}), nb: true, sx: 1, sy: 1 });
