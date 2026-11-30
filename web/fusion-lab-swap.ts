// Fusion Lab: swap by bones, the rules as pure data (no DOM, no helper calls). A swap replaces a set of the torso's bones by a set of a donor's bones.
// Clicking a bone lights it and everything hanging from it (the helper's /api/subtree gives that set); clicking a lit bone takes just that bone out.
import { SIZE_MAX, SIZE_MIN, isAddBonesOp, isBuildOp, isOwnBonesOp, isSwapOp } from "./fusion-lab-pieces.js";
import type { AddBonesOp, BuildOp, OwnBonesOp, OwnRow, RecipeOp, SwapOp } from "./fusion-lab-pieces.js";
import type { FusionSuggestion } from "./types/fusion-lab.js";

const sorted = (bones: readonly number[]): number[] => [...new Set(bones)].sort((a, b) => a - b);

/** the selection after a click. `subtree` = the clicked bone and all below it (from the helper). A lit bone leaves the set alone; an unlit one lights its subtree (replacing the set, or added to it with shift). */
export function toggleBones(sel: readonly number[], bone: number, subtree: readonly number[], add: boolean): number[] {
  if (sel.includes(bone)) return sel.filter((b) => b !== bone);
  return sorted(add ? [...sel, ...subtree] : subtree);
}

/** the top bone of a set: the one whose parent is not in the set (the shallowest, then the lowest number, like the helper) */
export function rootOf(par: readonly number[], bones: readonly number[]): number | null {
  const s = new Set(bones);
  const depth = (b: number): number => { let d = 0, x = b; while ((par[x] ?? -1) >= 0 && d <= par.length) { x = par[x] ?? -1; d++; } return d; };
  const tops = sorted(bones).filter((b) => !s.has(par[b] ?? -1));
  tops.sort((a, b) => depth(a) - depth(b) || a - b);
  return tops[0] ?? null;
}

/** the id the helper gives a swap in /api/pieceinfo and the colour list: "piece-<first base bone>" */
export function pieceIdOf(par: readonly number[], bones: readonly number[]): string | null {
  const r = rootOf(par, bones);
  return r === null ? null : "piece-" + r;
}

export function overlaps(a: readonly number[], b: readonly number[]): boolean {
  const s = new Set(a);
  return b.some((x) => s.has(x));
}

export function swapOp(baseBones: readonly number[], donor: string, donorBones: readonly number[]): SwapOp {
  return { part: "piece", base_bones: sorted(baseBones), donor, donor_bones: sorted(donorBones), mirror: "auto" };
}

/** the swap with a size (null or 1 = automatic: the key is removed); kept inside the page's range */
export function setSwapSize(op: SwapOp, size: number | null): SwapOp {
  const { size: _old, ...rest } = op;
  if (size === null || !Number.isFinite(size) || Math.abs(size - 1) < 1e-9) return rest;
  return { ...rest, size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size * 100) / 100)) };
}

/** sorted bone lists are the same set */
const sameBones = (a: readonly number[], b: readonly number[]): boolean => a.length === b.length && sorted(a).every((x, i) => x === sorted(b)[i]);

/** add a swap. Swaps may touch or overlap (a swap on the forearm of a swapped arm hangs on it: the helper builds them nested); only the very same torso bones replace the old swap */
export function addSwap(swaps: readonly SwapOp[], op: SwapOp): SwapOp[] {
  return [...swaps.filter((s) => !sameBones(s.base_bones, op.base_bones)), op];
}

/** for each swap the index of the swap it hangs on, or -1 (on the torso): the swap whose bones hold the parent of its top bone; else, for swaps that replace some of the same bones, the earlier one */
export function parentsOf(par: readonly number[], swaps: readonly SwapOp[]): number[] {
  return swaps.map((o, i) => {
    const root = rootOf(par, o.base_bones);
    const up = root === null ? -1 : par[root] ?? -1;
    const on = swaps.findIndex((p, j) => j !== i && up >= 0 && p.base_bones.includes(up));
    if (on >= 0) return on;
    return swaps.findIndex((p, j) => j < i && overlaps(p.base_bones, o.base_bones));
  });
}

/** take a swap away: its children stay (their bones are the torso's own bones, so they simply hang on the torso now); `kept` = the children that were on it */
export function removeSwap(par: readonly number[], swaps: readonly SwapOp[], op: SwapOp): { swaps: SwapOp[]; kept: SwapOp[] } {
  const at = swaps.indexOf(op);
  const parents = parentsOf(par, swaps);
  const kept = swaps.filter((_, i) => at >= 0 && parents[i] === at);
  return { swaps: swaps.filter((o) => o !== op), kept };
}

/** the plain words for children that stayed after their parent swap went ("" when none) */
export function nestedWords(kept: readonly SwapOp[]): string {
  if (!kept.length) return "";
  return "Kept on the torso: bones " + kept.map((o) => o.base_bones.join(", ")).join(" and bones ") + " (" + (kept.length === 1 ? "the swap that hung" : "the swaps that hung") + " on the removed one).";
}

/** the recipe's ops, apart: the old rows, the swaps by bones, the own bone sets with a size and the added bone sets (the own parts with a size are read back by choicesFromOps) */
export function splitOps(ops: readonly RecipeOp[]): { pairs: BuildOp[]; swaps: SwapOp[]; owns: OwnRow[]; adds: AddBonesOp[] } {
  const pairs: BuildOp[] = [], swaps: SwapOp[] = [], owns: OwnRow[] = [], adds: AddBonesOp[] = [];
  for (const o of ops) { if (isAddBonesOp(o)) adds.push(o); else if (isSwapOp(o)) swaps.push(o); else if (isOwnBonesOp(o)) owns.push(o); else if (isBuildOp(o)) pairs.push(o); }
  return { pairs, swaps, owns, adds };
}

// ---- "Add here": a donor bone set hung on a torso bone as a new piece (the torso keeps all its own bones)
export function addBonesOp(attach: number, donor: string, donorBones: readonly number[]): AddBonesOp {
  return { part: "piece", add: true, donor, attach_bone: attach, donor_bones: sorted(donorBones) };
}

/** the id the helper gives an added bone set in /api/pieceinfo and the colour list: "add-<torso bone>-<its first donor bone>" */
export function addPieceIdOf(op: AddBonesOp): string { return "add-" + op.attach_bone + "-" + Math.min(...op.donor_bones); }

/** the row with a size (null or 1 = automatic: the key is removed); kept inside the page's range */
export function setAddSize(op: AddBonesOp, size: number | null): AddBonesOp {
  const { size: _old, ...rest } = op;
  if (size === null || !Number.isFinite(size) || Math.abs(size - 1) < 1e-9) return rest;
  return { ...rest, size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size * 100) / 100)) };
}

/** add a row; the very same piece (same torso bone, same first donor bone) replaces the old row */
export function addAddOp(adds: readonly AddBonesOp[], op: AddBonesOp): AddBonesOp[] {
  const id = addPieceIdOf(op);
  return [...adds.filter((a) => addPieceIdOf(a) !== id), op];
}

/** copy to the other side: the same donor part (size too) on the twin torso bone; `donorTwin` = the donor's own bones on its other side (null: the donor part is in the middle, its bones stay) */
export function copyAdd(op: AddBonesOp, twinAttach: number, donorTwin: readonly number[] | null): AddBonesOp {
  const out = addBonesOp(twinAttach, op.donor, donorTwin ?? op.donor_bones);
  return op.size === undefined ? out : { ...out, size: op.size };
}

export function addWords(op: AddBonesOp, nameOf: (id: string) => string): string {
  return "added: " + nameOf(op.donor) + " bones " + op.donor_bones.join(", ") + " on torso bone " + op.attach_bone;
}

// ---- the torso's own bone sets with a size and no donor ("Only change its size" in the swap window)
export function ownBonesOp(bones: readonly number[]): OwnRow { return { part: "piece", donor: null, base_bones: sorted(bones) }; }

/** add an own row; the very same bones replace the old row */
export function addOwn(rows: readonly OwnRow[], row: OwnRow): OwnRow[] {
  return [...rows.filter((r) => !sameBones(r.base_bones, row.base_bones)), row];
}

/** the row with a size (null or 1 = its own size: the key is removed); kept inside the page's range */
export function setOwnSize(row: OwnRow, size: number | null): OwnRow {
  const { size: _old, ...rest } = row;
  if (size === null || !Number.isFinite(size) || Math.abs(size - 1) < 1e-9) return rest;
  return { ...rest, size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size * 100) / 100)) };
}

/** copy to the other side: the same size on the twin set */
export function copyOwn(row: OwnRow, twin: readonly number[]): OwnRow {
  const out = ownBonesOp(twin);
  return row.size === undefined ? out : { ...out, size: row.size };
}

/** the rows that have a size, as recipe ops */
export function ownOpsOf(rows: readonly OwnRow[]): OwnBonesOp[] {
  const out: OwnBonesOp[] = [];
  for (const r of rows) if (r.size !== undefined) out.push({ ...r, size: r.size });
  return out;
}

/** a row in plain words */
export function ownWords(row: OwnRow): string { return "bones " + row.base_bones.join(", ") + ": the torso's own, only its size"; }

/** a row in plain words */
export function swapWords(o: SwapOp, nameOf: (id: string) => string): string {
  return "bones " + o.base_bones.join(", ") + " <- " + nameOf(o.donor) + " bones " + o.donor_bones.join(", ");
}

/** the helper starts a reason with "base: " or "donor: " (which of the two sets); the page says it with its own words */
export function plainWhy(why: string | null | undefined): string {
  return (why ?? "").replace(/^(base|donor): /, "");
}

/** the twin of a set on the other side of the body: the donor sets the helper suggests for a set against its own Digimon. The twin is a mirrored suggestion with as many bones that fits closely. null = none (a piece in the middle has no twin). */
export const TWIN_SCORE = 0.25;
export function twinOf(suggestions: readonly FusionSuggestion[], own: readonly number[]): number[] | null {
  const t = suggestions.find((s) => s.mirror && s.score <= TWIN_SCORE && s.bones.length === own.length && !overlaps(s.bones, own));
  return t ? sorted(t.bones) : null;
}

/** copy to the other side: the same donor part (size too) on the twin set; mirror auto flips it when the sides differ */
export function copyOp(o: SwapOp, twin: readonly number[]): SwapOp {
  const out = swapOp(twin, o.donor, o.donor_bones);
  return o.size === undefined ? out : { ...out, size: o.size };
}
