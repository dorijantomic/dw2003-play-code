// Fusion Lab: body-type groups for picking Digimon (Humanoid, Beast, Dragon, ...). Pure grouping logic, no page code.
// The facts per Digimon (species type, species tags, body plan, wing count) come from the helper (/api/bodyfacts); a Digimon can be in several groups,
// and one with no facts (a fusion, an unlisted model) is in "Other".

/** what is known about one Digimon's body (a row of the anatomy list) */
export interface BodyFacts {
  speciesType: string;
  speciesTags: readonly string[];
  bodyPlan: string;
  wings: number;
}

export type BodyGroupId = "humanoid" | "beast" | "dragon" | "dinosaur" | "winged" | "insect" | "machine" | "sea" | "plant" | "slime" | "other";
export interface BodyGroup { id: BodyGroupId; label: string; }

/** the buttons, in order; "Other" is last and holds what no other group takes */
export const BODY_GROUPS: readonly BodyGroup[] = [
  { id: "humanoid", label: "Humanoid" }, { id: "beast", label: "Beast" }, { id: "dragon", label: "Dragon" }, { id: "dinosaur", label: "Dinosaur" },
  { id: "winged", label: "Bird / winged" }, { id: "insect", label: "Insect" }, { id: "machine", label: "Machine" }, { id: "sea", label: "Sea" },
  { id: "plant", label: "Plant" }, { id: "slime", label: "Slime / blob" }, { id: "other", label: "Other" },
];

/** the filter value of "no filter" */
export type BodyFilterId = BodyGroupId | "all";

const tagIn = (facts: BodyFacts, ...names: string[]): boolean => facts.speciesTags.some((t) => names.includes(t));
const tagHas = (facts: BodyFacts, part: string): boolean => facts.speciesTags.some((t) => t.includes(part));

/** the groups of one Digimon, by its look: a type, a tag or a body plan puts it in a group (several are possible); none = "other" */
export function bodyGroupsOf(facts: BodyFacts | null | undefined): BodyGroupId[] {
  if (!facts) return ["other"];
  const type = facts.speciesType, plan = facts.bodyPlan, out: BodyGroupId[] = [];
  if (type === "humanoid" || plan === "humanoid-torso-only" || tagHas(facts, "humanoid")) out.push("humanoid");
  if (type === "beast" || plan === "quadruped" || plan === "winged-quadruped" || tagIn(facts, "beast", "mole", "mammal", "mammoth", "lion", "rabbit", "bat")) out.push("beast");
  if (type === "dragon" || tagHas(facts, "dragon") || tagIn(facts, "dramon")) out.push("dragon");
  if (type === "dinosaur" || tagIn(facts, "dinosaur", "plesiosaur")) out.push("dinosaur");
  if (type === "bird" || facts.wings > 0 || tagIn(facts, "bird", "winged", "cockatrice")) out.push("winged");
  if (type === "insect" || plan === "insectoid" || tagIn(facts, "moth", "wasp", "spider", "stag-beetle", "larva", "worm")) out.push("insect");
  if (type === "machine" || type === "cyborg" || tagIn(facts, "machine", "cyborg", "metal-empire", "chrome-digizoid", "android", "tank", "war-machine")) out.push("machine");
  if (type === "aquatic" || plan === "aquatic-swimmer" || tagIn(facts, "aquatic", "crustacean", "squid", "octopus", "whale", "dolphin", "shark", "deep-sea")) out.push("sea");
  if (type === "plant" || tagIn(facts, "tree", "flower", "carnivorous-plant", "insectivorous")) out.push("plant");
  if (type === "mollusk-slime" || plan === "blob" || tagIn(facts, "slime", "slug")) out.push("slime");
  return out.length ? out : ["other"];
}

/** the groups of every Digimon id (a model folder); two rows for one folder add up */
export type BodyIndex = ReadonlyMap<string, readonly BodyGroupId[]>;

export function buildBodyIndex(rows: Readonly<Record<string, BodyFacts>>): BodyIndex {
  const out = new Map<string, readonly BodyGroupId[]>();
  for (const [id, facts] of Object.entries(rows)) out.set(id, bodyGroupsOf(facts));
  return out;
}

/** the groups of one id; an id with no facts is "other" */
export function groupsOfId(index: BodyIndex, id: string): readonly BodyGroupId[] { return index.get(id) ?? ["other"]; }

/** true when `id` is shown under `filter` ("all" shows everything) */
export function inBodyGroup(index: BodyIndex, id: string, filter: BodyFilterId): boolean {
  return filter === "all" || groupsOfId(index, id).includes(filter);
}

/** how many of the ids are in each group (a Digimon in two groups counts in both) */
export function countBodyGroups(index: BodyIndex, ids: readonly string[]): Record<BodyFilterId, number> {
  const out: Record<BodyFilterId, number> = { all: ids.length, humanoid: 0, beast: 0, dragon: 0, dinosaur: 0, winged: 0, insect: 0, machine: 0, sea: 0, plant: 0, slime: 0, other: 0 };
  for (const id of ids) for (const g of groupsOfId(index, id)) out[g] += 1;
  return out;
}
