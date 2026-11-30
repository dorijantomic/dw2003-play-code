// Fusion Lab name maker: how a Digimon name splits, and that the suggested names follow the rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanSource, knownSet, splitName, suggestNames } from "../web/fusion-lab-names.js";

const SRC = ["Cyclonemon", "Gargoylemon", "Megadramon"];
const ask = (over) => suggestNames({ sources: SRC, known: knownSet(SRC), seed: 1, count: 4, exclude: [], ...over });

test("splitName: the stem is the name before mon; a measured tail (dramon, gamon, lmon) is split off", () => {
  assert.deepEqual(splitName("Gargoylemon"), { stem: "gargoyle", front: "gargoyle", tail: null });
  assert.deepEqual(splitName("Cyclonemon"), { stem: "cyclone", front: "cyclone", tail: null });
  assert.deepEqual(splitName("Megadramon"), { stem: "megadra", front: "mega", tail: "dramon" });
  assert.deepEqual(splitName("Kuwagamon"), { stem: "kuwaga", front: "kuwa", tail: "gamon" });
  assert.deepEqual(splitName("Growlmon"), { stem: "growl", front: "grow", tail: "lmon" });
  assert.deepEqual(splitName("Mammothmon"), { stem: "mammoth", front: "mammoth", tail: null });
});

test("cleanSource: number suffix, BK prefix and word spaces go; a name not ending in mon is refused", () => {
  assert.equal(cleanSource("Cyclonemon2"), "Cyclonemon");
  assert.equal(cleanSource("BKMegaGargomon"), "MegaGargomon");
  assert.equal(cleanSource("Three-Tailed Greymon"), "Greymon");
  assert.equal(cleanSource("Fusion"), null);
});

test("suggestNames: four names, each ending in mon, readable, unique, not a known Digimon", () => {
  for (let seed = 0; seed < 40; seed++) {
    const out = ask({ seed });
    assert.equal(out.length, 4);
    assert.equal(new Set(out.map((s) => s.name)).size, 4);
    for (const { name } of out) {
      assert.match(name, /^[A-Z][a-z]+mon$/);
      assert.doesNotMatch(name, /(.)\1\1/i);
      assert.doesNotMatch(name, /[^aeiouy]{4}/i);
      assert.ok(name.length >= 7 && name.length <= 14, name);
      assert.equal(knownSet(SRC).has(name.toLowerCase()), false, name);
    }
  }
});

test("suggestNames: never a name already in the known list, even the tempting ones", () => {
  const src = ["Megadramon", "Seadramon", "Garurumon"];
  const known = knownSet([...src, "Megaramon", "Seagamon"]);
  const all = suggestNames({ sources: src, known, seed: 3, count: 500, exclude: [] }).map((s) => s.name.toLowerCase());
  assert.ok(all.length > 4);
  for (const n of all) assert.equal(known.has(n), false, n);
});

test("suggestNames: same seed gives the same names, another seed gives other names, exclude is honoured", () => {
  assert.deepEqual(ask({ seed: 5 }), ask({ seed: 5 }));
  assert.notDeepEqual(ask({ seed: 5 }), ask({ seed: 6 }));
  const first = ask({ seed: 5 }).map((s) => s.name);
  const more = ask({ seed: 5, exclude: first }).map((s) => s.name);
  assert.equal(more.length, 4);
  for (const n of more) assert.equal(first.includes(n), false, n);
});

test("suggestNames: torso and head donor get first pick; other pairs differ within a batch", () => {
  const src = ["Cyclonemon", "Gargoylemon", "Megadramon", "Kuwagamon", "Growlmon"];
  for (let seed = 0; seed < 20; seed++) {
    const out = suggestNames({ sources: src, known: knownSet(src), seed, count: 4, exclude: [] });
    for (const s of out) assert.ok(Math.min(...s.parts) <= 1, s.name + " " + s.parts);
    const pairs = out.map((s) => [...s.parts].sort().join("-"));
    assert.equal(new Set(pairs).size, 4, pairs.join(" "));
  }
});

test("suggestNames: one source name still gives four names, ending in mon, none of them the source", () => {
  const out = ask({ sources: ["Cyclonemon"] });
  assert.equal(out.length, 4);
  for (const { name } of out) { assert.match(name, /mon$/); assert.notEqual(name.toLowerCase(), "cyclonemon"); }
});

test("suggestNames: a join never stutters (Wargro + gre), the start of the second part is not already at the end of the first", () => {
  const src = ["WarGrowlmon", "MetalGreymon", "Megadramon"];
  const all = suggestNames({ sources: src, known: knownSet(src), seed: 2, count: 500, exclude: [] }).map((s) => s.name);
  assert.ok(all.length > 4);
  for (const n of all) assert.doesNotMatch(n, /(gr|me|ta|wa)[a-z]{0,2}\1/i, n);
});

test("suggestNames always gives four names ending in mon that are not known, also for short names (Greymon + Angemon)", () => {
  const real = ["Greymon", "Angemon", "Agumon", "Gabumon", "Etemon", "Flymon", "Woodmon", "Bakemon", "Piedmon", "Datamon", "Tapirmon", "Mamemon", "Sukamon", "Renamon", "Pukumon", "Ogremon", "Fujinmon", "Snimon", "Thundermon", "Roachmon", "Growlmon", "Megadramon", "Kuwagamon", "Seadramon", "Ebidramon"];
  const known = knownSet(real);
  const one = suggestNames({ sources: ["Greymon", "Angemon"], known, seed: 1, count: 4, exclude: [] });
  assert.equal(one.length, 4);
  let s = 12345;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 20; t++) {
    const k = 1 + Math.floor(rnd() * 4);
    const sources = Array.from({ length: k }, () => real[Math.floor(rnd() * real.length)]);
    const out = suggestNames({ sources, known, seed: t + 1, count: 4, exclude: [] });
    assert.equal(out.length, 4, sources.join(","));
    assert.equal(new Set(out.map((x) => x.name)).size, 4);
    for (const { name } of out) {
      assert.ok(/^[A-Z][a-z]+mon$/.test(name), name);
      assert.ok(!known.has(name.toLowerCase()), name + " is a real name");
    }
  }
});

test("suggestNames: More ideas keeps giving four new names for short names", () => {
  const known = knownSet(["Greymon", "Angemon"]);
  const shown = [];
  for (let r = 0; r < 12; r++) {
    const out = suggestNames({ sources: ["Greymon", "Angemon"], known, seed: r + 1, count: 4, exclude: shown }).map((x) => x.name);
    assert.equal(out.length, 4, "round " + r);
    for (const n of out) assert.ok(!shown.includes(n));
    shown.push(...out);
  }
});

test("suggestNames: no usable Digimon name (a fusion on its own) still gives four made-up names", () => {
  const out = suggestNames({ sources: [], known: knownSet([]), seed: 3, count: 4, exclude: [] });
  assert.equal(out.length, 4);
  for (const { name } of out) assert.ok(/mon$/.test(name));
});
