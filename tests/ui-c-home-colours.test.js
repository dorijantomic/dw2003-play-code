// Home menu colours, B135: the orb's four values and the short focused-row bracket's under-stroke are
// the exact pre-token values, held by their own tokens so home.ts stays at 0 hex.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (name) => fileURLToPath(new URL(`../web/ui-c/${name}`, import.meta.url));
const tokens = readFileSync(at("tokens.css"), "utf8");
const home = readFileSync(at("home.ts"), "utf8");

const value = (name) => {
    const m = tokens.match(new RegExp(`--${name}\\s*:\\s*([^;}]+)`));
    assert.ok(m, `--${name} is defined`);
    return m[1].replace(/\s+/g, "").toLowerCase();
};

test("the five home cursor colour tokens hold the Concept B values", () => {
    assert.equal(value("c-orb-hi"), "#ffe000");
    assert.equal(value("c-orb-deep"), "#ff9900");
    assert.equal(value("c-orb-shadow"), "rgba(13,43,122,.26)");
    assert.equal(value("c-orb-glow"), "rgba(255,224,0,.32)");
    assert.equal(value("c-bracket-under"), "rgba(13,43,122,.22)");
});

test("the home orb and short bracket use those tokens", () => {
    const orb = home.match(/export const ORB_SVG = `([^`]*)`;/);
    assert.ok(orb, "ORB_SVG is exported");
    assert.match(orb[1], /<stop offset="35%" stop-color="var\(--c-orb-hi\)"\/>/);
    assert.match(orb[1], /<stop offset="100%" stop-color="var\(--c-orb-deep\)"\/>/);
    assert.match(orb[1], /fill="var\(--c-orb-shadow\)"/);
    assert.match(orb[1], /fill="var\(--c-orb-glow\)"/);
    const bracket = home.match(/const BRACKET_SVG = `([^`]*)`;/);
    assert.ok(bracket, "BRACKET_SVG is defined");
    assert.match(bracket[1], /stroke="var\(--c-bracket-under\)"/);
});
