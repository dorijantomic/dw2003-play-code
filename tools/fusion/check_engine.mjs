// Engine check for a fusion: the game's own forward kinematics (firing-axis.js poseFromChannels) on the fused
// model and on its base, all integer frames. Usage: node check_engine.mjs <fusion folder with build_info.json>
// Compares, for every grafted bone whose slot is filled, the segment direction (chain: toward the next bone,
// last bone toward its mesh centre; head: origin toward own mesh centre) and the first bone's origin.
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";
const here = path.dirname(new URL(import.meta.url).pathname);
const { poseFromChannels } = await import(pathToFileURL(path.join(here, "..", "..", "web", "fight", "firing-axis.js")).href);
const dir = process.argv[2];
// optional 3rd argument "op:side,op:side": only these piece sides (the Lab reuses the lines of the others); the "nothing comparable" line is then left to the caller
const only = process.argv[3] ? new Set(process.argv[3].split(",")) : null;
const info = JSON.parse(fs.readFileSync(dir + "/build_info.json"));
const N = JSON.parse(fs.readFileSync(dir + "/anim.json"));
const G = JSON.parse(fs.readFileSync(info.base_path));
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = a => Math.hypot(...a), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / nrm(a) / nrm(b)))) * 180 / Math.PI;
const meanOf = new Map();
function centre(m, p, i) {
  const vs = m.bones[i].verts; if (!vs.length) return null;
  let c = meanOf.get(vs);       // the mean of a bone's vertices does not change with the frame: once per bone
  if (!c) { c = [0, 1, 2].map(k => vs.reduce((s, v) => s + v[k], 0) / vs.length); meanOf.set(vs, c); }
  const R = p.rot[i];
  const w = [R[0] * c[0] + R[3] * c[1] + R[6] * c[2], R[1] * c[0] + R[4] * c[1] + R[7] * c[2], R[2] * c[0] + R[5] * c[1] + R[8] * c[2]];
  return [-w[0] + p.pos[i][0], w[1] + p.pos[i][1], -w[2] + p.pos[i][2]];
}
// B080/B084: a blob bone (a head) whose mesh centre sits on its own origin, or that the build put on its own place (op.free), has no direction of its own:
// both models are compared by the world direction (0,0,1) of the rest pose turned with the bone's motion (the same rule as fuse.py weak_aim / weak_aims)
const AIM_WEAK = 0.01;
function weakVerts(vs) {
  if (vs.length < 2) return true;
  const mn = [1e18, 1e18, 1e18], mx = [-1e18, -1e18, -1e18], c = [0, 0, 0];
  for (const v of vs) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], v[k]); mx[k] = Math.max(mx[k], v[k]); c[k] += v[k] / vs.length; }
  return nrm(c) < AIM_WEAK * nrm(sub(mx, mn));
}
const restOf = m => m.timeline[0].table[0].value;
function turned(p0, p, i) {       // (0,0,1) in the rest pose of bone i, carried to the pose p: R_p * R_rest^T * (0,0,1) (the rot arrays are column-major 3x3)
  const R0 = p0.rot[i], R = p.rot[i], a = [R0[2], R0[5], R0[8]];       // R_rest^T * (0,0,1) = the third row of R_rest
  return [R[0] * a[0] + R[3] * a[1] + R[6] * a[2], R[1] * a[0] + R[4] * a[1] + R[7] * a[2], R[2] * a[0] + R[5] * a[1] + R[8] * a[2]];
}
function segs(m, p, ch, mode, weak, p0) {
  const out = [];
  for (let j = 0; j < ch.length; j++) {
    const b = ch[j];
    if (mode !== "chain" && weak[j]) out.push(turned(p0, p, b));
    else if (mode === "chain" && j < ch.length - 1) out.push(sub(p.pos[ch[j + 1]], p.pos[b]));
    else { const c = centre(m, p, b); out.push(c ? sub(c, p.pos[b]) : null); }
  }
  return out;
}
const poseNew = new Map(), poseBase = new Map();
function poseOf(cache, m, f) { let p = cache.get(f); if (!p) { p = poseFromChannels(m, f); cache.set(f, p); } return p; }
let any = false;
for (const [opIndex, op] of info.ops.entries()) {
  op.base_bones.forEach((ch, side) => {
    if (only && !only.has(opIndex + ":" + side)) return;
    if (op.slots[side].some(s => s.length === 0)) { console.log(`engine FK ${op.kind} side ${op.side_ids ? op.side_ids[side] : side}: has empty slots, skipped`); return; }
    const att = op.attach && op.attach[side];
    const weak = ch.map(b => op.mode !== "chain" && (weakVerts(G.bones[b].verts) || weakVerts(N.bones[b].verts) || (op.free || []).includes(b)));
    const p0n = poseOf(poseNew, N, restOf(N)), p0g = poseOf(poseBase, G, restOf(G));
    const mx = ch.map(() => 0), sm = ch.map(() => 0); let gap = 0, n = 0;
    for (let f = 0; f < G.total_frames; f++) {
      const pn = poseOf(poseNew, N, f), pg = poseOf(poseBase, G, f);       // one pose per frame, shared by every piece side
      const dn = segs(N, pn, ch, op.mode, weak, p0n), dg = segs(G, pg, ch, op.mode, weak, p0g);
      for (let j = 0; j < ch.length; j++) { const e = ang(dn[j], dg[j]); mx[j] = Math.max(mx[j], e); sm[j] += e; }
      if (att) {       // a nested swap joins at the end of the swap it hangs on: the gap is to that point (parent origin + joint offset turned by the parent's frame)
        const R = pn.rot[att.parent], o = att.offset, rt = [R[0] * o[0] + R[3] * o[1] + R[6] * o[2], R[1] * o[0] + R[4] * o[1] + R[7] * o[2], R[2] * o[0] + R[5] * o[1] + R[8] * o[2]];
        const want = [pn.pos[att.parent][0] - rt[0], pn.pos[att.parent][1] + rt[1], pn.pos[att.parent][2] - rt[2]];
        gap = Math.max(gap, nrm(sub(pn.pos[ch[0]], want))); n++;
      } else { gap = Math.max(gap, nrm(sub(sub(pn.pos[ch[0]], pg.pos[ch[0]]), [0, info.body_shift_y || 0, 0]))); n++; }   // body_shift_y: the legs-swap floor shift moves every bone
    }
    any = true;
    console.log(`engine FK (firing-axis poseFromChannels), ${op.kind} side ${op.side_ids ? op.side_ids[side] : side} bones [${ch}], ${n} frames: direction error max deg per segment ${mx.map(x => x.toFixed(2)).join(" ")}, mean ${sm.map(x => (x / n).toFixed(3)).join(" ")}, first-bone origin gap max ${gap.toFixed(1)} units`);
  });
}
if (!any && !only) console.log("engine FK: nothing comparable");
