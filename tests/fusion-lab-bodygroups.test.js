// Fusion Lab: body-type groups for the Digimon pickers (Humanoid, Beast, Dragon ...): which Digimon is in which group.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BODY_GROUPS, bodyGroupsOf, buildBodyIndex, countBodyGroups, groupsOfId, inBodyGroup } from "../web/fusion-lab-bodygroups.js";

const f = (speciesType, speciesTags, bodyPlan, wings = 0) => ({ speciesType, speciesTags, bodyPlan, wings });

test("a Digimon with no facts is Other", () => {
  assert.deepEqual(bodyGroupsOf(null), ["other"]);
  assert.deepEqual(bodyGroupsOf(undefined), ["other"]);
  assert.deepEqual(groupsOfId(new Map(), "m999xxxx"), ["other"]);
});

test("known Digimon land in the groups a player expects", () => {
  const has = (facts, g) => assert.ok(bodyGroupsOf(facts).includes(g), g + " in " + JSON.stringify(bodyGroupsOf(facts)));
  has(f("dinosaur", ["reptile", "dragon"], "biped-upright"), "dinosaur");          // Greymon
  has(f("dinosaur", ["reptile", "dragon"], "biped-upright"), "dragon");
  has(f("beast", [], "quadruped"), "beast");                                       // Grizzmon
  has(f("angel", ["humanoid", "mythical"], "winged-biped", 6), "humanoid");        // Angemon
  has(f("angel", ["humanoid", "mythical"], "winged-biped", 6), "winged");
  has(f("bird", ["reptile"], "biped-upright", 2), "winged");                       // Kokatorimon
  has(f("insect", [], "insectoid", 4), "insect");                                  // Kuwagamon
  has(f("aquatic", ["dragon", "reptile"], "serpentine"), "sea");                   // Seadramon
  has(f("machine", ["other"], "blob"), "machine");                                 // Thundermon
  has(f("plant", ["tree"], "plant-rooted"), "plant");
  has(f("mollusk-slime", ["other"], "blob"), "slime");                             // Numemon
  has(f("cyborg", ["tank", "mercenary"], "other"), "machine");
});

test("a Digimon with nothing that fits a group is Other, and Other never mixes with another group", () => {
  assert.deepEqual(bodyGroupsOf(f("ghost", ["undead"], "floating")), ["other"]);   // Bakemon
  assert.deepEqual(bodyGroupsOf(f("other", ["card", "object"], "floating")), ["other"]);
  for (const facts of [f("dragon", [], "biped-upright"), f("beast", [], "quadruped"), f("ghost", [], "floating")]) {
    const g = bodyGroupsOf(facts);
    assert.ok(g.length >= 1);
    if (g.includes("other")) assert.equal(g.length, 1);
  }
});

test("the group list is fixed, ends with Other and has no repeated id", () => {
  const ids = BODY_GROUPS.map((g) => g.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids[ids.length - 1], "other");
  assert.deepEqual(BODY_GROUPS.slice(0, 4).map((g) => g.label), ["Humanoid", "Beast", "Dragon", "Dinosaur"]);
});

test("index, filter and counts", () => {
  const idx = buildBodyIndex({ a: f("dragon", [], "winged-biped", 2), b: f("beast", [], "quadruped"), c: f("ghost", [], "floating") });
  assert.ok(inBodyGroup(idx, "a", "all") && inBodyGroup(idx, "zzz", "all"));
  assert.ok(inBodyGroup(idx, "a", "dragon") && inBodyGroup(idx, "a", "winged") && !inBodyGroup(idx, "a", "beast"));
  assert.ok(inBodyGroup(idx, "zzz", "other") && inBodyGroup(idx, "c", "other") && !inBodyGroup(idx, "b", "other"));
  const n = countBodyGroups(idx, ["a", "b", "c", "zzz"]);
  assert.equal(n.all, 4); assert.equal(n.dragon, 1); assert.equal(n.winged, 1); assert.equal(n.beast, 1); assert.equal(n.other, 2);
});
