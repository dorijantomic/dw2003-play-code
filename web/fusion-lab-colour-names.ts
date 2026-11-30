// Fusion Lab: plain names for colours. Pure maths, no page code. A colour card is named by its piece and the Digimon that piece comes from
// ("Head - Tuskmon"); a colour family by where it sits, its role and a colour word ("Tip - accent, gold", "Main skin, dark green").
// Everything is measured: the colour word from the family's mean colour in OKLab, the place from the faces whose sheet texels belong to the family
// (their position on the piece), the role from the palette code (fusion-lab-palette-whole.ts). What is not known is left out, never made up.
import { deltaE, lchOf } from "./fusion-lab-palette.js";
import type { Role } from "./fusion-lab-palette-whole.js";

/** a colour in words: lightness and hue from OKLab ("dark green", "gold", "light grey") */
export function colourWord(rgb: readonly number[]): string {
  const { L, C, h } = lchOf(rgb);
  if (C < 0.03) {                                                  // no hue worth naming
    if (L < 0.3) return "black";
    if (L < 0.5) return "dark grey";
    if (L < 0.75) return "grey";
    if (L < 0.92) return "light grey";
    return "white";
  }
  const hue = hueWord(h, L);
  if (hue === "brown" || hue === "gold") return hue;               // these two already say how light they are
  if (L < 0.4) return "dark " + hue;
  if (L > 0.8) return "light " + hue;
  return hue;
}

/** OKLCH hue angle (degrees) to a colour name; the angles are where the OKLab primaries and secondaries sit */
function hueWord(h: number, L: number): string {
  if (h < 15 || h >= 355) return "red";
  if (h < 40) return "red";
  if (h < 65) return L < 0.55 ? "brown" : "orange";
  if (h < 98) return L < 0.5 ? "brown" : L < 0.88 ? "gold" : "yellow";
  if (h < 118) return "yellow";
  if (h < 135) return "lime";
  if (h < 170) return "green";
  if (h < 200) return "teal";
  if (h < 235) return "cyan";
  if (h < 285) return "blue";
  if (h < 325) return "purple";
  return "pink";
}

/** a role in the words of a colour family name: the whole-Digimon palette gives the same colour to the same role on every piece */
export function roleWord(role: Role | null): string | null {
  if (role === null) return null;
  if (role === "main") return "main skin";
  if (role === "second") return "second colour";
  if (role === "accent") return "accent";
  return "keeps its look";
}

const cap = (s: string): string => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** "Tip - accent, gold", "Main skin, dark green", "Dark green" (nothing known but the colour) */
export function familyName(where: string | null, role: Role | null, colour: string): string {
  const r = roleWord(role);
  if (where) return cap(where) + " - " + (r ? r + ", " : "") + colour;
  if (r) return cap(r) + ", " + colour;
  return cap(colour);
}

/** "Head - Tuskmon": the piece and the Digimon it comes from (the piece alone when the Digimon is not known) */
export function cardName(label: string, donor: string | null): string {
  return donor ? label + " - " + donor : label;
}

/** "bones 7-9", "bones 3, 5, 8-10": a bone list as short words */
export function boneRange(bones: readonly number[]): string {
  const s = [...new Set(bones)].sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < s.length;) {
    let j = i;
    while (j + 1 < s.length && (s[j + 1] ?? 0) === (s[j] ?? 0) + 1) j++;
    parts.push(j > i + 1 ? (s[i] ?? 0) + "-" + (s[j] ?? 0) : s.slice(i, j + 1).join(", "));
    i = j + 1;
  }
  return (s.length === 1 ? "bone " : "bones ") + parts.join(", ");
}

/** a family's faces need this share on bones of one known part word to be named by it (the same share the torso uses to move a family to a swapped piece) */
export const PART_SHARE = 0.6;

/**
 * The real part word of a colour family ("Horn", "Wing", "Hand"): `faces` = how many faces of the family sit on each bone, `names` = the part word of each
 * bone as /api/partnames sends it (a bone with no entry has no known name). Returns the word when at least PART_SHARE of ALL the family's faces sit on
 * bones with that one word; null otherwise (the measured place word is used then; nothing is guessed).
 */
export function partWordOf(faces: ReadonlyMap<number, number>, names: Readonly<Record<string, string>>): string | null {
  let total = 0;
  const by = new Map<string, number>();
  for (const [bone, n] of faces) {
    total += n;
    const w = names[String(bone)];
    if (w) by.set(w, (by.get(w) ?? 0) + n);
  }
  if (total < 1) return null;
  let best: string | null = null, bn = 0;
  for (const [w, n] of by) if (n > bn) { best = w; bn = n; }
  return best !== null && bn / total >= PART_SHARE ? best : null;
}

export type Vec3 = readonly [number, number, number];
/** one face of the model: where it is (rest pose, fuse coordinates: y down, +z front) and the piece its bone belongs to */
export interface FacePoint { piece: string; at: Vec3; }

/** how much of its range a family must stay within, and how far from the middle it must sit, to be given a place */
const SPREAD_MAX = 0.22;
const OFFSET_MIN = 0.22;

interface Axis { word: [string, string]; at: (p: Vec3) => number; }

/**
 * Where does a family sit on its piece? `all` = every face of the piece, `own` = the faces whose texels belong to the family, `root` = the joint the
 * piece hangs on (null for the torso). Each direction (distance from the joint, up-down, front-back) is measured as a 0..1 position within the piece;
 * the family gets the direction where it sits clearly to one side (its faces stay within a narrow band, well away from the middle). Null = no place
 * can be told (the family spreads over the piece, or there are too few faces).
 */
export function whereOnPiece(all: readonly Vec3[], own: readonly Vec3[], root: Vec3 | null): string | null {
  if (all.length < 6 || own.length < 2) return null;
  const axes: Axis[] = [];
  if (root) axes.push({ word: ["base", "tip"], at: (p) => Math.hypot(p[0] - root[0], p[1] - root[1], p[2] - root[2]) });
  axes.push({ word: ["top", "underside"], at: (p) => p[1] });
  axes.push({ word: ["back", "front"], at: (p) => p[2] });
  let best: { word: string; score: number } | null = null;
  for (const ax of axes) {
    const all1 = all.map(ax.at);
    const lo = Math.min(...all1), hi = Math.max(...all1);
    if (hi - lo < 1e-6) continue;
    const t = own.map((p) => (ax.at(p) - lo) / (hi - lo));
    const mean = t.reduce((a, b) => a + b, 0) / t.length;
    const sd = Math.sqrt(t.reduce((a, b) => a + (b - mean) ** 2, 0) / t.length);
    const off = Math.abs(mean - 0.5);
    if (sd > SPREAD_MAX || off < OFFSET_MIN) continue;
    const score = off - sd;
    if (!best || score > best.score) best = { word: mean < 0.5 ? ax.word[0] : ax.word[1], score };
  }
  return best ? best.word : null;
}

// ---- naming every family: part words, mixes of parts, the body's own places, and measured detail words (Eyes, Claws, Wing membrane)

/** one face of the model with the bone it hangs on; `at` = its middle (rest pose); `w` = how much of the family sits on it (texels of the family on this face; 1 for a plain face) */
export interface BoneFace { bone: number; at: Vec3; w: number; }
/** a colour family that touches this one on the sheet, with how many texels touch */
export interface Neighbour {
  mean: readonly number[];
  n: number;
  /** "piece|family id" of the family on the other side of the touch (a touch between two shades of one family has the family's own key); without it the touch counts as the skin around */
  key?: string;
}
/** everything measured about one colour family: the faces that show its texels (each with how many of its texels it shows), its size and its neighbours */
export interface FamilyMeasure {
  /** "piece|family id"; lets small families that touch each other be seen as one cluster (an eye of several colour families) */
  key?: string;
  piece: string;
  faces: readonly BoneFace[];
  texels: number;
  pieceTexels: number;
  mean: readonly number[];
  neighbours: readonly Neighbour[];
}
/** the model the families sit on: the part word of each bone (/api/partnames), the skeleton and every face */
export interface ModelMeasure {
  names: Readonly<Record<string, string>>;
  par: readonly number[];
  origin: readonly (readonly number[])[];
  faces: readonly BoneFace[];
  /** the piece each bone belongs to ("head", "torso", ...); the head of the model is the bones of the head piece. Without it the bones with the part word "Head" are the head */
  pieceOf?: readonly string[];
}

/** part words that are listed together when a family spreads over several of them ("Arms", "Legs"); the other words stand for themselves */
const GROUP_WORD: Readonly<Record<string, string>> = {
  Head: "Head", Jaw: "Head", Shoulder: "Arms", "Upper arm": "Arms", Forearm: "Arms", Hand: "Arms",
  Thigh: "Legs", Shin: "Legs", Foot: "Legs", Toe: "Legs", Wing: "Wings", Tentacle: "Tentacles", Ornament: "Ornaments",
};
const BODY = "Body";
const HEAD_PLACES = new Set([BODY, "Chest", "Belly", "Back", "Hips"]);
/** a bucket needs this share of the family's faces to count as a part it is spread over */
const SPREAD_SHARE = 0.08;
/** this many parts (or more) = "All over" */
const ALL_OVER_PARTS = 4;
/** an Eyes family is smaller than this share of the head's texels */
const EYE_SIZE = 0.03;
/** Eyes: this share of the faces on the head's bones in the front half of the head; how far from the middle (share of the head's width) each eye sits */
const EYE_FRONT = 0.8;
/** the front of the head starts this far along its length (front-back): a long snout puts the eyes of Agumon at 0.33..0.46 of it, not in the front half */
const EYE_FRONT_AT = 0.3;
const EYE_SIDE = 0.08;
/** an eye spot: how far (share of the head, up-down and front-back) its faces may spread around their middle on each side */
const EYE_BLOB = 0.1;
/** how different (OKLab) the family must be from the family it touches most, to be an eye or a claw; an eye of several families: the cluster from the skin around it */
const DETAIL_CONTRAST = 0.18;
/** Claws: a family this small (share of its piece's texels), sitting in the last part of a hand or foot chain, light (OKLab L above CLAW_LIGHT) or dark (below CLAW_DARK) */
const CLAW_LIGHT = 0.78;
const CLAW_DARK = 0.3;
const CLAW_SIZE = 0.13;
const CLAW_TIP = 0.7;
const CLAW_CONTRAST = 0.14;
/** Wing membrane: at least this many faces and this share of all faces on wing bones; flat = the thinnest spread over the widest */
const MEMBRANE_FACES = 8;
const MEMBRANE_SHARE = 0.25;
const MEMBRANE_FLAT = 0.2;
/** a membrane hangs on one or two wing bones; a wing of many bones is feathers or plates, which are not named a membrane */
const MEMBRANE_BONES = 2;

const FEET = new Set(["Hand", "Foot", "Toe"]);

/** weight and weighted mean / standard deviation of a measured value over faces */
const wsum = (fs: readonly BoneFace[]): number => fs.reduce((a, f) => a + f.w, 0);
function wmean(fs: readonly BoneFace[], v: (f: BoneFace) => number): number {
  const w = wsum(fs);
  return w > 0 ? fs.reduce((a, f) => a + f.w * v(f), 0) / w : 0;
}
function wsd(fs: readonly BoneFace[], v: (f: BoneFace) => number, m: number): number {
  const w = wsum(fs);
  return w > 0 ? Math.sqrt(fs.reduce((a, f) => a + f.w * (v(f) - m) ** 2, 0) / w) : 0;
}

interface Box { lo: Vec3; hi: Vec3; }
function boxOf(ps: readonly Vec3[]): Box | null {
  const first = ps[0];
  if (!first) return null;
  const lo: [number, number, number] = [first[0], first[1], first[2]], hi: [number, number, number] = [first[0], first[1], first[2]];
  for (const p of ps) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a] ?? 0, p[a] ?? 0); hi[a] = Math.max(hi[a] ?? 0, p[a] ?? 0); }
  return { lo, hi };
}
/** 0..1 position of a point along one axis of a box (0.5 when the box has no extent there) */
function tAt(b: Box, p: Vec3, a: 0 | 1 | 2): number {
  const w = b.hi[a] - b.lo[a];
  return w < 1e-6 ? 0.5 : (p[a] - b.lo[a]) / w;
}

/** smallest and largest standard deviation along the principal directions of a point cloud (3 by 3 covariance, closed form) */
export function spreadOf(ps: readonly Vec3[]): { thin: number; wide: number } {
  const n = ps.length;
  if (n < 3) return { thin: 0, wide: 0 };
  const c: Vec3 = [ps.reduce((t, p) => t + p[0], 0) / n, ps.reduce((t, p) => t + p[1], 0) / n, ps.reduce((t, p) => t + p[2], 0) / n];
  let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
  for (const p of ps) {
    const x = p[0] - c[0], y = p[1] - c[1], z = p[2] - c[2];
    xx += x * x / n; yy += y * y / n; zz += z * z / n; xy += x * y / n; xz += x * z / n; yz += y * z / n;
  }
  const q = (xx + yy + zz) / 3;
  const p2 = (xx - q) ** 2 + (yy - q) ** 2 + (zz - q) ** 2 + 2 * (xy * xy + xz * xz + yz * yz);
  const p = Math.sqrt(p2 / 6);
  if (p < 1e-12) return { thin: 0, wide: 0 };
  const det = ((xx - q) * ((yy - q) * (zz - q) - yz * yz) - xy * (xy * (zz - q) - yz * xz) + xz * (xy * yz - (yy - q) * xz)) / (p * p * p);
  const phi = Math.acos(Math.max(-1, Math.min(1, det / 2))) / 3;
  const e1 = q + 2 * p * Math.cos(phi), e3 = q + 2 * p * Math.cos(phi + (2 * Math.PI) / 3);
  return { thin: Math.sqrt(Math.max(0, e3)), wide: Math.sqrt(Math.max(0, e1)) };
}

/** Names the colour families of one model by what they are. Everything comes from numbers: the part word of the bones under the family's faces (/api/partnames),
 *  the family's place in the box of the body (the bones with no part word), the head, the end of a hand or foot chain, and how flat it is. When a detail rule is not
 *  clearly met the plain part word is given, never a guessed one. */
export class FamilyNamer {
  private readonly bodyBox: Box | null;
  private readonly bodyFaces: number;
  private readonly headBox: Box | null;
  private readonly headFaces: number;
  private readonly headTexels: number;
  private readonly wingFaces: number;
  /** per hand/foot bone: the top bone of its chain (the same word going up); per top bone: the farthest face from its origin */
  private readonly chainTop = new Map<number, number>();
  private readonly chainReach = new Map<number, number>();

  private readonly m: ModelMeasure;
  /** the families given at construction, by key (to follow the touches of an eye cluster) */
  private readonly byKey = new Map<string, FamilyMeasure>();

  constructor(m: ModelMeasure, families: readonly FamilyMeasure[]) {
    this.m = m;
    for (const f of families) if (f.key !== undefined) this.byKey.set(f.key, f);
    const body = m.faces.filter((f) => this.wordOf(f.bone) === null);
    this.bodyBox = boxOf(body.map((f) => f.at));
    this.bodyFaces = body.length;
    const head = m.faces.filter((f) => this.isHead(f.bone));
    this.headBox = boxOf(head.map((f) => f.at));
    this.headFaces = head.length;
    this.wingFaces = m.faces.filter((f) => this.wordOf(f.bone) === "Wing").length;
    this.headTexels = families.reduce((s, f) => s + wsum(f.faces.filter((x) => this.isHead(x.bone))), 0);
    for (const f of m.faces) {
      const w = this.wordOf(f.bone);
      if (w === null || !FEET.has(w)) continue;
      const top = this.topOf(f.bone, w);
      this.chainTop.set(f.bone, top);
      this.chainReach.set(top, Math.max(this.chainReach.get(top) ?? 0, this.fromBone(top, f.at)));
    }
  }

  private wordOf(bone: number): string | null { return this.m.names[String(bone)] ?? null; }

  /** a bone of the head: of the head piece (a skull bone has no part word, Agumon's), or, when the pieces are not known, one with the part word "Head" */
  private isHead(bone: number): boolean {
    const pieces = this.m.pieceOf;
    return pieces ? pieces[bone] === "head" : this.wordOf(bone) === "Head";
  }

  private fromBone(bone: number, at: Vec3): number {
    const o = this.m.origin[bone] ?? [0, 0, 0];
    return Math.hypot(at[0] - (o[0] ?? 0), at[1] - (o[1] ?? 0), at[2] - (o[2] ?? 0));
  }

  private topOf(bone: number, word: string): number {
    let b = bone;
    for (let i = 0; i < 64; i++) {
      const p = this.m.par[b] ?? -1;
      if (p < 0 || this.wordOf(p) !== word) break;
      b = p;
    }
    return b;
  }

  /** the name of the part a family sits on ("Head", "Body and arms", "Eyes", "Chest", "All over"), or null when no face shows it */
  where(f: FamilyMeasure): string | null {
    if (f.faces.length < 1) return null;
    const named = this.eyes(f) ?? this.claws(f) ?? this.membrane(f) ?? this.byParts(f);
    return f.piece === "head" && named !== null && HEAD_PLACES.has(named) ? "Head" : named;      // a head piece family on bones with no part word (Agumon's skull bone) is the head's, not the chest
  }

  private contrast(f: FamilyMeasure): number | null {
    let best: Neighbour | null = null;
    for (const n of f.neighbours) if (!best || n.n > best.n) best = n;
    return best ? deltaE(f.mean, best.mean) : null;
  }

  /** a family that could be (part of) an eye: nearly all on the head and small */
  private smallOnHead(f: FamilyMeasure): boolean {
    const wOn = wsum(f.faces.filter((x) => this.isHead(x.bone)));
    return wOn >= 1 && wOn / wsum(f.faces) >= 0.8 && wOn / this.headTexels < EYE_SIZE;
  }

  /** the family and every small head family it touches, directly or through others (one eye can be made of several colour families that touch each other) */
  private eyeCluster(f: FamilyMeasure): FamilyMeasure[] {
    const out: FamilyMeasure[] = [f];
    if (f.key === undefined || !this.smallOnHead(f)) return out;
    const seen = new Set<string>([f.key]);
    for (let i = 0; i < out.length; i++) {
      for (const n of out[i]?.neighbours ?? []) {
        const g = n.key === undefined || seen.has(n.key) ? undefined : this.byKey.get(n.key);
        if (!g || n.key === undefined || !this.smallOnHead(g)) continue;
        seen.add(n.key);
        out.push(g);
      }
    }
    return out;
  }

  /** how different (OKLab) a group of families is from the skin around it: the colour of the touches that are not inside the group (averaged over the touching texels). An eye of
   *  several colours needs only one of them clearly different from the skin (the mix of them can be as muddy as the skin), so the largest difference of a family of the group counts. */
  private contrastTo(group: readonly FamilyMeasure[]): number | null {
    const keys = new Set<string>();
    for (const g of group) if (g.key !== undefined) keys.add(g.key);
    let n = 0;
    const around = [0, 0, 0];
    for (const g of group) {
      for (const x of g.neighbours) {
        if (x.key !== undefined && keys.has(x.key)) continue;
        n += x.n;
        for (let a = 0; a < 3; a++) around[a] = (around[a] ?? 0) + x.n * (x.mean[a] ?? 0);
      }
    }
    if (n < 1) return null;
    const skin = around.map((v) => v / n);
    return Math.max(...group.map((g) => deltaE(g.mean, skin)));
  }

  /** Eyes: one family, or a cluster of small families that touch each other, that is a small, front, paired (or centred) spot on the head and clearly different from the skin around it */
  private eyes(f: FamilyMeasure): string | null {
    const cluster = this.eyeCluster(f);
    if (cluster.length > 1 && this.isEyeSpot(cluster, this.contrastTo(cluster))) return "Eyes";
    return this.isEyeSpot([f], this.contrast(f)) ? "Eyes" : null;
  }

  /** `contrast` = how different the group is from the skin around it (OKLab); the shape and place rules are measured over all faces of the group */
  private isEyeSpot(group: readonly FamilyMeasure[], contrast: number | null): boolean {
    const hb = this.headBox;
    if (!hb || this.headFaces < 6 || this.headTexels < 1) return false;
    const faces = group.flatMap((g) => g.faces);
    const on = faces.filter((x) => this.isHead(x.bone));
    const wOn = wsum(on);
    if (wOn < 2 || wOn / wsum(faces) < 0.8 || wOn / this.headTexels >= EYE_SIZE) return false;
    const front = wsum(on.filter((x) => tAt(hb, x.at, 2) >= EYE_FRONT_AT)) / wOn;
    if (front < EYE_FRONT) return false;
    const width = hb.hi[0] - hb.lo[0];
    if (width < 1e-6) return false;
    const mid = (hb.hi[0] + hb.lo[0]) / 2;
    const side = (x: BoneFace): number => (x.at[0] - mid) / width;
    const left = wsum(on.filter((x) => side(x) < -EYE_SIDE)), right = wsum(on.filter((x) => side(x) > EYE_SIDE));
    const centred = on.every((x) => Math.abs(side(x)) <= EYE_SIDE);
    const paired = left / wOn >= 0.3 && right / wOn >= 0.3 && Math.abs(wmean(on, side)) < 0.05;
    if (!centred && !paired) return false;
    for (const blob of centred ? [on] : [on.filter((x) => side(x) < 0), on.filter((x) => side(x) >= 0)]) {      // an eye is a small spot: a family that runs along the mouth or the jaw is not
      for (const a of [1, 2] as const) {
        const t = (x: BoneFace): number => tAt(hb, x.at, a);
        if (blob.length > 0 && wsd(blob, t, wmean(blob, t)) > EYE_BLOB) return false;
      }
    }
    return contrast !== null && contrast >= DETAIL_CONTRAST;
  }

  private claws(f: FamilyMeasure): string | null {
    if (f.pieceTexels < 1 || f.texels / f.pieceTexels >= CLAW_SIZE) return null;
    const on = f.faces.filter((x) => { const w = this.wordOf(x.bone); return w !== null && FEET.has(w); });
    if (wsum(on) < 2 || wsum(on) / wsum(f.faces) < 0.8) return null;
    const reachOf = (x: BoneFace): number => {
      const top = this.chainTop.get(x.bone);
      const reach = top === undefined ? 0 : this.chainReach.get(top) ?? 0;
      return top === undefined || reach < 1e-6 ? NaN : this.fromBone(top, x.at) / reach;
    };
    if (on.some((x) => Number.isNaN(reachOf(x)))) return null;
    const t = wmean(on, reachOf);
    if (t < CLAW_TIP || wsd(on, reachOf, t) > 0.2) return null;
    const L = lchOf(f.mean).L;
    if (L > CLAW_DARK && L < CLAW_LIGHT) return null;                              // only a light or a dark colour reads as a claw
    const c = this.contrast(f);
    return c !== null && c >= CLAW_CONTRAST ? "Claws" : null;
  }

  private membrane(f: FamilyMeasure): string | null {
    const on = f.faces.filter((x) => this.wordOf(x.bone) === "Wing");
    if (on.length < MEMBRANE_FACES || wsum(on) / wsum(f.faces) < 0.8 || this.wingFaces < 1) return null;
    if (on.length / this.wingFaces < MEMBRANE_SHARE || new Set(on.map((x) => x.bone)).size > MEMBRANE_BONES) return null;
    const s = spreadOf(on.map((x) => x.at));
    return s.wide > 1e-6 && s.thin / s.wide < MEMBRANE_FLAT ? "Wing membrane" : null;
  }

  /** the place on the body of the family's faces that hang on bones with no part word: "Chest", "Belly", "Back", "Hips" or "Body" */
  private bodyPlace(f: FamilyMeasure): string {
    const bb = this.bodyBox;
    const own = f.faces.filter((x) => this.wordOf(x.bone) === null);
    if (!bb || this.bodyFaces < 6 || own.length < 2) return BODY;
    const ty = (x: BoneFace): number => tAt(bb, x.at, 1), tz = (x: BoneFace): number => tAt(bb, x.at, 2);
    const my = wmean(own, ty), mz = wmean(own, tz), sy = wsd(own, ty, my), sz = wsd(own, tz, mz);
    if (sz <= 0.25 && mz < 0.35) return "Back";
    if (sy <= 0.25 && my > 0.75) return "Hips";
    if (sz <= 0.25 && mz > 0.65 && sy <= 0.3) return my < 0.5 ? "Chest" : "Belly";
    if (sy <= 0.2 && my < 0.25) return "Chest";
    return BODY;
  }

  private byParts(f: FamilyMeasure): string {
    const total = wsum(f.faces);
    const words = new Map<string, number>(), groups = new Map<string, number>();
    for (const x of f.faces) {
      const w = this.wordOf(x.bone);
      const key = w ?? BODY, g = w === null ? BODY : GROUP_WORD[w] ?? w;
      words.set(key, (words.get(key) ?? 0) + x.w);
      groups.set(g, (groups.get(g) ?? 0) + x.w);
    }
    const top = (m: ReadonlyMap<string, number>): [string, number][] => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const w = top(words)[0];
    if (w && w[0] !== BODY && w[1] / total >= PART_SHARE) return w[0];
    const g = top(groups);
    const first = g[0];
    if (first && first[1] / total >= PART_SHARE) return first[0] === BODY ? this.bodyPlace(f) : first[0];
    const parts = g.filter((x) => x[1] / total >= SPREAD_SHARE);
    if (parts.length >= ALL_OVER_PARTS) return "All over";
    const second = g[1];
    if (first && second) return first[0] + " and " + second[0].toLowerCase();
    return first ? first[0] : BODY;
  }
}

/** the sheet texels (index row by row) a face covers: the texels whose middle lies inside its UV triangle (`uv` = u0 v0 u1 v1 u2 v2 on a 256 by 256 grid); a face too small to cover a middle gives the texel of its own middle */
export function faceTexels(uv: readonly number[], width: number, height: number): number[] {
  const px = [0, 2, 4].map((i) => ((uv[i] ?? 0) / 256) * width), py = [0, 2, 4].map((i) => ((uv[i + 1] ?? 0) / 256) * height);
  const [x0 = 0, x1 = 0, x2 = 0] = px, [y0 = 0, y1 = 0, y2 = 0] = py;
  const den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
  const out: number[] = [];
  if (Math.abs(den) > 1e-9) {
    const xa = Math.max(0, Math.floor(Math.min(x0, x1, x2))), xb = Math.min(width - 1, Math.floor(Math.max(x0, x1, x2)));
    const ya = Math.max(0, Math.floor(Math.min(y0, y1, y2))), yb = Math.min(height - 1, Math.floor(Math.max(y0, y1, y2)));
    for (let ty = ya; ty <= yb; ty++) {
      for (let tx = xa; tx <= xb; tx++) {
        const cx = tx + 0.5, cy = ty + 0.5;
        const l0 = ((y1 - y2) * (cx - x2) + (x2 - x1) * (cy - y2)) / den, l1 = ((y2 - y0) * (cx - x2) + (x0 - x2) * (cy - y2)) / den;
        if (l0 >= -0.001 && l1 >= -0.001 && 1 - l0 - l1 >= -0.001) out.push(ty * width + tx);
      }
    }
  }
  if (out.length === 0) {
    const tx = Math.min(width - 1, Math.max(0, Math.floor(((x0 + x1 + x2) / 3))));
    const ty = Math.min(height - 1, Math.max(0, Math.floor(((y0 + y1 + y2) / 3))));
    out.push(ty * width + tx);
  }
  return out;
}
