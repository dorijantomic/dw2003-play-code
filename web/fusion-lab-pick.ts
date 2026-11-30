// Fusion Lab: the dropper. Pure maths, no page code: which sheet position (u, v) of the posed model lies under a screen point.
// The 3D window (model-viewer.html) keeps the clip matrix and the posed face corners of its last frame; the Lab turns the answer into a sheet texel.

/** the sheet position under a point: u and v as fractions of the sheet (0..1, v 0 = top row), and the nearest face corner triple that was hit */
export interface UvHit { u: number; v: number; face: number; depth: number; }

/** the 24-bit depth-buffer step of an NDC depth (-1..1): faces closer together than one step are the same depth for the card */
const depthStep = (z: number): number => Math.round((Math.min(1, Math.max(-1, z)) * 0.5 + 0.5) * 16777215);

/**
 * Nearest triangle under the point (ndcX, ndcY) (-1..1, y up). `pv` is the column-major 4x4 clip matrix, `positions` has 3 numbers per face corner
 * (3 corners per face), `uvs` 2 numbers per corner as fractions of the sheet. A triangle with a corner behind the eye is skipped. Both sides count.
 */
export function pickUv(pv: ArrayLike<number>, positions: ArrayLike<number>, uvs: ArrayLike<number>, ndcX: number, ndcY: number): UvHit | null {
  const m = (i: number): number => pv[i] ?? 0;
  const faces = Math.floor(positions.length / 9);
  let best: UvHit | null = null;
  const sx = [0, 0, 0], sy = [0, 0, 0], sz = [0, 0, 0], iw = [0, 0, 0];
  for (let f = 0; f < faces; f++) {
    let ok = true;
    for (let c = 0; c < 3; c++) {
      const o = (f * 3 + c) * 3;
      const x = positions[o] ?? 0, y = positions[o + 1] ?? 0, z = positions[o + 2] ?? 0;
      const w = m(3) * x + m(7) * y + m(11) * z + m(15);
      if (!(w > 1e-9)) { ok = false; break; }
      sx[c] = (m(0) * x + m(4) * y + m(8) * z + m(12)) / w;
      sy[c] = (m(1) * x + m(5) * y + m(9) * z + m(13)) / w;
      sz[c] = (m(2) * x + m(6) * y + m(10) * z + m(14)) / w;
      iw[c] = 1 / w;
    }
    if (!ok) continue;
    const d = (sy[1] ?? 0) - (sy[2] ?? 0), e = (sx[2] ?? 0) - (sx[1] ?? 0);
    const det = ((sx[0] ?? 0) - (sx[2] ?? 0)) * ((sy[1] ?? 0) - (sy[2] ?? 0)) + ((sx[2] ?? 0) - (sx[1] ?? 0)) * ((sy[0] ?? 0) - (sy[2] ?? 0));
    if (Math.abs(det) < 1e-14) continue;
    const px = ndcX - (sx[2] ?? 0), py = ndcY - (sy[2] ?? 0);
    const l0 = (d * px + e * py) / det;
    const l1 = (((sy[2] ?? 0) - (sy[0] ?? 0)) * px + ((sx[0] ?? 0) - (sx[2] ?? 0)) * py) / det;
    const l2 = 1 - l0 - l1;
    const eps = -1e-9;
    if (l0 < eps || l1 < eps || l2 < eps) continue;
    const depth = l0 * (sz[0] ?? 0) + l1 * (sz[1] ?? 0) + l2 * (sz[2] ?? 0);
    if (best && depthStep(depth) > depthStep(best.depth)) continue;       // the card keeps a 24-bit depth and draws LEQUAL: at the same step the face drawn later is the one on screen
    const p0 = l0 * (iw[0] ?? 0), p1 = l1 * (iw[1] ?? 0), p2 = l2 * (iw[2] ?? 0), ps = p0 + p1 + p2;   // perspective-correct weights
    let u = 0, v = 0;
    [p0, p1, p2].forEach((p, c) => { const k = (f * 3 + c) * 2; u += (p / ps) * (uvs[k] ?? 0); v += (p / ps) * (uvs[k + 1] ?? 0); });
    best = { u, v, face: f, depth };
  }
  return best;
}

/** the sheet texel (column, row) of a hit on a sheet of width x height */
export function texelOf(hit: { u: number; v: number }, width: number, height: number): [number, number] {
  return [Math.min(width - 1, Math.max(0, Math.floor(hit.u * width))), Math.min(height - 1, Math.max(0, Math.floor(hit.v * height)))];
}

/** the colour of sheet texel (x, y) from RGBA pixels, or null when it is see-through */
export function texelColour(rgba: ArrayLike<number>, width: number, x: number, y: number): [number, number, number] | null {
  const o = (y * width + x) * 4;
  if ((rgba[o + 3] ?? 0) === 0) return null;
  return [rgba[o] ?? 0, rgba[o + 1] ?? 0, rgba[o + 2] ?? 0];
}

/** the colour the 3D view shows at a sheet position, from the RGBA the viewer read off the sheet it draws (a saved variation included); null = nothing read or see-through */
export function shownColour(rgba: ArrayLike<number> | null | undefined): [number, number, number] | null {
  if (!rgba || rgba.length < 4) return null;
  return texelColour(rgba, 1, 0, 0);
}
