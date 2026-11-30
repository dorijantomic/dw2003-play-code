// Fusion Lab: colours as text for an AI (web/fusion-lab-colour-text.ts). Made-up names and colours.
import { test } from "node:test";
import assert from "node:assert/strict";
import { formatColours, matchRows, normHex, parseColours, rgbOfHex } from "../web/fusion-lab-colour-text.js";

const ROWS = [
  { piece: "Head", part: "Whole piece", family: "Skin, green", hex: "#5A8C3C" },
  { piece: "Head", part: "Horn 1", family: "Horn, bone", hex: "#E8E0C8" },
  { piece: "Left arm", part: "Hand", family: "Skin, green", hex: "#78A046" },
  { piece: "Left arm", part: "Hand", family: "Skin, green", hex: "#1A1C14" },   // same words twice
];
const known = ROWS.map((r, i) => ({ ...r, id: "id" + i }));

test("normHex: 3 or 6 digits, # optional, else null", () => {
  assert.equal(normHex("e8862a"), "#E8862A");
  assert.equal(normHex(" #abc "), "#AABBCC");
  assert.equal(normHex("#12345"), null);
  assert.equal(normHex("red"), null);
  assert.deepEqual(rgbOfHex("#0A0B0C"), [10, 11, 12]);
});

test("export has the AI header and one line per colour; repeated names get a number", () => {
  const t = formatColours(ROWS);
  assert.match(t, /Change only the hex colours/);
  assert.match(t, /Variation: <name>/);
  assert.match(t, /^Head \/ Whole piece \/ Skin, green: #5A8C3C$/m);
  assert.match(t, /^Left arm \/ Hand \/ Skin, green 2: #1A1C14$/m);
  assert.equal(t.split("\n").filter((l) => / \/ .* \/ .*: #/.test(l) && !l.startsWith("//")).length, 4);
});

test("round trip: export then import gives the same colours on the same families", () => {
  const p = parseColours(formatColours(ROWS));
  assert.equal(p.variations.length, 1);
  assert.equal(p.ignored, 0);
  const m = matchRows(p.variations[0].rows, known);
  assert.deepEqual(m.unknown, []);
  assert.deepEqual(m.matched, ROWS.map((r, i) => ({ id: "id" + i, rgb: rgbOfHex(r.hex) })));
});

test("several variations, each under its own line", () => {
  const base = formatColours(ROWS).split("\n").filter((l) => l && !l.startsWith("//")).join("\n");
  const text = "Variation: Fire\n" + base.replace("#5A8C3C", "#FF0000") + "\n\nvariation: Ice\n" + base.replace("#5A8C3C", "#00AAFF");
  const p = parseColours(text);
  assert.deepEqual(p.variations.map((v) => v.name), ["Fire", "Ice"]);
  assert.equal(p.variations[0].rows.length, 4);
  assert.equal(p.variations[0].rows[0].hex, "#FF0000");
  assert.equal(p.variations[1].rows[0].hex, "#00AAFF");
});

test("unknown names are listed, the rest is still matched; names ignore case and spacing", () => {
  const p = parseColours("head / whole  piece / SKIN, green: #112233\nTail / Tip / Spike: #445566\nHead / Horn 1 / Horn, bone: #778899");
  const m = matchRows(p.variations[0].rows, known);
  assert.deepEqual(m.unknown, ["Tail / Tip / Spike"]);
  assert.deepEqual(m.matched, [{ id: "id0", rgb: [0x11, 0x22, 0x33] }, { id: "id1", rgb: [0x77, 0x88, 0x99] }]);
});

test("bad hex goes to bad, not into rows; prose lines are ignored; a line before any heading is still read", () => {
  const p = parseColours("Here are your colours:\nHead / Whole piece / Skin, green: #GG0000\nHead / Horn 1 / Horn, bone: #123456\n");
  assert.equal(p.ignored, 1);
  assert.equal(p.variations.length, 1);
  assert.deepEqual(p.variations[0].bad, ["Head / Whole piece / Skin, green: #GG0000"]);
  assert.equal(p.variations[0].rows.length, 1);
  assert.equal(p.variations[0].name, "Imported colours");
  assert.equal(parseColours("").variations.length, 0);
});

test("B105: an import never takes the name of a saved variation (same 14-letter short form = same variation)", async () => {
  const { freeName, slugOf } = await import("../web/fusion-lab-colour-text.js");
  const { importColours } = await import("../web/fusion-lab-colour-io.js");
  assert.equal(freeName("Fire", ["Water"]), "Fire");
  assert.equal(freeName("Imported colours", ["Imported colours"]), "Imported 2");
  assert.equal(freeName("Imported colours", ["Imported colours", "Imported 2"]), "Imported 3");
  assert.notEqual(slugOf(freeName("Fire Dragon Variation", ["Fire Dragon Variation"])), slugOf("Fire Dragon Variation"));
  // two imports with no "Variation:" line, then a clashing named one, through the real import path
  const saved = ["Imported colours"];
  const host = {
    families: () => known.map((k) => ({ ...k, hex: "#000000" })),
    variationNames: () => [...saved],
    paint: async (name) => { assert.ok(!saved.map(slugOf).includes(slugOf(name)), "would overwrite " + name); saved.push(name); return "saved"; },
  };
  const txt = "Head / Whole piece / Skin, green: #112233\n";
  const r1 = await importColours(txt, host);
  assert.deepEqual(r1.saved, ["Imported 2"]);
  const r2 = await importColours(txt + "Variation: Imported colours\nHead / Whole piece / Skin, green: #445566\n", host);
  assert.deepEqual(r2.saved, ["Imported 3", "Imported 4"]);
  assert.equal(saved.length, 4);
});
