// B047: long one-off map builds run in small pieces; no single step holds more than its budget.
import test from "node:test";
import assert from "node:assert/strict";
import { SliceJob, sliceDue } from "../web/time-slice.js";
import { readSource } from "./helpers/source.js";

function* count(n) { let s = 0; for (let i = 0; i < n; i++) { if (sliceDue()) yield; s += i; } return s; }

test("a build that checks sliceDue is cut into several steps and returns its own result", () => {
  const job = new SliceJob(count(3e7));
  let steps = 0;
  while (!job.step(2)) { steps++; assert.ok(steps < 5000); }
  assert.ok(steps >= 2, "one step must not run the whole build");
  assert.equal(job.done, true);
  assert.equal(job.result, (3e7 * (3e7 - 1)) / 2);
});

test("every step ends close to its budget", () => {
  const job = new SliceJob(count(3e7));
  let worst = 0;
  while (true) { const t = performance.now(); const done = job.step(3); worst = Math.max(worst, performance.now() - t); if (done) break; }
  assert.ok(worst < 40, `longest step ${worst} ms`);
});

test("sliceDue is false outside a step, a finished job stays finished", () => {
  assert.equal(sliceDue(), false);
  const job = new SliceJob(count(10));
  assert.equal(job.step(50), true);
  assert.equal(job.step(1), true);
});

test("the three field builders use the slicer, not a synchronous whole-map pass", () => {
  for (const f of ["web/treesway.ts", "web/water3d.ts", "web/grass3d.ts"]) {
    const src = readSource(f);
    assert.match(src, /new SliceJob\(/, f);
    assert.match(src, /function\* (build|buildStage)\(/, f);
  }
});
