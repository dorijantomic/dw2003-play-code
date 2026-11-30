// Fusion Lab: the LIBRARY, a slide-over list of the saved fusions: search, All / Bosses / Not bosses with counts, one line each
// (colour strip, name, boss badge) that opens on click to the recipe, the boss in words, Load, Edit boss and Delete with an inline "are you sure".
// Every button says at once what it does (the shared FusionNotify line) and is busy while it waits. The page gives it the data and the actions.
import type { FusionBossBalance, FusionBossDeleteReply, FusionColourReply, FusionFavoritesReply } from "./types/fusion-lab.js";
import { bossBadge, bossShort, libCounts, libEmptyWords, libFilter, topSwatches } from "./fusion-lab-library-logic.js";
import type { LibApiBody, LibFilter, LibItem } from "./fusion-lab-library-logic.js";
import { reasonOf } from "./fusion-lab-notify.js";
import type { FusionNotify } from "./fusion-lab-notify.js";

/** one saved fusion with what the helper knows about its boss */
export interface LibEntry extends LibItem {
  /** the boss's numbers (null: not a boss, or a boss written before the strength scaler) and its theme's name */
  balance: FusionBossBalance | null;
  stageName: string | null;
  themeName: string | null;
}

export interface LibraryDeps {
  /** the list container, the search box and the filter group of the drawer */
  list: HTMLElement;
  search: HTMLInputElement;
  filters: HTMLElement;
  api: <T>(path: string, body?: LibApiBody) => Promise<T>;
  notify: FusionNotify;
  /** put the saved fusion back on the body (resolves when it is loaded) */
  load: (model: string) => Promise<void>;
  /** the step 4 boss controls for this fusion are shown (called after load) */
  editBoss: () => void;
  /** read the lists again from the helper */
  refresh: () => Promise<void>;
  /** close the drawer */
  close: () => void;
}

const FILTERS: readonly { id: LibFilter; word: string }[] = [{ id: "all", word: "All" }, { id: "boss", word: "Bosses" }, { id: "plain", word: "Not bosses" }];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function button(text: string, cls: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  b.onclick = () => { onClick(b); };
  return b;
}

export class FusionLibrary {
  private readonly d: LibraryDeps;
  private entries: LibEntry[] = [];
  private filter: LibFilter = "all";
  private query = "";
  /** the entry that is open, and the one asking "are you sure" */
  private openModel: string | null = null;
  private confirm: string | null = null;
  /** the colour strips found so far (by model), the models the helper could not read, the strips on screen now */
  private readonly swatches = new Map<string, string[]>();
  private readonly noSwatch = new Set<string>();
  private readonly strips = new Map<string, HTMLElement>();
  private error: string | null = null;
  private reading = false;
  private isOpen = false;

  constructor(deps: LibraryDeps) {
    this.d = deps;
    deps.search.oninput = () => { this.query = deps.search.value; this.paint(); };
  }

  /** the drawer opened or closed: the colour strips are read while it is open */
  opened(on: boolean): void {
    this.isOpen = on;
    if (on) void this.readSwatches();
  }

  /** the saved fusions changed: draw again (the open entry stays open if it is still there) */
  setEntries(entries: LibEntry[]): void {
    this.entries = entries;
    if (this.openModel && !entries.some((e) => e.model === this.openModel)) this.openModel = null;
    if (this.confirm && !entries.some((e) => e.model === this.confirm)) this.confirm = null;
    for (const m of [...this.swatches.keys()]) if (!entries.some((e) => e.model === m)) this.swatches.delete(m);
    this.paint();
    if (this.isOpen) void this.readSwatches();
  }

  /** the helper could not give the list (or the boss list): said at the top of the list, in words */
  setError(text: string | null): void {
    this.error = text;
    this.paint();
  }

  /** open one entry (and nothing else) */
  show(model: string): void {
    this.openModel = model;
    this.confirm = null;
    this.paint();
  }

  private paintFilters(): void {
    const n = libCounts(this.entries);
    this.d.filters.textContent = "";
    for (const f of FILTERS) {
      const b = button(f.word + " (" + n[f.id] + ")", "", () => { this.filter = f.id; this.paint(); });
      b.setAttribute("aria-pressed", String(this.filter === f.id));
      this.d.filters.appendChild(b);
    }
  }

  private paint(): void {
    this.paintFilters();
    const shown = libFilter(this.entries, this.filter, this.query);
    const keepFocus = document.activeElement instanceof HTMLElement ? document.activeElement.dataset["libFocus"] : undefined;
    this.d.list.textContent = "";
    this.strips.clear();
    if (this.error) this.d.list.appendChild(el("div", "note err", this.error));
    if (!shown.length) { this.d.list.appendChild(el("div", "small", libEmptyWords(this.entries.length, this.filter, this.query))); return; }
    for (const e of shown) this.d.list.appendChild(this.entry(e));
    if (keepFocus) this.d.list.querySelector<HTMLElement>("[data-lib-focus=\"" + keepFocus + "\"]")?.focus();
  }

  private strip(model: string): HTMLElement {
    const sw = el("span", "sw");
    const colours = this.swatches.get(model);
    for (let i = 0; i < 4; i++) {
      const c = el("i");
      const col = colours ? colours[i] : undefined;
      if (col) c.style.background = col;
      sw.appendChild(c);
    }
    if (!colours) sw.classList.add("pending");
    this.strips.set(model, sw);
    return sw;
  }

  private entry(e: LibEntry): HTMLElement {
    const open = this.openModel === e.model;
    const box = el("div", "entry" + (open ? " open" : ""));
    const line = button("", "line", () => { this.openModel = open ? null : e.model; this.confirm = null; this.paint(); });
    line.setAttribute("aria-expanded", String(open));
    line.dataset["libFocus"] = "line:" + e.model;
    line.append(this.strip(e.model), el("b", undefined, e.name));
    if (e.isBoss) {
      const badge = bossBadge(e.balance, e.stageName);
      const b = el("span", "badge boss", badge.label ? "Boss: " + badge.label : "Boss");
      b.title = (badge.stage ? "A boss of " + badge.stage : "A boss") + (badge.label ? "" : ". Its strength numbers come when you press Update boss in Step 4.");
      line.appendChild(b);
      if (badge.stage) line.appendChild(el("span", "small stagetxt", badge.stage));
    }
    box.appendChild(line);
    if (open) box.appendChild(this.more(e));
    return box;
  }

  private more(e: LibEntry): HTMLElement {
    const more = el("div", "more");
    more.appendChild(el("div", "small", e.recipeText + ". " + e.model + ", saved " + e.saved + "."));
    if (e.isBoss) {
      const theme = e.themeName ? ", theme " + e.themeName : "";
      more.appendChild(el("div", "small", "Boss of " + (e.stageName ?? "a stage") + theme + (e.balance ? ": " + bossShort(e.balance) + "." : ". Its strength numbers come when you press Update boss in Step 4.")));
    }
    const row = el("div", "row");
    const load = button("Load", "btn main", (b) => { void this.load(e, b, false); });
    load.dataset["libFocus"] = "load:" + e.model;
    row.append(load, button(e.isBoss ? "Edit boss" : "Make boss", "btn", (b) => { void this.load(e, b, true); }));
    if (this.confirm === e.model) {
      row.appendChild(el("span", "small err", e.isBoss ? "Delete this fusion? It is a boss." : "Delete it for good?"));
      if (e.isBoss) {
        row.appendChild(button("Delete and remove boss", "btn danger", (b) => { void this.remove(e, b, true); }));
        row.appendChild(button("Delete, keep boss", "btn danger", (b) => { void this.remove(e, b, false); }));
      } else row.appendChild(button("Yes, delete", "btn danger", (b) => { void this.remove(e, b, false); }));
      row.appendChild(button("No", "mini", () => { this.confirm = null; this.paint(); }));
    } else {
      const del = button("Delete", "btn danger", () => { this.confirm = e.model; this.paint(); });
      del.dataset["libFocus"] = "del:" + e.model;
      row.appendChild(del);
    }
    more.appendChild(row);
    return more;
  }

  /** Load (or Edit boss: load, then show the boss controls of Step 4) */
  private async load(e: LibEntry, b: HTMLButtonElement, boss: boolean): Promise<void> {
    const h = this.d.notify.begin("load:" + e.model, (boss ? "Opening '" : "Loading '") + e.name + "'...", [b]);
    if (!h) return;
    try {
      await this.d.load(e.model);
      if (boss) { this.d.editBoss(); h.ok("'" + e.name + "' is open. Its boss controls are in Step 4."); } else h.ok("Loaded '" + e.name + "' (" + e.model + "). Rebuild makes it again under the same id.");
      this.d.close();
    } catch (err) { h.fail("Could not load '" + e.name + "': " + reasonOf(err)); }
  }

  /** Delete (after the inline question); with removeBoss the boss of the fusion goes first */
  private async remove(e: LibEntry, b: HTMLButtonElement, removeBoss: boolean): Promise<void> {
    const h = this.d.notify.begin("delete:" + e.model, "Deleting '" + e.name + "'...", [b]);
    if (!h) return;
    try {
      if (removeBoss) {
        const r = await this.d.api<FusionBossDeleteReply>("/api/boss/delete", { model: e.model });
        if (r.ok !== true) { h.fail("Not deleted: the boss could not be removed (" + (r.error ?? "the helper gave no reason") + ")."); return; }
      }
      const d = await this.d.api<FusionFavoritesReply>("/api/favorites/delete", { model: e.model });
      if (d.ok === false) { h.fail("Not deleted: " + (d.error ?? "the helper said no") + "."); return; }
      this.confirm = null;
      await this.d.refresh();
      h.ok("Deleted '" + e.name + "' from the Library" + (e.isBoss ? (removeBoss ? " and removed its boss." : ". Its boss stays in the game.") : "."));
    } catch (err) { h.fail("Not deleted: the helper did not answer (" + reasonOf(err) + ")."); }
  }

  /** read the colours of each fusion one at a time while the drawer is open; a line that cannot be read keeps its grey strip */
  private async readSwatches(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      for (;;) {
        if (!this.isOpen) return;
        const next = this.entries.find((e) => !this.swatches.has(e.model) && !this.noSwatch.has(e.model));
        if (!next) return;
        try {
          const r = await this.d.api<FusionColourReply>("/api/colour?model=" + encodeURIComponent(next.model));
          const cols = r.pieces ? topSwatches(r, 4) : [];
          if (cols.length) this.swatches.set(next.model, cols); else this.noSwatch.add(next.model);
          const sw = this.strips.get(next.model);
          if (sw && cols.length) { sw.classList.remove("pending"); [...sw.children].forEach((c, i) => { if (c instanceof HTMLElement) c.style.background = cols[i] ?? "transparent"; }); }
        } catch { this.noSwatch.add(next.model); }
      }
    } finally { this.reading = false; }
  }
}
