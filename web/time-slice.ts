// Long one-off builds (a whole map's pixels read, blurred, scanned) run in small pieces across frames,
// so no single frame holds them (B047: the first field frame was 342 ms at 1x). A build is a generator
// that yields whenever `sliceDue()` says its time for this frame is used up; a SliceJob runs it a few
// milliseconds per call and holds the result. Callers treat "not done yet" like "nothing to draw".

let deadline = Infinity;
let unfinished = 0;

/** How many builds have started and not finished (the background work waits for this to reach 0, web/background-gate.ts). */
export function sliceJobsActive(): number { return unfinished; }

/** True once the current step has used its time; the build should `yield` at its next safe point. */
export function sliceDue(): boolean { return performance.now() > deadline; }

/** A build that yields to give the frame back and returns its result when finished. */
export type SliceBuild<T> = Generator<void, T, void>;

export class SliceJob<T> {
  private readonly gen: SliceBuild<T>;
  private value: T | undefined;
  private finished = false;

  constructor(gen: SliceBuild<T>) { this.gen = gen; unfinished += 1; }

  get done(): boolean { return this.finished; }
  get result(): T | undefined { return this.value; }

  /** Run for about `budgetMs`; true once the build has finished. */
  step(budgetMs = 4): boolean {
    if (this.finished) return true;
    const outer = deadline;
    deadline = performance.now() + budgetMs;
    try {
      const r = this.gen.next();
      if (r.done) { this.finished = true; this.value = r.value; unfinished -= 1; }
    } catch (e) {
      this.finished = true; unfinished -= 1;   // a build that threw is over: it must not hold the background work for ever
      throw e;
    } finally { deadline = outer; }
    return this.finished;
  }
}

/** Run a build generator to its end at once (no deadline is set, so `sliceDue()` stays false): the plain synchronous call of a sliced build. */
export function runToEnd<T>(gen: SliceBuild<T>): T {
  for (;;) {
    const r = gen.next();
    if (r.done) return r.value;
  }
}

/**
 * Await a sliced build from async code: about `budgetMs` of work per turn, then the turn is given back (a timer) so frames run in between.
 * Resolves with the build's result; a build that throws rejects.
 */
export async function runSliced<T>(gen: SliceBuild<T>, budgetMs = 5): Promise<T> {
  const job = new SliceJob(gen);
  while (!job.step(budgetMs)) await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return job.result as T;
}
