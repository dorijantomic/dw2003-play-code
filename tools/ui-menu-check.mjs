#!/usr/bin/env node
// Dev tool (not shipped): ONE sweep of every look C menu screen at four window sizes, through the page-side drivers.
//   run (Windows node, it launches its own hidden Chrome on the AMD GPU):
//     node tools/ui-menu-check.mjs [--sizes=1280x720,1920x1080] [--limit=N]
// The drivers live outside the repo (the dev box): C:\Users\dorij\scratch\ui-remaster\tmp\drv.js (window.__drv: openScreen(id),
// press, sleep, numbers()) and ...\sweep.js (window.__sweep(ids, {w,h,esc}): each screen in its own same-origin iframe, one row
// per id: layers up (look C on?), worst px, flat unclaimed, overflow, and the back path after each Escape).
// Raw CDP over WebSocket (no Playwright), own profile + debug port, Chrome killed at the end. Prints the WebGL renderer first and
// stops on SwiftShader / llvmpipe. The server on localhost:8090 must already be up ("server down", exit 2).
// Output: ONE short summary on stdout, every row in C:\Users\dorij\scratch\ui-alloy\menu-check.json. No screenshots.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";

const OUT = "C:\\Users\\dorij\\scratch\\ui-alloy";
const PROFILE = OUT + "\\menu-profile";
const JSON_OUT = OUT + "\\menu-check.json";
const TMP = "C:\\Users\\dorij\\scratch\\ui-remaster\\tmp";
const DRV = TMP + "\\drv.js";
const SWEEP = TMP + "\\sweep.js";
const PORT = 9449;
const HOST = "http://localhost:8090/__menu-check-host";     // a plain 404 page on the game's own origin: only a host for the sweep iframes
const CHROME = ["C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe", "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe"].find((p) => fs.existsSync(p));
const SIZES = (() => { const a = process.argv.slice(2).find((x) => x.startsWith("--sizes=")); return a ? a.slice(8).split(",").map((s) => s.trim()).filter(Boolean) : ["1280x720", "1920x1080", "2560x1440", "720x1280"]; })();
const LIMIT = (() => { const a = process.argv.slice(2).find((x) => x.startsWith("--limit=")); return a ? Math.max(1, +a.slice(8)) : 0; })();
const ESC = 6;                                              // Escapes per screen on the back path (a deep chain needs a few)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ------------------------------------------------------------------------------------------------ chrome + cdp
let chrome = null, ws = null, nid = 0;
const pend = new Map();
const failAll = (why) => { for (const cb of pend.values()) cb({ failed: why }); pend.clear(); };
async function launch() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(PROFILE, { recursive: true });
  const up = await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false);
  if (up) throw new Error(`debug port ${PORT} already in use (a stale run?)`);
  chrome = spawn(CHROME, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--no-first-run", "--disable-extensions",
    "--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required", "--window-size=1920,1080", "about:blank"],
  { windowsHide: true, stdio: "ignore", detached: false });
  chrome.on("exit", () => failAll("browser closed"));
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); if (r.ok) break; } catch {} await sleep(250); }
  const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
  const pg = list.find((t) => t.type === "page");
  ws = new WebSocket(pg.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error("cdp connect failed")); });
  ws.onclose = () => failAll("browser closed");
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
}
const send = (method, params = {}) => new Promise((res, rej) => { if (!ws || ws.readyState !== 1) return rej(new Error("cdp closed")); const id = ++nid; pend.set(id, res); ws.send(JSON.stringify({ id, method, params })); });
async function ev(expr, ms = 120000) {
  let timer;
  const r = await Promise.race([send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }), new Promise((res) => { timer = setTimeout(() => res({ timeout: true }), ms); })]);
  clearTimeout(timer);
  if (r.failed) throw new Error(r.failed);
  if (r.timeout) throw new Error("evaluate timeout: " + expr.slice(0, 80));
  if (r.result?.exceptionDetails) throw new Error("page error: " + (r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text).slice(0, 300));
  return r.result?.result?.value;
}
function killAll() {
  try { ws?.close(); } catch {}
  if (chrome?.pid) { try { execFileSync("taskkill", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
}
process.on("exit", killAll);
process.on("SIGINT", () => { killAll(); process.exit(2); });

async function serverUp() {
  try { const r = await fetch("http://localhost:8090/index.html"); return r.ok; } catch { return false; }
}

/** The back path after each Escape: not look C when look C held a layer up but drew nothing (the old pixels showed instead). */
function backOf(row) {
  const steps = (row.back || "").split(" > ").filter(Boolean).map((s) => { const p = s.split(":"); return { L: p[0], parts: +p[1] || 0, worst: +p[2] || 0 }; });
  const blank = steps.filter((s) => s.L !== "-" && s.parts === 0);
  if (blank.length) return { ok: false, why: "drew nothing on " + blank.map((s) => s.L).join(",") };
  if (steps.length && steps[steps.length - 1].L !== "-") return { ok: true, why: "still in " + steps[steps.length - 1].L + " (not a look problem)" };
  return { ok: true, why: "" };
}

// ------------------------------------------------------------------------------------------------ main
const out = { when: new Date().toISOString(), renderer: "", sizes: {}, ids: [] };
try {
  if (!(await serverUp())) { console.log("server down"); process.exit(2); }
  for (const f of [DRV, SWEEP]) if (!fs.existsSync(f)) { console.log("driver missing: " + f); process.exit(4); }
  const drvSrc = fs.readFileSync(DRV, "utf8"), sweepSrc = fs.readFileSync(SWEEP, "utf8");
  await launch();
  await send("Runtime.enable"); await send("Page.enable");
  const gl = await ev(`(()=>{const g=document.createElement('canvas').getContext('webgl'); const e=g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(e.UNMASKED_RENDERER_WEBGL);})()`);
  out.renderer = gl;
  console.log("renderer: " + gl);
  if (/swiftshader|llvmpipe|software/i.test(gl) || !/AMD|Radeon/i.test(gl)) { console.log("STOP: not the AMD GPU"); process.exitCode = 3; throw new Error("software renderer"); }

  await send("Page.navigate", { url: HOST });
  await sleep(1200);
  await ev(`localStorage.setItem("assetMode","hd"); localStorage.setItem("dw2003.windowFill","1");`);     // look C on (web/game.ts: setLook(assetMode() === "hd"))
  await ev(`window.__drvSrc = ${JSON.stringify(drvSrc)}; 1`);
  await ev(`(${sweepSrc})()`);

  // the screen ids the drivers support: every scripted row of the lab table (steps: null rows have no key script to run)
  let ids = await ev(`(async () => { const m = await import("/ui-lab-screens.js?_=" + Date.now()); return m.LAB_SCREENS.map((r) => ({ id: r.id, task: r.task, steps: !!r.steps && r.steps.length })); })()`);
  ids = Array.isArray(ids) ? ids : [];
  const all = ids.filter((r) => r.steps);
  if (!all.length) throw new Error("no screen ids from ui-lab-screens.js");
  out.ids = all.map((r) => r.id + (r.task === "pixel" ? "*" : ""));       // * = pixel by design (left out of the look C verdicts)
  let run = all.map((r) => r.id);
  if (LIMIT) run = run.slice(0, LIMIT);
  const pixel = new Set(all.filter((r) => r.task === "pixel").map((r) => r.id));

  for (const s of SIZES) {
    const [w, h] = s.split("x").map(Number);
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await sleep(800);
    let rows = await ev(`window.__sweep(${JSON.stringify(run)}, {w:${w}, h:${h}, esc:${ESC}, settle:1500})`, 3600000);
    rows = Array.isArray(rows) ? rows : [{ id: "sweep", err: "no rows: " + JSON.stringify(rows).slice(0, 200), worst: 0, parts: 0, flat: 0, ovf: [], L: "" }];
    for (const r of rows) { const b = backOf(r); r.backNot = b.ok ? 0 : 1; r.backWhy = b.why; r.look = !!(r.L && r.parts > 0); r.pixel = pixel.has(r.id); }
    out.sizes[s] = rows;
    fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
    const v = rows.filter((r) => !r.pixel);
    const n = (f) => v.filter(f).length;
    console.log(`${s}: ${rows.length} screens, worst>0 ${n((r) => r.worst > 0)}, flat>0 ${n((r) => r.flat > 0)}, overflow ${n((r) => (r.ovf || []).length)}, ` +
      `back-path-not-look-C ${n((r) => r.backNot)}, look C off ${n((r) => !r.look && !r.err)}, errors ${rows.filter((r) => r.err).length}`);
    const bad = v.filter((r) => r.worst > 0 || r.flat > 0 || (r.ovf || []).length || r.backNot || r.err);
    for (const r of bad) console.log(`  ${r.id} worst=${r.worst} flat=${r.flat} ovf=${(r.ovf || []).length} back=${r.backNot}${r.err ? " err=" + r.err : ""}${r.backWhy ? " (" + r.backWhy + ")" : ""}`.slice(0, 300));
    const off = v.filter((r) => !r.look && !r.err);
    if (off.length) console.log(`  look C off: ${off.map((r) => r.id).join(",")}`);
  }
  const worst = Math.max(0, ...Object.values(out.sizes).flat().map((r) => r.worst || 0));
  console.log(`MENU worst px overall ${worst}; rows: ${JSON_OUT}`);
} catch (e) { if (process.exitCode !== 3) console.log("ERROR " + e.message); process.exitCode ||= 1; }
finally {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
  killAll();
}
