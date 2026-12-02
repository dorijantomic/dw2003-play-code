// tools/ui-screens.mjs: the pure helpers (renderer guard, walk order, summary, paging, terminal ids). Pure: no browser, no Chrome (the
// tool's main guard keeps it idle). The same-js base-folder check at the end is the one test that starts a node child, still no browser.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LAB_SCREENS } from "../web/ui-lab-screens.js";
import { rendererOk, walkOrder, summarise, median, pickIds, unreachableIds, pixelIds, pagingTexts, TERMINAL_IDS } from "../tools/ui-screens.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");

test("rendererOk: the AMD GPU passes, every software renderer is refused", () => {
    assert.equal(rendererOk("ANGLE (AMD, AMD Radeon RX 9060 XT)"), true);
    assert.equal(rendererOk("Google SwiftShader"), false);
    assert.equal(rendererOk("llvmpipe"), false);
    assert.equal(rendererOk("Microsoft Basic Render Driver"), false);
    assert.equal(rendererOk(""), false);
    assert.equal(rendererOk(undefined), false);
});

test("walkOrder: every scripted non-pixel row once, parents before children", () => {
    const want = LAB_SCREENS.filter((r) => r.steps && r.task !== "pixel").map((r) => r.id);
    const order = walkOrder(LAB_SCREENS);
    assert.equal(order.length, want.length);
    assert.equal(order.length, 91, "91 scripted non-pixel rows: assetmode is the DOM chooser (task pixel), field/title/cardduel were already pixel");
    assert.equal(new Set(order).size, order.length, "no id twice");
    assert.deepEqual([...order].sort(), [...want].sort());
    const at = new Map(order.map((id, i) => [id, i]));
    for (const r of LAB_SCREENS) {
        if (!at.has(r.id) || !r.parent) continue;
        assert.ok(at.has(r.parent), r.id + ": parent walked");
        assert.ok(at.get(r.parent) < at.get(r.id), r.id + " after its parent " + r.parent);
    }
});

test("walkOrder: depth first on a small table, a pixel or unscripted row is left out", () => {
    const t = [
        { id: "a", task: "T1", steps: [["wait", 1]] },
        { id: "b", task: "T1", steps: [["wait", 1]] },
        { id: "a1", task: "T1", parent: "a", steps: [["wait", 1]] },
        { id: "a1x", task: "T1", parent: "a1", steps: [["wait", 1]] },
        { id: "a2", task: "T1", parent: "a", steps: [["wait", 1]] },
        { id: "px", task: "pixel", steps: [["wait", 1]] },
        { id: "nul", task: "T1", steps: null },
    ];
    assert.deepEqual(walkOrder(t), ["a", "a1", "a1x", "a2", "b"]);
});

test("summarise: boots, reloads, elapsed band and the slow list", () => {
    const row = (id, over = {}) => ({ id, ms: 1000, reload: false, openMs: 20, openMax: 30, opens: [20, 20, 20, 20, 30], ...over });
    const s = summarise([row("a"), row("b", { reload: true }), row("c", { openMs: 640 })], { elapsedMs: 100000 });
    assert.equal(s.boots, 1);
    assert.equal(s.reloads, 1);
    assert.deepEqual(s.reloadIds, ["b"]);
    assert.deepEqual(s.slow, ["c 640"]);
    assert.ok(s.lines.includes("boots 1") && s.lines.includes("reloads 1 (b)"));
    const band = (sec) => summarise([row("a")], { elapsedMs: sec * 1000 }).band;
    assert.equal(band(120), "stretch");
    assert.equal(band(121), "good");
    assert.equal(band(240), "good");
    assert.equal(band(241), "passable");
    assert.equal(band(300), "passable");
    assert.equal(band(301), "over 300");
    assert.match(summarise([row("a")], { elapsedMs: 90000 }).lines.join("\n"), /elapsed 90 s stretch/);
});

test("pickIds: --ids keeps only the listed ids, in the walk order; empty keeps them all", () => {
    const order = ["home", "party", "items", "shop"];
    assert.deepEqual(pickIds(order, "shop,home"), ["home", "shop"], "the walk order, not the typed order");
    assert.deepEqual(pickIds(order, "nope,items"), ["items"], "an unknown id is simply not there");
    assert.deepEqual(pickIds(order, ""), order);
    assert.deepEqual(pickIds(order, "  "), order);
});

test("median", () => {    assert.equal(median([]), null);
    assert.equal(median([5, 1, 3]), 3);
    assert.equal(median([1, 2, 3, 4]), 2.5);
});

test("unreachableIds / pixelIds: the table's unscripted rows and its pixel rows, named not judged", () => {
    assert.deepEqual(unreachableIds(LAB_SCREENS), [], "every non-pixel row is scripted after story 6.1");
    assert.deepEqual(pixelIds(LAB_SCREENS), ["assetmode", "field", "title", "cardduel"], "assetmode is the DOM chooser (no look C by design); the other three were already pixel");
    const t = [
        { id: "a", task: "T1", steps: [["wait", 1]] },
        { id: "b", task: "T1", steps: null },
        { id: "px", task: "pixel", steps: null },
    ];
    assert.deepEqual(unreachableIds(t), ["b"], "a pixel row is marked, never unreachable");
    assert.deepEqual(pixelIds(t), ["px"]);
});

test("summarise: a row with worst above 0 fails alone (the exit-code rule)", () => {
    const row = (id, over = {}) => ({ id, ms: 1000, reload: false, openMs: 20, openMax: 30, opens: [20], ...over });
    const s = summarise([row("ok"), row("bad", { worst: 2 }), row("fine", { worst: 0 })], { elapsedMs: 1000 });
    assert.equal(s.ok, false);
    assert.deepEqual(s.failing, ["bad"]);
    assert.equal(s.passed, 2);
    assert.ok(s.lines.some((l) => l.startsWith("failing bad worst 2")), "the bad id is the one line under failing");
    assert.ok(!s.lines.some((l) => l.startsWith("failing ok") || l.startsWith("failing fine")));
    assert.equal(summarise([row("ok")], { elapsedMs: 1000 }).ok, true);
});

test("summarise: overflow, back-path and paging failures each fail their id", () => {
    const row = (id, over = {}) => ({ id, ms: 1000, reload: false, openMs: 20, openMax: 30, opens: [20], ...over });
    const s = summarise([
        row("over", { overflow: 1 }),
        row("back", { back: { steps: [], esc: 1, how: "escape", fail: true, why: "drew nothing on menu" } }),
        row("page", { paging: { state: "fail", why: "texts changed (3 -> 4)" } }),
        row("clean", { paging: { state: "n/a", why: "" } }),
    ], { elapsedMs: 1000 });
    assert.deepEqual(s.failing, ["over", "back", "page"]);
    assert.equal(s.passed, 1);
    assert.equal(s.ok, false);
});

test("summarise: the Authentic pass is clean only at zero layers; pixel rows and unreachable ids have no verdict", () => {
    const row = (id, over = {}) => ({ id, ms: 1000, reload: false, openMs: null, openMax: null, opens: [null], layers: 0, ...over });
    const auth = summarise([row("a"), row("b", { layers: 2 })], { authentic: true, elapsedMs: 1000 });
    assert.deepEqual(auth.failing, ["b"], "an Authentic layer fails; the zero-layer id passes");
    assert.equal(auth.ok, false);
    const s = summarise([row("a")], {
        elapsedMs: 1000, authentic: true,
        unreachable: ["nul1", "nul2"], pixel: ["px1", "px2"],
    });
    assert.equal(s.ok, true, "zero layers everywhere is clean in the Authentic pass");
    assert.deepEqual(s.unreachable, ["nul1", "nul2"]);
    assert.deepEqual(s.pixel, ["px1", "px2"]);
    assert.ok(s.lines.includes("unreachable 2 (nul1,nul2)"));
    assert.ok(s.lines.includes("pixel 2 (px1*,px2*)"));
    assert.equal(s.ids, 1, "unreachable and pixel ids are counted in neither passed nor failed");
    assert.equal(s.passed, 1);
});

test("pagingTexts: the blinking page-key chips are not page content (B126)", () => {
    assert.deepEqual(pagingTexts(["Kotemon digivolve", "1", "/4", "R1"]), ["Kotemon digivolve", "1", "/4"]);
    assert.deepEqual(pagingTexts(["2", "/4", "L1", "R1"]), ["2", "/4"]);
    assert.deepEqual(pagingTexts(["a", "L2", "R2"]), ["a"], "every page-key run is left out");
    assert.deepEqual(pagingTexts([]), []);
});

test("TERMINAL_IDS: the END card is the only screen with no Escape path (B127)", () => {
    assert.deepEqual([...TERMINAL_IDS], ["end"]);
    assert.equal(TERMINAL_IDS.includes("end"), true);
    assert.equal(TERMINAL_IDS.includes("home"), false);
});

test("same-js --base-folder reads a snapshot folder and still catches a runtime token (B134)", () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "same-js-folder-test-"));
    const rel = "web/ui-c/pages.ts";
    const current = fs.readFileSync(path.join(ROOT, rel), "utf8");
    const mirror = path.join(tmp, rel);
    const run = () => execFileSync(process.execPath, [path.join(ROOT, "tools/rewrite/same-js.mjs"), "--base-folder", tmp, rel], { cwd: ROOT, encoding: "utf8" });
    try {
        fs.mkdirSync(path.dirname(mirror), { recursive: true });
        fs.writeFileSync(mirror, current);
        assert.match(run(), /same-js: 1 files same/, "a mirror of the current file is token-identical");
        fs.writeFileSync(mirror, current + "\nconst sameJsBaseFolderProbe = 1;\n");
        assert.throws(run, (e) => /1 of 1 files differ from /.test(String(e.stdout)), "a runtime token in the base is a mismatch");
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});
