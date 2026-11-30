// Fusion Lab: what the page says when the helper cannot give the boss list, or refuses Remove boss (B074).
// A boss file that cannot be read is an ERROR shown in plain words, never "no boss". Tested in tests/fusion-lab-boss-file.test.js.
import type { FusionBossDeleteReply, FusionBossInfo, FusionBossesReply } from "./types/fusion-lab.js";

/** The boss list as the page uses it: `error` is null only when the helper really answered with a list. */
export interface BossList { ids: Set<string>; info: Record<string, FusionBossInfo>; error: string | null; }

/** A note under a favourite: its words and the CSS class that colours them. */
export interface BossNote { text: string; cls: "ok" | "err" | "small"; }

const NO_LIST = "The Lab helper answered with no boss list, so the saved bosses are not known. Nothing was changed.";

/** The reply of GET /api/bosses. A refusal (ok false / error) or a reply with no list is an error, not an empty list. */
export function bossListOf(reply: FusionBossesReply): BossList {
  if (reply.error) return { ids: new Set(), info: {}, error: reply.error };
  if (reply.ok === false || !Array.isArray(reply.bosses)) return { ids: new Set(), info: {}, error: NO_LIST };
  return { ids: new Set(reply.bosses), info: reply.info ?? {}, error: null };
}

/** The helper did not answer at all (not running, network, a reply that is not JSON). */
export function bossListFailed(e: unknown): BossList {
  const why = e instanceof Error ? e.message : String(e);
  return { ids: new Set(), info: {}, error: "The Lab helper (port 8791) did not answer (" + why + "), so the saved bosses are not known. Start it and reload the list." };
}

/** What Remove boss says, from the helper reply. */
export function removeBossNote(reply: FusionBossDeleteReply): BossNote {
  if (reply.ok === true) return reply.removed === false ? { text: "There was no boss saved for this fusion.", cls: "small" } : { text: "Boss removed.", cls: "ok" };
  return { text: reply.error ?? "Remove boss failed: the helper gave no reason.", cls: "err" };
}
