// Fusion Lab: colours as plain text an AI can edit (export per part, import variations). Pure text maths, no page code.
// Line: "<Piece> / <Part> / <family>: #rrggbb". A line "Variation: <name>" starts a variation. Lines starting with # or // are comments.
import type { ColourRow, KnownFamily, MatchResult, ParsedColourText, ParsedVariation } from "./types/fusion-lab-colour-text.js";

/** the part word of a family that belongs to a whole piece, not to one part of it */
export const WHOLE_PIECE = "Whole piece";
export const SEP = " / ";

/** the words the AI reads first */
export const HEADER: readonly string[] = [
  "// Colours of a Digimon, one line per colour: <Piece> / <Part> / <colour family>: #rrggbb",
  "// Change only the hex colours. Keep every part name and every line exactly as it is.",
  "// You may return several variations: write a line 'Variation: <name>' before each one and repeat all the colour lines under it.",
  "// Send back only the plain lines (no other words).",
];

/** a colour as #RRGGBB, or null when it is not a colour (3 or 6 digits, # optional) */
export function normHex(text: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  const d = m ? m[1] : undefined;
  if (!d) return null;
  const f = d.length === 3 ? d.split("").map((x) => x + x).join("") : d;
  return "#" + f.toUpperCase();
}

interface Words { piece: string; part: string; family: string; }
/** the words of one text key: one space, lower case */
const norm = (s: string): string => s.replace(/\s+/g, " ").trim().toLowerCase();
const keyOf = (r: Words): string => [norm(r.piece), norm(r.part), norm(r.family)].join("|");
const wordsOf = (r: Words): string => r.piece + SEP + r.part + SEP + r.family;

/** a name that is in the text once: the same words twice get " 2", " 3" on the family */
export function uniqueRows(rows: readonly ColourRow[]): ColourRow[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const k = keyOf(r), n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n > 1 ? { ...r, family: r.family + " " + n } : { ...r };
  });
}

/** the text to give an AI: the header, a blank line, one line per colour */
export function formatColours(rows: readonly ColourRow[]): string {
  return [...HEADER, "", ...uniqueRows(rows).map((r) => wordsOf(r) + ": " + (normHex(r.hex) ?? r.hex.toUpperCase()))].join("\n") + "\n";
}

/** the same names as formatColours gives them (for matching a Lab's families to the text) */
export function uniqueKnown(known: readonly KnownFamily[]): KnownFamily[] {
  const seen = new Map<string, number>();
  return known.map((k) => {
    const key = keyOf(k), n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n > 1 ? { ...k, family: k.family + " " + n } : k;
  });
}

const DEFAULT_NAME = "Imported colours";

/** read pasted text: one or many variations; a colour line before any "Variation:" line goes into one named "Imported colours" */
export function parseColours(text: string): ParsedColourText {
  const variations: ParsedVariation[] = [];
  let cur: ParsedVariation | null = null;
  let ignored = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith("//")) continue;
    const head = /^variation\s*:\s*(.*)$/i.exec(line);
    if (head) {
      cur = { name: (head[1] ?? "").trim() || "Variation " + (variations.length + 1), rows: [], bad: [] };
      variations.push(cur);
      continue;
    }
    const colon = line.lastIndexOf(":");
    const words = colon > 0 ? line.slice(0, colon).split(SEP) : [];
    if (words.length < 3) { ignored++; continue; }
    const piece = (words[0] ?? "").trim(), part = (words[1] ?? "").trim(), family = words.slice(2).join(SEP).trim();
    if (!piece || !part || !family) { ignored++; continue; }
    if (!cur) { cur = { name: DEFAULT_NAME, rows: [], bad: [] }; variations.push(cur); }
    const hex = normHex(line.slice(colon + 1));
    if (hex) cur.rows.push({ piece, part, family, hex });
    else cur.bad.push(line);
  }
  return { variations, ignored };
}

/** "#RRGGBB" -> [r, g, b] (the caller checked it with normHex) */
export function rgbOfHex(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** which known families the rows of a variation name (by names, case and spacing ignored); rows no family has the name of are listed in `unknown` */
export function matchRows(rows: readonly ColourRow[], known: readonly KnownFamily[]): MatchResult {
  const byKey = new Map<string, KnownFamily>();
  for (const k of uniqueKnown(known)) byKey.set(keyOf(k), k);
  const matched = new Map<string, [number, number, number]>(), unknown: string[] = [];
  for (const r of uniqueRows(rows)) {
    const k = byKey.get(keyOf(r));
    if (k) matched.set(k.id, rgbOfHex(r.hex));
    else unknown.push(wordsOf(r));
  }
  return { matched: [...matched].map(([id, rgb]) => ({ id, rgb })), unknown };
}

/** the helper keeps a variation under this short form of its name (lower case letters and digits, 14 at most); two names with the same one are the same variation */
export function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 14);
}

/** a name no saved variation uses: `name` itself when free, else the name with 2, 3... on the end (whole words are dropped from the end of the name so the number still shows in the 14-letter short form) */
export function freeName(name: string, takenNames: readonly string[]): string {
  const taken = new Set(takenNames.map(slugOf));
  if (!taken.has(slugOf(name))) return name;
  for (let n = 2; ; n++) {
    const room = 14 - String(n).length;
    let base = name.trim();
    while (slugOf(base).length > room && /\s/.test(base)) base = base.replace(/\s+\S*$/, "");
    while (slugOf(base).length > room) base = base.slice(0, -1);
    const cand = base.trim() + " " + n;
    if (!taken.has(slugOf(cand))) return cand;
  }
}
