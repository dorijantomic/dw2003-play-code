// DEV TOOLSET "Your team" (web/devtools.html): who the three party slots fight as in every
// battle the toolset starts. Pure helpers (catalogue, fallback kit, fusion profile, the plan
// the game applies) plus one small apply function the game calls through window.__dev.setTeam.
//
// How the game defines a party Digimon (read, not guessed):
//   * a party slot is a roster CHARACTER id (state.party, the eight starters p003pken ...),
//     whose starter species is CHARID_TO_DIGID (web/party.ts);
//   * what the slot FIGHTS as is the stored block's `digimonId` (the "worn form", the way an
//     evolved form is stored): buildPlayerRecord reads digimonDB[digimonId] for the profile,
//     so every row of digimon.json (55 disc rows) + extra_species.json (135 enemy-only species
//     made obtainable, web/extra-roster.ts) is playable the way an evolved form is;
//   * the model is found by the profile NAME through model_map.json (resolveModelFolder).
// Neither a Fusion Lab fusion nor a species with no technique list has a profile that works,
// so this module builds one (fusionProfile / borrowKit) and the game registers it for the session.

import { KIND, kitTechIds, playability } from "./fight/playability.js";
import type { DigimonRecord } from "./types/battle.js";
import type { DevTeamMember, DevTeamPlan, LabFusion, TeamGroup, TeamOption, TeamPick } from "./types/devtools-team.js";

export const TEAM_SIZE = 3;
export const TEAM_STORAGE_KEY = "devTeam";

/** First id given to a fusion's session-only profile (the disc and extra species end at 190). */
export const FUSION_PROFILE_BASE = 2000;

/**
 * The eight starters' roster characters and species (the same table as CHARID_TO_DIGID in
 * web/party.ts; tests/devtools-team.test.js checks the two agree, so this page does not load
 * the whole engine bundle just to read eight numbers).
 */
export const STARTER_CHARS: Readonly<Record<string, number>> = Object.freeze({
  p003pken: 1, p004kogu: 2, p005koet: 3, p006agum: 4, p007vmon: 5, p008giru: 6, p009rena: 7, p010pata: 8,
});

/** The seeded party this page always used before the team panel: Kotemon, Renamon, Patamon at level 5. */
export const DEFAULT_TEAM: readonly TeamPick[] = Object.freeze([
  { kind: "species", key: "1", level: 5 },
  { kind: "species", key: "7", level: 5 },
  { kind: "species", key: "8", level: 5 },
] as TeamPick[]);

const SLOT_CHARS: readonly string[] = ["p003pken", "p009rena", "p010pata", "p004kogu", "p005koet", "p006agum", "p007vmon", "p008giru"];

export function clampLevel(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(99, Math.max(1, n)) : 5;
}

/** Read the remembered team (localStorage text). Anything unreadable gives the default team. */
export function parseTeam(raw: string | null | undefined): TeamPick[] {
  const base = DEFAULT_TEAM.map((p) => ({ ...p }));
  if (!raw) return base;
  let list: unknown;
  try { list = JSON.parse(raw); } catch { return base; }
  if (!Array.isArray(list)) return base;
  return base.map((fallback, i): TeamPick => {
    const row: unknown = list[i];
    if (typeof row !== "object" || row === null) return fallback;
    const { kind, key, level } = row as Record<string, unknown>;
    if ((kind !== "species" && kind !== "fusion") || typeof key !== "string" || key === "") return fallback;
    return { kind, key, level: clampLevel(level) };
  });
}

function groupOf(row: DigimonRecord): TeamGroup {
  if (row.id <= 8) return "partner";
  if (row.id <= 55) return "evolved";
  return "enemy";
}

const GROUP_WORDS: Record<TeamGroup, string> = {
  partner: "partner", evolved: "evolved form", enemy: "enemy / boss species", fusion: "Fusion Lab fusion",
};

/** Every pickable Digimon, in list order: partners, evolved forms, enemy / boss species, then the saved fusions. */
export function buildTeamOptions(species: readonly DigimonRecord[], labs: readonly LabFusion[]): TeamOption[] {
  const out: TeamOption[] = species.map((row) => ({
    key: String(row.id), kind: "species", group: groupOf(row),
    label: `${row.name} (${GROUP_WORDS[groupOf(row)]})`, name: row.name,
  }));
  for (const lab of labs) {
    const name = lab.displayName ?? lab.id;
    out.push({ key: lab.id, kind: "fusion", group: "fusion", label: `${name} (${GROUP_WORDS.fusion}: ${lab.halves.join(" + ")})`, name });
  }
  return out;
}

/**
 * A species with no technique list (the disc's three fusion forms Agunimon, BladeGarurumon and
 * AncientGreymon carry none) gets the kit of the nearest species of its family that has one:
 * the smallest id distance, the lower id on a tie. `from` is that species' name, or null when
 * the species already has a kit or no family mate has one.
 */
export function borrowKit(row: DigimonRecord, table: readonly DigimonRecord[]): { row: DigimonRecord; from: string | null } {
  if (kitTechIds(row).length > 0) return { row, from: null };
  let best: DigimonRecord | null = null;
  for (const other of table) {
    if (other.id === row.id || other.family !== row.family || kitTechIds(other).length === 0) continue;
    if (best === null) { best = other; continue; }
    const d = Math.abs(other.id - row.id), bd = Math.abs(best.id - row.id);
    if (d < bd || (d === bd && other.id < best.id)) best = other;
  }
  if (!best) return { row, from: null };
  return {
    from: best.name,
    row: {
      ...row,
      tech_basic: best.tech_basic ?? null, tech_signature: best.tech_signature ?? null,
      tech_slots: [...best.tech_slots], tech_learn_levels: [...best.tech_learn_levels],
      tech_load_levels: [...best.tech_load_levels], tech_level_learn: [...best.tech_level_learn],
      tech_level_load: [...best.tech_level_load], techs: [...best.techs], blasts: [...best.blasts],
    },
  };
}

/**
 * The session-only profile of a Fusion Lab fusion: its body species' row (growth, resistances,
 * base numbers; the fusion has no player numbers of its own) under the fusion's name, with the
 * fusion's three moves [attack, move_1, move_2] as the kit. Slot 5 is the signature, as on the disc.
 */
export function fusionProfile(lab: LabFusion, body: DigimonRecord, id: number): DigimonRecord {
  const [attack = 0, move1 = 0, move2 = 0] = lab.moves;
  const signature = move2 > 0 ? move2 : move1;
  const other = move1 > 0 && move1 !== signature ? move1 : 0;
  const slots = [other, 0, 0, 0, 0, signature];
  return {
    ...body, id, name: lab.displayName ?? lab.id, is_starter: false,
    tech_basic: attack > 0 ? attack : null, tech_signature: signature > 0 ? signature : null,
    tech_slots: slots, tech_learn_levels: slots.map(() => 0), tech_load_levels: [0, 0, 0, 0, 0],
    tech_level_learn: [0, 0, 0, 0, 0], tech_level_load: [0, 0, 0, 0, 0], blasts: [0, 0, 0, 0, 0],
    techs: [attack, signature, other].filter((t, i, all) => t > 0 && all.indexOf(t) === i),
  };
}

/** The plan plus the plain-words line shown under each slot. */
export interface TeamBuild { plan: DevTeamPlan; notes: string[] }

/**
 * Turn three picks into what the game applies. Roster characters: a starter keeps its own
 * character when no earlier slot took it, every other pick takes the first free default slot
 * character, so no character appears twice. Throws nothing; a pick that no longer exists falls
 * back to the default for that slot and says so.
 */
export function buildTeam(picks: readonly TeamPick[], species: readonly DigimonRecord[], labs: readonly LabFusion[]): TeamBuild {
  const byId = new Map(species.map((r) => [String(r.id), r] as const));
  const labById = new Map(labs.map((l) => [l.id, l] as const));
  const profiles: DigimonRecord[] = [];
  const folders: [string, string, string][] = [];
  const notes: string[] = [];
  const chosen: { digimonId: number; level: number; name: string }[] = [];
  let fusionCount = 0;

  picks.slice(0, TEAM_SIZE).forEach((pick, i) => {
    const level = clampLevel(pick.level);
    if (pick.kind === "fusion") {
      const lab = labById.get(pick.key);
      const body = lab ? byId.get(speciesIdByName(species, lab.body)) : undefined;
      if (lab && body) {
        const id = FUSION_PROFILE_BASE + fusionCount++;
        const profile = fusionProfile(lab, body, id);
        profiles.push(profile);
        folders.push([profile.name, lab.modelFolder, body.name]);
        chosen.push({ digimonId: id, level, name: profile.name });
        notes.push(`${profile.name}: the fused model and its 3 moves; it has no player numbers, so it uses ${body.name}'s base numbers.`);
        return;
      }
      notes.push(`Slot ${i + 1}: that fusion is no longer in the Lab file; the default Digimon is used.`);
    } else {
      const row = byId.get(pick.key);
      if (row) {
        const { row: use, from } = borrowKit(row, species);
        if (from) {
          profiles.push(use);
          notes.push(`${row.name}: the disc gives it no moves; it uses ${from}'s moves.`);
        } else if (kitTechIds(row).length === 0) {
          notes.push(`${row.name}: the disc gives it no moves and no same-family Digimon has any; it can only wait.`);
        } else {
          notes.push(`${row.name}: ${GROUP_WORDS[groupOf(row)]}, ${kitTechIds(row).length} move(s) of its own.`);
        }
        chosen.push({ digimonId: row.id, level, name: row.name });
        return;
      }
      notes.push(`Slot ${i + 1}: that Digimon is not in the game data; the default is used.`);
    }
    const dflt = DEFAULT_TEAM[i];
    const dfltId = Number(dflt?.key ?? 1);
    chosen.push({ digimonId: dfltId, level: clampLevel(dflt?.level), name: byId.get(String(dfltId))?.name ?? String(dfltId) });
  });

  // roster characters: starters keep their own when free, then everyone else takes a free default one
  const charOf: (string | null)[] = chosen.map(() => null);
  const used = new Set<string>();
  chosen.forEach((c, i) => {
    const own = Object.keys(STARTER_CHARS).find((ch) => STARTER_CHARS[ch] === c.digimonId);
    if (own && !used.has(own)) { charOf[i] = own; used.add(own); }
  });
  chosen.forEach((_, i) => {
    if (charOf[i] !== null) return;
    const free = SLOT_CHARS.find((ch) => !used.has(ch)) ?? "p003pken";
    charOf[i] = free; used.add(free);
  });
  const members: DevTeamMember[] = chosen.map((c, i) => ({ charId: charOf[i] ?? "p003pken", digimonId: c.digimonId, level: c.level, name: c.name }));
  return { plan: { members, profiles, folders }, notes };
}

function speciesIdByName(species: readonly DigimonRecord[], name: string): string {
  const hit = species.find((r) => r.name === name);
  return hit ? String(hit.id) : "";
}

/** One saved Fusion Lab fusion from fusion_lab_bosses.json, or null when the row lacks what the team needs. */
export function labFusionOf(raw: unknown): LabFusion | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const { id, body, modelFolder, halves, moves, displayName } = r;
  if (typeof id !== "string" || id === "" || typeof body !== "string" || typeof modelFolder !== "string" || modelFolder === "") return null;
  if (!Array.isArray(halves) || !halves.every((h): h is string => typeof h === "string")) return null;
  if (!Array.isArray(moves) || moves.length !== 3 || !moves.every((m): m is number => typeof m === "number")) return null;
  return { id, body, modelFolder, halves, moves, ...(typeof displayName === "string" ? { displayName } : {}) };
}

/** digimon.json's rows with extra_species.json's appended (the table the game's own fetch wrapper hands out). */
export function mergeSpecies(disc: readonly DigimonRecord[], extra: readonly DigimonRecord[]): DigimonRecord[] {
  const have = new Set(disc.map((r) => r.id));
  return [...disc, ...extra.filter((r) => !have.has(r.id))];
}

/** The three rookie species ids a plan's characters stand for (the stored body each block is built from). */
export function rookieIdOf(charId: string): number | null {
  return STARTER_CHARS[charId] ?? null;
}

/** What the game side needs to apply a plan to its live state (injected by web/game.ts; fakes in the test). */
export interface DevTeamEnv {
  state: {
    party: (string | null)[];
    partyStats: unknown;
    partnerStats: unknown;
    charIdx: number;
    /** a partner's own name per roster character (the plate and battle lines read it before the species name) */
    digimonNames?: Record<string, string>;
    manifest: { characters: { id: string; digimonId?: number }[] };
  };
  loadData(): Promise<unknown>;
  /** the live species table row (disc rows, extra species and anything registered) */
  species(id: number): DigimonRecord | null;
  register(profile: DigimonRecord): void;
  registerFolder(name: string, folder: string, bodyName?: string): void;
  hpOf(profile: DigimonRecord, level: number): number;
  mpOf(profile: DigimonRecord, level: number): number;
}

/**
 * Put a plan into the live game state: register the session profiles and model folders, then
 * write the party, one stored block per slot (the worn form is the pick, the body is the slot
 * character's starter), the lead's partner block and the lead character. Returns the number of
 * members applied, or 0 when the data or a character is missing (nothing is changed then).
 */
export async function applyDevTeam(plan: DevTeamPlan, env: DevTeamEnv): Promise<number> {
  await env.loadData();
  const chars = env.state.manifest.characters;
  const lead = plan.members[0];
  const leadIndex = chars.findIndex((c) => c.id === lead?.charId);
  const leadChar = chars[leadIndex];
  if (!lead || !leadChar) return 0;
  const rookies: DigimonRecord[] = [];
  for (const m of plan.members) {
    const rookie = env.species(rookieIdOf(m.charId) ?? 0);
    if (!rookie) return 0;
    rookies.push(rookie);
  }
  for (const p of plan.profiles) env.register(p);
  for (const [name, folder, body] of plan.folders) env.registerFolder(name, folder, body);
  const blocks = plan.members.map((m, i) => {
    // HP and MP grow along the picked Digimon's own row (a fusion: its body's, registered above), the roster
    // character's starter only when the pick has no row
    const rookie = env.species(m.digimonId) ?? rookies[i];
    const hp = rookie ? env.hpOf(rookie, m.level) : 1, mp = rookie ? env.mpOf(rookie, m.level) : 1;
    return { digimonId: m.digimonId, level: m.level, xp: 0, tp: 0, hp, maxHp: hp, mp, maxMp: mp, bonuses: {}, elemBonuses: {} };
  });
  env.state.party = plan.members.map((m) => m.charId);
  env.state.partyStats = blocks;
  env.state.partnerStats = blocks[0];
  env.state.charIdx = leadIndex;
  const names = env.state.digimonNames ?? {};
  for (const m of plan.members) names[m.charId] = m.name;
  env.state.digimonNames = names;
  leadChar.digimonId = lead.digimonId;
  return plan.members.length;
}

/** Counts of how a species' (or fusion's) moves are animated: its own clip, a borrowed one, one the game builds. */
export interface ClipCounts { own: number; borrow: number; built: number }

/** The clip counts of one kit, through the same census the build checker uses (web/fight/playability.ts). */
export function clipCountsFor(
  profile: DigimonRecord, folder: string | null, present: readonly number[],
  donors: (folder: string | number, clip: string | number) => { d?: string } | null,
  techTable: Record<string, { clip?: number } | undefined>,
): ClipCounts | null {
  if (!folder) return null;
  const map: Record<string, string> = { [profile.name]: folder };
  const counts = playability(profile, map, { [folder]: [...present] }, donors, techTable).counts;
  return { own: counts[KIND.OWN] ?? 0, borrow: counts[KIND.BORROW] ?? 0, built: counts[KIND.BUILT] ?? 0 };
}

/** Plain words for the clip counts (shown under a slot once the files are read). */
export function clipWords(counts: ClipCounts | null): string {
  if (!counts) return "no model folder found for it.";
  const n = counts.own + counts.borrow + counts.built;
  if (n === 0) return "no moves to animate.";
  return `${counts.own} of ${n} moves use the model's own animation, ${counts.borrow} borrow another body's, ${counts.built} are built by the game.`;
}
