// Fusion Lab: the Library and the boss form, the words and rules (no page code, tested in tests/fusion-lab-library.test.js).
import type { FusionBossBalance, FusionColourReply } from "./types/fusion-lab.js";

/** the filters of the Library: every saved fusion, only bosses, only the ones that are not bosses */
export type LibFilter = "all" | "boss" | "plain";

/** one saved fusion as the Library lists it */
export interface LibItem { model: string; name: string; recipeText: string; saved: string; isBoss: boolean; }

export interface LibCounts { all: number; boss: number; plain: number; }

/** a POST body of the boss form and the Library (all to the Lab helper) */
export type LibApiBody =
  | { model: string }
  | { model: string; shown: string | null; stage: string; strength?: number; hpPct?: number; theme?: string }
  | { model: string; theme: string }
  | { model: string; strength: number; hpPct: number }
  | { model: string; label: string };

/** the difficulty labels of the picker, easiest first (the helper's own labels) */
export const DIFFICULTIES: readonly string[] = ["Easy", "Fair", "Hard", "Very hard", "Not winnable"];

export function libCounts(items: readonly LibItem[]): LibCounts {
  const boss = items.filter((i) => i.isBoss).length;
  return { all: items.length, boss, plain: items.length - boss };
}

/** the entries that pass the filter and the search words (every word must be in the name, the recipe or the model id; case does not matter) */
export function libFilter<T extends LibItem>(items: readonly T[], filter: LibFilter, query: string): T[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w !== "");
  return items.filter((i) => {
    if (filter === "boss" && !i.isBoss) return false;
    if (filter === "plain" && i.isBoss) return false;
    const hay = (i.name + " " + i.recipeText + " " + i.model).toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** "Showing 3 of 13", or why nothing shows */
export function libEmptyWords(total: number, filter: LibFilter, query: string): string {
  if (total === 0) return "Nothing saved yet. Build a fusion, name it in Step 3 and press Save to library in Step 4.";
  if (query.trim() !== "") return "Nothing matches \"" + query.trim() + "\". Clear the search or change the filter.";
  return filter === "boss" ? "No fusion is a boss yet. Open a fusion and make it a boss in Step 4." : "Every fusion here is a boss.";
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
export function hexOfRgb(c: readonly number[]): string { return "#" + hex2(c[0] ?? 0) + hex2(c[1] ?? 0) + hex2(c[2] ?? 0); }

/** the colours of the little strip on a Library line: the biggest colour families of the whole model, by texels, skipping a colour too like one already taken */
export function topSwatches(reply: Pick<FusionColourReply, "pieces">, count: number): string[] {
  const all: { mean: number[]; texels: number }[] = [];
  for (const p of Object.values(reply.pieces)) for (const g of p.groups) if (g.mean.length >= 3 && g.texels > 0 && g.detail !== true) all.push({ mean: g.mean, texels: g.texels });
  all.sort((a, b) => b.texels - a.texels);
  const out: number[][] = [];
  for (const g of all) {
    if (out.length >= count) break;
    const near = out.some((o) => Math.hypot((o[0] ?? 0) - (g.mean[0] ?? 0), (o[1] ?? 0) - (g.mean[1] ?? 0), (o[2] ?? 0) - (g.mean[2] ?? 0)) < 40);
    if (!near) out.push(g.mean);
  }
  return out.map(hexOfRgb);
}

/** the win ratio as the page shows it: at most two decimals */
export function ratioWords(r: number): string { return String(Math.round(r * 100) / 100); }

/** a boss in a few words: "Hard, strength 160%, HP 100%, win ratio 1.6" */
export function bossShort(b: FusionBossBalance): string {
  return b.label + ", strength " + b.strength + "%, HP " + b.hp_pct + "%, win ratio " + ratioWords(b.ratio);
}

/** the answer after a slider or the picker changed a boss: "Boss updated: Hard, 1.6 win ratio" */
export function bossUpdated(b: FusionBossBalance): string { return "Boss updated: " + b.label + ", " + ratioWords(b.ratio) + " win ratio."; }

/** what the badge on a Library line says: the difficulty label and the stage */
export function bossBadge(b: FusionBossBalance | null | undefined, stageName: string | null | undefined): { label: string; stage: string } {
  return { label: b ? b.label : "", stage: (b ? b.stage_name : stageName ?? "").replace(/\s*\(party[^)]*\)/, "") };
}

/** the plain warning for a name that is a real Digimon, else null (the set holds lower-case names, see fusion-lab-names.ts knownSet) */
export function nameWarning(name: string, known: { has(name: string): boolean }): string | null {
  const n = name.trim();
  if (n === "") return null;
  return known.has(n.toLowerCase()) ? "\"" + n + "\" is the name of a real Digimon. Pick another name, so the two are never mixed up." : null;
}

/** the words after More names */
export function moreNamesWords(names: readonly string[]): string {
  const n = names.length;
  return n ? (n === 1 ? "One new idea: " : n + " new ideas: ") + names.join(", ") + "." : "No more ideas fit these Digimon. Type your own name.";
}

/** the slider's number as a difficulty label is the helper's job; this only says which of the picker's labels is lit (null = none known) */
export function labelOn(label: string | null | undefined): string | null {
  return label && DIFFICULTIES.includes(label) ? label : null;
}

/** a boss's numbers in plain words: the label, how scaled it is (strength % of fair), level, s, HP, the hit as % of one partner's HP,
 *  the boss turns to win, the win ratio and the band limits of its stage, then what the fit gave up (or that it is above fair on purpose) */
export function balanceText(b: FusionBossBalance): string {
  const bd = b.band;
  const head = b.label + ". " + b.stage_name + ": strength " + b.strength + "% of fair (scale s " + b.scale + ", fair " + b.fair_scale + "), level " + b.level + ", HP " + b.hp + " (" + b.hp_pct + "% of fair "
    + b.fair_hp + "). A hit takes " + b.dmg_pct + "% of one partner's HP (stage band " + bd.dmg[0] + "-" + bd.dmg[1] + "%); the party needs " + b.t_win + " boss turns to win (band "
    + bd.t_win[0].toFixed(1) + "-" + bd.t_win[1].toFixed(1) + "); win ratio " + b.ratio + " (band " + bd.ratio[0] + "-" + bd.ratio[1] + "); stat total " + b.total + " (at most " + Math.floor(bd.total_max) + ").";
  return b.inside_band ? head + " Inside the band." : head;
}
