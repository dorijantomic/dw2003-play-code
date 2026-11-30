// Fusion Lab name maker: blends the names of the Digimon used in a fusion into new names that all end in "mon".
// Pure and seeded (same input and seed = same names); no network, no page code.

/** A Digimon name split the way the game's own names split: the stem is everything before "mon"; a tail is a measured ending (dramon, gamon, lmon) with the front before it. */
export interface NameSplit { stem: string; front: string; tail: string | null; }

/** One suggested name and the two source names (indices into the cleaned source list) it was made from */
export interface NameSuggestion { name: string; parts: [number, number]; }

export interface NameRequest {
  /** source names in pick order: torso first, then head donor, then the other donors */
  sources: readonly string[];
  /** lower-case names that must never be suggested (see knownSet) */
  known: ReadonlySet<string>;
  seed: number;
  count: number;
  /** names already shown, never repeated */
  exclude: readonly string[];
}

const VOWELS = "aeiouy";
const MIN_LEN = 7;
const MAX_LEN = 14;
const MAX_CONSONANTS = 3;
/** Measured from the game's name list (every ending that occurs in 3 or more names). Silent-e endings (-le, -ne) stay in the front, and h is left out because th/ph/sh belong to the front. */
const CONSONANT_TAIL = new Set(["n", "l", "r", "k", "t", "s", "d"]);
const TWO_LETTER_ONSETS = new Set(["dr", "gr", "tr", "br", "cr", "fl", "fr", "gl", "pl", "pr", "sl", "sp", "st", "cl", "sk", "sn", "sh", "ch", "th", "ph", "wh"]);

const isVowel = (c: string | undefined): boolean => c !== undefined && VOWELS.includes(c);

/** Lower-case letters only, no number suffix: the form a name is compared in */
export function normName(name: string): string {
  return name.toLowerCase().replace(/\d+$/, "").replace(/[^a-z]/g, "");
}

/** The set of names to never suggest */
export function knownSet(names: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const n of names) { const k = normName(n); if (k) out.add(k); }
  return out;
}

/** A source name as the maker uses it, or null when it is not a plain "...mon" name (a fusion, say) */
export function cleanSource(name: string): string | null {
  const words = name.replace(/\d+$/, "").split(/[\s-]+/).filter(Boolean);
  const last = (words[words.length - 1] ?? "").replace(/^BK(?=[A-Z])/, "");
  return /^[A-Za-z]+mon$/.test(last) && last.length > 5 ? last : null;
}

export function splitName(name: string): NameSplit {
  const low = normName(name);
  const stem = low.endsWith("mon") ? low.slice(0, -3) : low;
  const m = /([^aeiouy]{1,2}[aiou])$/.exec(stem);
  if (m && m[1] !== undefined && (m[1].length === 2 || TWO_LETTER_ONSETS.has(m[1].slice(0, 2))) && stem.length - m[1].length >= 2) {
    return { stem, front: stem.slice(0, stem.length - m[1].length), tail: m[1] + "mon" };
  }
  const last = stem.slice(-1), before = stem.slice(-2, -1);
  if (CONSONANT_TAIL.has(last) && before !== "" && !isVowel(before) && stem.length >= 5) {
    return { stem, front: stem.slice(0, -1), tail: last + "mon" };
  }
  return { stem, front: stem, tail: null };
}

/** The rules a name must meet: letters, ends in mon, sensible length, no triple letters, no run of four consonants or three vowels, no doubled a, i, u, y */
export function isReadable(low: string): boolean {
  if (!/^[a-z]+mon$/.test(low) || low.length < MIN_LEN || low.length > MAX_LEN) return false;
  if (/(.)\1\1/.test(low) || /(aa|ii|uu|yy)/.test(low)) return false;
  let cons = 0, vow = 0;
  for (const c of low) {
    if (isVowel(c)) { vow++; cons = 0; } else { cons++; vow = 0; }
    if (cons > MAX_CONSONANTS || vow > 2) return false;
  }
  return true;
}

function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** front of one + measured ending of another: Gargoyle + dramon */
function frontAndTail(a: NameSplit, b: NameSplit): string[] {
  if (!b.tail) return [];
  const consonantTail = b.tail.length === 4 && !isVowel(b.tail[0]) && !isVowel(b.tail[1]);
  if (consonantTail) {
    const end = a.front.slice(-1);
    if (!isVowel(end) || end === "e" || end === "y") return [];
  }
  return [a.front + b.tail];
}

/** a short blend: the start of one stem + the end of another + mon. Natural cuts (after a vowel, before a consonant onset) make Gargo + clone; looser cuts (the end of the stem part need not start on a clean onset) are used only when the natural ones run out. */
function stemBlends(a: NameSplit, b: NameSplit): { low: string; loose: boolean }[] {
  const out: { low: string; loose: boolean }[] = [];
  for (let i = 3; i <= Math.min(a.stem.length - 2, 6); i++) {
    const left = a.stem[i - 1];
    if (left === "y") continue;
    for (let j = 2; j <= b.stem.length - 3; j++) {
      const right = b.stem[j];
      if (b.stem.length - j > 6 || !isVowel(left) || isVowel(right)) continue;
      const tailOfFirst = a.stem.slice(Math.max(0, i - 4), i);
      if ([0, 1, 2].some((k) => tailOfFirst.includes(b.stem.slice(j + k, j + k + 2)))) continue;   // no stutter: Wargro + gre
      const natural = isVowel(b.stem[j - 1]) && (isVowel(b.stem[j + 1]) || TWO_LETTER_ONSETS.has(b.stem.slice(j, j + 2)));
      out.push({ low: a.stem.slice(0, i) + b.stem.slice(j) + "mon", loose: !natural });
    }
  }
  return out;
}

const capital = (low: string): string => low.charAt(0).toUpperCase() + low.slice(1);

interface Candidate { low: string; parts: [number, number]; group: number; loose: number; key: number; }

/** The measured endings other Digimon use (every ending that 2 or more names in `known` have), the most common first */
function tailPool(known: ReadonlySet<string>): string[] {
  const count = new Map<string, number>();
  for (const k of known) { const t = splitName(k).tail; if (t) count.set(t, (count.get(t) ?? 0) + 1); }
  return [...count].filter(([, n]) => n >= 2).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).map(([t]) => t);
}

/** Ordered candidates -> the names to show: one per pair (or per tail) first, then the rest */
function choose(ordered: readonly Candidate[], count: number, groupOf: (c: Candidate) => string): NameSuggestion[] {
  const picked: Candidate[] = [];
  const used = new Set<string>();
  for (const c of ordered) {
    if (picked.length >= count) break;
    const g = groupOf(c);
    if (used.has(g)) continue;
    used.add(g);
    picked.push(c);
  }
  for (const c of ordered) {
    if (picked.length >= count) break;
    if (!picked.includes(c)) picked.push(c);
  }
  return picked.map((c) => ({ name: capital(c.low), parts: c.parts }));
}

/** Used only when a Digimon is too short or too odd for the natural blends (Grey + mon): short made-up syllables, so the maker never runs dry */
const SYLLABLES = ["ra", "ko", "vi", "lo", "ta", "zu", "ne", "mo", "ga", "ri", "do", "sa", "bu", "le", "ki", "na"];
const SPARE_STARTS = ["zar", "vor", "kel", "mir", "tor", "bra", "nex", "qua", "fel", "gor"];
const SPARE_TAILS = ["dramon", "gamon", "lmon", "tamon", "komon", "rumon"];

/** The names that fill up what the natural blends could not give, so a request for `count` names is always met: (1) start of one name + end of another, (2) start of a name + an ending other Digimon use, (3) start of a name + made-up syllables. They come in this order, each after the natural names. */
function spareNames(splits: readonly NameSplit[], req: NameRequest, taken: ReadonlySet<string>): Candidate[] {
  const rand = seededRandom(req.seed + 7919);
  const skip = new Set(req.exclude.map(normName));
  const sources = new Set(splits.map((x) => x.stem + "mon"));
  const out = new Map<string, Candidate>();
  /** no stutter: the first two letters of what is joined on are not already at the end of the start (Wargro + gre) */
  const stutters = (front: string, added: string): boolean => [0, 1, 2].some((k) => front.slice(-4).includes(added.slice(k, k + 2)) && added.slice(k, k + 2).length === 2);
  const add = (low: string, group: number, a: number, b: number, front: string, added: string): void => {
    if (stutters(front, added) || out.has(low) || taken.has(low) || skip.has(low) || req.known.has(low) || sources.has(low) || !isReadable(low)) return;
    out.set(low, { low, parts: [Math.min(a, b), Math.max(a, b)], group, loose: 0, key: rand() });
  };
  const stems = splits.length ? splits.map((x) => x.stem) : SPARE_STARTS;
  const pool = tailPool(req.known);
  const tails = pool.length ? pool.slice(0, 12) : SPARE_TAILS;
  for (let i = 0; i < stems.length; i++) for (let j = 0; j < stems.length; j++) {
    const a = stems[i] ?? "", b = stems[j] ?? "";
    for (let p = Math.min(6, a.length); p >= 3; p--) for (let q = 2; q <= Math.min(5, b.length); q++) if (i !== j) add(a.slice(0, p) + b.slice(b.length - q) + "mon", 2, i, j, a.slice(0, p), b.slice(b.length - q));
  }
  for (let i = 0; i < stems.length; i++) {
    const a = stems[i] ?? "";
    for (let p = Math.min(6, a.length); p >= 3; p--) for (const t of tails) {
      const front = a.slice(0, p), consonantTail = t.length === 4 && !isVowel(t[0]) && !isVowel(t[1]);
      if (consonantTail && (!isVowel(front.slice(-1)) || front.endsWith("e") || front.endsWith("y"))) continue;
      add(front + t, 3, i, i, front, t);
    }
  }
  for (let i = 0; i < stems.length; i++) {
    const a = stems[i] ?? "";
    for (let p = Math.min(5, a.length); p >= 3; p--) for (const x of SYLLABLES) {
      add(a.slice(0, p) + x + "mon", 4, i, i, a.slice(0, p), x);
      for (const y of SYLLABLES) if (!stutters(a.slice(0, p) + x, y)) add(a.slice(0, p) + x + y + "mon", 4, i, i, a.slice(0, p), x + y);
    }
  }
  return [...out.values()].sort((x, y) => x.group - y.group || x.key - y.key);
}

/** Natural names first; when they are fewer than asked, the spare names fill up to `count` */
function withSpares(natural: readonly Candidate[], splits: readonly NameSplit[], req: NameRequest, groupOf: (c: Candidate) => string): NameSuggestion[] {
  const picked = choose(natural, req.count, groupOf);
  if (picked.length >= req.count) return picked;
  const have = new Set(picked.map((x) => x.name.toLowerCase()));
  const extra = spareNames(splits, req, have);
  const more = choose(extra, req.count - picked.length, (c) => String(c.group) + c.low.slice(0, 3));
  return [...picked, ...more];
}

/** Every part is the same species: the start of its own name + an ending other Digimon use (Shogun + dramon). Longer starts (closer to the species) come first. */
function sameSpecies(name: string, req: NameRequest): NameSuggestion[] {
  const a = splitName(name);
  const rand = seededRandom(req.seed);
  const skip = new Set(req.exclude.map(normName));
  const byName = new Map<string, Candidate & { tail: string }>();
  for (const tail of tailPool(req.known)) {
    if (tail === a.tail) continue;
    for (let p = Math.min(7, a.stem.length - 1); p >= 3; p--) {
      const front = a.stem.slice(0, p);
      for (const low of frontAndTail({ stem: a.stem, front, tail: null }, { stem: "", front: "", tail })) {
        if (byName.has(low) || skip.has(low) || req.known.has(low) || low === a.stem + "mon" || !isReadable(low)) continue;
        byName.set(low, { low, parts: [0, 0], group: 0, loose: p < 5 ? 1 : 0, key: rand(), tail });
      }
    }
  }
  const ordered = [...byName.values()].sort((x, y) => x.loose - y.loose || x.key - y.key);
  return withSpares(ordered, [a], req, (c) => byName.get(c.low)?.tail ?? c.low);
}

export function suggestNames(req: NameRequest): NameSuggestion[] {
  const names: string[] = [];
  for (const s of req.sources) { const c = cleanSource(s); if (c && !names.some((n) => n.toLowerCase() === c.toLowerCase())) names.push(c); }
  const only = names[0];
  if (names.length === 1 && only) return sameSpecies(only, req);
  if (names.length < 2) return withSpares([], [], req, (c) => c.low);   // no usable Digimon name (a fusion on its own): made-up names only
  const splits = names.map(splitName);
  const rand = seededRandom(req.seed);
  const skip = new Set(req.exclude.map(normName));
  const byName = new Map<string, Candidate>();
  for (let i = 0; i < splits.length; i++) {
    for (let j = 0; j < splits.length; j++) {
      const a = splits[i], b = splits[j];
      if (i === j || !a || !b) continue;
      const made = [...frontAndTail(a, b).map((low) => ({ low, loose: false })), ...stemBlends(a, b)];
      for (const { low, loose } of made) {
        if (byName.has(low) || skip.has(low) || req.known.has(low) || !isReadable(low)) continue;
        byName.set(low, { low, parts: i < j ? [i, j] : [j, i], group: Math.min(i, j) <= 1 ? 0 : 1, loose: loose ? 1 : 0, key: rand() });
      }
    }
  }
  const ordered = [...byName.values()].sort((x, y) => x.group - y.group || x.loose - y.loose || x.key - y.key);
  return withSpares(ordered, splits, req, (c) => c.parts.join("-"));
}
