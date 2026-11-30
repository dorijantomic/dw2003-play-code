// Fusion Lab: boss THEMES, the page side. The numbers come from tools/fusion_theme.py (real game Digimon groups, real moves); this file only says
// them in plain words and maps a theme to the palette the colour panel suggests for it. No game data here.
import type { FusionBossThemeInfo, FusionThemeInfo, FusionThemeMove, FusionThemeCell } from "./types/fusion-lab.js";

/** the themes in the order of the picker; "" = None (today's behaviour). Ids of the seven elements are the game's own element names. */
export const THEME_CHOICES: readonly { id: string; name: string }[] = [
  { id: "", name: "None" },
  { id: "fire", name: "Fire" }, { id: "water", name: "Water" }, { id: "ice", name: "Ice" }, { id: "wind", name: "Wind" },
  { id: "thunder", name: "Thunder" }, { id: "machine", name: "Metallic" }, { id: "dark", name: "Shadow" },
  { id: "holy", name: "Holy" }, { id: "toxic", name: "Toxic" },
];

/** the name of an element on a card: the game says machine and dark, the picker says Metallic and Shadow */
export const ELEMENT_WORDS: Readonly<Record<string, string>> = {
  normal: "normal", fire: "fire", water: "water", ice: "ice", wind: "wind", thunder: "thunder", machine: "metallic", dark: "shadow",
};

/** the id of the suggested palette (tools of fusion-lab-palette.ts) that fits a theme, or null for none */
const PALETTE_OF: Readonly<Record<string, string>> = {
  fire: "fire", water: "water", ice: "ice", wind: "wind", thunder: "thunder", machine: "metal", dark: "shadow", holy: "holy", toxic: "toxic",
};

export function paletteIdOf(theme: string | null | undefined): string | null {
  return theme ? PALETTE_OF[theme] ?? null : null;
}

const word = (e: string): string => ELEMENT_WORDS[e] ?? e;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "Fire (fire magic does 220%)" per weak element; magic % = what a magic attack of that element does to this boss (100% = a plain defender) */
function cells(list: readonly FusionThemeCell[], withPercent: boolean): string {
  return list.map((c) => cap(word(c.element)) + (withPercent ? " (magic does " + c.magic_pct + "%)" : "")).join(", ");
}

/** one move: "Ice Shower (ice, power 200)" */
function moveWords(m: FusionThemeMove): string {
  return m.name + " (" + word(m.element) + ", power " + m.power + (m.effect ? ", " + m.effect.replace("_", " ") : "") + ")";
}

/** the lines of a boss card for a themed boss: the theme, weak to / strong against, its moves, and how the strength was fitted */
export function bossThemeLines(t: FusionBossThemeInfo): string[] {
  return [
    "Theme: " + t.name + ".",
    "Weak to: " + (t.weak.length ? cells(t.weak, true) : "nothing in particular") + ".",
    "Strong against: " + (t.strong.length ? cells(t.strong, false) : "nothing in particular") + ".",
    "Moves: " + (t.moves.length ? t.moves.map(moveWords).join("; ") : "none") + ".",
    ...(t.note ? [cap(t.note) + "."] : []),
  ];
}

/** what a theme is, before it is picked: its weak / strong and a few of the real moves it draws from */
export function themePreviewLines(t: FusionThemeInfo): string[] {
  const shown = t.pool.slice(0, 8).map(moveWords).join("; ") + (t.pool.length > 8 ? "; and " + (t.pool.length - 8) + " more" : "");
  return [
    "Weak to: " + (t.weak.length ? cells(t.weak, true) : "nothing in particular") + ". Strong against: " + (t.strong.length ? cells(t.strong, false) : "nothing in particular") + ".",
    "Measured from " + t.group.length + " real game Digimon (" + t.group.slice(0, 6).join(", ") + (t.group.length > 6 ? ", ..." : "") + ").",
    "Real moves it draws from: " + shown + ".",
  ];
}
