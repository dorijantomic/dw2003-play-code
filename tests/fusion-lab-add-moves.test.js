// Fusion Lab Part 2: a tail / wings / bone set ADDED to a torso that lacks it (op {add:true}, or build_info "adds") brings the donor's technique of that
// kind of part into battle, by the same kind rules as a swapped piece, and /api/battle says so in plain words. Private game data via python; skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_add_moves_check.py")], { encoding: "utf8", timeout: 300000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
const byEmitter = (r, e) => r.moves.filter((m) => m.emitter === e);

test("the helper ran", { skip }, () => assert.ok(data, run.stderr));

test("an added tail brings the donor's tail technique, in a free special, and says why", { skip }, () => {
  const t = byEmitter(data.tail_with_technique, "tail");
  assert.equal(t.length, 1, JSON.stringify(data.tail_with_technique));
  assert.match(t[0].slot, /^move_[12]$/);
  assert.match(t[0].reason, /added to this torso/);
  assert.equal(data.tail_with_technique.moves.find((m) => m.slot === "attack").from, "Angemon", "the Fight stays the base's");
});

test("an added tail whose donor has no tail technique changes no move and says so", { skip }, () => {
  assert.equal(byEmitter(data.tail_without_technique, "tail").length, 0);
  assert.ok(data.tail_without_technique.notes.some((n) => /added from SkullGreymon fires no technique/.test(n)), JSON.stringify(data.tail_without_technique.notes));
});

test("added wings (left + right) bring the donor's wing technique once", { skip }, () => {
  const w = byEmitter(data.wings_pair, "wings");
  assert.equal(w.length, 1, JSON.stringify(data.wings_pair));
  assert.match(w[0].reason, /added to this torso/);
});

test("Add here with the donor's tail bones is a tail: its technique comes too", { skip }, () => {
  assert.equal(byEmitter(data.add_here_tail_bones, "tail").length, 1, JSON.stringify(data.add_here_tail_bones));
});

test("a saved fusion with an added tail keeps the technique when it is used as a donor or base", { skip }, () => {
  assert.ok(data.saved_fusion.moves.some((m) => m[2] === "tail"), JSON.stringify(data.saved_fusion));
  assert.equal(data.fake_gone, true);
});

test("a swapped head still replaces the base's head technique (unchanged rule)", { skip }, () => {
  const r = data.swap_still_replaces;
  assert.ok(r.moves.some((m) => /now come from/.test(m.reason)), JSON.stringify(r));
});
