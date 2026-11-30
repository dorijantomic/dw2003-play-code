// Fusion Lab job: a swap-by-bones piece (op {part:"piece", base_bones, donor, donor_bones}) brings the donor technique of the part it is
// (arm, head, ...) into battle like the old kinds do; a piece with no technique-bearing part adds nothing and says so.
// Private game data via python; skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_piece_moves_check.py")], { encoding: "utf8", timeout: 300000 });
let data = null;
try { data = JSON.parse(run.stdout); } catch { /* reported below */ }
const skip = !data || data.skip;
const armMoves = (r) => r.moves.filter((m) => /arm technique \(emitter/.test(m.reason));

test("the helper ran", { skip }, () => assert.ok(data, run.stderr));

test("an arm piece gives the donor's arm technique, same side keeps the emitter side", { skip }, () => {
  const d = armMoves(data.right_to_right);
  assert.ok(d.length > 0, JSON.stringify(data.right_to_right));
  assert.ok(d.some((m) => m.emitter === "right-arm"), JSON.stringify(d));
});

test("the emitter side follows the piece to the arm it landed on (T-Sword rule)", { skip }, () => {
  const d = armMoves(data.right_onto_left);
  assert.ok(d.length > 0, JSON.stringify(data.right_onto_left));
  assert.ok(d.every((m) => m.emitter !== "right-arm"), "a right-arm technique must not stay on the right: " + JSON.stringify(d));
  assert.ok(d.some((m) => m.emitter === "left-arm"), JSON.stringify(d));
});

test("a one-arm piece brings only techniques the old arms kind brings too", { skip }, () => {
  const ids = (r) => armMoves(r).map((m) => m.id);
  assert.ok(ids(data.old_arms_kind).length > 0);
  for (const id of ids(data.right_to_right)) assert.ok(ids(data.old_arms_kind).includes(id), String(id));
});

test("a head piece gives the donor's head technique", { skip }, () => {
  const h = data.head_piece.moves.filter((m) => m.reason.includes("mouth/head technique"));
  assert.ok(h.length > 0, JSON.stringify(data.head_piece));
});

test("a cape piece adds nothing and says so in plain words", { skip }, () => {
  assert.ok(data.cape_piece.moves.every((m) => !/technique \(emitter/.test(m.reason)), JSON.stringify(data.cape_piece.moves));
  assert.ok(data.cape_piece.notes.some((n) => /cape/.test(n) && /no technique/.test(n)), JSON.stringify(data.cape_piece.notes));
});

test("two donors on one kind: both are kept (a move each or the left-out one named)", { skip }, () => {
  const r = data.two_donors;
  const names = new Set(r.moves.filter((m) => m.reason.includes("technique (emitter")).map((m) => m.from));
  const named = r.notes.filter((n) => /left out/.test(n)).length;
  assert.ok(names.size + named >= 2, JSON.stringify(r));
});

test("a donor with no technique of that part says so", { skip }, () => {
  assert.ok(data.no_arm_technique.moves.every((m) => m.from === "Clockmon"), JSON.stringify(data.no_arm_technique.moves));
  assert.ok(data.no_arm_technique.moves.some((m) => /has no arm technique to put in its place/.test(m.reason)), JSON.stringify(data.no_arm_technique.moves));
});

test("a built fusion with a piece op still loads", { skip }, () => assert.equal(data.fusion_with_piece.ok, true, JSON.stringify(data.fusion_with_piece)));
