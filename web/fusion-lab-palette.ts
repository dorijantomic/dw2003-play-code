// Fusion Lab: SUGGESTED PALETTES. Pure maths, no page code.
// From the colour families of a fusion (every piece) it makes ready-made palettes: four colour-wheel schemes (complementary, split-complementary,
// triadic, analogous) and nine themes (fire, ice, shadow, holy, metal, toxic, water, wind, thunder). A palette only says "family X becomes colour T"; the colour change itself
// is the same makeTransform as the manual pickers (shading kept). Colours are judged in OKLab (distance 0.02 is about the smallest visible step).
//  - The same colour in several pieces is ONE family and gets ONE new colour (an arm and the torso keep matching).
//  - Very light or very dark colours with almost no colour (eyes, whites, near-blacks) are never changed; neither are DETAIL groups (small parts that
//    sit on a hard edge of their family: eyes and marks in the colour of the face; the helper marks them).
//  - A colour-wheel scheme turns EVERY family by the same angle, so the hue relationships stay: families that differed still differ. A theme runs a hue
//    ramp from its darkest family to its lightest.
//  - A palette is skipped when two families that were told apart end up closer than CONTRAST_MIN (or than 0.8 of their old distance, if that was smaller).
//  - Contrast is also measured where it is seen: between colours that TOUCH on the sheet. A touching pair that was clearly different before (more than
//    CONTRAST_MIN) must keep TOUCH_KEEP of its old distance; the family of the smaller group of a pair that does not keeps its own colour; too many kept = skipped.
import { makeTransform, toEnc, toLin } from "./fusion-lab-recolour.js";
import type { Rgb } from "./fusion-lab-recolour.js";

/** two families must stay at least this far apart in OKLab (about 3 visible steps) */
export const CONTRAST_MIN = 0.06;
/** colours of different pieces closer than this in OKLab are the same family */
export const SAME_FAMILY = 0.03;
/** a family with less chroma than this and a very light or very dark colour is left alone (eyes, whites, near-blacks) */
export const PROTECT_CHROMA = 0.04;
export const PROTECT_LIGHT = 0.85;
export const PROTECT_DARK = 0.28;
/** a touching pair that was more than CONTRAST_MIN apart keeps at least this share of its distance */
export const TOUCH_KEEP = 0.8;
/** a palette that has to leave more than this share of the free texels in their own colours is skipped */
export const KEPT_MAX = 0.5;
/** no more than this share of the free families may end up in one hue (30 degree bin); counted from 3 coloured families on */
export const HUE_SHARE_MAX = 0.5;
const HUE_BIN = 30;

export interface Lab { L: number; a: number; b: number; }
export interface Lch { L: number; C: number; h: number; }

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const mod360 = (h: number): number => ((h % 360) + 360) % 360;

/** OKLab of a colour given as 0..255 */
export function oklabOf(rgb: readonly number[]): Lab {
  const r = toLin((rgb[0] ?? 0) / 255), g = toLin((rgb[1] ?? 0) / 255), b = toLin((rgb[2] ?? 0) / 255);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

export function lchOf(rgb: readonly number[]): Lch {
  const o = oklabOf(rgb);
  return { L: o.L, C: Math.hypot(o.a, o.b), h: mod360((Math.atan2(o.b, o.a) * 180) / Math.PI) };
}

/** linear sRGB (may leave 0..1) of an OKLab colour */
function linOf(L: number, a: number, b: number): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}

const inGamut = (c: Rgb): boolean => c.every((v) => v >= -1e-4 && v <= 1 + 1e-4);

/** 0..255 colour of OKLCH; too much chroma is reduced (same lightness and hue) until the colour exists on screen */
export function rgbOfLch(L: number, C: number, h: number): Rgb {
  const rad = (h * Math.PI) / 180, ca = Math.cos(rad), sb = Math.sin(rad);
  let lo = 0, hi = Math.max(0, C);
  if (inGamut(linOf(L, hi * ca, hi * sb))) lo = hi;
  else for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (inGamut(linOf(L, mid * ca, mid * sb))) lo = mid; else hi = mid; }
  const lin = linOf(L, lo * ca, lo * sb);
  return [0, 1, 2].map((i) => Math.round(toEnc(clamp01(lin[i] ?? 0)) * 255)) as Rgb;
}

/** distance of two colours (0..255) in OKLab */
export function deltaE(p: readonly number[], q: readonly number[]): number {
  const a = oklabOf(p), b = oklabOf(q);
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}

/** one colour family of the fusion: the colour groups of all pieces that have the same colour */
export interface Family {
  /** index in the list handed to suggestPalettes */
  id: number;
  mean: Rgb;
  texels: number;
  lch: Lch;
  /** left alone by every palette */
  protectedFamily: boolean;
  /** the positions (in the input list) of the groups that belong to it */
  members: number[];
}

/** what the palette maths needs of one colour group of one piece */
export interface PaletteGroup {
  kind: string;
  mean: readonly number[];
  texels: number;
  /** [r, g, b, texels] of every colour of the group (the colour change needs them all) */
  shades: readonly (readonly number[])[];
  /** a small part on a hard edge of its family (an eye, a mark): left alone */
  detail?: boolean;
  /** the family was measured to be the eyes (fusion-lab-colour-names.ts): left alone */
  eyes?: boolean;
  /** the piece the group belongs to ("torso", "head", "piece-16", ...): the whole-creature palettes give roles by piece (fusion-lab-palette-whole.ts) */
  piece?: string;
}

/** two colours that sit next to each other on the sheet, in the groups a and b (positions in the list handed to suggestPalettes) */
export interface PaletteTouch { a: number; b: number; ca: readonly number[]; cb: readonly number[]; n: number; }

export function isProtected(kind: string, lch: Lch, detail = false): boolean {
  return detail || kind === "dark" || (lch.C < PROTECT_CHROMA && (lch.L > PROTECT_LIGHT || lch.L < PROTECT_DARK));
}

/** join the groups of all pieces into families: the biggest first, a colour joins the first family within SAME_FAMILY of it */
export function familiesOf(groups: readonly PaletteGroup[]): Family[] {
  const order = groups.map((_, i) => i).sort((i, j) => (groups[j]?.texels ?? 0) - (groups[i]?.texels ?? 0) || i - j);
  const fams: Family[] = [];
  for (const i of order) {
    const g = groups[i];
    if (!g) continue;
    const mean: Rgb = [g.mean[0] ?? 0, g.mean[1] ?? 0, g.mean[2] ?? 0];
    const home = fams.find((f) => deltaE(f.mean, mean) < SAME_FAMILY && (f.protectedFamily === isProtected(g.kind, lchOf(mean), g.detail)));
    if (home) { home.members.push(i); home.texels += g.texels; continue; }
    const lch = lchOf(mean);
    fams.push({ id: fams.length, mean, texels: g.texels, lch, protectedFamily: isProtected(g.kind, lch, g.detail), members: [i] });
  }
  return fams;
}

/** the new colour of every family: null = unchanged */
export type Targets = (Rgb | null)[];

export type PaletteKind = "scheme" | "theme";
export interface Palette {
  id: string;
  name: string;
  kind: PaletteKind;
  /** per input group (same order as the list given to suggestPalettes): the new colour, or null when the group keeps its colour */
  targets: Targets;
  /** the smallest OKLab distance between two families in the result (the contrast the palette keeps) */
  minDelta: number;
  /** the smallest (new distance / old distance) over the touching pairs that were clearly different (1 = none touched) */
  worstTouch: number;
  /** how many families keep their own colour because their change would have blurred a touching pair */
  kept: number;
  /** whole-creature palettes: the colour of each role (turns false: a theme, far pieces take its own hues), and how far apart the main-skin colours of all pieces end up (OKLab; the target is under MAIN_SPREAD_MAX) */
  roles?: { main: Rgb; second: Rgb; accent: Rgb; turns?: boolean };
  mainSpread?: number;
  /** the paint UNITS (fuse_units.py) a whole-creature palette gives a colour of their own: a hand, foot, horn / spike / claw or weapon that is not the colour of its piece */
  units?: UnitPaint[];
}
/** how a unit stands out from its piece: "dark" / "light" = the piece colour a step darker / lighter, "bone" = ivory, "metal" = tinted silver, "main" / "second" / "accent" = that colour of the palette */
export type UnitMode = "dark" | "light" | "bone" | "metal" | "main" | "second" | "accent";
export interface UnitPaint {
  /** the unit's id ("arms-left:9") */
  id: string;
  mode: UnitMode;
  /** per colour group of the unit (same order as the unit's groups): the colour handed to the colour change, null = the group keeps its colour (the piece shows through) */
  targets: Targets;
}
export interface SkippedPalette { id: string; name: string; reason: string; }
export interface Suggestions { palettes: Palette[]; skipped: SkippedPalette[]; families: number; protectedFamilies: number; }

/** the turn (degrees) every family's hue gets in each colour-wheel scheme */
const SCHEMES: { id: string; name: string; turn: number }[] = [
  { id: "complementary", name: "Complementary", turn: 180 },
  { id: "split", name: "Split-complementary", turn: 150 },
  { id: "triadic", name: "Triadic", turn: 120 },
  { id: "analogous", name: "Analogous", turn: 30 },
];

interface Theme { id: string; name: string; hueA: number; hueB: number; kL: number; dL: number; cBase: number; cMax: number; }
/** a theme runs a hue ramp from its darkest family to its lightest; lightness is scaled (kL) and shifted (dL); chroma is a base plus a quarter of the old chroma */
const THEMES: Theme[] = [
  { id: "fire", name: "Fire", hueA: 15, hueB: 100, kL: 1, dL: 0.02, cBase: 0.16, cMax: 0.22 },
  { id: "ice", name: "Ice", hueA: 270, hueB: 190, kL: 1, dL: 0.06, cBase: 0.07, cMax: 0.12 },
  { id: "shadow", name: "Shadow", hueA: 335, hueB: 270, kL: 0.8, dL: -0.04, cBase: 0.06, cMax: 0.1 },
  { id: "holy", name: "Holy", hueA: 40, hueB: 110, kL: 0.9, dL: 0.12, cBase: 0.09, cMax: 0.14 },
  { id: "metal", name: "Metal", hueA: 255, hueB: 245, kL: 1, dL: 0, cBase: 0.015, cMax: 0.03 },
  { id: "toxic", name: "Toxic", hueA: 170, hueB: 90, kL: 1, dL: 0.03, cBase: 0.19, cMax: 0.24 },
  // the rest of the boss themes (web/fusion-lab-theme.ts): water, wind and thunder
  { id: "water", name: "Water", hueA: 255, hueB: 215, kL: 1, dL: 0.02, cBase: 0.12, cMax: 0.18 },
  { id: "wind", name: "Wind", hueA: 165, hueB: 135, kL: 1, dL: 0.08, cBase: 0.08, cMax: 0.14 },
  { id: "thunder", name: "Thunder", hueA: 70, hueB: 105, kL: 1, dL: 0.05, cBase: 0.16, cMax: 0.21 },
];

const clampL = (L: number): number => Math.min(0.95, Math.max(0.12, L));

/** what a palette wants for a family before contrast is checked: lightness, chroma and hue */
interface Want { L: number; C: number; h: number; }

/** a scheme turns every free family's hue by the same angle: the hue relationships between families stay (greys keep their lack of colour) */
function schemeWants(free: Family[], turn: number): Map<number, Want> {
  const out = new Map<number, Want>();
  for (const f of free) out.set(f.id, { L: f.lch.L, C: f.lch.C, h: mod360(f.lch.h + turn) });
  return out;
}

/** a theme runs a hue ramp from its darkest family to its lightest */
function themeWants(free: Family[], t: Theme): Map<number, Want> {
  const out = new Map<number, Want>();
  const byL = [...free].sort((a, b) => a.lch.L - b.lch.L || a.id - b.id);
  byL.forEach((f, i) => {
    const r = byL.length > 1 ? i / (byL.length - 1) : 0.5;
    out.set(f.id, { L: clampL(f.lch.L * t.kL + t.dL), C: Math.min(t.cMax, t.cBase + 0.25 * f.lch.C), h: mod360(t.hueA + (t.hueB - t.hueA) * r) });
  });
  return out;
}

/** small moves away from a wanted colour, nearest first: lightness first, then hue (a hue move of 36 degrees still reads as the same scheme) */
const NUDGES: { dL: number; dh: number; k: number }[] = (() => {
  const l: { dL: number; dh: number; k: number }[] = [];
  for (const dL of [0, 0.04, -0.04, 0.08, -0.08, 0.12, -0.12, 0.16, -0.16, 0.2, -0.2, 0.25, -0.25, 0.3, -0.3]) {
    for (const dh of [0, 10, -10, 20, -20, 30, -30]) for (const k of [1, 1.35, 0.7]) l.push({ dL, dh, k });
  }
  const cost = (n: { dL: number; dh: number; k: number }): number => Math.abs(n.dL) * 3 + Math.abs(n.dh) / 40 + Math.abs(n.k - 1);
  return l.sort((a, b) => cost(a) - cost(b));
})();

/** the colours that touch, and what a change of a group does to them (the same makeTransform the helper and the live view use) */
export class TouchTools {
  private readonly memo = new Map<string, Map<number, Rgb>>();
  /** touching pairs by group */
  readonly byGroup = new Map<number, PaletteTouch[]>();
  private readonly groups: readonly PaletteGroup[];
  constructor(groups: readonly PaletteGroup[], touches: readonly PaletteTouch[]) {
    this.groups = groups;
    for (const t of touches) {
      if (deltaE(t.ca, t.cb) <= CONTRAST_MIN) continue;
      for (const gi of new Set([t.a, t.b])) { const l = this.byGroup.get(gi); if (l) l.push(t); else this.byGroup.set(gi, [t]); }
    }
  }
  /** the colour `c` (a shade of group gi) once the group's family took `to` (null = unchanged) */
  colourAt(gi: number, to: Rgb | null, c: readonly number[]): Rgb {
    const orig: Rgb = [c[0] ?? 0, c[1] ?? 0, c[2] ?? 0];
    const g = this.groups[gi];
    if (!to || !g) return orig;
    const key = gi + "|" + to.join(",");
    let m = this.memo.get(key);
    if (!m) { m = recoloured(g, to); this.memo.set(key, m); }
    return m.get(rgbKey(c)) ?? orig;
  }
  /** new distance / old distance of the touching pair t, given what each side's group becomes */
  ratio(t: PaletteTouch, ta: Rgb | null, tb: Rgb | null): number {
    return deltaE(this.colourAt(t.a, ta, t.ca), this.colourAt(t.b, tb, t.cb)) / deltaE(t.ca, t.cb);
  }
}

/**
 * Give every free family a colour near what the palette wants that keeps it apart from every family placed before it (and from the families left alone).
 * The biggest families are placed first. Returns null with the pair that could not be kept apart when no nearby colour works.
 */
function place(fams: Family[], wants: Map<number, Want>, tools: TouchTools, famOf: Map<number, Family>, kept: ReadonlySet<number>): { map: Map<number, Rgb>; bad: [Family, Family] | null } {
  const map = new Map<number, Rgb>();
  const still = (f: Family): boolean => f.protectedFamily || kept.has(f.id);
  const placed: { f: Family; c: Rgb }[] = fams.filter(still).map((f) => ({ f, c: f.mean }));
  const free = fams.filter((f) => !still(f)).sort((a, b) => b.texels - a.texels || a.id - b.id);
  const clash = (f: Family, c: Rgb): Family | null => {
    for (const p of placed) if (deltaE(c, p.c) < Math.min(CONTRAST_MIN, 0.8 * deltaE(f.mean, p.f.mean))) return p.f;
    return null;
  };
  /** every touching pair of f's groups whose other side is settled (placed, left alone, or in f itself) keeps TOUCH_KEEP of its distance when f takes c */
  const touchOk = (f: Family, c: Rgb): boolean => {
    for (const gi of f.members) {
      for (const t of tools.byGroup.get(gi) ?? []) {
        const gj = t.a === gi ? t.b : t.a, of = famOf.get(gj);
        if (!of) continue;
        const to = of === f ? c : still(of) ? null : map.get(of.id);
        if (to === undefined) continue;                                   // the other side is not placed yet: its own placement checks this pair
        const ta = t.a === gi ? c : to, tb = t.b === gi ? c : to;
        if (tools.ratio(t, ta, tb) < TOUCH_KEEP) return false;
      }
    }
    return true;
  };
  for (const f of free) {
    const w = wants.get(f.id);
    if (!w) continue;
    let chosen: Rgb | null = null, last: Family | null = null, fallback: Rgb | null = null;
    for (const n of NUDGES) {
      const c = rgbOfLch(clampL(w.L + n.dL), w.C * n.k, mod360(w.h + n.dh));
      const hit = clash(f, c);
      if (hit) { last = hit; continue; }
      if (touchOk(f, c)) { chosen = c; break; }
      fallback ??= c;
    }
    chosen ??= fallback;
    if (!chosen) return { map, bad: [f, last ?? f] };
    map.set(f.id, chosen);
    placed.push({ f, c: chosen });
  }
  return { map, bad: null };
}

/** the smallest distance between two families in the result, and the first pair that got too close (null when none did) */
function checkContrast(fams: Family[], newMean: (f: Family) => Rgb): { min: number; bad: [Family, Family] | null } {
  let min = Infinity, bad: [Family, Family] | null = null;
  for (let i = 0; i < fams.length; i++) {
    for (let j = i + 1; j < fams.length; j++) {
      const a = fams[i], b = fams[j];
      if (!a || !b) continue;
      const now = deltaE(newMean(a), newMean(b)), was = deltaE(a.mean, b.mean);
      min = Math.min(min, now);
      if (now < Math.min(CONTRAST_MIN, 0.8 * was) && !bad) bad = [a, b];
    }
  }
  return { min: Number.isFinite(min) ? min : 0, bad };
}

/** the new colour of every colour of group `i` when the family it is in takes `to` (the same change the helper and the live view make) */
function recoloured(g: PaletteGroup, to: Rgb): Map<number, Rgb> {
  const m = new Map<number, Rgb>();
  if (!g.shades.length) return m;
  const cols: Rgb[] = g.shades.map((x) => [x[0] ?? 0, x[1] ?? 0, x[2] ?? 0]);
  const out = makeTransform({ kind: g.kind, shades: g.shades.map((x) => [...x]) }, to)(cols);
  cols.forEach((c, k) => m.set(rgbKey(c), out[k] ?? c));
  return m;
}
const rgbKey = (c: readonly number[]): number => ((c[0] ?? 0) << 16) | ((c[1] ?? 0) << 8) | (c[2] ?? 0);

/** the share of the coloured free families that share the most crowded hue bin (0 when there are fewer than 3 coloured ones) */
export function hueSpread(free: readonly Family[], newMean: (f: Family) => Rgb): number {
  const bins = new Map<number, number>();
  let n = 0;
  for (const f of free) {
    const l = lchOf(newMean(f));
    if (l.C < PROTECT_CHROMA) continue;
    const k = Math.floor(l.h / HUE_BIN);
    bins.set(k, (bins.get(k) ?? 0) + 1);
    n++;
  }
  return n < 3 ? 0 : Math.max(...bins.values()) / n;
}

/** every palette that fits these colour groups; the ones that would blur two families together are listed in skipped. */
export function suggestPalettes(groups: readonly PaletteGroup[], touches: readonly PaletteTouch[] = []): Suggestions {
  const fams = familiesOf(groups);
  const free = fams.filter((f) => !f.protectedFamily);
  const made: { id: string; name: string; kind: PaletteKind; wants: Map<number, Want> }[] = [];
  for (const s of SCHEMES) made.push({ id: s.id, name: s.name, kind: "scheme", wants: schemeWants(free, s.turn) });
  for (const t of THEMES) made.push({ id: t.id, name: t.name, kind: "theme", wants: themeWants(free, t) });
  const famOf = new Map<number, Family>();
  for (const f of fams) for (const i of f.members) famOf.set(i, f);
  const tools = new TouchTools(groups, touches);
  const pairs = [...tools.byGroup.values()].flat().filter((t, k, all) => all.indexOf(t) === k);
  const freeTexels = free.reduce((a, f) => a + f.texels, 0);
  const palettes: Palette[] = [], skipped: SkippedPalette[] = [];
  for (const m of made) {
    if (!free.length) { skipped.push({ id: m.id, name: m.name, reason: "nothing to recolour" }); continue; }
    // touching pairs: a family whose change blurs a touching pair keeps its own colour (the smaller group of the pair first); the others are placed again around it
    const kept = new Set<number>();
    let map = new Map<number, Rgb>();
    let bad: [Family, Family] | null = null;
    const target = (gi: number): Rgb | null => { const f = famOf.get(gi); return f && !kept.has(f.id) ? map.get(f.id) ?? null : null; };
    const measure = (): { worst: number; bad: PaletteTouch | null } => {
      let worst = 1, bad: PaletteTouch | null = null;
      for (const t of pairs) {
        const r = tools.ratio(t, target(t.a), target(t.b));
        worst = Math.min(worst, r);
        if (r < TOUCH_KEEP && !bad) bad = t;
      }
      return { worst, bad };
    };
    let tr: { worst: number; bad: PaletteTouch | null } = { worst: 1, bad: null };
    for (let round = 0; round <= free.length; round++) {
      ({ map, bad } = place(fams, m.wants, tools, famOf, kept));
      if (bad) break;
      tr = measure();
      if (!tr.bad) break;
      const pick = [tr.bad.a, tr.bad.b].filter((gi) => target(gi)).sort((x, y) => (groups[x]?.texels ?? 0) - (groups[y]?.texels ?? 0))[0];
      const f = pick === undefined ? undefined : famOf.get(pick);
      if (!f) break;
      kept.add(f.id);
    }
    if (bad) { skipped.push({ id: m.id, name: m.name, reason: "two colours would end up too close (" + hexOf(bad[0].mean) + " and " + hexOf(bad[1].mean) + ")" }); continue; }
    const keptTexels = free.filter((f) => kept.has(f.id)).reduce((a, f) => a + f.texels, 0);
    if (tr.bad) { skipped.push({ id: m.id, name: m.name, reason: "two colours that touch would blur together" }); continue; }
    if (keptTexels > KEPT_MAX * freeTexels) { skipped.push({ id: m.id, name: m.name, reason: "too many touching colours would blur together (" + kept.size + " families kept)" }); continue; }
    const now = (f: Family): Rgb => (kept.has(f.id) ? f.mean : map.get(f.id) ?? f.mean);
    const { min, bad: close } = checkContrast(fams, now);
    if (close) { skipped.push({ id: m.id, name: m.name, reason: "two colours would end up too close (" + hexOf(close[0].mean) + " and " + hexOf(close[1].mean) + ")" }); continue; }
    const spread = hueSpread(free, now);
    if (spread > HUE_SHARE_MAX) { skipped.push({ id: m.id, name: m.name, reason: "most families would end up in one hue" }); continue; }
    const targets: Targets = groups.map(() => null);
    for (const f of free) { const to = map.get(f.id); if (to && !kept.has(f.id)) for (const i of f.members) targets[i] = to; }
    palettes.push({ id: m.id, name: m.name, kind: m.kind, targets, minDelta: min, worstTouch: tr.worst, kept: kept.size });
  }
  return { palettes, skipped, families: fams.length, protectedFamilies: fams.length - free.length };
}

function hexOf(c: readonly number[]): string {
  return "#" + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
}
