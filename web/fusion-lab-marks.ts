// Fusion Lab: marking a piece by hand, as pure data (no DOM, no three.js). A piece is a set of bones; the user clicks bones one by one
// (toggle) or shift-clicks a second bone to take the whole chain between the last clicked bone and it.

/** The marking in progress: the chosen bones in the order they were added, the last clicked bone (the anchor for shift-click) and the undo steps. */
export interface MarkState {
  sel: readonly number[];
  anchor: number | null;
  undo: readonly (readonly number[])[];
  /** plain-word note about the last click (empty = nothing to say) */
  note: string;
}

export const emptyMark = (): MarkState => ({ sel: [], anchor: null, undo: [], note: "" });

/** Every bone from `a` to `b` when one hangs (directly or further down) under the other, the higher bone first; null when they are on different branches. */
export function chainBetween(par: readonly number[], a: number, b: number): number[] | null {
  if (!inRange(par, a) || !inRange(par, b)) return null;
  const up = (from: number, to: number): number[] | null => {
    const out = [from];
    let cur = from;
    for (let guard = 0; guard <= par.length; guard++) {
      if (cur === to) return out.reverse();
      const p = par[cur];
      if (p === undefined || p < 0) return null;
      out.push(p);
      cur = p;
    }
    return null;
  };
  return up(b, a) ?? up(a, b);
}

function inRange(par: readonly number[], b: number): boolean { return Number.isInteger(b) && b >= 0 && b < par.length; }

/** The bones highest in the tree first (by depth, then number): the order fuse.py wants a chain in. */
export function depthOrder(par: readonly number[], bones: readonly number[]): number[] {
  const depth = (b: number): number => {
    let d = 0, cur = b;
    while (inRange(par, cur) && (par[cur] ?? -1) >= 0 && d <= par.length) { cur = par[cur] ?? -1; d += 1; }
    return d;
  };
  return [...new Set(bones)].sort((x, y) => depth(x) - depth(y) || x - y);
}

function step(s: MarkState, sel: readonly number[], anchor: number | null, note: string): MarkState {
  return { sel, anchor, undo: [...s.undo, s.sel], note };
}

/** A plain click on a bone: it goes in when it was out, out when it was in. */
export function clickBone(s: MarkState, bone: number): MarkState {
  const has = s.sel.includes(bone);
  return step(s, has ? s.sel.filter((b) => b !== bone) : [...s.sel, bone], bone, "");
}

/** A shift-click: every bone between the last clicked bone and this one joins the selection. With no last bone, or two bones on different branches, nothing joins but a note says why. */
export function shiftClickBone(s: MarkState, par: readonly number[], bone: number): MarkState {
  if (s.anchor === null) return step(s, s.sel.includes(bone) ? s.sel : [...s.sel, bone], bone, "Click a first bone, then shift-click the last one of the chain.");
  const chain = chainBetween(par, s.anchor, bone);
  if (!chain) return { ...s, note: `Bones ${s.anchor} and ${bone} are not on one chain. Click bones one by one instead (a piece can be several chains, like two wings).` };
  const merged = [...s.sel];
  for (const b of chain) if (!merged.includes(b)) merged.push(b);
  return step(s, merged, bone, "");
}

export function undoMark(s: MarkState): MarkState {
  const prev = s.undo[s.undo.length - 1];
  if (!prev) return s;
  return { sel: prev, anchor: null, undo: s.undo.slice(0, -1), note: "" };
}

export function clearMark(s: MarkState): MarkState {
  return s.sel.length === 0 ? s : step(s, [], null, "");
}

/** Start from bones already saved (the undo list starts empty). */
export function markFrom(bones: readonly number[]): MarkState { return { sel: [...bones], anchor: null, undo: [], note: "" }; }

/** Every bone number named in a candidate spec ("1,2,3+7,8;5,6" or "3/5;4/6": chains, branches of one piece, the bones that travel with them, both sides). */
export function specBones(spec: string | null): number[] {
  if (!spec || /^(upper|lower|top|bottom)$/.test(spec)) return [];
  const out: number[] = [];
  for (const n of spec.split(/[;,+/]/)) {
    const v = Number(n);
    if (n.trim() !== "" && Number.isInteger(v) && v >= 0) out.push(v);
  }
  return out;
}

/** The marked bones cut into trees, one per root (a marked bone whose parent is not marked), roots in depth order, each tree's bones highest first.
 * A tree may fork (a head with jaw and horns, a hand with fingers, a wing with feathers): that is fine, fuse.py takes the line from the root to the
 * farthest tip as the main chain and lets the other bones ride along. Several trees are fine too (a side with two wings is one piece).
 * `reason` stays for the callers and is always null: a marked set is never refused here. */
export function splitChains(par: readonly number[], bones: readonly number[]): { chains: number[][]; reason: string | null } {
  const ob = depthOrder(par, bones.filter((b) => inRange(par, b)));
  const set = new Set(ob);
  const rootOf = new Map<number, number>();
  for (const b of ob) {
    const p = par[b] ?? -1;
    rootOf.set(b, set.has(p) ? (rootOf.get(p) ?? b) : b);
  }
  const chains: number[][] = [];
  for (const r of ob) if (rootOf.get(r) === r) chains.push(ob.filter((b) => rootOf.get(b) === r));
  return { chains, reason: null };
}

/** "3, 1, 2" as the plain list shown next to the model: "1, 2, 3" (highest bone first). */
export function bonesText(par: readonly number[], bones: readonly number[]): string {
  return bones.length ? depthOrder(par, bones).join(", ") : "none yet";
}
