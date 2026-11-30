// Fusion Lab donor rule: only what the lore says is refused (no rookies: the 8 line roots, and Digimon the disc's own card list calls Rookie).
// A Champion such as Airdramon (low enemy stat total) is a fine donor. Private game data via python; skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_donor_rule_check.py")], { encoding: "utf8", timeout: 120000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
const rows = () => data.rows;
const by = (name) => rows().find((r) => r.names.includes(name));

test("the helper ran", { skip }, () => assert.ok(data, run.stderr));
test("Airdramon (a Champion) is no longer refused", { skip }, () => assert.equal(by("Airdramon").blocked, null));
test("no model whose card says Champion or higher is refused for being low-tier", { skip }, () => {
  const bad = rows().filter((r) => r.stages.length && !r.stages.includes("rookie") && /lowest-tier/.test(r.blocked || ""));
  assert.deepEqual(bad.map((r) => r.id), []);
});
test("a Rookie of the disc's card list is refused, in words that say rookie", { skip }, () => {
  const r = by("Kunemon");
  assert.match(r.blocked, /rookie rule/);
  assert.match(r.blocked, /Kunemon/);
});
test("the 8 line roots stay refused", { skip }, () => {
  for (const n of data.roots) assert.match(by(n).blocked, /line-root rule/, n);
});
test("every refusal on stage grounds names a Rookie card", { skip }, () => {
  for (const r of rows().filter((x) => /rookie rule/.test(x.blocked || ""))) assert.ok(r.stages.includes("rookie"), r.id);
});
