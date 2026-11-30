// B049: background work (the globe build) waits while the game is busy, and never overlaps a map build or a fight's start.
import test from "node:test";
import assert from "node:assert/strict";
import { addBackgroundBusy, backgroundBusy, CALM_MS } from "../web/background-gate.js";
import { SliceJob, sliceJobsActive } from "../web/time-slice.js";
import { readSource } from "./helpers/source.js";

test("background work is busy while a check says so, and stays busy for CALM_MS after", () => {
  let busy = true;
  addBackgroundBusy(() => busy);
  assert.equal(backgroundBusy(1000), true);
  busy = false;
  assert.equal(backgroundBusy(1000 + CALM_MS - 1), true);
  assert.equal(backgroundBusy(1000 + CALM_MS + 1), false);
});

test("an unfinished slice job counts as busy; a finished or a thrown one does not", () => {
  function* two() { yield; return 1; }
  function* boom() { yield; throw new Error("x"); }
  const base = sliceJobsActive();
  const a = new SliceJob(two());
  const b = new SliceJob(boom());
  assert.equal(sliceJobsActive(), base + 2);
  while (!a.step(1)) { /* run to the end */ }
  assert.equal(sliceJobsActive(), base + 1);
  assert.throws(() => { for (let i = 0; i < 3; i++) b.step(1); });
  assert.equal(sliceJobsActive(), base);
});

test("the game registers the globe's waiting rule: loading, a fight, the hand-off, a fade, a map build", () => {
  const src = readSource("web/game/vars.ts");
  assert.match(src, /addBackgroundBusy\(\(\) => !state\.started \|\| battle\.isActive\(\) \|\| !!state\.wipe28 \|\| fade\.dir !== 0 \|\| sliceJobsActive\(\) > 0\)/);
});

test("the globe's frame waits and idle waits go through the gate; the encounter is NOT rolled before the hand-off (B051)", () => {
  assert.match(readSource("web/world-globe-upload.ts"), /nextAnimationFrame = \(\): Promise<void> => backgroundTurn\(\)/);
  assert.match(readSource("web/world-globe-view.ts"), /backgroundTurn\(\)\.then\(resolve\)/);
  const launch = readSource("web/game/battle-launch.ts");
  assert.match(launch, /void battle\.prewarmFight\(mapId, x, y\)/);
  assert.doesNotMatch(launch, /rolled/);
});
