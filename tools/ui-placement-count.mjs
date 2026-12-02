#!/usr/bin/env node
// Dev tool (not shipped): print the placement-code counts of the look C screen composers.
//
//   node tools/ui-placement-count.mjs            counts only, exit 0
//   node tools/ui-placement-count.mjs --gate     exit 1 if any scanned file still has a count
//
// It reads a fixed list of files under web/ui-c/ (the nine composers, screens.ts, and the new
// kit-parts.ts / read-*.ts once they exist), never a glob over the whole folder: the DOM fillers
// and the SVG drawings (parts.ts, hudparts.ts, icons.ts) are named as "not scanned" because the
// PRD's Good band names screen composers. The three files where placement may live
// (geometry.ts, base.ts, kit.ts) are printed apart as "allowed". The tool writes no file.
//
// Baseline on the tree of 2026-12-01: seven files 2342 lines, applyRel( 81, hex 23.

import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = fileURLToPath(new URL("../web/ui-c/", import.meta.url));

// The nine screen composers, in the PRD's order.
const COMPOSERS = ["pages", "sheets", "home", "books", "battlehud", "generic", "lists", "fullpages", "message"];
// The seven files of the plan (the line total).
const SEVEN = ["pages", "home", "lists", "sheets", "books", "fullpages", "message"];
// Other scanned composer-side files.
const EXTRA = ["screens"];
// Placement may live in these three files only (AD-6).
const ALLOWED = ["geometry", "base", "kit"];
// The gate cannot reach these (DOM fillers and drawings, hex by design).
const NOT_SCANNED = ["icons", "parts", "hudparts", "kit-boxes"];

const APPLY_REL = /applyRel\(/g;
// A placement call is a bare dx( / dy(. An identifier that only ends in those letters (balloonBody(),
// panelBody()) is a function name, not a call to geometry.dx / dy, so it must not count.
const DX = /(?<![\w$])dx\(/g;
const DY = /(?<![\w$])dy\(/g;
const HEX = /#[0-9a-fA-F]{3,8}/g;

/** Count one text: newline count (wc -l), applyRel(, dx(, dy( calls and #rrggbb hex literals. */
export function countText(text) {
    const s = String(text);
    return {
        lines: (s.match(/\n/g) ?? []).length,
        applyRel: (s.match(APPLY_REL) ?? []).length,
        dx: (s.match(DX) ?? []).length,
        dy: (s.match(DY) ?? []).length,
        hex: (s.match(HEX) ?? []).length,
    };
}

/** The fixed scan: the composers, screens.ts, then kit-parts.ts and every read-*.ts that exists. */
function scanNames() {
    const names = [...COMPOSERS, ...EXTRA];
    let dir = [];
    try {
        dir = readdirSync(DIR);
    } catch {
        dir = [];
    }
    const readers = dir.filter((n) => n.startsWith("read-") && n.endsWith(".ts")).sort();
    for (const n of ["kit-parts.ts", ...readers]) if (dir.includes(n)) names.push(n.replace(/\.ts$/, ""));
    return names;
}

function readCount(name) {
    let text;
    try {
        text = readFileSync(`${DIR}${name}.ts`, "utf8");
    } catch {
        return null;
    }
    return countText(text);
}

function pad(s, n) {
    return String(s).padStart(n);
}

function main() {
    const gate = process.argv.slice(2).includes("--gate");
    const names = scanNames();
    const rows = names.map((name) => ({ name, c: readCount(name) })).filter((r) => r.c !== null);

    const header = ["file", "lines", "applyRel(", "dx(", "dy(", "hex"];
    const widths = [Math.max(header[0].length, ...rows.map((r) => r.name.length + 3)), 5, 9, 3, 3, 3];
    const line = (cells) => cells.map((c, i) => (i === 0 ? String(c).padEnd(widths[0]) : pad(c, widths[i]))).join("  ");

    console.log("placement-code counts (web/ui-c, fixed scan)");
    console.log(line(header));
    for (const { name, c } of rows) console.log(line([`${name}.ts`, c.lines, c.applyRel, c.dx, c.dy, c.hex]));

    const byName = new Map(rows.map((r) => [r.name, r.c]));
    const sum = (list, key) => list.reduce((n, name) => n + (byName.get(name)?.[key] ?? 0), 0);

    console.log("");
    console.log(`seven files: ${sum(SEVEN, "lines")} lines (${SEVEN.join(", ")})`);
    for (const key of ["applyRel", "dx", "dy", "hex"]) {
        const label = key === "applyRel" ? "applyRel(" : key === "hex" ? "hex" : `${key}(`;
        const parts = COMPOSERS.map((n) => `${n} ${byName.get(n)?.[key] ?? 0}`);
        console.log(`${label} total ${sum(COMPOSERS, key)} over the nine composers (${parts.join(", ")})`);
    }
    const others = rows.filter((r) => !COMPOSERS.includes(r.name));
    const otherHex = sum(others.map((r) => r.name), "hex");
    console.log(`hex ${sum(COMPOSERS, "hex")} (pages ${byName.get("pages")?.hex ?? 0}, home ${byName.get("home")?.hex ?? 0}, lists ${byName.get("lists")?.hex ?? 0}, the other scanned files ${otherHex})`);
    console.log(`scanned totals: applyRel( ${sum(names, "applyRel")}, dx( ${sum(names, "dx")}, dy( ${sum(names, "dy")}, hex ${sum(names, "hex")}, lines ${sum(names, "lines")}`);
    console.log(`Good band reads scanned files: applyRel( ${sum(names, "applyRel")}, hex ${sum(names, "hex")}`);

    console.log("");
    const allowed = ALLOWED.map((name) => {
        const c = readCount(name);
        return c ? `${name}.ts applyRel( ${c.applyRel}, dx( ${c.dx}, dy( ${c.dy}, hex ${c.hex}` : `${name}.ts (absent)`;
    });
    console.log(`allowed (not read by the Good band): ${allowed.join("; ")}`);
    console.log(`not scanned (DOM fillers and drawings): ${NOT_SCANNED.map((n) => `${n}.ts`).join(", ")}`);

    const offenders = rows.filter((r) => r.c.applyRel > 0 || r.c.dx > 0 || r.c.dy > 0 || r.c.hex > 0);
    if (gate) {
        if (offenders.length) {
            console.log(`gate: FAIL (${offenders.map((r) => `${r.name}.ts`).join(", ")})`);
            process.exitCode = 1;
        } else {
            console.log("gate: PASS");
        }
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
