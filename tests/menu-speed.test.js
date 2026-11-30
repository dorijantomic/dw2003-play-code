// Menu speed + look switch (user, 2026-11-24): a menu shows its final screen on the first browser frame (window folds and the pause list's
// wipe run on inside the frame), the pixel menu is never the first thing drawn in HD Remaster, and Authentic keeps look C off.
import test from "node:test";
import assert from "node:assert/strict";
import { PauseRootSession } from "../engine/dw3/ui/pause-root-session.ts";
import { MenuDisplayClock } from "../engine/dw3/ui/pad-words.ts";
import { pickPauseScreen } from "../web/ui-c/screens.js";
import { pauseResources, pauseSeed } from "./helpers/pause-resources.js";

const DT = 1 / 60 + 1e-4;     // one displayed frame
const OPTIONS = [{ label: "GLOSSARY", opens: "glossary" }, { label: "OPTIONS", opens: "options" }];

/** One browser frame of the pause adapter (web/status-translated.ts update): the frames the clock hands out, the session ticked on each. */
function browserFrame(session, clock, keys = []) {
    let ticks = 0;
    // the clock keeps a fraction, so a browser frame can be due no tick at all: wait for the first one that is (not counted as a frame)
    while (ticks === 0) {
        for (const frame of clock.advanceMenu(DT)) {
            session.tick(keys, frame.tick);
            ticks++;
            if (session.finished()) break;
        }
    }
    return ticks;
}
const homeSession = (over = {}) => new PauseRootSession(2, pauseSeed("home", { homeOverlay: false, extraRows: OPTIONS, ...over }), pauseResources(2), { playSound: () => {} });
const stepOf = (s) => s.mem.read32(s.root + 0x10);

test("pause home: the first browser frame is the final open list, and it is a look C screen (no pixel menu frame)", () => {
    const session = homeSession(), clock = new MenuDisplayClock();
    const ticks = browserFrame(session, clock);
    assert.equal(stepOf(session), 3, "list open and waiting for the player");
    assert.ok(ticks >= 2, "the fold ticks ran on inside this frame");
    const screen = pickPauseScreen(session.draw.calls, "home");
    assert.equal(screen?.id, "home", "the frame already has the home panel and money plate: look C draws it, the old pixels are not");
});

test("pause list to OPTIONS: the hand-over finishes within 2 browser frames (was about 112 ticks, 1.85 s)", () => {
    const session = homeSession(), clock = new MenuDisplayClock();
    browserFrame(session, clock);
    for (let i = 0; i < 8; i++) { browserFrame(session, clock, ["down"]); browserFrame(session, clock, []); }   // Down to the last row (OPTIONS)
    let frames = 0;
    browserFrame(session, clock, ["circle"]);            // Confirm
    frames++;
    while (!session.finished() && frames < 20) { browserFrame(session, clock, []); frames++; }
    assert.deepEqual(session.homeResult()?.kind, "book");
    assert.equal(session.homeResult()?.book, "options");
    assert.ok(frames <= 2, `hand-over took ${frames} browser frames`);
});

test("without the speed-up the same hand-over takes over 100 ticks (the number this fix removes)", () => {
    const session = homeSession();
    for (let i = 0; i < 400 && stepOf(session) !== 3; i++) session.tick([]);
    for (let i = 0; i < 8; i++) { session.tick(["down"]); session.tick([]); }
    session.tick(["circle"]);
    let ticks = 1;
    while (!session.finished() && ticks < 400) { session.tick([]); ticks++; }
    assert.ok(ticks > 100, `plain ticks ${ticks}`);
});
