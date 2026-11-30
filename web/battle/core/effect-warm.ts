// Make the effect sheets of the coming fight before the first attack (bug B046).
// The fight is known at its start: our party's techniques and the enemy's attack / moves are listed,
// the tech table names each one's main effect type and, once a fighter's model has loaded, the clip
// script each technique plays is read for the effect types it really spawns (op3 records, bug B048:
// the table alone names only the hit spark for the basic attacks). The effects manifest names each
// type's sheet, and web/fight/effect-sheets.ts makes those bitmaps off the main thread, one at a
// time. The hit spark sheet (every attack) is already resident from the idle warm-up after the game loaded.
// A technique that is not listed here (a form the player digivolves into) still works: ActorAnimator
// holds that action's start for its sheets (at most SHEET_HOLD_MAX_MS) instead of skipping sprites.
import { loadEffectAssets } from "../../fight/effect-sheets.js";
import { ActorAnimator } from "../../fight/actor-animator.js";
import { loadSkeletalModel } from "../../battle3d/skeleton.js";
import { scriptEffectTypes } from "../../fight/script-effect-types.js";
import type { FightTechRow } from "../../types/battle.js";
import type { FightScriptOp } from "../../fight/types.js";

/** The technique ids one side can use, as the records carry them (0 and missing mean none). */
export interface TechSource {
  techs?: number[] | undefined;
  tech_slots?: number[] | undefined;   // the six ledger slots: a technique learned during the fight is one of these
  tech_basic?: number | null | undefined;
  tech_signature?: number | null | undefined;
  tech_dna_dv?: number | undefined;
  attack?: number | undefined;
  move_1?: number | undefined;
  move_2?: number | undefined;
}

/** The effect types of one technique's table row: the effect it spawns at the impact and its signature effect. */
export function techEffectTypes(row: Pick<FightTechRow, "effect" | "sigEffect"> | undefined): number[] {
  if (!row) return [];
  return [row.effect, row.sigEffect].filter((t) => Number.isInteger(t) && t > 0);
}

/** Every technique id the sources list, once. */
export function techIdsOf(sources: Iterable<TechSource | null | undefined>): number[] {
  const ids = new Set<number>();
  for (const s of sources) {
    if (!s) continue;
    for (const id of [...(s.techs ?? []), ...(s.tech_slots ?? []), s.tech_basic, s.tech_signature, s.tech_dna_dv, s.attack, s.move_1, s.move_2]) {
      if (typeof id === "number" && id > 0) ids.add(id);
    }
  }
  return [...ids];
}

/** What warmModelEffectSheets needs of a fighter's body: its action scripts and the effect types of one technique's script. */
export interface EffectWarmBody {
  model: { actions?: readonly ({ ops?: readonly Pick<FightScriptOp, "op" | "words">[] } | null | undefined)[] | null } | null;
  techEffectTypes(techId: number): number[];
}

type Side = "player" | "enemy";

/** The coming fight: the effect types gathered so far and the technique ids of each side. */
const fight = { generation: 0, key: "", types: new Set<number>(), techs: { player: [] as number[], enemy: [] as number[] } };

async function applyFightTypes(): Promise<void> {
  const { sheets } = await loadEffectAssets();
  sheets.warm(sheets.archivesForTypes(fight.types));
}

/**
 * Start the sheets of these techniques' table rows; the sheets of the previous fight that are not needed again are
 * released. `enemySources` are the opponent's records (its techniques are read per side when its model loads).
 */
export async function warmEffectSheetsFor(
  sources: Iterable<TechSource | null | undefined>,
  techDB: Record<string, FightTechRow> | null | undefined,
  enemySources: Iterable<TechSource | null | undefined> = [],
): Promise<void> {
  const player = [...sources];
  const enemy = [...enemySources];
  const playerIds = techIdsOf(player);
  const enemyIds = techIdsOf(enemy);
  // The fight was prepared already while the field hand-off played (prewarmFight prepares every enemy the spot can roll, so the
  // roll itself needs no random number early): when this fight's techniques are all among the prepared ones, its types and
  // sheets stay as they are and only the technique lists narrow to this fight's own.
  const key = `${playerIds.join(",")}|${enemyIds.join(",")}`;
  const have = (ids: number[], of: number[]) => ids.every((id) => of.includes(id));
  if (fight.key && have(playerIds, fight.techs.player) && have(enemyIds, fight.techs.enemy)) {
    fight.key = key;
    fight.techs = { player: playerIds, enemy: enemyIds };
    return;
  }
  fight.key = key;
  fight.generation += 1;
  fight.types = new Set();
  fight.techs = { player: playerIds, enemy: enemyIds };
  for (const id of [...fight.techs.player, ...fight.techs.enemy]) for (const t of techEffectTypes(techDB?.[String(id)])) fight.types.add(t);
  await applyFightTypes();
}

const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * A fighter's model has loaded: start the sheets its scripts spawn. Every op3 type of the body's own action scripts
 * (reactions, items and the techniques it owns), then the script each of the side's techniques really plays (a body
 * that borrows a donor's clip spawns the donor's effects), one technique per task so no frame gets a burst.
 * Returns when the types are queued; the bitmaps are made behind it.
 */
export async function warmModelEffectSheets(side: Side, body: EffectWarmBody | null | undefined, techIds?: readonly number[]): Promise<void> {
  if (!body) return;
  const generation = fight.generation;
  for (const ac of body.model?.actions ?? []) for (const t of scriptEffectTypes(ac?.ops)) fight.types.add(t);
  await applyFightTypes();
  for (const id of techIds ?? fight.techs[side]) {
    await nextTask();
    if (generation !== fight.generation) return;   // a newer fight started: this one's list is gone
    let types: number[] = [];
    try { types = body.techEffectTypes(id); } catch { /* a technique the body cannot build is skipped, never fatal */ }
    const before = fight.types.size;
    for (const t of types) fight.types.add(t);
    if (fight.types.size !== before) await applyFightTypes();
  }
}

/** The loaded body of a Digimon by name, for the effect types of its techniques (an animator of its own, not drawn). */
async function bodyOf(name: string, resolveFolder: (name: string) => Promise<string | null | undefined>): Promise<EffectWarmBody | null> {
  const folder = await resolveFolder(name);
  const model = folder ? await loadSkeletalModel(folder) : null;
  if (!model) return null;
  const anim8r = new ActorAnimator(model);
  return { model, techEffectTypes: (id: number) => anim8r.techEffectTypes(id) };
}

/** One enemy the spot can roll: its body's name and the technique ids its record lists. */
export interface EarlyEnemy { name: string; techs: readonly number[]; }

/**
 * The encounter is triggered and the field hand-off is still playing (about 0.4 s). Which enemy it will be is not known yet
 * (the roll stays where it always was, at the end of the hand-off, so the random stream is untouched): load the player's body and
 * the body of EVERY enemy the spot can roll (the same cached load the battle makes later) and start the sheets they need, so the
 * sheets are ready when the fight opens (B049, rule: 0.5 s).
 */
export async function warmBodiesEarly(
  player: string,
  enemies: readonly EarlyEnemy[],
  resolveFolder: (name: string) => Promise<string | null | undefined>,
): Promise<void> {
  // One body at a time with a task between, so two models' loads never land in the same frame.
  const queue: Array<{ side: Side; name: string; techs?: readonly number[] }> = [
    ...(player ? [{ side: "player" as const, name: player }] : []),
    ...enemies.filter((e) => e.name).map((e) => ({ side: "enemy" as const, name: e.name, techs: e.techs })),
  ];
  for (const item of queue) {
    const body = await bodyOf(item.name, resolveFolder).catch(() => null);
    void warmModelEffectSheets(item.side, body, item.techs).catch(() => {});
    await nextTask();
  }
}
