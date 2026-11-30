/** Types of the Dev Toolset's "Your team" panel (web/devtools-team.ts). */
import type { DigimonRecord } from "./battle.js";

/** One team slot as the panel remembers it: a species (key = its id) or a saved Fusion Lab fusion (key = the boss id). */
export interface TeamPick {
  kind: "species" | "fusion";
  key: string;
  level: number;
}

export type TeamGroup = "partner" | "evolved" | "enemy" | "fusion";

/** One row of the searchable list. */
export interface TeamOption {
  key: string;
  kind: "species" | "fusion";
  group: TeamGroup;
  /** the text the list shows and the search matches */
  label: string;
  /** the Digimon's own name */
  name: string;
}

/** A Fusion Lab fusion as web/assets/data/fusion_lab_bosses.json carries it (the fields the team needs). */
export interface LabFusion {
  id: string;
  displayName?: string;
  /** the torso species: the profile the fusion's numbers are taken from */
  body: string;
  halves: string[];
  /** the built model folder in web/assets/battle/models */
  modelFolder: string;
  /** [attack, move_1, move_2] technique ids */
  moves: number[];
}

/** One slot of a plan: the roster character that holds it, the form it fights as, and its level. */
export interface DevTeamMember {
  charId: string;
  digimonId: number;
  level: number;
  /** what the plate and the battle lines call it (the game keeps a partner's own name through evolutions; the panel names the pick) */
  name: string;
}

/** What window.__dev.setTeam applies: the three slots, profiles to register for the session, and name -> model folder pairs. */
export interface DevTeamPlan {
  members: DevTeamMember[];
  profiles: DigimonRecord[];
  /** [Digimon name, model folder, body species it is staged like] */
  folders: [string, string, string][];
}
