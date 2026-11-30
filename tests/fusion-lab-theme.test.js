// Fusion Lab boss THEMES (tools/fusion_theme.py, web/fusion-lab-theme.ts, the battle's resistance row in web/fusion.ts).
// Measured from the real game data (skipped when it is not on this machine); applied to throw-away bosses in a temporary file only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bossThemeLines, paletteIdOf, themePreviewLines, THEME_CHOICES } from "../web/fusion-lab-theme.js";
import { suggestPalettes } from "../web/fusion-lab-palette.js";
import { bossStatRow } from "../web/fusion.js";
import { magicalElementalFactor } from "../engine/dw3/battle-formulas.ts";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_theme_check.py")], { encoding: "utf8", timeout: 300000 });
let d = null;
try { d = JSON.parse(run.stdout); } catch { /* reported below */ }
const data = (name, fn) => test(name, { skip: d?.skip === true ? "the private game data is not on this machine" : false }, fn);

test("the helper ran", () => assert.ok(d, run.stderr));

data("every theme is a group of real game Digimon: at least five, with real moves", () => {
  for (const [t, x] of Object.entries(d.themes)) {
    assert.ok(x.n >= 5, t + " group has only " + x.n);
    assert.ok(x.pool >= 5, t + " has only " + x.pool + " real moves");
    assert.equal(x.pool_ok, true, t + " pool holds a move that is not a real damaging attack");
  }
});

data("weak to what real Digimon of that flavour are weak to (the game divides by the value: low = weak)", () => {
  assert.deepEqual(d.themes.ice.weak.slice(0, 1), ["fire"]);
  assert.deepEqual(d.themes.fire.weak, ["water"]);
  assert.deepEqual(d.themes.water.weak, ["thunder"]);
  assert.ok(d.themes.machine.weak.includes("water") && d.themes.machine.weak.includes("thunder"));
  assert.ok(d.themes.ice.strong.includes("ice"));
  assert.ok(d.themes.fire.strong.includes("fire"));
  assert.ok(d.themes.dark.strong.includes("dark"));
});

data("every element theme draws only moves of its element; toxic only moves that poison; holy never dark", () => {
  for (const t of ["fire", "water", "ice", "wind", "thunder", "machine", "dark"]) assert.deepEqual(d.themes[t].pool_elements, [t], t);
  assert.deepEqual(d.themes.toxic.pool_effects, ["poison"]);
  assert.ok(!d.themes.holy.pool_elements.includes("dark"));
});

data("Ice on a boss with two attacking specials: the nearest-power ice moves are the first choice", () => {
  assert.equal(d.matched[0], 100, "Fight stays");
  for (const k of [1, 2]) assert.ok(Math.abs(d.matched[k] - d.hook_ice.before[k]) <= 50, "special " + k + " matched " + d.matched[k] + " vs " + d.hook_ice.before[k]);
});

data("Ice on Thunderhook's numbers: ice specials, the ice group's resistances, Fight kept, and never softer than before", () => {
  const h = d.hook_ice;
  assert.equal(h.theme, "ice");
  assert.deepEqual(h.res, h.row);
  assert.ok(h.res.fire < 100 && h.res.ice > 300, JSON.stringify(h.res));
  assert.equal(h.moves[0].element, "normal", "Fight stays");
  for (const k of [1, 2]) assert.equal(h.moves[k].element, "ice");
  assert.ok(h.dmg_after >= h.dmg_before, "hit " + h.dmg_after + "% vs " + h.dmg_before + "%");
  assert.equal(h.stage, "amaterasu");
});

data("a boss with one soft move gets stronger real moves and sits inside the stage band", () => {
  const e = d.emperor_ice;
  assert.equal(e.moves[1].element, "ice");
  assert.equal(e.moves[2].element, "ice");
  assert.equal(e.inside, true, e.note);
  assert.match(e.note, /too soft/);
});

data("Toxic uses moves that poison; Holy uses what the angel group really fires", () => {
  for (const m of d.emperor_toxic.slice(1)) assert.equal(m.effect, "poison");
  for (const m of d.emperor_holy.slice(1)) assert.ok(d.holy_pool.includes(m.id), m.name);
});

data("a special that is no attack (Soul Charge) stays where it is", () => {
  assert.equal(d.knight_fire.after[2], d.knight_fire.before[2]);
});

data("Theme None puts the original moves back and removes the resistances; switching keeps the first original", () => {
  assert.deepEqual(d.undo, { moves_back: true, no_res: true, no_theme: true });
  assert.equal(d.switch_orig, true);
  assert.equal(d.switch_undo, true);
});

data("a boss with no stage still takes a theme; wrong theme or boss gives a plain error; the saved bosses file is never touched", () => {
  assert.equal(d.no_stage.moves[1].element, "water");
  assert.ok(Math.abs(d.no_stage.moves[1].power - 300) <= 50, "Grisly Wing 300 became a water move of about 300");
  assert.ok(d.no_stage.res < 100, "water is weak to thunder");
  assert.match(d.errors[0], /unknown theme/);
  assert.match(d.errors[1], /no saved boss/);
  assert.equal(d.real_file_unchanged, true);
  assert.equal(d.describe_none, null);
});

data("the card's magic % is what the game's own damage code does for that resistance value", () => {
  for (const [v, pct] of Object.entries(d.magic)) assert.equal(magicalElementalFactor(Number(v)), pct, "value " + v);
});

test("battle: a themed boss fights with the theme's resistances, an unthemed one keeps its body's row (same object)", () => {
  const body = { enemy_id: "Thundermon", str: 1, resistances: { fire: 101, water: 60, ice: 101, wind: 101, thunder: 270, machine: 270, dark: 101 } };
  const row = { fire: 60, water: 111, ice: 370, wind: 365, thunder: 111, machine: 111, dark: 85 };
  const themed = bossStatRow(body, { resistances: row });
  assert.deepEqual(themed.resistances, row);
  assert.equal(themed.str, 1);
  assert.equal(body.resistances.fire, 101, "the body row is not changed");
  assert.equal(bossStatRow(body, {}), body);
  assert.equal(bossStatRow(body, null), body);
});

test("picker: None first, then the nine themes; each theme has a palette in the colour panel", () => {
  assert.deepEqual(THEME_CHOICES.map((t) => t.name), ["None", "Fire", "Water", "Ice", "Wind", "Thunder", "Metallic", "Shadow", "Holy", "Toxic"]);
  assert.equal(paletteIdOf(""), null);
  assert.equal(paletteIdOf(null), null);
  // a made-up model: five colour families spread over the wheel; every theme palette has to exist (offered, or left out with a reason)
  const fam = (mean, texels) => ({ kind: "body", mean, texels, shades: [[mean[0], mean[1], mean[2], texels]] });
  const s = suggestPalettes([fam([200, 60, 40], 900), fam([60, 120, 210], 800), fam([230, 200, 60], 500), fam([70, 170, 90], 400), fam([120, 80, 160], 300)]);
  const known = new Set([...s.palettes.map((p) => p.id), ...s.skipped.map((p) => p.id)]);
  for (const t of THEME_CHOICES.filter((x) => x.id)) {
    const id = paletteIdOf(t.id);
    assert.ok(id && known.has(id), t.id + " -> " + id + " is not a palette");
    const p = s.palettes.find((x) => x.id === id);
    assert.ok(!p || p.kind === "theme");
  }
});

test("card words: theme, weak to with the magic %, strong against, the moves and how it was fitted", () => {
  const lines = bossThemeLines({
    id: "ice", name: "Ice", inside_band: true, note: "its own moves were too soft for the stage, so the theme picked stronger real moves",
    weak: [{ element: "fire", value: 60, magic_pct: 220 }, { element: "dark", value: 85, magic_pct: 145 }], strong: [{ element: "ice", value: 370, magic_pct: 46 }],
    moves: [{ id: 1, name: "Fight", element: "normal", power: 156, effect: null }, { id: 2, name: "Giga Freeze", element: "ice", power: 300, effect: null }],
  }).join(" ");
  assert.match(lines, /Theme: Ice\./);
  assert.match(lines, /Weak to: Fire \(magic does 220%\), Shadow \(magic does 145%\)\./);
  assert.match(lines, /Strong against: Ice\./);
  assert.match(lines, /Giga Freeze \(ice, power 300\)/);
  assert.match(lines, /too soft/);
  const none = bossThemeLines({ id: "holy", name: "Holy", inside_band: null, note: "", weak: [], strong: [], moves: [] }).join(" ");
  assert.match(none, /Weak to: nothing in particular\./);
  const pre = themePreviewLines({ id: "ice", name: "Ice", row: {}, group: ["Mojyamon", "Icemon"], weak: [], strong: [], pool: [{ id: 2, name: "Giga Freeze", element: "ice", power: 300, effect: null }] }).join(" ");
  assert.match(pre, /Measured from 2 real game Digimon \(Mojyamon, Icemon\)/);
});

// ---- the picker has to be able to reach the moves a theme (or a donor) puts in a boss ----
import { pickEnemyAiMove } from "../engine/dw3/battle-formulas.ts";
import { ensureAiRows } from "../web/fusion.js";

function shares(rows, mp = 300, picks = 4000) {
  let seed = 12345;
  const rng = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) & 0xffff; };
  const n = { 1: 0, 2: 0, 3: 0 };
  for (let i = 0; i < picks; i++) n[pickEnemyAiMove(rows, { hp: 1000, maxHp: 1000, mp, turnCounter: 1 }, rng, undefined, {})?.action ?? 1]++;
  return { 1: n[1] / picks, 2: n[2] / picks, 3: n[3] / picks };
}
const R = (action, comparator = 0, value = 0) => ({ action, comparator, value });

test("AI rows: a body whose rows are all plain Fight (Andromon, HKabuterimon) really uses both refilled specials, and still Fights", () => {
  const rows = ensureAiRows([R(1), R(1), R(1), R(1)], [10, 20, 30]);
  const s = shares(rows);
  assert.ok(s[2] > 0.15 && s[3] > 0.15 && s[1] > 0.25, JSON.stringify(s));
});

test("AI rows: a plain Fight row in the middle no longer hides move_2 once the MP row stops passing (the Thundermon rows of Thunderhook)", () => {
  const rows = ensureAiRows([R(1, 1, 64), R(2, 5, 30), R(1), R(1)], [10, 157, 62]);
  const s = shares(rows, 10);
  assert.ok(s[3] > 0.1, "move_2 share " + s[3]);
  assert.ok(s[1] > 0.2, "Fight share " + s[1]);
});

test("AI rows: a body that already reaches every filled slot keeps its own rows exactly", () => {
  const knight = [R(1, 12, 30), R(3, 18, 3), R(2, 14, 0), R(1)];
  assert.deepEqual(ensureAiRows(knight, [277, 398, 209]), knight);
  assert.deepEqual(ensureAiRows([R(1), R(1), R(1), R(1)], [10, 0, 0]), [R(1), R(1), R(1), R(1)], "no special filled: nothing to reach");
});
