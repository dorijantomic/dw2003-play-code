// Fusion Lab: the one feedback helper (working words at once, done or error words, busy buttons, no double start). No page: stand-in buttons and a stand-in message line.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { FusionNotify, reasonOf } from "../web/fusion-lab-notify.js";

function button(disabled = false) {
  const classes = new Set();
  const attrs = new Map();
  return {
    disabled,
    classList: { add: (n) => classes.add(n), remove: (n) => classes.delete(n) },
    setAttribute: (n, v) => attrs.set(n, v),
    removeAttribute: (n) => attrs.delete(n),
    classes, attrs,
  };
}
function setup() {
  const shown = [];
  const notify = new FusionNotify({ show: (kind, text) => shown.push([kind, text]) });
  return { notify, shown };
}

test("begin says the working words at once and holds the button busy", () => {
  const { notify, shown } = setup();
  const b = button();
  const h = notify.begin("build", "Building...", [b]);
  assert.ok(h);
  assert.deepEqual(shown, [["working", "Building..."]]);
  assert.equal(b.disabled, true);
  assert.equal(b.attrs.get("aria-busy"), "true");
  assert.ok(b.classes.has("busy"));
  h.ok("Built m931lab1 in 2.4 s. Checks fine.");
  assert.deepEqual(shown[1], ["ok", "Built m931lab1 in 2.4 s. Checks fine."]);
  assert.equal(b.disabled, false);
  assert.equal(b.attrs.has("aria-busy"), false);
  assert.equal(b.classes.has("busy"), false);
});

test("the same action cannot start twice; a different one can", () => {
  const { notify, shown } = setup();
  const h = notify.begin("build", "Building...", []);
  assert.ok(h);
  assert.equal(notify.begin("build", "Building...", []), null);
  assert.equal(shown.length, 1);
  assert.ok(notify.begin("random", "Choosing...", []));
  h.fail("Build failed: no.");
  assert.ok(notify.begin("build", "Building...", []));
});

test("a button that was disabled before stays disabled after", () => {
  const { notify } = setup();
  const b = button(true);
  const h = notify.begin("save", "Saving...", [b]);
  h?.ok("Saved.");
  assert.equal(b.disabled, true);
});

test("a button held by two actions is free only after both end", () => {
  const { notify } = setup();
  const b = button();
  const a = notify.begin("a", "A...", [b]);
  const c = notify.begin("c", "C...", [b]);
  a?.ok("A done.");
  assert.equal(b.disabled, true);
  c?.ok("C done.");
  assert.equal(b.disabled, false);
});

test("finishing twice counts once; fail says the error words; finish says nothing", () => {
  const { notify, shown } = setup();
  const h = notify.begin("x", "X...", []);
  h?.fail("X failed: reason.");
  h?.ok("X done.");
  assert.deepEqual(shown, [["working", "X..."], ["error", "X failed: reason."]]);
  const g = notify.begin("y", "Y...", []);
  g?.finish();
  assert.equal(shown.length, 3);
  assert.equal(notify.isRunning("y"), false);
});

test("update changes the working words only while running", () => {
  const { notify, shown } = setup();
  const h = notify.begin("build", "Building...", []);
  h?.update("Building... 3 s");
  h?.ok("Built.");
  h?.update("late");
  assert.deepEqual(shown.map((x) => x[1]), ["Building...", "Building... 3 s", "Built."]);
});

test("run: working, then the done words with the result", async () => {
  const { notify, shown } = setup();
  const b = button();
  const r = await notify.run("random", "Choosing...", [b], async () => 7, { ok: (n) => "Picked " + n + "." });
  assert.equal(r, 7);
  assert.deepEqual(shown, [["working", "Choosing..."], ["ok", "Picked 7."]]);
  assert.equal(b.disabled, false);
});

test("run: a thrown error and a result that is a problem both end as an error", async () => {
  const { notify, shown } = setup();
  const b = button();
  await notify.run("a", "A...", [b], async () => { throw new Error("helper down"); }, { ok: () => "x" });
  assert.deepEqual(shown[1], ["error", "Failed: helper down"]);
  assert.equal(b.disabled, false);
  await notify.run("b", "B...", [b], async () => ({ ok: false, error: "no torso" }), { ok: () => "fine", problem: (r) => (r.ok ? null : "Not done: " + r.error) });
  assert.deepEqual(shown[3], ["error", "Not done: no torso"]);
  await notify.run("c", "C...", [], async () => 1, { ok: () => null });
  assert.equal(shown.length, 5);
});

test("run does nothing when the same action is already running", async () => {
  const { notify, shown } = setup();
  const first = notify.run("build", "Building...", [], () => new Promise((res) => setTimeout(() => res(1), 20)), { ok: () => "Built." });
  const second = await notify.run("build", "Building...", [], async () => 2, { ok: () => "Built again." });
  assert.equal(second, undefined);
  await first;
  assert.deepEqual(shown.map((x) => x[1]), ["Building...", "Built."]);
});

test("reasonOf: an Error's message, anything else as text", () => {
  assert.equal(reasonOf(new Error("boom")), "boom");
  assert.equal(reasonOf("plain"), "plain");
});

test("B104: a long wait shows the seconds so far, once a second, and stops when it ends", () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const { notify, shown } = setup();
    const h = notify.begin("variation", "Saving variation 'Fire'...", []);
    assert.ok(h);
    mock.timers.tick(500);
    assert.equal(shown.length, 1, "nothing new before one second");
    mock.timers.tick(600);
    assert.deepEqual(shown[1], ["working", "Saving variation 'Fire'... 1 s"]);
    mock.timers.tick(2000);
    assert.deepEqual(shown[shown.length - 1], ["working", "Saving variation 'Fire'... 3 s"]);
    h.ok("Saved.");
    const n = shown.length;
    mock.timers.tick(5000);
    assert.equal(shown.length, n, "no more words after the action ended");
  } finally { mock.timers.reset(); }
});

test("B104: two actions at once (import and its variation) do not fight over the line", () => {
  mock.timers.enable({ apis: ["setInterval", "Date"] });
  try {
    const { notify, shown } = setup();
    const outer = notify.begin("import-colours", "Importing colours...", []);
    const inner = notify.begin("variation", "Saving variation 'a'...", []);
    assert.ok(outer && inner);
    mock.timers.tick(3000);
    const texts = shown.map((s) => s[1]);
    assert.ok(!texts.some((t) => t.startsWith("Importing colours... ")), "the older action's seconds never overwrite the newer words");
    assert.equal(texts[texts.length - 1], "Saving variation 'a'... 3 s");
    inner.ok("Saved variation 'a'.");
    outer.ok("Saved 1 variation: a.");
    assert.equal(shown[shown.length - 1][1], "Saved 1 variation: a.");
  } finally { mock.timers.reset(); }
});
