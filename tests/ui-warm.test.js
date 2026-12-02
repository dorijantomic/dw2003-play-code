// tools/ui-warm.mjs: the shared warm Chrome (one browser, one tab per run, a named tab reused). Pure helpers and the tool wiring only:
// nothing here starts Chrome (the module is imported, its CLI guard keeps the browser idle).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tabNameFor, safeTabFile, chromeArgs, WARM_PORT, WARM_DIR, WARM_STATE, WARM_TABS, WARM_PROFILE } from "../tools/ui-warm.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const toolText = (name) => fs.readFileSync(path.join(HERE, "..", "tools", name), "utf8");

test("tabNameFor: a named run keeps its name; Authentic gets its own tab; no name is always a fresh tab", () => {
    assert.equal(tabNameFor(""), "");
    assert.equal(tabNameFor("", true), "");
    assert.equal(tabNameFor("story4.2"), "story4.2");
    assert.equal(tabNameFor("story4.2", false), "story4.2");
    assert.equal(tabNameFor("story4.2", true), "story4.2-authentic");
});

test("safeTabFile: a story id fits, other characters are replaced, empty is one safe name", () => {
    assert.equal(safeTabFile("story4.2"), "story4.2");
    assert.equal(safeTabFile("t1"), "t1");
    assert.equal(safeTabFile("story/4.2 x"), "story_4.2_x");
    assert.equal(safeTabFile("a-b_c.1"), "a-b_c.1");
    assert.equal(safeTabFile(""), "_");
});

test("chromeArgs: the same headless AMD flags, the debugging port and profile, and no software renderer", () => {
    const args = chromeArgs(WARM_PORT, "C:\\profile");
    assert.ok(args.includes("--headless=new"));
    assert.ok(args.includes("--remote-debugging-port=" + WARM_PORT));
    assert.ok(args.includes("--user-data-dir=C:\\profile"));
    for (const f of ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu", "--disable-background-timer-throttling"]) assert.ok(args.includes(f), f);
    assert.equal(args.some((a) => /swiftshader|llvmpipe/i.test(a)), false, "never a software renderer");
    assert.equal(args.at(-1), "about:blank");
});

test("the three UI tools attach to the warm browser instead of launching their own Chrome", () => {
    for (const name of ["ui-screens.mjs", "ui-mock-compare.mjs", "ui-battle-check.mjs"]) {
        const src = toolText(name);
        assert.match(src, /from "\.\/ui-warm\.mjs"/, name + " imports the warm module");
        assert.match(src, /attachTab\(/, name + " opens its own tab");
        assert.equal(/taskkill|--remote-debugging-port|user-data-dir/.test(src), false, name + " has no private Chrome launch left");
    }
});

test("the scratch paths are absolute and never inside the repo (B131)", () => {
    const repo = path.resolve(process.cwd());
    for (const p of [WARM_DIR, WARM_STATE, WARM_TABS, WARM_PROFILE]) {
        assert.equal(path.isAbsolute(p), true, p + " is absolute");
        assert.equal(path.resolve(p).startsWith(repo + path.sep), false, p + " is outside the repo root");
    }
    assert.equal(WARM_STATE, path.join(WARM_DIR, "warm.json"));
});

test("ui-screens guards its output folder on the platform (B131)", () => {
    const src = toolText("ui-screens.mjs");
    assert.match(src, /const OUT = process\.platform === "win32" \? /, "OUT picks the Windows path only on win32");
    assert.equal(/const OUT = "C:/.test(src), false, "no unconditional Windows output path");
});
