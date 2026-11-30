// Fusion Lab LIVE size: the piece sizes applied in the viewer to a model built at the automatic size must match a model really built at those sizes.
// Needs two private builds (skipped when absent):  cd ~/dw3-fusion/tools; A="--base m176tdbl --part arms --donor m387pirt --donor-chain 1,2,3;5,6 --base-chain 2,3,4;11,12,13"
//   L="--part legs --donor m245infr --donor-chain 1,2,3;18,19,20 --base-chain 5,6,7;8,9,10";  fuse.py $A $L --out m899s1;  fuse.py $A --size 1.6 $L --size 0.7 --out m899s2
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { LiveSize } from "../web/fusion-lab-size.js";
import { buildBoneWorldMatrices } from "../web/battle3d/rotation.js";
import { posedVertex } from "../web/battle3d/skeleton.js";

const FUS = process.env.HOME + "/dw3-fusion";
const have = fs.existsSync(FUS + "/m899s1/anim.json") && fs.existsSync(FUS + "/m899s2/anim.json");
const load = (id) => JSON.parse(fs.readFileSync(FUS + "/" + id + "/anim.json", "utf8"));
const info = (id) => JSON.parse(fs.readFileSync(FUS + "/" + id + "/build_info.json", "utf8"));
const PAIRED = ["arms", "legs", "wings"];

/** what the helper's /api/pieceinfo returns (same rule as api_pieceinfo in tools/fusion_lab_server.py) */
function pieceInfo(id) {
  const out = {};
  for (const op of info(id).ops) {
    const ids = op.side_ids ?? op.base_bones.map((_, i) => i);
    op.base_bones.forEach((chain, k) => {
      const pid = PAIRED.includes(op.kind) ? op.kind + "-" + (ids[k] === 0 ? "left" : "right") : op.kind;
      (out[pid] ??= { chains: [], size: op.size ?? 1 }).chains.push(chain);
    });
  }
  return out;
}

function lowest(m, bones, frame) {
  const bwm = buildBoneWorldMatrices(m, frame);
  return Math.max(...bones.flatMap((bi) => m.bones[bi].verts.map((_, vi) => posedVertex(m.bones[bi], vi, bi, bwm.mats)[1])));
}

function worldVerts(m, frame) {
  const bwm = buildBoneWorldMatrices(m, frame);
  const pts = [];
  m.bones.forEach((b, bi) => b.verts.forEach((_, vi) => pts.push(posedVertex(b, vi, bi, bwm.mats))));
  return pts;
}

test("live size matches the built model (max vertex distance / body height)", { skip: !have }, () => {
  const a = load("m899s1"), want = load("m899s2");
  const sizes = {};
  for (const op of info("m899s2").ops) {
    const ids = op.side_ids ?? op.base_bones.map((_, i) => i);
    op.base_bones.forEach((_, k) => { sizes[op.kind + "-" + (ids[k] === 0 ? "left" : "right")] = op.size ?? 1; });
  }
  const live = new LiveSize(a, pieceInfo("m899s1"), lowest);
  for (const [id, s] of Object.entries(sizes)) assert.ok(live.set(id, s), "piece " + id);
  const rest = want.timeline[0].table[0].value;
  const ys = worldVerts(want, rest).map((p) => p[1]);
  const H = Math.max(...ys) - Math.min(...ys);
  let worst = 0, n = 0;
  const frames = [rest];
  for (let f = 0; f < want.total_frames; f += Math.max(1, Math.floor(want.total_frames / 40))) frames.push(f);
  for (const f of frames) {
    const pa = worldVerts(a, f), pb = worldVerts(want, f);
    assert.equal(pa.length, pb.length);
    for (let i = 0; i < pa.length; i++) {
      const d = Math.hypot(pa[i][0] - pb[i][0], pa[i][1] - pb[i][1], pa[i][2] - pb[i][2]);
      if (d > worst) worst = d; n++;
    }
  }
  console.log("live size vs built: %d vertices over %d frames, body height %s, worst distance %s = %s of body height", n, frames.length, H.toFixed(0), worst.toFixed(2), (worst / H).toExponential(2));
  assert.ok(worst / H < 0.005, "worst " + worst / H);
});

test("the built size again changes nothing; a piece the model does not have is refused", { skip: !have }, () => {
  const a = load("m899s1"), snap = () => JSON.stringify(a.bones.map((b) => [b.verts, b.anim.ch1])), before = snap();
  const live = new LiveSize(a, pieceInfo("m899s1"));
  assert.equal(live.set("tail", 1.2), false);
  assert.ok(live.set("arms-left", 1) && live.set("legs-right", 1));
  assert.equal(snap(), before);
});
