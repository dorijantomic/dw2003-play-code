// Fusion Lab: the pure rules behind the body picker (no DOM): which Digimon can give a piece, search ranking,
// copy to the other side, and what no longer fits after the torso changes. Tested in tests/fusion-lab-logic.test.js.
import { PIECES } from "./fusion-lab-pieces.js";
import { withSize } from "./fusion-lab-pieces.js";
import type { PartKind, PieceChoice, PieceChoices, PieceSlot, Side } from "./fusion-lab-pieces.js";

/** The pieces a Digimon has by anatomy.json (GET /api/has). A Digimon missing from the map is "unknown": allowed, the build checks it. */
export interface HasPieces { arms: boolean; legs: boolean; wings: boolean; tail: boolean; }
export type HasMap = Record<string, HasPieces>;

/** One Digimon the picker can list. */
export interface DonorEntry { id: string; name: string; blocked: string | null; fusion: boolean; }

/** One cell of the body picker: the torso or one of the nine pieces, placed on the 3 x 3 body grid. */
export interface DollCell { id: string; label: string; col: 1 | 2 | 3; row: 1 | 2 | 3; slot: PieceSlot | null; }

const SLOT_BY_ID = new Map<string, PieceSlot>(PIECES.map((p) => [p.id, p]));

/** Seen from the front, as the 3D view shows it: the Digimon's left (x < 0 in the model) is on the viewer's left. */
export const SIDE_NOTE = "Left and right are as in the 3D view: the left side is the one on your left.";

function cell(id: string, col: 1 | 2 | 3, row: 1 | 2 | 3): DollCell {
  const slot = SLOT_BY_ID.get(id) ?? null;
  return { id, label: slot ? slot.label : "Torso", col, row, slot };
}

export const DOLL: readonly DollCell[] = [
  cell("wings-left", 1, 1), cell("head", 2, 1), cell("wings-right", 3, 1),
  cell("arms-left", 1, 2), cell("torso", 2, 2), cell("arms-right", 3, 2),
  cell("legs-left", 1, 3), cell("tail", 2, 3), cell("legs-right", 3, 3),
];

const NOUN: Record<PartKind, string> = { arms: "arm", legs: "leg", head: "head", tail: "tail", wings: "wing" };

export function nounOf(kind: PartKind): string { return NOUN[kind]; }

export function slotOf(id: string): PieceSlot | null { return SLOT_BY_ID.get(id) ?? null; }

export function otherSide(side: Side): Side { return side === "left" ? "right" : "left"; }

/** the id of the same piece on the other side ("arms-left" -> "arms-right"); null for head, tail and the torso */
export function otherSideId(id: string): string | null {
  const s = SLOT_BY_ID.get(id);
  if (!s || !s.side) return null;
  return `${s.kind}-${otherSide(s.side)}`;
}

/** why a Digimon cannot give this kind of piece, in plain words; null = it can (or we do not know: the build will say) */
export function lacksReason(has: HasPieces | undefined, kind: PartKind, name: string): string | null {
  if (!has || kind === "head") return null;
  return has[kind] ? null : `${name} has no ${kind === "tail" ? "tail" : kind}.`;
}

const RULES: readonly [RegExp, string][] = [
  [/line-root rule|(?<!lowest-tier )rookie rule/, "a rookie, so it cannot be fused"],
  [/lowest-tier rule/, "a rookie-level Digimon, so it cannot be fused"],
  [/no enemies\.json row and no level/, "no battle level is known for it"],
];

/** the long "blocked ..." text of the helper as one short plain line */
export function shortBlocked(text: string): string {
  for (const [re, words] of RULES) if (re.test(text)) return words;
  const first = (text.split(/(?<=\.)\s/)[0] ?? text).replace(/^blocked:?\s*/i, "");
  return first.length > 90 ? first.slice(0, 87) + "..." : first;
}

export interface DonorState { usable: boolean; reason: string | null; }

/** can this Digimon be picked for this kind of piece? `kind` null = as the torso (only the fusion rules matter) */
export function donorState(e: DonorEntry, kind: PartKind | null, has: HasMap): DonorState {
  if (e.blocked) return { usable: false, reason: shortBlocked(e.blocked) };
  if (kind) {
    const why = lacksReason(has[e.id], kind, e.name);
    if (why) return { usable: false, reason: why };
  }
  return { usable: true, reason: null };
}

/** words of a name, lower case: "Metal Greymon" -> ["metal", "greymon"] */
function words(s: string): string[] { return s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 0); }

/** Entries matching what was typed: name starts with it first, then a word starts with it, then it appears inside the name or id. */
export function matchEntries(entries: readonly DonorEntry[], query: string): DonorEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...entries];
  const ranked: { e: DonorEntry; r: number }[] = [];
  for (const e of entries) {
    const name = e.name.toLowerCase();
    let r = -1;
    if (name.startsWith(q)) r = 0;
    else if (words(e.name).some((w) => w.startsWith(q))) r = 1;
    else if (name.includes(q) || e.id.toLowerCase().includes(q)) r = 2;
    if (r >= 0) ranked.push({ e, r });
  }
  ranked.sort((a, b) => a.r - b.r || a.e.name.localeCompare(b.e.name));
  return ranked.map((x) => x.e);
}

/** the first entry Enter should pick: the top match that can be used */
export function topUsable(matches: readonly DonorEntry[], kind: PartKind | null, has: HasMap): DonorEntry | null {
  for (const e of matches) if (donorState(e, kind, has).usable) return e;
  return null;
}

/** which side of the donor a choice really uses: the one asked for, else the same side as the target (null for head, tail) */
export function effectiveDonorSide(slot: PieceSlot, ch: PieceChoice): Side | null {
  return slot.side ? (ch.donorSide ?? slot.side) : null;
}

/** true when the donor's piece goes on the opposite side from where it came from */
export function isMirrored(slot: PieceSlot, ch: PieceChoice): boolean {
  return !!ch.donor && !!slot.side && effectiveDonorSide(slot, ch) !== slot.side;
}

/** plain words for the picker card: "its right arm, mirrored" */
export function donorSideWords(slot: PieceSlot, ch: PieceChoice): string | null {
  if (!ch.donor || !slot.side) return null;
  const from = effectiveDonorSide(slot, ch);
  if (!from) return null;
  return `its ${from} ${nounOf(slot.kind)}${from !== slot.side ? ", mirrored" : ""}`;
}

/**
 * Copy a piece to the other side: the same donor and the same donor piece, mirrored onto the other side.
 * The torso's own chain differs per side, so it is dropped; the donor chain stays (it belongs to the donor's side we copy from).
 * A side that keeps the torso's own piece copies that: the other side is cleared.
 */
export function copyToOtherSide(c: PieceChoices, id: string): PieceChoices {
  const slot = SLOT_BY_ID.get(id), src = c[id], to = otherSideId(id);
  if (!slot || !src || !to) return c;
  if (!src.donor) return { ...c, [to]: withSize({ donor: null, donorSide: null, baseChain: null, donorChain: null }, src.size ?? null) };   // this side keeps the torso own piece (maybe with a size): the other side does the same
  const from = effectiveDonorSide(slot, src);
  return { ...c, [to]: withSize({ donor: src.donor, donorSide: from, baseChain: null, donorChain: src.donorChain, ...(src.add ? { add: true } : {}) }, src.size ?? null) };
}

export function clearPiece(c: PieceChoices, id: string): PieceChoices {
  return { ...c, [id]: { donor: null, donorSide: null, baseChain: null, donorChain: null } };
}

/** Which chosen pieces the torso cannot take, by anatomy: {piece id: reason}. Unknown torso = nothing flagged here (the exact check comes from the helper). */
export function torsoMisfits(c: PieceChoices, torsoName: string, torso: HasPieces | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of PIECES) {
    const ch = c[p.id];
    if (!ch || !ch.donor) continue;
    if (p.kind === "tail" || p.kind === "wings") continue;      // a tail or wings the torso lacks are ADDED, so there is nothing that no longer fits
    const why = lacksReason(torso, p.kind, torsoName);
    if (why) out[p.id] = `${why} There is nothing to replace, so this piece no longer fits. Clear it or pick another torso.`;
  }
  return out;
}

/** Keep what still fits a new torso: the torso's own chains are per torso, so they are forgotten; donors stay. */
export function carryOverToTorso(c: PieceChoices): PieceChoices {
  const out: PieceChoices = {};
  for (const [id, ch] of Object.entries(c)) out[id] = { ...ch, baseChain: null };
  return out;
}

/** Nothing chosen from any other Digimon yet? */
export function isEmptyRecipe(c: PieceChoices): boolean {
  return PIECES.every((p) => !c[p.id] || (!c[p.id]?.donor && c[p.id]?.size === undefined));
}

/** The small words in the heading of Step 4: what the player must do before saving, from the state of the build */
export function saveHeadingWords(built: boolean, matches: boolean): string {
  if (!built) return "Build first, then save.";
  return matches ? "Built. Save it below." : "The body changed: build again, then save.";
}

/** A piece card's size in words ("size 130%"); empty when the size is automatic (not set, or 100%) */
export function sizeWords(size: number | null | undefined): string {
  if (size === null || size === undefined || !Number.isFinite(size) || Math.abs(size - 1) < 1e-9) return "";
  return "size " + Math.round(size * 100) + "%";
}
