// Look C kit parts, story 3.4: KP-1 plate (money once), KP-2 blade row with the one focus look, KP-3 cursor, KP-4 caption / title and
// the rest-text part. The fillers run on a tiny fake DOM (no browser, no jsdom); the source checks prove the one-filler and one-focus rules.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { KIT_PARTS, bladeRow, captionPart, cursorPart, focusPulse, plateFiller, restText } from "../web/ui-c/kit-parts.js";
import { MIN_TEXT_PX } from "../web/ui-c/text.js";
import { cyclePulse } from "../web/ui-c/pages.js";

class FakeStyle {
    constructor() { this.props = {}; }
    setProperty(name, value) { this.props[name] = String(value); }
    getPropertyValue(name) { return this.props[name] ?? ""; }
}

class FakeElement {
    constructor(tag) {
        this.tagName = tag.toUpperCase();
        this.children = [];
        this.dataset = {};
        this.style = new FakeStyle();
        this.className = "";
        this.textContent = null;
        this.innerHTML = "";
        this.attrs = {};
    }
    setAttribute(name, value) { this.attrs[name] = String(value); }
    getAttribute(name) { return this.attrs[name] ?? null; }
    appendChild(child) { this.children.push(child); return child; }
}

const SOURCE = new URL("../web/ui-c/kit-parts.ts", import.meta.url);

const withDom = (fn) => {
    const prev = globalThis.document;
    globalThis.document = { createElement: (tag) => new FakeElement(tag) };
    try { return fn(); } finally { globalThis.document = prev; }
};

const walk = (el, out = []) => {
    out.push(el);
    for (const child of el.children) walk(child, out);
    return out;
};

const texts = (root) => walk(root).filter((el) => typeof el.dataset.uicText === "string");

test("the part table has exactly one filler for KP-1, KP-2, KP-3, KP-4 and rest-text", () => {
    const src = readFileSync(SOURCE, "utf8");
    for (const [id, filler] of [["KP-1", plateFiller], ["KP-2", bladeRow], ["KP-3", cursorPart], ["KP-4", captionPart], ["rest-text", restText]]) {
        assert.equal(typeof filler, "function", id);
        assert.equal(KIT_PARTS[id], filler, `${id} is in the part table`);
        const name = filler.name;
        assert.equal([...src.matchAll(new RegExp(`export function ${name}\\b`, "g"))].length, 1, `${name} is one exported filler`);
    }
    assert.doesNotMatch(src, /export\s+(?:function|const)\s+\w*[Mm]oney\w*\s*[=(]/, "no second money builder");
});

test("the focused row is the one focus: data-uic-focus, the focus token, and no attribute when focus is false", () => withDom(() => {
    const on = bladeRow({ label: "ITEMS", focus: true });
    assert.equal(on.dataset.uicFocus, "cursor");
    assert.equal(on.style.getPropertyValue("--kp-focus-edge"), "var(--c-focus-edge)");
    assert.match(on.className, /kp-row--focus/);
    const off = bladeRow({ label: "SORT" });
    assert.equal(off.dataset.uicFocus, undefined);
    assert.match(off.className, /kp-row--plain/);
    const empty = bladeRow({ empty: true });
    assert.equal(empty.dataset.uicFocus, undefined);
    assert.match(empty.className, /kp-row--empty/);

    // the exported focus function is the only writer of the focus edge token and of the focus marker
    const src = readFileSync(SOURCE, "utf8");
    assert.equal([...src.matchAll(/var\(--c-focus-edge\)/g)].length, 1, "one focus edge token");
    assert.equal([...src.matchAll(/uicFocus/g)].length, 1, "one data-uic-focus writer");
    const start = src.indexOf("export function focus");
    const end = src.indexOf("export function focusPulse");
    assert.ok(start >= 0 && end > start, "focus comes before focusPulse");
    assert.ok(src.slice(start, end).includes("var(--c-focus-edge)"), "the token is inside focus()");
}));

test("the focus pulse option returns exactly the legacy cyclePulse for rows 0 to 7", () => {
    for (let row = 0; row < 8; row++) assert.equal(focusPulse(row), cyclePulse(row), `row ${row}`);
    assert.equal(focusPulse(8), cyclePulse(0));
    assert.equal(focusPulse(-1), cyclePulse(7));
    withDom(() => {
        const row = bladeRow({ label: "BAG", focus: true, pulse: 3 });
        assert.equal(row.style.getPropertyValue("--kp-focus-pulse"), cyclePulse(3));
    });
});

test("the money plate is one KP-1 option: one amount run with data-uic-text and data-uic-fits", () => withDom(() => {
    const root = plateFiller({ money: { amount: "1,234", unit: "BIT" } });
    const amount = walk(root).find((el) => el.className.includes("kp-money__amount"));
    assert.ok(amount, "amount element");
    assert.equal(amount.dataset.uicText, "1,234");
    assert.equal(amount.dataset.uicFits, "1");
    assert.match(root.className, /kp-money/);
    assert.equal(texts(root).filter((el) => el.dataset.uicText === "1,234").length, 1, "the amount is drawn once");
}));

test("every text a filler writes carries data-uic-text, data-uic-fits and the MIN_TEXT_PX floor", () => withDom(() => {
    const roots = [
        plateFiller({ shape: "window", tone: "focus", money: { amount: "99", unit: "BIT" } }),
        bladeRow({ label: "ITEMS", focus: true, pulse: 2 }),
        bladeRow({ label: "SORT" }),
        captionPart({ text: "TECH", keys: ["L1", "R1", "1/4"] }),
        captionPart({ text: "Ambush!", title: true }),
        restText([{ text: "one" }, { text: "two" }], new Set([{ text: "one" }, { text: "two" }])),
    ];
    const runs = roots.flatMap((root) => texts(root));
    assert.ok(runs.length >= 8, `${runs.length} text runs`);
    for (const run of runs) {
        assert.equal(typeof run.dataset.uicText, "string");
        assert.equal(run.dataset.uicFits, "1");
        assert.equal(run.dataset.uicMinPx, String(MIN_TEXT_PX));
        assert.equal(run.style.getPropertyValue("--kp-min-px"), `${MIN_TEXT_PX}px`);
    }
}));

test("the rest-text part emits exactly the runs nobody claimed", () => withDom(() => {
    const runs = [{ text: "alpha" }, { text: "beta" }, { text: "gamma" }, { text: "delta" }, { text: "epsilon" }];
    const used = new Set([runs[1], runs[3]]);
    const root = restText(runs, used);
    assert.deepEqual(texts(root).map((el) => el.dataset.uicText), ["alpha", "gamma", "epsilon"]);
}));

test("every variant is an option of its one filler (shapes, tones, cursor inks and hidden, caption keys)", () => withDom(() => {
    for (const shape of ["window", "plate", "blade", "band", "hex"]) {
        assert.match(plateFiller({ shape }).className, new RegExp(`kp-shape--${shape}`));
    }
    for (const tone of ["base", "focus", "live", "empty"]) {
        assert.match(plateFiller({ tone }).className, new RegExp(`kp-tone--${tone}`));
    }
    assert.equal(cursorPart({ hidden: true }), null);
    assert.equal(cursorPart({ pose: "[space2]" }), null);
    assert.match(cursorPart({ ink: "dark" }).className, /kp-cursor--dark/);
    assert.match(cursorPart({ pose: "[select]" }).className, /kp-cursor--gold/);
    const caption = captionPart({ text: "BAG", keys: ["1/4"] });
    assert.ok(walk(caption).some((el) => el.className.includes("kp-chip--page")));
    assert.match(captionPart({ text: "Ambush!", title: true }).className, /kp-title/);
}));
