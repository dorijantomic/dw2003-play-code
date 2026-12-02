// web/ui-c/read-page.ts -- look C reader for M-8 (the full-page model), name entry first. Claims and runs in, plain data out: no
// placement, no DOM. The strings are the game's own runs (title, partner names, slot letters, key glyphs); the focus is the game's
// own cursor clips (the slot cursor on its letter, the key cursor on its key, a button drawn twice).
import { isCursorToken } from "./icons.js";
import { runIn, takeIn } from "./read-window.js";
import type { UiClaimedPart, UiMatrix, UiRect, UiRun, UiScreenContext } from "./types.js";

/** The C7 sizes in native units (the kit's watermark word is kit.ts's NAME_WORD_AT; C7 has no wordAt). */
export const NAME_GEOM = Object.freeze({
    hdrH: 63 / 3, hdrTextIn: 36 / 3, hdrDp: 30, hdrLineDp: 44,
    portraitW: 108 / 3, portraitH: 105 / 3, slotW: 45 / 3, slotH: 51 / 3,
    keyIn: 2 / 3, keyW: 38 / 3, keyH: 50 / 3, pitchX: 14, pitchY: 18, gridW: 72,
    btnH: 17, kbW: 783 / 3, kbH: 411 / 3, wordDp: 150,
});

/**
 * A run cut into its pieces at gaps of two or more spaces, each with its own pen x (from the run's glyph positions): "[cross] button: Save
 * [triangle] button: Back" is two pieces, each drawn at the game's own x.
 */
export function runSegments(r: UiRun) {
    const g = r.glyphs ?? [];
    if (!g.length) return [{ text: String(r.text ?? "").trim(), x: r.x }].filter((s) => s.text);
    const segs: { text: string; x: number; pend: string; }[] = [];
    let cur: { text: string; x: number; pend: string; } | null = null, spaces = 0;
    for (const gl of g) {
        if (gl.ch === " ") { spaces++; if (cur) cur.pend += " "; continue; }
        if (!cur || spaces >= 2) { cur = { text: "", x: gl.x, pend: "" }; segs.push(cur); }
        else cur.text += cur.pend;
        cur.pend = ""; cur.text += gl.ch; spaces = 0;
    }
    return segs.map(({ text, x }) => ({ text, x }));
}

/** Glyph positions of a run (pen x per character), or an even 7 px guess when the run carries none. */
const glyphsOf = (r: UiRun) => (r.glyphs?.length ? r.glyphs : [...String(r.text)].map((ch, k) => ({ ch, x: r.x + 7 * k })));

/** The keyboard's grid cells from the clip's own sheet layers: each 72-wide block of 18-tall rows = 5 columns x (h / 18) rows. */
export function keyCells(p: UiClaimedPart) {
    const cells: { nx: number; ny: number; rect: UiRect; }[] = [];
    const blocks = (p.layers ?? []).filter((l) => l.w === NAME_GEOM.gridW && l.h >= NAME_GEOM.pitchY && l.h % NAME_GEOM.pitchY === 0).sort((a, b) => a.x - b.x || a.y - b.y);
    for (const b of blocks) for (let r = 0; r < b.h / NAME_GEOM.pitchY; r++) for (let c = 0; c < 5; c++) {
        const nx = p.x + b.x + c * NAME_GEOM.pitchX, ny = p.y + b.y + r * NAME_GEOM.pitchY;
        cells.push({ nx, ny, rect: { x: nx + NAME_GEOM.keyIn, y: ny + NAME_GEOM.keyIn, w: NAME_GEOM.keyW, h: NAME_GEOM.keyH } });
    }
    return cells;
}

/** The name slots from the clip's sheet layers (one 20 x 20 piece per letter), left to right. */
export const slotRects = (p: UiClaimedPart): { nx: number; ny: number; rect: UiRect }[] => (p.layers ?? []).filter((l) => l.w <= 24 && l.h <= 24).sort((a, b) => a.x - b.x)
    .map((l) => ({ nx: p.x + l.x, ny: p.y + l.y, rect: { x: p.x + l.x, y: p.y + l.y, w: NAME_GEOM.slotW, h: NAME_GEOM.slotH } }));

/** The glyph the key shows (the game's katakana middle dot is the dot key). */
const keyGlyph = (ch: string) => (ch === "・" ? "·" : ch);

/** The thin pieces of a clip's line art (dividers, outlines: one side 8 native or less), merged along a row; the other pieces = boxes. */
export function lineArt(p: UiClaimedPart, skipSizes: readonly (readonly [number, number])[] = []) {
    const L = (p.layers ?? []).filter((l) => !skipSizes.some(([w, h]) => l.w === w && l.h === h));
    const thin = L.filter((l) => Math.min(l.w, l.h) <= 8 && Math.max(l.w, l.h) >= 12);
    const boxes = L.filter((l) => Math.min(l.w, l.h) > 8 && Math.min(l.w, l.h) < 30);
    const rows: UiRect[] = [];
    for (const l of thin.filter((t) => t.w > t.h).sort((a, b) => a.y - b.y || a.x - b.x)) {
        const q = rows.find((r) => r.y === l.y && r.h === l.h && l.x <= r.x + r.w + 1 && l.x + l.w >= r.x - 1);
        if (q) { const x1 = Math.max(q.x + q.w, l.x + l.w); q.x = Math.min(q.x, l.x); q.w = x1 - q.x; } else rows.push({ ...l });
    }
    const cols = thin.filter((t) => t.w <= t.h).map((l) => ({ ...l }));
    return { rows, cols, boxes };
}

/** One partner-chooser row: its claimed clip, native box, game name run(s) and whether the game's cursor frame is on it. */
export interface NameChooserRead {
    part: UiClaimedPart;
    index: number;
    rect: UiRect;
    runs: UiRun[];
    name: string | null;
    focus: boolean;
}

/** One name slot: its letter, its native rect and whether the game's slot cursor is on it. */
export interface NameSlotRead {
    part: UiClaimedPart;
    partIndex: number;
    index: number;
    rect: UiRect;
    nx: number;
    ny: number;
    letter: string;
    focus: boolean;
}

/** One keyboard window of the page. */
export interface NameKeyboardRead {
    part: UiClaimedPart;
    index: number;
}

/** One key of the keyboard: its glyph, its native rect and whether the game's key cursor is on it. */
export interface NameKeyRead {
    part: UiClaimedPart;
    partIndex: number;
    index: number;
    rect: UiRect;
    nx: number;
    ny: number;
    glyph: string;
    focus: boolean;
}

/** One DEL / SPC / arrow / OK button: the game draws the cursor's button twice (two palette rows) = focus. */
export interface NameButtonRead {
    part: UiClaimedPart;
    rect: UiRect;
    focus: boolean;
}

/** The M-8 name-entry model plus the claimed parts the kit render places from (no design px, no game state). */
export interface NameEntryRead {
    backdrop: UiClaimedPart | null;
    steps: UiClaimedPart[];
    titles: UiClaimedPart[];
    hints: UiClaimedPart[];
    portraits: UiClaimedPart[];
    chooser: NameChooserRead[];
    slots: NameSlotRead[];
    keyboards: NameKeyboardRead[];
    keys: NameKeyRead[];
    buttons: NameButtonRead[];
    /** every run an earlier part or this reader took (the rest is the page's remaining text) */
    usedRuns: UiRun[];
}

const relOf = (p: UiClaimedPart): UiMatrix => p.rel;

/**
 * Read the M-8 name-entry page: the chooser rows, the three (or more) name slots with their letters by glyph x, the keyboard cells with
 * their glyphs, the buttons (the cursor's one drawn twice) and the claimed anchors. `already` = the runs an earlier part took (the
 * wizard's steps, the title, the hint). Pure; missing claims give empty lists and it never throws.
 */
export function readNameEntry({ parts, runs }: UiScreenContext, already?: ReadonlySet<UiRun>): NameEntryRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const used = new Set<UiRun>(already ?? []);

    const chooser: NameChooserRead[] = [];
    const pickCursor = of("pickCursor")[0];
    of("pickRow").forEach((p, index) => {
        const rect = { x: p.x - 4, y: p.y - 4, w: 160, h: 40 };
        const focus = !!pickCursor && Math.abs(pickCursor.y - rect.y) < 3 && Math.abs(pickCursor.x - rect.x) < 3;
        const rowRuns = takeIn(runs, rect, used);
        chooser.push({ part: p, index, rect, runs: rowRuns, name: rowRuns[0]?.text ?? null, focus });
    });

    const slotCursor = of("slotCursor")[0];
    const slots: NameSlotRead[] = [];
    of("nameSlots").forEach((p, partIndex) => {
        const rects = slotRects(p);
        const mine = runs.filter((r) => !used.has(r) && Math.abs(r.y - p.y) <= 3 && r.x >= p.x - 2 && r.x < p.x + p.w);
        mine.forEach((r) => used.add(r));
        const letters = rects.map(() => "");
        for (const r of mine) for (const g of glyphsOf(r)) {
            if (!g.ch.trim()) continue;
            let best = -1, bd = 10;
            rects.forEach((s, k) => { const d = Math.abs(s.nx - g.x); if (d < bd) { bd = d; best = k; } });
            if (best >= 0) letters[best] = (letters[best] ?? "") + g.ch;
        }
        rects.forEach((s, index) => slots.push({
            part: p, partIndex, index, rect: s.rect, nx: s.nx, ny: s.ny, letter: letters[index] ?? "",
            focus: !!slotCursor && Math.abs(slotCursor.x - s.nx) < 3 && Math.abs(slotCursor.y - s.ny) < 3,
        }));
    });

    const keyCursor = of("keyCursor")[0];
    const keyboards: NameKeyboardRead[] = [], keys: NameKeyRead[] = [];
    of("keyboard").forEach((p, partIndex) => {
        keyboards.push({ part: p, index: partIndex });
        const cells = keyCells(p), chars = cells.map(() => "");
        for (const r of runs) {
            if (used.has(r) || isCursorToken(r.text) || /^\[[a-z-]+\]$/.test(r.text)) continue;
            let hit = false;
            for (const g of glyphsOf(r)) {
                const k = cells.findIndex((c) => Math.abs(c.nx - g.x) <= 6 && Math.abs(c.ny - (r.y - 1)) <= 3);
                if (k >= 0 && g.ch.trim()) { chars[k] = keyGlyph(g.ch); hit = true; }
            }
            if (hit) used.add(r);
        }
        cells.forEach((c, index) => keys.push({
            part: p, partIndex, index, rect: c.rect, nx: c.nx, ny: c.ny, glyph: chars[index] ?? "",
            focus: !!keyCursor && Math.abs(keyCursor.x - c.nx) < 3 && Math.abs(keyCursor.y - c.ny) < 3,
        }));
    });

    const seen = new Map<string, { part: UiClaimedPart; n: number; }>();
    for (const p of of("keyButton")) {
        const k = `${p.base ?? p.id}@${p.x},${p.y}`;
        const prev = seen.get(k);
        seen.set(k, { part: p, n: (prev?.n ?? 0) + 1 });
    }
    const buttons: NameButtonRead[] = [...seen.values()].map(({ part, n }) => ({
        part, rect: { x: part.x + (part.bx ?? 0), y: part.y + (part.by ?? 0), w: Math.max(4, (part.w ?? 0) - 2), h: NAME_GEOM.btnH }, focus: n > 1,
    }));

    return {
        backdrop: of("backdrop")[0] ?? null, steps: of("wizSteps"), titles: of("nameHdr"), hints: of("hint"), portraits: of("portraitFrame"),
        chooser, slots, keyboards, keys, buttons, usedRuns: [...used],
    };
}

export { relOf };

// ------------------------------------------------------------------------------------------------ memory card, wizard, net, map, language, END
/** The panel body: the union of the clip's tall pieces (its frame columns), relative to the draw position. */
export function panelFrame(p: UiClaimedPart): UiRect {
    const tall = (p.layers ?? []).filter((l) => l.h >= 100);
    if (!tall.length) return { x: p.bx ?? 0, y: p.by ?? 0, w: p.w ?? 0, h: p.h ?? 0 };
    const x0 = Math.min(...tall.map((l) => l.x)), y0 = Math.min(...tall.map((l) => l.y));
    return { x: x0, y: y0, w: Math.max(...tall.map((l) => l.x + l.w)) - x0, h: Math.max(...tall.map((l) => l.y + l.h)) - y0 };
}

/** The native rect of a claimed clip (draw position + the clip's own bounds), before its matrix. */
export const nativeRect = (p: UiClaimedPart): UiRect => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });

/** One slot / row of a full page: its claimed clip, rect, the game's label run, whether the game's cursor is on it and its runs. */
export interface PageSlotRead {
    part: UiClaimedPart;
    index: number;
    rect: UiRect;
    label: string;
    focus: boolean;
    runs: UiRun[];
}

/** The memory card model (M-8): the claimed panel / pipe / info clips, the slot rows (one focus) and the title run. */
export interface MemcardRead {
    backdrop: UiClaimedPart | null;
    pipes: UiClaimedPart[];
    panels: UiClaimedPart[];
    slots: PageSlotRead[];
    info: UiClaimedPart[];
    title: string | null;
    /** every run no slot or title took (the prompt lines, the unit words): no game text is dropped */
    rest: UiRun[];
}

/**
 * Read the memory card (SAVE / LOAD): the panel / pipe / info clips, the title run in the first panel's top strip (right half) and the
 * slot rows. A slot is focused when the game's own cursor glyph is inside its box; its label is the plain run on that row. Pure; empty
 * lists on no claims and it never throws.
 */
export function readMemcard({ parts, runs }: UiScreenContext): MemcardRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const panels = of("mcPanel"), pipes = of("mcPipe"), info = of("mcInfo");
    const used = new Set<UiRun>();
    let title: string | null = null;
    const panel = panels[0];
    if (panel) {
        const b = panelFrame(panel), body = { x: panel.x + b.x, y: panel.y + b.y, w: b.w, h: b.h };
        const run = runs.find((m) => !used.has(m) && m.y < body.y + 16 && m.x > body.x + body.w / 2);
        if (run) { used.add(run); title = run.text; }
    }
    const slots: PageSlotRead[] = [];
    of("mcSlots").forEach((p, index) => {
        const rect = nativeRect(p);
        const mine = runs.filter((r) => runIn(r, rect));
        mine.forEach((r) => used.add(r));
        const labelRun = mine.filter((r) => !isCursorToken(r.text) && r.right == null).sort((a, b) => a.y - b.y || a.x - b.x)[0] ?? null;
        slots.push({ part: p, index, rect, label: labelRun?.text ?? "", focus: mine.some((r) => isCursorToken(r.text)), runs: mine });
    });
    return { backdrop: of("backdrop")[0] ?? null, pipes, panels, slots, info, title, rest: runs.filter((r) => !used.has(r)) };
}

/** The pause MAP page model (M-8): the place-name window and its name run. */
export interface MapPageRead {
    name: UiClaimedPart | null;
    placeName: string | null;
    rest: UiRun[];
}

/** Read the pause MAP page's place-name window: its clip and the first run inside it. Pure; nulls on no claims. */
export function readMapPage({ parts, runs }: UiScreenContext): MapPageRead {
    const name = parts.find((p) => p.part === "mapName") ?? null;
    if (!name) return { name: null, placeName: null, rest: [...runs] };
    const rect = nativeRect(name);
    const mine = runs.filter((r) => runIn(r, rect));
    return { name, placeName: mine[0]?.text ?? null, rest: runs.filter((r) => !mine.includes(r)) };
}

/** The language page model (M-8): the header band, the column, the logo band and the cursor rows (focus is a claimed clip). */
export interface LanguageRead {
    backdrop: UiClaimedPart | null;
    header: UiClaimedPart[];
    column: UiClaimedPart[];
    logo: UiClaimedPart[];
    cursor: UiClaimedPart[];
    rest: UiRun[];
}

/** Read the language page: the four claimed frame families and every text run (the flags and words stay the game's pictures). */
export function readLanguage({ parts, runs }: UiScreenContext): LanguageRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    return { backdrop: of("backdrop")[0] ?? null, header: of("langHeader"), column: of("langColumn"), logo: of("langBand"), cursor: of("langCursor"), rest: [...runs] };
}

/** The registration / net model (M-8): the step clips, the pack window, the confirm boxes, the net windows and their message runs. */
export interface NetPageRead {
    backdrop: UiClaimedPart | null;
    steps: UiClaimedPart[];
    titles: UiClaimedPart[];
    packWin: UiClaimedPart[];
    packSel: UiClaimedPart | null;
    confirms: UiClaimedPart[];
    windows: UiClaimedPart[];
    /** the step the header shows (1..3), from the step clip's own id (12 / 13 / 14), null when no step clip is drawn */
    step: number | null;
    title: string | null;
    messages: UiRun[];
    rest: UiRun[];
}

/** The titles of the wizard / net pages: the first run of the name header, or the top strip's plain run when the step clip carries it. */
const stepTitle = (parts: UiClaimedPart[], runs: UiRun[]): string | null => {
    const hdr = parts.find((p) => p.part === "nameHdr");
    if (hdr) return runs.find((r) => runIn(r, nativeRect(hdr)) && !isCursorToken(r.text))?.text ?? null;
    return runs.filter((r) => r.y >= 18 && r.y <= 42 && !/^[0-9]$/.test(r.text) && !isCursorToken(r.text)).sort((a, b) => a.x - b.x)[0]?.text ?? null;
};

/**
 * Read the registration wizard / Digimon Online page: the step clips, the pack list, the confirm boxes, the net window and its message
 * runs. Pure; empty lists on no claims and it never throws.
 */
export function readNet({ parts, runs }: UiScreenContext): NetPageRead {
    const of = (name: string) => parts.filter((p) => p.part === name);
    const steps = of("wizSteps"), first = steps[0];
    const windows = of("netWin");
    const messages: UiRun[] = [];
    const used = new Set<UiRun>();
    for (const p of windows) {
        const rect = nativeRect(p);
        for (const r of runs) if (!used.has(r) && runIn(r, rect)) { used.add(r); messages.push(r); }
    }
    const step = first ? (first.base ?? Number(first.id)) - 11 : null;
    return {
        backdrop: of("backdrop")[0] ?? null, steps, titles: of("nameHdr"), packWin: of("packWin"), packSel: of("packSel")[0] ?? null,
        confirms: [...of("cfPortrait"), ...of("cfName"), ...of("cfPack")], windows, step, title: stepTitle(parts, runs), messages,
        rest: runs.filter((r) => !used.has(r)),
    };
}

/** The END card model (M-8): the logo stays a picture, so its text runs are the whole model. */
export interface EndRead {
    rest: UiRun[];
}

/** Read the END card: its text runs (the logo picture is kept by the scope). */
export const readEnd = ({ runs }: UiScreenContext): EndRead => ({ rest: [...runs] });

/** Every full-page model the reader can return. */
export type FullPageRead = MemcardRead | MapPageRead | LanguageRead | NetPageRead | EndRead;

/** Read whichever full page the claimed clips name (memory card, language, pause map, wizard / net, else the END card). */
export function read(context: UiScreenContext): FullPageRead {
    const has = (name: string) => context.parts.some((p) => p.part === name);
    if (has("mcPanel") || has("mcSlots")) return readMemcard(context);
    if (has("langHeader") || has("langColumn") || has("langBand")) return readLanguage(context);
    if (has("mapName")) return readMapPage(context);
    if (has("netWin") || has("wizSteps") || has("packWin")) return readNet(context);
    return readEnd(context);
}
