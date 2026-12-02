// web/ui-c/home.js -- look C kit: the pause home (design file C1). Pure: draw-call parts + text runs in, part descriptors out.
// Positions of the plates come from the game's own draw calls (the clips it draws: cards at y 17 / 63 / 109, the list panel at
// (168,40), the money band at (0,158), the header bar), so every fold or slide the game applies carries over (the `rel` matrix of the
// call). The sizes are the C1 numbers (design px = 3 per native px; dx / dy in geometry.js turn them into native units). The text
// STRINGS are the game's own runs: names, levels, HP / MP numbers, row labels, BIT amount, header text. Nothing is read from game
// state; the bar ratios come from the two number runs on the card.
import { isCursorToken } from "./icons.js";
import { N, ID, textPart, plate, cursor, typeWord, stripes, cardBar, ringGauge, rule } from "./base.js";
import { at, design, through, inside, fit, HOME_SPAN_DP } from "./kit.js";
import type { HomeLayout } from "./kit.js";
import { readHome, readCardRuns, inRegion, num, isEmptyCard } from "./read-home.js";
import type { HomeRead } from "./read-home.js";
import type { UiCardRuns } from "./read-home.js";
import type { UiClaimedPart, UiMatrix, UiMoneyModel, UiPart, UiReportContext, UiRect, UiRun } from './types.js';
type HomeClip = UiClaimedPart;

export { at, design, through, inside };
export type { HomeLayout };

const STD = { header: { x: 34, y: 13 }, panel: { x: 168, y: 40 }, money: { x: 0, y: 158 } };
const ROW_PITCH = 14, FIRST_ROW_TEXT_DY = 9;     // list label pen sits 9 native below the panel top

const text = textPart;

const ratio = (cur: number | null, max: number | null) => (cur !== null && max !== null && max > 0 ? Math.max(0, Math.min(1, cur / max)) : null);

/** The C2 money pill (the pause pages): floating white capsule pill with electric-cyan accent and BIT amount. */
export function renderCardMoney(part: HomeClip, money: UiMoneyModel, out: UiPart[]) {
    const rel = part.rel, ox = part.x - STD.money.x, oy = part.y - STD.money.y, f = at(rel, ox, oy);
    out.push({ key: "money.plate", kind: "plate", part: "money", layer: "under", rect: f(20, 476, 420, 60), shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5, nb: true, sx: rel.a, sy: rel.d });
    out.push({ ...rule("money.accent", f(52, 492, 6, 28), "#00c8ff", rel, "over"), nb: true });
    if (money.amount) out.push(text("money.amount", "number", money.amount, f(168, 485, 168, 42), 32, 42, { align: "right", color: "var(--c-gold)", rel, maxDp: 168 }));
    if (money.unit) out.push(text("money.unit", "label", money.unit, f(346, 493, 76, 28), 22, 28, { color: "var(--c-live)", rel, spacing: 3.2 }));
}

/** Concept B subtle accent arc beside a focused card. */
export const BRACKET_TALL_SVG = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 16 120" style="display:block;overflow:visible"><path d="M 11.5 4 A 212.8 212.8 0 0 0 11.5 116" fill="none" stroke="var(--c-bracket-under)" stroke-width="5" stroke-linecap="round"/><path d="M 11.5 4 A 212.8 212.8 0 0 0 11.5 116" fill="none" stroke="var(--c-focus-edge-lo)" stroke-width="2.6" stroke-linecap="round"/></svg>`;

// ------------------------------------------------------------------------------------------------ C1 home (alloy)
// Everything below is placed in C1's own design px (design/render/C1.html: 1280 x 720, 3 px per native). The whole composition is
// scaled by `k` and shifted by `E` so it fits any stage: k = 1 on 16:9, smaller on 4:3 / tall; its left edge sits on the stage's left edge.

const SLOT_TOP = 44, SLOT_PITCH = 136, CARD_W = 486, CARD_HT = 120;

/** The state of a Concept B party card: plain, focused by the cursor ("on": Safety Orange) or held by SORT ("locked": electric cyan). */
export type AlloyCardState = "plain" | "on" | "locked";
/** Where one Concept B party card sits (design px): plate left / top / width, the HP bar width, the number box's left edge from the plate's left, its state. */
export interface AlloyCardSpec {
    x: number;
    y: number;
    w: number;
    barW: number;
    numDx: number;
    state: AlloyCardState;
}
/** C1 (the home): floating rounded card at x 24 / 486 wide, 168 bar. C2 (the pickers) uses PICKER_CARD in pages.ts. */
const homeSpec = (slot: number): AlloyCardSpec => ({ x: 24, y: SLOT_TOP + SLOT_PITCH * slot, w: CARD_W, barW: 168, numDx: 356, state: "plain" });

/** Concept B floating rounded white party card (C1 home, C2 pickers): concentric cyan ring (slot number inside), name + LV, HP + MP bars. */
export function renderPartyCard(slot: number, rel: UiMatrix, L: HomeLayout, card: UiCardRuns, out: UiPart[], spec: AlloyCardSpec = homeSpec(slot)) {
    const f = design(rel, L), m = through(rel, L), k = `card${slot}`, g = inside(f), { x: P, y: Y } = spec, on = spec.state === "on";
    out.push(on
        ? { ...plate(`${k}.plate`, "card", f(P, Y, spec.w, CARD_HT), m, { shape: "card", edge: "var(--c-focus)", body: null, shadow: 7 }), nb: true }
        : { ...plate(`${k}.plate`, "card", f(P, Y, spec.w, CARD_HT), m, { shape: "card", edge: spec.state === "locked" ? "var(--c-live)" : "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
    const hpR = ratio(num(card.hp[0]), num(card.hp[1])), mpR = ratio(num(card.mp[0]), num(card.mp[1]));
    out.push(ringGauge(`${k}.ring`, f(P + 12, Y + 8, 104, 104), hpR ?? 0, mpR ?? 0, m, { part: "cardRing", dial: true }));
    const onCls = on ? "uic-plain uic-on-focus" : "uic-plain";
    out.push(textPart(`${k}.slot`, "label", `0${slot + 1}`, f(P + 12, Y + 46, 104, 28), 22, 28, { align: "center", color: on ? "var(--c-focus)" : "var(--c-ink)", rel: m, spacing: 0.4, cls: "uic-plain" }));
    if (card.name) out.push(textPart(`${k}.name`, "label", card.name, g(P + 132, Y + 14, 128, 32), 26, 32, { color: on ? "var(--c-gold)" : null, rel: m, spacing: 0.5, maxDp: 128, cls: on ? "uic-on-focus" : undefined }));
    if (card.lvLabel) out.push(textPart(`${k}.lvword`, "label", card.lvLabel, g(P + 266, Y + 22, 28, 20), 16, 20, { color: "var(--c-lv)", rel: m, spacing: 0.3, maxDp: 28, cls: onCls }));
    if (card.lv) out.push(textPart(`${k}.lvnum`, "label", card.lv, g(P + 294, Y + 22, 42, 20), 16, 20, { color: "var(--c-gold)", rel: m, spacing: 0.3, maxDp: 42, cls: onCls }));
    for (const [id, labelText, vals, top, color, numColor] of [
        ["hp", card.hpLabel, card.hp, 58, "var(--c-hp)", "var(--c-num)"],
        ["mp", card.mpLabel, card.mp, 84, "var(--c-mpbar)", "var(--c-mp)"],
    ] as const) {
        if (labelText) out.push(textPart(`${k}.${id}label`, "label", labelText, g(P + 132, Y + top, 34, 16), 13, 16, { color: "var(--c-dim-label)", rel: m, spacing: 2.1, cls: onCls, minPx: 8 }));
        const r = ratio(num(vals[0]), num(vals[1]));
        if (r !== null) out.push(cardBar(`${k}.${id}bar`, g(P + 166, Y + top + 4, spec.barW, 9), r, color, m, id === "hp" ? 10 : 0));
        if (vals[0] !== null && vals[1] !== null) out.push(textPart(`${k}.${id}num`, "number", `${vals[0]}/${vals[1]}`, g(P + spec.numDx, Y + top - 4, 96, 22), 18, 22, { align: "right", color: numColor, rel: m, maxDp: 96, cls: onCls }));
    }
}

/** A slot the game leaves empty: translucent rounded card with its slot number. */
export function renderEmptyPartyCard(slot: number, rel: UiMatrix, L: HomeLayout, out: UiPart[], spec: Pick<AlloyCardSpec, "x" | "y" | "w"> = homeSpec(slot)) {
    const f = design(rel, L), m = through(rel, L);
    out.push({ ...plate(`card${slot}.empty`, "card", f(spec.x, spec.y, spec.w, CARD_HT), m, { shape: "card", edge: "var(--c-empty-edge)", body: "var(--c-empty-body)", shadow: 0 }), nb: true });
    out.push(textPart(`card${slot}.slot`, "label", `0${slot + 1}`, f(spec.x + 12, spec.y + 46, 104, 28), 22, 28, { align: "center", color: "var(--c-dim-label)", rel: m, spacing: 0.4, cls: "uic-plain" }));
}

/** Concept B crisp white PlayStation button badge with vibrant colored button glyph. */
const KEY_GLYPH: Readonly<Record<string, string>> = Object.freeze({
    "[triangle]": `<polygon points="17,8 23.4,19.5 10.6,19.5" fill="none" stroke="#16a34a" stroke-width="2.2" stroke-linejoin="round"/>`,
    "[circle]": `<circle cx="17" cy="14" r="6" fill="none" stroke="#ef4444" stroke-width="2.2"/>`,
    "[cross]": `<path d="M11.5 8.5L22.5 19.5M22.5 8.5L11.5 19.5" fill="none" stroke="#2563eb" stroke-width="2.2" stroke-linecap="round"/>`,
    "[square]": `<rect x="11" y="8" width="12" height="12" fill="none" stroke="#ec4899" stroke-width="2.2" stroke-linejoin="round"/>`,
});
export const keycapSvg = (tok: string) => `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 34 32" style="display:block;overflow:visible"><circle cx="17" cy="14.5" r="13.5" fill="var(--c-key-body)" stroke="var(--c-key-edge)" stroke-width="1.5"/>${KEY_GLYPH[tok] ?? KEY_GLYPH["[triangle]"]}</svg>`;
/** Concept B sunflower-yellow triangle cursor (replaces dark amber orb; keeps the four cursor tokens). */
export const ORB_SVG = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 40 40" style="display:block;overflow:visible"><defs><linearGradient id="uic-home-orb" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="var(--c-orb-hi)"/><stop offset="35%" stop-color="var(--c-orb-hi)"/><stop offset="100%" stop-color="var(--c-orb-deep)"/></linearGradient></defs><polygon points="12,8 34,21 12,34" fill="var(--c-orb-shadow)"/><polygon points="10,6 32,19 10,32" fill="var(--c-orb-glow)" transform="scale(1.08) translate(-1.5,-1.5)"/><polygon points="10,6 32,19 10,32" fill="url(#uic-home-orb)" stroke="var(--c-orb-deep)" stroke-width="1.4" stroke-linejoin="round"/></svg>`;
const BRACKET_SVG = `<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 12 64" style="display:block;overflow:visible"><path d="M 7.8 4 A 106.4 106.4 0 0 0 7.8 60" fill="none" stroke="var(--c-bracket-under)" stroke-width="4" stroke-linecap="round"/><path d="M 7.8 4 A 106.4 106.4 0 0 0 7.8 60" fill="none" stroke="var(--c-focus-edge-lo)" stroke-width="2.4" stroke-linecap="round"/></svg>`;
/** Subtle luminous electric-cyan editorial rail behind the pause command list. */
const RAIL_SVG = (() => {
    const ticks: string[] = [], f = (n: number) => +n.toFixed(1);
    const cx = 460, cy = 330, r = 296;
    for (let i = 0; i < 15; i++) {
        const a = (-56 + i * 8) * Math.PI / 180, major = i % 3 === 0, r0 = r - (major ? 10 : 5);
        ticks.push(`<line x1="${f(cx + r * Math.cos(a))}" y1="${f(cy + r * Math.sin(a))}" x2="${f(cx + r0 * Math.cos(a))}" y2="${f(cy + r0 * Math.sin(a))}" stroke="${major ? "rgba(0,200,255,.65)" : "rgba(13,43,122,.20)"}" stroke-width="${major ? 2 : 1.2}" stroke-linecap="round"/>`);
    }
    return `<svg aria-hidden="true" width="100%" height="100%" viewBox="695 160 70 340" style="display:block;overflow:visible"><path d="M 715 164 A 296 296 0 0 1 715 496" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="5" stroke-linecap="round"/><path d="M 715 164 A 296 296 0 0 1 715 496" fill="none" stroke="rgba(0,200,255,.55)" stroke-width="2"/>${ticks.join("")}</svg>`;
})();

/** The kit render of the header ribbon (M-1): slanted white Bandai header with button badge and PAUSE tag. */
function renderHeader(part: HomeClip, model: HomeRead, L: HomeLayout, out: UiPart[]) {
    const f = design(part.rel, L), m = through(part.rel, L);
    out.push(plate("header.plate", "header", f(620, 42, 680, 58), m, { shape: "sl", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }));
    out.push({ ...rule("header.accent", f(646, 56, 6, 30), "#00c8ff", m, "over"), nb: true });
    if (!model.headerRun) return;
    const { badge, text: label } = model.header;
    if (badge) out.push({ key: "header.badge", kind: "icon", part: "headerIcon", layer: "over", rect: f(668, 56, 34, 32), svg: keycapSvg(badge), sx: m.a, sy: m.d });
    out.push(textPart("header.text", "label", label, f(714, 55, 310, 32), 24, 32, { rel: m, spacing: 0.5, maxDp: 310, cls: "uic-plain" }));
    out.push(textPart("header.caption", "label", "PAUSE", f(1042, 61, 130, 20), 14, 20, { color: "var(--c-live)", rel: m, spacing: 5.2, cls: "uic-plain" }));
}

/** The kit render of the money capsule pill (M-1): floating rounded white pill with electric-cyan accent and BIT amount. */
function renderMoney(part: HomeClip, model: HomeRead, L: HomeLayout, out: UiPart[]) {
    const f = design(part.rel, L), m = through(part.rel, L), g = inside(f);
    out.push({ ...plate("money.plate", "money", f(24, 472, 360, 58), m, { shape: "pill", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
    out.push({ ...rule("money.accent", f(54, 487, 6, 28), "#00c8ff", m, "over"), nb: true });
    if (model.money.amount) out.push(textPart("money.amount", "number", model.money.amount, g(92, 470, 186, 60), 32, 60, { align: "right", color: "var(--c-gold)", rel: m, maxDp: 186 }));
    if (model.money.unit) out.push(textPart("money.unit", "label", model.money.unit, g(286, 470, 68, 60), 22, 60, { align: "right", color: "var(--c-live)", rel: m, spacing: 3.6, cls: "uic-plain" }));
}

/** Concept B C1 editorial command stack (design px): straight-aligned crisp slanted ribbons, no curved rail or ENTER noise. */
const ROW_X = 724, ROW_TOP0 = 128, ROW_PITCH_DP = 47;

/** The kit render of the command list (M-1): clean slanted white ribbons with ONE bold Safety Orange focused ribbon + yellow triangle cursor. */
export function renderPanel(part: HomeClip, model: Pick<HomeRead, "commands" | "cursor">, L: HomeLayout, out: UiPart[], word = "MENU") {
    const f = design(part.rel, L), m = through(part.rel, L), g = inside(f);
    if (!model.commands.length) return;
    const row = (r: { y: number; }) => Math.round((r.y - (part.y + FIRST_ROW_TEXT_DY)) / ROW_PITCH);
    out.push(typeWord("panel.type", word, f(640, 556, 480, 150), m, 150, null, false, true));
    for (const r of model.commands) {
        const i = row(r), top = ROW_TOP0 + ROW_PITCH_DP * i, on = r.focus, x = ROW_X;
        if (on) {
            const bx = x - 18;
            out.push({ ...plate(`row${i}.plate`, "row", f(bx, top - 5, 340, 50), m, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }), nb: true, focus: true });
            out.push(textPart(`row${i}.label`, "label", r.label, g(bx + 32, top - 5, 276, 50), 28, 50, { color: "var(--c-gold)", rel: m, spacing: 0.6, maxDp: 276, cls: "uic-on-focus" }));
            if (model.cursor && cursor("row.cursor", model.cursor, 0, 0, m)) {
                out.push({ key: "row.orb", kind: "icon", part: "orb", layer: "over", rect: f(bx - 40, top + 3, 34, 34), svg: ORB_SVG, sx: m.a, sy: m.d });
            }
        } else {
            out.push({ ...plate(`row${i}.plate`, "row", f(x, top, 304, 40), m, { shape: "ribbon", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), nb: true });
            out.push(textPart(`row${i}.label`, "label", r.label, g(x + 28, top, 250, 40), 20, 40, { rel: m, spacing: 0.5, maxDp: 250 }));
        }
    }
}

/**
 * parts = the claimed clips in draw order [{ part, pack, id, x, y, rel }], runs = the text runs captured in the scope, stage = the visible
 * stage (native). The reader (read-home) turns the frame into the M-1 model; the kit render places it from C1's own design numbers with the
 * one stage fit (kit.fit, home form).
 */
export function composePauseHome(ctx: UiReportContext): UiPart[] {
    const model = readHome(ctx);
    const L = fit(ctx.stage, HOME_SPAN_DP), panel = model.panelPart, header = model.headerPart, money = model.moneyPart, back = model.backdropPart;
    const base = panel?.rel ?? header?.rel ?? ID;
    // back from a sidebar page the game keeps its diamond backdrop under the home: shown as the C stripes (never old pixels), no wash
    const out: UiPart[] = [back ? stripes(back.x) : { key: "wash", kind: "wash", part: "wash", layer: "under", full: true }];
    if (panel) renderPanel(panel, model, L, out);
    if (header) renderHeader(header, model, L, out);
    const filled = new Set(model.cards.map((c) => c.slot));
    for (const c of model.cards) renderPartyCard(c.slot, c.rel, L, c.runs, out);
    if (panel || header || money || model.cards.length) for (let slot = 0; slot < 3; slot++) if (!filled.has(slot)) renderEmptyPartyCard(slot, base, L, out);
    if (money) renderMoney(money, model, L, out);
    return out;
}

// shared with the other composers (pages.js), kept until story 4.3 moves the pickers
export { textPart, inRegion, num, ratio };
export { readCardRuns, isEmptyCard }
