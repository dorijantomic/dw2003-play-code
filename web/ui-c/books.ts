// web/ui-c/books.js -- look C kit: our own screens, the ones that are not on the disc (T9): the books (OPTIONS, GLOSSARY, the World
// Globe MAP book, the FLY book; web/book-host.js) and the pause QUESTS page (engine/dw3/ui/native/pause-quests.ts). They are all built from
// the same disc pieces (web/ui-kit.js: header bar cmfont 24, the list window cmfont 36 or a panel of the pause list's tiles, the footer
// band ststat 32), so one composer serves them all. The reader (read-book.ts) hands the M-9 model and the claimed anchors; kit-book.ts
// lays them out with the kit parts. Pure: the claimed parts + text runs of a scope in, descriptors (native units) out.
import { readBook, isDimRun } from "./read-book.js";
import { renderBook, BOOK } from "./kit-book.js";
import type { BookOpts, UiPart, UiScreenContext } from "./types.js";

export { BOOK };
export { isDimRun } from "./read-book.js";

const DIM = "var(--c-dim-label)";

/**
 * A book screen or the QUESTS page. cfg = { rows (false = no list rows, the World Globe MAP book), word (the big faint word on the backdrop),
 * dimClut (true = the runs come from web/uifont.js drawText, where clut 7 is the dim face) }.
 */
export function composeBook(context: UiScreenContext, cfg: BookOpts = {}): UiPart[] {
    // the runs come from uifont drawText; clut 7 is the dim face (the boundary of the story: keep the old colour row)
    if (cfg.dimClut) for (const r of context.runs) if (isDimRun(r) && !r.face) r.face = DIM;
    return renderBook(context, readBook(context, cfg), cfg);
}

/** The pause QUESTS page: the diamond backdrop with the faint word, the header bar, the quest list, the description band. */
export const composeQuests = (c: UiScreenContext): UiPart[] => composeBook(c, { word: "QUESTS" });
