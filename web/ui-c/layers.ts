// web/ui-c/layers.js -- look C kit: the DOM side. One root (#ui-c-root) in #stage, one layer per scope (key), four containers inside a
// layer, bottom to top: under (wall, plate bodies), the art canvas, over (highlights, bars, cursors), text. Parts are kept by key and
// rewritten only when their signature changes. A layer its owner has not refreshed for 3 display frames is removed.
import { buildPart, fillPart, markPartEnter, markPartFlip } from "./parts.js";
import { edges, snapRect } from "./geometry.js";
import type { PartGeom } from "./parts.js";
import type { UiLayerName, UiPart, UiRect } from "./types.js";

/** One built part of a layer: its element, signature, last box, and last text (for page-flip detection). */
interface PartRec { el: HTMLElement; sig: string; box: { left: number; top: number; width: number; height: number; }; text: string | undefined; }
/** One scope's layer: the four containers, the art canvas and the parts it keeps by key. */
interface ScopeRec {
    el: HTMLDivElement;
    c: Record<UiLayerName, HTMLDivElement>;
    art: HTMLCanvasElement;
    artCtx: CanvasRenderingContext2D | null;
    artUsed: boolean;
    maps: Record<UiLayerName, Map<string, PartRec>>;
    seen: number;
    seenFrame: number;
    dim: number;
    waitingReveal: boolean;
    last: { descs: number; } | null;
}
/** The page rects of one frame (frameGeometry). */
export interface FrameGeometry {
    box: { left: number; top: number; width: number; height: number; };
    limit: { left: number; top: number; width: number; height: number; };
    stageRect: DOMRect;
}

const EXPIRE_MS = 60, EXPIRE_FRAMES = 3;
let root: HTMLDivElement | null = null, rafId = 0, frameNo = 0;
const scopes = new Map<string, ScopeRec>();     // key -> { el, c: { under, over, text }, art, artCtx, artUsed, maps, seen, seenFrame, dim, last }

const hasDom = () => typeof document !== "undefined";

export function ensureRoot(stage: { appendChild: (arg0: HTMLDivElement) => void; }) {
    if (root && root.isConnected) return root;
    root = document.createElement("div");
    root.id = "ui-c-root";
    stage.appendChild(root);
    return root;
}

/** The page rects of the current frame: the canvas content box, the bleed limit (stage when it fills the window, else the canvas). */
export function frameGeometry(canvas: HTMLCanvasElement, stage: HTMLElement | null): FrameGeometry {
    const cr = canvas.getBoundingClientRect();
    const box = { left: cr.left + canvas.clientLeft, top: cr.top + canvas.clientTop, width: canvas.clientWidth, height: canvas.clientHeight };
    const fills = document.documentElement.classList.contains("window-fill") || !!document.fullscreenElement;
    const sr = stage!.getBoundingClientRect();
    const limit = fills ? { left: sr.left, top: sr.top, width: sr.width, height: sr.height } : box;
    return { box, limit, stageRect: sr };
}

function scopeFor(key: string) {
    let s = scopes.get(key);
    if (s) return s;
    const el = document.createElement("div");
    el.className = "uic-scope";
    el.dataset.uicScope = key;
    const under = document.createElement("div"), art = document.createElement("canvas"), over = document.createElement("div"), text = document.createElement("div");
    under.className = over.className = text.className = "uic-layer";
    under.dataset.uicLayer = "under"; over.dataset.uicLayer = "over"; text.dataset.uicLayer = "text";
    art.className = "uic-art";
    el.append(under, art, over, text);
    // ETS item 9: ensureRoot (prepare) ran before any scope is made, so the root exists
    root!.appendChild(el);
    s = { el, c: { under, over, text }, art, artCtx: null, artUsed: false, maps: { under: new Map(), over: new Map(), text: new Map() }, seen: 0, seenFrame: 0, dim: -1, waitingReveal: false, last: null };
    scopes.set(key, s);
    return s;
}

/** Called at scope start: size the root and the art canvas for this frame; returns the art-context getter. */
export function prepare(key: string, stage: HTMLElement | null, canvas: HTMLCanvasElement) {
    ensureRoot(stage!);
    const g = frameGeometry(canvas, stage);
    // ETS item 9: ensureRoot has just set the root
    const rs = root!.style;
    rs.left = `${g.limit.left - g.stageRect.left}px`; rs.top = `${g.limit.top - g.stageRect.top}px`;
    rs.width = `${g.limit.width}px`; rs.height = `${g.limit.height}px`;
    const s = scopeFor(key);
    const a = s.art, as = a.style;
    as.left = `${g.box.left - g.limit.left}px`; as.top = `${g.box.top - g.limit.top}px`; as.width = `${g.box.width}px`; as.height = `${g.box.height}px`;
    if (a.width !== canvas.width || a.height !== canvas.height) { a.width = canvas.width; a.height = canvas.height; s.artCtx = null; }
    if (s.artUsed) { (s.artCtx ??= a.getContext("2d")!).setTransform(1, 0, 0, 1, 0, 0); s.artCtx.clearRect(0, 0, a.width, a.height); s.artUsed = false; }
    return { geo: g, scope: s, getArt: () => { s.artUsed = true; s.artCtx ??= a.getContext("2d")!; s.artCtx.imageSmoothingEnabled = false; return s.artCtx; } };
}

const KIND_LAYER: Record<string, UiLayerName> = { text: "text", type: "under" };
/** Kinds that never bleed to the stage edge (a balloon at the screen edge stays a balloon). index.js check() uses the same set. */
export const NO_BLEED = new Set(["text", "type", "chevron", "icon", "bar", "corners", "bracket", "balloon", "ring", "ringGauge", "dock", "pop", "foe", "spine", "tl", "svg-nb"]);

/** A page rect (relative to the root) as a CSS inset() over the root's `limit` box. */
export const clipInset = (c: { left: number; top: number; right: number; bottom: number; width: number; height: number; }, limit: { width: number; height: number; }) => {
    const r = Math.max(0, limit.width - c.left - c.width), b = Math.max(0, limit.height - c.top - c.height);
    return `inset(${Math.max(0, c.top)}px ${r}px ${b}px ${Math.max(0, c.left)}px)`;
};

/** Write the descriptors of one scope. `pl` = placement, `geo` = frameGeometry, `dim` = 0..1, `clip` = a native rect the whole layer is
 *  cut to (the place card's slit), null = none. */
export function commit(key: string, descs: UiPart[], pl: { s: number; sy: number; ox: number; oy: number; }, geo: FrameGeometry, dim: number, clip: UiRect | null = null) {
    const s = scopeFor(key);
    s.seen = performance.now();
    s.seenFrame = frameNo;
    const ed = edges(pl.s);
    // ETS item 9: the scope's prepare() ran first, so the root exists
    root!.style.setProperty("--u", `${pl.s}px`);
    root!.style.setProperty("--e1", `${ed.e1}px`);
    root!.style.setProperty("--e2", `${ed.e2}px`);
    root!.style.setProperty("--sh", `${ed.sh}px`);
    root!.style.setProperty("--d", `${ed.d}px`);
    const origin = { x: geo.limit.left, y: geo.limit.top };
    const limitRel = { left: 0, top: 0, right: geo.limit.width, bottom: geo.limit.height };
    const hadParts = s.maps.under.size + s.maps.over.size + s.maps.text.size > 0;
    // If a PS1 native-session opened behind a black fade (dim > 0.45), hold a reveal flag and replay the entrance
    // choreography the moment brightness lifts past 0.45 so the entrance is never wasted in the dark.
    if (!hadParts && dim > 0.45) s.waitingReveal = true;
    const revealing = s.waitingReveal && dim <= 0.45;
    if (revealing) s.waitingReveal = false;

    let added = 0, textChanged = 0;
    const changedTextRecs: { el: HTMLElement; desc: UiPart; }[] = [];
    const allRecs: { el: HTMLElement; desc: UiPart; }[] = [];
    const order: Record<UiLayerName, { key: string; el: HTMLElement; }[]> = { under: [], over: [], text: [] };
    for (const d of descs) {
        const layer = (d.layer ?? KIND_LAYER[d.kind] ?? "over") as UiLayerName;      // ETS item 9: the claims only name the three layers
        const r = d.full
            ? { left: 0, top: 0, right: geo.limit.width, bottom: geo.limit.height, width: geo.limit.width, height: geo.limit.height }
            : snapRect(d.rect!, pl, origin, limitRel, !NO_BLEED.has(d.nb ? "svg-nb" : d.kind));    // ETS item 9: only a `full` part has no rect
        const g = { rect: r, ed, sx: d.sx ?? 1, sy: d.sy ?? 1 };
        const sig = `${JSON.stringify(d)}|${r.left},${r.top},${r.width},${r.height}|${pl.s}`;
        const box = { left: r.left, top: r.top, width: r.width, height: r.height };
        const map = s.maps[layer];
        let rec = map.get(d.key);
        if (!rec) { rec = { el: buildPart(d, g), sig, box, text: d.text }; map.set(d.key, rec); added++; }
        else if (rec.sig !== sig) {
            const moved = Math.abs(rec.box.left - box.left) > 36 || Math.abs(rec.box.top - box.top) > 36
                || Math.abs(rec.box.width - box.width) > 48 || Math.abs(rec.box.height - box.height) > 36;
            if (d.kind === "text" && rec.text !== d.text) { textChanged++; changedTextRecs.push({ el: rec.el, desc: d }); }
            fillPart(rec.el, d, g);
            if (moved) markPartEnter(rec.el, d);
            rec.sig = sig;
            rec.box = box;
            rec.text = d.text;
        }
        allRecs.push({ el: rec.el, desc: d });
        rec.el.dataset.uicKind = d.nb ? "svg-nb" : d.kind;
        rec.el.dataset.uicNative = JSON.stringify(d.full ? { full: true } : d.rect);
        order[layer].push({ key: d.key, el: rec.el });
    }
    let removed = 0;
    for (const layer of ["under", "over", "text"] as const) {
        const cont = s.c[layer], keep = new Set(order[layer].map((o) => o.key));
        for (const [k, rec] of s.maps[layer]) if (!keep.has(k)) { rec.el.remove(); s.maps[layer].delete(k); removed++; }
        order[layer].forEach((o, i: number) => { if (cont.children[i] !== o.el) cont.insertBefore(o.el, cont.children[i] ?? null); });
    }
    const pulseArt = () => {
        if (typeof s.art.classList?.remove !== "function") return;
        s.art.classList.remove("uic-art-in");
        void s.art.offsetWidth;
        s.art.classList.add("uic-art-in");
    };
    if (revealing) {
        // Re-trigger staggered entrance cleanly now that the PS1 black fade has lifted
        for (const { el } of allRecs) el.className = String(el.className ?? "").replace(/\buic-(?:enter(?:-[a-z]+)?|focus-pop|flip)\b/g, "").replace(/\s+/g, " ").trim();
        void s.el.offsetWidth;
        for (const { el, desc } of allRecs) markPartEnter(el, desc);
        pulseArt();
    } else if (hadParts && (added >= 4 || (removed >= 3 && added >= 2))) {
        pulseArt();
    } else if (hadParts && textChanged >= 3) {
        // List page flip / tab switch / L1-R1 partner cycle: subtle crisp sweep across changed lines + art icons
        for (const { el } of changedTextRecs) el.className = String(el.className ?? "").replace(/\buic-flip\b/g, "").replace(/\s+/g, " ").trim();
        void s.el.offsetWidth;
        changedTextRecs.forEach(({ el, desc }, i) => markPartFlip(el, desc, i));
        pulseArt();
    } else if (!hadParts && added > 0 && typeof s.art.classList?.add === "function") {
        s.art.classList.add("uic-art-in");
    }
    const cp = clip ? clipInset(snapRect(clip, pl, origin, limitRel, true), geo.limit) : "";
    if (s.el.style.clipPath !== cp) s.el.style.clipPath = cp;
    if (dim !== s.dim) { s.dim = dim; s.el.style.filter = dim > 0 ? `brightness(${+(1 - dim).toFixed(4)})` : ""; }
    s.last = { descs: descs.length };
    if (!rafId) rafId = requestAnimationFrame(tick);
}

/** Detach a scope from live layout checks and play a short non-blocking GPU exit animation before removing it. */
function leaveScope(el: HTMLDivElement, immediate = false) {
    if (immediate || typeof window === "undefined" || el.classList.contains("uic-leaving")) {
        el.remove();
        return;
    }
    el.classList.add("uic-leaving");
    el.setAttribute("aria-hidden", "true");
    for (const node of el.querySelectorAll<HTMLElement>("[data-uic-native],[data-uic-text],[data-uic-focus],[data-uic-fits]")) {
        delete node.dataset.uicNative;
        delete node.dataset.uicText;
        delete node.dataset.uicFocus;
        delete node.dataset.uicFits;
    }
    let done = false;
    const finish = () => { if (done) return; done = true; el.remove(); };
    el.addEventListener("animationend", finish, { once: true });
    setTimeout(finish, 260);
}

function tick() {
    rafId = 0;
    frameNo++;
    const now = performance.now();
    for (const [key, s] of scopes) {
        if (now - s.seen > EXPIRE_MS && frameNo - s.seenFrame >= EXPIRE_FRAMES) { scopes.delete(key); leaveScope(s.el); }
    }
    if (scopes.size) rafId = requestAnimationFrame(tick);
}

/** Remove a scope now (its owner is drawing pixels again). Pass `immediate = true` to skip the exit animation. */
export function hide(key: string, immediate = false) {
    const s = scopes.get(key);
    if (!s) return;
    scopes.delete(key);
    leaveScope(s.el, immediate);
}

export const scopeKeys = () => [...scopes.keys()];
export const rootEl = () => root;
export const scopeEl = (key: string) => scopes.get(key)?.el ?? null;
export { hasDom };
