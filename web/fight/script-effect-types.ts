// The visual effect types an action script spawns (op3), read from the script itself (bug B048).
// The tech table names ONE effect per technique; the clip script it plays spawns more (the sparks,
// the muzzle flash, the element's own sprites), and those are the sheets a fight really draws.
import type { FightScriptOp } from "./types.js";

/** op3's "the actor's current effect" sentinel (the technique record's effect type). */
export const EFFECT_CURRENT_TYPE = 9999;

/**
 * Every effect type the ops spawn or preload, once. A 9999 spawn is the technique's own effect:
 * `currentEffect` (null/0 = none, the faithful no-op the VM keeps). Pure.
 */
export function scriptEffectTypes(
  ops: readonly Pick<FightScriptOp, "op" | "words">[] | null | undefined,
  currentEffect: number | null | undefined = null,
): number[] {
  const out = new Set<number>();
  for (const o of ops ?? []) {
    if (o?.op !== 3 || !Array.isArray(o.words)) continue;
    let type = (o.words[1] ?? -1) | 0;
    if (type === EFFECT_CURRENT_TYPE) {
      if (currentEffect == null) continue;
      type = currentEffect | 0;
    }
    if (type > 0) out.add(type);
  }
  return [...out];
}
