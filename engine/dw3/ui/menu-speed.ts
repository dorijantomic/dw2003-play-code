// Menu speed: a window that is folding open or shut, or a list that is wiping out, is a wait, not a choice. The folds and the wipe keep
// the disc's own arithmetic (tests/window-fold-oracle.test.js); instead each one says "I am still moving" here, and the one place that
// turns a browser frame into displayed frames (MenuDisplayClock.advanceMenu, pad-words.ts) runs the session on until nothing moves,
// all inside the same browser frame. The screen shows its final picture on the first frame, and the same ticks run in the same order.

/** True when a fold or wipe reported "still moving" since the last take. */
let moving = false;

/** A fold tick or wipe step returned "not done yet". */
export function noteMenuMoving(): void {
  moving = true;
}

/** Read and clear the "still moving" mark. */
export function takeMenuMoving(): boolean {
  const was = moving;
  moving = false;
  return was;
}

/** Most extra ticks one browser frame may run (the longest wait, the pause list's wipe, is about 112 ticks). */
export const MENU_FAST_MAX_TICKS = 160;
