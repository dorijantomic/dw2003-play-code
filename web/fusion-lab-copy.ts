// Fusion Lab: the rules behind the copy buttons. Pure maths, no page code. A colour change is "the family of `piece` whose mean was `from` goes to `to`".
// Copy to the other side carries the colour changes of a piece to the same piece on the other side (the rebuild makes new colour families, found
// again by their mean); a change of one paint UNIT names its unit key ("arms-left|Hand|bone|1": fusion-lab-units.ts unitKeys) instead of a piece, because unit ids
// carry bone numbers that change in a rebuilt model, and moves with its piece to the other side; hex codes are what the swatches show and accept.
import { MATCH_DIST } from "./fusion-lab-recolour.js";
import { moveKey, pieceOfKey } from "./fusion-lab-units.js";

export type Rgb = [number, number, number];
/** piece = a piece id, or the key of one unit of a piece */
export interface ColourChange { piece: string; from: number[]; to: Rgb; }

/** "#E8862A" */
export function hexCode(c: readonly number[]): string {
  return "#" + c.slice(0, 3).map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** a typed or pasted colour: with or without #, 3 or 6 digits; null when it is not a colour */
export function parseHex(text: string): Rgb | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  const d = m ? m[1] : undefined;
  if (!d) return null;
  const f = d.length === 3 ? d.split("").map((x) => x + x) : [d.slice(0, 2), d.slice(2, 4), d.slice(4, 6)];
  return [parseInt(f[0] ?? "0", 16), parseInt(f[1] ?? "0", 16), parseInt(f[2] ?? "0", 16)];
}

/** all colour changes after "copy to the other side": `dst` takes the changes of `src` and the parts of it (and loses its own); every other piece keeps its own */
export function carryColours(all: readonly ColourChange[], src: string, dst: string): ColourChange[] {
  const keep = all.filter((c) => pieceOfKey(c.piece) !== dst);
  const moved = all.filter((c) => pieceOfKey(c.piece) === src).map((c): ColourChange => ({ piece: moveKey(c.piece, src, dst), from: [...c.from], to: c.to }));
  return [...keep, ...moved];
}

/** for each family on show (`picks`, in order) the colour a carried change gives it, or null: a change finds the nearest family of the same piece within MATCH_DIST,
 *  each change is used once and each family takes one change (the closest pairs first, so two changes near the same family do not push one another out) */
export function applyCarry(picks: readonly { piece: string; mean: readonly number[] }[], carry: readonly ColourChange[]): (Rgb | null)[] {
  const out: (Rgb | null)[] = picks.map(() => null);
  const pairs: { c: number; p: number; d: number }[] = [];
  carry.forEach((c, ci) => {
    picks.forEach((p, pi) => {
      if (p.piece !== c.piece) return;
      const d = Math.hypot((p.mean[0] ?? 0) - (c.from[0] ?? 0), (p.mean[1] ?? 0) - (c.from[1] ?? 0), (p.mean[2] ?? 0) - (c.from[2] ?? 0));
      if (d <= MATCH_DIST) pairs.push({ c: ci, p: pi, d });
    });
  });
  pairs.sort((x, y) => x.d - y.d || x.c - y.c || x.p - y.p);
  const usedChange = new Set<number>();
  for (const { c, p } of pairs) {
    if (usedChange.has(c) || out[p]) continue;
    const to = carry[c]?.to;
    if (!to) continue;
    out[p] = to; usedChange.add(c);
  }
  return out;
}
