// web/ui-c/fullpages.js -- look C kit: the full-screen pages (T7, design C7). Pure: the draw-call parts (claims.js) and the text runs of a
// scope in, part descriptors in native units out. The readers (read-page.ts) turn the frame into a model; the kit renders (kit-name.ts,
// kit-fullpage.ts) place it. The exported composer names are the owners' imports and do not change.
//   composeNameEntry   partner chooser + keyboard (also the deck folder rename): C7 title plate, portrait frame, name slots, key grid,
//                      DEL / SPC / arrows / OK buttons (their words stay the game's pixels), the focus = the game's cursor clips
//   composeMemcard     SAVE / LOAD and their confirm pages: panel, title tab, divider rules, slot box rows (KP-9), slot info line art
//   composeNet         the Digimon Online registration message window
//   composeMapPage     the pause MAP page's place-name window (the map stays the game's picture)
//   composeEnd         the END card (a logo picture: nothing of its own)
import { N, ID, stripes, typeWord, FAMILY_C } from "./base.js";
import { renderHint } from "./pages.js";
import { NAME_GEOM, readNameEntry, readMemcard, readNet, readMapPage, readLanguage, readEnd } from "./read-page.js";
import { renderNameEntry } from "./kit-name.js";
import { renderTitle, renderSteps, renderMemcard, renderNet, renderMapPage, renderLanguage, renderEnd } from "./kit-fullpage.js";
import { NAME_WORD_AT } from "./kit.js";
import type { UiPart, UiRun, UiScreenContext } from "./types.js";

// the reader helpers stay reachable from fullpages.js for the existing page test
export { runSegments, keyCells, slotRects, lineArt } from "./read-page.js";

/** The C7 sizes in native units (the reader's NAME_GEOM table): title plate 63 dp tall, title text 36 dp in; portrait frame 108 x 105;
 *  slot 45 x 51; key 38 x 50 inset 2 dp; key pitch 14 x 18 (the game's grid); button 2 native narrower than its clip, 17 tall; keyboard
 *  window 783 x 411. The faint NAME word is the kit's watermark constant (kit.ts NAME_WORD_AT), not a C7 member. */
export const C7 = NAME_GEOM;

/** The claimed clips of one part name, in draw order. */
const of = (parts: UiScreenContext["parts"], n: string) => parts.filter((p) => p.part === n);

/**
 * Name entry (C7) and the partner chooser before it. `cfg.word` = the big faint word (NAME). The reader (read-page.ts) turns the frame
 * into the model; the kit render (kit-name.ts) places it. The game's cursor clips say the focus: the key cursor (39) its key, the slot
 * cursor (40) its slot, a button drawn twice = the cursor's button, the chooser frame (32) its row.
 */
export function composeNameEntry({ parts, runs }: UiScreenContext, cfg: { word?: string | null; } = {}): UiPart[] {
    const out: UiPart[] = [], used = new Set<UiRun>();
    const back = of(parts, "backdrop")[0];
    if (back) {
        out.push(stripes(back.x, "backdrop.stripes", { light: FAMILY_C.stripe, dark: FAMILY_C.stripeDark }));
        out.push(typeWord("backdrop.type", cfg.word ?? "NAME", { x: NAME_WORD_AT.x, y: NAME_WORD_AT.y, w: N(C7.wordDp), h: 200 }, ID, C7.wordDp, FAMILY_C.word, true));
    }
    // the wizard's step digits first: they sit inside the title plate's rect and must not become its title text
    const chips = of(parts, "wizSteps").flatMap((p, i) => renderSteps(p, i, parts, runs, used, out, C7));
    of(parts, "nameHdr").forEach((p, i) => renderTitle(p, i, runs, used, out, C7.hdrH, C7.hdrTextIn, C7.hdrDp, C7.hdrLineDp));
    out.push(...chips);
    // the chooser's Back hint before the name parts, as the game draws it
    of(parts, "hint").forEach((p, i) => renderHint(p, `n${i}`, runs, used, out));
    const model = readNameEntry({ parts, runs }, used);
    model.usedRuns.forEach((r) => used.add(r));
    renderNameEntry(model, runs, used, out);
    return out;
}

/** SAVE / LOAD (and their confirm pages): the reader hands the memory-card model, the kit render places the KP-9 rows. */
export const composeMemcard = (c: UiScreenContext): UiPart[] => renderMemcard(c, readMemcard(c));

/** The Digimon Online message window and the wizard's other pages: the reader hands the model, the kit render places it. */
export const composeNet = (c: UiScreenContext): UiPart[] => renderNet(c, readNet(c));

/** The registration wizard (one session, scope "ui-pack"): the message window, then the name keyboard, then the pack list and the confirm. */
export function composeWizard(c: UiScreenContext): UiPart[] {
    if (c.parts.some((p) => p.part === "keyboard")) return composeNameEntry(c, { word: null });
    return composeNet(c);
}

/** The pause MAP page: the reader hands the place window, the kit render places it. The map is the game's picture. */
export const composeMapPage = (c: UiScreenContext): UiPart[] => renderMapPage(c, readMapPage(c));

/** The language page: the reader hands the frames, the kit render places them. The flags and words stay the game's pictures. */
export const composeLanguage = (c: UiScreenContext): UiPart[] => renderLanguage(c, readLanguage(c));

/** The END card: its only clip is the END logo, a picture (kept in its own pixels by the scope). */
export const composeEnd = (c: UiScreenContext): UiPart[] => renderEnd(c, readEnd(c));
