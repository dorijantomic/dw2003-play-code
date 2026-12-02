// The sky ring of a disc arena is one strip of pictures laid left to right on its texture page (u 0 .. ~0.965).
// Round the ring the LAST picture's right edge meets the FIRST picture's left edge: the same 3D corner is used
// twice, once with the strip's far-right u and once with u = 0. The disc drew that join exactly (texel 247 and texel 0
// hold the same colour). The HD sheets were upscaled picture by picture without that wrap, so the two edge columns
// differ (measured on meft1001: the HD edge texel 3-6 levels apart in the lower sky, up to 100 where the right edge
// took the white margin's colour), and the join showed as a straight vertical tone step in the sky (bug B107).
// The pictures cannot be fixed in the file (HD sheets are generated, not in git), so the join is repaired when the
// sheet is uploaded: both edges are moved to their mean colour (the colour each one is read at) and the move fades out over FADE_TEXELS original texels.
import { TEXTURE_PAGE_TEXELS } from "../math.js";
import type { WrapJoin } from "../../types/battle3d.js";

/** u of a picture that starts on the sheet's left border (at most this). */
const LEFT_U_MAX = 0.001;
/** u of the strip's right end (at least this): the 0.9648 / 0.9336 / 0.9805 edges of the real packs. */
const RIGHT_U_MIN = 0.9;
/** Two vertices count as one 3D corner within this many pack units (the disc rounds -5887 / -5888). */
const POS_TOLERANCE = 2;
/** How far the colour move reaches into each picture, in original texels. */
const FADE_TEXELS = 8;

/** Wrap joins of one layer: 3D corners that carry both a left-border u and a right-end u at the same v. */
export function findWrapJoins(pos: readonly number[], uv: readonly number[]): WrapJoin[] {
  const count = Math.min(Math.floor(pos.length / 3), Math.floor(uv.length / 2));
  const byV = new Map<number, number[]>();
  for (let i = 0; i < count; i++) {
    const key = Math.round(uv[i * 2 + 1]! * 10000);
    const bucket = byV.get(key);
    if (bucket) bucket.push(i); else byV.set(key, [i]);
  }
  const joins = new Map<string, WrapJoin>();
  for (const ids of byV.values()) {
    for (const i of ids) {
      const uLeft = uv[i * 2]!;
      if (uLeft > LEFT_U_MAX) continue;
      for (const k of ids) {
        const uRight = uv[k * 2]!;
        if (uRight < RIGHT_U_MIN) continue;
        if (Math.abs(pos[i * 3]! - pos[k * 3]!) > POS_TOLERANCE || Math.abs(pos[i * 3 + 1]! - pos[k * 3 + 1]!) > POS_TOLERANCE
          || Math.abs(pos[i * 3 + 2]! - pos[k * 3 + 2]!) > POS_TOLERANCE) continue;
        const v = uv[i * 2 + 1]!, key = `${uLeft}|${uRight}`, j = joins.get(key);
        if (j) { j.v0 = Math.min(j.v0, v); j.v1 = Math.max(j.v1, v); }
        else joins.set(key, { uLeft, uRight, v0: v, v1: v });
      }
    }
  }
  return [...joins.values()].filter((j) => j.v1 > j.v0);
}

/** Repair the wrap joins in a sheet's raw RGBA texels (width w, height h; any whole multiple of the 256 px page). */
export function blendWrapJoins(px: Uint8Array | Uint8ClampedArray, w: number, h: number, joins: readonly WrapJoin[]): void {
  const scale = w / TEXTURE_PAGE_TEXELS, fade = Math.max(scale + 1, Math.round(FADE_TEXELS * scale));
  // The colour the join actually shows: the sheet is read at u + half an original texel, i.e. halfway between the two
  // HD columns at the centre of the edge texel, so those two columns are what must agree.
  const lo = Math.max(0, Math.floor(scale / 2) - 1), hi = Math.floor(scale / 2);
  const edge = (row: number, x0: number, out: number[]) => {
    for (let c = 0; c < 3; c++) out[c] = (px[(row * w + x0 + lo) * 4 + c]! + px[(row * w + x0 + hi) * 4 + c]!) / 2;
  };
  const left = [0, 0, 0], right = [0, 0, 0];
  for (const j of joins) {
    const xl = Math.round(j.uLeft * w), xr = Math.round(j.uRight * w);   // first column of texel 0 / of the right-end texel
    if (xr + scale > w || xl + fade > xr) continue;
    const y0 = Math.max(0, Math.floor(j.v0 * h)), y1 = Math.min(h, Math.ceil(j.v1 * h));
    for (let y = y0; y < y1; y++) {
      edge(y, xl, left); edge(y, xr, right);
      for (let k = 0; k < fade; k++) {
        const wt = k < scale ? 1 : 1 - (k - scale) / (fade - scale);   // the edge texel moves fully, then the move fades out
        const a = (y * w + xl + k) * 4, e = (y * w + xr + scale - 1 - k) * 4;
        for (let c = 0; c < 3; c++) {
          const mid = (left[c]! + right[c]!) / 2;
          px[a + c] = Math.max(0, Math.min(255, Math.round(px[a + c]! + (mid - left[c]!) * wt)));
          px[e + c] = Math.max(0, Math.min(255, Math.round(px[e + c]! + (mid - right[c]!) * wt)));
        }
      }
    }
  }
}
