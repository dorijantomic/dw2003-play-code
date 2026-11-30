// Fusion Lab: paint units as pure data (no DOM). A colour PIECE (head, left arm, torso ...) is made of UNITS: every bone of it that has mesh (hand, forearm,
// jaw, a wing segment ...) and the horn / spike / claw islands the helper finds in a bone's mesh. The user selects one unit or, widening, the whole piece.
// A unit id is "<piece id>:<bone>" or "<piece id>:<bone>.<island>" (fuse_units.py); a piece id has no colon.
import type { FusionColourUnit } from "./types/fusion-lab.js";

/** what is selected: one unit, or a whole piece (every unit of it) */
export type Selection = { kind: "unit"; id: string } | { kind: "piece"; id: string };

export const UNIT_SEP = ":";

/** true for "arms-left:9", false for "arms-left" */
export function isUnitId(id: string): boolean { return id.includes(UNIT_SEP); }

/** the piece a colour change or unit id belongs to ("arms-left:9" -> "arms-left", "head" -> "head") */
export function pieceOfId(id: string): string {
  const i = id.indexOf(UNIT_SEP);
  return i < 0 ? id : id.slice(0, i);
}

export interface UnitGroup { piece: string; units: FusionColourUnit[]; }

/** the units grouped by piece, pieces in the order they first appear (the helper sends them piece by piece) */
export function groupUnits(units: readonly FusionColourUnit[]): UnitGroup[] {
  const out: UnitGroup[] = [];
  for (const u of units) {
    const g = out.find((x) => x.piece === u.piece);
    if (g) g.units.push(u); else out.push({ piece: u.piece, units: [u] });
  }
  return out;
}

/** every selectable thing in list order: a piece, then its units (a piece with a single unit lists the piece only: they are the same paint) */
export function flatSelections(groups: readonly UnitGroup[]): Selection[] {
  const out: Selection[] = [];
  for (const g of groups) {
    out.push({ kind: "piece", id: g.piece });
    if (g.units.length > 1) for (const u of g.units) out.push({ kind: "unit", id: u.id });
  }
  return out;
}

export function sameSelection(a: Selection | null, b: Selection | null): boolean {
  return a === b || (!!a && !!b && a.kind === b.kind && a.id === b.id);
}

/** one step wider: a unit becomes its piece; a piece cannot get wider (null) */
export function widen(sel: Selection): Selection | null {
  return sel.kind === "unit" ? { kind: "piece", id: pieceOfId(sel.id) } : null;
}

/** the next (by = 1) or previous (by = -1) selectable thing; no current selection starts at the first (or last) */
export function stepSelection(flat: readonly Selection[], cur: Selection | null, by: 1 | -1): Selection | null {
  if (!flat.length) return null;
  const i = cur ? flat.findIndex((s) => sameSelection(s, cur)) : -1;
  if (i < 0) return flat[by === 1 ? 0 : flat.length - 1] ?? null;
  return flat[(i + by + flat.length) % flat.length] ?? null;
}

/** "Left arm > Hand" (a unit), "Left arm" (a piece) */
export function selectionPath(sel: Selection, pieceLabel: (piece: string) => string, units: readonly FusionColourUnit[]): string {
  if (sel.kind === "piece") return pieceLabel(sel.id);
  const u = units.find((x) => x.id === sel.id);
  return pieceLabel(pieceOfId(sel.id)) + " > " + (u ? u.label : sel.id);
}

/** a piece that has only one unit is the same paint as that unit: the piece's card is the place for it */
export function onlyUnit(groups: readonly UnitGroup[], piece: string): boolean {
  const g = groups.find((x) => x.piece === piece);
  return !g || g.units.length <= 1;
}

/** the bar that ends a piece id in a unit key ("arms-left|Hand|bone|1"): a unit key is a unit's name that survives a rebuild (the ids carry bone numbers, which change) */
export const KEY_SEP = "|";

/** the piece a colour change or unit key belongs to ("arms-left|Hand|bone|1" -> "arms-left", "arms-left" -> "arms-left") */
export function pieceOfKey(key: string): string {
  const i = key.indexOf(KEY_SEP);
  return i < 0 ? key : key.slice(0, i);
}

/** the word of a unit without its counting number ("Horn 2" -> "Horn", "Upper arm" stays) */
const wordOf = (label: string): string => label.replace(/\s+\d+$/, "");

/**
 * The key of every unit: its piece, its word (no number), whether it is a bone or an island of a bone's mesh, and its order among the units that have the same three
 * ("arms-left|Hand|bone|1", "head|Horn|island|2"). The list is in the helper's order (bones ascending, islands after), so the order is the same in a rebuilt model that has
 * the same parts. Returns unit id -> key.
 */
export function unitKeys(units: readonly FusionColourUnit[]): Map<string, string> {
  const out = new Map<string, string>(), seen = new Map<string, number>();
  for (const u of units) {
    const base = [u.piece, wordOf(u.label), u.island > 0 ? "island" : "bone"].join(KEY_SEP);
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    out.set(u.id, base + KEY_SEP + n);
  }
  return out;
}

/** the key of a unit moved to another piece (copy to the other side: "arms-left|Hand|bone|1" -> "arms-right|Hand|bone|1"); a plain piece id moves too; a key of another piece stays */
export function moveKey(key: string, from: string, to: string): string {
  return pieceOfKey(key) === from ? to + key.slice(from.length) : key;
}
