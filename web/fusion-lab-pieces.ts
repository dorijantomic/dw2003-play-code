// Fusion Lab: the piece rows as pure data (no DOM). One row per piece; empty row = keep the torso Digimon's own piece.
export type Side = "left" | "right";
export type PartKind = "arms" | "legs" | "head" | "tail" | "wings";

export interface PieceSlot { id: string; kind: PartKind; side: Side | null; label: string; }

export const PIECES: readonly PieceSlot[] = [
  { id: "head", kind: "head", side: null, label: "Head" },
  { id: "arms-left", kind: "arms", side: "left", label: "Left arm" },
  { id: "arms-right", kind: "arms", side: "right", label: "Right arm" },
  { id: "legs-left", kind: "legs", side: "left", label: "Left leg" },
  { id: "legs-right", kind: "legs", side: "right", label: "Right leg" },
  { id: "tail", kind: "tail", side: null, label: "Tail" },
  { id: "wings-left", kind: "wings", side: "left", label: "Left wing" },
  { id: "wings-right", kind: "wings", side: "right", label: "Right wing" },
];

/** What the user chose for one piece. donorSide null = the donor's piece on the same side (or its only one). */
export interface PieceChoice {
  donor: string | null; donorSide: Side | null; baseChain: string | null; donorChain: string | null;
  /** the user's size as a factor on the automatic scale (1.5 = 150 percent); absent = automatic */
  size?: number;
  /** the torso has no such piece (a tail or wings it lacks): the donor's piece is ADDED, not swapped in. Set from what the helper found on the torso, read back from a saved favourite. */
  add?: boolean;
}

/** the smallest and largest size the page offers (fuse.py takes 0.05 to 4) */
export const SIZE_MIN = 0.05;
export const SIZE_MAX = 2;

/** the same choice with a size (null = automatic: the key is removed; a size of 1 is automatic too) */
export function withSize(ch: PieceChoice, size: number | null): PieceChoice {
  const { size: _old, ...rest } = ch;
  if (size === null || !Number.isFinite(size) || Math.abs(size - 1) < 1e-9) return rest;
  return { ...rest, size: Math.min(SIZE_MAX, Math.max(SIZE_MIN, Math.round(size * 100) / 100)) };
}
export type PieceChoices = Record<string, PieceChoice>;

/** One op of /api/build (the same keys fuse.py reads). No `side` on a pair op = both sides from that donor (the old recipe shape). */
export interface BuildOp {
  part: PartKind; side?: Side; donor: string; donor_side?: Side; base_chain?: string; donor_chain?: string;
  /** factor on the automatic scale; absent = automatic */
  size?: number;
  /** a tail or wings the torso lacks: new bones are added (fuse.py --add) */
  add?: true;
}

/** One swap by bones (the helper's part "piece"): the torso bones base_bones are replaced by the donor's donor_bones. mirror auto = flipped when the two sets are on different sides of their bodies. */
export interface SwapOp {
  part: "piece"; base_bones: number[]; donor: string; donor_bones: number[]; mirror?: "auto" | "yes" | "no";
  /** factor on the automatic scale; absent = automatic */
  size?: number;
}
/** Add here: the donor's bones donor_bones (a bone and everything below it) hang on the torso bone attach_bone as a new piece (fuse.py --part piece --add). */
export interface AddBonesOp {
  part: "piece"; add: true; donor: string; attach_bone: number; donor_bones: number[];
  /** factor on the automatic scale; absent = automatic */
  size?: number;
}
/** The torso's OWN piece with a size and no donor (donor null): a part by its side and chain, like a pair row, only the size changes. */
export interface OwnOp { part: PartKind; side?: Side; donor: null; base_chain?: string; size: number; }
/** The torso's own bone set with a size and no donor: any connected set of its bones scaled at its first bone's joint. */
export interface OwnBonesOp { part: "piece"; donor: null; base_bones: number[]; size: number; }
/** everything a recipe holds: the old pair/side rows, the swaps by bones, and the torso's own pieces with a size */
export type RecipeOp = BuildOp | SwapOp | OwnOp | OwnBonesOp | AddBonesOp;
/** a row of the page for an own bone set: the size is absent while the row is at its own size (no op is built for it) */
export type OwnRow = Omit<OwnBonesOp, "size"> & { size?: number };
export function isAddBonesOp(o: RecipeOp): o is AddBonesOp { return o.part === "piece" && "add" in o && o.add === true; }
export function isSwapOp(o: RecipeOp): o is SwapOp { return o.part === "piece" && o.donor !== null && !isAddBonesOp(o); }
export function isOwnBonesOp(o: RecipeOp): o is OwnBonesOp { return o.part === "piece" && o.donor === null; }
export function isOwnOp(o: RecipeOp): o is OwnOp { return o.part !== "piece" && o.donor === null; }
export function isBuildOp(o: RecipeOp): o is BuildOp { return o.part !== "piece" && o.donor !== null; }

const blank = (): PieceChoice => ({ donor: null, donorSide: null, baseChain: null, donorChain: null });

export function emptyChoices(): PieceChoices {
  const c: PieceChoices = {};
  for (const p of PIECES) c[p.id] = blank();
  return c;
}

export function fillBothSides(c: PieceChoices, kind: PartKind, donor: string): PieceChoices {
  const out: PieceChoices = { ...c };
  for (const p of PIECES) if (p.kind === kind) out[p.id] = { donor, donorSide: null, baseChain: null, donorChain: null };
  return out;
}

function withChains(ch: PieceChoice, op: BuildOp): BuildOp {
  if (ch.donorChain) op.donor_chain = ch.donorChain;
  if (ch.baseChain) op.base_chain = ch.baseChain;
  if (ch.size !== undefined) op.size = ch.size;
  if (ch.add) op.add = true;
  return op;
}

const KEYWORDS: readonly string[] = ["upper", "lower", "top", "bottom"];

/** both sides' chains as one pair spec: "a;b", or one keyword (upper, lower, ...) that both sides share */
function joinChains(l: string, r: string): string {
  return l === r && KEYWORDS.includes(l) ? l : `${l};${r}`;
}

const ORDER: readonly PartKind[] = ["arms", "legs", "head", "tail", "wings"];

/** the own pieces that have a size, as ops with no donor. `chainsOf` gives the torso parts (chain specs) the card stands for; one op per part (none known = one op, the helper picks). */
export function ownOpsFromChoices(c: PieceChoices, chainsOf: (id: string) => readonly string[] | null): OwnOp[] {
  const ops: OwnOp[] = [];
  for (const p of PIECES) {
    const ch = c[p.id];
    if (!ch || ch.donor !== null || ch.size === undefined) continue;
    const specs = chainsOf(p.id);
    for (const spec of specs && specs.length ? specs : [null]) {
      const op: OwnOp = { part: p.kind, donor: null, size: ch.size };
      if (p.side) op.side = p.side;
      if (spec) op.base_chain = spec;
      ops.push(op);
    }
  }
  return ops;
}

/** the donor rows, then the own pieces with a size (`chainsOf`: see ownOpsFromChoices) */
export function opsFromChoices(c: PieceChoices, chainsOf: (id: string) => readonly string[] | null = () => null): RecipeOp[] {
  return [...donorOpsFromChoices(c), ...ownOpsFromChoices(c, chainsOf)];
}

function donorOpsFromChoices(c: PieceChoices): BuildOp[] {
  const ops: BuildOp[] = [];
  for (const kind of ORDER) {
    if (kind === "head" || kind === "tail") {
      const ch = c[kind];
      if (ch && ch.donor) ops.push(withChains(ch, { part: kind, donor: ch.donor }));
      continue;
    }
    const l = c[`${kind}-left`], r = c[`${kind}-right`];
    if (!l || !r) continue;
    const pairable = l.donor !== null && l.donor === r.donor && l.donorSide === null && r.donorSide === null && l.size === r.size &&
      (l.donorChain === null) === (r.donorChain === null) && (l.baseChain === null) === (r.baseChain === null) && !!l.add === !!r.add;
    if (pairable && l.donor) {
      const op: BuildOp = { part: kind, donor: l.donor };
      if (l.size !== undefined) op.size = l.size;
      if (l.add) op.add = true;
      if (l.donorChain && r.donorChain) op.donor_chain = joinChains(l.donorChain, r.donorChain);
      if (l.baseChain && r.baseChain) op.base_chain = joinChains(l.baseChain, r.baseChain);
      ops.push(op);
      continue;
    }
    const sides: [Side, PieceChoice][] = [["left", l], ["right", r]];
    for (const [side, ch] of sides) {
      if (!ch.donor) continue;
      const op: BuildOp = { part: kind, side, donor: ch.donor };
      if (ch.donorSide && ch.donorSide !== side) op.donor_side = ch.donorSide;
      ops.push(withChains(ch, op));
    }
  }
  return ops;
}

const addMark = (o: BuildOp): { add?: boolean } => (o.add ? { add: true } : {});

function split(s: string | undefined): [string | null, string | null] {
  if (!s) return [null, null];
  if (KEYWORDS.includes(s)) return [s, s];
  const [a, b] = s.split(";");
  return [a ?? null, b ?? null];
}

export function choicesFromOps(ops: readonly RecipeOp[]): PieceChoices {
  const c = emptyChoices();
  for (const o of ops) {
    if (isSwapOp(o) || isOwnBonesOp(o) || isAddBonesOp(o)) continue;   // a swap, an own bone set or an added bone set is not one of the nine pieces (fusion-lab-swap.ts)
    if (isOwnOp(o)) {                          // the torso's own piece with a size: the card keeps no donor
      const own = withSize({ donor: null, donorSide: null, baseChain: o.base_chain ?? null, donorChain: null }, o.size);
      for (const id of o.side ? [`${o.part}-${o.side}`] : o.part === "head" || o.part === "tail" ? [o.part] : [`${o.part}-left`, `${o.part}-right`]) c[id] = own;
      continue;
    }
    if (o.part === "head" || o.part === "tail") {
      c[o.part] = withSize({ donor: o.donor, donorSide: null, baseChain: o.base_chain ?? null, donorChain: o.donor_chain ?? null, ...addMark(o) }, o.size ?? null);
    } else if (o.side) {
      c[`${o.part}-${o.side}`] = withSize({ donor: o.donor, donorSide: o.donor_side ?? null, baseChain: o.base_chain ?? null, donorChain: o.donor_chain ?? null, ...addMark(o) }, o.size ?? null);
    } else {
      const [dl, dr] = split(o.donor_chain), [bl, br] = split(o.base_chain);
      c[`${o.part}-left`] = withSize({ donor: o.donor, donorSide: null, baseChain: bl, donorChain: dl, ...addMark(o) }, o.size ?? null);
      c[`${o.part}-right`] = withSize({ donor: o.donor, donorSide: null, baseChain: br, donorChain: dr, ...addMark(o) }, o.size ?? null);
    }
  }
  return c;
}

const WORD: Record<PartKind, string> = { arms: "arm", legs: "leg", head: "head", tail: "tail", wings: "wing" };

export function opLabel(o: RecipeOp): string {
  if (isAddBonesOp(o)) return `added bones ${o.donor_bones.join(", ")} on bone ${o.attach_bone}`;
  if (isSwapOp(o) || isOwnBonesOp(o)) return "bones " + o.base_bones.join(", ");
  const added = isBuildOp(o) && o.add ? " (added)" : "";
  if (o.part === "head" || o.part === "tail") return o.part + added;
  if (!o.side) return `${o.part} (both sides)${added}`;
  const mirror = isBuildOp(o) && o.donor_side && o.donor_side !== o.side ? ` (from its ${o.donor_side})` : "";
  return `${o.side} ${WORD[o.part]}${mirror}${added}`;
}
