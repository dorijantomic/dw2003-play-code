// Fusion Lab: LIVE piece size. Pure maths, no page code. A piece of a built fusion is a chain of bones (per side). fuse.py makes the size by
// grafting the donor part with scale S: every vertex of the chain's bones is multiplied by S, and the offset of every chain bone but the first
// (ch1 x y z of each key) is multiplied by S too; the first bone keeps the base's own joint. So a size change from the built size B to a new size
// N is the same thing applied to the built model with the factor N / B around the first bone's joint. fuse.py rounds to whole units, this does not
// (the test measures the difference).

/** the parts of a model's bone that a size change touches */
export interface SizeBone {
  parent_slot: number;
  verts: number[][];
  anim?: { ch1: number[][] };
}
export interface SizeModel { bones: SizeBone[]; timeline?: { table: { value: number }[] }[]; }
/** the idle frame's lowest (largest y) vertex of the given bones in world space, measured by the caller with the engine's own pose maths */
export type LowestFn = (model: SizeModel, bones: number[], frame: number) => number;
/** what the helper's /api/pieceinfo says about one piece */
export interface SizePiece { chains: number[][]; size: number; }
export type SizePieces = Record<string, SizePiece>;

/** the chains a bone set is made of: one per top bone of the set (its parent is not in the set), the top bone first, then the set's bones below it in bone order */
export function chainsOfSet(par: readonly number[], bones: readonly number[]): number[][] {
  const set = new Set(bones);
  const tops = [...set].filter((b) => !set.has(par[b] ?? -1)).sort((a, b) => a - b);
  return tops.map((top) => {
    const chain = [top], seen = new Set(chain);
    for (const b of [...set].sort((a, b) => a - b)) {
      let x = b;
      while (x >= 0 && !seen.has(x) && set.has(x)) x = par[x] ?? -1;
      if (!seen.has(b) && x >= 0 && seen.has(x)) { chain.push(b); seen.add(b); }
    }
    return chain;
  });
}

interface Original { verts: number[][]; ch1: number[][] | null; }

/** the sizes of one model held live; the first call per bone keeps its built values so every later factor is applied to the built shape */
export class LiveSize {
  private readonly originals = new Map<number, Original>();
  readonly model: SizeModel;
  private readonly pieces: SizePieces;
  private readonly lowest: LowestFn | null;
  private readonly rootCh1 = new Map<number, number[][]>();
  private target: number | null = null;
  /** `lowest` makes a legs size move the whole body so the feet stay on the floor (fuse.py settle_on_floor); without it the body is not moved */
  constructor(model: SizeModel, pieces: SizePieces, lowest: LowestFn | null = null) { this.model = model; this.pieces = pieces; this.lowest = lowest; }

  private legBones(): number[] {
    const own = new Set<number>();
    for (const [id, p] of Object.entries(this.pieces)) {
      if (!id.startsWith("legs")) continue;
      for (const c of p.chains) for (const b of c) own.add(b);
    }
    let grew = true;
    while (grew) {
      grew = false;
      this.model.bones.forEach((bone, i) => { if (!own.has(i) && own.has(bone.parent_slot - 1)) { own.add(i); grew = true; } });
    }
    return [...own].sort((a, b) => a - b);
  }

  private settle(): void {
    if (!this.lowest) return;
    const frame = this.model.timeline?.[0]?.table[0]?.value ?? 0;
    const bones = this.legBones();
    if (!bones.length) return;
    const now = this.lowest(this.model, bones, frame);
    if (this.target === null) { this.target = now; return; }        // the built model: its feet are where the base's were
    const d = now - this.target;
    this.model.bones.forEach((bone, i) => {
      if (bone.parent_slot - 1 >= 0 || !bone.anim) return;
      if (!this.rootCh1.has(i)) this.rootCh1.set(i, bone.anim.ch1.map((k) => k.slice()));
      bone.anim.ch1 = bone.anim.ch1.map((k) => [k[0] ?? 0, (k[1] ?? 0) - d, k[2] ?? 0, k[3] ?? 0]);
    });
  }

  /** show piece `id` at size `size` (1 = the automatic size, like the slider). Returns false when this model has no such piece. */
  set(id: string, size: number): boolean {
    const piece = this.pieces[id];
    if (!piece || !Number.isFinite(size) || size <= 0) return false;
    if (this.target === null) this.settle();                        // remember the built model's foot height before the first change
    const f = size / piece.size;
    for (const chain of piece.chains) {
      chain.forEach((b, j) => {
        const bone = this.model.bones[b];
        if (!bone) return;
        let o = this.originals.get(b);
        if (!o) {
          o = { verts: bone.verts.map((v) => v.slice()), ch1: bone.anim ? bone.anim.ch1.map((k) => k.slice()) : null };
          this.originals.set(b, o);
        }
        bone.verts = o.verts.map((v) => v.map((c) => c * f));
        if (j > 0 && bone.anim && o.ch1) bone.anim.ch1 = o.ch1.map((k) => k.map((c, i) => (i < 3 ? c * f : c)));
      });
    }
    if (id.startsWith("legs")) this.settle();
    return true;
  }
}
