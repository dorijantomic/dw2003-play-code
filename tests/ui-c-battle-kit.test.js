// Look C story 4.5: the battle HUD parts the kit spec says fit run on the kit -- the command rows (KP-2), the
// enemy HP bar (KP-5) and the close-up bezel's outer box recorded as golden numbers (story 4.1's method). The bezel
// itself is kept as it is (OQ-3: "Keep it as it is now, with the thinner frame"), so its box may not move.
//
//   node --test tests/ui-c-battle-kit.test.js              compare the bezel box with tests/ui-c-battle-golden.json
//   node tests/ui-c-battle-kit.test.js --write             regenerate tests/ui-c-battle-golden.json
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { composeBattle } from "../web/ui-c/battlehud.js";
import { IDENTITY, snapRect } from "../web/ui-c/geometry.js";

const GOLDEN = new URL("./ui-c-battle-golden.json", import.meta.url);
const TOLERANCE = 0.5;
const WRITE = process.argv.includes("--write");
const SIZES = Object.freeze(["1280x720", "1920x1080", "2576x927", "720x1280"]);
const SOURCE = new URL("../web/ui-c/battlehud.ts", import.meta.url);

const part = (name, x, y, extra = {}) => ({ part: name, x, y, rel: IDENTITY, ...extra });
const near = (a, b) => Math.abs(a - b) <= TOLERANCE;

/** The page: placement, bleed limit and visible native stage at one window size (the same maths the overlay uses). */
function pageOf(size) {
    const [W, H] = size.split("x").map(Number);
    const s = Math.min(W / 320, H / 240);
    const ox = (W - 320 * s) / 2, oy = (H - 240 * s) / 2;
    return { pl: { s, sy: s, ox, oy }, limit: { left: 0, top: 0, right: W, bottom: H }, stage: { x0: -ox / s, y0: -oy / s, x1: (W - ox) / s, y1: (H - oy) / s } };
}
const snap = (rect, page) => {
    const r = snapRect(rect, page.pl, { x: 0, y: 0 }, page.limit);
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
};

/** The bezel fixture of the battle test: the claimed close-up clip at (246, 74), its pixels 40 left, over a 100 x 60 view. */
const BEZEL = () => ({ parts: [part("bezel", 246, 74, { bx: -40, by: 0, w: 104, h: 64 })], runs: [], view: { x: 208, y: 76, w: 100, h: 60 } });

/** The rect the composer hands ringFrame: the bezel's own even-odd ring box (ringBody and ringEdge share it). */
function bezelBox(size) {
    const f = BEZEL(), page = pageOf(size);
    const out = composeBattle({ parts: f.parts, runs: f.runs, stage: page.stage }, { view: f.view });
    const body = out.find((d) => d.part === "ringBody");
    assert.ok(body, "the bezel's body ring is composed");
    return snap(body.rect, page);
}

function buildGolden() {
    const sizes = {};
    for (const size of SIZES) sizes[size] = bezelBox(size);
    return { version: 1, tolerance: TOLERANCE, sizes: [...SIZES], bezel: sizes };
}

if (WRITE) {
    writeFileSync(GOLDEN, `${JSON.stringify(buildGolden(), null, 2)}\n`);
} else {
    test("bezel golden: the close-up frame's outer box is the recorded box at the four plan sizes (it keeps its look)", () => {
        const golden = JSON.parse(readFileSync(GOLDEN, "utf8"));
        assert.deepEqual(actualSizes(), golden.sizes, "the four plan sizes");
        for (const size of SIZES) {
            const want = golden.bezel[size], got = bezelBox(size);
            for (const k of ["left", "top", "right", "bottom", "width", "height"]) {
                assert.ok(near(want[k], got[k]), `${size}: ${k} ${want[k]} -> ${got[k]}`);
            }
        }
    });
}

function actualSizes() {
    return [...SIZES];
}

test("command rows and the HP bar are the kit parts, not the C8 helpers", () => {
    const src = readFileSync(SOURCE, "utf8");
    assert.doesNotMatch(src, /oldRow/, "oldRow is deleted");
    assert.doesNotMatch(src, /hudBar\(/, "the HP bar no longer calls the C8 hudBar");
    assert.ok((src.match(/applyRel\(/g) ?? []).length < 4, "fewer applyRel calls than the 4 of today");
    const sized = [part("cmdRow", 16, 109, { bx: 0, by: -3, w: 100, h: 19, base: 34 }), part("hpBar", 0, 37, { side: "enemy", full: 128, colors: ["#f00", "#0f0"], w: 64, h: 6 })];
    const out = composeBattle({ parts: sized, runs: [] });
    const row = out.find((d) => d.part === "cmdRow");
    assert.deepEqual([row.shape, row.edge, row.focus], ["row", "var(--c-cyan)", false]);
    const bar = out.find((d) => d.part === "hpBar");
    assert.deepEqual([bar.kind, bar.slant, bar.dir, bar.track], ["bar", 12, "rtl", "var(--c-track)"]);
});
