// Placement-code counts (tools/ui-placement-count.mjs): the pure countText helper and the baseline rule.
import test from "node:test";
import assert from "node:assert/strict";
import { countText } from "../tools/ui-placement-count.mjs";

test("countText counts applyRel( calls and hex literals", () => {
    const c = countText("applyRel(r, m) applyRel(r, m) #fff #0b1222 var(--c-focus)");
    assert.equal(c.applyRel, 2);
    assert.equal(c.hex, 2);
});

test("countText counts dx( and dy( calls apart", () => {
    const c = countText("dx(1) dy(2) dx(3)");
    assert.equal(c.dx, 2);
    assert.equal(c.dy, 1);
});

test("countText does not count a name that only ends in dx / dy (balloonBody, panelBody)", () => {
    const c = countText("export function balloonBody(parts) { return balloonBody(parts); } panelBody(x) layoutDx(1)");
    assert.equal(c.dx, 0);
    assert.equal(c.dy, 0);
    assert.equal(countText("dx(1) + dy(2)").dx, 1);
    assert.equal(countText("dx(1) + dy(2)").dy, 1);
});

test("countText lines are the wc -l newline count", () => {
    assert.equal(countText("").lines, 0);
    assert.equal(countText("a\nb\n").lines, 2);
    assert.equal(countText("a\nb").lines, 1);
});

test("countText does not take #${...}, url(#id) or a non-hex id for a colour", () => {
    const c = countText("`#${hex(0xf5)}` url(#uic-home-orb) #uic-home-orb #e0f2fe");
    assert.equal(c.hex, 1);
});

test("countText on the story's example strings", () => {
    assert.deepEqual(countText("applyRel(r, m) applyRel(r, m)\n#fff #0b1222\nvar(--c-focus)\n"), {
        lines: 3,
        applyRel: 2,
        dx: 0,
        dy: 0,
        hex: 2,
    });
});
