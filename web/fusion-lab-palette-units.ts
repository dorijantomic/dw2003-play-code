// Fusion Lab: the paint UNITS of a whole-creature palette. A palette gives colours to colour families of PIECES; here some units (a hand, a foot, a horn / spike /
// claw, a weapon) get a colour of their own on top, because it is rare that a horn has the colour of the head, that a weapon is painted like the body, or that
// an entire arm is one colour. Pure maths, no page code (the colours of the units come from the unit rows of /api/colour: fuse_units.py).
//   * which units: by the word of the unit (Hand, Foot / Toe, Horn / Spike / Claw, Weapon), only units with texels enough to be seen, only SOMETIMES (UNIT_CHANCE per
//     kind), decided by a number made from the palette's id and the unit's piece + word (without side and counting number), so a palette always gives the same
//     answer, and both hands, both feet, all horns of one kind get the same treatment
//   * what colour: the unit takes the first of its kind's ways (a darker or lighter step of its piece's colour, ivory, tinted silver, the palette's own main /
//     second / accent colour) that is clearly (UNIT_DELTA, OKLab) not the colour its piece has in the palette; every colour family of the unit keeps its own
//     lightness step to the unit's biggest one (the shading survives), like the shades of the pieces
//   * what stays: eyes, gems, details, near-blacks and every family the piece palette keeps (role "keep") keep their colour: the piece shows through
// The colour handed to the transform is calibrated like the piece families are (calibrate): the measured colour is the wanted one.
import { deltaE, isProtected, lchOf } from "./fusion-lab-palette.js";
import type { Lch, PaletteGroup, Targets, UnitMode, UnitPaint } from "./fusion-lab-palette.js";
import { calibrate, liftWarm, meanAfter } from "./fusion-lab-palette-whole.js";
import type { RoleColours, RoleOf } from "./fusion-lab-palette-whole.js";
import type { Rgb } from "./fusion-lab-recolour.js";

/** what the palette maths needs of one paint unit */
export interface PaletteUnit {
  id: string;
  /** the piece the unit belongs to ("arms-left"): its colour families are the ones the piece palette changes */
  piece: string;
  /** the Lab's word for it ("Hand", "Horn 2") */
  label: string;
  texels: number;
  groups: readonly PaletteGroup[];
}

export type UnitKind = "hand" | "foot" | "horn" | "weapon";

/** the kind a unit word belongs to (no number): null = a unit that gets no colour of its own */
export function unitKind(label: string): UnitKind | null {
  const w = label.replace(/\s+\d+$/, "").toLowerCase();
  if (w === "hand") return "hand";
  if (w === "foot" || w === "toe") return "foot";
  if (w === "horn" || w === "spike" || w === "claw") return "horn";
  if (w === "weapon") return "weapon";
  return null;
}

/** the share of the units of a kind that get a colour of their own in a palette (not every time) */
export const UNIT_CHANCE: Readonly<Record<UnitKind, number>> = { horn: 0.75, weapon: 0.85, hand: 0.55, foot: 0.55 };
/** a unit smaller than this (texels) is too small to be seen */
export const UNIT_MIN_TEXELS = 40;
/** the colour of a unit must be at least this far (OKLab) from the colour its piece has in the palette */
export const UNIT_DELTA = 0.1;
/** a family of a unit belongs to a family of its piece when their colours are this close (OKLab) */
export const UNIT_MATCH = 0.05;

/** the ways of a kind, best first (a way that does not stand out from the piece is skipped) */
const WAYS: Readonly<Record<UnitKind, readonly UnitMode[]>> = {
  horn: ["bone", "accent", "dark", "light"],
  weapon: ["metal", "accent", "dark", "second"],
  hand: ["dark", "second", "accent", "light", "main"],
  foot: ["dark", "second", "main", "accent", "light"],
};

const DARK_STEP = 0.2;
const LIGHT_STEP = 0.22;
const BONE_L = 0.86;
const BONE_C = 0.04;
const BONE_H = 85;
const METAL_L = 0.62;
const METAL_C = 0.02;
const CHROMA_MAX = 0.2;
const L_MIN = 0.16;
const L_MAX = 0.95;
const SHADE_KEEP = 0.85;

const mod360 = (h: number): number => ((h % 360) + 360) % 360;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
const lch = (L: number, C: number, h: number): Lch => ({ L, C, h: mod360(h) });

/** a number in [0, 1) made from a text (the same text always gives the same number) */
export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 100003) / 100003;
}

/** the piece and word a unit is decided by: no side and no counting number, so both hands (and every "Horn n") share one answer */
export function unitStem(u: PaletteUnit): string {
  return u.piece.replace(/-(left|right)$/, "") + "|" + u.label.replace(/\s+\d+$/, "").toLowerCase();
}

/** the colour a family of a unit wants in a way: `a` = the colour the family has now (its piece's colour after the palette), `a0` = the same for the unit's biggest family */
function wantOf(mode: UnitMode, a: Lch, a0: Lch, rc: RoleColours): Lch {
  const keepL = (L0: number): number => clamp(L0 + (a.L - a0.L) * SHADE_KEEP, L_MIN, L_MAX);
  switch (mode) {
    case "dark": return liftWarm(lch(clamp(a.L - DARK_STEP, L_MIN, L_MAX), a.C * 0.85, a.h));
    case "light": return lch(clamp(a.L + LIGHT_STEP, L_MIN, 0.93), a.C * 0.7, a.h);
    case "bone": return lch(keepL(BONE_L), BONE_C, BONE_H);
    case "metal": {
      const tint = rc.main.C >= 0.025 ? rc.main : rc.second;
      return lch(keepL(METAL_L), METAL_C, tint.h);
    }
    default: {
      const R = rc[mode];
      const C = R.C < 0.025 ? R.C : Math.min(CHROMA_MAX, R.C * clamp(a0.C > 0.025 ? a.C / a0.C : 1, 0.4, 1.2));
      return liftWarm(lch(clamp(a.L + (R.L - a0.L) * 0.5, 0.2, 0.93), C, R.h));
    }
  }
}

interface Part { k: number; g: PaletteGroup; a: Lch; rgb: Rgb; }

/** the colour of one unit in one way, or null when its biggest family would not stand out from its piece (or the unit has nothing to paint) */
function paintIn(u: PaletteUnit, parts: readonly Part[], mode: UnitMode, rc: RoleColours): UnitPaint | null {
  const first = parts[0];
  if (!first) return null;
  const targets: Targets = u.groups.map(() => null);
  let standsOut = false;
  for (const p of parts) {
    const c = calibrate(p.g, wantOf(mode, p.a, first.a, rc));
    targets[p.k] = c.to;
    if (p === first) standsOut = deltaE(c.got, p.rgb) >= UNIT_DELTA;
  }
  return standsOut ? { id: u.id, mode, targets } : null;
}

/** the families of a unit that a palette may paint, the biggest first: not eyes, details, near-blacks or families the piece palette keeps; each with the colour its piece gives it in the palette */
function partsOf(u: PaletteUnit, groups: readonly PaletteGroup[], roles: readonly RoleOf[], targets: Targets): Part[] {
  const mine = groups.map((g, j) => ({ g, j })).filter((x) => x.g.piece === u.piece);
  const out: Part[] = [];
  u.groups.forEach((g, k) => {
    if (g.eyes === true) return;
    let best: { j: number; d: number } | null = null;
    for (const m of mine) { const d = deltaE(g.mean, m.g.mean); if (d < UNIT_MATCH && (!best || d < best.d)) best = { j: m.j, d }; }
    let rgb: Rgb;
    if (best) {
      const g0 = groups[best.j], r = roles[best.j];
      if (!g0 || !r || r.role === "keep") return;
      const t = targets[best.j];
      const m = t ? meanAfter(g0, t) : g0.mean;
      rgb = [m[0] ?? 0, m[1] ?? 0, m[2] ?? 0];
    } else {
      if (isProtected(g.kind, lchOf(g.mean), g.detail === true)) return;
      rgb = [g.mean[0] ?? 0, g.mean[1] ?? 0, g.mean[2] ?? 0];
    }
    out.push({ k, g, a: lchOf(rgb), rgb });
  });
  return out.sort((x, y) => y.g.texels - x.g.texels || x.k - y.k);
}

/**
 * The colours the units get in one palette: `groups` / `roles` / `targets` = the piece palette (one entry per colour family of every piece), `rc` = its three
 * colours, `key` = the palette's id (decides which units, and the order of the ways).
 */
export function planUnitPaints(units: readonly PaletteUnit[], groups: readonly PaletteGroup[], roles: readonly RoleOf[], targets: Targets, rc: RoleColours, key: string): UnitPaint[] {
  const out: UnitPaint[] = [];
  for (const u of units) {
    const kind = unitKind(u.label);
    if (!kind || u.texels < UNIT_MIN_TEXELS) continue;
    const stem = key + "|" + unitStem(u);
    if (hash01(stem + "|on") >= UNIT_CHANCE[kind]) continue;
    const parts = partsOf(u, groups, roles, targets);
    if (!parts.length) continue;
    const ways = WAYS[kind], turn = hash01(stem + "|way") < 0.5 ? 0 : 1;
    for (let w = 0; w < ways.length; w++) {
      const mode = ways[(w + turn) % ways.length];
      const paint = mode ? paintIn(u, parts, mode, rc) : null;
      if (paint) { out.push(paint); break; }
    }
  }
  return out;
}
