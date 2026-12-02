// Look C kit CSS rules, story 3.4: the kit files hold tokens, not design-px literals, no hex and no backdrop-filter; the fillers hold
// no placement calls. It scans the merged kit files when they exist, else the story's split-mode files, so it keeps its place through
// stories 3.5 to 3.8 without a rewrite.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (name) => fileURLToPath(new URL(`../web/ui-c/${name}`, import.meta.url));
const pick = (merged, split) => (existsSync(at(merged)) ? [at(merged)] : [at(split)]);
const extra = (name) => (existsSync(at(name)) ? [at(name)] : []);
const CSS = [...pick("kit.css", "kit-plate.css"), ...extra("kit-boxes.css")];
const TS = [...pick("kit-parts.ts", "kit-plate.ts"), ...extra("kit-boxes.ts")];
const text = (files) => files.map((f) => readFileSync(f, "utf8")).join("\n");

// A badge is one number followed by a CSS unit; calc(22 * var(--d)) and var(--e1) are the allowed forms.
const LENGTH = /(-?(?:\d*\.)?\d+)(px|rem|em|pt|pc|in|cm|mm|ex|ch|vh|vw|vmin|vmax)\b/gi;

const badLengths = (css) => {
    const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
    const out = [];
    for (const m of src.matchAll(/[a-zA-Z-]+\s*:\s*([^;{}]+)[;}]/g)) {
        for (const hit of m[1].matchAll(LENGTH)) out.push(hit[0]);
    }
    return out;
};

test("no hex colour in kit.css or kit-parts.ts", () => {
    for (const file of [...CSS, ...TS]) assert.doesNotMatch(readFileSync(file, "utf8"), /#[0-9a-fA-F]{3,8}/, file);
});

test("no backdrop-filter: the menus stay flat", () => {
    for (const file of [...CSS, ...TS]) assert.doesNotMatch(readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), /backdrop-filter/, file);
});

test("every CSS length is calc(N * var(--d)), a var or 0; no design-px literal", () => {
    const bad = badLengths(text(CSS));
    assert.deepEqual(bad, [], `fixed lengths: ${bad.join(", ")}`);
});

test("kit-parts.ts has no applyRel(, dx( or dy( and no fixed length", () => {
    const src = text(TS);
    assert.doesNotMatch(src, /applyRel\(/);
    assert.doesNotMatch(src, /\bdx\(/);
    assert.doesNotMatch(src, /\bdy\(/);
    assert.deepEqual(badLengths(src), []);
});

test("the kit files are public-safe: no network URL and no data image", () => {
    for (const file of [...CSS, ...TS]) {
        const src = readFileSync(file, "utf8");
        assert.doesNotMatch(src, /https?:\/\//, file);
        assert.doesNotMatch(src, /data:image/, file);
    }
});
