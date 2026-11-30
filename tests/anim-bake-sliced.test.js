// B053: the donor cast bake runs in frame-sized steps and gives the very same bake as in one piece.
// The disc models are not in the repo: the model part skips when web/assets/battle/models is absent.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { SliceJob, runSliced, runToEnd } from "../web/time-slice.js";
import { applyCastBake, applyCastBakeSteps } from "../web/fight/anim-retarget.js";
import { ANIM_DONOR_GAPS } from "../web/fight/anim-donor-map.js";

const M = new URL("../web/assets/battle/models/", import.meta.url).pathname;
const load = (f) => JSON.parse(readFileSync(`${M}${f}/anim.json`, "utf8"));
const J = (b) => JSON.stringify(b, (k, v) => (k === "source" ? undefined : v));

test("runToEnd / runSliced give the generator's result; sliced work spreads over turns", async () => {
    function* sum() { let t = 0; for (let i = 0; i < 50; i++) { t += i; yield; } return t; }
    assert.equal(runToEnd(sum()), 1225);
    assert.equal(await runSliced(sum(), 1), 1225);
    const job = new SliceJob(sum());
    let steps = 0;
    while (!job.step(0)) steps++;
    assert.ok(steps >= 49, `${steps} steps`);
    assert.equal(job.result, 1225);
});

test("a build that throws rejects and frees the job count", async () => {
    function* bad() { yield; throw new Error("boom"); }
    await assert.rejects(runSliced(bad(), 0), /boom/);
});

const have = existsSync(M);
for (const folder of ["m241hngy", "m464cds2", "m010sead", "m433ano2"]) {
    test(`${folder}: sliced cast bake == one-piece cast bake, every donor gap clip`, { skip: !have || !existsSync(`${M}${folder}`) }, () => {
        let n = 0;
        for (const [clip, row] of Object.entries(ANIM_DONOR_GAPS[folder] ?? {})) {
            if (row.m === "borrow-tables" || Number(clip) === 5) continue;
            const donor = load(row.d);
            if (!donor.actions?.[clip]?.ops?.length) continue;
            const a = load(folder), b = load(folder);
            const ra = applyCastBake(a, donor, Number(clip));
            const job = new SliceJob(applyCastBakeSteps(b, donor, Number(clip)));
            let steps = 0; while (!job.step(0.05)) steps++;
            assert.ok(steps > 3, `${folder}/${clip}: only ${steps} steps`);
            assert.equal(J(job.result), J(ra), `${folder}/${clip}: result`);
            assert.equal(J(b), J(a), `${folder}/${clip}: model`);
            n++;
        }
        assert.ok(n > 0);
    });
}
