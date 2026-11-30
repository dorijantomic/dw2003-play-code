// Background work (the World Globe built in the first minutes of a session, ...) must never share a moment with the game's own
// heavy ones: the load, a map being built, the hand-off into a fight, the fight starting (B049: the globe's slices and the fight's
// model loads landed in the same frames, 4x CPU slowdown: 150-467 ms frames at battle start). The game says when it is busy; a
// background step that is about to run waits here (one animation frame at a time) until the game has been calm for a moment.

/** Answers true while the game is doing something heavy. */
export type BusyCheck = () => boolean;

/** How long the game must stay calm before background work goes on (ms): the step that ended the busy time has finished by then. */
export const CALM_MS = 600;

const checks: BusyCheck[] = [];
let lastBusy = -Infinity;

/** Register something that makes the game busy (a fight, a hand-off, a map build). */
export function addBackgroundBusy(check: BusyCheck): void { checks.push(check); }

/** True while any registered check says busy, or it said so a moment ago. */
export function backgroundBusy(now: number = performance.now()): boolean {
  for (const check of checks) {
    if (check()) { lastBusy = now; return true; }
  }
  return now - lastBusy < CALM_MS;
}

/** Resolves at the first animation frame at which the game is calm (a timer where there are no animation frames). */
export function backgroundTurn(): Promise<void> {
  return new Promise<void>((resolve) => {
    const wait = (): void => {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(tick); else setTimeout(tick, 16);
    };
    const tick = (): void => { if (backgroundBusy()) wait(); else resolve(); };
    wait();
  });
}
