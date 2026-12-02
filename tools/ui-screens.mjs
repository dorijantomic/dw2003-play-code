#!/usr/bin/env node
// Dev tool (not shipped): the fast screen tool. Boots the game ONCE, walks every scripted lab id (the lab table's parent tree, depth
// first) with the game's own hooks, and prints one row per id and size with its numbers. Sizes, back paths, paging, unreachable ids,
// pixel ids and the Authentic pass are here (stories 1.1 to 1.3).
//   run (Windows node, it attaches to the shared warm Chrome on the AMD GPU):
//     node tools/ui-screens.mjs [--sizes=1280x720,1920x1080,2576x927,720x1280] [--reps=1] [--ids=a,b,c] [--limit=N] [--tab=<name>]
//     [--authentic] [--shots=<folder outside the repo>]
//     reps: opens per id (1 = the sweep, 5 = the open-time baseline); ids: only these are walked, in the walk order; authentic: the same
//     walk with localStorage assetMode=authentic, and every id must show zero layers; shots: one PNG per id and size, none by default.
// Raw CDP over WebSocket (no Playwright). It attaches to the shared warm Chrome (tools/ui-warm.mjs) and opens its own tab: a named tab
// (--tab=<story-id>) is reused already booted, a run with no name gets a fresh tab that is closed at the end. The warm Chrome is started
// once and left running. The first line is the Chrome version, then the WebGL renderer; SwiftShader / llvmpipe / anything that is not the
// AMD GPU = "STOP: not the AMD GPU", exit 3. The server on localhost:8090 must already be up ("server down", exit 2). The page is
// index.html?skipTitle=1&noEncounters=1 (the two dev parameters the lab page always adds: the field with encounters off), look C on through
// localStorage assetMode=hd and dw2003.windowFill=1. An --authentic run on a named tab uses <name>-authentic (the mode is fixed at boot).
// Sizes are set with CDP device metrics while the page stays open. After each id the tool presses Escape up to six times for the back path,
// pages an id that draws L1/R1 with E then Q, then leaves the field. Output: ONE short summary on stdout, every row in
// C:\Users\dorij\scratch\ui-alloy\screens.json. Exit 0 only when every verdict is clean.
// Exit codes: 0 ok, 1 error, 2 server down, 3 not the AMD GPU.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { attachTab, closeTab } from "./ui-warm.mjs";

/**
 * @typedef {["eval", string] | ["press", string, number?] | ["wait", number]} LabStep
 * @typedef {{ id: string, label?: string, task: string, parent?: string | null, needs?: readonly string[], steps: readonly (readonly unknown[])[] | null }} LabRow
 * @typedef {{ keys: string, parts: number, worst: number }} BackStep
 * @typedef {{ steps: BackStep[], esc: number, how: string, fail: boolean, why: string }} BackPath
 * @typedef {{ state: string, why: string }} Paging
 * @typedef {{ id: string, ms: number, reload: boolean, openMs: number | null, openMax: number | null, opens: (number | null)[], close: string, esc: number, err?: string,
 *   layers: number, worst: number, overflow: number, minTextPx: number, belowFloor: number, overlaps: number, slots: number, cut: number, focus: number,
 *   costMedian: number, back: BackPath | null, paging: Paging | null, pixel?: boolean }} ScreenRow
 * @typedef {{ boots?: number, elapsedMs?: number, unreachable?: readonly string[], pixel?: readonly string[], authentic?: boolean }} SummaryInfo
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** The dev box's scratch folder. A WSL/Linux node must never treat the Windows path as a relative file name (B131): the same folder
 * cannot exist there, so it uses a WSL-side scratch folder instead and the repo root stays clean. */
const OUT = process.platform === "win32" ? "C:\\Users\\dorij\\scratch\\ui-alloy" : path.join(os.tmpdir(), "dw2003-ui-alloy");
const JSON_OUT = path.join(OUT, "screens.json");
const BASE = "http://localhost:8090/";
const GAME = BASE + "index.html?skipTitle=1&noEncounters=1";
const HOST = BASE + "__screens-host";                       // a plain 404 page on the game's own origin: only a place to set localStorage
/** The plan's four gate sizes (user-decisions OQ-5); --sizes= overrides them. */
const DEFAULT_SIZES = Object.freeze(["1280x720", "1920x1080", "2576x927", "720x1280"]);
/** Escapes per id on the back path (the old tool's ESC = 6). */
const ESC = 6;
/** One option value of the command line, or the fallback. */
const opt = (/** @type {string} */ name, /** @type {string} */ fallback) => { const a = process.argv.slice(2).find((x) => x.startsWith("--" + name + "=")); return a ? a.slice(name.length + 3) : fallback; };
/** A boolean flag on the command line (--authentic). */
const flag = (/** @type {string} */ name) => process.argv.slice(2).includes("--" + name);
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ pure helpers (tested)

/**
 * The GPU guard: true only for the AMD GPU. SwiftShader, llvmpipe and the Microsoft Basic Render Driver are software renderers.
 * @param {unknown} renderer the UNMASKED_RENDERER_WEBGL string
 * @returns {boolean}
 */
export function rendererOk(renderer) {
  if (typeof renderer !== "string") return false;
  if (/swiftshader|llvmpipe|software|basic render/i.test(renderer)) return false;
  return /AMD|Radeon/i.test(renderer);
}

/**
 * The ids to walk: every row with scripted steps whose task is not "pixel", each exactly once, depth first, every parent before its children.
 * A row whose parent is missing from the walked set starts its own tree (roots keep the table order).
 * @param {readonly LabRow[]} table
 * @returns {string[]}
 */
export function walkOrder(table) {
  const walked = table.filter((r) => r.steps && r.task !== "pixel");
  const inSet = new Set(walked.map((r) => r.id));
  /** @type {Map<string, string[]>} */
  const kids = new Map();
  /** @type {string[]} */
  const roots = [];
  for (const r of walked) {
    if (r.parent && inSet.has(r.parent)) { const k = kids.get(r.parent); if (k) k.push(r.id); else kids.set(r.parent, [r.id]); }
    else roots.push(r.id);
  }
  /** @type {string[]} */
  const order = [];
  const seen = new Set();
  /** @param {string} id */
  const visit = (id) => { if (seen.has(id)) return; seen.add(id); order.push(id); for (const c of kids.get(id) ?? []) visit(c); };
  for (const id of roots) visit(id);
  return order;
}

/**
 * The walk order cut down to a comma list of ids (--ids=a,b,c): the listed ids only, in the walk order. An empty list keeps every id.
 * @param {readonly string[]} order
 * @param {string} csv
 * @returns {string[]}
 */
export function pickIds(order, csv) {
  const want = new Set(csv.split(",").map((s) => s.trim()).filter(Boolean));
  return want.size ? order.filter((id) => want.has(id)) : [...order];
}

/** @param {number[]} xs ascending-or-not list of numbers @returns {number | null} the median, null for an empty list */
export function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  const v = s.length % 2 ? s[m] : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
  return v ?? null;
}

/**
 * The page-key chips (L1/R1/L2/R2) blink on the game's own timer, so they are not part of a page's content: a paging snapshot may
 * catch one on either side of a blink. Compare the content runs only; a page that did not return still differs in its own texts (B126).
 * @param {readonly string[]} texts
 * @returns {string[]}
 */
export function pagingTexts(texts) {
  return texts.filter((t) => typeof t !== "string" || !/^(L1|R1|L2|R2)$/.test(t));
}

/**
 * Screens that are terminal by design: the END card is the "END / DIGIMON WORLD 3" logo and has no back path. Its own session ends the
 * wait only while the pad's Start button (logical 3) is HELD and runs the fade out, and Escape maps to cancel/cross, so the Authentic
 * card behaves the same as the translated one. The id is still measured; only the Escape back-path rule does not apply (B127).
 * @type {readonly string[]}
 */
export const TERMINAL_IDS = Object.freeze(["end"]);

/**
 * The table rows the tool cannot reach: no key script and not pixel by design (the old sweep dropped them silently).
 * @param {readonly LabRow[]} table
 * @returns {string[]}
 */
export function unreachableIds(table) {
  return table.filter((r) => !r.steps && r.task !== "pixel").map((r) => r.id);
}

/** The table rows left pixel by design (task "pixel"): marked with * and left out of the verdicts. @param {readonly LabRow[]} table @returns {string[]} */
export function pixelIds(table) {
  return table.filter((r) => r.task === "pixel").map((r) => r.id);
}

/**
 * The summary lines of one size from its rows. A pixel row is marked, never judged. In the Authentic pass an id is clean when it shows no
 * layer; in the normal pass it is clean when it has no error, worst > 0, overflow, back-path failure or paging failure.
 * @param {readonly ScreenRow[]} rows
 * @param {SummaryInfo} [info]
 * @returns {{ ids: number, boots: number, reloads: number, reloadIds: string[], escIds: string[], elapsedS: number, band: string, slow: string[],
 *   errors: string[], failing: string[], passed: number, unreachable: string[], pixel: string[], ok: boolean, lines: string[] }}
 */
export function summarise(rows, info = {}) {
  const boots = info.boots ?? 1;
  const unreachable = [...(info.unreachable ?? [])];
  const pixel = [...(info.pixel ?? [])];
  const walked = rows.filter((r) => !r.pixel);
  const reloadIds = walked.filter((r) => r.reload).map((r) => r.id);
  const escIds = walked.filter((r) => r.esc > 0 && r.close !== "stuck").map((r) => r.id + "x" + r.esc);
  const elapsedS = Math.round((info.elapsedMs ?? walked.reduce((a, r) => a + r.ms, 0)) / 100) / 10;
  const band = elapsedS <= 120 ? "stretch" : elapsedS <= 240 ? "good" : elapsedS <= 300 ? "passable" : "over 300";
  const slow = walked.filter((r) => r.openMs !== null && r.openMs > 500).map((r) => r.id + " " + Math.round(r.openMs ?? 0));
  const errors = walked.filter((r) => r.err).map((r) => r.id + ": " + r.err);
  /** Why this id fails a verdict, or "" when it is clean. */
  const failOf = (/** @type {ScreenRow} */ r) => {
    if (r.err) return "err " + r.err;
    if (info.authentic) return r.layers > 0 ? "layers " + r.layers : "";
    if (r.worst > 0) return "worst " + r.worst;
    if (r.overflow > 0) return "overflow " + r.overflow;
    if (r.back && r.back.fail) return "back " + r.back.why;
    if (r.paging && r.paging.state === "fail") return "paging " + r.paging.why;
    return "";
  };
  const failRows = walked.map((r) => ({ r, why: failOf(r) })).filter((x) => x.why);
  const failing = failRows.map((x) => x.r.id);
  const passed = walked.length - failing.length;
  const failLines = failRows.length ? failRows.map((x) => `failing ${x.r.id} ${x.why}`.slice(0, 300)) : ["failing 0"];
  const lines = [
    `ids ${walked.length}`,
    `boots ${boots}`,
    `reloads ${reloadIds.length}` + (reloadIds.length ? " (" + reloadIds.join(",") + ")" : ""),
    `left only by Escape after __labClose ${escIds.length}` + (escIds.length ? " (" + escIds.join(",") + ")" : ""),
    `open median > 500 ms: ${slow.length ? slow.join(", ") : "none"}`,
    `unreachable ${unreachable.length}` + (unreachable.length ? " (" + unreachable.join(",") + ")" : ""),
    `pixel ${pixel.length}` + (pixel.length ? " (" + pixel.map((id) => id + "*").join(",") + ")" : ""),
    `errors ${errors.length}` + (errors.length ? " (" + errors.join(" | ").slice(0, 400) + ")" : ""),
    `passed ${passed} failed ${failing.length}`,
    ...failLines,
    `elapsed ${elapsedS} s ${band}`,
  ];
  return { ids: walked.length, boots, reloads: reloadIds.length, reloadIds, escIds, elapsedS, band, slow, errors, failing, passed, unreachable, pixel, ok: failing.length === 0, lines };
}

// ------------------------------------------------------------------------------------------------ page-side driver
// pageDriver is stringified and injected into the game page (before any page script); it must not use anything of this file.
/* eslint-disable */
function pageDriver() {
  /** @type {any} */
  const W = window;
  const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
  const send = (/** @type {string} */ type, /** @type {string} */ key) => {
    const letter = key.length === 1;
    document.dispatchEvent(new KeyboardEvent(type, { key: letter ? key.toLowerCase() : key, code: letter ? "Key" + key.toUpperCase() : key, bubbles: true, cancelable: true }));
  };
  /** One key with the lab page's timing: 60 ms down, 140 ms up. */
  const press = async (/** @type {string} */ k) => { send("keydown", k); await sleep(60); send("keyup", k); await sleep(140); };
  const layers = () => (W.__uiC ? W.__uiC.layers() : []);
  /** what the look C layers show, as one string: the scope keys and the text runs */
  const sig = () => layers().join(",") + "|" + (W.__uiC ? W.__uiC.texts().join("\u0001") : "");
  /** run fn on the next animation frame, or on a 32 ms timer when the tab is hidden and animation frames are paused (parallel builders) */
  const nextFrame = (/** @type {() => void} */ fn) => {
    let done = false;
    /** @type {number} */ let raf = 0;
    /** @type {ReturnType<typeof setTimeout>} */ let timer = 0;
    const run = () => { if (done) return; done = true; cancelAnimationFrame(raf); clearTimeout(timer); fn(); };
    raf = requestAnimationFrame(run);
    timer = setTimeout(run, 32);
  };
  /** resolves with true when test() holds on an animation frame, false after ms */
  const frames = (/** @type {() => boolean} */ test, /** @type {number} */ ms) => new Promise((res) => {
    const t0 = performance.now();
    const tick = () => { if (test()) res(true); else if (performance.now() - t0 > ms) res(false); else nextFrame(tick); };
    nextFrame(tick);
  });
  /** the game's own readiness test (web/ui-lab.html tryReady), polled on frames */
  const ready = (/** @type {number} */ ms) => frames(() => !!(W.__labOpen && W.__labClose && W.__state && W.__state.started && W.__uiC), ms);
  /** ready, then the field's own banner (the place card shown on entering the map) has timed out: the layers are empty */
  const settled = async (/** @type {number} */ ms) => (await ready(ms)) && (await frames(() => layers().length === 0, 20000));
  /** @type {any} */
  let table = null;
  const lab = async () => (table ??= await import("/ui-lab-screens.js?_=" + Date.now()));
  /** the chain of a row as single atoms: ["eval", js] | ["key", key] | ["wait", ms] */
  const atomsOf = (/** @type {any} */ m, /** @type {string} */ id) => atomsOfSteps(m.stepsFor(id));
  const atomsOfSteps = (/** @type {any} */ steps) => {
    if (!steps) return null;
    /** @type {any[]} */
    const atoms = [];
    for (const s of steps) {
      if (s[0] === "press") for (let i = 0; i < (s[2] ?? 1); i++) atoms.push(["key", s[1]]);
      else atoms.push([s[0], s[1]]);
    }
    return atoms;
  };
  const cleared = () => frames(() => layers().length === 0, 1000);
  /** The page-key runs (the shoulder buttons); an id that shows one draws a pager. */
  const PAGE_KEY = /^(L1|R1|L2|R2)$/;
  /** The numbers the row carries: layers, check().worst, overflow, layout() text/overlap/slot/cut/focus, cost().median. */
  const numbers = () => {
    const u = W.__uiC;
    if (!u) return { layers: 0, worst: 0, count: 0, overflow: 0, minTextPx: 0, belowFloor: 0, overlaps: 0, slots: 0, cut: 0, focus: 0, costMedian: 0 };
    const c = u.check(), l = u.layout(), cost = u.cost();
    const r2 = (/** @type {number} */ x) => Math.round(x * 100) / 100;
    return {
      layers: layers().length,
      worst: r2(c.worst || 0),
      count: c.count || 0,
      overflow: u.overflow().length,
      minTextPx: r2(l.minTextPx || 0),
      belowFloor: (l.belowFloor || []).length,
      overlaps: (l.overlaps || []).length,
      slots: (l.slots || []).length,
      cut: (l.cut || []).length,
      focus: l.focus || 0,
      costMedian: r2(cost.median || 0),
    };
  };
  const textsNow = () => (W.__uiC ? W.__uiC.texts() : []);
  const hasPager = () => textsNow().some((t) => typeof t === "string" && PAGE_KEY.test(t));
  /** The page's content runs: the page-key chips blink on the game timer and are not compared (B126). */
  const contentTexts = () => textsNow().filter((t) => typeof t !== "string" || !PAGE_KEY.test(t));
  /**
   * Wait until the content texts stop changing: a fold, a typewriter reveal or a page-turn tween can still be moving after an open or a key.
   * The 800 ms floor is the album's page-turn tween: a stable-looking pair of samples during it does not mean the page input is live again,
   * so Q pressed too early is ignored (B110 was the same timing, measured at state 15 / +350 ms and settled at +950 ms).
   */
  const settledTexts = async () => {
    const t0 = performance.now();
    let last = contentTexts().join("\u0001");
    let stable = 0;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const now = contentTexts().join("\u0001");
      if (now === last) stable++; else { stable = 0; last = now; }
      if (stable >= 2 && performance.now() - t0 >= 800) return;
    }
  };
  /**
   * E then Q on an id that draws L1/R1: after each key layers stay up, worst <= 0.5 and no overflow; the content before the keys must return
   * when E moved the page. On the last page E is clamped (content unchanged), so Q correctly steps back and is not a failure. Page-key chips
   * blink and are left out of the compare (B126).
   */
  const runPaging = async () => {
    if (!W.__uiC || !hasPager()) return { state: "n/a", why: "" };
    await settledTexts();
    const before = contentTexts();
    const shots = [];
    let moved = false;
    for (const k of ["E", "Q"]) {
      await press(k); await settledTexts();
      const n = numbers();
      shots.push({ key: k, layers: n.layers, worst: n.worst, overflow: n.overflow });
      if (k === "E") { const now = contentTexts(); moved = now.length !== before.length || now.some((x, i) => x !== before[i]); }
    }
    const after = contentTexts();
    const same = after.length === before.length && after.every((x, i) => x === before[i]);
    const bad = shots.filter((s) => s.layers === 0 || s.worst > 0.5 || s.overflow > 0);
    const why = bad.length ? "after " + bad.map((s) => s.key + " layers=" + s.layers + " worst=" + s.worst + " overflow=" + s.overflow).join("; ")
      : moved && !same ? "texts changed (" + before.length + " -> " + after.length + ")" : "";
    return { state: bad.length || (moved && !same) ? "fail" : "ok", why };
  };
  /**
   * The back path: press Escape up to six times and record, after each, the live scopes and the parts check() measured. A step where look C
   * held a layer but drew nothing (the old pixels showed instead) fails the id. __labClose is the fallback for a screen Escape does not close.
   * A terminal screen (the END card) has no Escape path at all; it is closed with __labClose and the back-path verdict does not apply.
   * @param {boolean} terminal
   */
  const runBack = async (terminal) => {
    if (terminal) {
      W.__labClose();
      const gone = await frames(() => layers().length === 0, 1200);
      return { steps: [], esc: 0, how: gone ? "terminal" : "stuck", fail: false, why: "" };
    }
    const steps = [];
    let esc = 0, how = "kept";
    for (let i = 0; i < 6; i++) {
      if (!layers().length) break;
      await press("Escape"); esc++;
      await sleep(350);
      const L = layers(), n = numbers();
      steps.push({ keys: L.join("+") || "-", parts: n.count, worst: n.worst });
      if (!L.length) { how = "escape"; break; }
    }
    if (layers().length) {
      W.__labClose();
      if (!(await frames(() => layers().length === 0, 1200))) {
        for (let i = 0; i < 3; i++) { await press("Escape"); await sleep(300); }
      }
    }
    const left = layers().length;
    if (left) how = "stuck"; else if (how === "kept") how = esc ? "escape" : "close";
    const blank = steps.filter((s) => s.keys !== "-" && s.parts === 0);
    return { steps, esc, how, fail: blank.length > 0, why: blank.length ? "drew nothing on " + blank.map((s) => s.keys).join(",") : "" };
  };
  /** The Authentic pass: no look C layer ever exists, so close without reading layers (a fixed __labClose + three Escapes). */
  const authClose = async () => {
    W.__labClose(); await sleep(400);
    for (let i = 0; i < 3; i++) { await press("Escape"); await sleep(200); }
    return { steps: [], esc: 0, how: "close", fail: false, why: "" };
  };
  /**
   * Leave the screen: the game's own __labClose first; a screen it does not close (books, help, battle...) gets the game's own back key (Escape),
   * up to 3 times. how = "close" | "escape" | "stuck" (the node side reloads the page only for "stuck").
   */
  /** A battle lives in the battle module, not in a look C layer: __labClose does not end it (B129). */
  const battleUp = () => !!(W.__battle && typeof W.__battle.isActive === "function" && W.__battle.isActive());
  const closeAll = async () => {
    W.__labClose();
    // The battle's HUD layer can clear while the battle itself is still live; the next screen can then never open. A fresh page is the
    // only safe exit here: the battle's own end writes the player's inventory, bits and partner stats to localStorage.
    if (battleUp()) return { how: "stuck", esc: 0 };
    if (await cleared()) return { how: "close", esc: 0 };
    for (let i = 1; i <= 3; i++) {
      send("keydown", "Escape"); await sleep(60); send("keyup", "Escape"); await sleep(140);
      if (await frames(() => layers().length === 0, 400)) return { how: "escape", esc: i };
    }
    W.__labClose();
    return (await cleared()) ? { how: "escape", esc: 3 } : { how: "stuck", esc: 3 };
  };
  /**
   * One open of an id; the open time is taken at the last trigger atom. Normally: close, wait for the layers to clear, run the whole chain.
   * reuse: the id's parent is still open (the depth first walk just left it there), so only the id's own steps run and nothing is closed.
   */
  const openOnce = async (/** @type {any} */ m, /** @type {string} */ id, /** @type {boolean} */ seed, /** @type {boolean} */ reuse, /** @type {boolean} */ auth) => {
    const row = m.LAB_SCREENS.find((/** @type {any} */ r) => r.id === id);
    const atoms = reuse ? atomsOfSteps(row && row.steps) : atomsOf(m, id);
    if (!atoms) throw new Error("no steps");
    /** @type {{ how: string, esc: number }} */
    const c = reuse ? { how: "kept", esc: 0 } : auth ? await authClose() : await closeAll();
    if (c.how === "stuck") return { stuck: true, openMs: null, left: layers(), esc: c.esc, how: c.how };
    const needs = reuse ? (row.needs ?? []) : m.needsFor(id);
    if (seed) for (const n of needs) if (m.SEEDS[n]) { const v = (0, eval)(m.SEEDS[n]); if (v && v.then) await v; }
    let last = -1;
    atoms.forEach((a, i) => { if (a[0] !== "wait") last = i; });
    /** @type {Promise<number | null> | null} */
    let timing = null;
    for (let i = 0; i < atoms.length; i++) {
      const a = atoms[i];
      // Authentic draws no layer: there is no layer to time, so settle briefly at the end instead of waiting 3 s for one.
      if (!auth && i === last) {
        const before = sig(), t0 = performance.now();
        timing = new Promise((res) => {
          const tick = () => {
            const now = performance.now();
            if (layers().length > 0 && sig() !== before) res(now - t0);
            else if (now - t0 > 3000) res(null);
            else nextFrame(tick);
          };
          nextFrame(tick);
        });
      }
      if (a[0] === "eval") { const v = (0, eval)(a[1]); if (v && v.then) await v; }
      else if (a[0] === "key") { send("keydown", a[1]); await sleep(60); send("keyup", a[1]); await sleep(140); }
      else await sleep(a[1]);
    }
    if (auth) await sleep(400);
    return { stuck: false, openMs: timing ? await timing : null, esc: c.esc, how: c.how };
  };
  W.__screens = {
    ready: settled,
    renderer: () => { const g = document.createElement("canvas").getContext("webgl"); const e = g && g.getExtension("WEBGL_debug_renderer_info"); return g && e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : ""; },
    /** the table's scripted non-pixel ids, as the page sees them (the node side orders them with walkOrder) */
    tableRows: async () => (await lab()).LAB_SCREENS.map((/** @type {any} */ r) => ({ id: r.id, task: r.task, parent: r.parent ?? null, steps: r.steps ? r.steps.length : null })),
    /**
     * Open one id `reps` times (the first from the kept parent screen when reuse, the others from a closed field). The screen is left open at the end:
     * the close of the previous id is done (and reported as prev) at the start of this one. reload: true = stuck before the id could open.
     */
    walkId: async (/** @type {string} */ id, /** @type {number} */ reps, /** @type {boolean} */ reuse, /** @type {boolean} */ auth) => {
      const t0 = performance.now();
      const m = await lab();
      /** @type {(number | null)[]} */
      const opens = [];
      /** @type {{ how: string, esc: number } | null} */
      let prev = null;
      let esc = 0;
      for (let i = 0; i < reps; i++) {
        let r;
        try { r = await openOnce(m, id, i === 0, reuse && i === 0, auth); }
        catch (e) { return { id, ms: performance.now() - t0, reload: false, opens, prev, esc, err: String(e && /** @type {any} */ (e).message || e).slice(0, 200) }; }
        if (i === 0) prev = r.how === "kept" ? null : { how: r.how, esc: r.esc };
        else esc = Math.max(esc, r.esc);
        if (r.stuck) return { id, ms: performance.now() - t0, reload: true, opens, prev, esc, left: r.left };
        opens.push(r.openMs);
      }
      return { id, ms: performance.now() - t0, reload: false, opens, prev, esc };
    },
    /** The open screen's row numbers, after a short settle for the first frames of type/fold animation. */
    measure: async () => { await sleep(250); return numbers(); },
    /** Paging (E then Q on a pager) and the Escape back path (which closes); the Authentic pass only closes. */
    probe: async (/** @type {boolean} */ auth, /** @type {boolean} */ terminal) => {
      if (auth) return { paging: { state: "n/a", why: "" }, back: await authClose() };
      const paging = await runPaging();
      const back = await runBack(terminal);
      return { paging, back };
    },
    close: () => { W.__labClose(); return true; },
  };
}
/* eslint-enable */

// ------------------------------------------------------------------------------------------------ warm chrome + cdp
/** @type {Awaited<ReturnType<typeof attachTab>> | null} */
let tab = null;
/** @type {Awaited<ReturnType<typeof attachTab>>["client"] | null} */
let client = null;
const send = (/** @type {string} */ method, /** @type {object} */ params = {}) => client.send(method, params);
/** Evaluate in the page; the value comes back by value. @param {string} expr @param {number} [ms] */
const ev = (expr, ms = 120000) => client.ev(expr, ms, 300);
/** Close this run's own tab when it was a fresh one; a named tab and the warm browser stay. */
async function cleanup() {
  try { client?.close(); } catch {}
  if (tab?.ephemeral && tab.targetId) await closeTab(tab.targetId, tab.port);
}

async function serverUp() {
  try { const r = await fetch(BASE + "index.html"); return r.ok; } catch { return false; }
}

// ------------------------------------------------------------------------------------------------ main
async function main() {
  process.on("SIGINT", () => { try { client?.close(); } catch {} process.exit(2); });
  const sizes = opt("sizes", DEFAULT_SIZES.join(",")).split(",").map((s) => s.trim()).filter(Boolean);
  const reps = Math.max(1, +opt("reps", "1") || 1);
  const limit = Math.max(0, +opt("limit", "0") || 0);
  const only = opt("ids", "");
  const authentic = flag("authentic");
  const shotsDir = opt("shots", "");
  /** @type {{ when: string, chrome: string, renderer: string, reps: number, authentic: boolean, sizes: Record<string, any> }} */
  const out = { when: new Date().toISOString(), chrome: "", renderer: "", reps, authentic, sizes: {} };
  if (!(await serverUp())) { console.log("server down"); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });                    // the WSL-side scratch folder may not exist yet (B131)
  const driverSource = `(${pageDriver.toString()})();`;
  const mode = authentic ? "authentic" : "hd";     // the Authentic pass reads the saved setting; the gate is the switch (web/game.ts setLook)
  const tabArg = opt("tab", "");
  try {
    tab = await attachTab(tabArg, { authentic });
    client = tab.client;
    out.chrome = tab.browser;
    console.log("chrome: " + out.chrome);
    await send("Runtime.enable"); await send("Page.enable");
    const gl = await ev(`(()=>{const g=document.createElement('canvas').getContext('webgl'); const e=g&&g.getExtension('WEBGL_debug_renderer_info'); return e?g.getParameter(e.UNMASKED_RENDERER_WEBGL):'';})()`);
    out.renderer = String(gl);
    console.log("renderer: " + gl);
    if (!rendererOk(gl)) { console.log("STOP: not the AMD GPU"); process.exitCode = 3; return; }
    if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
    /** One PNG of the open screen (only with --shots). */
    const shot = async (/** @type {string} */ file) => {
      const r = await send("Page.captureScreenshot", { format: "png" });
      const d = r.result?.data;
      if (d) fs.writeFileSync(file, Buffer.from(d, "base64"));
    };
    /** The driver on both this document (a reused tab keeps its running game) and every future one (a boot or a stuck reload). */
    await send("Page.addScriptToEvaluateOnNewDocument", { source: driverSource });
    await ev(driverSource);
    /** A reused named tab whose page no longer answers: open one fresh tab for the same name and go on. */
    let freshTried = false;
    const freshFallback = async () => {
      if (freshTried || !tab || tab.isNew) return false;
      freshTried = true;
      try {
        const next = await attachTab(tabArg, { authentic, forceNew: true });
        try { client?.close(); } catch {}
        tab = next; client = next.client;
        await send("Runtime.enable"); await send("Page.enable");
        await send("Page.addScriptToEvaluateOnNewDocument", { source: driverSource });
        await ev(driverSource);
        return true;
      } catch { return false; }
    };
    /** true while this tab shows the started game in the wanted visual style */
    const gameUp = async () => (await ev(`!!(window.__state && window.__state.started && window.__labOpen && window.__labClose && window.__uiC)`, 10000).catch(() => false)) &&
      (await ev(`localStorage.getItem("assetMode")===${JSON.stringify(mode)}`, 5000).catch(() => false));

    // the order comes from the same table the page reads (the built web/ui-lab-screens.js); the table has no disc data
    const tableMod = await import(pathToFileURL(path.resolve(HERE, "../web/ui-lab-screens.js")).href);
    const table = /** @type {LabRow[]} */ (tableMod.LAB_SCREENS);
    const unreachable = unreachableIds(table);
    const pixel = pixelIds(table);
    let ids = walkOrder(table);
    ids = pickIds(ids, only);
    if (limit) ids = ids.slice(0, limit);

    for (const s of sizes) {
      const [w, h] = s.split("x").map(Number);
      const setMetrics = () => send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
      /** Boot only when this tab is not already showing the started game (a reused named tab keeps it). A forced boot is a reload the tool
       * would already do (a stuck id). A boot is retried once: after many reloads a load can miss the 60 s ready window. The emulated size is
       * cleared first: a fresh document does not start under a metrics override, so the size is set back only after the game is ready. */
      const boot = async (/** @type {boolean} */ force = false) => {
        if (!force && await gameUp()) { await setMetrics(); return; }
        for (let attempt = 1; attempt <= 2; attempt++) {
          await send("Emulation.clearDeviceMetricsOverride");
          await send("Page.navigate", { url: HOST });
          await sleep(900);
          await ev(`localStorage.setItem("assetMode",${JSON.stringify(mode)}); localStorage.setItem("dw2003.windowFill","1");`);
          await send("Page.navigate", { url: GAME });
          if (await ev(`(async () => { for (let i = 0; i < 400 && !window.__screens; i++) await new Promise((r) => setTimeout(r, 50)); return window.__screens ? window.__screens.ready(60000) : false; })()`, 90000)) { await setMetrics(); return; }
        }
        if (await freshFallback()) { await boot(true); return; }
        throw new Error("the game did not become ready in 60 s");
      };
      const t0 = Date.now();
      await boot();
      const boots = 1;                 // the page is booted once; a reload (counted apart) happens only for a stuck id
      /** @type {ScreenRow[]} */
      const rows = [];
      /** the parent of each id, from the table the walk order came from */
      const parentOf = new Map(/** @type {LabRow[]} */ (tableMod.LAB_SCREENS).map((r) => [r.id, r.parent ?? null]));
      /** the id whose screen is still open on this page and whose parent chain can be kept (null after a reload or an error) */
      let open = /** @type {string | null} */ (null);
      /** @param {string} id @param {boolean} reuse @param {number} n @returns {Promise<any>} */
      const walk = (id, reuse, n) => ev(`window.__screens.walkId(${JSON.stringify(id)}, ${n}, ${reuse}, ${authentic})`, 300000);
      for (const id of ids) {
        const last = rows[rows.length - 1];
        let r = await walk(id, open !== null && parentOf.get(id) === open, reps);
        let reload = false;
        /** @type {(number | null)[]} */
        let got = [...(r.opens ?? [])];
        let msSum = r.ms, escMax = Number(r.esc) || 0;
        // how the previous id's screen was left (the back-path probe closes it, so this only fills a row that was not probed)
        if (r.prev && last && last.close === "open") { last.close = r.prev.how; last.esc = Math.max(last.esc, r.prev.esc); }
        if (r.reload) {                  // stuck: not even Escape cleared the layers; reload the page and try the id once more
          if (r.prev && r.prev.how === "stuck" && last) last.reload = true; else reload = true;
          await boot(true);
          r = await walk(id, false, reps);
          got = [...(r.opens ?? [])]; msSum += r.ms; escMax = Math.max(escMax, Number(r.esc) || 0);
        }
        // a screen that cannot be left between two opens (not by __labClose, not by Escape): a fresh page for each remaining open
        for (let guard = 0; r.reload && got.length < reps && guard < reps; guard++) {
          reload = true;
          await boot(true);
          r = await walk(id, false, reps - got.length);
          got.push(...(r.opens ?? [])); msSum += r.ms; escMax = Math.max(escMax, Number(r.esc) || 0);
        }
        if (r.reload) r.err = "layers did not clear after Escape on a fresh page either (left: " + (r.left ?? []).join(",") + ")";
        const opens = got;
        const nums = opens.filter((x) => x !== null);
        const row = /** @type {ScreenRow} */ ({
          id, ms: Math.round(msSum), reload, close: "open", esc: escMax, opens: opens.map((x) => (x === null ? null : Math.round(x * 10) / 10)),
          openMs: nums.length === opens.length && nums.length ? Math.round((median(nums) ?? 0) * 10) / 10 : null,
          openMax: nums.length === opens.length && nums.length ? Math.round(Math.max(...nums) * 10) / 10 : null,
          layers: 0, worst: 0, overflow: 0, minTextPx: 0, belowFloor: 0, overlaps: 0, slots: 0, cut: 0, focus: 0, costMedian: 0, back: null, paging: null,
        });
        if (r.err) row.err = r.err;
        else if (!authentic && row.openMs === null) row.err = "no look C layer appeared within 3 s";
        if (!row.err) {
          // the row numbers, then a picture of the screen as opened, then paging (E, Q) and the Escape back path (which closes it)
          const n = await ev(`window.__screens.measure()`, 30000);
          if (n) {
            row.layers = n.layers ?? 0; row.worst = n.worst ?? 0; row.overflow = n.overflow ?? 0; row.minTextPx = n.minTextPx ?? 0;
            row.belowFloor = n.belowFloor ?? 0; row.overlaps = n.overlaps ?? 0; row.slots = n.slots ?? 0; row.cut = n.cut ?? 0;
            row.focus = n.focus ?? 0; row.costMedian = n.costMedian ?? 0;
          }
          if (shotsDir) await shot(path.join(shotsDir, s + "-" + id + ".png"));
          const p = await ev(`window.__screens.probe(${authentic}, ${TERMINAL_IDS.includes(id)})`, 180000);
          if (p) {
            row.back = p.back ?? null; row.paging = p.paging ?? null;
            if (p.back) { row.close = p.back.how; row.esc = Math.max(row.esc, Number(p.back.esc) || 0); }
          }
        }
        rows.push(row);
        open = null;                     // the probe closed the screen (or the next closeAll will), so no parent chain is kept
      }
      const elapsedMs = Date.now() - t0;
      const sum = summarise(rows, { boots, elapsedMs, unreachable, pixel, authentic });
      out.sizes[s] = { summary: sum, rows };
      fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
      console.log(`${s}:`);
      for (const l of sum.lines) console.log("  " + l);
      if (!sum.ok) process.exitCode = 1;           // exit 0 only when every verdict is clean
    }
    console.log("rows: " + JSON_OUT);
  } catch (e) { console.log("ERROR " + (e instanceof Error ? e.message : String(e))); process.exitCode ||= 1; }
  finally {
    fs.mkdirSync(OUT, { recursive: true });
    fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
    await cleanup();
  }
}

// main guard: the test imports this file for the three pure helpers and must not start Chrome
const norm = (/** @type {string} */ p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) await main();
