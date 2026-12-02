// web/ui-c/kit-parts.ts -- the shared-parts kit: one DOM filler per part, each with its options (stories 3.4-3.8).
// KP-1 plate (and the one money plate), KP-2 blade row with the one focus look, KP-3 cursor, KP-4 caption and title, rest-text;
// KP-5 bars, KP-6 dial, KP-7 crest, KP-8 keycap; KP-9 confirm/quantity, KP-10 message, KP-11 place card, KP-12 footer;
// KP-13 paged list, KP-18 cell grid; KP-14 partner card, KP-15 sheet, KP-16 watermark, KP-17 backdrop. The one focus function
// is the only writer of data-uic-focus. The one number test lives in kit-number.ts. No placement maths here (AD-6): callers hand
// the snapped box. Pure DOM in, DOM out: no game state, no layout reads.
import { BRACKET_SVG, CURSOR_POSES, ORB_SVG, chevronSvg, isCursorToken } from "./icons.js";
import { MIN_TEXT_PX } from "./text.js";
import { isNum } from "./kit-number.js";
import { kitConfirm, kitMessage, kitPlaceCard, kitFooter } from "./kit-boxes.js";
import { fillPartnerCard, fillSheet, fillWatermark, fillBackdrop } from "./kit-cards.js";
import { buildPart } from "./parts.js";
import type { PartGeom } from "./parts.js";
import { ID, plate, rule, textPart, typeWord, corners } from "./base.js";
import { edges } from "./geometry.js";
import { slot } from "./kit.js";
import type { DpRect, Fit } from "./kit.js";
import type { UiPart, UiRect } from "./types.js";

export { isNum };
export { kitConfirm, kitMessage, kitPlaceCard, kitFooter } from "./kit-boxes.js";
export type { PartnerCardOptions, PartnerCardSize, PartnerCardState, SheetOptions, WatermarkOptions, BackdropOptions } from "./kit-cards.js";

/** The five frame shapes of the C9 parts page. */
export type KitPlateShape = "window" | "plate" | "blade" | "band" | "hex";
/** The four tones of a plate. */
export type KitPlateTone = "base" | "focus" | "live" | "empty";
/** The money model: the amount and its unit, as the game drew them. */
export interface KitMoney { amount: string; unit: string; }
/** KP-1 options: shape, tone and the one money plate. */
export interface KitPlateOptions {
    shape?: KitPlateShape | undefined;
    tone?: KitPlateTone | undefined;
    money?: KitMoney | undefined;
}
/** KP-2 options: rest, focus, empty, arc offset and the focus pulse row. */
export interface KitRowOptions {
    label?: string | undefined;
    focus?: boolean | undefined;
    empty?: boolean | undefined;
    arc?: number | undefined;
    pulse?: number | string | undefined;
    hint?: string | undefined;
    key?: string | undefined;
}
/** KP-3 options: dark ink on a lit row, gold on a dark row, hidden. */
export interface KitCursorOptions {
    ink?: "dark" | "gold" | undefined;
    pose?: string | undefined;
    hidden?: boolean | undefined;
    key?: string | undefined;
}
/** KP-4 options: text, edge colour and the page-key chips that ride the line. */
export interface KitCaptionOptions {
    text: string;
    title?: boolean | undefined;
    edge?: string | undefined;
    keys?: readonly string[] | undefined;
    key?: string | undefined;
}
/** One game text run the rest-text part may draw. */
export interface KitRun { text: string; kind?: number | undefined; x?: number | undefined; y?: number | undefined; }
/** The rest-text options: role and its face size, never a placement. */
export interface KitRestOptions {
    role?: "label" | "number" | "body" | undefined;
    size?: number | undefined;
    line?: number | undefined;
    color?: string | undefined;
}
/** The one focus function's options. */
export interface KitFocusOptions {
    cursor?: string | undefined;
    edge?: string | undefined;
    pulse?: number | string | undefined;
}

interface PlateTextOptions {
    role?: "label" | "number" | "body" | undefined;
    size?: number | undefined;
    line?: number | undefined;
    color?: string | undefined;
    align?: "left" | "right" | "center" | undefined;
}


const plateEl = (tag: string, cls: string, parent?: HTMLElement): HTMLElement => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (parent) parent.appendChild(node);
    return node;
};

const plateSvg = (cls: string, svg: string, parent: HTMLElement): HTMLElement => {
    const node = plateEl("div", cls, parent);
    node.innerHTML = svg;
    return node;
};

const plateText = (str: string, cls: string, o: PlateTextOptions = {}, parent?: HTMLElement): HTMLElement => {
    const role = o.role ?? "body";
    const node = plateEl("span", `kp-text kp-text--${role}${o.align ? ` kp-text--${o.align}` : ""} ${cls}`, parent);
    node.textContent = str;
    node.dataset.uicText = str;
    node.dataset.uicFits = "1";
    node.dataset.uicMinPx = String(MIN_TEXT_PX);
    node.style.setProperty("--kp-size", `calc(${o.size ?? 26} * var(--d))`);
    node.style.setProperty("--kp-line", `calc(${o.line ?? 32} * var(--d))`);
    node.style.setProperty("--kp-min-px", `${MIN_TEXT_PX}px`);
    if (o.color !== undefined) node.style.setProperty("--kp-ink", o.color);
    return node;
};

/**
 * The one focus writer (AD-13, AD-14): it marks exactly the cursor element and writes the focus edge token. A decoration of the same
 * cursor (blade, ENTER hint, orb, bracket) never calls this, so layout().focus counts cursors, not pieces.
 */
export function focus<T extends HTMLElement>(el: T, o: KitFocusOptions = {}): T {
    el.dataset.uicFocus = o.cursor ?? "cursor";
    el.style.setProperty("--kp-focus-edge", o.edge ?? "var(--c-focus-edge)");
    if (o.pulse !== undefined) el.style.setProperty("--kp-focus-pulse", typeof o.pulse === "number" ? focusPulse(o.pulse) : o.pulse);
    return el;
}

/** The game's 8-step focus pulse for palette rows 0 to 7; same numbers and same result as the legacy cyclePulse. */
export function focusPulse(row: number): string {
    const r = ((row | 0) % 8 + 8) % 8, t = r <= 4 ? r / 4 : (8 - r) / 4;
    const mix = (a: number, b: number) => Math.round(a + (b - a) * t);
    const hex = (n: number) => n.toString(16).padStart(2, "0");
    return `#${hex(mix(0xf5, 0xfc))}${hex(mix(0x9e, 0xd3))}${hex(mix(0x0b, 0x4d))}`;
}

/** KP-1: one plate filler. Shape, tone and the money plate are options; the money model is composed here only. */
export function plateFiller(o: KitPlateOptions = {}): HTMLElement {
    const shape = o.shape ?? "plate", tone = o.tone ?? "base";
    const root = plateEl("div", `kp-part kp-plate kp-shape--${shape} kp-tone--${tone}${o.money ? " kp-money" : ""}`);
    plateEl("div", "kp-plate__edge", root);
    plateEl("div", "kp-plate__body", root);
    if (o.money) {
        plateText(o.money.amount, "kp-money__amount", { role: "number", size: 34, line: 62, align: "right" }, root);
        plateText(o.money.unit, "kp-money__unit", { role: "label", size: 22, line: 62, align: "right" }, root);
    }
    return root;
}

/** KP-2: one row filler. Rest, focus and empty are options; the focus look and its decorations are built only here. */
export function bladeRow(o: KitRowOptions = {}): HTMLElement {
    const focusRow = !!o.focus && !o.empty;
    const root = plateEl("div", `kp-part kp-row ${o.empty ? "kp-row--empty" : focusRow ? "kp-row--focus" : "kp-row--plain"}`);
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    if (o.arc !== undefined) root.style.setProperty("--kp-arc", o.arc === 0 ? "0" : `calc(${o.arc} * var(--d))`);
    plateEl("div", "kp-row__edge", root);
    const body = plateEl("div", "kp-row__body", root);
    if (!o.empty) {
        if (o.label !== undefined) plateText(o.label, "kp-row__label", { role: "label", size: focusRow ? 28 : 19, line: focusRow ? 52 : 38 }, body);
        if (focusRow) {
            plateText(o.hint ?? "ENTER", "kp-row__hint", { role: "number", size: 12, line: 52, align: "right" }, body);
            plateSvg("kp-row__orb", ORB_SVG, root);
            plateSvg("kp-row__bracket", BRACKET_SVG, root);
        }
    }
    return focusRow ? focus(root, { pulse: o.pulse }) : root;
}

/** KP-3: one cursor filler. The pose comes from the game's cursor token; a hidden pose is no element. */
export function cursorPart(o: KitCursorOptions = {}): HTMLElement | null {
    const pose = CURSOR_POSES[o.pose ?? "[enter]"] ?? CURSOR_POSES["[enter]"];
    if (o.hidden || !pose || pose.hidden) return null;
    const root = plateEl("div", `kp-part kp-cursor kp-cursor--${o.ink ?? "gold"}`);
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    root.style.setProperty("--kp-pose-sx", String(pose.sx));
    root.style.setProperty("--kp-pose-sy", String(pose.sy));
    plateSvg("kp-cursor__orb", ORB_SVG, root);
    plateSvg("kp-cursor__bracket", BRACKET_SVG, root);
    plateSvg("kp-cursor__chevron", chevronSvg(o.ink === "dark" ? "var(--c-focus-ledge)" : "var(--c-live)"), root);
    return focus(root);
}

/** KP-4: one caption and title filler. The sentence, the title flag, the edge colour and the page-key chips are options. */
export function captionPart(o: KitCaptionOptions): HTMLElement {
    const root = plateEl("div", `kp-part ${o.title ? "kp-title" : "kp-caption"}`);
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    if (o.edge !== undefined) root.style.setProperty("--kp-caption-edge", o.edge);
    if (o.title) {
        const plate = plateFiller({ shape: "plate", tone: "live" });
        plate.className += " kp-title__plate";
        root.appendChild(plate);
        plateText(o.text, "kp-title__text", { role: "label", size: 24, line: 34 }, root);
        plateEl("div", "kp-title__underline", root);
    } else {
        plateText(o.text, "kp-caption__text", { role: "label", size: 15, line: 20 }, root);
        for (const key of o.keys ?? []) {
            const page = /^[0-9]+\/[0-9]+$/.test(key);
            const chip = plateEl("span", `kp-chip${page ? " kp-chip--page" : ""}`, root);
            plateText(key, "kp-chip__text", { role: "number", size: 11, line: 22, align: "center" }, chip);
        }
    }
    return root;
}

/** The rest-text part: every run the caller did not use, once, at the game's own run. No game text is dropped. */
export function restText(runs: readonly KitRun[], used: ReadonlySet<KitRun>, o: KitRestOptions = {}): HTMLElement {
    const root = plateEl("div", "kp-part kp-rest");
    for (const run of runs) {
        if (used.has(run) || run.text === "" || isCursorToken(run.text)) continue;
        plateText(run.text, "kp-rest__run", { role: o.role ?? "body", size: o.size ?? 26, line: o.line ?? 32, color: o.color }, root);
    }
    return root;
}

/** A rect in the mock's design px (3 per native px). */
export interface KitPartRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** The three bar families of the C9 parts page. */
export type KitBarTone = "hp" | "mp" | "stat";

/** A bar model: the game's two numbers, as the model hands them; the kit computes the ratio, the model never stores it. */
export interface KitBarModel {
    value: number;
    max: number;
    rect?: KitPartRect | undefined;
}

/** KP-5 options: 10 notches on a long HP bar, a slanted stat bar, an enemy bar that fills from the right. */
export interface KitBarOptions {
    tone?: KitBarTone | undefined;
    segments?: number | undefined;
    slant?: number | undefined;
    dir?: "ltr" | "rtl" | undefined;
    key?: string | undefined;
}

/** The three dial sizes the spec names: the small card ring, the parts-page ring and the big battle dial. */
export type KitDialSize = "card" | "parts" | "dial";

/** A dial model: HP and MP as the game's numbers; the kit computes both ratios. */
export interface KitDialModel {
    hp: number;
    maxHp: number;
    mp: number;
    maxMp: number;
    rect?: KitPartRect | undefined;
}

/** KP-6 options: the ring size, the innermost DV arc (battle only) and a part key. */
export interface KitDialOptions {
    size?: KitDialSize | undefined;
    dv?: number | undefined;
    key?: string | undefined;
}

/** A crest model: the element name, and the optional label and value the game drew round the badge. */
export interface KitCrestModel {
    element: string;
    label?: string | undefined;
    value?: string | undefined;
    rect?: KitPartRect | undefined;
}

/** KP-7 options: the part key only; element, label and value are the model's own options. */
export interface KitCrestOptions {
    key?: string | undefined;
}

/** The three keycap states of the C9 parts page. `on` is lit, never focused. */
export type KitKeycapState = "on" | "off" | "empty";
/** The three key widths: a name-entry letter, a word key and a pad hint. */
export type KitKeycapWidth = "letter" | "word" | "pad";

/** A keycap model: the game's token (or a literal letter) and its state. */
export interface KitKeycapModel {
    token?: string | undefined;
    text?: string | undefined;
    state?: KitKeycapState | undefined;
    width?: KitKeycapWidth | undefined;
    focus?: boolean | undefined;
    key?: string | undefined;
    rect?: KitPartRect | undefined;
}

const kpBarsDp = (dp: number): string => `calc(${dp} * var(--d))`;

const kpBarsEl = (tag: string, cls: string, parent?: HTMLElement): HTMLElement => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (parent) parent.appendChild(node);
    return node;
};

const kpBarsBox = (node: HTMLElement, r: KitPartRect): void => {
    node.style.setProperty("left", kpBarsDp(r.x));
    node.style.setProperty("top", kpBarsDp(r.y));
    node.style.setProperty("width", kpBarsDp(r.w));
    node.style.setProperty("height", kpBarsDp(r.h));
};

const kpBarsText = (str: string, cls: string, sizeDp: number, lineDp: number, parent: HTMLElement): HTMLElement => {
    const node = kpBarsEl("span", cls, parent);
    node.textContent = str;
    node.dataset.uicText = str;
    node.dataset.uicFits = "1";
    node.dataset.uicMinPx = String(MIN_TEXT_PX);
    node.style.setProperty("--kp-size", String(sizeDp));
    node.style.setProperty("--kp-line", String(lineDp));
    node.style.setProperty("--kp-min-px", String(MIN_TEXT_PX));
    return node;
};

const kpBarsRatio = (value: number, max: number): number => {
    if (!(max > 0)) return 0;
    return Math.max(0, Math.min(1, value / max));
};

/** KP-5: the HP, MP or stat bar. The trough is recessed; the fill ratio comes from the two numbers; `segments` adds one notch
 *  element per segment (10 on a long HP bar). `slant` tilts a stat bar; `dir: "rtl"` anchors an enemy fill to the right. */
export function kitBar(model: KitBarModel, o: KitBarOptions = {}): HTMLElement {
    const tone = o.tone ?? "hp", r = kpBarsRatio(model.value, model.max);
    const segments = Math.max(0, Math.floor(o.segments ?? 0));
    const root = kpBarsEl("div", `kp-part kp-bar kp-bar--${tone}`);
    if (o.dir === "rtl") root.className += " kp-bar--rtl";
    if (o.slant !== undefined) {
        root.className += " kp-bar--slanted";
        root.style.setProperty("--kp-slant", String(o.slant));
    }
    root.dataset.uicPart = "bars";
    root.dataset.uicTone = tone;
    root.dataset.uicRatio = String(r);
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    if (model.rect !== undefined) kpBarsBox(root, model.rect);
    const track = kpBarsEl("div", "kp-bar__track", root);
    const fill = kpBarsEl("div", "kp-bar__fill", track);
    fill.style.setProperty("--kp-fill", `${r * 100}%`);
    if (segments > 0) {
        root.dataset.uicSegs = String(segments);
        for (let i = 0; i < segments; i++) {
            const notch = kpBarsEl("div", "kp-bar__notch", track);
            notch.style.setProperty("--kp-notch", `${(i + 1) / segments * 100}%`);
        }
    }
    return root;
}

const DIAL_SIZES: Readonly<Record<KitDialSize, number>> = Object.freeze({ card: 104, parts: 150, dial: 236 });

/** KP-6: the party ring gauge. HP is the outer tube and MP the inner one; both ratios are computed here from the numbers, never
 *  stored in a model. The root carries `data-uic-native` (kind `icon`) so `check()` can measure the ring. */
export function kitDial(model: KitDialModel, o: KitDialOptions = {}): HTMLElement {
    const size = DIAL_SIZES[o.size ?? "card"];
    const hp = kpBarsRatio(model.hp, model.maxHp), mp = kpBarsRatio(model.mp, model.maxMp);
    const rect = model.rect ?? { x: 0, y: 0, w: size, h: size };
    const root = kpBarsEl("div", `kp-part kp-dial kp-dial--${o.size ?? "card"}`);
    root.dataset.uicPart = "dial";
    root.dataset.uicNative = JSON.stringify(rect);
    root.dataset.uicKind = "icon";
    root.dataset.uicHp = String(hp);
    root.dataset.uicMp = String(mp);
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    if (model.rect !== undefined) kpBarsBox(root, model.rect);
    else {
        root.style.setProperty("width", kpBarsDp(size));
        root.style.setProperty("height", kpBarsDp(size));
    }
    kpBarsEl("div", "kp-dial__rim", root);
    const arc = (cls: string, value: number, name: string): HTMLElement => {
        const node = kpBarsEl("div", `kp-dial__arc kp-dial__arc--${cls}`, root);
        node.dataset.uicArc = name;
        node.dataset.uicRatio = String(value);
        node.style.setProperty("--kp-arc", `${value * 100}%`);
        return node;
    };
    const hpArc = arc("hp", hp, "hp");
    hpArc.style.setProperty("--kp-el", "var(--c-hp)");
    const mpArc = arc("mp", mp, "mp");
    mpArc.style.setProperty("--kp-el", "var(--c-mpbar)");
    if (o.dv !== undefined) {
        const dv = Math.max(0, Math.min(1, o.dv));
        const dvArc = arc("dv", dv, "dv");
        dvArc.style.setProperty("--kp-el", "var(--c-dv)");
    }
    kpBarsEl("div", "kp-dial__core", root);
    return root;
}

const ELEMENT_TOKENS: Readonly<Record<string, string>> = Object.freeze({
    fire: "var(--c-el-fire)", water: "var(--c-el-water)", ice: "var(--c-el-ice)", wind: "var(--c-el-wind)",
    thunder: "var(--c-el-thunder)", machine: "var(--c-el-machine)", dark: "var(--c-el-dark)",
});

/** The colour token of an element: a bare name becomes its `--c-el-*` token; a token already handed in is kept. */
export const elementToken = (element: string): string => ELEMENT_TOKENS[element] ?? `var(--c-el-${element})`;

/** KP-7: the element crest. The hex badge, its deep body, the glowing diamond, the label and the value are the model's options. */
export function kitCrest(model: KitCrestModel, o: KitCrestOptions = {}): HTMLElement {
    const root = kpBarsEl("div", "kp-part kp-crest");
    root.dataset.uicPart = "crest";
    root.dataset.uicElement = model.element;
    if (o.key !== undefined) root.dataset.uicKey = o.key;
    if (model.rect !== undefined) kpBarsBox(root, model.rect);
    root.style.setProperty("--kp-el", elementToken(model.element));
    kpBarsEl("div", "kp-crest__edge", root);
    kpBarsEl("div", "kp-crest__body", root);
    kpBarsEl("div", "kp-crest__gem", root);
    if (model.label !== undefined && model.label !== "") kpBarsText(model.label, "kp-crest__label", 12, 34, root);
    if (model.value !== undefined && model.value !== "") kpBarsText(model.value, "kp-crest__value", 20, 34, root);
    return root;
}

const KEY_GLYPHS: Readonly<Record<string, string>> = Object.freeze({
    "[triangle]": "\u25B3", "[circle]": "\u25CB", "[cross]": "\u00D7", "[square]": "\u25A1", "[enter]": "\u21B5",
});

/** The keycap letter: a known pad token becomes its glyph; anything else is shown as it was handed in. */
export const keyGlyph = (token: string): string => KEY_GLYPHS[token] ?? token.replace(/^\[|\]$/g, "");

const keyWidth = (m: KitKeycapModel): KitKeycapWidth => {
    if (m.width !== undefined) return m.width;
    const token = m.token ?? "";
    return /^\[[a-z]+\]$/i.test(token) || /^[^A-Za-z0-9]{1,2}$/.test(token) ? "pad" : "letter";
};

const KEY_SIZES: Readonly<Record<KitKeycapWidth, Readonly<{ w: number; h: number; size: number; line: number; }>>> = Object.freeze({
    letter: Object.freeze({ w: 38, h: 50, size: 26, line: 48 }),
    word: Object.freeze({ w: 100, h: 44, size: 20, line: 42 }),
    pad: Object.freeze({ w: 32, h: 28, size: 15, line: 26 }),
});

/** KP-8: one keycap. The state (on, off, empty), the width (letter, word, pad) and `focus` (the name-entry cursor key) are
 *  options. A key in state `on` is lit, not focused: only `focus: true` marks it, through the one focus function of story 3.4. */
export function kitKeycap(model: KitKeycapModel): HTMLElement {
    const state: KitKeycapState = model.state ?? "off";
    const width = keyWidth(model), sizes = KEY_SIZES[width];
    const root = kpBarsEl("div", `kp-part kp-key kp-key--${state} kp-key--${width}`);
    root.dataset.uicPart = "keycap";
    root.dataset.uicState = state;
    if (model.key !== undefined) root.dataset.uicKey = model.key;
    const rect = model.rect ?? { x: 0, y: 0, w: sizes.w, h: sizes.h };
    if (model.rect !== undefined) kpBarsBox(root, model.rect);
    else {
        root.style.setProperty("width", kpBarsDp(rect.w));
        root.style.setProperty("height", kpBarsDp(rect.h));
    }
    kpBarsEl("div", "kp-key__body", root);
    if (state !== "empty") {
        const str = model.text ?? keyGlyph(model.token ?? "");
        if (str !== "") kpBarsText(str, "kp-key__text", sizes.size, sizes.line, root);
    }
    if (model.focus === true) focus(root);
    return root;
}

/** The two numbers a filler needs: page px per native px and the one stage fit. */
export interface ListGeom {
    s: number;
    fit: Fit;
}

const COL_L = 248, COL_R = 660;

/** The left edge of a column (the C3 mock has two, 248 and 660 design px). */
const colX = (i: number): number => (i >= 1 ? COL_R : COL_L);

// KP-13's C3 sizes (design px, design/render/C3.html). One table, read by the fillers and by tests.
export const KP13 = Object.freeze({
    win: Object.freeze({ x: -6, y: 96, w: 1292, headH: 88, rowH: 40 }),
    tab: Object.freeze({ x: 300, y: 50, w: 300, h: 42 }),
    cap: Object.freeze({ x: 236, y: 60 }),
    word: Object.freeze({ x: 560, w: 700, h: 150 }),
    cols: Object.freeze([COL_L, COL_R]),
    cellW: 372,
    cellH: 32,
    firstTop: 116,
    pitch: 40,
    focusDx: 22,
    focusW: 396,
    focusH: 44,
    focusLift: 6,
    icon: 26,
    iconIn: 20,
    iconInOn: 26,
    iconTop: 4,
    iconTopOn: 9,
    chip: Object.freeze({ w: 40, h: 26, y: 4, l1: 300, r1: 940 }),
    count: Object.freeze({ x: 536, y: 0, w: 200, h: 34 }),
    pagerFromBottom: 58,
    strip: Object.freeze({ x: 196, w: 1096, h: 56, gap: 12 }),
    priceRight: 1170,
    unitX: 1182,
    money: Object.freeze({ x: 880, y: 50, w: 412, h: 42 }),
    moneyAmountRight: 1130,
    moneyUnitX: 1142,
});

/** One item cell of a page: the column and row fix its slot, so a short last page leaves the rest dim and unmoved. */
export interface PagedCell {
    name: string;
    numbers?: readonly string[];
    focus?: boolean;
    column?: number;
    row?: number;
}

/** The page counter and its two shoulder chips. A chip exists only where the game draws that arrow. */
export interface PagedPager {
    page: number;
    total: number;
    l1?: boolean;
    r1?: boolean;
}

/** The item strip: a name, two labels, two numbers, and (the shop) a price and its unit. */
export interface PagedStrip {
    name: string;
    labels: readonly string[];
    numbers: readonly string[];
    price?: string;
    unit?: string;
}

/** The shop's BIT plate (the KP-1 money option). */
export interface PagedMoney {
    amount: string;
    unit?: string;
}

/** What a paged list page shows. Options: rows, columns, shop price (money + strip price). */
export interface PagedListModel {
    rows: number;
    columns?: number;
    title?: string;
    caption?: string;
    word?: string;
    cells: readonly PagedCell[];
    pager?: PagedPager | null;
    strip?: PagedStrip | null;
    money?: PagedMoney | null;
}

/** A grid cursor: its corners, and the cell frame the corners sit on (which never carries the focus mark). */
export interface CellGridCursor {
    rect: UiRect;
    cell?: UiRect;
    colour?: string;
}

/** What a cell grid page shows. The game's art stays pixel on the art canvas; these are the kit frames round it. */
export interface CellGridModel {
    frames?: readonly UiRect[];
    empties?: readonly UiRect[];
    connectors?: readonly UiRect[];
    cursors?: readonly CellGridCursor[];
}

/** design px -> the native rect of an art slot: one call, kit.slot() (AD-7), so JS and CSS read the same numbers. */
export const slotOf = (r: DpRect, fit: Fit): UiRect => slot(r, fit);

/** The icon slot of a cell in design px (focus pushes the cell out, so the icon follows it). */
export function iconDp(cell: PagedCell, index: number, columns: number): DpRect {
    const column = cell.column ?? index % columns;
    const row = cell.row ?? Math.floor(index / columns);
    const left = colX(column);
    const on = !!cell.focus;
    return {
        x: left + (on ? KP13.focusDx : 0) + (on ? KP13.iconInOn : KP13.iconIn),
        y: KP13.firstTop + KP13.pitch * row - (on ? KP13.focusLift : 0) + (on ? KP13.iconTopOn : KP13.iconTop),
        w: KP13.icon,
        h: KP13.icon,
    };
}

/** One page-px box from a native rect. The outer boxes are whole page px (AD-5). */
function boxOf(r: UiRect, g: ListGeom) {
    const left = Math.floor(r.x * g.s), top = Math.floor(r.y * g.s);
    return { left, top, right: Math.round((r.x + r.w) * g.s), bottom: Math.round((r.y + r.h) * g.s), width: Math.round((r.x + r.w) * g.s) - left, height: Math.round((r.y + r.h) * g.s) - top };
}

/** The geometry parts.js needs for one element at a native rect. */
function geomOf(r: UiRect, g: ListGeom): PartGeom {
    return { rect: boxOf(r, g), ed: edges(g.s), sx: 1, sy: 1 };
}

/** Build one descriptor at `r` and append it to `root`. */
function mount(root: HTMLElement, desc: UiPart, r: UiRect, g: ListGeom): HTMLElement {
    const el = buildPart(desc, geomOf(r, g));
    root.appendChild(el);
    return el;
}

/** An art-slot marker: the element check() measures against its declared native rect. It paints nothing. */
function marker(root: HTMLElement, key: string, r: UiRect, g: ListGeom): HTMLElement {
    const el = document.createElement("div");
    const b = boxOf(r, g);
    el.className = "uic-part uic-kit-slot";
    el.dataset.uicKey = key;
    el.dataset.uicKind = "icon";
    el.dataset.uicNative = JSON.stringify(r);
    el.style.position = "absolute";
    el.style.left = `${b.left}px`;
    el.style.top = `${b.top}px`;
    el.style.width = `${b.width}px`;
    el.style.height = `${b.height}px`;
    root.appendChild(el);
    return el;
}

/**
 * The focused cell: the mock's amber blade, marked by story 3.4's one focus writer. The blade is the only element marked, so a
 * focused cell counts as ONE cursor and its name, icon and numbers never count again.
 */
function focusPlate(root: HTMLElement, key: string, r: UiRect, g: ListGeom): HTMLElement {
    return focus(mount(root, plate(key, "cell", r, ID, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }), r, g));
}

/** The dim plate of a slot with nothing in it. */
function emptyCellPlate(root: HTMLElement, key: string, r: UiRect, g: ListGeom, shape = "cp") {
    mount(root, plate(key, "cellEmpty", r, ID, { shape, edge: "var(--c-empty-edge)", body: "var(--c-empty-body)", shadow: 0 }), r, g);
}

/** The page counter and its chips: "n / m" in one element, an L1 / R1 chip only where the game draws that arrow. */
function pager(root: HTMLElement, model: PagedPager, top: number, g: ListGeom) {
    const f = g.fit;
    mount(root, textPart("pager.text", "number", `${model.page} / ${model.total}`, slotOf({ x: KP13.count.x, y: top, w: KP13.count.w, h: KP13.count.h }, f), 24, KP13.count.h, { align: "center", color: "var(--c-ink)" }), slotOf({ x: KP13.count.x, y: top, w: KP13.count.w, h: KP13.count.h }, f), g);
    const chips: readonly (readonly [string, number, boolean | undefined])[] = [
        ["L1", KP13.chip.l1, model.l1],
        ["R1", KP13.chip.r1, model.r1],
    ];
    for (const [id, x, on] of chips) {
        if (!on) continue;
        const chip = slotOf({ x, y: top + KP13.chip.y, w: KP13.chip.w, h: KP13.chip.h }, f);
        mount(root, plate(`pager.${id}`, "pageChip", chip, ID, { shape: "chip", edge: "var(--c-key-edge)", body: "var(--c-key-body)", shadow: 0, layer: "over" }), chip, g);
        mount(root, textPart(`pager.${id}.t`, "number", id, chip, 12, KP13.chip.h, { align: "center", color: "var(--c-key-ink)" }), chip, g);
    }
}

/** The item strip: a name, two labels, two numbers and (the shop) a price plus its unit, every one its own text element. */
function strip(root: HTMLElement, model: PagedStrip, top: number, g: ListGeom) {
    const f = g.fit, H = KP13.strip.h;
    mount(root, plate("strip.plate", "detail", slotOf({ x: KP13.strip.x, y: top, w: KP13.strip.w, h: H }, f), ID, { shape: "cp", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), slotOf({ x: KP13.strip.x, y: top, w: KP13.strip.w, h: H }, f), g);
    const name = slotOf({ x: 270, y: top, w: 340, h: H }, f);
    mount(root, textPart("strip.name", "label", model.name, name, 22, H, { spacing: 0.44, maxDp: 340, minPx: 8 }), name, g);
    const labels = model.labels.slice(0, 2), numbers = model.numbers.slice(0, 2);
    labels.forEach((label, k) => {
        const r = slotOf({ x: k ? 860 : 640, y: top, w: 160, h: H }, f);
        mount(root, textPart(`strip.l${k}`, "label", label.toUpperCase(), r, 15, H, { color: "var(--c-dim-label)", spacing: 3, cls: "uic-plain", maxDp: 160, minPx: 8 }), r, g);
    });
    numbers.forEach((number, k) => {
        const r = slotOf({ x: (k ? 1030 : 810) - 120, y: top, w: 120, h: H }, f);
        mount(root, textPart(`strip.n${k}`, "number", number, r, 26, H, { align: "right", color: k ? "var(--c-gold)" : "var(--c-ink)", maxDp: 120, minPx: 8 }), r, g);
    });
    if (model.price != null) {
        const r = slotOf({ x: KP13.priceRight - 130, y: top, w: 130, h: H }, f);
        mount(root, textPart("strip.price", "number", model.price, r, 26, H, { align: "right", color: "var(--c-gold)", maxDp: 130, minPx: 8 }), r, g);
    }
    if (model.unit != null) {
        const r = slotOf({ x: KP13.unitX, y: top, w: 90, h: H }, f);
        mount(root, textPart("strip.unit", "label", model.unit, r, 15, H, { color: "var(--c-dim-label)", spacing: 3, cls: "uic-plain", maxDp: 90, minPx: 8 }), r, g);
    }
}

/** The shop's BIT plate: the KP-1 filler's `money` option, built once by story 3.4 (never a second money builder). */
function money(root: HTMLElement, model: PagedMoney, g: ListGeom) {
    const M = KP13.money, el = plateFiller({ money: { amount: model.amount, unit: model.unit ?? "" } });
    const b = boxOf(slotOf({ x: M.x, y: M.y, w: M.w, h: M.h }, g.fit), g);
    el.style.position = "absolute";
    el.style.left = `${b.left}px`;
    el.style.top = `${b.top}px`;
    el.style.width = `${b.width}px`;
    el.style.height = `${b.height}px`;
    root.appendChild(el);
}

/** KP-13: the list window, its two-column cells (focus on one), the pager and the item strip. */
export function fillKP13(model: PagedListModel, g: ListGeom, root: HTMLElement = document.createElement("div")): HTMLElement {
    const f = g.fit, cols = Math.max(1, Math.min(2, model.columns ?? 2));
    const winH = KP13.win.headH + KP13.win.rowH * model.rows, winBottom = KP13.win.y + winH, pagerTop = winBottom - KP13.pagerFromBottom;
    root.className = "uic-part uic-kp13";
    root.style.position = "absolute";
    root.style.left = "0px";
    root.style.top = "0px";
    const win = slotOf({ x: KP13.win.x, y: KP13.win.y, w: KP13.win.w, h: winH }, f);
    mount(root, plate("lw.plate", "listWindow", win, ID, { shape: "ch", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), win, g);
    if (model.word) {
        const w = slotOf({ x: KP13.word.x, y: KP13.win.y + winH / 2, w: KP13.word.w, h: KP13.word.h }, f);
        mount(root, typeWord("lw.type", model.word, w, ID, 150, null, false, true), w, g);
    }
    if (model.caption) {
        const c = slotOf({ x: KP13.cap.x, y: KP13.cap.y, w: 140, h: 20 }, f);
        mount(root, textPart("lw.caption", "label", model.caption, c, 14, 20, { color: "var(--c-caption)", spacing: 5.9, cls: "uic-plain", minPx: 8 }), c, g);
    }
    if (model.title) {
        const tab = slotOf({ x: KP13.tab.x, y: KP13.tab.y, w: KP13.tab.w, h: KP13.tab.h }, f);
        mount(root, plate("tab.plate", "tab", tab, ID, { shape: "bl", edge: "var(--c-focus)", body: null, shadow: 7 }), tab, g);
        const title = slotOf({ x: KP13.tab.x + 26, y: KP13.tab.y, w: KP13.tab.w - 44, h: KP13.tab.h }, f);
        mount(root, textPart("tab.text", "label", model.title, title, 26, KP13.tab.h, { color: "var(--c-gold)", spacing: 0.5, maxDp: KP13.tab.w - 52, minPx: 8, cls: "uic-on-focus" }), title, g);
    }
    const used = new Set<string>();
    model.cells.forEach((cell, index) => {
        const column = Math.max(0, Math.min(cols - 1, cell.column ?? index % cols));
        const row = Math.max(0, cell.row ?? Math.floor(index / cols));
        used.add(`${column},${row}`);
        const on = !!cell.focus, left = colX(column) + (on ? KP13.focusDx : 0);
        const rect = slotOf({ x: left, y: KP13.firstTop + KP13.pitch * row - (on ? KP13.focusLift : 0), w: on ? KP13.focusW : KP13.cellW, h: on ? KP13.focusH : KP13.cellH }, f);
        const key = `cell${column}.${row}`;
        if (on) focusPlate(root, key, rect, g);
        else mount(root, plate(key, "cell", rect, ID, { shape: "cp", edge: "var(--c-edge)", body: "var(--c-body)", shadow: 5 }), rect, g);
        marker(root, `${key}.icon`, slotOf(iconDp({ ...cell, column, row }, index, cols), f), g);
        const top = KP13.firstTop + KP13.pitch * row - (on ? KP13.focusLift : 0), nameX = on ? 66 : 58;
        const name = slotOf({ x: left + nameX, y: top, w: (on ? KP13.focusW : KP13.cellW) - nameX - 100, h: on ? KP13.focusH : KP13.cellH }, f);
        mount(root, textPart(`${key}.name`, "label", cell.name, name, on ? 24 : 18, on ? KP13.focusH : KP13.cellH, { color: on ? "var(--c-gold)" : null, spacing: on ? 0.48 : 0.36, maxDp: (on ? KP13.focusW : KP13.cellW) - nameX - 110, minPx: 8, cls: on ? "uic-on-focus" : undefined }), name, g);
        (cell.numbers ?? []).forEach((number, k) => {
            const r = slotOf({ x: left + (on ? KP13.focusW : KP13.cellW) - 110, y: top, w: 90, h: on ? KP13.focusH : KP13.cellH }, f);
            mount(root, textPart(`${key}.n${k}`, "number", number, r, on ? 22 : 18, on ? KP13.focusH : KP13.cellH, { align: "right", color: on ? "var(--c-gold)" : "var(--c-ink)", maxDp: 90, minPx: 8, cls: on ? "uic-on-focus" : undefined }), r, g);
        });
    });
    for (let row = 0; row < model.rows; row++) for (let column = 0; column < cols; column++) {
        if (used.has(`${column},${row}`)) continue;
        emptyCellPlate(root, `cell.empty${column}.${row}`, slotOf({ x: colX(column), y: KP13.firstTop + KP13.pitch * row, w: KP13.cellW, h: KP13.cellH }, f), g);
    }
    if (model.pager) pager(root, model.pager, pagerTop, g);
    if (model.money) money(root, model.money, g);
    if (model.strip) strip(root, model.strip, winBottom + KP13.strip.gap, g);
    return root;
}

/** KP-18: the grid frames under the game's art, the empty cells, the connector lines and the cursor corners. */
export function fillKP18(model: CellGridModel, g: ListGeom, root: HTMLElement = document.createElement("div")): HTMLElement {
    root.className = "uic-part uic-kp18";
    root.style.position = "absolute";
    root.style.left = "0px";
    root.style.top = "0px";
    for (const [i, r] of (model.frames ?? []).entries()) mount(root, plate(`gf${i}`, "gridFrame", r, ID, { shape: "chip", edge: "var(--c-line)", shadow: 4 }), r, g);
    for (const [i, r] of (model.empties ?? []).entries()) emptyCellPlate(root, `ge${i}`, r, g, "chip");
    for (const [i, r] of (model.connectors ?? []).entries()) mount(root, rule(`cn${i}`, { x: r.x, y: r.y + r.h / 2 - 1, w: r.w, h: 2 }, "var(--c-line)", ID, "under", "connector"), { x: r.x, y: r.y + r.h / 2 - 1, w: r.w, h: 2 }, g);
    for (const [i, cursor] of (model.cursors ?? []).entries()) {
        if (cursor.cell) mount(root, plate(`cb${i}.cell`, "gridFrame", cursor.cell, ID, { shape: "chip", edge: "var(--c-line)", shadow: 4 }), cursor.cell, g);
        const el = mount(root, corners(`cb${i}`, cursor.rect, cursor.colour ?? "var(--c-focus)", ID), cursor.rect, g);
        focus(el);
    }
    return root;
}

/** The one part table: exactly one filler per part, so a variant can never become a second function. */
export const KIT_PARTS = Object.freeze({
    "KP-1": plateFiller,
    "KP-2": bladeRow,
    "KP-3": cursorPart,
    "KP-4": captionPart,
    "rest-text": restText,
    "KP-5": kitBar,
    "KP-6": kitDial,
    "KP-7": kitCrest,
    "KP-8": kitKeycap,
    "KP-9": kitConfirm,
    "KP-10": kitMessage,
    "KP-11": kitPlaceCard,
    "KP-12": kitFooter,
    "KP-13": fillKP13,
    "KP-14": fillPartnerCard,
    "KP-15": fillSheet,
    "KP-16": fillWatermark,
    "KP-17": fillBackdrop,
    "KP-18": fillKP18,
});
