// Fusion Lab: WHOLE-CREATURE PALETTES. Pure maths, no page code.
// A fusion is one creature, so a palette is THREE colours, not one colour per colour family:
//   main        the body's colour: the torso's main skin, and every piece and part in the body's hue (the main skin of each piece first)
//   second      every piece and part in ANOTHER colour than the body: the next big colour of a piece (a belly, boots), a piece in another hue (a yellow
//               arm on a blue body), a big distinct part (wings, a shell, a cape) that stands apart from the body; grey armour on a coloured Digimon
//               becomes a metal tinted with the second colour (its own lightness and shading)
//   accent      ONE small, clear colour of the whole Digimon (trims, a belt, gems that are big enough): its hue, counted over all its families, 1.5..12% of the
//               Digimon (a saturated hue from 0.5%); a Digimon with no accent of its own lends its strongest small trim to the accent a palette makes
//   keep        eyes, small strong colours (gems, lamps), teeth, claws, small near-blacks, whites: left in their own colours
// Every colour family of every piece gets a role from MEASURED numbers: its share of the piece and of the Digimon, lightness, chroma and hue (OKLab).
// Families that are only a shade of an anchor (same hue neighbourhood, e.g. "blue 2" next to "blue", a dark plate next to the skin) keep their own
// light / chroma distance to their anchor and turn at most TONE_TURN degrees with it, so the shading of the piece survives and no palette adds a hue of
// its own: every palette shows main + second + accent (+ the kept eyes, gems, near-blacks and whites). A piece in another colour keeps its own lightness
// step to the body, so a dark wing stays a dark wing.
// The colour change itself is the same makeTransform as the pickers. The colour that a family really ends up with is measured and the colour handed to
// the transform is corrected until the measured colour is the wanted one; the main-skin colours of all pieces that share it then differ by less than
// MAIN_SPREAD_MAX (OKLab).
import { CONTRAST_MIN, PROTECT_CHROMA, PROTECT_DARK, PROTECT_LIGHT, TouchTools, deltaE, lchOf, oklabOf, rgbOfLch } from "./fusion-lab-palette.js";
import type { Lch, Palette, PaletteGroup, PaletteTouch, Suggestions, SkippedPalette, Targets } from "./fusion-lab-palette.js";
import { makeTransform } from "./fusion-lab-recolour.js";
import type { Rgb } from "./fusion-lab-recolour.js";

/** after a palette the main-skin colours of all pieces that share the main colour are this close (OKLab); a piece that keeps its own distance lands this close to its own colour */
export const MAIN_SPREAD_MAX = 0.04;
/** a dark family that covers at least this much of its piece, with colour in it, is the piece's skin (a dark green foot), not a near-black detail */
export const BIG_DARK_SHARE = 0.35;
export const BIG_DARK_CHROMA = 0.02;
/** chroma from this on = "has a colour" (a grey is below) */
export const COLOURFUL = 0.025;
/** a grey / low-colour family under this share of its piece is a detail (claws, metal, bone marks) and is left alone */
export const GREY_KEEP_SHARE = 0.12;
/** a colourful family within this many degrees of an anchor is a shade of it */
export const HUE_TONE = 50;
/** a family in another hue needs this share of its piece to be a second colour */
export const SECOND_SHARE = 0.08;
/** a big family (SECOND_SHARE of its piece or more) at least this many degrees and this much lighter / darker than the main skin is its own colour region (yellow boots on green legs), not a shade */
export const REGION_HUE = 25;
export const REGION_L = 0.12;
/** grey (chroma under COLOURFUL, near-blacks too) on more than this share of a piece: its main skin is its biggest family (the armour), grey or not */
export const GREY_MAIN_SHARE = 0.4;
/** a piece whose main skin is more than this many degrees from the torso's is a piece in another colour: it takes the second colour */
export const PIECE_TURN = 60;
/** big distinct parts (the piece's wings, or a part word of fusion-lab-colour-names.ts): another colour from REGION_HUE degrees or REGION_L lightness away from the body */
const BIG_PART = /^(wings?|wing membrane|shell|cape)$/i;
const BIG_PIECE = /^wings-/;
/** grey armour on a coloured Digimon: a metal tinted with the second colour, its own lightness, METAL_SHARE of the colour's chroma and at most METAL_C (OKLab) */
export const METAL_C = 0.045;
const METAL_SHARE = 0.6;
/** a grey Digimon's armour in a colour-wheel scheme, and the main colour of a palette made from a grey piece: a metal tinted this much */
export const METAL_MAIN_C = 0.06;
/** a second colour under this chroma is a neutral (cream, silver): a piece in another colour takes it as it is */
const NEUTRAL_C = 0.06;
/** a shade in a far hue from its anchor keeps its whole hue distance only while it is this dull (a bluish shadow on gold); a clearer one turns with its anchor */
const FAR_SHADE_C = 0.06;
/** a small strong colour (gem, eye, lamp): chroma from GEM_CHROMA, under GEM_SHARE of its piece, not in the hue of the piece's main skin: kept */
export const GEM_CHROMA = 0.1;
export const GEM_SHARE = 0.015;
/** a colourful family darker than this is a plate: a shade of the colour next to it, never the accent or a second colour (it would be lifted to a light colour) */
export const PLATE_L = 0.35;
/** the accent is one hue of the whole Digimon: ACCENT_MIN..ACCENT_MAX of all texels, from families of at most ACCENT_PIECE_MAX of their piece,
 * at least ACCENT_MIN_L light and ACCENT_MIN_C chroma, ACCENT_HUE_GAP degrees or more from the main skin and second colour (ACCENT_SAT_GAP for a
 * saturated family of ACCENT_SAT_C chroma or more: a bright green trim beside a yellow skin); the best is the most chroma x share */
export const ACCENT_MIN = 0.015;
export const ACCENT_MAX = 0.12;
export const ACCENT_PIECE_MAX = 0.12;
export const ACCENT_MIN_L = 0.35;
export const ACCENT_MIN_C = 0.06;
export const ACCENT_HUE_GAP = 40;
export const ACCENT_SAT_C = 0.1;
export const ACCENT_SAT_GAP = 30;
/** families of one accent hue lie within this many degrees of the hue's mean */
const ACCENT_SPAN = 30;
/** a saturated accent hue (its families' mean chroma GEM_CHROMA or more: trims, gems) is the accent from this share of the Digimon on */
export const ACCENT_MIN_SAT = 0.005;
/** a family of the accent's hue that is not a main or second colour joins the accent up to this share of its piece (a red emblem on a grey chest) */
export const ACCENT_JOIN_MAX = 0.25;
/** no accent of its own: a family from this chroma on can carry the accent a palette makes */
export const CARRIER_MIN_C = 0.03;
/** an accent colour a palette makes: lightness range, most chroma, least distance (OKLab) to the main skin and the second colour */
export const ACCENT_L_MIN = 0.5;
export const ACCENT_L_MAX = 0.72;
export const ACCENT_C_MAX = 0.16;
export const ACCENT_APART = 0.12;
/** an own-colours card looks like a card already offered when under OWN_SAME_SHARE of the Digimon's texels differ by more than OWN_NOTICE (OKLab): it is not offered */
export const OWN_NOTICE = 0.08;
export const OWN_SAME_SHARE = 0.15;
/** pass 8 (pictures): one colour family looks the same in two looks when its lightness is within LOOK_L and both are near-grey (chroma under LOOK_GREY_C), or
 * one is grey and the other barely coloured (chroma within LOOK_GREY_GAP), or both are coloured with chromas within LOOK_CHROMA_RATIO times and hues within
 * LOOK_HUE degrees (Guagreymon From torso / From head bodies: 0.08 lighter, chroma x1.44, 15 degrees: the same pale gold; Guadromon Toxic / Wind: 20 degrees apart: two colours) */
export const LOOK_L = 0.1;
export const LOOK_HUE = 17;
export const LOOK_CHROMA_RATIO = 1.5;
export const LOOK_GREY_C = 0.025;
export const LOOK_GREY_GAP = 0.03;
/** pass 8: an own-colours card is a copy of an earlier one when OWN_COPY or more of what the two change (the families either changes from the original look,
 * weighed by the surface the eye sees) looks the same in both. Measured on the 8 test fusions: Guagreymon From head / From torso 0.81 (a copy in the pictures),
 * the most alike own cards judged different 0.45 (Tusrumon From head / From piece-12) */
export const OWN_COPY = 0.6;
/** themes: main skin, second colour and accent differ at least this much in lightness (or ACCENT_APART in OKLab: two hues apart) */
export const THEME_L_GAP = 0.15;
/** a shade of an anchor is never darker than this or its own lightness (below it is a near-black the palettes leave alone) */
const TONE_MIN_L = 0.3;
/** a near shade turns at most this many degrees with its anchor (a far region keeps its whole hue distance) */
const TONE_TURN = 30;
/** the most chroma a shade or a far piece is given */
const CHROMA_MAX = 0.2;
/** a far piece's main skin stays inside this lightness range */
const TURN_L_MIN = 0.3;
const TURN_L_MAX = 0.8;
/** a far piece goes no darker than its own lightness or this, whichever is lower */
const TURN_KEEP_L = 0.45;
/** the share of the touching contrast (weighted by touching texels) a palette must keep, or it is skipped */
export const TOUCH_FLOOR = 0.6;
/** a palette that keeps less than this tries another second-colour / main lightness first */
export const TOUCH_GOAL = 0.92;
/** below this the main colour is also tried lighter */
export const TOUCH_WANT = 0.91;
/** the lightest a second colour is tried at */
const TOUCH_SECOND_MAX_L = 0.92;
/** the most the touch loop lifts a palette's main colour */
const MAIN_LIFT_MAX = 0.12;

export type Role = "main" | "second" | "accent" | "keep";
/**
 * An anchor that keeps a relation of its own to the body (the torso's main skin) instead of taking its role colour as it is; dL = its lightness minus the
 * body's, c = its chroma share of the body's, L and C its own lightness and chroma:
 *   "far"    the main skin of a piece in another colour (or a big distinct part): the second colour's hue at its own lightness step dL to the main colour
 *            and chroma share c of it (a dark red wing on a mid blue body stays a dark wing); a neutral second colour (cream, silver) it takes as it is
 *   "own"    the main skin of a coloured piece on a grey Digimon: the second colour's hue, its own chroma C, its lightness step dL
 *   "metal"  grey armour on a coloured Digimon (a grey piece, the grey part of a piece in another colour): its own lightness L, tinted with the second colour
 *   "light"  the other colour of a turned piece (a coloured patch on grey armour, a far piece's own second colour): its own lightness L (a dark patch stays
 *            dark), hue and chroma of its role colour, and at least REGION_L lighter or darker than the piece's skin after the palette (`skin`, the skin's
 *            own lightness `skinL`), so the two stay apart when the palette colours have no hue (a grey theme)
 */
export interface Turn { mode: "far" | "own" | "metal" | "light"; dL: number; c: number; L: number; C: number; skin: number | null; skinL: number; }
export interface RoleOf {
  role: Role;
  /** the piece the family sits in */
  piece: string;
  /** share of the piece's texels */
  share: number;
  /** a shade of an anchor (not the anchor itself); keeps its own distance to the anchor */
  tone: boolean;
  /** the group (position in the list) whose colour this one follows: itself for an anchor, null for keep */
  anchor: number | null;
  /** an anchor's own relation to the body, kept by every palette; null = it takes the palette colour itself */
  turn: Turn | null;
  /** a shade in a far hue from its anchor: a dull one (a bluish shadow on gold) keeps its whole hue distance, a clear one turns with its anchor */
  far: boolean;
  /** an accent family of a Digimon with no accent colour of its own: it carries the accent a palette makes */
  made: boolean;
  /** the family is its piece's main skin ("skin") or its second colour ("patch") as measured inside the piece, else null: the "From <piece>" palettes start from these */
  slot: "skin" | "patch" | null;
}

const mod360 = (h: number): number => ((h % 360) + 360) % 360;
const hueDiff = (a: number, b: number): number => ((a - b + 540) % 360) - 180;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const lch = (L: number, C: number, h: number): Lch => ({ L, C, h: mod360(h) });
const isGrey = (c: Lch): boolean => c.C < COLOURFUL;
/** hue distance (degrees, 0..180) of two colours; null when one of them is a grey (its hue means nothing) */
const hueGap = (a: Lch, b: Lch): number | null => (isGrey(a) || isGrey(b) ? null : Math.abs(hueDiff(a.h, b.h)));
/** how far in hue a family must stand from the main skin and second colour to be the accent: a saturated one may stand closer */
const accentGap = (c: Lch): number => (c.C >= ACCENT_SAT_C ? ACCENT_SAT_GAP : ACCENT_HUE_GAP);

interface Item { i: number; g: PaletteGroup; share: number; lch: Lch; free: boolean; }
interface Anchor { it: Item; role: Role; }
/** one piece while its roles are found: its families, its anchors, and the colourful families still without a role */
interface PiecePlan { items: Item[]; anchors: Anchor[]; open: Item[]; main: Item; }

/** which groups are left alone whatever the piece looks like (eyes, details, near-blacks, whites, small greys) */
function isKept(g: PaletteGroup, share: number, c: Lch): boolean {
  if (g.detail === true || g.eyes === true) return true;
  if (g.kind === "dark" && share >= BIG_DARK_SHARE && c.C >= BIG_DARK_CHROMA) return false;     // a dark skin, not a near-black detail
  if (g.kind === "dark") return true;
  if (c.C < PROTECT_CHROMA && (c.L > PROTECT_LIGHT || c.L < PROTECT_DARK)) return true;
  return c.C < COLOURFUL && share < GREY_KEEP_SHARE;
}

/** a big family that is its own colour region next to the anchor (yellow boots on green legs), not a shade of it */
const isRegion = (t: Item, a: Item): boolean => {
  const d = hueGap(t.lch, a.lch);
  return t.share >= SECOND_SHARE && d !== null && d >= REGION_HUE && Math.abs(t.lch.L - a.lch.L) >= REGION_L;
};

/** the colourful anchor nearest in hue (accent anchors only for families small enough to be an accent) */
function nearest(t: Item, anchors: readonly Anchor[]): { a: Anchor; d: number } | null {
  let best: { a: Anchor; d: number } | null = null;
  for (const a of anchors) {
    if (a.role === "accent" && t.share > ACCENT_PIECE_MAX) continue;
    const d = hueGap(t.lch, a.it.lch);
    if (d === null) continue;
    if (!best || d < best.d) best = { a, d };
  }
  return best;
}

/** the role of every group: measured from the share of its piece and of the Digimon, its lightness, chroma and hue */
export function assignRoles(groups: readonly PaletteGroup[]): RoleOf[] {
  const out: RoleOf[] = groups.map((g) => ({ role: "keep", piece: g.piece ?? "", share: 0, tone: false, anchor: null, turn: null, far: false, made: false, slot: null }));
  const set = (it: Item, role: Role, tone: boolean, anchor: number, far = false): void => { const o = out[it.i]; if (o) { o.role = role; o.tone = tone; o.anchor = anchor; o.far = far; } };
  const byPiece = new Map<string, number[]>();
  groups.forEach((g, i) => { const k = g.piece ?? ""; const l = byPiece.get(k); if (l) l.push(i); else byPiece.set(k, [i]); });
  const all = groups.reduce((a, g) => a + g.texels, 0) || 1;
  const plans: PiecePlan[] = [];
  for (const idx of byPiece.values()) {
    const total = idx.reduce((a, i) => a + (groups[i]?.texels ?? 0), 0) || 1;
    const items: Item[] = [];
    for (const i of idx) {
      const g = groups[i];
      if (!g) continue;
      const c = lchOf(g.mean), share = g.texels / total;
      const o = out[i];
      if (o) o.share = share;
      items.push({ i, g, share, lch: c, free: !isKept(g, share, c) });
    }
    const free = items.filter((t) => t.free).sort((a, b) => b.share - a.share || a.i - b.i);
    // the main skin: the biggest colourful family; on a grey piece (greys cover more than GREY_MAIN_SHARE of it) the biggest family, grey or not (the armour, not a thin coloured trim)
    const grey = items.reduce((a, t) => a + (isGrey(t.lch) ? t.share : 0), 0);
    const main = grey > GREY_MAIN_SHARE ? free[0] : free.find((t) => !isGrey(t.lch)) ?? free[0];
    if (!main) continue;
    set(main, "main", false, main.i);
    const anchors: Anchor[] = [{ it: main, role: "main" }];
    const rest = free.filter((t) => t !== main);
    // greys: the biggest grey / cream part is the second colour, the other greys are shades of it (of the main skin when the main skin is a grey itself)
    for (const t of rest.filter((x) => isGrey(x.lch))) {
      if (isGrey(main.lch)) { set(t, "main", true, main.i); continue; }
      const sec = anchors.find((a) => a.role === "second");
      if (!sec) { anchors.push({ it: t, role: "second" }); set(t, "second", false, t.i); } else set(t, "second", true, sec.it.i);
    }
    const open: Item[] = [];
    for (const t of rest.filter((x) => !isGrey(x.lch))) {
      const near = nearest(t, anchors);
      // a small clear colour ACCENT_HUE_GAP (saturated: ACCENT_SAT_GAP) or more from every anchor may be the accent (red trims next to an orange skin): it waits for the accent first
      const mayAccent = t.share <= ACCENT_PIECE_MAX && t.lch.C >= ACCENT_MIN_C && t.lch.L >= ACCENT_MIN_L && (!near || near.d >= accentGap(t.lch));
      if (near && near.d <= HUE_TONE && !isRegion(t, near.a.it) && !mayAccent) { set(t, near.a.role, true, near.a.it.i); continue; }
      if (t.lch.L >= PLATE_L && t.share >= SECOND_SHARE && !anchors.some((a) => a.role === "second")) { anchors.push({ it: t, role: "second" }); set(t, "second", false, t.i); continue; }
      open.push(t);
    }
    plans.push({ items, anchors, open, main });
    const mo = out[main.i], sec = anchors.find((a) => a.role === "second"), so = sec ? out[sec.it.i] : undefined;
    if (mo) mo.slot = "skin";
    if (so) so.slot = "patch";
  }
  // the creature's own main skin and second colour: the torso's (else the biggest)
  const torso = plans.find((p) => p.main.g.piece === "torso") ?? [...plans].sort((a, b) => b.main.g.texels - a.main.g.texels)[0];
  const refMain = torso ? torso.main : null;
  const secs = plans.flatMap((p) => p.anchors.filter((a) => a.role === "second").map((a) => a.it)).sort((a, b) => b.g.texels - a.g.texels);
  const refSecond = secs[0] ?? null;
  // a piece in another colour than the body takes the second colour, keeping its own relation to the body (Turn): the main skin of a piece more than
  // PIECE_TURN degrees from the torso's (or of a big distinct part REGION_HUE degrees or REGION_L lighter / darker), a coloured piece on a grey body, grey
  // armour on a coloured body. The piece's own second colour then takes the other palette colour so the piece keeps two colours: a coloured patch the main
  // colour at its own lightness, a grey one on a far piece a metal of the second colour; a coloured patch on grey armour the second colour at its own lightness
  const roleOfAnchor = new Map<number, Role>();
  if (refMain) {
    const gr = isGrey(refMain.lch);
    for (const p of plans) {
      const m = p.main, o = out[m.i];
      if (p === torso || !o) continue;
      const gm = isGrey(m.lch), dL = m.lch.L - refMain.lch.L, c = m.lch.C / Math.max(refMain.lch.C, 0.01);
      const dh = gm || gr ? 0 : Math.abs(hueDiff(m.lch.h, refMain.lch.h));
      const far = dh > PIECE_TURN || (BIG_PIECE.test(o.piece) && (dh >= REGION_HUE || Math.abs(dL) >= REGION_L));
      const mode: Turn["mode"] | null = gm ? (gr ? null : "metal") : gr ? "own" : far ? "far" : null;
      if (!mode) continue;
      o.turn = { mode, dL, c, L: m.lch.L, C: m.lch.C, skin: null, skinL: m.lch.L };
      roleOfAnchor.set(m.i, "second");
      for (const a of p.anchors) {
        const so = out[a.it.i];
        if (a.role !== "second" || !so) continue;
        const own: Turn = { mode: "light", dL: a.it.lch.L - refMain.lch.L, c: 1, L: a.it.lch.L, C: a.it.lch.C, skin: m.i, skinL: m.lch.L };
        // pass 6 (pictures): a coloured patch on grey armour in the body's hue (within PIECE_TURN) is body colour (blue shoulders on a blue body): it follows the main colour
        if (mode === "metal") { so.turn = own; if ((hueGap(a.it.lch, refMain.lch) ?? 180) <= PIECE_TURN) roleOfAnchor.set(a.it.i, "main"); }
        else if (mode === "far" && isGrey(a.it.lch)) so.turn = { ...own, mode: "metal" };
        else { so.turn = own; roleOfAnchor.set(a.it.i, "main"); }
      }
    }
  }
  // the accent: one hue of the whole Digimon, from small clear families away from the main skin and the second colour
  const away = (t: Item, ref: Item | null): boolean => { const d = ref ? hueGap(t.lch, ref.lch) : null; return d === null || d >= accentGap(t.lch); };
  const cands: Item[] = [];
  for (const p of plans) {
    for (const t of p.open) {
      if (t.lch.C < ACCENT_MIN_C || t.lch.L < ACCENT_MIN_L || t.share > ACCENT_PIECE_MAX) continue;
      if (!p.anchors.every((a) => a.role === "accent" || away(t, a.it)) || !away(t, refMain) || !away(t, refSecond)) continue;
      cands.push(t);
    }
  }
  interface Hue { h: number; texels: number; chroma: number; members: Item[]; together: number; }
  /** families grouped by hue (within ACCENT_SPAN of the running mean), the strongest (chroma x texels) first */
  const byHue = (items: readonly Item[]): Hue[] => {
    const hues: Hue[] = [];
    for (const t of [...items].sort((a, b) => b.lch.C * b.g.texels - a.lch.C * a.g.texels || a.i - b.i)) {
      const c = hues.find((x) => Math.abs(hueDiff(t.lch.h, x.h)) <= ACCENT_SPAN);
      if (!c) { hues.push({ h: t.lch.h, texels: t.g.texels, chroma: t.lch.C * t.g.texels, members: [t], together: 0 }); continue; }
      const w = c.texels + t.g.texels;
      c.h = mod360(c.h + (hueDiff(t.lch.h, c.h) * t.g.texels) / w);
      c.texels = w; c.chroma += t.lch.C * t.g.texels; c.members.push(t);
    }
    return hues;
  };
  const hues = byHue(cands);
  // the families of one hue count together: every colourful family of that hue that is not a piece's main skin (the trims too big, too dark or too small
  // to be the accent themselves, a piece's second colour); a saturated hue (trims, gems) is the accent from ACCENT_MIN_SAT of the Digimon on
  const mainIds = new Set(plans.map((p) => p.main.i));
  const colourful = plans.flatMap((p) => p.items).filter((t) => !mainIds.has(t.i) && t.lch.C >= ACCENT_MIN_C && t.g.detail !== true && t.g.eyes !== true);
  for (const x of hues) x.together = colourful.filter((t) => Math.abs(hueDiff(t.lch.h, x.h)) <= ACCENT_SPAN).reduce((a, t) => a + t.g.texels, 0);
  const fits = (x: Hue): boolean => {
    const s = x.together / all;
    return s <= ACCENT_MAX && (s >= ACCENT_MIN || (s >= ACCENT_MIN_SAT && x.chroma / x.texels >= GEM_CHROMA));
  };
  const score = (x: Hue): number => (x.chroma / x.texels) * (x.together / all);
  let accentHue = hues.filter(fits).sort((a, b) => score(b) - score(a))[0] ?? null;
  let made = false;
  if (accentHue) {
    // a family of the accent's hue that is not a main or second colour (a red emblem a little over ACCENT_PIECE_MAX of the chest) joins it, while the accent stays small
    const hue = accentHue;
    let size = hue.texels;
    const join = plans.flatMap((p) => p.open.filter((t) => {
      const d = hueGap(t.lch, p.main.lch);
      return !hue.members.includes(t) && Math.abs(hueDiff(t.lch.h, hue.h)) <= ACCENT_SPAN && t.lch.L >= ACCENT_MIN_L && t.lch.C >= ACCENT_MIN_C && t.share <= ACCENT_JOIN_MAX && (d === null || d >= ACCENT_HUE_GAP);
    })).sort((a, b) => b.g.texels - a.g.texels || a.i - b.i);
    for (const t of join) if ((size + t.g.texels) / all <= ACCENT_MAX) { hue.members.push(t); size += t.g.texels; }
  } else {
    // no accent of its own: the strongest small family still without a role (a trim: chroma x texels, light enough, at most ACCENT_PIECE_MAX of its piece)
    // and the families of its hue carry the accent a palette makes, so every palette shows main, second and accent
    const carriers = plans.flatMap((p) => p.open.filter((t) => t.lch.L >= PLATE_L && t.lch.C >= CARRIER_MIN_C && t.share <= ACCENT_PIECE_MAX && !(t.lch.C >= GEM_CHROMA && t.share < GEM_SHARE) && away(t, refMain)));
    // the most saturated hue first (a clear trim shows a made accent better than a big dull patch), then the most chroma x texels
    const best = byHue(carriers).filter((x) => x.texels / all >= ACCENT_MIN_SAT && x.texels / all <= ACCENT_MAX).sort((a, b) => b.chroma / b.texels - a.chroma / a.texels || b.chroma - a.chroma)[0] ?? null;
    if (best) { accentHue = best; made = true; }
  }
  for (const p of plans) {
    const mine = accentHue ? accentHue.members.filter((t) => p.open.includes(t)).sort((a, b) => b.share - a.share || a.i - b.i) : [];
    const first = mine[0];
    if (first) {
      p.anchors.push({ it: first, role: "accent" });
      set(first, "accent", false, first.i);
      for (const t of mine.slice(1)) set(t, "accent", true, first.i);
      for (const t of mine) { const o = out[t.i]; if (o) o.made = made; }
    }
    // the rest: small strong colours are kept (gems, lamps); every other family is a shade of the anchor nearest in hue
    // (a far one keeps its whole hue distance in colour-wheel and own-colour palettes); dark plates never turn far
    for (const t of p.open) {
      if (mine.includes(t)) continue;
      const toMain = hueGap(t.lch, p.main.lch);
      if (t.lch.C >= GEM_CHROMA && t.share < GEM_SHARE && (toMain === null || toMain > REGION_HUE)) continue;
      // a shade of the accent only near its hue (a blue trim beside a red accent gem follows the main or second colour)
      const near = nearest(t, p.anchors.filter((a) => a.role !== "accent" || (t.lch.L >= PLATE_L && (hueGap(t.lch, a.it.lch) ?? 180) <= HUE_TONE)));
      if (!near) { set(t, "main", true, p.main.i); continue; }
      const far = near.d > HUE_TONE && t.lch.L >= PLATE_L;
      set(t, near.a.role, true, near.a.it.i, far);
    }
  }
  // the families of a turned anchor (the anchor and its shades) follow its new role
  for (const o of out) { const r = o.anchor === null ? undefined : roleOfAnchor.get(o.anchor); if (r) o.role = r; }
  return out;
}

/** a role's name for the colour list */
export function roleLabel(r: RoleOf): string {
  if (r.role === "keep") return "keeps its look";
  const n = r.role === "main" ? "main skin" : r.role === "second" ? "second colour" : "accent";
  return r.tone ? n + " (shade)" : n;
}

export interface RoleColours {
  main: Lch; second: Lch; accent: Lch;
  /** a dull shade in a far hue from its anchor (a bluish shadow on gold) keeps its whole hue distance (colour-wheel and own-colour palettes); false = it turns with its anchor like every other shade (themes) */
  turns: boolean;
}

/** orange, yellow and olive go muddy (brown) when dark: a colour in this hue band is kept at least WARM_L light, a darker shade in it turns towards red */
const WARM_LO = 40;
const WARM_HI = 128;
const WARM_L = 0.6;
/** pass 6 (pictures): a yellow at WARM_L is olive, so the lightness a big warm colour (a main skin, a far piece, a metal tint, a second colour) needs rises with
 * the hue: WARM_L up to YELLOW_FROM degrees, YELLOW_L from YELLOW_TO on (gold, lemon); shades below their anchor keep the WARM_L limit */
const YELLOW_FROM = 60;
const YELLOW_TO = 90;
const YELLOW_L = 0.74;
/** pass 6 c (pictures): a yellow or lemon at YELLOW_L still reads mustard / khaki (Aguphimon "From head" 0.74/0.13/101, a khaki knight 0.74/0.09/102):
 * from YELLOW_TO the floor keeps rising to LEMON_L at LEMON_H */
const LEMON_H = 105;
const LEMON_L = 0.86;
/** (pass 6 e: past LEMON_TO the floor falls back to YELLOW_L at LIME_H: a lime at 0.74 reads sage green, lifted to 0.86 it washed out to white) */
const LEMON_TO = 112;
const LIME_H = 125;
export const warmFloor = (h: number): number => h <= YELLOW_TO
  ? WARM_L + (YELLOW_L - WARM_L) * clamp((h - YELLOW_FROM) / (YELLOW_TO - YELLOW_FROM), 0, 1)
  : YELLOW_L + (LEMON_L - YELLOW_L) * Math.min(clamp((h - YELLOW_TO) / (LEMON_H - YELLOW_TO), 0, 1), clamp((LIME_H - h) / (LIME_H - LEMON_TO), 0, 1));
const inWarm = (c: Lch): boolean => c.C >= COLOURFUL && c.h >= WARM_LO && c.h <= WARM_HI;
/** pass 5 (pictures): a mid-light warm colour under WARM_MIN_C chroma reads as khaki / beige-grey (mud), so it is given WARM_MIN_C (sand, gold); cream (KHAKI_L_MAX
 * and lighter) stays. A dark warm colour stays brown even when turned towards red, so under WARM_L it fades to a dark neutral (DARK_WARM_C), fully WARM_DARK_SPAN under WARM_L */
const WARM_MIN_C = 0.09;
const KHAKI_L_MAX = 0.8;
const DARK_WARM_C = 0.012;
const WARM_DARK_SPAN = 0.1;
const warmC = (c: Lch): Lch => (inWarm(c) && c.C < WARM_MIN_C && c.L < KHAKI_L_MAX ? lch(c.L, WARM_MIN_C, c.h) : c);
export const liftWarm = (c: Lch): Lch => (inWarm(c) ? warmC(c.L < warmFloor(c.h) ? lch(warmFloor(c.h), c.C, c.h) : c) : c);
/** a colour that keeps its own darkness in the warm band turns towards red (at most TONE_TURN degrees: no new hue) and fades to a dark neutral (not brown, not olive) */
const darkWarm = (c: Lch): Lch => {
  if (!inWarm(c) || c.L >= WARM_L) return c;
  const t = lch(c.L, c.C, c.h - Math.min(TONE_TURN, c.h - WARM_LO + 5) * clamp((WARM_L - c.L) / 0.15, 0, 1));
  if (t.h < WARM_LO) return t;
  const k = clamp((WARM_L - c.L) / WARM_DARK_SPAN, 0, 1);
  return lch(t.L, t.C + (Math.min(t.C, DARK_WARM_C) - t.C) * k, t.h);
};

/** the metal of grey armour on a coloured Digimon: its own lightness, tinted with the second colour (the main colour when the second is a grey); dark gold is mud, so a warm tint fades below WARM_L */
function metalOf(L: number, rc: RoleColours): Lch {
  const by = !isGrey(rc.second) ? rc.second : !isGrey(rc.main) ? rc.main : null;
  if (!by) return lch(L, Math.max(rc.second.C, rc.main.C), rc.second.h);
  const C = Math.min(METAL_C, by.C * METAL_SHARE), fade = inWarm(lch(L, C, by.h)) ? clamp((L - 0.3) / (WARM_L - 0.3), 0.3, 1) : 1;
  return lch(L, C * fade, by.h);
}

/** the colour an anchor wants: its role colour, or for an anchor with its own relation to the body (Turn) the colour that keeps it */
function anchorWant(roles: readonly RoleOf[], i: number, rc: RoleColours): Lch | null {
  const r = roles[i];
  if (!r || r.role === "keep") return null;
  const T = rc[r.role], t = r.role === "accent" ? null : r.turn;
  if (!t) return T;
  const sk = t.skin === null || t.skin === i ? null : anchorWant(roles, t.skin, rc);
  // the other colour of a turned piece stays REGION_L apart in lightness from the piece's skin (on its own side of it; no room there: the other side)
  const off = (L: number): number => {
    if (!sk || Math.abs(L - sk.L) >= REGION_L) return L;
    const up = t.L >= t.skinL ? sk.L + REGION_L : sk.L - REGION_L, down = t.L >= t.skinL ? sk.L - REGION_L : sk.L + REGION_L;
    return up >= TONE_MIN_L && up <= TURN_L_MAX ? up : down;
  };
  if (t.mode === "light") return darkWarm(lch(off(t.L), T.C, T.h));
  if (t.mode === "metal") return metalOf(off(t.L), rc);
  const M = rc.main, S = rc.second;
  // a darker palette never pushes a piece below its own lightness (or TURN_KEEP_L): a dark arm would sink into its near-black details
  const L = clamp(M.L + t.dL, Math.max(TURN_L_MIN, Math.min(t.L, TURN_KEEP_L)), TURN_L_MAX);
  if (t.mode === "own") return liftWarm(lch(L, Math.min(CHROMA_MAX, t.C), S.h));
  // a neutral second colour (cream, silver: white wings in a Holy palette) is taken as it is; a coloured one at the piece's lightness step and chroma share
  // pass 6 (pictures): a limb much darker than the body turned cream reads washed out: it is a metal at its own lightness step; wings, a shell, a cape
  // and pieces not REGION_L darker than the body take the neutral as it is (white wings in a Holy palette)
  if (S.C < NEUTRAL_C) return t.dL < -REGION_L && !BIG_PIECE.test(r.piece) ? metalOf(L, rc) : S;
  return liftWarm(lch(L, Math.min(CHROMA_MAX, Math.max(S.C, M.C) * clamp(t.c, 0.5, 1.6)), S.h));
}

/** the colour a group wants for a role palette: an anchor takes its colour; a shade keeps its own distance (light, chroma share, hue turn) to its anchor */
function wanted(groups: readonly PaletteGroup[], roles: readonly RoleOf[], i: number, rc: RoleColours): Lch | null {
  const r = roles[i];
  if (!r || r.role === "keep" || r.anchor === null) return null;
  if (!r.tone) return anchorWant(roles, i, rc);
  const A = anchorWant(roles, r.anchor, rc);
  const g = groups[i], a = groups[r.anchor];
  if (!A || !g || !a) return null;
  const lo = lchOf(a.mean), lf = lchOf(g.mean);
  const dark = lf.L < PLATE_L;
  // a shade of a grey anchor keeps its chroma step (a share of a near-zero chroma means nothing: the yellow trim of grey armour would lose its colour)
  const C = isGrey(lo) ? A.C + Math.max(0, lf.C - lo.C) : A.C * clamp(lf.C / lo.C, 0.3, dark ? 1 : 1.3);
  const d = hueGap(lf, lo) === null ? 0 : hueDiff(lf.h, lo.h);
  const turn = r.far && rc.turns && lf.C < FAR_SHADE_C ? d : clamp(d, -TONE_TURN, TONE_TURN);
  const L = clamp(A.L + (lf.L - lo.L), Math.min(TONE_MIN_L, lf.L), 0.95);
  // a shade darker than its anchor that lands in the warm band turns towards red (dark yellow is olive, dark orange brown)
  const c = lch(L, Math.min(CHROMA_MAX, C), A.h + turn);
  return L < A.L ? darkWarm(c) : c;
}

/** the mean colour (0..255, weighted by texels) of a group after its family took `to` */
export function meanAfter(g: PaletteGroup, to: Rgb): Rgb {
  const cols: Rgb[] = g.shades.map((x) => [x[0] ?? 0, x[1] ?? 0, x[2] ?? 0]);
  const out = makeTransform({ kind: g.kind, shades: g.shades.map((x) => [...x]) }, to)(cols);
  let w = 0;
  const sum = [0, 0, 0];
  out.forEach((c, k) => { const n = g.shades[k]?.[3] ?? 0; w += n; for (let j = 0; j < 3; j++) sum[j] = (sum[j] ?? 0) + (c[j] ?? 0) * n; });
  return w > 0 ? [(sum[0] ?? 0) / w, (sum[1] ?? 0) / w, (sum[2] ?? 0) / w] : to;
}

/** how far (OKLab) the measured mean of group g is from the wanted colour when the family takes `to` */
function missBy(g: PaletteGroup, to: Rgb, w: { L: number; a: number; b: number }): { got: Rgb; err: number } {
  const got = meanAfter(g, to), o = oklabOf(got);
  return { got, err: Math.hypot(o.L - w.L, o.a - w.a, o.b - w.b) };
}

/**
 * The colour to hand makeTransform so that the family's measured mean becomes `want`. The transform is not linear in the target: first a grid over the target's lightness, then a few corrections from the best one, kept only when closer.
 */
export function calibrate(g: PaletteGroup, want: Lch): { to: Rgb; got: Rgb; err: number } {
  const w = oklabOf(rgbOfLch(want.L, want.C, want.h));
  const hueOf = (a: number, b: number): number => mod360((Math.atan2(b, a) * 180) / Math.PI);
  let best: { to: Rgb; got: Rgb; err: number } | null = null;
  for (let L = 0.15; L <= 0.951; L += 0.04) {
    const to = rgbOfLch(L, want.C, want.h), m = missBy(g, to, w);
    if (!best || m.err < best.err) best = { to, ...m };
  }
  if (best) {
    const start = oklabOf(best.to);
    let L = start.L, a = start.a, b = start.b;
    for (let k = 0; k < 5 && best.err > 0.004; k++) {
      const o = oklabOf(best.got);
      L += w.L - o.L; a += w.a - o.a; b += w.b - o.b;
      const to = rgbOfLch(clamp(L, 0.1, 0.97), Math.hypot(a, b), hueOf(a, b)), m = missBy(g, to, w);
      if (m.err < best.err) best = { to, ...m };
    }
  }
  return best ?? { to: [0, 0, 0], got: [0, 0, 0], err: 1 };
}

/** the three colours a palette is made of (a role that is kept has no colour box) */
export type PaletteRole = "main" | "second" | "accent";
export const PALETTE_ROLES: readonly PaletteRole[] = ["main", "second", "accent"];
/** the plain word of a palette colour in the colour boxes */
export const ROLE_WORD: Record<PaletteRole, string> = { main: "Main", second: "Second", accent: "Accent" };

/** the families (positions in the list) that follow each palette colour now: shades count with their anchor, families changed by hand (`detached`) and kept families do not */
export function linkedFamilies(roles: readonly RoleOf[], detached: ReadonlySet<number>): Record<PaletteRole, number[]> {
  const out: Record<PaletteRole, number[]> = { main: [], second: [], accent: [] };
  roles.forEach((r, i) => { if (r.role !== "keep" && !detached.has(i)) out[r.role].push(i); });
  return out;
}

/** a palette's colours (as the palette lists them, 0..255) as the colours the role maths works with; `turns` as the palette has it (true when not given) */
export const roleColoursOf = (c: { main: Rgb; second: Rgb; accent: Rgb; turns?: boolean }): RoleColours => ({ main: lchOf(c.main), second: lchOf(c.second), accent: lchOf(c.accent), turns: c.turns !== false });

/**
 * The user gave one palette colour a new colour: the new colour of every family that follows that colour (the same wanted-colour rule and calibration as the
 * palette itself, so a shade keeps its lighter / darker relation to its anchor). Other roles, kept families and families in `detached` are not touched.
 */
export function recolourRole(groups: readonly PaletteGroup[], roles: readonly RoleOf[], rc: RoleColours, role: PaletteRole, colour: Rgb, detached: ReadonlySet<number>): { rc: RoleColours; targets: Map<number, Rgb> } {
  const next: RoleColours = { ...rc, [role]: lchOf(colour) };
  const targets = new Map<number, Rgb>();
  for (const i of linkedFamilies(roles, detached)[role]) {
    const g = groups[i], w = wanted(groups, roles, i, next);
    if (g && w) targets.set(i, calibrate(g, w).to);
  }
  return { rc: next, targets };
}

export interface WholeResult {
  targets: Targets;
  /** what each group really looks like after the palette (mean colour), null = unchanged */
  after: (Rgb | null)[];
  /** how far apart the main skins that share the main colour end up, or how far a far piece's main skin lands from its own colour (the larger) */
  mainSpread: number;
  minRoleDelta: number;
}

const rgbOf = (c: Lch): Rgb => rgbOfLch(c.L, c.C, c.h);

/** apply role colours to every group: the new colour of each family and what it measures after the transform */
export function applyRoles(groups: readonly PaletteGroup[], roles: readonly RoleOf[], rc: RoleColours): WholeResult {
  const targets: Targets = groups.map(() => null);
  const after: (Rgb | null)[] = groups.map(() => null);
  const wants: (Lch | null)[] = groups.map(() => null);
  groups.forEach((g, i) => {
    const w = wanted(groups, roles, i, rc);
    if (!w) return;
    const r = calibrate(g, w);
    targets[i] = r.to; after[i] = r.got; wants[i] = w;
  });
  const mains: Rgb[] = [];
  const anchorMeans = new Map<Role, Rgb>(), turnedMeans = new Map<Role, Rgb>();
  let spread = 0;
  groups.forEach((_, i) => {
    const r = roles[i], c = after[i], w = wants[i];
    if (!r || !c || r.tone) return;
    // an anchor with its own relation to the body (a far piece, metal, the other colour of a turned piece) is not its role colour itself: it counts
    // for neither the main skins that come together nor the role contrast; a main one must land on its own wanted colour
    if (r.turn) { if (r.role === "main" && w) spread = Math.max(spread, deltaE(c, rgbOf(w))); if (!turnedMeans.has(r.role)) turnedMeans.set(r.role, c); return; }
    if (r.role === "main") mains.push(c);
    if (!anchorMeans.has(r.role)) anchorMeans.set(r.role, c);
  });
  for (let i = 0; i < mains.length; i++) for (let j = i + 1; j < mains.length; j++) spread = Math.max(spread, deltaE(mains[i] ?? [0, 0, 0], mains[j] ?? [0, 0, 0]));
  // a role with no plain anchor (every second colour sits on a turned piece) is measured on its first turned anchor
  const of = (k: Role): Rgb | undefined => anchorMeans.get(k) ?? turnedMeans.get(k);
  const m = of("main"), s = of("second"), a = of("accent");
  const pairs: [Rgb | undefined, Rgb | undefined][] = [[m, s], [m, a], [s, a]];
  let min = Infinity;
  for (const [p, q] of pairs) if (p && q) min = Math.min(min, deltaE(p, q));
  return { targets, after, mainSpread: spread, minRoleDelta: Number.isFinite(min) ? min : 0 };
}

/** push `b` away from `a` in lightness until they are at least `min` apart in OKLab (bounded) */
function apart(a: Lch, b: Lch, min: number): Lch {
  let c = b;
  for (let k = 0; k < 10; k++) {
    if (deltaE(rgbOf(a), rgbOf(c)) >= min) return c;
    const dir = c.L >= a.L ? 1 : -1;
    c = { ...c, L: clamp(c.L + dir * 0.04, 0.2, 0.92) };
  }
  return c;
}

/** the main colour as the palettes use it: neither near-black nor washed out (a yellow one not olive); a grey main skin (a grey creature) stays a grey */
const tidyMain = (c: Lch): Lch => {
  if (isGrey(c)) return lch(clamp(c.L, 0.3, 0.72), Math.min(c.C, 0.02), c.h);
  const lo = inWarm(c) ? warmFloor(c.h) : 0.3;
  return warmC(lch(clamp(c.L, lo, Math.max(0.62, lo)), clamp(c.C, 0.06, 0.15), c.h));
};

/** the hues an accent may take next to a main colour: analogous (35..60 degrees either side) or split-complementary (150 / 210); not within ACCENT_HUE_GAP of `avoid` (the second colour's hue) while another band is free */
function fitAccentHue(mainH: number, want: number, avoid: number | null): number {
  const d = mod360(want - mainH);
  const bands: [number, number][] = [[35, 60], [150, 150], [210, 210], [300, 325]];
  let best = mainH + 150, bestD = Infinity;
  for (const [lo, hi] of bands) {
    const t = clamp(d, lo, hi), h = mainH + t, gap = Math.abs(hueDiff(h, want)) + (avoid !== null && Math.abs(hueDiff(h, avoid)) < ACCENT_HUE_GAP ? 360 : 0);
    if (gap < bestD) { bestD = gap; best = h; }
  }
  return mod360(best);
}

/** the lightness in lo..hi nearest `c`'s own that keeps ACCENT_APART (OKLab) from main and second; none does: the one farthest from them */
function clearL(m: Lch, s: Lch, c: Lch, lo: number, hi: number): Lch {
  const L0 = clamp(c.L, lo, hi);
  let best = lch(L0, c.C, c.h), bestScore = -Infinity;
  for (let k = 0, n = Math.round((hi - lo) / 0.01); k <= n; k++) {
    const L = lo + ((hi - lo) * k) / n, t = lch(L, c.C, c.h), d = Math.min(deltaE(rgbOf(m), rgbOf(t)), deltaE(rgbOf(s), rgbOf(t)));
    const sc = (d >= ACCENT_APART ? 1 : d - ACCENT_APART) - Math.abs(L - L0) * 0.5;
    if (sc > bestScore) { bestScore = sc; best = t; }
  }
  return best;
}

/** a made accent: a fitting hue (away from the second colour's), lightness ACCENT_L_MIN..ACCENT_L_MAX (as near the wanted one as keeps ACCENT_APART from main and second), chroma up to ACCENT_C_MAX */
function makeAccent(m: Lch, s: Lch, want: Lch): Lch {
  const avoid = isGrey(s) ? null : s.h;
  const h = !isGrey(m) ? fitAccentHue(m.h, want.h, avoid) : avoid !== null && Math.abs(hueDiff(want.h, avoid)) < ACCENT_HUE_GAP ? fitAccentHue(avoid, want.h, null) : want.h;
  return clearL(m, s, lch(want.L, clamp(want.C, 0.08, ACCENT_C_MAX), h), ACCENT_L_MIN, ACCENT_L_MAX);
}

/** the Digimon's own accent: its hue, chroma and lightness; only when it stands too close to main or second (ACCENT_APART) its lightness moves as little as it must */
const keepAccent = (m: Lch, s: Lch, a: Lch): Lch => clearL(m, s, a, Math.min(a.L, ACCENT_MIN_L), Math.max(a.L, 0.85));

/**
 * A full set of role colours from a main colour (`metal`: a tinted metal, its lightness kept), a second colour (null = made from the main by the colour
 * wheel) and an accent: the Digimon's own (`keep`) unless its hue stands within ACCENT_HUE_GAP of the main or second colour or it cannot stand ACCENT_APART
 * from them (it would vanish into them), else one made near `make`. `made` = the accent was made.
 */
function complete(main: Lch, second: Lch | null, accent: { keep: Lch | null; make: Lch }, turns: boolean, metal = false): { rc: RoleColours; made: boolean } {
  // a metal tinted in the warm band: gold / bronze when light enough, a dark neutral when dark (never khaki or brown)
  // pass 6 (pictures): a warm metal at or near WARM_L is lifted onto its warm floor (gold, brass, copper, never khaki or olive); a darker one fades to a dark neutral
  const mt = lch(clamp(main.L, 0.3, 0.72), METAL_MAIN_C, main.h);
  const m = !metal ? tidyMain(main) : !inWarm(mt) ? mt : mt.L >= WARM_L - WARM_DARK_SPAN ? warmC(lch(Math.max(mt.L, warmFloor(mt.h)), mt.C, mt.h)) : darkWarm(mt);
  const s0 = second ?? lch(m.L + 0.22, m.C * 0.6, m.h + 35);
  const s = apart(m, warmC(lch(clamp(s0.L, inWarm(s0) ? warmFloor(s0.h) : 0.3, 0.9), clamp(s0.C, isGrey(s0) ? 0 : 0.02, 0.14), s0.h)), 0.1);
  const own = accent.keep, kept = own !== null && [m, s].every((x) => (hueGap(own, x) ?? 180) >= ACCENT_HUE_GAP) ? keepAccent(m, s, own) : null;
  // an own accent that finds no lightness ACCENT_APART from main and second is replaced by a made one too
  const a = kept && Math.min(deltaE(rgbOf(m), rgbOf(kept)), deltaE(rgbOf(s), rgbOf(kept))) >= ACCENT_APART ? kept : null;
  return { rc: { main: m, second: s, accent: a ?? makeAccent(m, s, accent.make), turns }, made: a === null };
}

/** `optional`: a palette made from a grey piece; when it cannot be made it is not offered (nor listed as skipped) */
interface Seed { id: string; name: string; kind: "scheme" | "theme"; rc: RoleColours; theme: boolean; accentMade: boolean; optional?: boolean; }

/** the colour wheel schemes, turned from one main colour: [hue turn from main, lightness added, chroma share of main] of the second colour, and the accent hue turn used when the Digimon has no accent of its own */
/** two colour-wheel schemes whose second hues (or armour tints) stand under SCHEME_APART degrees apart look alike; a turn may widen up to SCHEME_WIDEN_MAX */
const SCHEME_APART = 60;
const SCHEME_WIDEN = 10;
const SCHEME_WIDEN_MAX = 30;
/** pass 6 (pictures): a second hue within SCHEME_OWN degrees of a clear colour the Digimon already has (red wings, a gold bolt) leaves that part as it was */
export const SCHEME_OWN = 25;
/** pass 7: the hue gaps of the colour-wheel turns are compared at this precision (degrees). Two classic turns can stand exactly SCHEME_APART apart (a 120
 * turn next to the 180 one): unrounded, the last bits of the measured hue (they differ between Node and the browser) decided whether the turn was free,
 * so the page and the tools offered Split and Triadic the other way round (Bug Emperor) */
const SCHEME_HUE_STEP = 1e-6;
const turnGap = (a: number, b: number): number => Math.round(Math.abs(hueDiff(a, b)) / SCHEME_HUE_STEP) * SCHEME_HUE_STEP;
/** pass 6 (pictures): a theme whose main colour is within THEME_SWAP (OKLab) of the Digimon's own body colour would leave the body as it is */
export const THEME_SWAP = 0.06;
const SCHEME_SPECS: { id: string; name: string; s: [number, number, number]; a: number }[] = [
  { id: "analogous", name: "Analogous", s: [35, 0.12, 0.9], a: -45 },
  { id: "complementary", name: "Complementary", s: [180, 0.15, 0.8], a: 45 },
  { id: "split", name: "Split-complementary", s: [150, 0.1, 0.8], a: 210 },
  { id: "triadic", name: "Triadic", s: [120, 0.1, 0.8], a: 240 },
];

/** themes: [lightness, chroma, hue] of main, second, accent; the three lightnesses are THEME_L_GAP apart (or two hues apart, see themeGaps), the accent sits in
 * ACCENT_L_MIN..ACCENT_L_MAX at a fitting hue; the second and accent stand 40 degrees or more from the main hue so the three read as three colours.
 * `near`: the second colour used instead when a fusion cannot take the far one (a piece that keeps its own hue takes the second hue and misses it).
 * Pass 5 (pictures): no two themes share a main colour region: Ice (mid blue) / Water (light teal, deep blue second), Toxic (deep green) / Wind (light mint),
 * Holy (gold, cream) / Thunder (bright lemon, deep indigo second) differ by hue and lightness, so their cards never look alike */
const THEME_SPECS: { id: string; name: string; m: [number, number, number]; s: [number, number, number]; a: [number, number, number]; near?: [number, number, number] }[] = [
  { id: "fire", name: "Fire", m: [0.48, 0.15, 30], s: [0.84, 0.11, 85], a: [0.65, 0.15, 65] },
  { id: "ice", name: "Ice", m: [0.48, 0.09, 245], s: [0.86, 0.06, 195], a: [0.64, 0.12, 295], near: [0.86, 0.04, 225] },
  { id: "shadow", name: "Shadow", m: [0.42, 0.09, 305], s: [0.76, 0.06, 255], a: [0.6, 0.16, 10], near: [0.76, 0.05, 280] },
  { id: "holy", name: "Holy", m: [0.68, 0.11, 85], s: [0.88, 0.03, 95], a: [0.52, 0.11, 235] },
  { id: "metal", name: "Metal", m: [0.48, 0.02, 250], s: [0.82, 0.015, 245], a: [0.64, 0.1, 40] },
  { id: "toxic", name: "Toxic", m: [0.46, 0.13, 145], s: [0.84, 0.14, 100], a: [0.62, 0.15, 320], near: [0.82, 0.14, 115] },
  { id: "water", name: "Water", m: [0.6, 0.1, 205], s: [0.36, 0.09, 255], a: [0.68, 0.13, 35], near: [0.4, 0.08, 245] },
  { id: "wind", name: "Wind", m: [0.7, 0.1, 165], s: [0.9, 0.07, 115], a: [0.52, 0.12, 250], near: [0.9, 0.06, 125] },
  { id: "thunder", name: "Thunder", m: [0.8, 0.15, 108], s: [0.38, 0.09, 280], a: [0.62, 0.12, 210], near: [0.42, 0.07, 260] },
];

/** the pieces that give an "own colours" palette: the torso, the head and every piece swapped or added by bones */
const isOwnSource = (p: string): boolean => p === "torso" || p === "head" || /^(piece|add)-/.test(p);

/** the colour of the biggest anchor of `role` (of one piece, or of the whole Digimon when piece is null) */
function anchorColour(groups: readonly PaletteGroup[], roles: readonly RoleOf[], role: Role, piece: string | null): Lch | null {
  let best = -1;
  roles.forEach((r, i) => { if ((piece === null || r.piece === piece) && r.role === role && !r.tone && (best < 0 || (groups[i]?.texels ?? 0) > (groups[best]?.texels ?? 0))) best = i; });
  const g = groups[best];
  return g ? lchOf(g.mean) : null;
}

/** the lightness gaps of a theme's three colours hold (THEME_L_GAP) */
const themeGaps = (c: RoleColours): boolean => {
  const ok = (a: Lch, b: Lch): boolean => Math.abs(a.L - b.L) >= THEME_L_GAP - 1e-9 || deltaE(rgbOf(a), rgbOf(b)) >= ACCENT_APART;
  return ok(c.main, c.second) && ok(c.main, c.accent) && ok(c.second, c.accent);
};

/** one colour family looks the same in two looks (see LOOK_L) */
export function looksAlike(x: readonly number[], y: readonly number[]): boolean {
  const a = lchOf(x), b = lchOf(y);
  if (Math.abs(a.L - b.L) > LOOK_L) return false;
  const ca = a.C >= LOOK_GREY_C, cb = b.C >= LOOK_GREY_C;
  if (ca !== cb) return Math.abs(a.C - b.C) <= LOOK_GREY_GAP;
  if (!ca) return true;
  return Math.max(a.C, b.C) <= LOOK_CHROMA_RATIO * Math.min(a.C, b.C) && Math.abs(hueDiff(a.h, b.h)) <= LOOK_HUE;
}

/** the weight the eye gives each family: its piece's share of the model's surface times the family's share of the piece's texels. No surface for every
 * piece (an older helper): the family's share of all texels */
export function visibleWeights(groups: readonly PaletteGroup[], surface: Readonly<Record<string, number>> | null): number[] {
  const pieceTexels = new Map<string, number>();
  for (const g of groups) pieceTexels.set(g.piece ?? "", (pieceTexels.get(g.piece ?? "") ?? 0) + g.texels);
  const total = groups.reduce((a, g) => a + g.texels, 0);
  const share = surface !== null && groups.every((g) => surface[g.piece ?? ""] !== undefined) ? surface : null;
  return groups.map((g) => {
    const p = g.piece ?? "", s = share?.[p];
    if (s !== undefined) return (s * g.texels) / (pieceTexels.get(p) || 1);
    return total > 0 ? g.texels / total : 0;
  });
}

/** the share of what two looks change (the families either look changes from the original, weighed by `w`) that looks the same in both; neither changes anything: 1 */
export function copyShare(a: readonly (readonly number[])[], b: readonly (readonly number[])[], orig: readonly (readonly number[])[], w: readonly number[]): number {
  let same = 0, all = 0;
  orig.forEach((o, i) => {
    const x = a[i] ?? o, y = b[i] ?? o, wi = w[i] ?? 0;
    if (looksAlike(x, o) && looksAlike(y, o)) return;
    all += wi;
    if (looksAlike(x, y)) same += wi;
  });
  return all > 0 ? same / all : 1;
}

/**
 * Whole-creature palettes of these colour groups (every group carries its piece): "own colours" of the torso, the head and each swapped piece,
 * four colour-wheel schemes turned from the torso's main colour, and the nine themes. A palette whose main-skin colours do not come together
 * (spread over MAIN_SPREAD_MAX) or that blurs two touching colours is listed in `skipped`. `surface`: each piece's share of the model's surface
 * (the own-colours copy check weighs what the eye sees by it; null: by texels).
 */
export function suggestWhole(groups: readonly PaletteGroup[], touches: readonly PaletteTouch[] = [], pieceName: (piece: string) => string = (p) => p, surface: Readonly<Record<string, number>> | null = null): Suggestions {
  const roles = assignRoles(groups);
  const pieces = [...new Set(groups.map((g) => g.piece ?? ""))];
  const seeds: Seed[] = [];
  // the Digimon's own accent (none when its accent families only carry a made accent)
  const refSecond = anchorColour(groups, roles, "second", null), refAccent = roles.some((r) => r.role === "accent" && r.made) ? null : anchorColour(groups, roles, "accent", null);
  const slotColour = (piece: string, slot: "skin" | "patch"): Lch | null => { const g = groups[roles.findIndex((r) => r.piece === piece && r.slot === slot)]; return g ? lchOf(g.mean) : null; };
  const body = slotColour("torso", "skin") ?? anchorColour(groups, roles, "main", null);
  // the coloured anchors (main and second colours, not shades), biggest first: a grey Digimon's own colour, the colour a grey piece's palette is tinted with
  const coloured = roles.map((r, i) => ({ r, g: groups[i] })).filter((x) => x.r.role !== "keep" && x.r.role !== "accent" && !x.r.tone && x.g && !isGrey(lchOf(x.g.mean)))
    .sort((a, b) => (b.g?.texels ?? 0) - (a.g?.texels ?? 0)).map((x) => ({ role: x.r.role, c: lchOf(x.g?.mean ?? [0, 0, 0]), n: x.g?.texels ?? 0 }));
  const strongest = coloured[0]?.c ?? null;
  // own colours: the piece's main skin, its second colour and the Digimon's own accent. A piece with no coloured second colour takes the Digimon's biggest second colour
  // in another hue; a piece in another colour than the body swaps colours with the body; a grey piece gives a metal tinted with its colour (none: not offered)
  for (const p of pieces.filter(isOwnSource)) {
    const m = slotColour(p, "skin"), skin = roles.find((r) => r.piece === p && r.slot === "skin");
    if (!m || !skin) continue;
    const patch = slotColour(p, "patch"), cPatch = patch && !isGrey(patch) ? patch : null;
    let second: Lch | null, metal = false, main = m;
    if (isGrey(m)) {
      const by = cPatch ?? (body && !isGrey(body) ? body : strongest);
      if (!by) continue;
      // pass 6 (pictures): a metal tinted in the hue of its own second colour is one hue all over (a pink robot): the second colour is the Digimon's biggest
      // colour HUE_TONE or more from the tint; there is none: the card is not offered
      const other = coloured.find((x) => x.c.C >= ACCENT_MIN_C && (hueGap(x.c, by) ?? 0) >= HUE_TONE)?.c ?? null;
      if (!other) continue;
      main = lch(m.L, METAL_MAIN_C, by.h); second = other; metal = true;
    } else if (skin.turn && body) second = body;
    else second = cPatch ?? coloured.find((x) => x.role === "second" && (hueGap(x.c, m) ?? 0) >= HUE_TONE)?.c ?? patch ?? refSecond;
    const done = complete(main, second, { keep: refAccent, make: lch(0.6, 0.12, m.h + 150) }, true, metal);
    // pass 6 (pictures): the body's own colour (as the palettes show it) with the Digimon's own second colour is the original look (Bug Emperor "From torso"): not offered
    if (!metal && body && refSecond && second && deltaE(rgbOf(done.rc.main), rgbOf(tidyMain(body))) < OWN_NOTICE && deltaE(rgbOf(second), rgbOf(refSecond)) < OWN_NOTICE) continue;
    seeds.push({ id: "own-" + p, name: "From " + pieceName(p), kind: "scheme", rc: done.rc, theme: false, accentMade: done.made, optional: metal });
  }
  // colour wheel: the second colour turned from the torso's main skin, to the side of the wheel that changes the Digimon most and stands apart from the schemes before
  // it. A grey Digimon: its armour becomes a metal tinted with the scheme's hue (its lightness and shading kept), its strongest colour stays the second colour
  if (body) {
    const grey = isGrey(body), hb = tidyMain(!grey ? body : strongest ?? lch(0.5, 0.08, 250));
    const secs = coloured.filter((x) => x.role === "second"), secN = secs.reduce((a, x) => a + x.n, 0);
    const change = (h: number): number => (grey || secN === 0 ? 360 : secs.reduce((a, x) => a + Math.abs(hueDiff(h, x.c.h)) * x.n, 0) / secN);
    const ownHues = grey ? [] : secs.filter((x) => x.c.C >= ACCENT_MIN_C).map((x) => x.c.h);
    const chosen: number[] = [];
    for (const s of SCHEME_SPECS) {
      const apartBy = (t: number): number => Math.min(360, ...chosen.map((c) => turnGap(hb.h + t, c)));
      const ownBy = (t: number): number => Math.min(360, ...ownHues.map((h) => turnGap(hb.h + t, h)));
      const free = (t: number): boolean => apartBy(t) >= SCHEME_APART && ownBy(t) >= SCHEME_OWN;
      const score = (t: number): number => Math.min(change(hb.h + t), apartBy(t), ownBy(t) < SCHEME_OWN ? ownBy(t) : 360);
      const flip = s.s[0] !== 180 && score(-s.s[0]) > score(s.s[0]) + 1e-9;
      let t = flip ? -s.s[0] : s.s[0];
      // pass 5 (pictures): a second hue under SCHEME_APART from a scheme before it reads as a copy of that card (split next to complementary), and (pass 6) one
      // within SCHEME_OWN of the Digimon's own clear colours as the original: the turn widens by SCHEME_WIDEN steps (either side) until it is free of both;
      // none is: the classic turn stays, unless it sits on an own colour, then the turn that comes nearest to free
      if (!free(t)) {
        const tried: number[] = [t, -t];
        let found: number | null = null;
        for (let w = SCHEME_WIDEN; w <= SCHEME_WIDEN_MAX + 1e-9 && found === null; w += SCHEME_WIDEN) {
          const opts = s.s[0] === 180 ? [180 - w, 180 + w] : [s.s[0] - w, s.s[0] + w, -(s.s[0] - w), -(s.s[0] + w)];
          tried.push(...opts);
          found = opts.filter(free).reduce<number | null>((b, x) => (b === null || score(x) > score(b) + 1e-9 ? x : b), null);
        }
        const nearFree = (x: number): number => Math.min(apartBy(x) / SCHEME_APART, ownBy(x) / SCHEME_OWN);
        if (found !== null) t = found;
        else if (ownBy(t) < SCHEME_OWN) t = tried.reduce((b, x) => (nearFree(x) > nearFree(b) + 1e-9 ? x : b), t);
      }
      const a = t < 0 ? -s.a : s.a;
      chosen.push(mod360(hb.h + t));
      const want = lch(0.62, hb.C * 1.1, hb.h + a);
      const done = grey ? complete(lch(body.L, METAL_MAIN_C, hb.h + t), hb, { keep: refAccent, make: want }, true, true)
        : complete(body, lch(hb.L + s.s[1], hb.C * s.s[2], hb.h + t), { keep: refAccent, make: want }, true);
      seeds.push({ id: s.id, name: s.name, kind: "scheme", rc: done.rc, theme: false, accentMade: done.made });
    }
  }
  // pass 6 (pictures): a theme whose main colour is the Digimon's own body colour (Holy gold on a gold dragon) would leave the body as it is: its main and
  // second colour trade places
  // (pass 6 c: only a neutral second takes the body's place (Holy cream); a coloured one would copy another theme (Fire's cream-gold = Holy's gold))
  const swapped = (m: Lch, sec: Lch): boolean => body !== null && !isGrey(body) && sec.C < NEUTRAL_C && deltaE(rgbOf(m), rgbOf(body)) < THEME_SWAP;
  for (const t of THEME_SPECS) {
    const m = lch(t.m[0], t.m[1], t.m[2]), s = lch(t.s[0], t.s[1], t.s[2]), a = lch(t.a[0], t.a[1], t.a[2]);
    // pass 6 c (pictures): a neutral theme (Metal) on a grey Digimon is the original look: not offered
    if (body !== null && isGrey(body) && isGrey(m)) continue;
    const rcOf = (sec: Lch): RoleColours => (swapped(m, sec) ? { main: sec, second: m, accent: a, turns: false } : { main: m, second: sec, accent: a, turns: false });
    seeds.push({ id: t.id, name: t.name, kind: "theme", rc: rcOf(s), theme: true, accentMade: true });
    if (t.near) seeds.push({ id: t.id, name: t.name, kind: "theme", rc: rcOf(lch(t.near[0], t.near[1], t.near[2])), theme: true, accentMade: true });
  }

  const tools = new TouchTools(groups, touches);
  const pairs = [...tools.byGroup.values()].flat().filter((t, k, all) => all.indexOf(t) === k);
  const keptCount = roles.filter((r) => r.role === "keep").length;
  const palettes: Palette[] = [], skipped: SkippedPalette[] = [];
  const seen: RoleColours[] = [], seenSeeds: RoleColours[] = [];
  const same = (a: RoleColours, b: RoleColours): boolean => PALETTE_ROLES.every((k) => deltaE(rgbOf(a[k]), rgbOf(b[k])) < 0.05);
  // the look of a palette: every group's mean colour after it; two looks compared by the share of texels that differ noticeably
  const total = groups.reduce((a, g) => a + g.texels, 0);
  type Look = readonly (readonly number[])[];
  const lookOf = (after: readonly (Rgb | null)[]): Look => groups.map((g, i) => after[i] ?? g.mean);
  const lookGap = (a: Look, b: Look): number => (total > 0 ? groups.reduce((d, g, i) => d + (deltaE(a[i] ?? g.mean, b[i] ?? g.mean) > OWN_NOTICE ? g.texels : 0), 0) / total : 1);
  const offered: Look[] = [], ownLooks: Look[] = [];
  const origLook: Look = groups.map((g) => g.mean), eyeWeight = visibleWeights(groups, surface);
  const free = roles.some((r) => r.role !== "keep");
  for (const s of seeds) {
    if (!free) { skipped.push({ id: s.id, name: s.name, reason: "nothing to recolour" }); continue; }
    if (s.id.startsWith("own-") && [...seen, ...seenSeeds].some((o) => same(o, s.rc))) continue;       // the same colours as a palette already offered
    if (palettes.some((p) => p.id === s.id)) continue;                                 // a theme's `near` fallback: only when the theme itself was skipped
    // touching colours: a role palette cannot keep every touching pair as it was (two colours of one role become one), so the contrast kept is measured over all touching texels
    const to = (r: WholeResult, gi: number): Rgb | null => r.targets[gi] ?? null;
    const keptOf = (r: WholeResult): number => {
      let kept = 0, all = 0;
      for (const t of pairs) { kept += t.n * Math.min(1, tools.ratio(t, to(r, t.a), to(r, t.b))); all += t.n; }
      return all > 0 ? kept / all : 1;
    };
    let rc = s.rc, r = applyRoles(groups, roles, rc), worst = keptOf(r);
    if (worst < TOUCH_GOAL) {
      // a darker palette squeezes the shades of every lighter family (the lightness steps shrink with the lightness): the second colour is tried lighter first,
      // then a made accent at other lightnesses inside its range, then the main colour a little lighter or darker; the accent is never lifted out of its range
      const better = (c: RoleColours): boolean => {
        if (s.theme && !themeGaps(c)) return false;
        const rr = applyRoles(groups, roles, c);
        if (rr.mainSpread > MAIN_SPREAD_MAX || (rr.minRoleDelta > 0 && rr.minRoleDelta < CONTRAST_MIN)) return false;
        const w = keptOf(rr);
        if (w <= worst) return false;
        rc = c; r = rr; worst = w;
        return true;
      };
      for (let k = 1; k <= 8 && worst < TOUCH_GOAL; k++) better({ ...rc, second: { ...rc.second, L: Math.min(TOUCH_SECOND_MAX_L, s.rc.second.L + 0.04 * k) } });
      // a theme's light second colour flattens the shades of a mid-light trim: then the second is tried darker, down to TURN_L_MIN
      // (pass 6: a warm second colour no darker than its warm floor: a darker gold is olive)
      const secondMin = inWarm(s.rc.second) && s.rc.second.C >= NEUTRAL_C ? warmFloor(s.rc.second.h) : TURN_L_MIN;
      if (s.theme) for (let k = 1; k <= 12 && worst < TOUCH_WANT; k++) better({ ...rc, second: { ...rc.second, L: Math.max(secondMin, s.rc.second.L - 0.04 * k) } });
      if (s.accentMade) for (const dL of [0.08, -0.08, 0.16, -0.16]) if (worst < TOUCH_GOAL) better({ ...rc, accent: { ...rc.accent, L: clamp(s.rc.accent.L + dL, ACCENT_L_MIN, ACCENT_L_MAX) } });
      // a dark main on grey armour next to near-blacks: the main up to MAIN_LIFT_MAX lighter; a theme moves its three colours together (its lightness gaps hold)
      // (pass 6 d: a warm main stays on its warm floor: the cap of 0.62 turned a lifted lemon back into khaki)
      const mainLo = inWarm(s.rc.main) && s.rc.main.C >= NEUTRAL_C ? warmFloor(s.rc.main.h) : 0.3, mainHi = s.theme ? 0.9 : Math.max(0.62, mainLo);
      for (const dL of [0.03, 0.06, 0.09, 0.12, -0.03, -0.06]) if (worst < TOUCH_WANT) better({ ...rc, main: { ...rc.main, L: clamp(s.rc.main.L + dL, mainLo, mainHi) } });
      if (s.theme) {
        const base = rc;
        for (let dL = 0.03; dL <= MAIN_LIFT_MAX + 1e-9 && worst < TOUCH_WANT; dL += 0.03) {
          better({ ...base, main: { ...base.main, L: Math.min(0.9, base.main.L + dL) }, second: { ...base.second, L: Math.min(TOUCH_SECOND_MAX_L, base.second.L + dL) }, accent: { ...base.accent, L: Math.min(ACCENT_L_MAX, base.accent.L + dL) } });
        }
      }
    }
    if (s.optional === true && (r.mainSpread > MAIN_SPREAD_MAX || (r.minRoleDelta > 0 && r.minRoleDelta < CONTRAST_MIN) || worst < TOUCH_FLOOR)) continue;
    if (r.mainSpread > MAIN_SPREAD_MAX) { skipped.push({ id: s.id, name: s.name, reason: "the main colours of the pieces would differ by " + r.mainSpread.toFixed(3) }); continue; }
    if (r.minRoleDelta > 0 && r.minRoleDelta < CONTRAST_MIN) { skipped.push({ id: s.id, name: s.name, reason: "two roles would end up too close" }); continue; }
    if (worst < TOUCH_FLOOR) { skipped.push({ id: s.id, name: s.name, reason: "touching colours would blur together (" + Math.round(worst * 100) + "% of their contrast kept)" }); continue; }
    // pass 5 (pictures): two "From <piece>" cards of one grey Digimon came out as the same tinted robot: an own-colours card that looks like one already offered is dropped
    // pass 8 (pictures): Guagreymon From head = From torso (the same pale gold body and pink-mauve upper) although 16% of its texels differ: an own-colours
    // card whose changes look the same as an earlier own card's on OWN_COPY of the surface the eye sees is dropped too
    if (s.id.startsWith("own-")) {
      const look = lookOf(r.after);
      if (offered.some((o) => lookGap(o, look) < OWN_SAME_SHARE)) continue;
      if (ownLooks.some((o) => copyShare(o, look, origLook, eyeWeight) >= OWN_COPY)) continue;
      offered.push(look); ownLooks.push(look);
    } else offered.push(lookOf(r.after));
    seen.push(rc); seenSeeds.push(s.rc);
    palettes.push({
      id: s.id, name: s.name, kind: s.kind, targets: r.targets, minDelta: r.minRoleDelta, worstTouch: worst, kept: keptCount,
      roles: { main: rgbOf(rc.main), second: rgbOf(rc.second), accent: rgbOf(rc.accent), turns: rc.turns }, mainSpread: r.mainSpread,
    });
  }
  // a theme saved by its fallback is not skipped; a theme skipped twice is listed once (its first reason)
  const gone = skipped.filter((x, k) => !palettes.some((p) => p.id === x.id) && skipped.findIndex((y) => y.id === x.id) === k);
  return { palettes, skipped: gone, families: groups.length, protectedFamilies: keptCount };
}
