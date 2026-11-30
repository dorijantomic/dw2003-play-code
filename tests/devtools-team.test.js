// Dev Toolset "Your team" panel: the pure rules of web/devtools-team.js (picks, saved choice, kit stand-in,
// fusion profile, the plan the game applies). No disc data: the species rows here are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyDevTeam, borrowKit, buildTeam, buildTeamOptions, clampLevel, clipWords, DEFAULT_TEAM, FUSION_PROFILE_BASE,
  fusionProfile, labFusionOf, mergeSpecies, parseTeam, rookieIdOf, STARTER_CHARS,
} from "../web/devtools-team.js";
import { CHARID_TO_DIGID } from "../web/party.js";

const sp = (id, name, family, tech = {}) => ({
  id, name, family, tech_basic: null, tech_signature: null, tech_slots: [0, 0, 0, 0, 0, 0],
  tech_learn_levels: [0, 0, 0, 0, 0, 0], tech_load_levels: [0, 0, 0, 0, 0], tech_level_learn: [0, 0, 0, 0, 0],
  tech_level_load: [0, 0, 0, 0, 0], techs: [], blasts: [0, 0, 0, 0, 0], is_starter: false, ...tech,
});
const SPECIES = [
  sp(1, "Kotemon", "a", { tech_basic: 5 }), sp(7, "Renamon", "b", { tech_basic: 6 }), sp(8, "Patamon", "c", { tech_basic: 7 }),
  sp(12, "Greymon", "d", { tech_basic: 9, tech_signature: 10 }),
  sp(40, "Agunimon", "d"), // no kit: borrows Greymon's (same family)
  sp(41, "Lonely", "z"), // no kit, no family mate with one
  sp(56, "Kunemon", "e", { tech_basic: 11 }),
  sp(178, "Knightmon", "f", { tech_basic: 12 }),
];
const LAB = { id: "lab_x", displayName: "Androknightmon", body: "Knightmon", halves: ["Knightmon", "Musyamon"], modelFolder: "m859lab1", moves: [277, 398, 209] };

test("the starter table agrees with the game's own CHARID_TO_DIGID", () => {
  for (const [ch, id] of Object.entries(STARTER_CHARS)) assert.equal(CHARID_TO_DIGID[ch], id, ch);
  assert.equal(Object.keys(STARTER_CHARS).length, Object.keys(CHARID_TO_DIGID).length);
  assert.equal(rookieIdOf("p003pken"), 1);
  assert.equal(rookieIdOf("nobody"), null);
});

test("clampLevel: whole numbers 1..99, anything unreadable is 5", () => {
  assert.equal(clampLevel(0), 1);
  assert.equal(clampLevel(150), 99);
  assert.equal(clampLevel("42.4"), 42);
  assert.equal(clampLevel("abc"), 5);
  assert.equal(clampLevel(undefined), 5);
});

test("parseTeam: the remembered choice comes back, junk falls back slot by slot", () => {
  const saved = JSON.stringify([{ kind: "species", key: "12", level: 10 }, { kind: "fusion", key: "lab_x", level: 500 }, { kind: "x", key: "9", level: 3 }]);
  const team = parseTeam(saved);
  assert.deepEqual(team[0], { kind: "species", key: "12", level: 10 });
  assert.deepEqual(team[1], { kind: "fusion", key: "lab_x", level: 99 });
  assert.deepEqual(team[2], DEFAULT_TEAM[2]);
  for (const bad of [null, undefined, "", "not json", "{}", "[1,2,3]"]) assert.deepEqual(parseTeam(bad), [...DEFAULT_TEAM], String(bad));
  assert.notEqual(parseTeam(null)[0], DEFAULT_TEAM[0]); // a copy: editing it never edits the default
});

test("buildTeamOptions: partners, evolved forms, enemy species, then the fusions, each with a plain label", () => {
  const opts = buildTeamOptions(SPECIES, [LAB]);
  assert.equal(opts.find((o) => o.name === "Kotemon").group, "partner");
  assert.equal(opts.find((o) => o.name === "Greymon").group, "evolved");
  assert.equal(opts.find((o) => o.name === "Kunemon").group, "enemy");
  const last = opts[opts.length - 1];
  assert.deepEqual([last.kind, last.key, last.name], ["fusion", "lab_x", "Androknightmon"]);
  assert.match(last.label, /Fusion Lab fusion: Knightmon \+ Musyamon/);
});

test("borrowKit: a species with no moves takes the nearest same-family species that has some", () => {
  const got = borrowKit(SPECIES.find((r) => r.name === "Agunimon"), SPECIES);
  assert.equal(got.from, "Greymon");
  assert.equal(got.row.tech_basic, 9);
  assert.equal(got.row.name, "Agunimon");
  assert.equal(borrowKit(SPECIES.find((r) => r.name === "Greymon"), SPECIES).from, null);
  assert.equal(borrowKit(SPECIES.find((r) => r.name === "Lonely"), SPECIES).from, null);
});

test("fusionProfile: the body's row under the fusion's name, the three moves as the kit, slot 5 the signature", () => {
  const p = fusionProfile(LAB, SPECIES.find((r) => r.name === "Knightmon"), FUSION_PROFILE_BASE);
  assert.equal(p.id, 2000);
  assert.equal(p.name, "Androknightmon");
  assert.equal(p.tech_basic, 277);
  assert.equal(p.tech_signature, 209);
  assert.equal(p.tech_slots[5], 209);
  assert.equal(p.tech_slots[0], 398);
  assert.deepEqual([...p.techs].sort((a, b) => a - b), [209, 277, 398]);
});

test("buildTeam: names, levels, characters (a starter keeps its own, nobody twice), fusion folders", () => {
  const picks = [{ kind: "species", key: "12", level: 10 }, { kind: "species", key: "56", level: 50 }, { kind: "fusion", key: "lab_x", level: 99 }];
  const { plan, notes } = buildTeam(picks, SPECIES, [LAB]);
  assert.deepEqual(plan.members.map((m) => m.name), ["Greymon", "Kunemon", "Androknightmon"]);
  assert.deepEqual(plan.members.map((m) => m.level), [10, 50, 99]);
  assert.equal(new Set(plan.members.map((m) => m.charId)).size, 3);
  assert.equal(plan.members[2].digimonId, 2000);
  assert.deepEqual(plan.folders, [["Androknightmon", "m859lab1", "Knightmon"]]);
  assert.equal(plan.profiles.length, 1);
  assert.equal(notes.length, 3);

  const starters = buildTeam([{ kind: "species", key: "7", level: 5 }, { kind: "species", key: "1", level: 5 }, { kind: "species", key: "8", level: 5 }], SPECIES, []).plan.members;
  assert.deepEqual(starters.map((m) => m.charId), ["p009rena", "p003pken", "p010pata"]);
});

test("buildTeam: a pick that is gone falls back to the default for that slot and says so; a kit-less species is stood in for", () => {
  const { plan, notes } = buildTeam([{ kind: "fusion", key: "gone", level: 20 }, { kind: "species", key: "999", level: 5 }, { kind: "species", key: "40", level: 5 }], SPECIES, [LAB]);
  assert.deepEqual(plan.members.slice(0, 2).map((m) => m.name), ["Kotemon", "Renamon"]);
  assert.match(notes[0], /no longer in the Lab file/);
  assert.match(notes[1], /not in the game data/);
  assert.match(notes[2], /uses Greymon's moves/);
  assert.equal(plan.profiles.find((p) => p.id === 40).tech_basic, 9);
});

test("labFusionOf: only a complete row is a fusion", () => {
  assert.equal(labFusionOf(null), null);
  assert.equal(labFusionOf({ ...LAB, modelFolder: "" }), null);
  assert.equal(labFusionOf({ ...LAB, moves: [1, 2] }), null);
  assert.equal(labFusionOf({ ...LAB, halves: [1] }), null);
  assert.deepEqual(labFusionOf(LAB), LAB);
  assert.equal("displayName" in labFusionOf({ ...LAB, displayName: undefined }), false);
});

test("mergeSpecies: the disc rows win, extra species are appended", () => {
  const merged = mergeSpecies([sp(1, "A", "x")], [sp(1, "B", "x"), sp(2, "C", "x")]);
  assert.deepEqual(merged.map((r) => r.name), ["A", "C"]);
});

test("clipWords: plain words for the three cases", () => {
  assert.match(clipWords(null), /no model folder/);
  assert.match(clipWords({ own: 0, borrow: 0, built: 0 }), /no moves/);
  assert.match(clipWords({ own: 3, borrow: 1, built: 2 }), /3 of 6 moves use the model's own animation, 1 borrow/);
});

function fakeEnv() {
  const registered = [], folders = [];
  const table = new Map(SPECIES.map((r) => [r.id, r]));
  const env = {
    state: { party: [], partyStats: null, partnerStats: null, charIdx: 0, manifest: { characters: [{ id: "p003pken" }, { id: "p009rena" }, { id: "p010pata" }, { id: "p004kogu" }] } },
    loadData: async () => {},
    species: (id) => table.get(id) ?? null,
    register: (p) => { registered.push(p.id); table.set(p.id, p); },
    registerFolder: (name, folder, body) => folders.push([name, folder, body]),
    hpOf: (p, level) => p.id * 10 + level,
    mpOf: (p, level) => p.id + level,
  };
  return { env, registered, folders };
}

test("applyDevTeam: party, stored blocks (HP on the pick's own row), names, lead character, registrations", async () => {
  const { plan } = buildTeam([{ kind: "species", key: "12", level: 10 }, { kind: "species", key: "56", level: 50 }, { kind: "fusion", key: "lab_x", level: 99 }], SPECIES, [LAB]);
  const { env, registered, folders } = fakeEnv();
  assert.equal(await applyDevTeam(plan, env), 3);
  assert.deepEqual(env.state.party, plan.members.map((m) => m.charId));
  assert.deepEqual(env.state.partyStats.map((b) => b.digimonId), [12, 56, 2000]);
  assert.deepEqual(env.state.partyStats.map((b) => b.level), [10, 50, 99]);
  assert.equal(env.state.partyStats[0].maxHp, 12 * 10 + 10); // Greymon's own row, not the slot character's starter
  assert.equal(env.state.partyStats[2].maxHp, 2000 * 10 + 99); // the fusion's registered profile
  assert.equal(env.state.partnerStats, env.state.partyStats[0]);
  assert.deepEqual(registered, [2000]);
  assert.deepEqual(folders, [["Androknightmon", "m859lab1", "Knightmon"]]);
  assert.equal(env.state.digimonNames[plan.members[0].charId], "Greymon");
  assert.equal(env.state.digimonNames[plan.members[2].charId], "Androknightmon");
  assert.equal(env.state.charIdx, env.state.manifest.characters.findIndex((c) => c.id === plan.members[0].charId));
});

test("applyDevTeam: a missing character or species changes nothing", async () => {
  const { plan } = buildTeam([...DEFAULT_TEAM], SPECIES, []);
  const { env } = fakeEnv();
  env.state.manifest.characters = [];
  assert.equal(await applyDevTeam(plan, env), 0);
  assert.deepEqual(env.state.party, []);
  const second = fakeEnv();
  second.env.species = () => null;
  assert.equal(await applyDevTeam(plan, second.env), 0);
  assert.deepEqual(second.env.state.party, []);
});
