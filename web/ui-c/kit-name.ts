// web/ui-c/kit-name.ts -- the kit render of M-8's name entry: the chooser rows, the name slots, the keyboard with its key caps and the
// DEL / SPC / arrow / OK buttons. The reader (read-page.ts) hands the strings and every claimed anchor; this module places the shared
// kit parts from them, so the name entry, the deck folder rename and the wizard's name page move the same way. Pure: model and runs in,
// part descriptors out. No game state.
import { applyRel } from "./geometry.js";
import { N, ID, textPart, plate, rule, corners, cursor, cWindow, FAMILY_C } from "./base.js";
import { portraitRingSvg } from "./parts.js";
import { restOfRuns } from "./generic.js";
import { takeIn } from "./read-window.js";
import { NAME_GEOM } from "./read-page.js";
import type { NameEntryRead, NameSlotRead, NameKeyRead } from "./read-page.js";
import type { UiClaimedPart, UiMatrix, UiPart, UiRect, UiRun } from "./types.js";

/** A claimed clip's page transform. */
const rel = (p: UiClaimedPart): UiMatrix => p.rel;
/** A native rect through its claim's page transform. */
const R = (r: UiRect, p: UiClaimedPart): UiRect => applyRel(r, rel(p));

/**
 * Concept B C7 floating rounded name letter tile with cyan underline (solid Safety Orange when focused).
 */
export function slotPart(key: string, rect: UiRect, ch: string, on: boolean, relM: UiMatrix | undefined, out: UiPart[]) {
    out.push({ ...plate(`${key}.plate`, "slot", rect, relM, { shape: "key", underEdge: "all", edge: on ? "var(--c-focus)" : "var(--c-live)", body: on ? FAMILY_C.slotOn : FAMILY_C.body, shadow: 4 }), nb: true });
    if (!on) out.push({ ...rule(`${key}.bar`, { x: rect.x + N(6), y: rect.y + rect.h - N(6), w: Math.max(2, rect.w - N(12)), h: N(4) }, "#00c8ff", relM ?? ID, "over"), nb: true });
    if (ch) out.push(textPart(`${key}.ch`, "label", ch, rect, 28, 51, { align: "center", spacing: 0, color: on ? FAMILY_C.slotInk : "var(--c-ink)", rel: relM }));
}

/** Concept B C7 floating rounded tactile white keycap directly on cyberspace (solid Safety Orange when focused). */
export function keycapPart(key: string, rect: UiRect, ch: string | undefined, state: "on" | "off" | "empty", relM: UiMatrix | undefined, out: UiPart[]) {
    const on = state === "on", empty = state === "empty";
    out.push({ ...plate(`${key}.plate`, "key", rect, relM, { shape: "key", edge: on ? "var(--c-focus)" : empty ? FAMILY_C.emptyEdge : FAMILY_C.keyEdge, body: on ? "var(--c-focus-body)" : empty ? FAMILY_C.emptyBody : FAMILY_C.keyBody, shadow: empty ? 0 : 4 }), nb: true });
    if (ch) out.push(textPart(`${key}.ch`, "label", ch, rect, 26, 48, { align: "center", spacing: 0, color: on ? FAMILY_C.slotInk : FAMILY_C.keyInk, rel: relM }));
}

/** A C7 pill button (DEL / SPC / arrows / OK): crisp rounded pill; solid Safety Orange when focused. */
export const buttonPart = (key: string, rect: UiRect, on: boolean, relM = ID): UiPart => ({ ...plate(key, "keyButton", rect, relM, { shape: "kb", edge: on ? "var(--c-focus)" : "var(--c-live)", body: on ? FAMILY_C.slotOn : FAMILY_C.keyBody, shadow: 4 }), nb: true });

/** A left / right arrow in a 14 x 12 box (the C7 "<-" / "->" buttons). */
const ARROW: Readonly<Record<string, string>> = Object.freeze({ "[arrow-left]": "M0 6L6 0V4H14V8H6V12Z", "[arrow-right]": "M14 6L8 0V4H0V8H8V12Z" });

/**
 * Concept B C7 name-entry render: concentric cyan portrait ring, floating rounded name slots, unboxed floating tactile white keycaps
 * directly over animated Digimon cyberspace, and pill action buttons.
 */
export function renderNameEntry(model: NameEntryRead, runs: UiRun[], used: Set<UiRun>, out: UiPart[]) {
    // Concept B concentric electric-cyan/white circular ring around the partner's pixel portrait
    model.portraits.forEach((p, i) => {
        const size = Math.max(NAME_GEOM.portraitW, NAME_GEOM.portraitH) + 8;
        const cx = p.x + NAME_GEOM.portraitW / 2, cy = p.y + NAME_GEOM.portraitH / 2;
        out.push({ key: `portrait${i}`, kind: "icon", part: "portrait", layer: "under", rect: R({ x: cx - size / 2, y: cy - size / 2, w: size, h: size }, p), svg: portraitRingSvg(false), nb: true, sx: rel(p).a, sy: rel(p).d });
    });

    // the partner chooser rows (stdgnm 30): rounded white row card with concentric circular portrait ring
    for (const row of model.chooser) {
        const p = row.part, rl = rel(p), on = row.focus;
        out.push(cWindow(`pick${row.index}`, R(row.rect, p), rl, { part: "pickRow", edge: on ? "var(--c-focus)" : FAMILY_C.edge }));
        out.push({ key: `pick${row.index}.portrait`, kind: "icon", part: "portrait", layer: "under", rect: R({ x: p.x + 1, y: p.y + 1, w: 38, h: 38 }, p), svg: portraitRingSvg(on), nb: true, sx: rl.a, sy: rl.d });
        out.push(rule(`pick${row.index}.line`, R({ x: p.x + 44, y: p.y + 34, w: 104, h: N(4) }, p), on ? "var(--c-focus)" : "#00c8ff", rl));
        if (on) {
            out.push(corners(`pick${row.index}.corners`, R(row.rect, p), "var(--c-focus)", rl));
            const ch = cursor(`pick${row.index}.cursor`, "[enter]", row.rect.x - 12, row.rect.y + row.rect.h / 2, rl);
            if (ch) out.push(ch);
        }
        for (const m of row.runs) {
            const h = N(40);
            out.push(textPart(`pick${row.index}.name`, "label", m.text, R({ x: m.x, y: m.y + 4.5 - h / 2, w: row.rect.x + row.rect.w - m.x - 4, h }, p), 28, 40, { rel: rl, color: on ? "var(--c-focus-edge)" : null, maxDp: Math.round((row.rect.x + row.rect.w - m.x - 4) * 3) }));
        }
    }

    // the name slots: the reader's letters by glyph x, the game's slot cursor (40) = the focused slot
    for (const s of model.slots) renderSlot(s, out);

    // Concept B unboxed keyboard: individual floating rounded white tactile keycaps directly over animated cyberspace
    for (const kb of model.keyboards) {
        for (const key of model.keys) if (key.partIndex === kb.index) renderKey(key, out);
    }

    // the buttons: the game draws the cursor's button twice, once in another palette row ("44#4" + "44"): that is its focus
    for (const b of model.buttons) {
        const p = b.part, rl = rel(p);
        out.push(buttonPart(`btn@${p.x},${p.y}`, R(b.rect, p), b.focus, rl));
        for (const m of takeIn(runs, b.rect, used, 1)) {
            const d = ARROW[m.text];
            if (!d) { used.delete(m); continue; }
            const w = 7, h = 6;
            out.push({ key: `btn@${p.x},${p.y}.arrow`, kind: "svg", part: "keyArrow", layer: "over", vw: 14, vh: 12, d, fill: b.focus ? FAMILY_C.slotInk : FAMILY_C.keyInk,
                rect: R({ x: b.rect.x + (b.rect.w - w) / 2, y: b.rect.y + (b.rect.h - h) / 2, w, h }, p), sx: rl.a, sy: rl.d });
        }
    }
    restOfRuns(runs, used, ID, out, "n");
}

/** One slot of the reader's model through the kit's KP-8 slot part. */
function renderSlot(s: NameSlotRead, out: UiPart[]) {
    slotPart(`slot${s.partIndex}.${s.index}`, R(s.rect, s.part), s.letter, s.focus, rel(s.part), out);
}

/** One key of the reader's model through the kit's KP-8 keycap part (on = the game's key cursor, off = a letter, empty = no letter). */
function renderKey(k: NameKeyRead, out: UiPart[]) {
    keycapPart(`kb${k.partIndex}.key${k.index}`, R(k.rect, k.part), k.glyph, k.focus ? "on" : k.glyph ? "off" : "empty", rel(k.part), out);
}
