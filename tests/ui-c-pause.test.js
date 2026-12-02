// Look C pause home (design file C1): the composer turns the game's own draw-call parts and text runs into part descriptors. Pure.
// Fixtures hold ids, positions and strings only (taken from a live run of the home with the three starters).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composePauseHome, readCardRuns } from "../web/ui-c/home.js";
import { IDENTITY, applyRel, dx, dy, snapRect } from "../web/ui-c/geometry.js";

const src = (f) => readFileSync(new URL(`../web/${f}`, import.meta.url), "utf8");
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

const part = (name, x, y, rel = IDENTITY) => ({ part: name, x, y, rel });
const parts = (rel = IDENTITY) => [
    part("card", 0, 17, rel), part("cardName", 0, 17, rel), part("card", 0, 63, rel), part("cardName", 0, 63, rel), part("card", 0, 109, rel), part("cardName", 0, 109, rel),
    part("header", 34, 13, rel), part("panel", 168, 40, rel), part("money", 0, 158, rel),
];
const run = (text, x, y, right = null) => ({ text, kind: 2, clut: 0, x, y, right, glyphs: [] });
const cardRuns = (y, name, lv, hp, hpm, mp, mpm) => [
    run(name, 55, y + 2), run("LV", 16, y + 11), run(String(lv), 37, y + 11, 44),
    run("HP", 16, y + 20), run(String(hp), 45, y + 20, 59), run("/", 61, y + 20), run(String(hpm), 80, y + 20, 94),
    run("MP", 16, y + 29), run(String(mp), 45, y + 29, 59), run("/", 61, y + 29), run(String(mpm), 80, y + 29, 94),
];
const LABELS = ["ITEMS", "SORT", "MAP", "TECHNIQUES", "STATUS", "CARD FOLDERS", "QUESTS", "GLOSSARY", "OPTIONS"];
const runs = (cursor = "[enter]", cursorRow = 0) => [
    ...cardRuns(17, "Kotemon", 1, 86, 86, 38, 38), ...cardRuns(63, "Renamon", 1, 80, 80, 40, 40), ...cardRuns(109, "Patamon", 1, 45, 90, 55, 55),
    run("[triangle]Button: Close Status", 152, 19),
    ...LABELS.map((l, i) => run(l, 189, 49 + 14 * i)), run(cursor, 176, 49 + 14 * cursorRow),
    run("500", 45, 166, 66), run("BIT", 70, 166),
];
const by = (list, key) => list.find((d) => d.key === key);

// ------------------------------------------------------------------------------------------------ the list (Concept B C1: clean straight-stacked slanted editorial ribbons)
const ROW_X = 724;
const topOf = (i) => 128 + 47 * i;
test("home: nine slanted editorial ribbons cleanly stacked, focused row breaks out as solid Safety Orange ribbon", () => {
    const d = composePauseHome({ parts: parts(), runs: runs("[enter]", 0) });
    const rows = d.filter((x) => /^row\d+\.plate$/.test(x.key));
    assert.equal(rows.length, 9);
    rows.forEach((r, i) => {
        if (i === 0) { near(r.rect.x, dx(ROW_X - 18), 1e-6); near(r.rect.y, (topOf(0) - 5) / 3); near(r.rect.w, 340 / 3); near(r.rect.h, 50 / 3); return; }
        near(r.rect.x, dx(ROW_X), 1e-6); near(r.rect.y, topOf(i) / 3); near(r.rect.w, 304 / 3); near(r.rect.h, 40 / 3);
        assert.ok(r.rect.x + r.rect.w < 320, `row ${i} ends before the stage edge`);
    });
    assert.equal(rows[0].shape, "bl"); assert.equal(rows[0].edge, "var(--c-focus)");
    assert.equal(rows[1].shape, "ribbon"); assert.equal(rows[1].edge, "var(--c-edge)"); assert.equal(rows[1].body, "var(--c-body)");
    const labels = d.filter((x) => /^row\d+\.label$/.test(x.key));
    assert.deepEqual(labels.map((l) => l.text), LABELS);
    assert.equal(labels[0].color, "var(--c-gold)"); assert.equal(labels[1].color, null);
    assert.equal(labels[0].sizeDp, 28); assert.equal(labels[1].sizeDp, 20);
    assert.equal(by(d, "row0.hint"), undefined, "Concept B removes noisy ENTER hint");
});

test("home: clean open cyberspace behind the command ribbons (no Alloy arc rail or wall)", () => {
    const d = composePauseHome({ parts: parts(), runs: runs("[enter]", 2) });
    assert.equal(by(d, "panel.rail"), undefined);
    assert.equal(by(d, "panel.wall"), undefined);
    assert.equal(d.some((x) => /^rail\d+\.tick$/.test(x.key)), false);
});

test("home: the focused orange ribbon and yellow cursor follow the game's cursor, on any row", () => {
    for (const row of [0, 4, 8]) {
        const d = composePauseHome({ parts: parts(), runs: runs("[enter]", row) });
        const rows = d.filter((x) => /^row\d+\.plate$/.test(x.key));
        rows.forEach((r, i) => assert.equal(r.shape, i === row ? "bl" : "ribbon", `cursor ${row} row ${i}`));
        const orb = by(d, "row.orb").rect;
        near(orb.y + orb.h / 2, (topOf(row) + 20) / 3, 1e-6);
    }
});

test("home: the cursor orb shows in every pose but the hidden one", () => {
    const has = (tok) => !!by(composePauseHome({ parts: parts(), runs: runs(tok, 0) }), "row.orb");
    for (const tok of ["[enter]", "[enter2]", "[select]"]) assert.equal(has(tok), true, tok);
    assert.equal(has("[space2]"), false, "no orb in the hidden pose");
    const o = by(composePauseHome({ parts: parts(), runs: runs("[enter]", 0) }), "row.orb");
    near(o.rect.w, 34 / 3); near(o.rect.h, 34 / 3);
});

test("home: the big editorial MENU watermark sits low right of the cards, fitted inside the stage", () => {
    const d = composePauseHome({ parts: parts(), runs: runs() });
    const t = by(d, "panel.type");
    assert.equal(t.text, "MENU"); near(t.rect.x, dx(640)); near(t.rect.y, 556 / 3); assert.equal(t.sizeDp, 150); assert.equal(t.fit, true);
    assert.ok(t.rect.x + t.rect.w <= dx(1280) + 1e-6);
});

// ------------------------------------------------------------------------------------------------ cards, money, header
test("home: three floating rounded white party cards from the draw calls and the game's own text", () => {
    const d = composePauseHome({ parts: parts(), runs: runs() });
    for (let i = 0; i < 3; i++) {
        const p = by(d, `card${i}.plate`);
        near(p.rect.x, dx(24)); near(p.rect.y, (44 + 136 * i) / 3); near(p.rect.w, 486 / 3); near(p.rect.h, 40);
        assert.equal(p.shape, "card");
        assert.equal(by(d, `card${i}.slot`).text, `0${i + 1}`);
        assert.equal(by(d, `card${i}.slot`).align, "center", "the slot number sits inside the concentric ring");
        const ring = by(d, `card${i}.ring`);
        assert.equal(ring.dial, true); near(ring.rect.x, dx(36)); near(ring.rect.w, 104 / 3);
    }
    assert.deepEqual([0, 1, 2].map((i) => by(d, `card${i}.name`).text), ["Kotemon", "Renamon", "Patamon"]);
    assert.equal(by(d, "card0.lvword").text, "LV"); assert.equal(by(d, "card0.lvword").color, "var(--c-lv)");
    assert.equal(by(d, "card0.lvnum").text, "1"); assert.equal(by(d, "card0.lvnum").color, "var(--c-gold)");
    near(by(d, "card0.ring").hp, 1);
    assert.equal(by(d, "card0.hpnum").text, "86/86"); assert.equal(by(d, "card2.hpnum").text, "45/90");
    assert.equal(by(d, "card1.mpnum").text, "40/40");
    assert.equal(by(d, "card0.hplabel").text, "HP"); assert.equal(by(d, "card0.mplabel").text, "MP");
    near(by(d, "card1.name").rect.x, dx(157.5)); near(by(d, "card1.name").rect.y, (44 + 136 + 15.5) / 3);
    assert.equal(by(d, "card0.hpnum").align, "right"); near(by(d, "card0.hpnum").rect.x + by(d, "card0.hpnum").rect.w, dx(477.5));
    assert.equal(by(d, "card0.mpnum").color, "var(--c-mp)");
});

test("home: an empty slot (the game's dash glyphs) is a dim flat plate with its number, no dash rows", () => {
    const dash = (y) => [run("ーーーーー", 55, y + 2), run("ーー", 16, y + 11), run("ーーーー/ーーーー", 45, y + 20, 94), run("ーーーー/ーーーー", 45, y + 29, 94)];
    const d = composePauseHome({ parts: parts(), runs: [...cardRuns(17, "Kotemon", 1, 86, 86, 38, 38), ...dash(63), ...dash(109), ...runs().filter((r) => r.y < 17 || r.y > 140)] });
    assert.ok(by(d, "card0.plate")); assert.equal(by(d, "card1.plate"), undefined);
    for (const i of [1, 2]) {
        const e = by(d, `card${i}.empty`);
        assert.equal(e.edge, "var(--c-empty-edge)"); assert.equal(e.shadow, 0); near(e.rect.y, (44 + 136 * i) / 3);
        assert.equal(by(d, `card${i}.slot`).text, `0${i + 1}`);
        assert.equal(by(d, `card${i}.name`), undefined); assert.equal(by(d, `card${i}.hpnum`), undefined);
    }
    assert.equal(d.some((x) => x.text && /[ー]/.test(x.text)), false, "no dash text reaches the screen");
});

test("home: the bar ratios are parsed from the two number runs, hidden when the card shows none", () => {
    const d = composePauseHome({ parts: parts(), runs: runs() });
    near(by(d, "card0.hpbar").ratio, 1); near(by(d, "card2.hpbar").ratio, 0.5); near(by(d, "card2.mpbar").ratio, 1);
    assert.equal(by(d, "card0.hpbar").color, "var(--c-hp)"); assert.equal(by(d, "card0.mpbar").color, "var(--c-mpbar)");
    assert.equal(by(d, "card0.hpbar").segs, 10, "the HP bar is segmented");
    near(by(d, "card0.hpbar").rect.w, 168 / 3); near(by(d, "card0.hpbar").rect.h, 9 / 3);
    const noNumbers = composePauseHome({ parts: parts(), runs: runs().filter((r) => !(r.y >= 17 && r.y < 63 && r.right != null && r.y >= 37 && r.y <= 46)) });
    assert.equal(by(noNumbers, "card0.hpbar"), undefined, "no guess: the bar is hidden");
    assert.equal(by(noNumbers, "card0.hpnum"), undefined);
    const zero = composePauseHome({ parts: parts(), runs: [...cardRuns(17, "X", 1, 5, 0, 1, 1)] });
    assert.equal(by(zero, "card0.hpbar"), undefined, "max 0 shows no bar");
});

test("readCardRuns: one card's strings by row, ignoring the other cards and the panel", () => {
    const c = readCardRuns(runs(), 63);
    assert.deepEqual([c.name, c.lvLabel, c.lv, c.hpLabel, c.hp, c.mpLabel, c.mp], ["Renamon", "LV", "1", "HP", ["80", "80"], "MP", ["40", "40"]]);
});

test("home: BIT pill = floating white capsule with gold number + sky BIT; header = keycap + Close Status + PAUSE caption", () => {
    const d = composePauseHome({ parts: parts(), runs: runs() });
    assert.equal(by(d, "money.amount").text, "500"); assert.equal(by(d, "money.amount").align, "right");
    near(by(d, "money.amount").rect.x + by(d, "money.amount").rect.w, dx(279.5));
    assert.equal(by(d, "money.unit").text, "BIT"); assert.equal(by(d, "money.unit").color, "var(--c-live)");
    assert.equal(by(d, "money.plate").shape, "pill");
    near(by(d, "money.plate").rect.y, 472 / 3); near(by(d, "money.plate").rect.x, dx(24)); near(by(d, "money.plate").rect.h, 58 / 3);
    assert.equal(by(d, "header.text").text, "Close Status", "the Button: prefix is the keycap's job");
    assert.equal(by(d, "header.caption").text, "PAUSE");
    assert.match(by(d, "header.badge").svg, /^<svg/);
    near(by(d, "header.plate").rect.x, dx(620)); near(by(d, "header.plate").rect.y, 42 / 3); near(by(d, "header.plate").rect.h, 58 / 3);
    assert.equal(by(d, "header.plate").shape, "sl");
});

test("home: a header with no known badge draws just the text", () => {
    const r = runs().map((x) => (x.text.startsWith("[triangle]") ? run("[weird]Close", 152, 19) : x));
    const d = composePauseHome({ parts: parts(), runs: r });
    assert.equal(by(d, "header.badge"), undefined);
    assert.equal(by(d, "header.text").text, "Close");
});

// ------------------------------------------------------------------------------------------------ geometry at three sizes, folds
test("home: every plate lands on whole pixels at 640x480, 1280x720 and 1920x1080; cards float rounded inside left edge, header bleeds right", () => {
    for (const [W, H, s] of [[640, 480, 2], [1280, 720, 3], [1920, 1080, 4.5]]) {
        const stage = { x0: -(W - 320 * s) / 2 / s, x1: 320 + (W - 320 * s) / 2 / s, y0: 0, y1: 240 };
        const d = composePauseHome({ parts: parts(), runs: runs(), stage });
        const pl = { s, sy: s, ox: (W - 320 * s) / 2, oy: (H - 240 * s) / 2 };
        const limit = { left: 0, top: 0, right: W, bottom: H };
        for (const x of d.filter((q) => q.kind === "plate")) {
            const r = snapRect(x.rect, pl, { x: 0, y: 0 }, limit, !x.nb);
            for (const k of ["left", "top", "right", "bottom"]) assert.ok(Number.isInteger(r[k]), `${x.key} ${k} at ${W}`);
            if (/^card\d\.plate$/.test(x.key) || x.key === "money.plate") assert.ok(r.left >= 0 && r.left < W * 0.1, `${x.key} floats cleanly inside left edge at ${W}`);
            if (x.key === "header.plate") assert.equal(r.right, W, `header bleeds right at ${W}`);
            if (/^row\d/.test(x.key)) assert.ok(r.right < W, `${x.key} stays a floating editorial ribbon inside the stage at ${W}`);
        }
    }
});

test("home: on a narrow stage (4:3) the whole composition shrinks to fit it", () => {
    const wide = composePauseHome({ parts: parts(), runs: runs(), stage: { x0: dx(0), x1: dx(1280), y0: 0, y1: 240 } });
    const narrow = composePauseHome({ parts: parts(), runs: runs(), stage: { x0: 0, x1: 320, y0: 0, y1: 240 } });
    const k = by(narrow, "row3.plate").rect.w / by(wide, "row3.plate").rect.w;
    assert.ok(k < 0.9 && k >= 0.5, `scale ${k}`);
    for (const x of narrow.filter((q) => q.kind === "text")) assert.ok(x.rect.x >= -1e-6, `${x.key} starts inside the stage`);
    assert.ok(by(narrow, "panel.type").rect.x + by(narrow, "panel.type").rect.w <= 320 + 1e-6);
});

test("home: a fold carries onto every part (the card's own matrix), text size included", () => {
    const rel = { a: 1, d: 0.5, e: 0, f: 17 * 0.5 };    // y squashed to half about y = 0
    const d = composePauseHome({ parts: parts(rel), runs: runs() });
    const plate = by(d, "card0.plate");
    near(plate.rect.h, 20); near(plate.rect.y, (44 / 3) * 0.5 + 17 * 0.5);
    assert.equal(plate.sy, 0.5);
    assert.equal(by(d, "card0.name").sy, 0.5);
});

test("home: no parts and no text give only the wash (and three dim slots); a page without the panel shows no list", () => {
    assert.deepEqual(composePauseHome({ parts: [], runs: [] }).filter((x) => !x.key.startsWith("card")).map((x) => x.key), ["wash"]);
    const d = composePauseHome({ parts: parts().filter((p) => p.part !== "panel"), runs: runs() });
    assert.equal(d.some((x) => x.key.startsWith("row")), false);
    assert.equal(by(d, "wash").full, true);
});

// ------------------------------------------------------------------------------------------------ wiring
test("wiring: the pause draws through the capture scope; the capture hooks are in the draw functions; no option, no flag", () => {
    const st = src("status-translated.js");
    assert.match(st, /const screen = pickPauseScreen\(session\.draw\.calls, st\._entry\);/);
    assert.match(st, /uiC\.scope\(st\._uiKey, ctx, \{ enable: !!screen, compose: screen\?\.compose, dim: dimOf\(session\.quads\) \}/);
    assert.doesNotMatch(st, /skipClip|skipWidget|uiCssShow|uiLook/, "the pause no longer skips things by hand");
    assert.match(st, /uiC\.hide\(st\._uiKey\)/);
    const sp = src("screenpack.js");
    for (const fn of ["drawClip", "drawClipOpaque", "drawClipWidth"]) assert.match(sp, new RegExp(`export function ${fn}\\([^)]*\\) \\{\\n  if \\(clipHook\\(ctx, p, id, x, y, \\(c\\) => ${fn}\\(c,`), fn);
    // the built .js erases `p: ScreenPack` as blanks, so match across them
    assert.match(sp, /const p\s*=\s*\{ name, img: null/, "the pack name is stored for the claim lookup");
    const nt = src("native-screen-text.js");
    assert.match(nt, /if \(capturing\(\)\) \{[\s\S]*runsHook\(runs\);/);
    assert.match(nt, /right: w\.alignWidth \? w\.penX : null/, "number runs know their right edge");
    for (const f of ["ui-c/index.js", "ui-c/capture.js", "ui-c/home.js"]) assert.doesNotMatch(src(f), /location\.search|URLSearchParams|localStorage/, `${f} reads no flag and keeps no setting`);
    assert.match(src("ui-c/index.js"), /setEnabled: \(on\s*\) =>/);
});

test("the C1 numbers: native units from the design file (3 px per native px)", () => {
    near(dx(724), 188); near(dy(144), 48); near(dy(42), 14); near(dx(520), 120); near(dy(51), 17);
    assert.deepEqual(applyRel({ x: 1, y: 1, w: 1, h: 1 }, IDENTITY), { x: 1, y: 1, w: 1, h: 1 });
});
