// Fusion Lab: the ONE feedback mechanism of the page. Every action tells the player at once, in plain words, what is happening
// ("Building..."), then what happened ("Built m931lab1 in 2.4 s. Checks fine.") or what went wrong. While an action waits its buttons
// show a busy state and cannot be clicked again. Pure logic, no page code: the page gives it a message line (a NoteSink).
//
// How other code uses it (parts 2 and 3: colours, favourites, bosses):
//   const h = notify.begin("variation", "Making the variation...", [makeButton]);   // null = the same action is already running: do nothing
//   if (!h) return;
//   try { ...await the work...; h.ok("Variation Sunset saved."); } catch (e) { h.fail("The variation was not made: " + reason); }
// or, shorter, notify.run(key, "Making the variation...", [makeButton], async () => work, { ok: (r) => "Saved.", fail: (e) => "Not made: " + e });
// A quick action with nothing to wait for: notify.say("ok", "Copied the colour.").

export type NoteKind = "working" | "ok" | "error" | "info";

/** where the words go: the page's message line */
export interface NoteSink { show(kind: NoteKind, text: string): void; }

/** the part of a button the busy state touches */
export interface BusyButton {
  disabled: boolean;
  classList: { add(name: string): void; remove(name: string): void };
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** one running action: finish it with ok() or fail() (the first call counts, later calls do nothing); update() changes the working words */
export interface ActionHandle {
  update(text: string): void;
  ok(text: string): void;
  fail(text: string): void;
  /** end the action with no words (the code already said them) */
  finish(): void;
}

/** the words of run(): what to say when the task is done, and when it threw */
export interface RunWords<T> {
  /** the words when the task returned; return null to say nothing more (the task said it itself) */
  ok: (result: T) => string | null;
  /** the words when the task threw (default: "Failed: " and the reason) */
  fail?: (error: unknown) => string;
  /** a result that is a failure in plain words (a helper reply with ok: false): the text, or null when it worked */
  problem?: (result: T) => string | null;
}

/** a caught value in words */
export function reasonOf(e: unknown): string { return e instanceof Error ? e.message : String(e); }

interface BusyState { was: boolean; count: number; }

export class FusionNotify {
  private readonly sink: NoteSink;
  private readonly running = new Set<string>();
  private readonly busy = new Map<BusyButton, BusyState>();
  /** the last words shown (for tests and for code that wants to repeat them) */
  last: { kind: NoteKind; text: string } = { kind: "info", text: "" };

  constructor(sink: NoteSink) { this.sink = sink; }

  /** words with nothing to wait for */
  say(kind: NoteKind, text: string): void {
    this.last = { kind, text };
    this.sink.show(kind, text);
  }

  /** is an action with this key running? */
  isRunning(key: string): boolean { return this.running.has(key); }

  private hold(buttons: readonly BusyButton[]): void {
    for (const b of buttons) {
      const s = this.busy.get(b);
      if (s) { s.count++; continue; }
      this.busy.set(b, { was: b.disabled, count: 1 });
      b.disabled = true;
      b.setAttribute("aria-busy", "true");
      b.classList.add("busy");
    }
  }

  private release(buttons: readonly BusyButton[]): void {
    for (const b of buttons) {
      const s = this.busy.get(b);
      if (!s) continue;
      s.count--;
      if (s.count > 0) continue;
      this.busy.delete(b);
      b.disabled = s.was;
      b.removeAttribute("aria-busy");
      b.classList.remove("busy");
    }
  }

  /** start an action: says the working words at once and holds the buttons busy; null when this key is already running.
   *  B104: a wait never looks frozen: once a second the working words get the seconds so far ("Saving variation 'Fire'... 7 s"); a newer message of another action is left alone. */
  begin(key: string, working: string, buttons: readonly BusyButton[] = []): ActionHandle | null {
    if (this.running.has(key)) return null;
    this.running.add(key);
    this.hold(buttons);
    this.say("working", working);
    let over = false, base = working, shown = working;
    const t0 = Date.now();
    const timer = setInterval(() => {
      if (this.last.kind !== "working" || this.last.text !== shown) return;
      shown = base + " " + Math.floor((Date.now() - t0) / 1000) + " s";
      this.say("working", shown);
    }, 1000);
    const handle: unknown = timer;                                              // node (the tests) gives an object with unref: a forgotten action must not keep the process alive
    if (typeof handle === "object" && handle !== null && "unref" in handle && typeof handle.unref === "function") handle.unref();
    const end = (kind: NoteKind, text: string | null): void => {
      if (over) return;
      over = true;
      clearInterval(timer);
      this.running.delete(key);
      this.release(buttons);
      if (text !== null) this.say(kind, text);
    };
    return {
      update: (text) => { if (!over) { base = text; shown = text; this.say("working", text); } },
      ok: (text) => { end("ok", text); },
      fail: (text) => { end("error", text); },
      finish: () => { end("info", null); },
    };
  }

  /** begin + await the task + say how it went; undefined when the action was already running or the task threw */
  async run<T>(key: string, working: string, buttons: readonly BusyButton[], task: () => Promise<T>, words: RunWords<T>): Promise<T | undefined> {
    const h = this.begin(key, working, buttons);
    if (!h) return undefined;
    try {
      const r = await task();
      const bad = words.problem ? words.problem(r) : null;
      if (bad !== null) { h.fail(bad); return r; }
      const t = words.ok(r);
      if (t === null) h.finish(); else h.ok(t);
      return r;
    } catch (e) {
      h.fail(words.fail ? words.fail(e) : "Failed: " + reasonOf(e));
      return undefined;
    }
  }
}
