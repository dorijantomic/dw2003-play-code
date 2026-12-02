// web/ui-c/screens.js -- look C kit: which composer each screen uses. One entry per screen family; the owner file passes it to the scope.
import { composeGeneric } from "./generic.js";
import { composePauseHome } from "./home.js";
import { composePausePage, composeListPage, cyclePulse } from "./pages.js";
import { renderWindowPage, composeCapsule } from "./kit-window-page.js";
import { composeSheetKit, composeOpenStatusSheet, composeReport as composeReportParts } from "./sheets.js";
import { readSheet } from "./read-sheet.js";
import { SHEET_WORD_AT } from "./kit.js";
import { isPauseHome, isSidebarPage, hasClip, CMFONT_DIR, STSTAT_DIR, STATUS_CLIPS } from "./claims.js";
import { composeNameEntry, composeMemcard, composeNet, composeWizard, composeMapPage, composeEnd, composeLanguage } from "./fullpages.js";
import { composeBook, composeQuests } from "./books.js";
import type { BookOpts, UiDrawCall, UiPart, UiPauseScreen, UiReportCfg, UiReportContext, UiScreenContext } from './types.js';
interface ReportComposeCfg {
  view?: string;
}

type ScreenContext = UiScreenContext;



export const composeProbe = (c: ScreenContext): UiPart[] => composeGeneric(c, {});

/** C4: the big faint STATUS word (its position is the kit's watermark constant, kit.ts SHEET_WORD_AT). */
export const STATUS_WORD = Object.freeze({ word: "STATUS", sizeDp: 130 });

/**
 * The status sheet family (status, See Digivolve, See Equipment, the equipment item grid). The cmfont money plate (26) drawn high on the
 * page is the EXP plate here (the money plate sits at the bottom of the other sidebar pages).
 */
export function composeStatusPage({ parts, runs, stage }: ScreenContext) {
    const sheet = parts.map((p) => (p.part === "money" && p.y < 120 ? { ...p, part: "expPlate" } : p));
    const read = readSheet({ parts: sheet, runs }), used = new Set(read.usedRuns);
    const open = composeOpenStatusSheet({ parts: sheet, runs, stage }, read);
    if (open) return open;
    const out = composePausePage({ parts: sheet, runs, stage }, {
        used, word: STATUS_WORD.word, wordAt: SHEET_WORD_AT, wordDp: STATUS_WORD.sizeDp, wall: false,
    });
    // the sheets are drawn right after the backdrop (as the old hook did), never over the faint word
    const backdrop = (p: UiPart) => p.kind === "stripes" || p.kind === "wash" || p.kind === "wall" || p.kind === "type";
    let at = 0;
    while (at < out.length && backdrop(out[at]!)) at++;
    out.splice(at, 0, ...composeSheetKit(read));
    return out;
}

/**
 * The pause screen that is up: { id, compose } or null (a page not finished yet stays pixel). Decided from the frame's own draw calls
 * only: `entry` (the page the menu was opened on) is not a test, so backing out of any page to the home keeps look C.
 */
export function pickPauseScreen(calls: readonly UiDrawCall[], _entry: string | null): UiPauseScreen | null {
    if (isPauseHome(calls)) return { id: "home", compose: composePauseHome };
    // the ITEMS bag: the full-width list window (ststat 46), no party cards
    if (hasClip(calls, STSTAT_DIR, 46)) return { id: "bag", compose: (c: ScreenContext) => composeListPage(c, { word: "ITEMS", caption: "BAG" }) };
    // the MAP page: its place-name window (ststat 59) over the game's map picture
    if (hasClip(calls, STSTAT_DIR, 59)) return { id: "map", compose: composeMapPage };
    if (isSidebarPage(calls)) {
        if (STATUS_CLIPS.some((id) => hasClip(calls, STSTAT_DIR, id))) return { id: "status", compose: composeStatusPage };
        const word = hasClip(calls, CMFONT_DIR, 28) || hasClip(calls, CMFONT_DIR, 27) || hasClip(calls, CMFONT_DIR, 25) ? "ITEMS" : "PARTY";
        return { id: "sidebar", compose: (c: ScreenContext): UiPart[] => composePausePage(c, { word }) };
    }
    // the QUESTS page (our own, engine/dw3/ui/native/pause-quests.ts): the list window (cmfont 36) and the description band (ststat 32)
    if (hasClip(calls, CMFONT_DIR, 36) || (hasClip(calls, STSTAT_DIR, 32) && hasClip(calls, CMFONT_DIR, 24))) return { id: "quests", compose: composeQuests };
    return null;
}

export const composeWindow = (c: ScreenContext) => renderWindowPage(c, {});
/** The help counter: its cmfont 69 window carries the topic text (no cursor) = the C message band (T6). */
export const composeHelp = (c: ScreenContext) => renderWindowPage(c, { messageWindow: true });
/** The fight report (STFRPT): sheets.js, the highlight in the game's colour cycle. */
export const composeReport = (c: UiReportContext, cfg: UiReportCfg = {}): UiPart[] => composeReportParts(c, { pulse: cyclePulse, ...cfg });
export { composeCapsule };

// ------------------------------------------------------------------------------------------------ full-screen pages (T7, fullpages.js)
/** Name entry: the partner chooser and the keyboard (NAME word). */
export const composeName = (c: ScreenContext): UiPart[] => composeNameEntry(c, { word: "NAME" });
/** The deck screens: the folder rename is the name keyboard (a keyboard part), every other deck page the window page. */
export const composeDeck = (c: ScreenContext): UiPart[] => (c.parts.some((p: { part: string; }) => p.part === "keyboard") ? composeNameEntry(c, { word: "NAME" }) : composeWindow(c));
/** The language page: its frames and backdrop claimed (claims.js cntselwn), the flags and words the game's pictures. */
export { composeMemcard, composeNet, composeWizard, composeMapPage, composeEnd, composeLanguage };

// ------------------------------------------------------------------------------------------------ our own screens (T9, books.js)
/** A book (web/book-host.js): `look` = the book's own cfg ({ rows: false } for the map book); the runs are uifont drawText (clut 7 = dim). */
export const composeBookScreen = (look: BookOpts = {}) => (c: ScreenContext): UiPart[] => composeBook(c, { dimClut: true, ...look });
/** The Digivolve Demo setup page (web/menu.js, the one page that still draws through the old menu module): the sidebar page family. */
export const composeDemo = (c: ScreenContext): UiPart[] => composePausePage(c, {});
export { composeQuests };
