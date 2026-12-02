// web/ui-c/kit-confirm.ts -- the kit render of the C5 confirm / question box and the number spinner (KP-9). The reader
// (read-window.ts) hands the prompt, the rows and the count; this module places the shared kit parts from the claimed clips, so the
// Buy / No, Yes / No and "How many?" boxes move the same way as every other panel. Pure: claims and runs in, part descriptors out.
// The row sizes are the kit's own KP-9 numbers (the code CONFIRM: 40 dp rows, focused 24 dp out, plain 60 dp in; the count 40 / 52).
import { applyRel } from "./geometry.js";
import { N, plate, cursor, tokenLine, textPart, CONFIRM } from "./base.js";
import { ORB_SVG } from "./home.js";
import { clipRect } from "./generic.js";
import { readConfirm, readQuantity } from "./read-window.js";
import type { PagePart, PageRun } from "./read-window.js";
import type { UiPart, UiRect, UiTextOpts } from "./types.js";

/** The KP-9 number spinner sizes: the "X" Oxanium 26 / 40, the count JetBrains Mono 700 40 / 52, the up / down triangles 24 x 56. */
export const KIT_SPINNER = Object.freeze({ xDp: 26, xLineDp: 40, countDp: 40, countLineDp: 52, arrowW: N(24), arrowH: N(56) });

/** A text part helper: the game's string on a native rect through the page transform. */
const lbl = (key: string, str: string | undefined, rect: UiRect, sizeDp: number, lineDp: number, o: UiTextOpts = {}) =>
    textPart(key, o.role ?? "label", str ?? "", rect, sizeDp, lineDp, { color: o.color ?? null, align: o.align ?? "left", maxDp: o.maxDp ?? 0, rel: o.rel, spacing: o.spacing, ...(o.cls ? { cls: o.cls } : {}) });

/**
 * The C5 confirm box (Buy / No, Sell / No, the card shop's BUY / NO): the window plate on the claim's own layer, one row plate per
 * label on the game's pitch, the focused row pushed out to 24 dp (plain rows 60 dp) on the amber blade with the orb cursor. With
 * `question`, the top line without the cursor is the prompt (the field Yes / No and the choice list). Runs it reads are marked used.
 */
export function renderConfirm(p: PagePart, i: string | number, runs: PageRun[], used: Set<unknown>, out: UiPart[], question = false) {
    const rel = p.rel, r = clipRect(p), winLayer = p.layer ?? "under";
    out.push({ key: `win${i}.plate`, kind: "plate", part: "window", layer: winLayer, rect: applyRel(r, rel), shape: "ch", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 6, sx: rel.a, sy: rel.d });
    const model = readConfirm(p, runs.filter((x) => !used.has(x)), question);
    if (model.cursor) used.add(model.cursor);
    if (model.prompt) {
        used.add(model.prompt);
        const q = model.prompt;
        tokenLine(`win${i}.prompt`, q.text, q.x, q.y + 4.5 - N(36) / 2, rel, out, { w: r.x + r.w - q.x - 4 });
    }
    if (!model.rows.length) return;
    const c = CONFIRM, h = Math.min(c.rowH, model.pitch - 2);
    model.rows.forEach((row, k) => {
        const lab = row.label, on = row.focus;
        used.add(lab);
        row.extras.forEach((m) => used.add(m));
        const top = lab.y + 4.5 - h / 2, left = r.x + (on ? c.onIn : c.plainIn);
        const grow = on ? N(4) : 0, rect = applyRel({ x: left, y: top - grow, w: r.x + r.w - left + 1, h: h + 2 * grow }, rel);
        if (on) {
            out.push({ ...plate(`win${i}.row${k}.plate`, "row", rect, rel, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7, layer: winLayer }), nb: true, focus: true });
        } else if (k < model.rows.length - 1) {
            out.push({ ...plate(`win${i}.row${k}.div`, "rule", applyRel({ x: r.x + 8, y: top + h + 0.5, w: Math.max(4, r.w - 16), h: N(1.5) }, rel), rel, { shape: "rect", edge: "rgba(13,43,122,.10)", body: null, shadow: 0, layer: winLayer }), nb: true });
        }
        out.push(lbl(`win${i}.row${k}.label`, lab.text, applyRel({ x: lab.x, y: top, w: 150, h }, rel), on ? 26 : 20, c.lineDp, { color: on ? "var(--c-gold)" : (lab.face ?? null), rel, spacing: on ? 0.52 : 0.4, maxDp: 440, cls: on ? "uic-on-focus" : undefined }));
        if (on && model.cursor && cursor(`win${i}.cursor`, model.cursor.text, 0, 0, rel)) {
            out.push({ key: `win${i}.orb`, kind: "icon", part: "orb", layer: "over", rect: applyRel({ x: left - N(31), y: top - grow + N(7), w: N(30), h: N(30) }, rel), svg: ORB_SVG, sx: rel.a, sy: rel.d });
        }
        for (const m of row.extras) {
            const ink = on ? "var(--c-gold)" : null;
            if (m.right != null) out.push(lbl(`win${i}.row${k}.n${Math.round(m.right)}`, m.text, applyRel({ x: m.right - N(80), y: top, w: N(80), h }, rel), 22, h * 3, { role: "number", align: "right", color: ink ?? "var(--c-ink)", rel, maxDp: 80, cls: on ? "uic-on-focus" : undefined }));
            else out.push(lbl(`win${i}.row${k}.x${Math.round(m.x)}`, m.text, applyRel({ x: m.x, y: top, w: 30, h }, rel), 20, h * 3, { color: ink ?? "var(--c-dim-label)", rel, maxDp: 90, cls: on ? "uic-on-focus" : undefined }));
        }
    });
}

/**
 * The C5 number spinner ("X 1" under "How many?"): the ch box with the live amber edge, "X" dim Oxanium 26 at the game's x, the count
 * JetBrains Mono 700 40 right-anchored on the game's right edge; both centred on the box. The count is the game's run; no run = no
 * count element (Requirement 3).
 */
export function renderSpinner(p: PagePart, i: string | number, runs: PageRun[], used: Set<unknown>, out: UiPart[]) {
    const rel = p.rel, r = clipRect(p), mid = r.y + r.h / 2;
    out.push(plate(`spin${i}.plate`, "spinner", applyRel(r, rel), rel, { shape: "ch", edge: "var(--c-focus)" }));
    const q = readQuantity(p, runs);
    for (const m of q.runs) used.add(m);
    if (q.x) {
        const h = N(KIT_SPINNER.xLineDp);
        out.push(lbl(`spin${i}.x`, q.x.text, applyRel({ x: q.x.x, y: mid - h / 2, w: 12, h }, rel), KIT_SPINNER.xDp, KIT_SPINNER.xLineDp, { color: "var(--c-dim-label)", rel, maxDp: 40 }));
    }
    if (q.count) {
        const right = q.count.right ?? q.count.x + 8, h = N(KIT_SPINNER.countLineDp);
        out.push(lbl(`spin${i}.count`, q.count.text, applyRel({ x: right - N(90), y: mid - h / 2, w: N(90), h }, rel), KIT_SPINNER.countDp, KIT_SPINNER.countLineDp, { role: "number", align: "right", color: "var(--c-ink)", rel, maxDp: 90 }));
    }
}

/** The spinner's up / down arrows (KP-9): the C triangles on the spinner clip's x, centred on the spinner box's middle. */
export function renderSpinArrows(p: PagePart, i: string | number, parts: PagePart[], out: UiPart[]) {
    const r = clipRect(p);
    const box = parts.filter((q) => q.part === "spinner").map(clipRect).find((b) => r.x >= b.x - 4 && r.x < b.x + b.w + 4 && r.y >= b.y - 4 && r.y < b.y + b.h + 4);
    const cx = r.x + r.w / 2, cy = box ? box.y + box.h / 2 : r.y + r.h / 2;
    out.push({
        key: `spin${i}.arrows`, kind: "svg", part: "spinArrows", layer: "over", vw: 24, vh: 56, d: "M2 20L12 6L22 20Z M2 36L12 50L22 36Z", fill: "var(--c-orange)",
        rect: applyRel({ x: cx - KIT_SPINNER.arrowW / 2, y: cy - KIT_SPINNER.arrowH / 2, w: KIT_SPINNER.arrowW, h: KIT_SPINNER.arrowH }, p.rel), sx: p.rel.a, sy: p.rel.d,
    });
}
