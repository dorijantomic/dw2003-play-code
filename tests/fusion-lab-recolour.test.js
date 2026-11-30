// Fusion Lab: LIVE colour maths (web/fusion-lab-recolour.ts) against the helper's own numbers.
// The cases file holds made-up colour families (no disc data) with the result of fuse_colour.py make_transform for each.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LiveColour, makeTransform, matchGroup } from "../web/fusion-lab-recolour.js";

const cases = JSON.parse(readFileSync(new URL("./fusion-lab-recolour-cases.json", import.meta.url), "utf8"));

test("makeTransform gives the helper's colours (max difference 1 per channel allowed for float rounding, count the exact ones)", () => {
  let exact = 0, total = 0, worst = 0;
  for (const c of cases) {
    const got = makeTransform(c, c.target)(c.colours);
    got.forEach((rgb, i) => rgb.forEach((v, k) => {
      const d = Math.abs(v - c.expected[i][k]); total++; if (d === 0) exact++; worst = Math.max(worst, d);
    }));
  }
  console.log("recolour maths: " + exact + " of " + total + " channel values identical to the helper, worst difference " + worst);
  assert.ok(worst <= 1, "worst difference " + worst);
  assert.ok(exact / total > 0.999, "identical share " + exact / total);
});

test("LiveColour: only the texels of the chosen family change; null brings the original back", () => {
  // a 4 x 2 sheet: texels 0-2 are family 0 (two shades) of piece "a", texel 3 is in no family, texels 4-5 are family 0 of piece "b", 6 is see-through
  const px = [[200, 40, 40, 255], [100, 20, 20, 255], [200, 40, 40, 255], [9, 9, 9, 255], [200, 40, 40, 255], [100, 20, 20, 255], [200, 40, 40, 0], [0, 0, 0, 255]].flat();
  const key = (r, g, b) => (r << 16) | (g << 8) | b;
  const grp = (shades) => ({ id: 0, kind: "chromatic", mean: [160, 33, 33], keys: shades.map((s) => key(s[0], s[1], s[2])), shades });
  const bitsOf = (on) => { const b = new Uint8Array(1); on.forEach((t) => { b[t >> 3] |= 1 << (7 - (t & 7)); }); return b; };
  const masks = { A: bitsOf([0, 1, 2, 3]), B: bitsOf([4, 5, 6]) };
  const pieces = {
    a: { mask: "A", groups: [grp([[200, 40, 40, 2], [100, 20, 20, 1]])] },
    b: { mask: "B", groups: [grp([[200, 40, 40, 1], [100, 20, 20, 1]])] },
  };
  const live = new LiveColour(new Uint8ClampedArray(px), 4, 2, pieces, (s) => masks[s]);
  assert.equal(live.set("a", 0, [40, 40, 200]), true);
  const p = live.pixels;
  assert.notDeepEqual([p[0], p[1], p[2]], [200, 40, 40]);
  assert.ok((p[2] ?? 0) > (p[0] ?? 0), "texel 0 turned blue");
  assert.deepEqual([...p.slice(12, 16)], [9, 9, 9, 255], "a texel in no family is untouched");
  assert.deepEqual([...p.slice(16, 24)], [200, 40, 40, 255, 100, 20, 20, 255], "the other piece is untouched");
  assert.equal(p[3], 255);
  assert.equal(live.set("a", 0, null), true);
  assert.deepEqual([...live.pixels], px);
  assert.equal(live.set("a", 5, [1, 2, 3]), false);
});

test("matchGroup: nearest family within the helper's distance, else none", () => {
  const gs = [{ id: 0, kind: "chromatic", mean: [10, 10, 10], keys: [], shades: [] }, { id: 1, kind: "chromatic", mean: [200, 0, 0], keys: [], shades: [] }];
  assert.equal(matchGroup(gs, [190, 5, 5])?.id, 1);
  assert.equal(matchGroup(gs, [100, 200, 100]), null);
});
