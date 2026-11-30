// Fusion Lab job B061: every part from the same species still gets name ideas (the species own name start + tails other Digimon use).
import { test } from "node:test";
import assert from "node:assert/strict";
import { knownSet, suggestNames } from "../web/fusion-lab-names.js";

const ALL = ["ShogunGekomon", "ShogunGekomon2", "Megadramon", "Kuwagamon", "Growlmon", "Gargoylemon", "Cyclonemon", "Okuwamon", "Andromon", "Devidramon", "Gigadramon", "Metalgarurumon", "Skullgreymon", "Wargrowlmon", "Kabuterimon", "Stingmon", "Tankmon", "Gekomon", "Mammothmon", "Seadramon", "Zudomon", "Greymon", "Airdramon", "Ogremon"];
const known = knownSet(ALL);
const ask = (sources, over) => suggestNames({ sources, known, seed: 1, count: 4, exclude: [], ...over });

test("the same species in every part: four readable ideas that start like the species and end in a tail other Digimon use", () => {
  for (let seed = 0; seed < 30; seed++) {
    const out = ask(["ShogunGekomon", "ShogunGekomon", "ShogunGekomon"], { seed });
    assert.equal(out.length, 4, "seed " + seed);
    assert.equal(new Set(out.map((s) => s.name)).size, 4);
    for (const { name, parts } of out) {
      assert.match(name, /^[A-Z][a-z]+mon$/);
      assert.ok(name.toLowerCase().startsWith("sho"), name);
      assert.equal(known.has(name.toLowerCase()), false, name);
      assert.deepEqual(parts, [0, 0]);
    }
  }
});

test("one source name only (the number suffix is the same species too): ideas come, none is the species itself", () => {
  const out = ask(["ShogunGekomon", "ShogunGekomon2"]);
  assert.equal(out.length, 4);
  assert.ok(out.every((s) => s.name !== "ShogunGekomon"));
});

test("a name already shown is not shown again", () => {
  const a = ask(["Greymon"], { seed: 3 });
  const b = ask(["Greymon"], { seed: 3, exclude: a.map((s) => s.name) });
  assert.ok(b.every((s) => !a.some((x) => x.name === s.name)));
});

test("nothing to learn tails from and one species: still four names (spare endings fill up)", () => {
  const out = suggestNames({ sources: ["Greymon"], known: knownSet(["Greymon"]), seed: 1, count: 4, exclude: [] });
  assert.equal(out.length, 4);
  for (const { name } of out) { assert.match(name, /mon$/); assert.notEqual(name, "Greymon"); }
});

test("two species still work as before", () => {
  assert.equal(ask(["Cyclonemon", "Gargoylemon", "Megadramon"]).length, 4);
});
