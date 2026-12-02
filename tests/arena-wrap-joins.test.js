// B107: the sky ring's wrap join (last picture's right edge meets the first picture's left edge) is repaired in HD sheets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findWrapJoins, blendWrapJoins } from "../web/battle3d/core/arena-joins.js";

test("findWrapJoins pairs a left-border u with a right-end u at one 3D corner and the same v", () => {
  const p = [10, 0, 0,  10, 5, 0,  10, 0, 1,  10, 5, 1,  10, 0, 0,  10, 5, 0];   // corner 1, corner 2, two unrelated, repeat of 1,2 (right-end side)
  const uv = [0, 0.1,   0, 0.3,   0.5, 0.1,   0.5, 0.3,   0.9648, 0.1,   0.9648, 0.3];
  const j = findWrapJoins(p, uv);
  assert.equal(j.length, 1);
  assert.deepEqual(j[0], { uLeft: 0, uRight: 0.9648, v0: 0.1, v1: 0.3 });
});

test("findWrapJoins ignores corners whose v differs or that are not one 3D point", () => {
  const p = [10, 0, 0,  10, 0, 0,  10, 5, 0,  50, 5, 0];
  assert.equal(findWrapJoins(p, [0, 0.1,  0.9648, 0.2,  0, 0.3,  0.9648, 0.3]).length, 0, "different v / far apart");
  assert.equal(findWrapJoins([10, 0, 0, 10, 0, 0], [0, 0.1, 0.5, 0.1]).length, 0, "no right-end u");
});

test("findWrapJoins takes the disc's -5887 / -5888 rounding as one corner", () => {
  const p = [10, -5887, 0,  10, -5888, 0,  10, 0, 0,  10, 0, 0];
  const j = findWrapJoins(p, [0, 0.33,  0.9648, 0.33,  0, 0.5,  0.9648, 0.5]);
  assert.equal(j.length, 1);
  assert.equal(j[0].v0, 0.33); assert.equal(j[0].v1, 0.5);
});

test("blendWrapJoins moves both edges to their mean and fades the move out", () => {
  const w = 1024, h = 8, scale = 4;
  const px = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; px[o] = px[o + 1] = px[o + 2] = x < 512 ? 100 : 140; px[o + 3] = 0; }
  const join = { uLeft: 0, uRight: 0.9648, v0: 0, v1: 1 };
  const xr = Math.round(0.9648 * w);                                    // 988: first column of the right-end texel
  for (let y = 0; y < h; y++) for (let x = xr; x < xr + scale; x++) px[(y * w + x) * 4] = 160;   // right edge texel: 160 (red channel only)
  blendWrapJoins(px, w, h, [join]);
  const at = (x, c = 0) => px[(3 * w + x) * 4 + c];
  assert.equal(at(0), at(xr + scale - 1), "outermost edge columns agree");
  assert.ok(Math.abs(at(0) - (100 + 160) / 2) <= 1, "both sit at the mean");
  assert.equal(at(100), 100, "far from the join nothing moved");
  assert.equal(at(500, 3), 0, "alpha untouched");
  assert.equal(at(xr - 200), 140, "inside the picture nothing moved");
});
