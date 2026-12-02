// Look C reader / kit render M-4 confirm, question and quantity (KP-9): pure claims and runs in, plain data and part descriptors out.
// No placement in the reader, no DOM, no game state. Mirrors tests/ui-c-read-home.test.js (story 4.2).
import test from "node:test";
import assert from "node:assert/strict";
import { readConfirm, readQuantity } from "../web/ui-c/read-window.js";
import { renderConfirm, renderSpinner, renderSpinArrows, KIT_SPINNER } from "../web/ui-c/kit-confirm.js";
import { CONFIRM, ID } from "../web/ui-c/base.js";

const run = (text, x, y, o = {}) => ({ text, x, y, kind: 1, face: null, w: text.length * 6, ...o });
const part = (name, x, y, w, h, o = {}) => ({ part: name, x, y, bx: 0, by: 0, w, h, rel: ID, row: 0, ...o });
const byKey = (out, re) => out.filter((d) => re.test(d.key));
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

const confirmScene = (cursor, cursorY) => ({
    parts: [part("confirm", 100, 60, 120, 40, { layer: "over" })],
    runs: [run("Buy", 130, 68), run("No", 130, 82), run(cursor, 120, cursorY)],
});

test("read: a two-row confirm with exactly one focused row, the cursor's own", () => {
    for (const [cy, on] of [[68, 0], [82, 1]]) {
        const model = readConfirm(confirmScene("[enter]", cy).parts[0], confirmScene("[enter]", cy).runs);
        assert.deepEqual(model.rows.map((r) => r.label.text), ["Buy", "No"]);
        assert.equal(model.rows.filter((r) => r.focus).length, 1);
        assert.equal(model.rows.findIndex((r) => r.focus), on);
        assert.equal(model.prompt, null);
        assert.equal(model.pitch, 14);
        assert.equal(model.cursor.text, "[enter]");
    }
});

test("read: no claims / no runs gives empty rows and never throws", () => {
    const model = readConfirm(part("confirm", 0, 0, 0, 0), []);
    assert.deepEqual(model.rows, []);
    assert.equal(model.prompt, null);
    assert.equal(model.cursor, null);
});

test("kit render: focused row breaks out at 24 dp in with one focus marker, plain row uses hairline divider, box's own layer", () => {
    const scene = confirmScene("[enter]", 82);
    const out = [];
    renderConfirm(scene.parts[0], 0, scene.runs, new Set(), out);
    const plates = byKey(out, /^win0\.row\d\.plate$/);
    assert.equal(plates.length, 1);
    assert.equal(plates[0].key, "win0.row1.plate");
    near(plates[0].rect.x, 100 + CONFIRM.onIn);
    assert.equal(plates[0].shape, "bl");
    assert.equal(plates[0].focus, true, "the one data-uic-focus marker");
    assert.equal(plates[0].layer, "over", "the focused ribbon follows the box's layer");
    assert.equal(byKey(out, /^win0\.plate$/)[0].layer, "over");
    assert.equal(byKey(out, /^win0\.row1\.label$/)[0].color, "var(--c-gold)");
    assert.ok(out.find((d) => d.key === "win0.orb"), "the orb cursor on the focused row");
});

test("read: the question box's top line is the prompt when the cursor is not on it", () => {
    const p = part("question", 0, 172, 320, 50, { layer: "over" });
    const runs = [run("Download your partner Digimon now?", 18, 176), run("Yes, please!", 28, 190), run("Not yet.", 28, 204), run("[select]", 18, 204)];
    const model = readConfirm(p, runs, true);
    assert.equal(model.prompt.text, "Download your partner Digimon now?");
    assert.deepEqual(model.rows.map((r) => r.label.text), ["Yes, please!", "Not yet."]);
    assert.equal(model.rows[1].focus, true);
});

test("read: with the cursor on the top line the question box has no prompt", () => {
    const p = part("question", 0, 172, 320, 50, { layer: "over" });
    const runs = [run("Yes", 28, 190), run("No", 28, 204), run("[enter]", 18, 190)];
    assert.equal(readConfirm(p, runs, true).prompt, null);
});

test("read + kit render: spinner count is the run inside the clip, right-anchored, box edge live", () => {
    const p = part("spinner", 200, 100, 60, 20);
    const runs = [run("X", 210, 105), run("3", 238, 105, { right: 250 })];
    assert.equal(readQuantity(p, runs).count.text, "3");
    const out = [];
    renderSpinner(p, 0, runs, new Set(), out);
    assert.equal(out.find((d) => d.part === "spinner").edge, "var(--c-focus)");
    const count = out.find((d) => d.key === "spin0.count");
    assert.deepEqual([count.text, count.role, count.align, count.sizeDp, count.lineDp], ["3", "number", "right", KIT_SPINNER.countDp, KIT_SPINNER.countLineDp]);
    near(count.rect.x + count.rect.w, 250);
    near(count.rect.y + count.rect.h / 2, 110);
    assert.equal(out.find((d) => d.key === "spin0.x").color, "var(--c-dim-label)");
});

test("kit render: no count run means no count element", () => {
    const out = [];
    renderSpinner(part("spinner", 200, 100, 60, 20), 0, [run("X", 210, 105)], new Set(), out);
    assert.equal(out.find((d) => d.key === "spin0.count"), undefined);
    assert.ok(out.find((d) => d.key === "spin0.x"));
});

test("kit render: the arrows sit on the spinner box's centre line", () => {
    const out = [];
    const parts = [part("spinner", 200, 100, 60, 20), part("spinArrows", 256, 97, 8, 20)];
    renderSpinArrows(parts[1], 0, parts, out);
    const arrows = out.find((d) => d.part === "spinArrows");
    near(arrows.rect.x + arrows.rect.w / 2, 260);
    near(arrows.rect.y + arrows.rect.h / 2, 110);
});
