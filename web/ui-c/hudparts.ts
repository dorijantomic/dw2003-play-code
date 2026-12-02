// web/ui-c/hudparts.js -- look C kit: the battle HUD's own part builders (the mock's party dials, command wheel, enemy plate, turn spine, top-left plate
// and damage pop). parts.js delegates here. Everything is laid out in design px (the mock's 1440 x 900 canvas) times a unit read from the part's own box,
// so one set of numbers serves every window size. Built once; later fills only move the data (widths, classes), so CSS transitions and animations live on.
import type { PartGeom } from "./parts.js";
import type { UiDockPart, UiFoePart, UiPopPart, UiRingPart, UiSpinePart, UiTlPart } from "./types.js";

const SVGNS = 'xmlns="http://www.w3.org/2000/svg"';
/** A new element with a class, appended to `parent` when given. */
const mk = (cls: string, parent?: Element, tag = "div", text?: string): HTMLElement => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
};
/** A text element the checks can read back: `data-uic-text`, `data-uic-fits` (the box it lives in never clips it). */
const mkText = (cls: string, parent: Element, text: string, tag = "span"): HTMLElement => {
    const e = mk(cls, parent, tag, text);
    e.dataset.uicText = text; e.dataset.uicFits = "1";
    return e;
};
/** Set the text of an element made by mkText. */
const setText = (e: HTMLElement | null, text: string) => { if (!e) return; if (e.textContent !== text) e.textContent = text; e.dataset.uicText = text; };
const px = (n: number) => `${Math.round(n)}px`;
const box = (root: HTMLElement, g: PartGeom) => {
    const r = g.rect;
    root.style.position = "absolute"; root.style.left = px(r.left); root.style.top = px(r.top); root.style.width = px(r.width); root.style.height = px(r.height);
    root.dataset.uicRect = `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)},${Math.round(r.height)}`;
};
/** A native rect's page scale: page px per native px (the part's box over its native rect). */
const pageScale = (g: PartGeom, native: { w: number; } | undefined) => (native && native.w > 0 ? g.rect.width / native.w : g.ed.u);

// ---------------------------------------------------------------------------------------------------------- the party dial
/** One tick layer's geometry of the dial, in the dial's own viewBox units. */
interface DialShape {
    /** the viewBox side, and the box side in design px (the mock's dial size) */
    vb: number; size: number;
    outer: number; ticks: number; majorEvery: number; minor: number; major: number;
    hp: readonly [number, number]; mp: readonly [number, number]; dv: readonly [number, number] | null; core: number;
    spec: readonly [number, number]; tip: readonly [number, number, number];
}
/** The dial sizes: the mock's hud-PartyRadialHUD numbers (outer .455, HP .372 / .355, MP .304 / .278, DV .248, core .218 / .228 of the box) scaled to the viewBox. */
export const RING_SHAPE: Readonly<Record<string, DialShape> & { main: DialShape }> = Object.freeze<Record<string, DialShape> & { main: DialShape }>({
    main: { vb: 360, size: 222, outer: 163.8, ticks: 64, majorEvery: 8, minor: 7.3, major: 13.8, hp: [133.9, 17.8], mp: [109.4, 12.2], dv: [89.3, 6.5], core: 78.5, spec: [3.6, 2.6], tip: [7.8, 5.2, 5.2] },
    mini: { vb: 150, size: 122, outer: 68.25, ticks: 36, majorEvery: 6, minor: 5.5, major: 10.4, hp: [53.3, 8], mp: [41.7, 5.5], dv: null, core: 34.2, spec: [1.7, 1.4], tip: [3.7, 2.6, 0] },
});
/** The stroke-dasharray of an arc whose path is 100 long, for a fraction 0..1. */
export const arcDash = (f: number) => `${+(Math.min(1, Math.max(0, f)) * 100).toFixed(3)} 100`;
/** A point on a circle, angle in degrees from the top, clockwise. */
const polar = (c: number, r: number, deg: number): [number, number] => [c + r * Math.cos((deg - 90) * Math.PI / 180), c + r * Math.sin((deg - 90) * Math.PI / 180)];

/** Build the dial's inside once, then only move the arcs and tips. */
export function fillRing(root: HTMLElement, desc: UiRingPart, g: PartGeom) {
    const sh = RING_SHAPE[desc.variant] ?? RING_SHAPE.main, c = sh.vb / 2, k = sh.vb / sh.size, main = desc.variant === "main", id = `r${String(desc.key).replace(/[^a-z0-9]/gi, "")}`;
    ensurePointerTilt();
    root.className = `uic-part uic-ring uic-ring-${desc.variant}`;
    root.dataset.uicPart = desc.part;
    box(root, g);
    root.style.setProperty("--rk", `${+(g.rect.width / sh.size).toFixed(4)}px`);
    const strutKey = JSON.stringify(desc.struts ?? []);
    if (root.dataset.uicRingV !== desc.variant || root.dataset.uicStruts !== strutKey) {
        const circ = (cls: string, rad: number, w: number, extra = "") => `<circle class="${cls}" cx="${c}" cy="${c}" r="${+rad.toFixed(2)}" stroke-width="${+w.toFixed(2)}" fill="none" ${extra}/>`;
        const arc = (cls: string, rad: number, w: number, grad?: string, dy = 0) => circ(cls, rad, w, `pathLength="100" transform="${dy ? `translate(0 ${dy}) ` : ""}rotate(-90 ${c} ${c})" style="stroke-dasharray:0 100"${grad ? ` stroke="url(#${id}${grad})"` : ""}`);
        const svg = (inner: string, cls = "") => `<svg ${SVGNS} class="${cls}" viewBox="0 0 ${sh.vb} ${sh.vb}" aria-hidden="true">${inner}</svg>`;
        const stop = (o: number, v: string) => `<stop offset="${o}" style="stop-color:${v}"/>`;
        const defs = `<defs><linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="1">${stop(0, "var(--hp0)")}${stop(0.45, "var(--hp1)")}${stop(1, "var(--hp2)")}</linearGradient>`
            + `<linearGradient id="${id}m" x1="0" y1="1" x2="1" y2="0">${stop(0, "#6ce3ff")}${stop(0.5, "#00c8ff")}${stop(1, "#0088e0")}</linearGradient>`
            + `<linearGradient id="${id}d" x1="0" y1="0" x2="1" y2="0">${stop(0, "#ff5500")}${stop(0.6, "#ff8c00")}${stop(1, "#ffd000")}</linearGradient>`
            + `<radialGradient id="${id}c" cx=".36" cy=".28" r=".72">${stop(0, "#ffffff")}${stop(0.65, "#f5f9ff")}${stop(1, "#e2f1ff")}</radialGradient></defs>`;
        const tube = (cls: string, rad: number, w: number, grad: string, groove: string, specW: number) =>
            circ("groove", rad, w + 4 * k) + circ("trk", rad, w, `stroke="${groove}"`) + arc(`sf ${cls}s`, rad, w, undefined, 1.5 * k) + arc(`sf ${cls}`, rad, w, grad) + arc(`sf ${cls} sp`, rad - w * 0.18, specW);
        const dot = (cls: string, r: number, fill: string) => `<circle class="tip ${cls}" cx="${c}" cy="${c}" r="${+r.toFixed(2)}" fill="${fill}" style="opacity:0"/>`;
        // Concept B luminous concentric tubes: emerald HP outermost, electric cyan MP inside, fiery orange DV innermost, crisp white core dish
        let base = defs + tube("hp", sh.hp[0], sh.hp[1], "h", "rgba(13,43,122,.12)", sh.spec[0]) + dot("hpt", sh.tip[0], "#ffffff")
            + tube("mp", sh.mp[0], sh.mp[1], "m", "rgba(0,200,255,.16)", sh.spec[1]) + arc("sf mpx", sh.mp[0], sh.mp[1]) + dot("mpt", sh.tip[1], "#ffffff");
        if (sh.dv) base += circ("dvt", sh.dv[0], sh.dv[1]) + `<g class="uic-ring-dv">${arc("sf dv", sh.dv[0], sh.dv[1], "d")}</g>` + dot("dvt2", sh.tip[2], "#ffe000");
        base += `<circle class="disc" cx="${c}" cy="${c}" r="${sh.core}" fill="url(#${id}c)" stroke="rgba(0,200,255,.55)" stroke-width="${+(2 * k).toFixed(2)}"/>`;
        // Concept B clean double concentric electric-cyan outer ring (no busy watch-dial ticks or spinning radar gear)
        const ticks = `<circle cx="${c}" cy="${c}" r="${+(sh.outer + 2 * k).toFixed(2)}" fill="none" stroke="#00c8ff" stroke-width="${+((main ? 3 : 2.2) * k).toFixed(2)}"/>`
            + `<circle cx="${c}" cy="${c}" r="${+(sh.outer - 4 * k).toFixed(2)}" fill="none" stroke="rgba(0,200,255,.32)" stroke-width="${+((main ? 1.5 : 1.1) * k).toFixed(2)}"/>`;
        // Subtle clean sheen
        const cr = sh.core, [ax, ay] = [c - cr * 0.72, c - cr * 0.28], [bx, by] = [c + cr * 0.56, c - cr * 0.68];
        const gloss = `<path d="M ${ax.toFixed(2)} ${ay.toFixed(2)} A ${(cr * 0.88).toFixed(2)} ${(cr * 0.88).toFixed(2)} 0 0 1 ${bx.toFixed(2)} ${by.toFixed(2)}" fill="none" stroke="rgba(255,255,255,.7)" stroke-width="${+((main ? 2.4 : 1.6) * k).toFixed(2)}" stroke-linecap="round"/>`;
        // Clean electric-cyan dashed data links between main and reserve dials
        let struts = "";
        if (main) for (const q of desc.struts ?? []) {
            const L = Math.hypot(q.x, q.y) || 1, ux = q.x / L, uy = q.y / L, x0 = ux * sh.size * 0.4, y0 = uy * sh.size * 0.4, x1 = q.x - ux * q.r * 0.8, y1 = q.y - uy * q.r * 0.8, qx = (x0 + x1) / 2 - uy * L * 0.12, qy = (y0 + y1) / 2 + ux * L * 0.12;
            const d = `M ${x0.toFixed(1)} ${y0.toFixed(1)} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
            struts += `<path d="${d}" fill="none" stroke="rgba(255,255,255,.85)" stroke-width="4.5" stroke-linecap="round"/><path d="${d}" fill="none" stroke="#00c8ff" stroke-width="2" stroke-dasharray="5 5"/>`;
        }
        const SP = 330;
        root.innerHTML = (struts ? `<svg ${SVGNS} class="uic-ring-struts" style="left:calc(${-SP + sh.size / 2} * var(--rk));top:calc(${-SP + sh.size / 2} * var(--rk));width:calc(${2 * SP} * var(--rk));height:calc(${2 * SP} * var(--rk))" viewBox="${-SP} ${-SP} ${2 * SP} ${2 * SP}" aria-hidden="true">${struts}</svg>` : "") + `<div class="rg-sh"></div><div class="rg-wall"></div><div class="rg-bowl"></div>` + svg(base, "uic-ring-base") + svg(ticks, "uic-ring-ticks")
            + svg(gloss, "uic-ring-gloss");
        if (main) root.insertAdjacentHTML("beforeend", `<div class="uic-ring-pulse"></div>`);
        root.addEventListener("animationend", (e) => { const n = String(e.animationName); if (n.startsWith("uic-ring-pulse-")) delete root.dataset.pulse; else if (n.startsWith("uic-ring-hurt-")) delete root.dataset.hurt; });
        root.dataset.uicRingV = desc.variant;
        root.dataset.uicStruts = strutKey;
        root.dataset.uicMenu = desc.menu ? "1" : "0";
    }
    // the command menu closing (a command was confirmed) = one pulse out of the dial; the menu opening does nothing
    if (main && root.dataset.uicMenu === "1" && !desc.menu) root.dataset.pulse = root.dataset.pulse === "a" ? "b" : "a";
    root.dataset.uicMenu = desc.menu ? "1" : "0";
    const set = (cls: string, f: number) => { for (const e of root.querySelectorAll<SVGElement>(`.${cls}`)) e.style.strokeDasharray = arcDash(f); };
    // the tip of a tube: a bright bead where the arc ends (hidden when the arc is nearly empty)
    const tip = (cls: string, rad: number, f: number, min: number) => {
        const e = root.querySelector<SVGElement>(`.${cls}`);
        if (!e) return;
        const [x, y] = polar(c, rad, f * 360);
        e.setAttribute("cx", x.toFixed(2)); e.setAttribute("cy", y.toFixed(2)); e.style.opacity = f > min ? "1" : "0";
    };
    // the real HP the game holds (read-only): a drop is remembered for the damage number that pops when the game's line appears
    if (main && desc.real != null) {
        const now = performance.now(), pr = root.dataset.uicReal === undefined ? null : Number(root.dataset.uicReal), pe = root.dataset.uicEReal === undefined ? null : Number(root.dataset.uicEReal);
        if (pr !== null && desc.real < pr) { root.dataset.dropP = String(pr - desc.real); root.dataset.dropPT = String(now); }
        if (pe !== null && desc.eReal !== undefined && desc.eReal < pe) { root.dataset.dropE = String(pe - desc.eReal); root.dataset.dropET = String(now); }
        root.dataset.uicReal = String(desc.real); root.dataset.uicEReal = String(desc.eReal);
    }
    // a drop of the shown HP = one short hurt shake of the whole dial (CSS, restarts only when the last one ended)
    const hpPrev = root.dataset.uicHp === undefined ? null : Number(root.dataset.uicHp);
    if (main && hpPrev !== null && desc.hp < hpPrev - 0.0005 && !root.dataset.hurt) root.dataset.hurt = "a";
    const mpLeft = desc.mpPrev ?? null, prev = mpLeft !== null;       // the MP a technique would spend: the arc shows what is left, the lost part glows
    const mpShown = mpLeft ?? desc.mp;
    set("mpx", prev ? desc.mp : 0); set("hp", desc.hp); set("hps", desc.hp); set("mp", mpShown); set("mps", mpShown); set("dv", desc.dv);
    tip("hpt", sh.hp[0], desc.hp, 0.03); tip("mpt", sh.mp[0], mpShown, 0.03); if (sh.dv) tip("dvt2", sh.dv[0], desc.dv, 0.04);
    root.classList.toggle("act", !!desc.act); root.classList.toggle("prev", prev);
    root.dataset.uicHp = String(desc.hp); root.dataset.uicMp = String(desc.mp); root.dataset.uicDv = String(desc.dv);
    root.classList.toggle("full", !!desc.dvFull);
    root.dataset.hpState = desc.hp < 0.25 ? "low" : desc.hp < 0.5 ? "mid" : "ok";      // the enemy bar's thresholds (battlehud foeState); ring.css recolours the HP tube
    root.classList.toggle("down", !!desc.down);
}

// ---------------------------------------------------------------------------------------------------------- the command wheel
/** The mock's wheel numbers (hud-CommandArcMenu), design px in the wheel's own 580 x 360 box. */
export const WHEEL = Object.freeze({ w: 580, h: 360, radius: 232, cx: 18, cy: 186, step: 16.5, tilt: [14, 7] as const, perspective: 780, rail: 360, railZ: -44, listX: 148, listY: 92 });
/** The wheel's offset of command `i` from the focused one, wrapped to -3 .. 3 (the mock's rule); `null` = not shown. */
export function wheelOffset(i: number, on: number, n: number): number | null {
    const raw = i - on, w = raw > 3 ? raw - n : raw < -3 ? raw + n : raw;
    return Math.abs(w) > 3 ? null : w;
}
/** Concept B C8 clean floating editorial command ribbon pose: straight-aligned crisp slanted ribbons (no dizzying arc/fade). */
export function bladePose(w: number, d: number) {
    const sel = w === 0, ab = Math.abs(w);
    const x = sel ? 148 : 164;
    const y = WHEEL.cy + w * 46 - (sel ? 28 : 19);
    const z = sel ? 24 : 8 - ab * 4, sc = sel ? 1 : 0.94, op = sel ? 1 : Math.max(0.86, 0.98 - ab * 0.04);
    return { transform: `translate3d(${+(x * d).toFixed(2)}px, ${+(y * d).toFixed(2)}px, ${+(z * d).toFixed(2)}px) scale(${sc})`, opacity: String(op), z: z + 100 };
}
/** The element crest's glyph and the shown name (the mock's ElementCrest paths; the game's other elements get their own sign). */
const CREST: Record<string, string> = {
    fire: "M7 1.5C7 4.2 10 5.5 10 8.5C10 10.6 8.4 12.2 6.5 12.2C4.6 12.2 3 10.6 3 8.5C3 6.8 4 5.5 5 4.4C5 5.8 5.9 6.3 6.4 5.4C6.9 4.5 6.8 3 7 1.5Z",
    water: "M7 1.5C7 1.5 3 6.2 3 9A4 4 0 0 0 11 9C11 6.2 7 1.5 7 1.5Z",
    ice: "M7 1.5V12.5M2.2 4.2L11.8 9.8M2.2 9.8L11.8 4.2",
    wind: "M2 5.5H9.5C10.8 5.5 11.5 4.2 10.3 3.4M2 8.5H11C12.2 8.5 12.5 10.2 11 10.8",
    thunder: "M8 1.5L3.5 8H7L6 12.5L10.5 6H7Z",
    machine: "M3 3H11V11H3ZM5.5 5.5H8.5V8.5H5.5Z",
    dark: "M9.5 2.5A5 5 0 1 0 11 9.5A4 4 0 1 1 9.5 2.5Z",
};
const CREST_DEEP: Record<string, string> = { fire: "#2a0c08", water: "#06202e", ice: "#0a2036", wind: "#07261c", thunder: "#2b2106", machine: "#191a3a", dark: "#170a26" };
/** Paint an element crest into `e` (class "dk-cr"): hex badge, glyph, the element's name. */
function crest(e: HTMLElement, el: string, label: string) {
    const key = el.toLowerCase();
    e.style.setProperty("--ec", `var(--c-el-${CREST[key] ? key : "machine"}, var(--c-cyan))`);
    e.style.setProperty("--ed", CREST_DEEP[key] ?? "#0b101c");
    e.style.display = label ? "" : "none";
    e.innerHTML = `<svg ${SVGNS} viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="${CREST[key] ?? "M7 1.5L12.5 7L7 12.5L1.5 7Z"}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    mkText("", e, label.toUpperCase());
}
/** Concept B clean sunflower-yellow triangle cursor for the battle command stack (no gray Alloy watch-rail or spiky ticks). */
function railSvg(): string {
    const { cy } = WHEEL;
    return `<svg ${SVGNS} class="dk-rail" viewBox="0 0 360 360" aria-hidden="true">`
        + `<polygon points="116,${cy - 11} 138,${cy + 2} 116,${cy + 15}" fill="rgba(13,43,122,.26)"/>`
        + `<polygon points="114,${cy - 13} 136,${cy} 114,${cy + 13}" fill="#ffe000" stroke="#ff9900" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
}
/** The list title the mock shows for the game's list (TECH / BATTLE ITEMS / TAG PARTNER). */
const LIST_TITLE: Record<string, string> = { TECH: "TECH", ITEM: "BATTLE ITEMS", TAG: "TAG PARTNER" };

/**
 * The command wheel (hud-CommandArcMenu): the game's commands as blades on the curved rail, the focused one amber at the middle with the ENTER hint; or, for
 * a list (TECH / ITEM / TAG), the mock's list: the tech blade over its quick strip, or the stacked blades. Built once; a focus change moves the blades
 * (CSS transition) and rewrites the focused row's text in place.
 */
export function fillDock(root: HTMLElement, desc: UiDockPart, g: PartGeom) {
    const r = g.rect, o = desc.rect ?? { x: 0, y: 0, w: 320, h: 240 }, s = pageScale(g, o), d = desc.n * s;       // d = page px per design px
    ensurePointerTilt();
    root.className = "uic-part uic-dock";
    root.dataset.uicPart = desc.part;
    box(root, g);
    root.style.setProperty("--dk", `${+d.toFixed(4)}px`);
    const struct = `${desc.list ? "L" + (desc.title ?? "") + (desc.pager ? "p" : "") : "C"}|${desc.words.map((w) => `${w.t}~${w.chip ?? ""}~${w.el ?? ""}~${w.r ?? ""}~${w.dis ? 1 : 0}`).join("|")}|${desc.nav.x.toFixed(2)},${desc.nav.y.toFixed(2)},${desc.n}|${r.width}x${r.height}|${d}|${desc.total ?? ""}`;
    if (root.dataset.dkStruct !== struct) {
        root.replaceChildren();
        const nav = mk("dk-nav", root);
        nav.style.cssText = `left:${(desc.nav.x - o.x) * s}px;top:${(desc.nav.y - o.y) * s}px;width:${WHEEL.w * d}px;height:${WHEEL.h * d}px;perspective:${WHEEL.perspective * d}px`;
        const tilt = mk("dk-tilt", nav);
        const rail = mk("dk-railw", tilt);
        rail.style.cssText = `width:${WHEEL.rail * d}px;height:${WHEEL.rail * d}px;transform:translateZ(${WHEEL.railZ * d}px)`;
        rail.innerHTML = railSvg();
        if (!desc.list) {
            const cmds = mk("dk-cmds", tilt);
            desc.words.forEach((w, i) => {
                const b = mk("dk-b", cmds);
                b.dataset.dkI = String(i);
                mk("dk-bv", b);
                const row = mk("dk-row", b);
                mkText("dk-t", row, w.t);
                mkText("dk-h", row, "ENTER");
            });
        } else {
            const lst = mk(`dk-lst dk-l-${(desc.title ?? "").toLowerCase()}`, tilt);
            lst.style.cssText = `left:${WHEEL.listX * d}px;top:${WHEEL.listY * d}px;transform:translateZ(${28 * d}px)`;
            const hd = mk("dk-hd", lst);
            mkText("dk-ttl", hd, LIST_TITLE[desc.title ?? ""] ?? desc.title ?? "");
            if (desc.title === "TECH") {
                if (desc.pager) { const ks = mk("dk-keys", hd); for (const k2 of ["L1", "R1"]) mkText("dk-key", ks, k2, "i"); }
                mkText("dk-ct", hd, "1/1", "i");
                const tb = mk("dk-tb", lst); mk("dk-bv", tb);
                const row = mk("dk-row", tb);
                mkText("dk-tn", row, ""); crest(mk("dk-cr", row), "", ""); mkText("dk-cost", row, "");
                mk("dk-ul", tb);
                const qs = mk("dk-qs", lst);
                desc.words.forEach((w, i) => { const q = mk("dk-q", qs); q.dataset.dkI = String(i); mkText("", q, w.t); });
                const bk = mk("dk-q dk-back", qs); mkText("", bk, "Back (Esc)");
            } else {
                const bk = mk("dk-q dk-back", hd); mkText("", bk, "Back (Esc)");
                desc.words.forEach((w, i) => {
                    const b = mk("dk-b dk-lb", lst);
                    b.dataset.dkI = String(i);
                    mk("dk-bv", b);
                    const row = mk("dk-row", b);
                    const lf = mk("dk-lf", row);
                    mkText("dk-t", lf, w.t);
                    if (w.chip) mkText("dk-lv", lf, w.chip);
                    if (w.dis) b.classList.add("dis");
                    mkText("dk-h", row, w.r ?? "");
                });
            }
        }
        root.addEventListener("animationend", (e) => { if (String(e.animationName).startsWith("uic-dk-")) delete root.dataset.kick; });
        root.dataset.dkStruct = struct;
        delete root.dataset.dkOn; delete root.dataset.dkSel;
    }
    // the focused index: the game's marker, or the last one it had (the wheel never loses its middle)
    const sel = desc.on >= 0 ? desc.on : Number(root.dataset.dkSel ?? 0), n = desc.words.length;
    const prev = root.dataset.dkOn === undefined ? null : Number(root.dataset.dkOn);
    if (prev !== null && prev >= 0 && desc.on >= 0 && prev !== desc.on) root.dataset.kick = root.dataset.kick === "a" ? "b" : "a";
    root.dataset.dkOn = String(desc.on); root.dataset.dkSel = String(sel);
    root.classList.toggle("has", desc.on >= 0);
    if (!desc.list) {
        for (const b of root.querySelectorAll<HTMLElement>(".dk-b")) {
            const i = Number(b.dataset.dkI), w = wheelOffset(i, sel, n), word = desc.words[i]?.t ?? "";
            if (w === null) { b.style.opacity = "0"; b.style.visibility = "hidden"; b.classList.remove("on"); delete b.dataset.uicFocus; continue; }
            b.style.visibility = "visible";
            const p = bladePose(w, d);
            b.style.transform = p.transform; b.style.opacity = p.opacity; b.style.zIndex = String(p.z);
            b.classList.toggle("on", w === 0);
            if (w === 0) b.dataset.uicFocus = "1"; else delete b.dataset.uicFocus;       // story 4.5: the focused command row is the one focus mark
            // DV shows its gauge percentage cleanly; no noisy ENTER text on Concept B battle ribbons
            const hint = b.querySelector<HTMLElement>(".dk-h");
            if (hint) {
                const isDv = word === "DV" && desc.dvPct != null;
                setText(hint, isDv ? `${desc.dvPct}%` : "");
                hint.classList.toggle("dv", isDv && w !== 0);
                hint.style.display = isDv ? "" : "none";
            }
        }
        return;
    }
    const total = desc.total ?? n, at = desc.idx ?? sel;
    if (desc.title === "TECH") {
        const w = desc.words[sel] ?? desc.words[0], tb = root.querySelector<HTMLElement>(".dk-tb");
        if (w && tb) {
            setText(tb.querySelector(".dk-tn"), w.t); setText(tb.querySelector(".dk-cost"), w.r ?? "");
            const cr = tb.querySelector<HTMLElement>(".dk-cr");
            if (cr) crest(cr, w.el ?? "", w.chip ?? "");
            tb.classList.toggle("dis", !!w.dis);
        }
        setText(root.querySelector(".dk-ct"), `${Math.min(total, at + 1)}/${total}`);
        for (const q of root.querySelectorAll<HTMLElement>(".dk-q[data-dk-i]")) { const on = Number(q.dataset.dkI) === sel; q.classList.toggle("on", on); if (on) q.dataset.uicFocus = "1"; else delete q.dataset.uicFocus; }
    } else {
        for (const b of root.querySelectorAll<HTMLElement>(".dk-lb")) { const on = Number(b.dataset.dkI) === sel; b.classList.toggle("on", on); if (on) b.dataset.uicFocus = "1"; else delete b.dataset.uicFocus; }
    }
}

// ---------------------------------------------------------------------------------------------------------- the enemy plate
/** Build the enemy plate once (flag + name + numbers, the housing with the trough, ghost, fill and 10 notches), then only move the numbers and widths. */
export function fillFoe(root: HTMLElement, desc: UiFoePart, g: PartGeom) {
    ensurePointerTilt();
    root.className = `uic-part uic-foe ${desc.hot ? "hot" : ""}`;
    root.dataset.uicPart = desc.part;
    box(root, g);
    root.style.setProperty("--fk", `${+(g.rect.width / desc.dw).toFixed(4)}px`);
    if (!root.firstElementChild) {
        const inn = mk("fo-in", root), hd = mk("fo-hd", inn), nm = mk("fo-nm", hd);
        mk("fo-flag", nm); mkText("fo-name", nm, "", "h1");
        const st = mk("fo-st", hd); mkText("fo-hp", st, ""); mkText("fo-lv", st, "");
        const hs = mk("fo-hs", inn), tr = mk("fo-tr", hs);
        mk("fo-gh", tr); const fl = mk("fo-fl", tr); mk("fo-sp", fl); mk("fo-nt", tr);
        mk("fo-pips", inn);
    }
    setText(root.querySelector(".fo-name"), desc.text); setText(root.querySelector(".fo-hp"), desc.value); setText(root.querySelector(".fo-lv"), desc.label);
    const hp = root.querySelector<HTMLElement>(".fo-hp"); if (hp) hp.style.display = desc.value ? "" : "none";
    root.dataset.state = desc.state;
    const pct = `${+(desc.ratio * 100).toFixed(2)}%`, fl = root.querySelector<HTMLElement>(".fo-fl"), gh = root.querySelector<HTMLElement>(".fo-gh");
    if (fl) fl.style.width = pct;
    if (gh) gh.style.width = pct;       // the ghost follows the same width, but late (foe.css transition delay): the part that just went stays amber for a moment
    const ps = root.querySelector<HTMLElement>(".fo-pips");
    if (ps) {
        ps.replaceChildren();
        desc.pips.forEach((p) => { const i = mk("fo-pip", ps); i.dataset.st = String(p.state); i.classList.toggle("off", !p.active); });
    }
}

// ---------------------------------------------------------------------------------------------------------- the pointer tilt
let tiltOn = false;
/**
 * The mock's pointerOffset: the pointer's place on the page, -1..1 from the middle, written as --uic-px / --uic-py on #ui-c-root; the dock, the turn spine and
 * the enemy plate add it to their own tilt in CSS. Only a real pointer move writes it (a controller player keeps the resting tilt); reduced motion never does.
 */
function ensurePointerTilt(): void {
    if (tiltOn || typeof window === "undefined" || typeof document === "undefined") return;
    tiltOn = true;
    window.addEventListener("pointermove", (e: PointerEvent) => {
        if (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const host = document.getElementById("ui-c-root");
        if (!host || window.innerWidth <= 0 || window.innerHeight <= 0) return;
        const cl = (v: number) => Math.max(-1, Math.min(1, v));
        host.style.setProperty("--uic-px", cl((e.clientX / window.innerWidth - 0.5) * 2).toFixed(3));
        host.style.setProperty("--uic-py", cl((e.clientY / window.innerHeight - 0.5) * 2).toFixed(3));
    }, { passive: true });
}

// ---------------------------------------------------------------------------------------------------------- the turn spine
/** The turn spine: the TURN caption, the rail and the round nodes (top to bottom: the last one acts now). */
export function fillSpine(root: HTMLElement, desc: UiSpinePart, g: PartGeom) {
    ensurePointerTilt();
    root.className = "uic-part uic-spine";
    root.dataset.uicPart = desc.part;
    box(root, g);
    root.style.setProperty("--sk", `${+(g.rect.width / 56).toFixed(4)}px`);
    const struct = desc.nodes.map((nd) => `${nd.side}${nd.turn}${nd.letter}`).join("|");
    if (root.dataset.spStruct !== struct) {
        root.replaceChildren();
        const inn = mk("sp-in", root);
        mkText("sp-cap", inn, desc.label);
        const col = mk("sp-col", inn); mk("sp-line", col);
        desc.nodes.forEach((nd) => {
            const n = mk(`sp-n ${nd.side} ${nd.turn}`, col); n.dataset.turn = nd.turn; n.dataset.side = nd.side;
            mk("sp-gl", n); mkText("sp-l", n, nd.letter);
        });
        root.dataset.spStruct = struct;
    }
}

// ---------------------------------------------------------------------------------------------------------- the top-left plate
const GEM: Record<string, [string, string, string]> = {
    fire: ["#fb923c", "#fef08a", "rgba(249,115,22,.5)"], water: ["#60a5fa", "#dbeafe", "rgba(96,165,250,.5)"], ice: ["#a5f3fc", "#ecfeff", "rgba(165,243,252,.5)"],
    wind: ["#38bdf8", "#e0f2fe", "rgba(56,189,248,.5)"], thunder: ["#fde047", "#ffffff", "rgba(250,204,21,.55)"], machine: ["#cbd5e1", "#f1f5f9", "rgba(203,213,225,.45)"], dark: ["#f43f5e", "#ffe4e6", "rgba(244,63,94,.5)"],
};
const GEM_DEFAULT: [string, string, string] = ["#cbd5e1", "#f1f5f9", "rgba(203,213,225,.45)"];
/** The status line / the ambush banner / the tech description over its element crystal (hud-TopLeft). */
export function fillTl(root: HTMLElement, desc: UiTlPart, g: PartGeom) {
    root.className = `uic-part uic-tl uic-tl-${desc.mode}`;
    root.dataset.uicPart = desc.part;
    box(root, g);
    root.style.setProperty("--tk", `${+(g.rect.width / (desc.dw ?? 420)).toFixed(4)}px`);
    const struct = `${desc.mode}|${desc.el ?? ""}`;
    if (root.dataset.tlStruct !== struct) {
        root.replaceChildren();
        const pl = mk("tl-pl", root);
        mkText("tl-t", pl, "", "p");
        if (desc.mode === "ambush") mk("tl-ln", root);
        if (desc.mode === "tech") {
            const ic = mk("tl-ic", root), gem = GEM[(desc.el ?? "").toLowerCase()] ?? GEM_DEFAULT;
            ic.style.setProperty("--gw", gem[2]);
            ic.innerHTML = `<svg ${SVGNS} width="32" height="32" viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,3 28,24 4,24" fill="#0f172a" stroke="rgba(148,163,184,.45)" stroke-width="1.5"/>`
                + `<polygon points="16,6 24,22 16,20" fill="${gem[0]}" opacity=".95"/><polygon points="16,6 16,20 8,22" fill="${gem[1]}" opacity=".9"/><polygon points="8,22 16,20 24,22" fill="#1e293b" opacity=".85"/></svg>`;
        }
        root.dataset.tlStruct = struct;
    }
    setText(root.querySelector(".tl-t"), desc.text);
}

// ---------------------------------------------------------------------------------------------------------- the damage pop
/** The damage pop: its own element, ONE `.pp` child per hit event (`desc.evt`). A re-fill with the same event only moves the box (the enemy walks on screen),
 *  it never builds a second number; a new event builds a new one, the CSS plays once and fades. `desc.o` = { kind: dmg | heal | miss | counter | status, tone: crit | weak | resist | "",
 *  tag: the small word, status: poison | frozen | confuse | sleep, text: the shown figure when it is not the HP drop }. */
const POP_FONT: Record<string, number> = { player: 84, enemy: 100 };
export function fillPop(root: HTMLElement, desc: UiPopPart, g: PartGeom) {
    const d = g.ed.d, o = desc.o ?? {}, kind = o.kind ?? "dmg", tone = o.tone ?? "";
    root.className = `uic-part uic-pop uic-pop-${desc.side} uic-pop-${kind}${tone ? ` uic-pop-${tone}` : ""}${o.status ? ` uic-pop-st-${o.status}` : ""}`;
    root.dataset.popKind = kind; root.dataset.popTone = tone;
    root.dataset.uicPart = desc.part; root.dataset.uicFits = "1";
    box(root, g);
    const base = POP_FONT[desc.side] ?? 100, mul = { crit: 1.2, weak: 1.1, resist: 0.8 }[tone as "crit" | "weak" | "resist"] ?? 1, small = kind === "miss" || kind === "status";
    root.style.fontSize = `${(base * mul * (small ? 0.5 : 1)) * d}px`; root.style.lineHeight = "1";
    root.style.setProperty("--tg", `${Math.max(26, base * 0.3) * d}px`);
    const old = root.querySelector<HTMLElement>(".pp");
    if (old && old.dataset.evt === (desc.evt ?? "")) { root.dataset.uicText = old.dataset.shown; return; }
    // the number is the HP the game really took (remembered by the main ring); the game's own figure only when no drop was seen
    let shown: string;
    if (kind === "miss") shown = "EVADE";
    else if (kind === "status") shown = "";
    else if (kind === "heal") shown = `+${desc.n}`;
    else {
        const ring = typeof document !== "undefined" ? document.querySelector<HTMLElement>(".uic-ring-main") : null, tag = desc.side === "player" ? "P" : "E";
        const seen = kind === "dmg" && ring && ring.dataset[`drop${tag}`] !== undefined && performance.now() - Number(ring.dataset[`drop${tag}T`]) < 20000 ? Number(ring.dataset[`drop${tag}`]) : null;
        shown = String(seen !== null && seen > 0 ? seen : desc.n);
    }
    root.dataset.uicText = shown;
    root.replaceChildren();
    const pp = document.createElement("span"); pp.className = "pp"; pp.dataset.evt = desc.evt ?? ""; pp.dataset.shown = shown;
    if (o.tag) { const t = document.createElement("i"); t.className = "tg"; t.textContent = o.tag; pp.appendChild(t); }
    if (shown) { const n = document.createElement("b"); n.className = "nm"; n.textContent = shown; pp.appendChild(n); }
    root.appendChild(pp);       // the animation lives on the child: the part's own box stays put
}
