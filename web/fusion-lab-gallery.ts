// Fusion Lab: the parts gallery, the plain rules (no page code). The helper (/api/gallery) lists every matching part of every usable Digimon; this file
// filters, orders and words them, and does the camera maths for the picture of one part. fusion-lab-gallery-ui.ts shows them, fusion-lab-gallery-render.ts draws them.

/** one card: a part of one Digimon, as the helper lists it */
export interface GalleryCard {
  model: string;
  /** head, arms, legs, wings, tail, or "bones" (a set of bones that fits the bones to replace) */
  kind: string;
  /** the side the part was read from (arms, legs, wings), or null */
  side: "left" | "right" | null;
  /** the bone list of the one chain (or the set of bones) the card stands for */
  spec: string;
  bones: number[];
  trusted: boolean;
  limits: string[];
  /** 0..1, higher fits better */
  fit: number;
  /** the plain words under the name: how this part fits */
  hint: string;
  /** the part's size in body heights of its own Digimon */
  size: number;
  /** the name of its picture in the private picture folder */
  key: string;
  /** the picture is already in that folder */
  cached: boolean;
  /** swap sets only: the set sits on the other side of the body and would be mirrored */
  mirror?: boolean;
}
/** the base Digimon's own set of bones of a part kind (a horn, a mane...): the bones to light when a card of that kind is used */
export interface BasePart { bones: number[]; side: "left" | "right" | null; }
export interface GalleryReply { ok: boolean; why: string | null; kind: string; cards: GalleryCard[]; seconds: number; error?: string; base_parts?: BasePart[]; }
/** what the helper answers for one picture: corners (x y z) in the model's rest pose and their sheet positions (u v), as flat lists */
export interface PartGeom { model: string; bones: number[]; height: number; pos: number[]; uv: number[]; key: string; error?: string; }

export interface KindChip { id: string; label: string; }
/** the pieces of the doll: each has its own slot, a card of these kinds fills it */
export const PIECE_CHIPS: readonly KindChip[] = [
  { id: "head", label: "Heads" }, { id: "arms", label: "Arms" }, { id: "legs", label: "Legs" },
  { id: "wings", label: "Wings" }, { id: "tail", label: "Tails" },
];
/** the parts that are no limb (the helper's role words): a card of these kinds is used through "Swap by bones" */
export const PART_CHIPS: readonly KindChip[] = [
  { id: "horn", label: "Horns" }, { id: "mane", label: "Manes" }, { id: "cape", label: "Capes" }, { id: "shell", label: "Shells" },
  { id: "hand", label: "Hands" }, { id: "foot", label: "Feet" }, { id: "shoulder", label: "Shoulders" }, { id: "neck", label: "Necks" },
  { id: "jaw", label: "Jaws" }, { id: "tentacle", label: "Tentacles" }, { id: "ornament", label: "Ornaments" }, { id: "weapon", label: "Weapons" },
];
/** the kinds the filter row of a piece's gallery offers */
export const KIND_CHIPS: readonly KindChip[] = [...PIECE_CHIPS, ...PART_CHIPS];
/** the swap window's row: its own best-fit list first, then the parts that are no limb */
export const SWAP_CHIPS: readonly KindChip[] = [{ id: "bones", label: "Best fit" }, ...PART_CHIPS];

/** a card of this kind has no piece on the doll: it is a set of bones used through "Swap by bones" */
export function isPartKind(kind: string): boolean { return PART_CHIPS.some((k) => k.id === kind); }

/** the base's set of bones a part card replaces: the one on the card's own side, else the first; null when the base has none of that kind */
export function baseSetFor(card: Pick<GalleryCard, "side">, parts: readonly BasePart[]): BasePart | null {
  return parts.find((p) => p.side === card.side) ?? parts[0] ?? null;
}

export type SortMode = "fit" | "name";

/** the name search: every word typed must be in the Digimon's name (case ignored); nothing typed = every card */
export function matchesName(name: string, typed: string): boolean {
  const words = typed.toLowerCase().split(/\s+/).filter((w) => w !== "");
  const n = name.toLowerCase();
  return words.every((w) => n.includes(w));
}

/** the cards to show: the name search applied, then ordered (best fit first, ties by name; or by name only) */
export function shownCards(cards: readonly GalleryCard[], typed: string, sort: SortMode, nameOf: (model: string) => string): GalleryCard[] {
  const keep = cards.filter((c) => matchesName(nameOf(c.model), typed));
  const byName = (a: GalleryCard, b: GalleryCard): number => nameOf(a.model).localeCompare(nameOf(b.model)) || a.spec.localeCompare(b.spec);
  return keep.sort(sort === "name" ? byName : (a, b) => (b.fit - a.fit) || byName(a, b));
}

/** how many cards of each kind a list has (for the numbers on the chips) */
export function countByKind(cards: readonly GalleryCard[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of cards) out[c.kind] = (out[c.kind] ?? 0) + 1;
  return out;
}

/** the side the page passes to applyDonor: null when the card's part is on the same side as the slot (or the part has no side), else the card's side (mirrored onto the slot) */
export function donorSideFor(card: Pick<GalleryCard, "side">, slotSide: "left" | "right" | null): "left" | "right" | null {
  return slotSide !== null && card.side !== null && card.side !== slotSide ? card.side : null;
}

/** the address of a cached picture */
export function thumbPath(key: string): string { return "/api/partthumb?key=" + encodeURIComponent(key); }

/** the picture camera: a part's corners (fuse coordinates: y down, left x < 0, front +z) turned the way the models are shown (upright, front toward the camera) */
export interface Bounds { cx: number; cy: number; cz: number; radius: number; }
export function boundsOf(pos: ArrayLike<number>): Bounds | null {
  const n = Math.floor(pos.length / 3);
  if (n < 1) return null;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = -(pos[i * 3] ?? 0), y = -(pos[i * 3 + 1] ?? 0), z = -(pos[i * 3 + 2] ?? 0);
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (y < y0) y0 = y; if (y > y1) y1 = y;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  }
  const radius = Math.max(Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2, 1e-6);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, cz: (z0 + z1) / 2, radius };
}

/** the same three-quarter view for every part: from the front, a little to the side and above */
export const VIEW_AZIMUTH = 0.5;
export const VIEW_ELEVATION = 0.25;
export const VIEW_FOV = 30;

/** the eye: on the sphere around the part that just holds it in the picture. The model's front looks toward -z (view coordinates), the eye sits there. */
export function eyeFor(b: Bounds): [number, number, number] {
  const dist = (b.radius / Math.sin((VIEW_FOV * Math.PI) / 360)) * 1.08;
  return [
    b.cx + dist * Math.sin(VIEW_AZIMUTH) * Math.cos(VIEW_ELEVATION),
    b.cy + dist * Math.sin(VIEW_ELEVATION),
    b.cz - dist * Math.cos(VIEW_AZIMUTH) * Math.cos(VIEW_ELEVATION),
  ];
}

/** a graphics card name that is a software renderer: the gallery refuses to draw there */
export function isSoftwareRenderer(name: string): boolean { return /swiftshader|llvmpipe|software|softpipe|basic render/i.test(name); }
