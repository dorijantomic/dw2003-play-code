// Look C kit core (web/ui-c/kit.js, story 3.3): the one stage fit (both forms), place, slot and anchor. Pure: no browser, no DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fit, place, slot } from "../web/ui-c/kit.js";
import { anchor, applyRel, dx, dy, snapRect } from "../web/ui-c/geometry.js";

const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const stage = (x0, x1) => ({ x0, y0: 0, x1, y1: 240 });

// ------------------------------------------------------------------------------------------------ the home form (fit(stage, 1140))
test("home form: index (undefined), 16:9, wider than 16:9, 4:3 and tall 9:16 stages", () => {
    // numbers worked out by hand from raw = (x1 - x0) / N(1140), k = clamp(raw, 0.5, 1), E = x0 - dx(0) * k
    const cases = [
        [undefined, 1, 0],                 // no stage: x0 = dx(0), x1 = dx(1280), raw about 1.12 -> k 1, E 0
        [stage(dx(0), dx(1280)), 1, 0],    // 16:9
        [stage(-80, 400), 1, -26.6667],    // wider than 16:9: k 1, E = x0 - dx(0)
        [stage(0, 320), 0.8421, 44.9123],  // 4:3
        [stage(92.5, 227.5), 0.5, 119.1667], // tall 9:16: raw < 0.5, floor 0.5
    ];
    for (const [s, k, E] of cases) {
        const f = fit(s, 1140);
        near(f.k, k);
        near(f.E, E);
    }
});

// ------------------------------------------------------------------------------------------------ the picker form (fit(stage, 458, { artLeft }))
test("picker form: identity when the stage is not narrower than the design, scaled about the left edge otherwise", () => {
    const artLeft = dx(477);
    const cases = [
        [undefined, 1, 0],        // no stage: x0 = dx(0) -> identity
        [stage(dx(0), dx(1280)), 1, 0],  // x0 <= dx(0) -> identity
        [stage(-80, 400), 1, 0],  // wider than 16:9 still returns the identity
        [stage(0, 320), 0.679, 36.2154],  // 4:3: raw = (artLeft - 0 - 2) * 3 / 458
        [stage(92.5, 227.5), 0.5, 119.1667], // tall: floor 0.5
    ];
    for (const [s, k, E] of cases) {
        const f = fit(s, 458, { artLeft });
        near(f.k, k);
        near(f.E, E);
    }
});

test("the two forms differ where the old copies differ: the wider-than-16:9 stage", () => {
    const s = stage(-80, 400);
    const home = fit(s, 1140);
    const picker = fit(s, 458, { artLeft: dx(477) });
    near(home.E, -26.6667);
    assert.equal(picker.E, 0);
    assert.notEqual(home.k - home.E, picker.k - picker.E, "a single formula cannot satisfy both forms");
});

// ------------------------------------------------------------------------------------------------ anchor
test("anchor: a claimed clip's native rect through its rel (the fold / slide the game applies)", () => {
    const part = { part: "card", rel: { a: 2, d: 3, e: 5, f: 7 }, x: 10, y: 20, w: 30, h: 40, bx: 2, by: -1 };
    const clip = { x: 10 + 2, y: 20 + -1, w: 30, h: 40 };
    assert.deepEqual(anchor(part), applyRel(clip, part.rel));
    assert.deepEqual(anchor(part), { x: 29, y: 64, w: 60, h: 120 });
    const identity = { part: "card", rel: { a: 1, d: 1, e: 0, f: 0 }, x: 3, y: 4, w: 5, h: 6, bx: 0, by: 0 };
    assert.deepEqual(anchor(identity), { x: 3, y: 4, w: 5, h: 6 });
});

// ------------------------------------------------------------------------------------------------ place
test("place: without a fit it is exactly snapRect (floor left/top, round right/bottom, bleed flag kept)", () => {
    const pl = { s: 3, sy: 3, ox: 160, oy: 0 };
    const origin = { x: 0, y: 0 };
    const limit = { left: 0, top: 0, right: 1280, bottom: 720 };
    const r = { x: 0, y: 17, w: 116, h: 42 };
    assert.deepEqual(place(r, pl, origin, limit), snapRect(r, pl, origin, limit));
    const noBleed = { x: 0, y: 17, w: 116, h: 42 };
    assert.deepEqual(place(noBleed, pl, origin, limit, { bleed: false }), snapRect(noBleed, pl, origin, limit, false));
    assert.equal(place(r, pl, origin, limit).left, 0, "bleeds to the stage edge");
    assert.equal(place(r, pl, origin, limit, { bleed: false }).left, 160, "text-like parts do not bleed");
});

test("place: with a fit it maps the root box (x' = k x + E, y' = k y, w' = k w, h' = k h) then snaps", () => {
    const pl = { s: 2, sy: 2, ox: 0, oy: 0 };
    const origin = { x: 0, y: 0 };
    const limit = { left: 0, top: 0, right: 640, bottom: 480 };
    const f = { k: 0.5, E: 10 };
    const r = { x: 20, y: 30, w: 40, h: 50 };
    assert.deepEqual(place(r, pl, origin, limit, { fit: f }), snapRect({ x: 0.5 * 20 + 10, y: 0.5 * 30, w: 20, h: 25 }, pl, origin, limit));
});

// ------------------------------------------------------------------------------------------------ slot
test("slot: design-px constants times --d after the fit, at two stage sizes", () => {
    const dp = { x: 300, y: 200, w: 150, h: 60 };
    const at16 = slot(dp, fit(stage(dx(0), dx(1280)), 1140));  // k 1, E 0
    near(at16.x, dx(300)); near(at16.y, dy(200)); near(at16.w, 50); near(at16.h, 20);
    const tall = slot(dp, fit(stage(92.5, 227.5), 1140));      // k 0.5, E 119.1667
    near(tall.x, 0.5 * dx(300) + 119.1667); near(tall.y, 0.5 * dy(200)); near(tall.w, 25); near(tall.h, 10);
});

test("slot: kit.ts exports exactly one slot function (the only place the number is computed)", () => {
    const src = readFileSync(new URL("../web/ui-c/kit.ts", import.meta.url), "utf8");
    assert.equal([...src.matchAll(/export function slot\b/g)].length, 1);
});
