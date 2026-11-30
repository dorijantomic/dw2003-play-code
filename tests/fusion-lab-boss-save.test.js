// B063: a saved Lab boss can never be lost silently. Concurrent saves (threads and other processes) all land, a boss file that cannot be
// read is never overwritten (plain error instead), the replaced file is kept as a copy, deleting what is not there writes nothing, a failed write is an error.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const run = spawnSync("python3", [join(here, "fusion_lab_boss_save_check.py")], { encoding: "utf8", timeout: 300000 });
let d = null;
try { d = JSON.parse(run.stdout); } catch { /* reported below */ }

test("the helper ran", () => assert.ok(d, run.stderr));
test("eight saves at the same moment in one process: all eight are in the file", () => assert.equal(d.threads_kept, 8));
test("four more processes saving at the same time: nothing is lost (8 + 40)", () => assert.equal(d.processes_kept, 48));
test("a write keeps the file it replaced as a copy", () => assert.equal(d.backup_is_previous, true));
test("an unreadable boss file stops make, delete and read with a plain error and is left as it was", () => {
  assert.equal(d.broken_untouched, true);
  for (const e of d.broken_errors) assert.match(e, /boss file/, e);
  for (const e of d.broken_errors) assert.doesNotMatch(e, /no error/, e);
});
test("deleting a boss that is not there writes nothing", () => assert.deepEqual(d.delete_missing, { removed: false, untouched: true }));
test("a write that fails is reported and the saved bosses stay", () => {
  assert.match(d.failed_write, /disk full|boss file/);
  assert.deepEqual(d.after_failed_write, ["lab_m1x"]);
});
