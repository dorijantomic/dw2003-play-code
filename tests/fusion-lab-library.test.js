// Fusion Lab redesign part 3: the Library lists, the boss words, the name warning (web/fusion-lab-library-logic.ts), and the feedback of the
// buttons of the Library and the boss form through the real FusionNotify (busy, no double click, plain words).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DIFFICULTIES, balanceText, bossBadge, bossShort, bossUpdated, labelOn, libCounts, libEmptyWords, libFilter, moreNamesWords, nameWarning, ratioWords, topSwatches,
} from "../web/fusion-lab-library-logic.js";
import { FusionNotify } from "../web/fusion-lab-notify.js";
import { knownSet } from "../web/fusion-lab-names.js";

const item = (name, isBoss, recipeText = "Torso Greymon; head from Garurumon", model = "m1lab1") => ({ model, name, recipeText, saved: "2026-11-26", isBoss });
const LIB = [item("Emberclaw", true, "Torso Greymon; head from Garurumon", "m101lab1"), item("Gravelhorn", false, "Torso Leomon; tail from Seadramon", "m102lab1"), item("Frostvane", true, "Torso Ikkakumon; legs from Frigimon", "m103lab1")];
const balance = (over) => ({
  stage: "west", stage_name: "West Sector", party_level: 25, level: 30, scale: 1, hp: 1000, dmg_pct: 20, t_win: 5, ratio: 1.6, total: 500, ratio_nogear: 1.2,
  label: "Hard", strength: 123, hp_pct: 71, fair_scale: 1, fair_hp: 1400, ok: true, inside_band: true, reasons: [], gave_up: [],
  band: { dmg: [10, 30], t_win: [3, 8], ratio: [1, 2], total_max: 600 }, ...over,
});

test("counts: All, Bosses, Not bosses add up", () => assert.deepEqual(libCounts(LIB), { all: 3, boss: 2, plain: 1 }));

test("filter: All / Bosses / Not bosses", () => {
  assert.equal(libFilter(LIB, "all", "").length, 3);
  assert.deepEqual(libFilter(LIB, "boss", "").map((i) => i.name), ["Emberclaw", "Frostvane"]);
  assert.deepEqual(libFilter(LIB, "plain", "").map((i) => i.name), ["Gravelhorn"]);
});

test("search: name, recipe words and model id, any case, every word must match", () => {
  assert.deepEqual(libFilter(LIB, "all", "ember").map((i) => i.name), ["Emberclaw"]);
  assert.deepEqual(libFilter(LIB, "all", "SEADRAMON").map((i) => i.name), ["Gravelhorn"]);
  assert.deepEqual(libFilter(LIB, "all", "m103").map((i) => i.name), ["Frostvane"]);
  assert.deepEqual(libFilter(LIB, "all", "torso legs").map((i) => i.name), ["Frostvane"]);
  assert.deepEqual(libFilter(LIB, "boss", "leomon"), []);
  assert.equal(libFilter(LIB, "all", "  ").length, 3);
});

test("empty words say why nothing shows", () => {
  assert.match(libEmptyWords(0, "all", ""), /Nothing saved yet/);
  assert.match(libEmptyWords(3, "all", "zzz"), /Nothing matches "zzz"/);
  assert.match(libEmptyWords(3, "boss", ""), /No fusion is a boss/);
});

test("colour strip: the biggest families by texels, near-equal colours once, details skipped", () => {
  const g = (mean, texels, detail) => ({ id: 0, name: "x", kind: "chromatic", mean, texels, shades: [], detail });
  const reply = { pieces: { torso: { texels: 0, shared: 0, groups: [g([200, 0, 0], 900), g([205, 5, 0], 800), g([0, 0, 200], 500), g([10, 250, 10], 9999, true), g([0, 200, 0], 300)] } } };
  assert.deepEqual(topSwatches(reply, 3), ["#c80000", "#0000c8", "#00c800"]);
  assert.deepEqual(topSwatches({ pieces: {} }, 3), []);
});

test("boss words: the answer after a change is the plain sentence the user asked for", () => {
  assert.equal(bossUpdated(balance({})), "Boss updated: Hard, 1.6 win ratio.");
  assert.equal(bossShort(balance({})), "Hard, strength 123%, HP 71%, win ratio 1.6");
  assert.equal(ratioWords(0.0123), "0.01");
  assert.match(balanceText(balance({})), /Hard\. West Sector: strength 123% of fair/);
  assert.match(balanceText(balance({})), /Inside the band\.$/);
});

test("badge: the label and the stage without the party note; a boss with no numbers still has a badge", () => {
  assert.deepEqual(bossBadge(balance({ stage_name: "Amaterasu / Spy Satellite (party ~L50)" }), null), { label: "Hard", stage: "Amaterasu / Spy Satellite" });
  assert.deepEqual(bossBadge(null, "Suzaku Hall"), { label: "", stage: "Suzaku Hall" });
});

test("the picker has the five labels and lights only a known one", () => {
  assert.deepEqual([...DIFFICULTIES], ["Easy", "Fair", "Hard", "Very hard", "Not winnable"]);
  assert.equal(labelOn("Hard"), "Hard");
  assert.equal(labelOn("Impossible"), null);
  assert.equal(labelOn(undefined), null);
});

test("a name that is a real Digimon is warned about in plain words; any other name is fine", () => {
  const known = knownSet(["Greymon", "Garurumon"]);
  assert.match(nameWarning("Greymon", known) ?? "", /real Digimon/);
  assert.match(nameWarning("  greymon ", known) ?? "", /real Digimon/);
  assert.equal(nameWarning("Blotorimon", known), null);
  assert.equal(nameWarning("", known), null);
});

test("More names says how many ideas came, or that none fit", () => {
  assert.equal(moreNamesWords(["A", "B", "C", "D"]), "4 new ideas: A, B, C, D.");
  assert.equal(moreNamesWords(["A"]), "One new idea: A.");
  assert.match(moreNamesWords([]), /Type your own name/);
});

const button = () => { const cls = new Set(); return { disabled: false, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) }, setAttribute() {}, removeAttribute() {}, cls }; };

test("feedback: a button action is busy while it waits, a second press does nothing, the words end in done or the error", async () => {
  const lines = [];
  const notify = new FusionNotify({ show: (kind, text) => lines.push(kind + ": " + text) });
  const b = button();
  const h = notify.begin("boss:m1", "Making a boss of 'Emberclaw'...", [b]);
  assert.ok(h);
  assert.equal(b.disabled, true);
  assert.equal(notify.begin("boss:m1", "again", [b]), null);
  h.ok("Boss made: Hard, strength 100%, HP 100%, win ratio 1.6.");
  assert.equal(b.disabled, false);
  assert.deepEqual(lines, ["working: Making a boss of 'Emberclaw'...", "ok: Boss made: Hard, strength 100%, HP 100%, win ratio 1.6."]);
  const h2 = notify.begin("delete:m1", "Deleting 'Emberclaw'...", [b]);
  h2.fail("Not deleted: the helper did not answer (offline).");
  assert.equal(lines.at(-1), "error: Not deleted: the helper did not answer (offline).");
  assert.equal(b.disabled, false);
});
