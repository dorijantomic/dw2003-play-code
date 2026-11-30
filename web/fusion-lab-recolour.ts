// Fusion Lab: LIVE colour. Pure maths, no page code. The same colour change as ~/dw3-fusion/tools/fuse_colour.py make_transform + recolour_image
// (a family's mean goes to the new colour, every shade keeps its luminance share, hue offset and saturation ratio), done on the sheet pixels in
// the page, so a colour picker recolours the 3D view at once. The helper only sends the sheet, the texel masks and the colour families once
// (GET /api/colourlive); a saved variation is still written by the helper, with the same maths.

export type Rgb = [number, number, number];

/** one colour family of a piece, as /api/colourlive sends it */
export interface LiveGroup { id: number; kind: "chromatic" | "neutral" | "dark"; mean: number[]; keys: number[]; shades: number[][]; }
export interface LivePiece { mask: string; groups: LiveGroup[]; /** [x, y, width, height]: the mask holds only this rectangle of the sheet (bits run row by row inside it); absent = the whole sheet */ box?: number[]; }
/** one paint unit (a bone of a piece, or an island of its mesh) as /api/colourlive sends it: the same as a piece, and the piece it belongs to */
export interface LiveUnit extends LivePiece { piece: string; }

/** a saved change finds its family again within this RGB distance of the family's mean (fuse_colour.py MATCH_DIST) */
export const MATCH_DIST = 90;

const mod = (a: number, n: number): number => ((a % n) + n) % n;                  // Python's % (the result has the divisor's sign)
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
/** numpy's rint: halves go to the even number */
function rint(x: number): number {
  const f = Math.floor(x), d = x - f;
  if (d < 0.5) return f;
  if (d > 0.5) return f + 1;
  return f % 2 === 0 ? f : f + 1;
}
const circDiff = (a: number, b: number): number => mod(a - b + 180, 360) - 180;

/** [h degrees 0..360, s, v] of r, g, b in 0..1 */
export function hsvOf(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const nz = d > 1e-12, dd = nz ? d : 1;
  const rc = nz && mx === r ? mod((g - b) / dd, 6) : 0;
  const gc = nz && mx === g && mx !== r ? (b - r) / dd + 2 : 0;
  const bc = nz && mx === b && mx !== r && mx !== g ? (r - g) / dd + 4 : 0;
  return [mod((rc + gc + bc) * 60, 360), mx > 0 ? d / mx : 0, mx];
}

/** r, g, b in 0..1 of h degrees, s, v */
export function rgbOfHsv(h: number, s: number, v: number): Rgb {
  const hh = mod(h, 360), c = v * s, hp = hh / 60, x = c * (1 - Math.abs(mod(hp, 2) - 1)), m = v - c;
  const i = mod(Math.floor(hp), 6);
  const rgb: Rgb = i === 0 ? [c, x, 0] : i === 1 ? [x, c, 0] : i === 2 ? [0, c, x] : i === 3 ? [0, x, c] : i === 4 ? [x, 0, c] : [c, 0, x];
  return [rgb[0] + m, rgb[1] + m, rgb[2] + m];
}

export const toLin = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toEnc = (c0: number): number => { const c = clamp(c0, 0, 1); return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055; };
const lumLin = (l: Rgb): number => 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
/** WCAG relative luminance of a colour given as 0..255 */
export function relLum(r: number, g: number, b: number): number { return lumLin([toLin(r / 255), toLin(g / 255), toLin(b / 255)]); }

function circMean(h: number[], w: number[]): number {
  let sn = 0, cs = 0;
  h.forEach((deg, i) => { const r = (deg * Math.PI) / 180, wi = w[i] ?? 0; sn += wi * Math.sin(r); cs += wi * Math.cos(r); });
  return mod((Math.atan2(sn, cs) * 180) / Math.PI, 360);
}

/** the colour change of one family (fuse_colour.py make_transform): returns a function from the colours that are in the family to their new colours */
export function makeTransform(group: { kind: string; shades: number[][] }, target: Rgb): (colours: Rgb[]) => Rgb[] {
  const w = group.shades.map((s) => s[3] ?? 0), wsum = w.reduce((a, b) => a + b, 0);
  const hsv = group.shades.map((s) => hsvOf((s[0] ?? 0) / 255, (s[1] ?? 0) / 255, (s[2] ?? 0) / 255));
  const y = group.shades.map((s) => relLum(s[0] ?? 0, s[1] ?? 0, s[2] ?? 0));
  const y0 = y.reduce((a, v, i) => a + v * (w[i] ?? 0), 0) / wsum;
  const chromatic = group.kind === "chromatic";
  const s0 = hsv.reduce((a, v, i) => a + v[1] * (w[i] ?? 0), 0) / wsum;
  const h0 = chromatic ? circMean(hsv.map((v) => v[0]), w) : 0;
  const [th, ts] = hsvOf(target[0] / 255, target[1] / 255, target[2] / 255);
  const yt = relLum(target[0], target[1], target[2]);
  return (colours: Rgb[]): Rgb[] => {
    const per = colours.map((c) => {
      const [hc, sc] = hsvOf(c[0] / 255, c[1] / 255, c[2] / 255), yc = relLum(c[0], c[1], c[2]);
      const nh = chromatic ? mod(th + circDiff(hc, h0), 360) : th;
      let ns = s0 >= 0.1 ? clamp((ts * sc) / s0, 0, 1) : clamp(ts + (sc - s0), 0, 1);
      if (ts < 1e-6) ns = 0;
      const d = rgbOfHsv(nh, ns, 1);
      const dl: Rgb = [toLin(d[0]), toLin(d[1]), toLin(d[2])];
      const yd = lumLin(dl);
      return { yc, dl, yd, ceil: yd / Math.max(Math.max(dl[0], dl[1], dl[2]), 1e-9) };
    });
    // one factor for the whole family: every shade's luminance x k (shading and order kept). A shade that its hue cannot reach (a channel would pass 1)
    // does not pull the whole family down: it is mixed towards white by about the missing luminance (the last bit eased, so shades do not run into flat white), so a brighter colour can be reached
    const k = y0 > 1e-9 ? yt / y0 : 1;
    return per.map((p) => {
      const ny = p.yc * k;
      const peak = Math.max(p.dl[0] ?? 0, p.dl[1] ?? 0, p.dl[2] ?? 0, 1e-9);
      let lin: number[];
      if (ny <= p.ceil) {
        const f = ny / Math.max(p.yd, 1e-9);
        lin = [0, 1, 2].map((i) => (p.dl[i] ?? 0) * f);
      } else {
        const t = p.ceil < 1 ? 1 - Math.exp(-(ny - p.ceil) / (1 - p.ceil)) : 1;          // eases into white: no flat white patch while the shades differ
        lin = [0, 1, 2].map((i) => ((p.dl[i] ?? 0) / peak) * (1 - t) + t);
      }
      return lin.map((v) => clamp(rint(toEnc(v) * 255), 0, 255)) as Rgb;
    });
  };
}

/** the family whose mean is nearest to `frm`, within MATCH_DIST (fuse_colour.py match_group) */
export function matchGroup(groups: LiveGroup[], frm: readonly number[]): LiveGroup | null {
  let best: LiveGroup | null = null, bd = Infinity;
  for (const g of groups) {
    const d = Math.hypot((g.mean[0] ?? 0) - (frm[0] ?? 0), (g.mean[1] ?? 0) - (frm[1] ?? 0), (g.mean[2] ?? 0) - (frm[2] ?? 0));
    if (d < bd) { best = g; bd = d; }
  }
  return best && bd <= MATCH_DIST ? best : null;
}

const keyOf = (r: number, g: number, b: number): number => (r << 16) | (g << 8) | b;

/** how much of the colour is kept on texels that are not selected (view) and how far the selected texels are lightened towards white */
export const DIM_KEEP = 0.35;
export const LIGHTEN = 0.15;

/** the sheet of one model with the texels of every colour family of every piece (and of every unit of a piece) found; a change is written into `pixels` */
export class LiveColour {
  readonly width: number;
  readonly height: number;
  /** the sheet as shown now (RGBA) */
  readonly pixels: Uint8ClampedArray;
  private readonly original: Uint8ClampedArray;
  private readonly texels = new Map<string, Int32Array>();          // "piece|group id" -> texel indices (row by row) of that family in that piece
  private readonly groups = new Map<string, LiveGroup[]>();
  private readonly byId = new Map<string, LiveGroup>();
  private readonly masks = new Map<string, { bits: Uint8Array; x: number; y: number; w: number; h: number }>();      // piece or unit id -> packed texel mask and the sheet rectangle it covers
  private readonly unitList: string[] = [];

  constructor(rgba: Uint8ClampedArray, width: number, height: number, pieces: Record<string, LivePiece>, maskBytes: (b64: string) => Uint8Array, units: Record<string, LiveUnit> = {}) {
    this.width = width; this.height = height;
    this.original = rgba.slice(); this.pixels = rgba.slice();
    this.add(pieces, maskBytes);
    this.add(units, maskBytes);
    this.unitList.push(...Object.keys(units));
  }

  private add(pieces: Record<string, LivePiece>, maskBytes: (b64: string) => Uint8Array): void {
    const { width, height } = this, rgba = this.original;       // (height is the default rectangle of a mask with no box)
    for (const [pid, piece] of Object.entries(pieces)) {
      this.groups.set(pid, piece.groups);
      const bits = maskBytes(piece.mask);
      const [bx, by, bw, bh] = [piece.box?.[0] ?? 0, piece.box?.[1] ?? 0, piece.box?.[2] ?? width, piece.box?.[3] ?? height];
      this.masks.set(pid, { bits, x: bx, y: by, w: bw, h: bh });
      const of = new Map<number, number>();
      for (const g of piece.groups) { this.byId.set(pid + "|" + g.id, g); for (const k of g.keys) of.set(k, g.id); }
      const lists = new Map<number, number[]>();
      for (let k = 0; k < bw * bh; k++) {
        if (((bits[k >> 3] ?? 0) >> (7 - (k & 7)) & 1) === 0) continue;
        const t = (by + Math.floor(k / bw)) * width + bx + (k % bw);
        const o = t * 4;
        if ((rgba[o + 3] ?? 0) === 0) continue;
        const gid = of.get(keyOf(rgba[o] ?? 0, rgba[o + 1] ?? 0, rgba[o + 2] ?? 0));
        if (gid === undefined) continue;
        const l = lists.get(gid);
        if (l) l.push(t); else lists.set(gid, [t]);
      }
      for (const [gid, l] of lists) this.texels.set(pid + "|" + gid, Int32Array.from(l));
    }
  }

  private inMask(id: string, t: number): boolean {
    const m = this.masks.get(id);
    if (!m) return false;
    const x = (t % this.width) - m.x, y = Math.floor(t / this.width) - m.y;
    if (x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
    const k = y * m.w + x;
    return (((m.bits[k >> 3] ?? 0) >> (7 - (k & 7))) & 1) === 1;
  }

  /** the sheet as it is shown with `selected` (a piece or unit id) lit: everything else dimmed (DIM_KEEP), the selected texels lightened; null = the sheet as it is */
  view(selected: string | null): Uint8ClampedArray {
    if (!selected || !this.masks.has(selected)) return this.pixels;
    const out = this.pixels.slice();
    for (let t = 0; t < this.width * this.height; t++) {
      const o = t * 4;
      if ((out[o + 3] ?? 0) === 0) continue;
      const lit = this.inMask(selected, t);
      for (let c = 0; c < 3; c++) { const v = out[o + c] ?? 0; out[o + c] = lit ? v + (255 - v) * LIGHTEN : v * DIM_KEEP; }
    }
    return out;
  }

  groupsOf(piece: string): LiveGroup[] { return this.groups.get(piece) ?? []; }

  private owners: Map<number, { piece: string; gid: number }[]> | null = null;

  /** the families whose texels include sheet texel `t` (row by row index): normally one; a texel shared by two pieces belongs to both */
  ownersAt(t: number): { piece: string; gid: number }[] {
    if (!this.owners) {
      const m = new Map<number, { piece: string; gid: number }[]>();
      for (const [k, idx] of this.texels) {
        const cut = k.lastIndexOf("|");
        const piece = k.slice(0, cut), gid = Number(k.slice(cut + 1));
        if (this.unitList.includes(piece)) continue;                       // a unit's texels are its piece's texels too: owners are pieces
        for (const x of idx) { const l = m.get(x); if (l) l.push({ piece, gid }); else m.set(x, [{ piece, gid }]); }
      }
      this.owners = m;
    }
    return this.owners.get(t) ?? [];
  }

  /** show family `gid` of `piece` in colour `to` (null = its own colours again); returns false when there is no such family */
  set(piece: string, gid: number, to: Rgb | null): boolean {
    const g = this.byId.get(piece + "|" + gid), idx = this.texels.get(piece + "|" + gid);
    if (!g || !idx) return false;
    if (!to) {
      for (const t of idx) for (let c = 0; c < 4; c++) this.pixels[t * 4 + c] = this.original[t * 4 + c] ?? 0;
      return true;
    }
    const seen = new Map<number, number>(), cols: Rgb[] = [];
    for (const t of idx) {
      const o = t * 4, k = keyOf(this.original[o] ?? 0, this.original[o + 1] ?? 0, this.original[o + 2] ?? 0);
      if (!seen.has(k)) { seen.set(k, cols.length); cols.push([this.original[o] ?? 0, this.original[o + 1] ?? 0, this.original[o + 2] ?? 0]); }
    }
    const out = makeTransform(g, to)(cols);
    for (const t of idx) {
      const o = t * 4, n = out[seen.get(keyOf(this.original[o] ?? 0, this.original[o + 1] ?? 0, this.original[o + 2] ?? 0)) ?? 0] ?? [0, 0, 0];
      this.pixels[o] = n[0]; this.pixels[o + 1] = n[1]; this.pixels[o + 2] = n[2];
    }
    return true;
  }
}
