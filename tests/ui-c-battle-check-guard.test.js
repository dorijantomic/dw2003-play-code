// tools/ui-battle-check.mjs runs its in-page script again on every run in a re-used tab (--tab=NAME). A pop observer installed
// each time would stack, and every pop would be logged once per observer (B111, B112, B130: "created 2 / 5 / 14 for 1 event").
// The tool must keep exactly one observer per document and no leftover diagnostics.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const src = fs.readFileSync(new URL("../tools/ui-battle-check.mjs", import.meta.url), "utf8");

test("the pop observer is installed once and the old one is disconnected first", () => {
    assert.equal(src.match(/new MutationObserver/g)?.length, 1, "one observer constructor in the tool");
    const at = src.indexOf("new MutationObserver");
    const before = src.slice(Math.max(0, at - 400), at);
    assert.match(before, /window\.__popObserver\)\s*window\.__popObserver\.disconnect\(\)/, "the previous observer is disconnected before a new one is made");
    assert.match(src, /window\.__popObserver = new MutationObserver/, "the observer is kept on the window so a re-run can reach it");
    assert.match(src, /window\.__popObserver\.observe\(/);
});

test("the freeze style is not added twice either", () => {
    assert.match(src, /querySelectorAll\("style\[data-chk-freeze\]"\)\.forEach\(\(e\) => e\.remove\(\)\)/);
    assert.match(src, /setAttribute\("data-chk-freeze", ""\)/);
});

test("the rule stays strict: exactly one pop element per event", () => {
    assert.match(src, /worstN === 1/);
});

test("no leftover diagnostics of the stopped builder", () => {
    assert.ok(!/POPDIAG|__popRem/.test(src));
});
