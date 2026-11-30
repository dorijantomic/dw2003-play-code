/** one colour family as the text carries it: "<Piece> / <Part> / <family>: #rrggbb" */
export interface ColourRow { piece: string; part: string; family: string; hex: string; }

/** one variation read from pasted text: the rows with a good colour, and the lines whose colour could not be read */
export interface ParsedVariation { name: string; rows: ColourRow[]; bad: string[]; }

export interface ParsedColourText { variations: ParsedVariation[]; /** lines that are neither a heading, a comment nor a colour line */ ignored: number; }

/** a family the Lab knows: its words and an id of the caller's choice that says where to apply a colour */
export interface KnownFamily { piece: string; part: string; family: string; id: string; }

export interface MatchedColour { id: string; rgb: [number, number, number]; }
/** `unknown` = "Piece / Part / family" of the rows no family has the name of */
export interface MatchResult { matched: MatchedColour[]; unknown: string[]; }

/** what the page gives the import/export buttons (fusion-lab-colour-io.ts): the families now, and the one way to paint a variation and save it */
export interface FusionColourIoHost {
  /** every colour family by its words, with the colour it shows now (#rrggbb) */
  families(): (KnownFamily & { hex: string })[];
  /** the names of the variations already saved for this Digimon (an import never replaces one of them) */
  variationNames(): string[];
  /** put the matched colours on the original colours, save them as a variation named `name` and show it: "saved", "same" (no change from the original), or the plain reason it failed */
  paint(name: string, matched: readonly MatchedColour[]): Promise<string>;
}

export interface ImportReport { saved: string[]; unknown: string[]; bad: string[]; same: string[]; failed: string[]; ignored: number; }
