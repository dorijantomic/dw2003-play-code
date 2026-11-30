// B072 / B073: the model viewer inside the Fusion Lab frame.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const HTML = await readFile(resolve(import.meta.dirname, "../web/model-viewer.html"), "utf8");

test("B072: no code of the viewer reads window._viewer later on (a texture that arrives after the frame got another page would find that page's window)", () => {
  // `window` inside a script is the frame's CURRENT window: once the Lab put another page in the frame, window._viewer is undefined there
  // and `.texReady` throws. The page keeps its own handle instead; only the one assignment may name window._viewer.
  const reads = HTML.split("\n").filter((l) => /window\._viewer\b/.test(l) && !/^\s*const viewerApi = \(window\._viewer = \{/.test(l));
  assert.deepEqual(reads, []);
});

test("B073: a model that is not in the shipped index is loaded without asking for its slot_map.json", async () => {
  const asked = [];
  const anim = { bones: [{ parent_slot: 0, anim: { ch1: [[0, 0, 0]] }, verts: [], faces: [] }], clips: [], timeline: [], actions: [] };
  globalThis.fetch = async (url) => {
    asked.push(String(url));
    return String(url).endsWith("anim.json") ? { ok: true, json: async () => structuredClone(anim) } : { ok: false, json: async () => null };
  };
  const { loadSkeletalModel } = await import("../web/battle3d/skeleton.js");
  await loadSkeletalModel("m990test", { slotMap: false });
  assert.ok(asked.some((u) => u.endsWith("m990test/anim.json")));
  assert.ok(!asked.some((u) => u.endsWith("slot_map.json")), asked.join(" "));
  await loadSkeletalModel("m005test");        // the default still asks (shipped models may have one)
  assert.ok(asked.some((u) => u.endsWith("m005test/slot_map.json")));
});
