// Look C battle command wheel (web/ui-c/base.js dockPart / designUnit, hudparts.js fillDock + the wheel maths, battlehud.js composeBattle + dockLayout, dock.css):
// the game's commands as blades on a curved rail (the mock's CommandArcMenu numbers), the focused one amber at the middle, the lists as the mock's TECH blade over
// its strip / stacked blades. Pure: numbers in, descriptors out. No browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { composeBattle, dockLayout } from "../web/ui-c/battlehud.js";
import { dockPart, DESIGN, designUnit, ringPart, ID } from "../web/ui-c/base.js";
import { WHEEL, wheelOffset, bladePose } from "../web/ui-c/hudparts.js";
import { NO_BLEED } from "../web/ui-c/layers.js";

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const part = (name, x, y, w, h, o = {}) => ({ part: name, x, y, bx: 0, by: 0, w, h, rel: ID, ...o });
const run = (text, x, y) => ({ text, x, y, kind: 1, clut: 0, face: null, right: null, w: text.length * 6 });
const cmd = (i) => part("cmdRow", 16, 109 + 19 * i, 100, 19, { by: -3, base: 34 });
const data = { part: "battleData", x: 0, y: 0, w: 0, h: 0, rel: ID, name: "Kotemon", level: 12, hp: 640, maxHp: 999, mp: 420, maxMp: 999, gauge: 500, maxGauge: 1000, others: [] };
const stages = { wide: { x0: -53.3, x1: 373.3, y0: 0, y1: 240 }, fourThree: { x0: 0, x1: 320, y0: 0, y1: 240 }, tall: { x0: 0, x1: 320, y0: -164, y1: 405 } };
const LABELS = ["Fight", "Tech", "DV", "Tag", "Item", "Run"];

test("wheel maths: the focused blade is at offset 0, the rest wrap to -3 .. 3 around it (the mock's rule); six commands are all shown", () => {
    assert.deepEqual(LABELS.map((_, i) => wheelOffset(i, 0, 6)), [0, 1, 2, 3, -2, -1]);
    assert.deepEqual(LABELS.map((_, i) => wheelOffset(i, 1, 6)), [-1, 0, 1, 2, 3, -2]);
    assert.deepEqual(LABELS.map((_, i) => wheelOffset(i, 4, 6)), [2, -3, -2, -1, 0, 1]);
    for (let on = 0; on < 6; on++) for (let i = 0; i < 6; i++) { const w = wheelOffset(i, on, 6); assert.ok(w !== null && Math.abs(w) <= 3, `on ${on} blade ${i}`); }
    assert.equal(wheelOffset(0, 4, 8), null, "a longer wheel hides what is more than 3 away");
});

test("blade pose: Concept B clean stacked editorial ribbons (focused ribbon protrudes left, high opacity, clean depth ordering)", () => {
    const d = 1.25, sel = bladePose(0, d);
    assert.equal(sel.transform, `translate3d(${+(148 * d).toFixed(2)}px, ${+((WHEEL.cy - 28) * d).toFixed(2)}px, ${+(24 * d).toFixed(2)}px) scale(1)`);
    assert.equal(sel.opacity, "1");
    for (const w of [-3, -2, -1, 1, 2, 3]) {
        const p = bladePose(w, 1), ab = Math.abs(w);
        assert.equal(p.transform, `translate3d(164px, ${WHEEL.cy + w * 46 - 19}px, ${8 - ab * 4}px) scale(0.94)`, `${w}: ${p.transform}`);
        near(Number(p.opacity), Math.max(0.86, 0.98 - ab * 0.04));
    }
    assert.ok(bladePose(0, 1).z > bladePose(1, 1).z && bladePose(1, 1).z > bladePose(2, 1).z, "the focused blade is in front");
});

test("wheel part: the words in row order, the focus index, the wheel box and the design unit; slots do not depend on the focus (JSON differs in `on` alone)", () => {
    for (const [name, S] of Object.entries(stages)) {
        const L = dockLayout(S), a = dockPart("d", S, L.nav, LABELS, 0), b = dockPart("d", S, L.nav, LABELS, 4);
        assert.deepEqual(a.words.map((w) => w.t), LABELS); assert.deepEqual(a.nav, { x: L.nav.x, y: L.nav.y }); near(a.n, designUnit(S));
        const { on: _a, ...ra } = a, { on: _b, ...rb } = b;
        assert.deepEqual(ra, rb, name); assert.equal(a.on, 0); assert.equal(b.on, 4);
        assert.deepEqual(a.rect, { x: S.x0, y: S.y0, w: S.x1 - S.x0, h: S.y1 - S.y0 });
    }
    assert.ok(NO_BLEED.has("dock"));
    assert.equal(dockPart("d", stages.wide, dockLayout(stages.wide).nav, LABELS, 0, { dvPct: 48 }).dvPct, 48);
});

test("wheel layout: the wheel's 580 x 360 box lies on the stage on every stage and clears the top; the focused blade starts right of the main dial", () => {
    for (const [name, S] of Object.entries(stages)) {
        const L = dockLayout(S), n = L.n, right = L.nav.x + WHEEL.w * n, bottom = L.nav.y + WHEEL.h * n;
        assert.ok(L.nav.x >= S.x0 && L.nav.y >= S.y0, `${name}: wheel starts on the stage`);
        assert.ok(bottom <= S.y1 + 1e-9, `${name}: wheel ends above the stage bottom (${bottom} <= ${S.y1})`);
        assert.ok(right <= S.x1 + 1e-9, `${name}: wheel ends left of the stage right (${right} <= ${S.x1})`);
        const fightLeft = L.nav.x + (WHEEL.cx + WHEEL.radius - 74) * n;
        assert.ok(fightLeft > L.main.x + L.main.w - 5 * n, `${name}: the focused blade starts at the main dial's right edge or beyond`);
    }
    near(designUnit(stages.wide), 240 / DESIGN.h);
});

test("composeBattle: with the ring the six commands are ONE dock part in row order (any draw order), focus = the marker's row, DV carries the gauge; the old plates stay without a ring", () => {
    const runs = LABELS.map((t, i) => run(t, 36, 109 + 19 * i));
    const parts = [5, 4, 3, 2, 1, 0].map(cmd);                       // drawn bottom to top: slot i is still the i-th row from the top
    const out = composeBattle({ parts: [...parts, part("focus", 17, 129, 12, 12), data], runs, stage: stages.wide });
    const d = out.filter((x) => x.part === "dock");
    assert.equal(d.length, 1);
    assert.deepEqual(d[0].words.map((w) => w.t), LABELS); assert.equal(d[0].on, 1); assert.equal(d[0].dvPct, 50, "the DV gauge is 500 of 1000");
    assert.equal(out.filter((x) => x.part === "cmdRow").length, 0, "no plate rows");
    assert.equal(out.filter((x) => x.kind === "text" && LABELS.includes(x.text)).length, 0, "the words are the dock's, not text runs");
    const ring = out.find((x) => x.part === "ring" && x.variant === "main");
    assert.equal(ring.menu, true, "the ring knows the menu is up (the confirm pulse fires when it goes away)");
    const none = composeBattle({ parts: [...parts, data], runs, stage: stages.wide }).find((x) => x.part === "dock");
    assert.equal(none.on, -1, "no marker = no focus");
    const plain = composeBattle({ parts: [0, 1, 2, 3, 4, 5].map(cmd), runs });
    assert.equal(plain.filter((x) => x.part === "cmdRow").length, 6); assert.equal(plain.filter((x) => x.part === "dock").length, 0);
    assert.equal(ringPart("r", { x: 0, y: 0, w: 120, h: 120 }, "main", data).menu, false);
});

test("composeBattle: a technique list is the dock in list mode with the row's element, its cost and its place in the whole list (the counter)", () => {
    const techs = ["Hot Head", "Spitfire", "Claw", "Flame", "Slash"].map((name, i) => ({ name, element: ["fire", "wind", "ice", "thunder", "dark"][i], cost: 10 * (i + 1) }));
    const win = part("listWin", 20, 100, 150, 100, { layers: [0, 1, 2].map((i) => ({ x: 4, y: 8 + 14 * i, w: 12, h: 12 })).concat([{ x: 4, y: 3, w: 130, h: 1 }]) });
    const runs = [run("Hot Head", 40, 108), run("Spitfire", 40, 122), run("Claw", 40, 136)];
    const d = { ...data, st: 3, techs, techTop: 1, mp: 420, free: false };
    const out = composeBattle({ parts: [win, part("focus", 22, 124, 12, 12), d], runs, stage: stages.wide });
    const dock = out.find((x) => x.part === "dock");
    assert.ok(dock && dock.list, "list mode"); assert.equal(dock.title, "TECH");
    assert.equal(dock.on, 1); assert.equal(dock.idx, 2, "the row is the 3rd of the whole list (techTop 1 + row 1); the rows start at the list top"); assert.equal(dock.total, 5);
    assert.deepEqual(dock.words.map((w) => [w.t, w.chip, w.el, w.r]), [["Spitfire", "WIND", "wind", "20"], ["Claw", "ICE", "ice", "30"], ["Flame", "THUNDER", "thunder", "40"]]);
});

test("dock css + wiring: Concept B smooth blade transition (200 ms), clean editorial ribbons, yellow triangle cursor, reduced-motion honored", () => {
    const css = read("web/ui-c/dock.css"), ring = read("web/ui-c/ring.css"), parts = read("web/ui-c/parts.js"), hud = read("web/ui-c/battlehud.js"), dial = read("web/ui-c/hudparts.js");
    assert.match(css, /\.dk-b \{[^}]*transition: transform \.2s ease-out, opacity \.2s ease-out/);
    assert.match(css, /\.dk-b\.on \{ min-width: calc\(228 \* var\(--dk\)\)/); assert.match(css, /\.dk-b \{[^}]*min-width: calc\(144 \* var\(--dk\)\)/);
    assert.match(css, /\.dk-b\.on \.dk-t \{ font-size: max\(8px, calc\(30 \* var\(--dk\)\)\)/); assert.match(css, /\.dk-t \{ font-size: max\(8px, calc\(19 \* var\(--dk\)\)\)/);
    assert.match(dial, /perspective:\$\{WHEEL\.perspective \* d\}px/); assert.match(dial, /addEventListener\(\"pointermove\"/);
    assert.deepEqual([WHEEL.perspective, ...WHEEL.tilt, WHEEL.radius, WHEEL.step], [780, 14, 7, 232, 16.5]);
    assert.match(dial, /fill="#ffe000"/, "Concept B sunflower-yellow triangle cursor");
    // C9 5: the system's reduced-motion setting is honoured — one media query per file
    for (const sheet of [css, ring]) assert.match(sheet, /@media \(prefers-reduced-motion: reduce\) \{/);
    assert.match(css.slice(css.indexOf("@media (prefers-reduced-motion")), /transition: none/);
    assert.match(ring, /uic-ring-pulse-a/); assert.match(ring, /data-pulse="a"\] \.uic-ring-pulse \{ animation: uic-ring-pulse-a/);
    assert.match(parts, /fillDock\(root, desc\s*, g\)/); assert.match(dial, /export function fillDock/); assert.match(dial, /uicMenu === "1" && !desc\.menu/);
    assert.match(read("web/ui-c/ui-c.css"), /dock\.css/);
    assert.ok(!/requestAnimationFrame|setInterval/.test(css + hud + dial), "no per-frame JS in the look");
});
