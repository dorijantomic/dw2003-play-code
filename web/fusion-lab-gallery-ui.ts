// Fusion Lab: the parts gallery window. Pick a part by seeing it: every matching part of every usable Digimon as a card with a picture of just that part,
// the Digimon's name and a fit hint (best fit first). Pictures are drawn on the graphics card one at a time as the cards scroll into view and kept by the helper
// (private folder), so the second open is instant. Click a card = use that part; "Pick by Digimon name" is the old search.
import { countByKind, shownCards, thumbPath } from "./fusion-lab-gallery.js";
import type { BasePart, GalleryCard, GalleryReply, KindChip, PartGeom, SortMode } from "./fusion-lab-gallery.js";
import { PartRenderer } from "./fusion-lab-gallery-render.js";
import { BodyChips } from "./fusion-lab-bodychips.js";
import type { BodyIndex } from "./fusion-lab-bodygroups.js";

export interface GalleryDeps {
  /** the helper's address, e.g. http://localhost:8791 */
  api: string;
  getJson: <T>(path: string) => Promise<T>;
  nameOf: (id: string) => string;
}
/** what to show: the kind chips offered (an empty list = no chips), the torso Digimon the parts are compared with, the side being filled */
export interface GalleryRequest {
  title: string;
  kind: string;
  chipSet: readonly KindChip[];
  base: string;
  side: "left" | "right" | null;
  /** swap window: the torso bones to be replaced (kind "bones") */
  bones: number[];
}
/** a pick also carries the base's own sets of bones of the card's kind (the helper sends them with every part kind that is no limb) */
export type GalleryResult = { action: "pick"; card: GalleryCard; baseParts: BasePart[] } | { action: "byName" } | { action: "close" };

const THUMB = 160;
const BIG = 480;

function need<T extends HTMLElement>(id: string, kind: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof kind)) throw new Error("fusion-lab.html has no " + kind.name + " with id " + id);
  return e;
}
function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }
function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

interface Slot { card: GalleryCard; button: HTMLButtonElement; pic: HTMLDivElement; seen: boolean; done: boolean; }

export class FusionGallery {
  private readonly dlg = need("gallery", HTMLDialogElement);
  private readonly title = need("galTitle", HTMLHeadingElement);
  private readonly closeBtn = need("galClose", HTMLButtonElement);
  private readonly chips = need("galChips", HTMLDivElement);
  private readonly search = need("galSearch", HTMLInputElement);
  private readonly sort = need("galSort", HTMLSelectElement);
  private readonly byName = need("galByName", HTMLButtonElement);
  private readonly bodyHost = need("galBody", HTMLDivElement);
  private readonly body = new BodyChips(this.bodyHost, () => { this.paint(); });
  private readonly note = need("galNote", HTMLDivElement);
  private readonly grid = need("galGrid", HTMLDivElement);
  private readonly prevPic = need("galPrevPic", HTMLDivElement);
  private readonly prevName = need("galPrevName", HTMLElement);
  private readonly prevHint = need("galPrevHint", HTMLDivElement);
  private readonly deps: GalleryDeps;
  private renderer: PartRenderer | null = null;
  private rendererError: string | null = null;
  private req: GalleryRequest | null = null;
  private kind = "";
  private readonly lists = new Map<string, GalleryCard[]>();
  private readonly baseParts = new Map<string, BasePart[]>();
  private slots: Slot[] = [];
  private queue: Slot[] = [];
  private pumping = false;
  private generation = 0;
  private watch: IntersectionObserver | null = null;
  private done: ((r: GalleryResult) => void) | null = null;
  private readonly sheets = new Map<string, Promise<HTMLImageElement>>();
  private readonly geoms = new Map<string, Promise<PartGeom>>();
  private readonly bigs = new Map<string, string>();
  private previewToken = 0;
  private opened = 0;

  constructor(deps: GalleryDeps) {
    this.deps = deps;
    this.closeBtn.onclick = () => { this.dlg.close(); };
    this.dlg.addEventListener("close", () => { if (!this.dlg.open) this.finish({ action: "close" }); });
    this.byName.onclick = () => { this.finish({ action: "byName" }); this.dlg.close(); };
    this.search.oninput = () => { this.paint(); };
    this.sort.onchange = () => { this.paint(); };
  }

  /** which body kind each Digimon is (the helper's /api/bodyfacts); without it the kind buttons stay hidden */
  setBodyIndex(index: BodyIndex): void { this.body.setIndex(index); this.bodyHost.hidden = index.size === 0; }

  private finish(r: GalleryResult): void { const d = this.done; this.done = null; if (d) d(r); }

  private sortMode(): SortMode { return this.sort.value === "name" ? "name" : "fit"; }

  /** open on a kind; resolves with the card clicked, "byName" (the old search was asked for) or "close" */
  open(req: GalleryRequest): Promise<GalleryResult> {
    this.finish({ action: "close" });
    this.req = req; this.kind = req.kind; this.lists.clear(); this.baseParts.clear(); this.opened = performance.now();
    this.title.textContent = req.title;
    this.search.value = "";
    this.body.reset();
    this.chips.hidden = req.chipSet.length === 0;
    this.byName.hidden = req.bones.length > 0;          // the swap window has no Digimon search behind it
    this.buildChips();
    const result = new Promise<GalleryResult>((resolve) => { this.done = resolve; });
    if (!this.dlg.open) this.dlg.showModal();
    this.search.focus();
    void this.load(req.kind);
    return result;
  }

  private buildChips(): void {
    this.chips.textContent = "";
    if (!this.req || this.req.chipSet.length === 0) return;
    for (const k of this.req.chipSet) {
      const b = make("button", undefined, k.label); b.type = "button"; b.dataset["kind"] = k.id;
      b.setAttribute("aria-pressed", String(k.id === this.kind));
      b.onclick = () => { this.kind = k.id; this.markChips(); void this.load(k.id); };
      this.chips.appendChild(b);
    }
  }

  private markChips(): void {
    for (const b of Array.from(this.chips.querySelectorAll("button"))) {
      const id = b.dataset["kind"] ?? "";
      b.setAttribute("aria-pressed", String(id === this.kind));
      const n = this.lists.get(id);
      const base = this.req?.chipSet.find((k) => k.id === id)?.label ?? id;
      b.textContent = n ? base + " " + n.length : base;
    }
  }

  private async load(kind: string): Promise<void> {
    const req = this.req;
    if (!req) return;
    const token = ++this.generation;
    if (!this.lists.has(kind)) {
      this.note.textContent = "Reading the parts of every Digimon...";
      this.grid.textContent = "";
      const t0 = performance.now();
      let q = "/api/gallery?kind=" + encodeURIComponent(kind) + "&base=" + encodeURIComponent(req.base);
      if (kind === "bones") q += "&bones=" + req.bones.join(",");
      else if (req.side) q += "&side=" + req.side;
      try {
        const d = await this.deps.getJson<GalleryReply>(q);
        if (token !== this.generation) return;
        if (d.error || !d.ok) { this.note.textContent = "The gallery could not be made: " + (d.error ?? d.why ?? "unknown reason") + "."; return; }
        this.lists.set(kind, d.cards);
        this.baseParts.set(kind, d.base_parts ?? []);
        this.dlg.dataset["listMs"] = String(Math.round(performance.now() - t0));
      } catch (e) { if (token === this.generation) this.note.textContent = "The gallery could not be made: " + errText(e); return; }
    }
    this.markChips();
    this.paint();
  }

  /** the cards of the kind now shown, after the search and the order */
  private paint(): void {
    const list = this.lists.get(this.kind);
    if (!list) return;
    this.watch?.disconnect();
    this.grid.textContent = ""; this.slots = []; this.queue = [];
    const named = shownCards(list, this.search.value, this.sortMode(), this.deps.nameOf);
    this.body.count(named.map((c) => c.model));
    const cards = named.filter((c) => this.body.accepts(c.model));
    const counts = countByKind(list);
    const typed = this.search.value.trim();
    const narrowed = typed !== "" || this.body.value !== "all";
    this.note.textContent = cards.length
      ? (narrowed ? cards.length + " of " + (counts[this.kind] ?? list.length) : String(cards.length)) + " parts. Click one to use it."
      : (typed ? "No part matches \"" + typed + "\"." : narrowed ? "No part of this kind of Digimon." : "No Digimon has a part of this kind.");
    this.watch = new IntersectionObserver((entries) => {
      for (const e of entries) {
        const slot = this.slots.find((s) => s.button === e.target);
        if (!slot) continue;
        slot.seen = e.isIntersecting;
        if (e.isIntersecting && !slot.done && !this.queue.includes(slot)) { this.queue.push(slot); void this.pump(); }
      }
    }, { root: this.grid, rootMargin: "200px" });
    for (const c of cards) {
      const button = make("button", "galcard" + (c.fit < 0.4 || !c.trusted ? " weak" : ""));
      button.type = "button";
      const pic = make("div", "pic", "...");
      const hint = make("div", "hint", c.hint); button.title = c.hint;
      button.append(pic, make("b", undefined, this.deps.nameOf(c.model) + (c.side && this.kind !== "bones" ? " (" + c.side + ")" : "")), hint);
      button.onclick = () => { this.finish({ action: "pick", card: c, baseParts: this.baseParts.get(c.kind) ?? [] }); this.dlg.close(); };
      const show = (): void => { void this.preview(c); };
      button.onmouseenter = show; button.onfocus = show;
      this.grid.appendChild(button);
      const slot: Slot = { card: c, button, pic, seen: false, done: false };
      this.slots.push(slot);
      this.watch.observe(button);
    }
    this.grid.scrollTop = 0;
  }

  private picture(slot: Slot, src: string): void {
    slot.pic.textContent = "";
    const img = make("img"); img.alt = ""; img.src = src; img.width = THUMB; img.height = THUMB;
    slot.pic.appendChild(img);
    slot.done = true;
  }

  private sheetOf(model: string): Promise<HTMLImageElement> {
    let p = this.sheets.get(model);
    if (!p) {
      p = new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image(); img.crossOrigin = "anonymous";            // the sheet comes from the helper (another port): its CORS answer lets the card read it
        img.onload = () => { resolve(img); };
        img.onerror = () => { reject(new Error("The sheet of " + this.deps.nameOf(model) + " could not be read.")); };
        img.src = this.deps.api + "/api/sheet?model=" + encodeURIComponent(model);
      });
      this.sheets.set(model, p);
    }
    return p;
  }

  private geomOf(c: GalleryCard): Promise<PartGeom> {
    let p = this.geoms.get(c.key);
    if (!p) {
      p = this.deps.getJson<PartGeom>("/api/partgeom?model=" + encodeURIComponent(c.model) + "&bones=" + c.bones.join(",")).then((g) => {
        if (g.error) throw new Error(g.error);
        return g;
      });
      this.geoms.set(c.key, p);
      p.catch(() => { this.geoms.delete(c.key); });
    }
    return p;
  }

  private ensureRenderer(): PartRenderer | null {
    if (this.renderer) return this.renderer;
    if (this.rendererError) return null;
    try { this.renderer = new PartRenderer(); this.dlg.dataset["gpu"] = this.renderer.gpuName(); }
    catch (e) { this.rendererError = errText(e); this.note.textContent = this.rendererError; }
    return this.renderer;
  }

  /** one picture at a time, in the order the cards came into view; a card that scrolled away before its turn is left for later */
  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    const token = this.generation;
    try {
      while (this.queue.length && token === this.generation) {
        const slot = this.queue.shift();
        if (!slot || slot.done || !slot.seen) continue;
        const c = slot.card;
        if (c.cached) { this.picture(slot, this.deps.api + thumbPath(c.key)); this.count("fromDisk"); continue; }
        const r = this.ensureRenderer();
        if (!r) { slot.pic.textContent = "no picture"; slot.done = true; continue; }
        try {
          const [geom, sheet] = await Promise.all([this.geomOf(c), this.sheetOf(c.model)]);
          if (token !== this.generation) break;
          const png = r.draw(geom, sheet, THUMB);
          if (!png) { slot.pic.textContent = "empty"; slot.done = true; continue; }
          this.picture(slot, png); this.count("drawn");
          if (this.dlg.dataset["firstDrawMs"] === undefined) this.dlg.dataset["firstDrawMs"] = String(Math.round(performance.now() - this.opened));
          void fetch(this.deps.api + "/api/partthumb", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: c.key, png }) }).catch(() => { /* the picture is just drawn again next time */ });
        } catch (e) { slot.pic.textContent = "no picture"; slot.done = true; this.note.title = errText(e); }
        await new Promise<void>((resolve) => { requestAnimationFrame(() => { resolve(); }); });       // let the page breathe between two pictures
      }
    } finally { this.pumping = false; }
    if (this.queue.length) void this.pump();
  }

  private count(what: "drawn" | "fromDisk"): void { this.dlg.dataset[what] = String(Number(this.dlg.dataset[what] ?? "0") + 1); }

  /** the part larger, drawn on demand (kept in memory only) */
  private async preview(c: GalleryCard): Promise<void> {
    const token = ++this.previewToken;
    this.prevName.textContent = this.deps.nameOf(c.model); this.prevHint.textContent = c.hint;
    const have = this.bigs.get(c.key);
    const show = (src: string): void => { this.prevPic.textContent = ""; const img = make("img"); img.alt = ""; img.src = src; this.prevPic.appendChild(img); };
    if (have) { show(have); return; }
    const r = this.ensureRenderer();
    if (!r) return;
    try {
      const [geom, sheet] = await Promise.all([this.geomOf(c), this.sheetOf(c.model)]);
      if (token !== this.previewToken) return;
      const png = r.draw(geom, sheet, BIG);
      if (png) { this.bigs.set(c.key, png); show(png); }
    } catch (e) { this.prevPic.textContent = "no picture"; }
  }
}
