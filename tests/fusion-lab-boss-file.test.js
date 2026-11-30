// Fusion Lab page: a boss file the helper cannot read is shown in plain words, never as "no boss" (B074).
import { test } from "node:test";
import assert from "node:assert/strict";
import { bossListFailed, bossListOf, removeBossNote } from "../web/fusion-lab-boss-file.js";

test("a good reply gives the ids and the info and no error", () => {
  const l = bossListOf({ bosses: ["lab_m813lab1"], info: { lab_m813lab1: { stage: "amaterasu" } } });
  assert.deepEqual([...l.ids], ["lab_m813lab1"]);
  assert.equal(l.info.lab_m813lab1.stage, "amaterasu");
  assert.equal(l.error, null);
});

test("an empty but good list is no error: there really is no boss", () => {
  const l = bossListOf({ bosses: [], info: {} });
  assert.equal(l.ids.size, 0);
  assert.equal(l.error, null);
});

test("the helper refusing the boss file shows its own words", () => {
  const msg = "the boss file /x/fusion_lab_bosses.json cannot be read (Expecting value). Nothing was changed; fix or move the file.";
  const l = bossListOf({ ok: false, error: msg });
  assert.equal(l.error, msg);
  assert.equal(l.ids.size, 0);
});

test("a reply with no list and no words is still an error, not an empty list", () => {
  const l = bossListOf({});
  assert.match(l.error ?? "", /boss list/);
});

test("the helper not answering is said in plain words", () => {
  const l = bossListFailed(new TypeError("Failed to fetch"));
  assert.match(l.error ?? "", /helper/);
  assert.match(l.error ?? "", /Failed to fetch/);
});

test("Remove boss: success says removed, a refusal shows the helper words, no boss there says so", () => {
  assert.deepEqual(removeBossNote({ ok: true, removed: true }), { text: "Boss removed.", cls: "ok" });
  assert.deepEqual(removeBossNote({ ok: true, removed: false }), { text: "There was no boss saved for this fusion.", cls: "small" });
  assert.deepEqual(removeBossNote({ ok: false, error: "the boss file is unreadable" }), { text: "the boss file is unreadable", cls: "err" });
  assert.equal(removeBossNote({}).cls, "err");
});
