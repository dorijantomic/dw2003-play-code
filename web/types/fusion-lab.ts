import type { BuildOp, RecipeOp } from "../fusion-lab-pieces.js";
import type { DollCell, HasMap } from "../fusion-lab-logic.js";
import type { BodyFacts } from "../fusion-lab-bodygroups.js";

/** One line shown on a piece card. block = the build cannot run until it is fixed. */
export interface FusionNote { level: "block" | "warn" | "info"; text: string; }

/** One part found on a model by /api/candidates (a bone list = the spec; with side=, ONE side's bone list). */
export interface FusionCandidate {
  index: number;
  spec: string;
  pair_spec: string;
  text: string;
  height: number;
  trusted: boolean;
  reasons: string[];
  /** the part was marked by hand (part_overrides.json), not found by fuse.py */
  by_hand: boolean;
  /** plain-word reasons why this torso cannot take a piece here (fuse.part_limits); empty = it can */
  limits: string[];
}

/** What the lab builds: the base model plus its ops (web/fusion-lab-pieces.ts). */
export interface FusionLabRecipe {
  base: string | null;
  ops: RecipeOp[];
}

/** What the helper told us about one piece card: parts found on the torso and on the donor, and the notes they lead to. */
export interface FusionPieceInfo {
  baseCands: FusionCandidate[] | null;
  donorCands: FusionCandidate[] | null;
  /** the torso cannot take a piece here at all (no such part, or every candidate has a limit): the card is greyed */
  locked: string | null;
  /** the torso has no such piece (a tail or wings): the card offers to ADD one instead of replacing */
  canAdd: boolean;
  notes: FusionNote[];
}

/** One card of the body picker. */
export interface FusionPieceView {
  cell: DollCell;
  el: HTMLDivElement;
  pick: HTMLButtonElement;
  nameEl: HTMLSpanElement;
  donorEl: HTMLSpanElement;
  howEl: HTMLSpanElement;
  notesEl: HTMLDivElement;
  chainsEl: HTMLDivElement;
  actsEl: HTMLDivElement;
  info: FusionPieceInfo;
  /** bumped per refresh; a late reply checks it before painting */
  token: number;
}

/** /api/has */
export interface FusionHasReply { has: HasMap; }

/** /api/colour: one colour family of a piece (a hue with its shades, the greys, or the near-blacks). shades = [r, g, b, texel count], darkest first. */
export interface FusionColourGroup { id: number; name: string; kind: string; mean: number[]; texels: number; shades: number[][]; /** a small part on a hard edge of its family (an eye, a mark) */ detail?: boolean; }
/** two colours that sit next to each other on the sheet (groups a and b of the piece) and were clearly different */
export interface FusionColourTouch { a: number; b: number; ca: number[]; cb: number[]; n: number; }
export interface FusionColourPiece { texels: number; shared: number; groups: FusionColourGroup[]; touch?: FusionColourTouch[]; }
/** /api/colour: one paint UNIT (fuse_units.py): a bone of a piece that has mesh, or a horn / spike / claw island of a bone's mesh. id = "<piece>:<bone>" or "<piece>:<bone>.<island>". */
export interface FusionColourUnit { id: string; piece: string; bone: number; /** 0 = the bone's own mesh, k = island k of the bone */ island: number; label: string; texels: number; shared: number; groups: FusionColourGroup[]; touch?: FusionColourTouch[]; /** an island's face indices in its bone (a click on the model finds the island by them); absent for a bone's own mesh */ faces?: number[]; }
/** one saved change of a variation: the family of `piece` whose mean colour is `from` becomes `to` */
export interface FusionColourChange { piece: string; from: number[]; to: number[]; }
export interface FusionVariation { name: string; slug: string; id: string; changes: FusionColourChange[]; made: string; }
/** `surface`: each colour piece's share of the model's surface (rest-pose triangle area; an older helper sends none) */
export interface FusionColourReply { model: string; pieces: Record<string, FusionColourPiece>; sheet: number; colours: number; variations: FusionVariation[]; surface?: Record<string, number>; /** the paint units in order (an older helper sends none) */ units?: FusionColourUnit[]; }
/** GET /api/colourlive: what the page needs to recolour one colour family at a time in the 3D view */
export interface FusionColourLiveReply {
  width: number; height: number; png: string;
  uvs: Record<string, number[][]>;
  pieces: Record<string, FusionLivePiece>;
  /** the paint units, each on texels of its own (an older helper sends none) */
  units?: Record<string, FusionLivePiece & { piece: string }>;
}
export interface FusionLivePiece { mask: string; /** [x, y, width, height] of the sheet rectangle the mask holds (a unit); absent = the whole sheet */ box?: number[]; groups: { id: number; kind: "chromatic" | "neutral" | "dark"; mean: number[]; keys: number[]; shades: number[][] }[]; }
export interface FusionVariationReport { applied: { piece: string; group: string; texels: number }[]; missing: FusionColourChange[]; copied: string[]; sheet: number; }
export interface FusionVariationReply { ok: boolean; id: string; slug: string; report: FusionVariationReport; variations: FusionVariation[]; error?: string; }
export interface FusionVariationListReply { ok: boolean; variations: FusionVariation[]; error?: string; }
/** POST /api/variations (name, changes) and /api/variations/delete (slug) */
export interface FusionVariationBody { model: string; name?: string; changes?: FusionColourChange[]; slug?: string; }

/** A POST body to the lab's server (web/fusion-lab.ts). */
export interface FusionLabBody {
  base?: string | null;
  ops?: RecipeOp[];
  /** a model id the server should reuse instead of rebuilding */
  out?: string;
  name?: string;       // a saved favourite's name
  recipe?: FusionLabRecipe;  // a saved favourite's recipe (base, ops)
  model?: string;      // the model id a favourite or boss is built from
}

/** /api/models: one Digimon model. */
export interface FusionModelEntry { id: string; name: string; rookie: boolean; blocked: string | null; }
/** /api/models: one earlier fusion. */
export interface FusionBuiltEntry { id: string; name: string | null; blocked: string | null; }
export interface FusionModelsReply { models: FusionModelEntry[]; fusions: FusionBuiltEntry[]; rookie_note: string; }

/** /api/bodyfacts: the body facts of every Digimon model folder (species type, tags, body plan, wings) */
export interface FusionBodyFactsReply { facts: Record<string, BodyFacts>; }

/** what the datalist knows about one id */
export interface FusionListEntry { label: string; rookie: boolean; blocked: string | null; }

/** /api/attacks */
export interface FusionAttackItem { technique: string; bodyPart: string; style?: string | null; }
export interface FusionAttacksReply { known: boolean; mine: FusionAttackItem[]; others: FusionAttackItem[]; }

export interface FusionCandidatesReply { candidates: FusionCandidate[]; trusted: boolean; reasons: string[]; error?: string; }

/** /api/build */
export interface FusionBuildReply {
  ok: boolean; model: string | null; output?: string; seconds?: number; command?: string; error?: string;
  /** the colour variations of a rebuilt model, made again */
  variations?: { id: string; missing: FusionColourChange[] }[];
}

/** /api/check (the checks of a built fusion, asked after the build) */
export interface FusionCheckReply { ok: boolean; model: string; output: string; seconds: number; summary: string[]; error?: string; }

/** /api/favorites */
export interface FusionFavorite { name: string; model: string; saved: string; recipe: FusionLabRecipe; }
export interface FusionFavoritesReply { ok?: boolean; favorites: FusionFavorite[]; error?: string; }

/** /api/boss */
export interface FusionBossBalance {
  stage: string; stage_name: string; party_level: number; level: number; scale: number; hp: number;
  dmg_pct: number; t_win: number; ratio: number; total: number; ratio_nogear: number;
  /** Easy / Fair / Hard / Very hard / Not winnable */
  label: string;
  /** the scaler: strength = percent of the fair scale s, hp_pct = percent of the fair HP; fair_scale / fair_hp = the 100% fit */
  strength: number; hp_pct: number; fair_scale: number; fair_hp: number;
  /** ok = nothing in it is too strong; inside_band = every rule of the stage's band is met; gave_up = what a rule gave way for */
  ok: boolean; inside_band: boolean; reasons: string[]; gave_up: string[];
  band: { dmg: [number, number]; t_win: [number, number]; ratio: [number, number]; total_max: number };
}
export interface FusionBossReply { ok: boolean; boss?: { id: string; level: number; hp: number; statScale: number; modelFolder: string; balance: FusionBossBalance }; error?: string; }

/** /api/bosses (info: what each written boss was made for) and /api/stages (the ladder a boss is made for) */
export interface FusionBossInfo { stage?: string | null; balance?: FusionBossBalance | null; modelFolder?: string; authored?: { strength: number; hpPct: number } | null; theme?: FusionBossThemeInfo | null; }

/** boss themes (tools/fusion_theme.py): one real move, one element cell (value = what the game divides by: low = weak), a theme before it is picked, a boss's theme */
export interface FusionThemeMove { id: number; name: string; element: string; power: number; effect: string | null; }
export interface FusionThemeCell { element: string; value: number; magic_pct: number; }
export interface FusionThemeInfo { id: string; name: string; group: string[]; row: Record<string, number>; weak: FusionThemeCell[]; strong: FusionThemeCell[]; pool: FusionThemeMove[]; }
export interface FusionBossThemeInfo { id: string; name: string; weak: FusionThemeCell[]; strong: FusionThemeCell[]; moves: FusionThemeMove[]; note: string; inside_band: boolean | null; }
/** /api/themes and /api/boss/theme */
export interface FusionThemesReply { themes?: FusionThemeInfo[]; error?: string; }
export interface FusionBossThemeReply { ok: boolean; balance?: FusionBossBalance | null; theme?: FusionBossThemeInfo | null; stage?: string | null; error?: string; }
/** /api/boss/tune: the sliders (percent of the fair fit) */
export interface FusionBossTuneReply { ok: boolean; balance?: FusionBossBalance; error?: string; }
export interface FusionBossesReply { ok?: boolean; bosses?: string[]; info?: Record<string, FusionBossInfo>; error?: string; }
/** /api/boss/delete */
export interface FusionBossDeleteReply { ok?: boolean; removed?: boolean; error?: string; }
export interface FusionStage { id: string; name: string; party: number; }
export interface FusionStagesReply { stages: FusionStage[]; }

/** /api/random */
export interface FusionRandomReply { base: string; base_name: string; ops: BuildOp[]; reasons: string[]; error?: string; }

/** /api/battle (tools/fusion_battle.py battle_data) */
export interface FusionBattleSource { name: string; kind: string; text: string; stats: string[]; }
export interface FusionBattleStat { value: number; text: string; }
export interface FusionBattleKept {
  from: string; resistances: Record<string, number | string>; status_resist: Record<string, number | string>;
  family: string | number; drop_item: string | number | null; drop_rate: string | number | null;
}
export interface FusionBattleMove {
  slot: string; slot_text: string; id: number; name: string; emitter: string; from: string; reason: string; flags: string[];
  clip: number | null; clip_kind: string | null; base_authors_clip: boolean | null;
}
export interface FusionBattleLevel { level: number; hp: number; stat_scale: number; from: string[]; }
export interface FusionBattleReply {
  eligibility: { name: string; blocked: string | null }[];
  sources: FusionBattleSource[];
  stats: Record<string, FusionBattleStat> | null;
  kept: FusionBattleKept | null;
  unavailable?: string;
  moves: FusionBattleMove[];
  notes: string[];
  level: FusionBattleLevel | null;
  blockers: string[];
  boss_ready: boolean;
  /** set by the server when the request failed (then nothing else is meaningful) */
  error?: string;
}

/** /api/skeleton: one model in its rest pose, in fuse coordinates (y down, left = x < 0, front = +z). Arrays are per bone. */
export interface FusionSkeleton {
  model: string;
  n: number;
  par: number[];
  height: number;
  origin: number[][];
  /** flat x,y,z per vertex */
  verts: number[][];
  /** flat triangle corner indexes into that bone's verts */
  faces: number[][];
  /** the pieces marked by hand on this model: piece id (PIECES in fusion-lab-pieces.ts) -> bones, highest first */
  by_hand: Record<string, number[]>;
  /** kind -> plain reason a piece marked by hand cannot be used */
  bad: Record<string, string>;
  error?: string;
}

/** /api/overrides (GET and POST) */
export interface FusionOverridesReply { ok?: boolean; model?: string; pieces?: Record<string, number[]>; error?: string; }

/** /api/subtree: a bone and everything hanging from it. ok false = this set cannot be swapped, why = the plain reason. side = measured side of its mesh (null = in the middle). */
export interface FusionSubtreeReply { model: string; bone: number; bones: number[]; ok: boolean; why: string | null; side: "left" | "right" | null; error?: string; }
/** one donor bone set the helper suggests for a base set */
export interface FusionSuggestion { bones: number[]; score: number; mirror: boolean; reason: string; }
/** /api/suggest: ok false = the base set cannot be swapped (why says so); suggestions are best first */
export interface FusionSuggestReply { ok: boolean; why: string | null; base?: string; donor?: string; bones?: number[]; base_side?: "left" | "right" | null; suggestions: FusionSuggestion[]; error?: string; }
