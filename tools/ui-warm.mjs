#!/usr/bin/env node
// Dev tool (not shipped): the warm game browser. One headless Chrome on the AMD GPU is started once, left running, and recorded in a small
// state file (C:\Users\dorij\scratch\ui-alloy\warm.json). The UI tools attach to it over CDP and each opens its own window (a window, not a
// background tab, so its animation frames keep running), so several builders can check screens at the same time. A named window
// (--tab=<story-id>) is found by a small mapping file and reused already booted; a tool run with no name gets a fresh window that is
// closed again at the end. No warm browser answers = start one (no manual step). A broken named window is replaced by one fresh window.
// The browser is never killed here: it is the warm part. It is launched through a short-lived PowerShell Start-Process so it survives the tool.
//
// Direct use (Windows node):
//   node tools/ui-warm.mjs                 print the warm state and the named tabs
//   node tools/ui-warm.mjs --close=t1,t2   close those named tabs (the browser stays up)
//
// Exports for the tools:
//   ensureWarm()                 the running warm browser ({ port, browser, state }), started when needed
//   attachTab(name, {authentic}) connect a tab ({ client, targetId, isNew, ephemeral, name, browser, port }); name "" = fresh tab
//   closeTab(id, port)           close one target
//   connectCdp(wsUrl)            a small CDP client: send(method, params), ev(expr, ms, errorChars), close()
//   tabNameFor / safeTabFile     small pure helpers (tested)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The state folder the UI tools already use (outside the repo). A WSL/Linux node cannot use the Windows path (it would create literal
 * backslash names in the current folder, the repo root; B131), so it uses a WSL-side scratch folder instead. The Chrome binary only
 * exists on Windows, so this guard is about never writing tool output into the repo. */
export const WARM_DIR = process.platform === "win32" ? "C:\\Users\\dorij\\scratch\\ui-alloy" : path.join(os.tmpdir(), "dw2003-ui-alloy");
/** The warm browser's state file: its debug port and profile. */
export const WARM_STATE = path.join(WARM_DIR, "warm.json");
const WARM_LOCK = path.join(WARM_DIR, "warm.lock");
/** One small mapping file per named tab (no shared read-modify-write, so parallel builders never race). */
export const WARM_TABS = path.join(WARM_DIR, "warm-tabs");
/** The warm browser's own profile. */
export const WARM_PROFILE = path.join(WARM_DIR, "warm-profile");
/** The warm browser's debug port (the old tools used three fixed ports; one is enough now). */
export const WARM_PORT = 9460;
/** Chrome on this machine (the same two locations the old tools tried). */
const CHROME = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"].find((p) => fs.existsSync(p));
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * The flags the warm browser starts with: the old tools' flags plus three that keep background tabs running, so two builders' tabs can
 * check at the same time. None of them changes what the page renders.
 * @param {number} port @param {string} profile @returns {string[]}
 */
export function chromeArgs(port, profile) {
  return ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--disable-extensions",
    "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required", "--window-size=1920,1080",
    "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding", "about:blank"];
}

/** The tab name a run uses: an Authentic run on a named tab gets its own <name>-authentic tab (the mode is fixed at boot, so a reload would
 * be needed in the same tab). A run with no name is always a fresh tab. @param {string} name @param {boolean} [authentic] @returns {string} */
export function tabNameFor(name, authentic = false) {
  if (!name) return "";
  return authentic ? name + "-authentic" : name;
}

/** The mapping file name for a tab name: letters, digits, dot, dash and underscore only (a story id fits already). @param {string} name */
export function safeTabFile(name) {
  return name.replace(/[^A-Za-z0-9._-]/g, "_") || "_";
}

/** The mapping file of a named tab. @param {string} name */
function tabFile(name) {
  return path.join(WARM_TABS, safeTabFile(name) + ".json");
}

/** @returns {any | null} the saved warm state, or null when there is none (or it is unreadable) */
export function readWarmState() {
  try { return JSON.parse(fs.readFileSync(WARM_STATE, "utf8")); } catch { return null; }
}

/** @param {any} state */
function writeWarmState(state) {
  fs.mkdirSync(WARM_DIR, { recursive: true });
  fs.writeFileSync(WARM_STATE, JSON.stringify(state, null, 1));
}

/** @param {any} name @returns {any | null} */
function readTabFile(name) {
  try { return JSON.parse(fs.readFileSync(tabFile(name), "utf8")); } catch { return null; }
}

/** @param {string} name @param {any} value */
function writeTabFile(name, value) {
  fs.mkdirSync(WARM_TABS, { recursive: true });
  fs.writeFileSync(tabFile(name), JSON.stringify(value, null, 1));
}

/** @param {string} name */
function dropTabFile(name) {
  try { fs.unlinkSync(tabFile(name)); } catch {}
}

/** GET a small CDP HTTP endpoint with a short timeout. @param {number} port @param {string} pathname @param {string} [method] */
async function http(port, pathname, method = "GET") {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 1500);
  try {
    const r = await fetch(`http://127.0.0.1:${port}${pathname}`, { method, signal: ctl.signal });
    return r;
  } finally { clearTimeout(timer); }
}

/** The /json/version document, or null when no browser answers on the port. @param {number} port */
async function version(port) {
  try { const r = await http(port, "/json/version"); if (!r.ok) return null; return await r.json(); } catch { return null; }
}

/** The page targets of a browser. @param {number} port @returns {Promise<any[]>} */
async function pages(port) {
  try { const r = await http(port, "/json/list"); if (!r.ok) return []; const list = await r.json(); return Array.isArray(list) ? list : []; } catch { return []; }
}

/** Take the warm start lock (a stale lock older than 30 s is removed). @param {string} file @param {number} [ms] @returns {Promise<boolean>} */
async function lock(file, ms = 60000) {
  const t0 = Date.now();
  for (;;) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeFileSync(fd, String(process.pid));
      fs.closeSync(fd);
      return true;
    } catch (e) {
      if (e?.code !== "EEXIST") throw e;
      try { if (Date.now() - fs.statSync(file).mtimeMs > 30000) { fs.unlinkSync(file); continue; } } catch {}
      if (Date.now() - t0 > ms) return false;
      await sleep(200);
    }
  }
}

/** @param {string} file */
function unlock(file) {
  try { fs.unlinkSync(file); } catch {}
}

/**
 * The warm browser, started if it is not answering. The first process to need it holds a lock while it starts, so parallel builders do
 * not start two. The launched Chrome is detached and left running after this process exits (detached, so the command that started it does
 * not take it down; it keeps the Node event loop alive, which is why the tools end with an explicit process.exit after their output).
 * @param {{port?: number}} [opts]
 * @returns {Promise<{port: number, browser: string, state: any}>}
 */
export async function ensureWarm(opts = {}) {
  const state = readWarmState();
  const port = opts.port ?? (state && Number(state.port)) ?? WARM_PORT;
  let v = await version(port);
  if (v) {
    if (!state || Number(state.port) !== port) {
      const next = { port, profile: WARM_PROFILE, pid: null, chrome: String(v.Browser), started: new Date().toISOString() };
      writeWarmState(next);
      return { port, browser: String(v.Browser), state: next };
    }
    return { port, browser: String(v.Browser), state };
  }
  fs.mkdirSync(WARM_DIR, { recursive: true });
  fs.mkdirSync(WARM_PROFILE, { recursive: true });
  const got = await lock(WARM_LOCK);
  if (!got) throw new Error("warm browser lock is held");
  try {
    // another process may have started it while this one waited for the lock
    v = await version(port);
    if (v) return { port, browser: String(v.Browser), state: readWarmState() ?? { port } };
    if (!CHROME) throw new Error("Chrome not found");
    const profile = (state && typeof state.profile === "string" && state.profile) || WARM_PROFILE;
    // Launch through PowerShell's Start-Process. A detached Node child on Windows keeps the tool alive and can fail to launch from a
    // killed parent; the starter exits at once and Chrome runs on its own. PassThru gives the pid for the state file.
    const q = (/** @type {string} */ x) => "'" + x.replace(/'/g, "''") + "'";
    const starter = `$p = Start-Process -FilePath ${q(CHROME)} -ArgumentList @(${chromeArgs(port, profile).map(q).join(",")}) -WindowStyle Hidden -PassThru; Write-Output $p.Id`;
    const child = spawn("powershell.exe", ["-NoProfile", "-Command", starter], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const pid = await new Promise((res) => {
      let out = "";
      /** @type {ReturnType<typeof setTimeout>} */ let timer = setTimeout(() => res(null), 5000);
      child.stdout.on("data", (d) => { out += String(d); });
      child.stderr.resume();
      child.on("close", () => { clearTimeout(timer); res(Number((out.match(/\d+/) ?? [])[0]) || null); });
    });
    for (let i = 0; i < 160; i++) { v = await version(port); if (v) break; await sleep(250); }
    if (!v) throw new Error("warm Chrome did not start");
    const next = { port, profile, pid, chrome: String(v.Browser), started: new Date().toISOString() };
    writeWarmState(next);
    return { port, browser: String(v.Browser), state: next };
  } finally { unlock(WARM_LOCK); }
}

/** Create one page target in its own window, so every builder's tab stays visible and its animation frames keep running while another
 * run has focus (background tabs have requestAnimationFrame paused). Falls back to an ordinary tab if the browser endpoint refuses.
 * @param {number} port @returns {Promise<any>} the target, with its webSocketDebuggerUrl */
async function newTarget(port) {
  try {
    const v = await (await http(port, "/json/version")).json();
    if (v && v.webSocketDebuggerUrl) {
      const browser = await connectCdp(String(v.webSocketDebuggerUrl));
      try {
        const r = await browser.send("Target.createTarget", { url: "about:blank", newWindow: true });
        const targetId = r?.result?.targetId;
        if (targetId) {
          for (let i = 0; i < 40; i++) {
            const t = (await pages(port)).find((x) => x.id === targetId && x.type === "page" && x.webSocketDebuggerUrl);
            if (t) return t;
            await sleep(50);
          }
        }
      } finally { browser.close(); }
    }
  } catch {}
  for (const method of ["PUT", "GET"]) {
    try {
      const r = await http(port, "/json/new?about:blank", method);
      if (!r.ok) continue;
      const t = await r.json();
      if (t && t.id && t.webSocketDebuggerUrl) return t;
    } catch {}
  }
  throw new Error("could not open a tab in the warm browser");
}

/** Open (or find) one tab. A named tab is reused when its mapping still points at a live page target; a fresh tab otherwise.
 * @param {string} name @param {{authentic?: boolean, forceNew?: boolean, port?: number}} [opts]
 * @returns {Promise<{port: number, browser: string, targetId: string, wsUrl: string, isNew: boolean, ephemeral: boolean, name: string}>} */
export async function openTab(name = "", opts = {}) {
  const warm = await ensureWarm({ port: opts.port });
  const port = warm.port;
  const tabName = tabNameFor(name, !!opts.authentic);
  if (tabName && !opts.forceNew) {
    const saved = readTabFile(tabName);
    if (saved && saved.targetId) {
      const live = (await pages(port)).find((t) => t.id === saved.targetId && t.type === "page" && t.webSocketDebuggerUrl);
      if (live) return { port, browser: warm.browser, targetId: live.id, wsUrl: live.webSocketDebuggerUrl, isNew: false, ephemeral: false, name: tabName };
    }
  }
  const t = await newTarget(port);
  if (tabName) writeTabFile(tabName, { targetId: t.id, name: tabName, created: new Date().toISOString() });
  return { port, browser: warm.browser, targetId: t.id, wsUrl: t.webSocketDebuggerUrl, isNew: true, ephemeral: !tabName, name: tabName };
}

/** Close one page target (a window opened with Target.createTarget needs the browser endpoint; /json/close only handles ordinary tabs).
 * @param {string} targetId @param {number} port */
export async function closeTab(targetId, port = WARM_PORT) {
  if (!targetId) return;
  try {
    const v = await (await http(port, "/json/version")).json();
    if (v && v.webSocketDebuggerUrl) {
      const browser = await connectCdp(String(v.webSocketDebuggerUrl));
      try { await browser.send("Target.closeTarget", { targetId }); } finally { browser.close(); }
      return;
    }
  } catch {}
  try { await http(port, "/json/close/" + encodeURIComponent(targetId), "GET"); } catch {}
}

/** Close a named tab and drop its mapping. @param {string} name @param {number} [port] */
export async function closeNamedTab(name, port = WARM_PORT) {
  const saved = readTabFile(name);
  if (saved && saved.targetId) await closeTab(saved.targetId, port);
  dropTabFile(name);
}

/**
 * A small raw-CDP client over one page target's WebSocket.
 * @param {string} wsUrl
 * @param {{errorChars?: number}} [opts]
 * @returns {Promise<{ws: WebSocket, send: (method: string, params?: object) => Promise<any>, ev: (expr: string, ms?: number, errorChars?: number) => Promise<any>, close: () => void}>}
 */
export async function connectCdp(wsUrl, opts = {}) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = () => res(undefined); ws.onerror = () => rej(new Error("cdp connect failed")); });
  let nid = 0;
  /** @type {Map<number, (m: any) => void>} */
  const pend = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(String(m.data)); if (d.id && pend.has(d.id)) { pend.get(d.id)?.(d); pend.delete(d.id); } };
  ws.onclose = () => { for (const cb of pend.values()) cb({ failed: "browser closed" }); pend.clear(); };
  /** @param {string} method @param {object} [params] */
  const send = (method, params = {}) => new Promise((res, rej) => {
    if (ws.readyState !== 1) return rej(new Error("cdp closed"));
    const id = ++nid;
    pend.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
  /** @param {string} expr @param {number} [ms] @param {number} [errorChars] */
  const ev = async (expr, ms = 120000, errorChars = opts.errorChars ?? 300) => {
    /** @type {ReturnType<typeof setTimeout> | undefined} */
    let timer;
    const r = await Promise.race([send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }),
      new Promise((res) => { timer = setTimeout(() => res({ timeout: true }), ms); })]);
    clearTimeout(timer);
    if (r.failed) throw new Error(r.failed);
    if (r.timeout) throw new Error("evaluate timeout: " + expr.slice(0, 80));
    if (r.result?.exceptionDetails) throw new Error("page error: " + String(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text).slice(0, errorChars));
    return r.result?.result?.value;
  };
  const close = () => { try { ws.close(); } catch {} };
  return { ws, send, ev, close };
}

/**
 * Attach one tab and connect to it. If the named tab's WebSocket no longer answers, the tab is closed and one fresh tab is opened for the
 * same name (the "page/tab broke" fallback in one place).
 * @param {string} name @param {{authentic?: boolean, forceNew?: boolean}} [opts]
 * @returns {Promise<{client: Awaited<ReturnType<typeof connectCdp>>, port: number, browser: string, targetId: string, isNew: boolean, ephemeral: boolean, name: string}>}
 */
export async function attachTab(name = "", opts = {}) {
  let tab = await openTab(name, opts);
  try {
    const client = await connectCdp(tab.wsUrl);
    return { ...tab, client };
  } catch (e) {
    await closeTab(tab.targetId, tab.port);
    if (tab.name) dropTabFile(tab.name);
    tab = await openTab(name, { ...opts, forceNew: true });
    const client = await connectCdp(tab.wsUrl);
    return { ...tab, client };
  }
}

/** Print the warm browser and its named tabs. */
async function cli() {
  const args = process.argv.slice(2);
  const closes = args.filter((a) => a.startsWith("--close=")).flatMap((a) => a.slice(8).split(",")).map((s) => s.trim()).filter(Boolean);
  const warm = await ensureWarm();
  if (closes.length) {
    for (const name of closes) await closeNamedTab(name, warm.port);
    console.log("closed " + closes.join(","));
    return;
  }
  const state = readWarmState();
  console.log(JSON.stringify({ port: warm.port, chrome: warm.browser, profile: state?.profile ?? WARM_PROFILE }, null, 1));
  try { for (const f of fs.readdirSync(WARM_TABS).filter((f) => f.endsWith(".json"))) console.log("tab " + f.replace(/\.json$/, "")); } catch {}
}

const norm = (/** @type {string} */ p) => path.resolve(p).replace(/\\/g, "/").toLowerCase();
if (process.argv[1] && norm(process.argv[1]) === norm(fileURLToPath(import.meta.url))) await cli();
