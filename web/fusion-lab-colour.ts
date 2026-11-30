// Fusion Lab: colours. For a built fusion (or the torso Digimon on its own) the helper finds the colour families of every piece
// (a hue with all its shades, the greys, the near-blacks). The user picks a new colour for a family; the helper makes a colour VARIATION:
// a copy of the model whose shades follow the new colour, shading kept. The model's own texture is never changed.
// The helper keeps the variations (~/dw3-fusion/variations, private) and installs each one as the model folder "<model>_<name>".
import type {
  FusionColourGroup, FusionColourLiveReply, FusionColourPiece, FusionColourReply, FusionColourUnit, FusionSkeleton, FusionVariation, FusionVariationBody, FusionVariationListReply, FusionVariationReply,
} from "./types/fusion-lab.js";
import { PIECES } from "./fusion-lab-pieces.js";
import { LiveColour, matchGroup } from "./fusion-lab-recolour.js";
import { CONTRAST_MIN } from "./fusion-lab-palette.js";
import { PALETTE_ROLES, ROLE_WORD, applyRoles, assignRoles, linkedFamilies, recolourRole, roleColoursOf, roleLabel, suggestWhole } from "./fusion-lab-palette-whole.js";
import type { PaletteRole, RoleColours, RoleOf } from "./fusion-lab-palette-whole.js";
import { planUnitPaints } from "./fusion-lab-palette-units.js";
import type { PaletteUnit } from "./fusion-lab-palette-units.js";
import { FamilyNamer, cardName, colourWord, faceTexels, familyName } from "./fusion-lab-colour-names.js";
import type { BoneFace, FamilyMeasure, Neighbour, Vec3 } from "./fusion-lab-colour-names.js";
import { reasonOf } from "./fusion-lab-notify.js";
import type { ActionHandle, FusionNotify, NoteKind } from "./fusion-lab-notify.js";
import { paletteIdOf } from "./fusion-lab-theme.js";
import type { Palette, PaletteGroup, PaletteTouch, Suggestions, UnitPaint } from "./fusion-lab-palette.js";
import { applyCarry, carryColours, hexCode, parseHex } from "./fusion-lab-copy.js";
import type { ColourChange, Rgb } from "./fusion-lab-copy.js";
import { shownColour, texelOf } from "./fusion-lab-pick.js";
import { flatSelections, groupUnits, onlyUnit, pieceOfId, sameSelection, selectionPath, stepSelection, unitKeys, widen } from "./fusion-lab-units.js";
import type { Selection, UnitGroup } from "./fusion-lab-units.js";
import { buildColourIo } from "./fusion-lab-colour-io.js";
import { WHOLE_PIECE } from "./fusion-lab-colour-text.js";
import type { FusionColourIoHost, KnownFamily, MatchedColour } from "./types/fusion-lab-colour-text.js";

/** what the 3D window (model-viewer.html) offers the Lab: the model object it shows, and a swap of its sheet pixels (and, once, its face UVs) */
export interface ViewerHandle {
  model: object | null;
  ready: boolean;
  setSheet(uvs: Record<string, number[][]> | null, rgba: Uint8ClampedArray, w: number, h: number): boolean;
  /** dropper: the next click on the model calls back with the sheet position (fractions, v 0 = top) under the mouse and the RGBA the viewer draws there (null = could not read), or null (nothing there / cancelled); null clears a waiting dropper */
  pick(done: ((hit: { u: number; v: number; colour: number[] | null } | null) => void) | null): void;
}

/** the answer of FusionColour.keepForBoss */
export type KeepForBoss = { kind: "none" } | { kind: "kept"; id: string; name: string } | { kind: "failed"; error: string };

export interface FusionColourDeps {
  root: HTMLElement;
  /** POST or GET a helper path */
  api: <T>(path: string, body?: FusionVariationBody) => Promise<T>;
  /** the model the colours belong to: the last build, else the torso Digimon; null = nothing to colour yet */
  model: () => string | null;
  /** put a model in the 3D window */
  show: (model: string | null) => void;
  /** the model in the 3D window now */
  shown: () => string | null;
  /** the handle of the 3D window (null while it loads) */
  viewer: () => ViewerHandle | null;
  /** the page's words for a swap by bones ("piece-5") or a bone set added with "Add here" ("add-12-3"), or null when it has none */
  swapLabel: (pieceId: string) => string | null;
  /** the boss theme of the fusion ("fire", "ice", ...), or null when it has none: "Suggest theme colours" shows the palette that fits it */
  theme: () => string | null;
  /** a colour family was changed or put back (the page's live counts follow) */
  changed?: () => void;
  /** THE feedback of the page: every button of the colours says at once what it does, what happened or what went wrong */
  notify: FusionNotify;
  /** the piece's words and the Digimon it comes from ("Head", "Tuskmon"), or null when the page does not know the piece */
  cardInfo?: (pieceId: string) => { label: string; donor: string | null } | null;
  /** which piece owns each bone of a model (a bone that is not in the map belongs to the torso) */
  boneOwners?: (model: string) => Promise<Map<number, string>>;
}

const LABELS: Record<string, string> = { torso: "Torso" };
for (const p of PIECES) LABELS[p.id] = p.label;
const ORDER: readonly string[] = ["torso", ...PIECES.map((p) => p.id)];

export function hex(c: readonly number[]): string {
  return "#" + c.map((x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0")).join("");
}

export function rgbOf(h: string): [number, number, number] {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(h);
  if (!m) return [0, 0, 0];
  return [parseInt(m[1] ?? "0", 16), parseInt(m[2] ?? "0", 16), parseInt(m[3] ?? "0", 16)];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

interface Pick {
  /** the piece the family is measured in (what a saved change names) */
  piece: string;
  group: FusionColourGroup;
  input: HTMLInputElement;
  code: HTMLInputElement;
  role: HTMLElement;
  /** the row, its name line and its little "what happened" line */
  fam: HTMLElement;
  nameEl: HTMLElement;
  note: HTMLElement;
  /** the card that lists the family (the piece's own, or the piece it mostly sits on) */
  card: string;
  roleOf: RoleOf | null;
  where: string | null;
  name: string;
  /** a family of one paint UNIT (a bone of the piece or an island of its mesh): the unit's words ("Hand"); null = a family of a whole piece */
  part: string | null;
}

interface Card { pid: string; acc: HTMLElement; head: HTMLButtonElement; title: HTMLElement; count: HTMLElement; sw: HTMLElement; body: HTMLElement; }

/** one colour box of the palette on show (Main / Second / Accent) */
interface RoleCtl { box: HTMLElement; sw: HTMLInputElement; code: HTMLInputElement; label: HTMLElement; count: HTMLElement; note: HTMLElement; }
/** what the dropper fills: a family or a palette colour */
interface DropTarget { name: string; apply: (c: Rgb) => string; note: HTMLElement; }

const KEY_CARD = "fusionlab.colcard";
const KEY_TAB = "fusionlab.paltab";
const STORE_PREFIX = "fusionlab.fold.";

function stored(key: string): string | null {
  try { return window.localStorage ? window.localStorage.getItem(key) : null; } catch { return null; }
}
function keep(key: string, value: string): void {
  try { if (window.localStorage) window.localStorage.setItem(key, value); } catch { /* storage blocked: just not remembered */ }
}

/** a fold (details) that remembers open or closed in localStorage, the same keys the page's other folds use */
function fold(id: string, title: string, open: boolean): { box: HTMLDetailsElement; inner: HTMLElement; badge: HTMLElement } {
  const box = el("details", "fold"); box.id = id;
  const sum = el("summary", undefined, title + " ");
  const badge = el("span", "badge zero"); sum.appendChild(badge);
  const inner = el("div", "inner");
  box.append(sum, inner);
  const v = stored(STORE_PREFIX + id);
  box.open = v === null ? open : v === "0";
  box.addEventListener("toggle", () => { keep(STORE_PREFIX + id, box.open ? "0" : "1"); });
  return { box, inner, badge };
}

/** the colour copied from a swatch: shared by every swatch of the page */
let clipboard: Rgb | null = null;

export class FusionColour {
  private readonly d: FusionColourDeps;
  private readonly status = el("div", "small");
  private readonly nameIn = el("input", "field grow");
  private readonly applyBtn = el("button", "btn main", "Make this variation");
  private readonly varsBox = el("div", "vars");
  private readonly varBadge: HTMLElement;
  private readonly palBadge: HTMLElement;
  private readonly tabSuggest = el("button", undefined, "Suggested");
  private readonly tabWhole = el("button", undefined, "Whole Digimon");
  private palTab: "suggest" | "whole" = stored(KEY_TAB) === "whole" ? "whole" : "suggest";
  private picks: Pick[] = [];
  private readonly cards = new Map<string, Card>();
  private readonly piecesBox = el("div", "accs");
  private openCardId: string | null = stored(KEY_CARD);
  private readonly dropNote = el("div", "note");
  /** suggested palettes of the colour families found, and the one on show now (-1 = none: the pickers hold the user's own colours) */
  private sug: Suggestions | null = null;
  private sel = -1;
  private readonly sugList = el("div", "palstrip");
  private readonly sugNote = el("div", "small");
  private readonly sugKeep = el("button", "btn main", "Keep");
  private readonly sugTheme = el("button", "btn", "Suggest theme colours");
  private readonly sugOrig = el("button", "mini", "Show the original");
  private shownCards: { el: HTMLElement; idx: number; dots: Record<PaletteRole, HTMLElement> }[] = [];
  /** the families as the palette maths sees them (same order as `picks`) and their roles */
  private whole: { groups: PaletteGroup[]; roles: RoleOf[] } | null = null;
  /** the palette on show as colour boxes: the colour of each palette colour now, and the families the user changed by hand (they no longer follow it) */
  private link: { cols: Record<PaletteRole, Rgb>; detached: Set<number>; turns: boolean } | null = null;
  /** the touching colours of the families found (the palettes keep their contrast) */
  private sugTouches: PaletteTouch[] = [];
  /** each colour piece's share of the model's surface (the copy check of the palettes weighs what the eye sees by it) */
  private surface: Readonly<Record<string, number>> | null = null;
  private readonly roleBox = el("div", "rolebox");
  private readonly roleCtl = new Map<PaletteRole, RoleCtl>();
  private model: string | null = null;
  private variations: FusionVariation[] = [];
  /** LIVE colour: the helper's sheet data of `model` (fetched once), the sheet as built in the page, and the viewer model it was written into */
  private liveData: { model: string; data: FusionColourLiveReply; sheet: LiveColour } | null = null;
  private liveIn: object | null = null;
  private liveFetch: Promise<string | null> | null = null;
  private frame = 0;
  /** the player just changed a colour while a saved variation may be on show: show the model itself so the colour can be seen */
  private backToOriginal = false;
  /** colour changes waiting for the next load (after "copy to the other side" rebuilds): put on the new families by their mean */
  private carry: ColourChange[] | null = null;
  /** words (and the busy action) to finish when the 3D view shows what was asked */
  private pending: { ok: string; h: ActionHandle | null; timer: number } | null = null;
  /** the dropper waiting for a click on the model */
  private dropper: { h: ActionHandle; pick: DropTarget } | null = null;
  private measured = 0;
  /** "piece|family id" -> the families it touches on the sheet (from the last load), the contrast the Eyes and Claws rules look at */
  private touching = new Map<string, Neighbour[]>();
  /** the paint units (a bone of a piece that has mesh, or a horn / spike / claw island), the piece-by-piece list of them, the families of the units on show or touched, and the selection */
  private units: FusionColourUnit[] = [];
  private unitGroups: UnitGroup[] = [];
  private unitPicks: Pick[] = [];
  /** the unit families the user set by hand (a palette colour box that changes keeps them as they are) */
  private readonly unitByHand = new Set<Pick>();
  private readonly unitRows = new Map<string, HTMLElement>();
  private selection: Selection | null = null;
  private readonly partsBox = el("div", "parts");
  private readonly treeBox = el("div", "unittree");
  private readonly selBox = el("div", "selbox");

  constructor(deps: FusionColourDeps) {
    this.d = deps;
    const head = el("div", "panel-head");
    const h = el("h2", undefined, "Colours");
    h.id = "colh";
    const find = el("button", "btn", "Find colours");
    find.type = "button";
    find.title = "Read the colour families of the model again";
    find.onclick = () => { void this.load(true, find); };
    head.append(h, find);
    const pal = fold("colPalFold", "Palettes", true);
    this.palBadge = pal.badge;
    this.initPalettes(pal.inner);
    const parts = el("div", "sec");
    this.partsBox.append(this.treeBox, this.selBox);
    parts.append(el("h3", undefined, "Parts"), this.partsBox);
    const pieces = el("div", "sec");
    pieces.append(el("h3", undefined, "Pieces"), this.piecesBox);
    this.nameIn.type = "text"; this.nameIn.placeholder = "Variation name"; this.nameIn.maxLength = 40; this.nameIn.setAttribute("aria-label", "Variation name");
    this.applyBtn.type = "button"; this.applyBtn.disabled = true;
    this.applyBtn.onclick = () => { void this.apply(this.nameIn.value.trim() || "colours", []); };
    const vars = fold("colVarFold", "Variations", false);
    this.varBadge = vars.badge;
    const row = el("div", "row");
    row.append(this.nameIn, this.applyBtn);
    vars.inner.append(row, this.varsBox);
    this.dropNote.hidden = true;
    this.d.root.append(head, buildColourIo(this.ioHost(), this.notify), pal.box, parts, pieces, this.dropNote, vars.box, this.status);
    this.paintSuggest();
  }

  private get notify(): FusionNotify { return this.d.notify; }

  // ---- palettes

  private initPalettes(box: HTMLElement): void {
    const seg = el("div", "seg");
    seg.setAttribute("role", "group");
    for (const [btn, t] of [[this.tabSuggest, "suggest"], [this.tabWhole, "whole"]] as const) {
      btn.type = "button";
      btn.onclick = () => { this.palTab = t; keep(KEY_TAB, t); this.paintSuggest(); };
    }
    seg.append(this.tabSuggest, this.tabWhole);
    this.sugKeep.type = "button"; this.sugTheme.type = "button"; this.sugOrig.type = "button";
    this.sugKeep.onclick = () => { const pal = this.current(); if (pal) void this.apply(this.nameIn.value.trim() || pal.name.toLowerCase(), [this.sugKeep]); };
    this.sugKeep.title = "Save the palette on show as a variation (the same as Make variation)";
    this.sugTheme.title = "Show the palette that fits this boss's theme (pick the theme on the saved fusion's card)";
    this.sugTheme.onclick = () => { this.suggestTheme(true); };
    this.sugOrig.title = "Put every colour back and show the model with its own colours";
    this.sugOrig.onclick = () => { this.showOriginal(this.sugOrig); };
    this.sugList.setAttribute("role", "listbox");
    this.sugList.setAttribute("aria-label", "Palettes: arrow keys switch, the 3D view follows");
    this.sugList.addEventListener("keydown", (e) => {
      const k = e.key;
      if (k === "ArrowRight" || k === "ArrowDown") { e.preventDefault(); this.step(1); }
      else if (k === "ArrowLeft" || k === "ArrowUp") { e.preventDefault(); this.step(-1); }
      else if (k === "Home") { e.preventDefault(); const f = this.shownCards[0]; if (f) this.choose(f.idx); }
      else if (k === "End") { e.preventDefault(); const f = this.shownCards[this.shownCards.length - 1]; if (f) this.choose(f.idx); }
    });
    const acts = el("div", "row");
    acts.append(this.sugKeep, this.sugTheme, this.sugOrig);
    this.initRoleBoxes();
    box.append(seg, this.sugList, this.sugNote, this.roleBox, acts);
  }

  /** the colour boxes of the palette on show: one per palette colour, each changes every family that uses it */
  private initRoleBoxes(): void {
    this.roleBox.hidden = true;
    this.roleBox.setAttribute("role", "group");
    this.roleBox.setAttribute("aria-label", "Colours of the palette on show: change one and every colour family that uses it changes");
    const head = el("div", "small", "Colours of this palette. Change one and every colour family that uses it changes, on every piece.");
    this.roleBox.appendChild(head);
    for (const role of PALETTE_ROLES) {
      const box = el("div", "rolecard");
      const sw = el("input"); sw.type = "color";
      const label = el("b", "rolename", ROLE_WORD[role]);
      const count = el("span", "small");
      const code = el("input", "hexcode"); code.type = "text"; code.maxLength = 7; code.spellcheck = false;
      const note = el("span", "small famnote"); note.setAttribute("aria-live", "polite");
      const drop = el("button", "mini", "Dropper"); drop.type = "button"; drop.title = "Then click on the 3D model: this palette colour takes the colour under the mouse";
      const text = el("span", "rolebody");
      const acts = el("span", "famacts");
      acts.append(code, drop, note);
      text.append(label, count, acts);
      box.append(sw, text);
      const ctl: RoleCtl = { box, sw, code, label, count, note };
      sw.setAttribute("aria-label", "New colour for the " + role + " colour of the palette");
      code.setAttribute("aria-label", "Colour code of the " + role + " colour of the palette (type or paste a code like #E8862A)");
      sw.oninput = () => { this.changeRole(role, rgbOf(sw.value), code); };
      code.oninput = () => { const t = code.value; if (/^#?[0-9a-f]{6}$/i.test(t.trim())) { const c = parseHex(t); if (c) { this.changeRole(role, c, code); code.value = t; } } };
      code.onchange = () => {
        const c = parseHex(code.value);
        if (c) this.changeRole(role, c, null);
        else { const l = this.link; if (l) code.value = hexCode(l.cols[role]); this.notify.say("error", "That is not a colour code. Use 6 digits like #E8862A."); }
      };
      drop.onclick = () => { void this.useDropper({ name: "the " + ROLE_WORD[role].toLowerCase() + " colour of the palette", apply: (c) => this.changeRole(role, c, null), note }, drop); };
      this.roleCtl.set(role, ctl);
      this.roleBox.appendChild(box);
    }
  }

  /** the palette on show: its colour boxes (names with the colour word, how many families follow each) and the colour strips of the cards */
  private paintRoles(): void {
    const L = this.link, w = this.whole;
    this.roleBox.hidden = !(L && w);
    for (const c of this.shownCards) {
      const pal = this.sug?.palettes[c.idx];
      const cols = c.idx === this.sel && L ? L.cols : pal?.roles;
      if (!cols) continue;
      for (const r of PALETTE_ROLES) c.dots[r].style.background = hex(cols[r]);
    }
    if (!L || !w) return;
    const now = linkedFamilies(w.roles, L.detached), all = linkedFamilies(w.roles, new Set());
    for (const role of PALETTE_ROLES) {
      const ctl = this.roleCtl.get(role);
      if (!ctl) continue;
      const col = L.cols[role], n = now[role].length, total = all[role].length;
      ctl.box.hidden = total === 0;
      ctl.sw.value = hex(col);
      if (document.activeElement !== ctl.code) ctl.code.value = hexCode(col);
      ctl.label.textContent = ROLE_WORD[role] + " - " + colourWord(col);
      const hand = total - n;
      ctl.count.textContent = n + (n === 1 ? " colour family" : " colour families") + (hand ? " (" + hand + " changed by hand)" : "");
    }
  }

  /** the user gave a palette colour a new colour: every family that follows it takes it (shades keep their light / dark relation to it); the others stay. Returns the words for the dropper. */
  private changeRole(role: PaletteRole, c: Rgb, from: HTMLInputElement | null): string {
    const L = this.link, w = this.whole;
    if (!L || !w) return "";
    L.cols[role] = c;
    const res = recolourRole(w.groups, w.roles, roleColoursOf({ ...L.cols, turns: L.turns }), role, c, L.detached);
    const pieces = new Set<string>();
    for (const [i, to] of res.targets) { const p = this.picks[i]; if (p) { this.setInput(p, to); pieces.add(p.piece); } }
    const n = res.targets.size;
    this.replanUnits(w, res.rc);
    this.paintRoles();
    if (from && document.activeElement === from) { /* the field keeps what the user types */ } else if (from) from.value = hexCode(c);
    const word = ROLE_WORD[role].toLowerCase();
    const text = n
      ? "The " + word + " colour of the palette is now " + colourWord(c) + " (" + hexCode(c) + "). " + n + (n === 1 ? " colour family" : " colour families") + " on " + pieces.size + (pieces.size === 1 ? " piece" : " pieces") + " follow it; every other colour is unchanged."
      : "The " + word + " colour of the palette is now " + colourWord(c) + " (" + hexCode(c) + "), but every family that used it was changed by hand, so nothing else changes.";
    const ctl = this.roleCtl.get(role);
    if (ctl) ctl.note.textContent = text;
    this.setPending(text, null);
    this.notify.say("working", "Changing the " + word + " colour of the palette...");
    this.changed(); this.showOriginalSoon();
    return text;
  }

  /** this family was changed by hand: it leaves the palette (the colour box it followed has one family less). Returns the words, "" when it was not following one. */
  private detach(p: Pick): string {
    const L = this.link, w = this.whole;
    if (!L || !w) return "";
    const i = this.picks.indexOf(p), r = w.roles[i];
    if (i < 0 || !r || r.role === "keep" || L.detached.has(i)) return "";
    L.detached.add(i);
    this.paintRoles();
    const n = linkedFamilies(w.roles, L.detached)[r.role].length;
    return " It leaves the palette: the " + ROLE_WORD[r.role].toLowerCase() + " colour now has " + n + (n === 1 ? " colour family." : " colour families.");
  }

  private current(): Palette | null { return this.sug && this.sel >= 0 ? this.sug.palettes[this.sel] ?? null : null; }

  /** the palettes of the open tab: whole-Digimon palettes are the ones made from one piece's own colours */
  private tabPalettes(tab: "suggest" | "whole"): { pal: Palette; idx: number }[] {
    const out: { pal: Palette; idx: number }[] = [];
    (this.sug?.palettes ?? []).forEach((pal, idx) => { if ((tab === "whole") === pal.id.startsWith("own-")) out.push({ pal, idx }); });
    return out;
  }

  private step(by: number): void {
    const list = this.shownCards.map((c) => c.idx);
    if (!list.length) return;
    const at = list.indexOf(this.sel);
    this.choose(list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length] ?? 0);
  }

  /** show palette i: its colours go into the pickers (a family it leaves alone goes back to its own colour) and the 3D view follows */
  private choose(i: number): void {
    const pal = this.sug?.palettes[i];
    if (!pal) return;
    this.sel = i;
    this.picks.forEach((p, k) => { const t = pal.targets[k]; this.setInput(p, t ? [t[0] ?? 0, t[1] ?? 0, t[2] ?? 0] : rgbOf(hex(p.group.mean))); });
    this.unitByHand.clear();
    this.paintUnits(pal.units ?? []);
    for (const c of this.roleCtl.values()) c.note.textContent = "";
    const r = pal.roles;
    this.link = r && this.whole ? { cols: { main: [...r.main], second: [...r.second], accent: [...r.accent] }, detached: new Set(), turns: r.turns !== false } : null;
    this.setPending("Palette " + pal.name + " is on show." + (this.link ? " Click one of its colours below to change it on every piece." : "") + " Keep saves it as a variation.", null);
    this.notify.say("working", "Showing palette " + pal.name + "...");
    this.changed(); this.showOriginalSoon(); this.markSuggest(true);
  }

  /** "Suggest theme colours": show the palette of the boss theme (the same palette code and contrast rules as every other palette) */
  private suggestTheme(retry: boolean): void {
    const theme = this.d.theme();
    const id = paletteIdOf(theme);
    if (!id) { this.notify.say("error", "This fusion has no theme. Pick one on its saved card (Theme: ...), then press Suggest theme colours again."); return; }
    const s = this.sug;
    if (!s) {
      if (!retry) { this.notify.say("error", "The colours are not read yet. Press Find colours first."); return; }
      const h = this.notify.begin("theme", "Reading the colours to find the " + theme + " palette...", [this.sugTheme]);
      if (!h) return;
      void this.load().then(() => { h.finish(); this.suggestTheme(false); });
      return;
    }
    const i = s.palettes.findIndex((p) => p.id === id);
    if (i >= 0) { this.palTab = id.startsWith("own-") ? "whole" : "suggest"; this.paintSuggest(); this.choose(i); return; }
    const out = s.skipped.find((p) => p.id === id);
    this.notify.say("error", (out ? out.name + " cannot be used on these colours: " + out.reason + "." : "No palette fits the " + (theme ?? "") + " theme on these colours.") + " The other palettes are still offered.");
  }

  /** the user moved a picker by hand: no palette is on show any more */
  private deselect(): void {
    if (this.sel < 0) return;
    this.sel = -1; this.link = null; this.markSuggest(false);
  }

  private markSuggest(focus: boolean): void {
    for (const c of this.shownCards) {
      const on = c.idx === this.sel;
      c.el.setAttribute("aria-selected", String(on));
      c.el.setAttribute("aria-pressed", String(on));
      c.el.tabIndex = on || (this.sel < 0 && c === this.shownCards[0]) ? 0 : -1;
      c.el.classList.toggle("on", on);
      if (on && focus && this.sugList.contains(document.activeElement)) c.el.focus();
    }
    this.setEnabled(this.sugKeep, this.sel >= 0);
    this.sugNote.textContent = this.noteText(this.current());
    this.sugOrig.hidden = !(this.sel >= 0 || this.changedCount() > 0 || (this.model !== null && this.d.shown() !== this.model));
    this.paintRoles();
  }

  /** a button the page holds busy keeps its busy state: only its wanted state is remembered */
  private setEnabled(b: HTMLButtonElement, on: boolean): void {
    if (this.notify.isRunning("variation") && (b === this.sugKeep || b === this.applyBtn)) return;
    b.disabled = !on;
  }

  private noteText(pal: Palette | null): string {
    const s = this.sug;
    if (!s) return "Press Find colours first.";
    const skip = s.skipped.length ? " Left out because two colours would blur together: " + s.skipped.map((x) => x.name).join(", ") + "." : "";
    const keepN = s.protectedFamilies ? " " + s.protectedFamilies + " colour families keep their look (eyes, teeth, claws, metal, whites, near-blacks, small marks)." : "";
    const on = pal ? pal.name + " is on show in the 3D view. Keep saves it as a variation." : "Click a palette to see it in the 3D view, or use the arrow keys.";
    return on + keepN + skip;
  }

  private paintSuggest(): void {
    this.sugList.textContent = "";
    this.shownCards = [];
    const s = this.sug;
    const nSuggest = this.tabPalettes("suggest").length, nWhole = this.tabPalettes("whole").length;
    this.tabSuggest.textContent = "Suggested (" + nSuggest + ")";
    this.tabWhole.textContent = "Whole Digimon (" + nWhole + ")";
    this.tabSuggest.setAttribute("aria-pressed", String(this.palTab === "suggest"));
    this.tabWhole.setAttribute("aria-pressed", String(this.palTab === "whole"));
    this.palBadge.textContent = String(nSuggest + nWhole);
    this.setEnabled(this.sugKeep, false);
    if (!s || !(nSuggest + nWhole)) { this.sugNote.textContent = s ? "No palette fits these colours without blurring two of them together." : "Press Find colours first."; this.sugOrig.hidden = true; return; }
    for (const { pal, idx } of this.tabPalettes(this.palTab)) {
      const card = el("div", "palcard");
      card.setAttribute("role", "option");
      card.setAttribute("aria-selected", "false");
      card.tabIndex = this.shownCards.length === 0 ? 0 : -1;
      const strip = el("span", "sw");
      strip.setAttribute("aria-hidden", "true");
      const roleColours: [string, Rgb | undefined][] = [["main skin", pal.roles?.main], ["second colour", pal.roles?.second], ["accent", pal.roles?.accent]];
      const dots = {} as Record<PaletteRole, HTMLElement>;
      roleColours.forEach(([name, c], k) => { const b = el("i"); if (c) b.style.background = hex(c); b.style.flexGrow = name === "accent" ? "1" : "2"; b.title = name + (c ? " " + hex(c) : ""); strip.appendChild(b); dots[PALETTE_ROLES[k] ?? "main"] = b; });
      card.append(strip, el("span", undefined, pal.name));
      card.title = pal.name + (pal.kind === "theme" ? " (theme)" : pal.id.startsWith("own-") ? " (one piece's own colours on the whole Digimon)" : " (colour wheel)") + ". Main skin, second colour, accent: the same on every piece. Main skin of all pieces within " + (pal.mainSpread ?? 0).toFixed(3) + " (OKLab). Closest two roles: " + pal.minDelta.toFixed(3) + " apart (wanted at least " + CONTRAST_MIN + "). Touching colours keep " + Math.round(pal.worstTouch * 100) + "% of their contrast" +
        ((pal.units?.length ?? 0) > 0 ? "; " + (pal.units?.length ?? 0) + (pal.units?.length === 1 ? " part (hand, foot, horn, spike, claw, weapon) has a colour of its own" : " parts (hands, feet, horns, spikes, claws, weapons) have colours of their own") : "") +
        (pal.kept ? "; " + pal.kept + " colour " + (pal.kept === 1 ? "family keeps" : "families keep") + " its look (eyes, teeth, claws, metal, near-blacks)" : "") + ".";
      card.onclick = () => { this.choose(idx); card.focus(); };
      this.sugList.appendChild(card);
      this.shownCards.push({ el: card, idx, dots });
    }
    this.markSuggest(false);
  }

  /** the colour families changed (a load): offer the palettes that fit them */
  private suggest(pieces: Record<string, FusionColourPiece>): void {
    this.sel = -1; this.link = null; this.whole = null;
    const at = new Map<string, number>();
    this.picks.forEach((p, k) => at.set(p.piece + "|" + p.group.id, k));
    const touches: PaletteTouch[] = [];
    this.touching = new Map<string, Neighbour[]>();
    const near = (key: string, n: Neighbour): void => { const l = this.touching.get(key); if (l) l.push(n); else this.touching.set(key, [n]); };
    for (const [pid, piece] of Object.entries(pieces)) {
      for (const t of piece.touch ?? []) {
        near(pid + "|" + t.a, { mean: t.cb, n: t.n, key: pid + "|" + t.b }); near(pid + "|" + t.b, { mean: t.ca, n: t.n, key: pid + "|" + t.a });
        const a = at.get(pid + "|" + t.a), b = at.get(pid + "|" + t.b);
        if (a !== undefined && b !== undefined) touches.push({ a, b, ca: t.ca, cb: t.cb, n: t.n });
      }
    }
    this.sugTouches = touches;
    this.offer();
  }

  /** the roles of the families and the palettes that fit them (again after the eyes were measured: they keep their look) */
  private offer(): void {
    const groups: PaletteGroup[] = this.picks.map((p) => ({ kind: p.group.kind, mean: p.group.mean, texels: p.group.texels, shades: p.group.shades, detail: p.group.detail === true, eyes: p.where === "Eyes", piece: p.piece }));
    const roles = assignRoles(groups);
    this.whole = { groups, roles };
    this.picks.forEach((p, k) => {
      const r = roles[k] ?? null;
      p.roleOf = r;
      p.role.textContent = r ? roleLabel(r) : "";
    });
    this.sug = this.picks.length ? suggestWhole(groups, this.sugTouches, (pid) => this.shortName(pid), this.surface) : null;
    const units = this.paletteUnits();
    if (this.sug && units.length) for (const pal of this.sug.palettes) if (pal.roles) pal.units = planUnitPaints(units, groups, roles, pal.targets, roleColoursOf(pal.roles), pal.id);
    this.paintSuggest();
  }

  /** the paint units as the palette maths sees them (the palettes give some of them a colour of their own) */
  private paletteUnits(): PaletteUnit[] {
    return this.units.map((u) => ({
      id: u.id, piece: u.piece, label: u.label, texels: u.texels,
      groups: u.groups.map((g): PaletteGroup => ({ kind: g.kind, mean: g.mean, texels: g.texels, shades: g.shades, detail: g.detail === true, piece: u.id })),
    }));
  }

  /** a palette colour box changed: the units that stand out from their piece follow (the ones the user set by hand stay) */
  private replanUnits(w: { groups: PaletteGroup[]; roles: RoleOf[] }, rc: RoleColours): void {
    const pal = this.current(), units = this.paletteUnits();
    if (!pal || !units.length) return;
    this.paintUnits(planUnitPaints(units, w.groups, w.roles, applyRoles(w.groups, w.roles, rc).targets, rc, pal.id), true);
  }

  /** put the colours a palette gives to units into the unit swatches (a unit it leaves alone goes back to its own colour, so the piece shows through) */
  private paintUnits(paints: readonly UnitPaint[], keepHand = false): void {
    const byId = new Map(paints.map((x) => [x.id, x]));
    for (const x of paints) { const u = this.units.find((y) => y.id === x.id); if (u) this.unitFamilies(u); }
    for (const p of this.unitPicks) {
      if (keepHand && this.unitByHand.has(p)) continue;
      const u = this.units.find((y) => y.id === p.piece), k = u ? u.groups.indexOf(p.group) : -1;
      const t = byId.get(p.piece)?.targets[k] ?? null;
      this.setInput(p, t ? [t[0] ?? 0, t[1] ?? 0, t[2] ?? 0] : rgbOf(hex(p.group.mean)));
    }
  }

  // ---- reading the colours

  /** read the families of the current model (after a build, a load, or the button) */
  async load(announce = false, button?: HTMLButtonElement): Promise<void> {
    const model = this.d.model();
    this.picks = []; this.piecesBox.textContent = ""; this.cards.clear(); this.sug = null; this.sel = -1; this.link = null; this.whole = null; this.sugTouches = []; this.paintSuggest();
    this.units = []; this.unitGroups = []; this.unitPicks = []; this.unitByHand.clear(); this.unitRows.clear(); this.selection = null; this.paintParts();
    if (!model) { this.status.textContent = "Choose a torso first."; this.setEnabled(this.applyBtn, false); if (announce) this.notify.say("error", "Choose a torso first, then press Find colours."); return; }
    this.status.textContent = "Reading the colours of " + model + "...";
    const h = announce ? this.notify.begin("colours", "Reading the colours of " + model + "...", button ? [button] : []) : null;
    try {
      const r = await this.d.api<FusionColourReply>("/api/colour?model=" + encodeURIComponent(model));
      if (this.d.model() !== model) { h?.finish(); return; }
      this.model = model; this.variations = r.variations;
      this.status.textContent = model + ": " + r.colours + " colours on a " + r.sheet + " x " + r.sheet + " sheet.";
      this.surface = r.surface ?? null;
      this.units = r.units ?? []; this.unitGroups = groupUnits(this.units);                     // before the palettes: some of them paint units
      this.paint(r.pieces);
      this.paintParts();
      this.applyPending();
      this.paintVariations();
      this.liveData = null; this.liveIn = null;
      h?.ok("Found the colours of " + model + ": " + this.picks.length + " colour families on " + this.cards.size + " pieces.");
      void this.measure(model);
    } catch (e) {
      this.status.textContent = "Could not read the colours: " + reasonOf(e);
      if (h) h.fail("Could not read the colours: " + reasonOf(e)); else this.notify.say("error", "Could not read the colours: " + reasonOf(e));
    }
  }

  private cardInfo(pid: string): { label: string; donor: string | null } {
    const i = this.d.cardInfo ? this.d.cardInfo(pid) : null;
    if (i) return i;
    return { label: pid === "torso" ? "Torso" : (LABELS[pid] ?? this.d.swapLabel(pid) ?? pid), donor: null };
  }

  private cardTitle(pid: string): string { const i = this.cardInfo(pid); return cardName(i.label, i.donor); }

  /** a short name for a palette card: "torso", "head", or the donor of a swap by bones ("Tyrannomon") */
  private shortName(pid: string): string {
    if (pid === "torso") return "torso";
    const p = PIECES.find((x) => x.id === pid);
    if (p) return p.label.toLowerCase();
    return this.cardInfo(pid).donor ?? this.cardInfo(pid).label;
  }

  private paint(pieces: Record<string, FusionColourPiece>): void {
    this.piecesBox.textContent = "";
    this.picks = [];
    this.cards.clear();
    const swapped = Object.keys(pieces).filter((k) => /^piece-\d+$/.test(k)).sort((a, b) => Number(a.slice(6)) - Number(b.slice(6)));      // swaps by bones
    const added = Object.keys(pieces).filter((k) => /^add-\d+-\d+$/.test(k)).sort((a, b) => Number(a.split("-")[1]) - Number(b.split("-")[1]) || Number(a.split("-")[2]) - Number(b.split("-")[2]));      // bone sets added with "Add here"
    for (const pid of [...ORDER, ...swapped, ...added]) {
      const p = pieces[pid];
      if (!p) continue;
      const c = this.makeCard(pid);
      if (p.shared > 0) c.body.appendChild(el("div", "small", "Shares " + p.shared + " of its " + p.texels + " texels with another piece: a private copy is made when you recolour it."));
      if (!p.groups.length) c.body.appendChild(el("div", "small", "No coloured texels."));
      for (const g of p.groups) { const row = this.groupRow(pid, g); c.body.appendChild(row); }
    }
    if (!this.cards.has(this.openCardId ?? "")) this.openCardId = null;
    this.suggest(pieces);
    this.renamePicks();
    for (const pid of this.cards.keys()) this.refreshCard(pid);
    this.changed();
  }

  // ---- colour cards (one per piece, one open at a time)

  private makeCard(pid: string): Card {
    const acc = el("div", "acc");
    const head = el("button", "head"); head.type = "button";
    const title = el("b", undefined, this.cardTitle(pid));
    const count = el("span", "small ok");
    const sw = el("span", "sw");
    head.append(title, count, sw);
    const body = el("div", "accbody");
    const c: Card = { pid, acc, head, title, count, sw, body };
    head.onclick = () => { this.toggleCard(pid); };
    acc.append(head, body);
    this.piecesBox.appendChild(acc);
    this.cards.set(pid, c);
    this.showCard(c, this.openCardId === pid);
    return c;
  }

  private showCard(c: Card, open: boolean): void {
    c.body.hidden = !open;
    c.acc.classList.toggle("open", open);
    c.head.setAttribute("aria-expanded", String(open));
  }

  private toggleCard(pid: string): void {
    this.openCard(this.openCardId === pid ? null : pid);
  }

  /** open one card (the others fold); null folds all. Returns false when the piece has no card. */
  openCard(pid: string | null): boolean {
    if (pid !== null && !this.cards.has(pid)) return false;
    this.openCardId = pid;
    keep(KEY_CARD, pid ?? "");
    for (const c of this.cards.values()) this.showCard(c, c.pid === pid);
    const c = pid ? this.cards.get(pid) : undefined;
    if (c && typeof c.acc.scrollIntoView === "function") c.acc.scrollIntoView({ block: "nearest" });
    return true;
  }

  private refreshCard(pid: string): void {
    const c = this.cards.get(pid);
    if (!c) return;
    const mine = this.picks.filter((p) => p.card === pid);
    const n = mine.filter((p) => p.input.value.toLowerCase() !== hex(p.group.mean)).length;
    c.title.textContent = this.cardTitle(pid);
    c.count.textContent = n ? n + " changed" : "";
    c.sw.textContent = "";
    for (const p of [...mine].sort((a, b) => b.group.texels - a.group.texels).slice(0, 6)) { const i = el("i"); i.style.background = p.input.value; c.sw.appendChild(i); }
  }

  // ---- names of the families (role + colour word at once; the place once the model's faces are measured)

  private renamePicks(): void {
    const seen = new Map<string, number>();
    const order = [...this.picks].sort((a, b) => b.group.texels - a.group.texels);
    for (const p of order) {
      let name = familyName(p.where, p.roleOf ? p.roleOf.role : null, colourWord(p.group.mean));
      const k = p.card + "|" + name;
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      if (n > 1) name += " " + n;
      p.name = name;
      p.nameEl.textContent = name;
      p.input.setAttribute("aria-label", "New colour for " + this.fullName(p));
      p.code.setAttribute("aria-label", "Colour code of " + this.fullName(p) + " (type or paste a code like #E8862A)");
    }
  }

  /** "Head - Tuskmon, Horn - accent, gold": the card and the family */
  private fullName(p: Pick): string { return this.cardTitle(p.card) + ", " + (p.part !== null ? p.part + ", " : "") + p.name; }

  /** measure where each family sits: the faces whose texels belong to it (helper: sheet and face UVs; skeleton: face positions) */
  private async measure(model: string): Promise<void> {
    const mine = ++this.measured;
    try {
      const err = await this.ensureLive(model);
      const ld = this.liveData;
      if (err !== null || !ld || ld.model !== model) return;
      const [sk, owners, parts] = await Promise.all([
        this.d.api<FusionSkeleton>("/api/skeleton?model=" + encodeURIComponent(model)),
        this.d.boneOwners ? this.d.boneOwners(model) : Promise.resolve(new Map<number, string>()),
        this.d.api<{ names?: Record<string, string> }>("/api/partnames?model=" + encodeURIComponent(model)).catch((): { names?: Record<string, string> } => ({})),     // no part names (older helper): the place words stay
      ]);
      if (mine !== this.measured || this.model !== model || sk.error) return;
      const pieceOf = (bone: number): string => {
        const seen = new Set<number>();
        for (let x = bone; x >= 0 && !seen.has(x); x = sk.par[x] ?? -1) { seen.add(x); const o = owners.get(x); if (o) return o; }
        return "torso";
      };
      const bonePiece = sk.par.map((_, b) => pieceOf(b));
      const W = ld.data.width, H = ld.data.height;
      const everyFace: BoneFace[] = [];
      const famFaces = new Map<string, BoneFace[]>();                // "piece|gid" of the family -> every face that shows its texels (with how many)
      const onPiece = new Map<string, Map<string, number>>();        // "piece|gid" -> faces per piece that carries them
      const onBone = new Map<string, Map<number, number>>();         // "piece|gid" -> faces per bone that carries them (the real part word comes from these)
      sk.verts.forEach((vs, b) => {
        const fs = sk.faces[b] ?? [], rows = ld.data.uvs[String(b)] ?? [];
        const fp = bonePiece[b] ?? "torso";
        for (let f = 0; f * 3 + 2 < fs.length; f++) {
          const ids = [fs[f * 3] ?? 0, fs[f * 3 + 1] ?? 0, fs[f * 3 + 2] ?? 0];
          const at: Vec3 = [0, 1, 2].map((a) => ids.reduce((s, i) => s + (vs[i * 3 + a] ?? 0), 0) / 3) as unknown as Vec3;
          everyFace.push({ bone: b, at, w: 1 });
          const r = rows[f];
          if (!r) continue;
          const shown = new Map<string, number>();
          for (const t of faceTexels(r, W, H)) for (const o of ld.sheet.ownersAt(t)) { const k = o.piece + "|" + o.gid; shown.set(k, (shown.get(k) ?? 0) + 1); }
          for (const [k, w] of shown) { const l = famFaces.get(k); const face: BoneFace = { bone: b, at, w }; if (l) l.push(face); else famFaces.set(k, [face]); }
          const u = ((r[0] ?? 0) + (r[2] ?? 0) + (r[4] ?? 0)) / 3, v = ((r[1] ?? 0) + (r[3] ?? 0) + (r[5] ?? 0)) / 3;
          const tx = Math.min(W - 1, Math.max(0, Math.floor((u / 256) * W))), ty = Math.min(H - 1, Math.max(0, Math.floor((v / 256) * H)));
          for (const o of ld.sheet.ownersAt(ty * W + tx)) {
            const key = o.piece + "|" + o.gid;
            const m = onPiece.get(key) ?? new Map<string, number>();
            m.set(fp, (m.get(fp) ?? 0) + 1); onPiece.set(key, m);
            const bm = onBone.get(key) ?? new Map<number, number>();
            bm.set(b, (bm.get(b) ?? 0) + 1); onBone.set(key, bm);
          }
        }
      });
      const pieceTexels = new Map<string, number>();
      for (const p of this.picks) pieceTexels.set(p.piece, (pieceTexels.get(p.piece) ?? 0) + p.group.texels);
      const measures = this.picks.map((p): FamilyMeasure => ({
        key: p.piece + "|" + p.group.id, piece: p.piece, faces: famFaces.get(p.piece + "|" + p.group.id) ?? [], texels: p.group.texels, pieceTexels: pieceTexels.get(p.piece) ?? 0,
        mean: p.group.mean, neighbours: this.touching.get(p.piece + "|" + p.group.id) ?? [],
      }));
      const namer = new FamilyNamer({ names: parts.names ?? {}, par: sk.par, origin: sk.origin, faces: everyFace, pieceOf: bonePiece }, measures);
      this.picks.forEach((p, k) => {
        const key = p.piece + "|" + p.group.id;
        // a torso family that sits mostly on a swapped or added piece is listed under that piece's card
        let card = p.piece;
        if (p.piece === "torso") {
          const m = onPiece.get(key);
          const total = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
          for (const [pc, n] of m ?? []) if (pc !== "torso" && this.cards.has(pc) && total > 0 && n / total > 0.6) card = pc;
        }
        p.card = card;
        const m = measures[k];
        p.where = (m ? namer.where(m) : null) ?? (card === "torso" ? "Body" : this.cardInfo(card).label);      // measured from the faces; a family no face shows is named by its piece
        const c = this.cards.get(card);
        if (c && p.fam.parentElement !== c.body) c.body.appendChild(p.fam);
      });
      // eyes the palettes would change: offer the palettes again with the eyes left alone (only while no palette is on show)
      if (this.sel < 0 && !this.link && this.picks.some((p, k) => p.where === "Eyes" && this.whole?.roles[k]?.role !== "keep")) this.offer();
      this.renamePicks();
      for (const pid of this.cards.keys()) this.refreshCard(pid);
    } catch { /* names stay role + colour word: the place could not be measured */ }
  }

  private labelOf(pid: string): string { return this.cardTitle(pid); }

  private groupRow(piece: string, g: FusionColourGroup, into: Pick[] = this.picks, part: string | null = null): HTMLDivElement {
    const row = el("div", "fam");
    const strip = el("span", "shades");
    strip.setAttribute("aria-hidden", "true");
    for (const s of g.shades) {
      const b = el("i");
      b.style.background = hex(s.slice(0, 3));
      b.style.flexGrow = String(Math.max(1, Math.sqrt(s[3] ?? 1)));
      b.title = hex(s.slice(0, 3)) + " (" + (s[3] ?? 0) + " texels)";
      strip.appendChild(b);
    }
    const nameEl = el("span", "gname", g.name);
    const count = el("span", "small", g.texels + " texels, " + g.shades.length + " shades");
    const input = el("input"); input.type = "color"; input.value = hex(g.mean);
    const code = el("input", "hexcode"); code.type = "text"; code.maxLength = 7; code.spellcheck = false; code.value = hexCode(rgbOf(input.value));
    const role = el("span", "small role");
    role.title = "The role this colour family has in the whole creature: a palette gives the same colour to the same role on every piece";
    const note = el("span", "small famnote");
    note.setAttribute("aria-live", "polite");
    const pick: Pick = { piece, group: g, input, code, role, fam: row, nameEl, note, card: part === null ? piece : pieceOfId(piece), roleOf: null, where: null, name: g.name, part };
    const left = (): void => { const said = this.manual(pick); if (said) this.say(pick, "info", this.fullName(pick) + " was changed by hand." + said); };
    input.oninput = () => { this.setInput(pick, rgbOf(input.value)); left(); };
    const typed = (): void => { const c = parseHex(code.value); if (c) { this.setInput(pick, c); left(); } };
    code.oninput = () => {                                            // a full 6-digit code works at once; the field keeps what was typed (3 digits wait for Enter)
      const t = code.value;
      if (/^#?[0-9a-f]{6}$/i.test(t.trim())) { typed(); code.value = t; }
    };
    code.onchange = () => {
      if (parseHex(code.value)) typed();
      else { code.value = hexCode(rgbOf(input.value)); this.say(pick, "error", "That is not a colour code. Use 6 digits like #E8862A."); }
    };
    const reset = el("button", "mini", "Reset");
    reset.type = "button"; reset.title = "Back to the original colour";
    reset.onclick = () => {
      const was = input.value.toLowerCase() !== hex(g.mean);
      this.setInput(pick, rgbOf(hex(g.mean)));
      const said = this.manual(pick);
      this.say(pick, was ? "ok" : "info", was ? this.fullName(pick) + " is back to its original colour." + said : this.fullName(pick) + " already has its original colour.");
    };
    const copy = el("button", "mini", "Copy"); copy.type = "button"; copy.title = "Copy this colour";
    copy.onclick = () => {
      clipboard = rgbOf(input.value);
      const t = hexCode(clipboard);
      if (typeof navigator !== "undefined" && navigator.clipboard) void navigator.clipboard.writeText(t).catch(() => undefined);
      this.say(pick, "ok", "Copied " + t + " from " + this.fullName(pick) + ". Paste gives it to another family.");
    };
    const paste = el("button", "mini", "Paste"); paste.type = "button"; paste.title = "Give this family the copied colour (shading kept)";
    paste.onclick = () => {
      if (!clipboard) { this.say(pick, "error", "Nothing to paste yet. Press Copy on a colour first."); return; }
      this.setInput(pick, clipboard);
      const said = this.manual(pick);
      this.say(pick, "ok", "Pasted " + hexCode(clipboard) + " on " + this.fullName(pick) + "." + said);
    };
    const drop = el("button", "mini", "Dropper"); drop.type = "button"; drop.title = "Then click on the 3D model: this family takes the colour under the mouse";
    drop.onclick = () => { void this.useDropper({ name: this.fullName(pick), apply: (c) => { this.setInput(pick, c); return this.manual(pick); }, note: pick.note }, drop); };
    const acts = el("span", "famacts");
    acts.append(code, copy, paste, drop, reset, note);
    row.append(strip, nameEl, role, input, count, acts);
    into.push(pick);
    return row;
  }

  /** words for the shared line and, next to the buttons that were clicked, the same words in the family's own line */
  private say(p: Pick, kind: NoteKind, text: string): void {
    p.note.textContent = text;
    this.notify.say(kind, text);
  }

  /** put a colour in a swatch (the picker and the code field show the same colour) */
  private setInput(p: Pick, c: Rgb): void {
    p.input.value = hex(c);
    p.code.value = hexCode(c);
  }

  /** the user set the swatch of one family by hand: with a palette on show that family leaves the palette (the rest stays), else no palette is on show; the 3D view follows. Returns what to tell about the palette. */
  private manual(p: Pick): string {
    if (p.part !== null) { this.unitByHand.add(p); this.changed(); this.showOriginalSoon(); return ""; }                // a family of one unit: it is not part of any palette (a palette's colour box leaves it alone)
    let said = "";
    if (this.link) said = this.detach(p);                                  // a palette is on show: only this family leaves it, the palette stays
    else this.deselect();
    this.changed(); this.showOriginalSoon();
    return said;
  }

  /** the player changed a colour: live colour is for the model itself, so a saved variation on show gives way to it (the next load of the 3D view puts the colours on) */
  private showOriginalSoon(): void { this.backToOriginal = true; this.previewSoon(); }

  /** dropper: the next click on the 3D model gives this family the colour the 3D view shows under the mouse (live changes included; a saved variation too) */
  private async useDropper(p: DropTarget, button: HTMLButtonElement): Promise<void> {
    if (this.dropper) { this.cancelDropper(); return; }
    const h = this.notify.begin("dropper", "Dropper on: click on the 3D model to take a colour for " + p.name + ". Click on nothing to cancel.", [button]);
    if (!h) return;
    const v = await this.waitViewer();
    if (!v) { h.fail("The 3D view is not ready yet. Try the dropper again in a moment."); return; }
    this.dropper = { h, pick: p };
    this.previewSoon();                                              // the selection's light goes out: the dropper reads the colours the view draws
    this.dropNote.hidden = false;
    this.dropNote.textContent = "";
    const cancel = el("button", "mini", "Cancel the dropper"); cancel.type = "button"; cancel.onclick = () => { this.cancelDropper(); };
    this.dropNote.append("Dropper on: click a part of the 3D model to take its colour for " + p.name + ". ", cancel);
    await this.ensureLive(this.model ?? "");
    v.pick((hit) => {
      this.dropNote.hidden = true;
      this.dropper = null;
      this.previewSoon();
      if (!hit) { h.ok("Dropper cancelled. Nothing changed."); return; }
      if (!hit.colour) { h.fail("The 3D view could not read the colour there. Try another spot."); return; }
      const c = shownColour(hit.colour);
      if (!c) { h.fail("That spot has no colour (see-through). Click on the model itself."); return; }
      const said = p.apply(c);
      const from = this.nameAtHit(hit);
      const text = "You picked " + hexCode(c) + (from ? " from " + from : "") + ". It is now the colour of " + p.name + "." + (said.startsWith(" ") ? said : "");
      p.note.textContent = text;
      h.ok(text);
    });
  }

  private cancelDropper(): void {
    const v = this.d.viewer();
    if (v) v.pick(null);
    this.dropNote.hidden = true;
    const dr = this.dropper;
    this.dropper = null;
    this.previewSoon();
    if (dr) dr.h.ok("Dropper cancelled. Nothing changed.");
  }

  /** the family the dropper's spot belongs to, in words ("Head - Tuskmon, Horn - accent, gold"), or null when it is not known */
  private nameAtHit(hit: { u: number; v: number }): string | null {
    const ld = this.liveData;
    if (!ld || ld.model !== this.model) return null;
    const [x, y] = texelOf(hit, ld.data.width, ld.data.height);
    const o = ld.sheet.ownersAt(y * ld.data.width + x)[0];
    if (!o) return null;
    const p = this.picks.find((q) => q.piece === o.piece && q.group.id === o.gid);
    return p ? this.fullName(p) : null;
  }

  private chosen(): { piece: string; from: number[]; to: Rgb }[] {
    return [...this.picks, ...this.unitPicks].filter((p) => p.input.value.toLowerCase() !== hex(p.group.mean)).map((p) => ({ piece: p.piece, from: [...p.group.mean], to: rgbOf(p.input.value) }));
  }

  /** "Copy to the other side" is about to rebuild: remember the colour changes so the new model gets them (the target piece takes the source's) */
  carryTo(src: string, dst: string): void {
    const keys = unitKeys(this.units);                              // a part's change is named by its key: the rebuilt model has other bone numbers
    this.carry = carryColours(this.chosen().map((c) => ({ ...c, piece: keys.get(c.piece) ?? c.piece })), src, dst);
  }

  /** the rebuild did not happen: forget what was waiting */
  dropCarry(): void { this.carry = null; }

  private applyPending(): void {
    const c = this.carry;
    this.carry = null;
    if (!c) return;
    const to = applyCarry(this.picks.map((p) => ({ piece: p.piece, mean: p.group.mean })), c);
    this.picks.forEach((p, i) => { const t = to[i]; if (t) this.setInput(p, t); });
    // the parts: found again by their key (piece, word, bone or island, order), then their families by their mean
    const keys = unitKeys(this.units);
    for (const u of this.units) { const key = keys.get(u.id); if (key !== undefined && c.some((x) => x.piece === key)) this.unitFamilies(u); }
    const ut = applyCarry(this.unitPicks.map((p) => ({ piece: keys.get(p.piece) ?? p.piece, mean: p.group.mean })), c);
    this.unitPicks.forEach((p, i) => { const t = ut[i]; if (t) this.setInput(p, t); });
    this.sel = -1; this.link = null; this.markSuggest(false); this.changed(); this.previewSoon();
  }

  /** how many colour families are changed now (not yet made into a variation) */
  changedCount(): number { return this.chosen().length; }

  private changed(): void {
    const n = this.chosen().length;
    if (this.d.changed) this.d.changed();
    this.setEnabled(this.applyBtn, n > 0);
    if (!this.notify.isRunning("variation")) this.applyBtn.textContent = n ? "Make variation (" + n + (n === 1 ? " family" : " families") + " changed)" : "Make this variation";
    this.sugOrig.hidden = !(this.sel >= 0 || n > 0 || (this.model !== null && this.d.shown() !== this.model));
    for (const pid of this.cards.keys()) this.refreshCard(pid);
    this.refreshParts();
  }

  /** make a variation of the colours the swatches hold and show it; `also` = the buttons held busy besides Make variation */
  private async apply(name: string, also: HTMLButtonElement[]): Promise<void> {
    const model = this.model, changes = this.chosen();
    if (!model || !changes.length) { this.notify.say("error", "Nothing is changed yet. Pick a colour or a palette first."); return; }
    const h = this.notify.begin("variation", "Saving variation '" + name + "'...", [this.applyBtn, ...also]);
    if (!h) return;
    try {
      const r = await this.d.api<FusionVariationReply>("/api/variations", { model, name, changes });
      if (!r.ok) { h.fail("The variation was not saved: " + (r.error ?? "the helper said no.")); return; }
      this.variations = r.variations;
      const miss = r.report.missing.length ? " " + r.report.missing.length + " change(s) found no matching colour family." : "";
      h.ok("Saved variation '" + name + "' (" + r.report.applied.length + " families recoloured). It is on show now." + miss);
      this.paintVariations();
      this.d.show(r.id);
    } catch (e) {
      h.fail("The variation was not saved: " + reasonOf(e));
    } finally { this.changed(); this.markSuggest(false); }
  }

  /** Make boss / Update boss: colour changes that are on show but not kept become a variation first (the boss fights in what the Lab shows).
   *  "none" = nothing to keep (no change, or a variation is already on show); "kept" = saved and now on show as `id`; "failed" = not saved, `error` says why. */
  async keepForBoss(fusionName: string): Promise<KeepForBoss> {
    const model = this.model, changes = this.chosen();
    if (!model || !changes.length || this.d.shown() !== model) return { kind: "none" };
    const name = fusionName.trim() + " boss colours";
    try {
      const r = await this.d.api<FusionVariationReply>("/api/variations", { model, name, changes });
      if (!r.ok) return { kind: "failed", error: r.error ?? "the helper said no" };
      this.variations = r.variations;
      this.paintVariations();
      this.d.show(r.id);
      this.changed(); this.markSuggest(false);
      return { kind: "kept", id: r.id, name };
    } catch (e) { return { kind: "failed", error: reasonOf(e) }; }
  }

  /** put every colour back and show the model itself */
  private showOriginal(button: HTMLButtonElement): void {
    const model = this.model;
    if (!model) { this.notify.say("error", "Nothing to show yet. Choose a torso first."); return; }
    const h = this.notify.begin("original", "Showing the original colours...", [button]);
    if (!h) return;
    this.picks.forEach((p) => { this.setInput(p, rgbOf(hex(p.group.mean))); });
    this.unitPicks.forEach((p) => { this.setInput(p, rgbOf(hex(p.group.mean))); });
    this.sel = -1; this.link = null; this.markSuggest(false); this.changed();
    this.setPending("The original colours are on show.", h);
    if (this.d.shown() !== model) this.d.show(model);
    this.previewSoon();
  }

  // ---- parts: the paint units (a bone of a piece, or a horn / spike / claw island) and the whole piece

  private pieceName(pid: string): string { return this.cardTitle(pid); }

  /** the id the 3D view lights: the selected unit or piece (nothing while the dropper waits: it reads the colours the view draws) */
  private litId(): string | null { return this.selection && !this.dropper ? this.selection.id : null; }

  private unitChanged(id: string): number {
    return this.unitPicks.filter((p) => p.piece === id && p.input.value.toLowerCase() !== hex(p.group.mean)).length;
  }

  private paintParts(): void {
    this.treeBox.textContent = "";
    this.selBox.textContent = "";
    const bone = this.units.filter((u) => u.island === 0).length, isl = this.units.length - bone;
    if (!this.units.length) {
      this.partsBox.hidden = true;
      return;
    }
    this.partsBox.hidden = false;
    this.treeBox.setAttribute("role", "tree");
    this.treeBox.setAttribute("aria-label", "Parts of the Digimon: pieces and the bones and horns they are made of");
    this.treeBox.append(el("div", "small", "Click a part of the 3D model, or choose one here (Up and Down keys move through the list). " + bone + " bones" + (isl ? " and " + isl + " horns, spikes and claws" : "") + ". Click the lit part again, or press Whole piece, to widen to the whole piece. A colour set on a part wins over the colour of its whole piece."));
    const flat = flatSelections(this.unitGroups);
    this.treeBox.onkeydown = (e) => {
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const to = stepSelection(flat, this.selection, e.key === "ArrowDown" ? 1 : -1);
      if (to) { this.select(to, true); this.focusTree(to); }
    };
    for (const g of this.unitGroups) {
      const box = el("div", "unitgroup");
      box.setAttribute("role", "group");
      box.append(this.treeButton({ kind: "piece", id: g.piece }, this.pieceName(g.piece), "piece"));
      if (g.units.length > 1) for (const u of g.units) box.append(this.treeButton({ kind: "unit", id: u.id }, u.label, "unit"));
      this.treeBox.append(box);
    }
    this.paintSelection();
  }

  private treeButton(sel: Selection, text: string, cls: string): HTMLButtonElement {
    const b = el("button", "uitem " + cls, text);
    b.type = "button";
    b.dataset.sel = sel.kind + "|" + sel.id;
    b.setAttribute("role", "treeitem");
    b.onclick = () => { this.select(sameSelection(this.selection, sel) && sel.kind === "unit" ? widen(sel) : sel, true); };
    return b;
  }

  private focusTree(sel: Selection): void {
    const b = this.treeBox.querySelector<HTMLElement>('[data-sel="' + sel.kind + "|" + sel.id + '"]');
    if (b) { b.focus(); if (typeof b.scrollIntoView === "function") b.scrollIntoView({ block: "nearest" }); }
  }

  /** the buttons of the list follow the selection and show which parts have colour changes of their own */
  private refreshParts(): void {
    this.treeBox.querySelectorAll<HTMLButtonElement>("button.uitem").forEach((b) => {
      const [kind, ...rest] = (b.dataset.sel ?? "").split("|");
      const id = rest.join("|");
      const on = !!this.selection && this.selection.kind === kind && this.selection.id === id;
      b.classList.toggle("on", on);
      b.setAttribute("aria-selected", String(on));
      const n = kind === "unit" ? this.unitChanged(id) : 0;
      const base = b.dataset.label ?? (b.dataset.label = b.textContent ?? "");
      b.textContent = n ? base + " (" + n + " changed)" : base;
    });
  }

  /** the families of one unit, built when first needed and kept (a colour set on a part stays while another is selected) */
  private unitFamilies(u: FusionColourUnit): HTMLElement {
    let wrap = this.unitRows.get(u.id);
    if (wrap) return wrap;
    wrap = el("div", "unitfams");
    if (u.shared > 0) wrap.appendChild(el("div", "small", "Shares " + u.shared + " of its " + u.texels + " texels with another part: a private copy is made when you recolour it."));
    if (!u.groups.length) wrap.appendChild(el("div", "small", "No coloured texels."));
    for (const g of u.groups) wrap.appendChild(this.groupRow(u.id, g, this.unitPicks, u.label));
    this.unitRows.set(u.id, wrap);
    return wrap;
  }

  private paintSelection(): void {
    this.selBox.textContent = "";
    const sel = this.selection;
    if (!sel) { this.selBox.append(el("div", "small", "Nothing selected.")); this.refreshParts(); return; }
    const head = el("div", "row");
    head.append(el("b", "grow", selectionPath(sel, (pid) => this.pieceName(pid), this.units)));
    const wider = widen(sel);
    if (wider) {
      const w = el("button", "mini", "Whole piece"); w.type = "button";
      w.title = "Select the whole piece (every part of it)";
      w.onclick = () => { this.select(wider, true); };
      head.append(w);
    }
    const none = el("button", "mini", "Clear"); none.type = "button";
    none.onclick = () => { this.select(null, true); };
    head.append(none);
    this.selBox.append(head);
    if (sel.kind === "unit") {
      const u = this.units.find((x) => x.id === sel.id);
      if (u) this.selBox.append(this.unitFamilies(u));
    } else {
      this.selBox.append(el("div", "small", "The whole piece: its colours are in the piece's card below (a part's own colour wins over it)."));
    }
    this.refreshParts();
  }

  /** select a unit or a whole piece (null = nothing): the 3D view lights it, a piece opens its card */
  private select(sel: Selection | null, say: boolean): void {
    this.selection = sel;
    if (sel && sel.kind === "piece") this.openCard(sel.id);
    this.paintSelection();
    if (this.d.shown() === this.model) this.previewSoon();
    if (say) this.notify.say("ok", sel ? "Selected " + selectionPath(sel, (pid) => this.pieceName(pid), this.units) + ". The 3D view lights it." : "Nothing is selected now.");
  }

  /** a click on the 3D model hit face `face` of bone `bone`: select the unit it belongs to (an island by its faces, else the bone's own mesh); a piece that is one unit is selected as the piece. Returns the words of the selection, or null when the bone has no unit. */
  selectAtBone(bone: number, face: number | null): string | null {
    const mine = this.units.filter((u) => u.bone === bone);
    if (!mine.length) return null;
    const hit = mine.find((u) => u.island > 0 && face !== null && (u.faces ?? []).includes(face)) ?? mine.find((u) => u.island === 0) ?? mine[0];
    if (!hit) return null;
    const unit: Selection = { kind: "unit", id: hit.id };
    const sel: Selection = onlyUnit(this.unitGroups, hit.piece) ? { kind: "piece", id: hit.piece } : sameSelection(this.selection, unit) ? { kind: "piece", id: hit.piece } : unit;
    this.select(sel, false);
    return selectionPath(sel, (pid) => this.pieceName(pid), this.units);
  }

  // ---- the 3D view

  /** words (and the busy action) to finish once the 3D view shows what was asked; a view that never answers ends them with an error */
  private setPending(ok: string, h: ActionHandle | null): void {
    if (this.pending) { window.clearTimeout(this.pending.timer); this.pending.h?.finish(); }
    const timer = window.setTimeout(() => {
      const p = this.pending;
      if (!p) return;
      this.pending = null;
      if (p.h) p.h.fail("The 3D view did not finish showing it. Try again.");
      else this.notify.say("error", "The 3D view did not finish showing it. Try again.");
    }, 20000);
    this.pending = { ok, h, timer };
  }

  private flush(): void {
    const p = this.pending;
    if (!p) return;
    window.clearTimeout(p.timer);
    this.pending = null;
    if (p.h) p.h.ok(p.ok); else this.notify.say("ok", p.ok);
  }

  private failPending(text: string): void {
    const p = this.pending;
    if (!p) { this.notify.say("error", text); return; }
    window.clearTimeout(p.timer);
    this.pending = null;
    if (p.h) p.h.fail(text); else this.notify.say("error", text);
  }

  /** the colours the pickers hold now, live: one frame later (a colour picker fires many times a second) */
  private previewSoon(): void {
    if (this.frame) return;
    this.frame = window.requestAnimationFrame(() => { this.frame = 0; void this.preview(); });
  }

  /** the 3D window loaded a model (a new page): put the colours the pickers hold on it again */
  viewerLoaded(): void { this.previewSoon(); }

  private async preview(): Promise<void> {
    if (await this.previewNow()) this.flush();
  }

  /** true = the view shows what the pickers hold (or there is nothing to show); false = a reload is on its way and viewerLoaded() comes back */
  private async previewNow(): Promise<boolean> {
    const model = this.model;
    if (!model || !this.picks.length) return true;
    if (this.d.shown() !== model) {                                // a variation is on show: live colour is for the model itself
      if (this.backToOriginal) { this.backToOriginal = false; this.d.show(model); return false; }   // the 3D view loads, viewerLoaded() puts the colours on
      return true;
    }
    this.backToOriginal = false;
    const v = await this.waitViewer();
    if (!v) { this.failPending("The 3D view is not ready. Try again in a moment."); return false; }
    if (this.d.shown() !== model) return false;
    if (this.liveIn !== v.model && !this.chosen().length && !this.selection) return true;   // this 3D window shows the original sheet and nothing is changed or selected: nothing to do
    const err = await this.ensureLive(model);
    if (err !== null) { this.failPending("Live colour is not available: " + err); return false; }
    const ld = this.liveData;
    if (!ld || ld.model !== model || this.model !== model) return false;
    if (this.liveIn !== v.model) {                                 // the 3D window loaded the model again: its sheet is the original one
      if (!v.setSheet(ld.data.uvs, ld.sheet.pixels, ld.data.width, ld.data.height)) return false;
      this.liveIn = v.model;
    }
    // order: the units that are back to their own colours (the piece shows through), then the pieces, then the units that are changed (a unit's colour wins over its piece's)
    const isChanged = (p: Pick): boolean => p.input.value.toLowerCase() !== hex(p.group.mean);
    const put = (p: Pick, colour: boolean): void => {
      const live = matchGroup(ld.sheet.groupsOf(p.piece), p.group.mean);
      if (live) ld.sheet.set(p.piece, live.id, colour ? rgbOf(p.input.value) : null);
    };
    for (const p of this.unitPicks) if (!isChanged(p)) put(p, false);
    for (const p of this.picks) put(p, isChanged(p));
    for (const p of this.unitPicks) if (isChanged(p)) put(p, true);
    v.setSheet(null, ld.sheet.view(this.litId()), ld.data.width, ld.data.height);
    return true;
  }

  private async waitViewer(): Promise<ViewerHandle | null> {
    for (let i = 0; i < 60; i++) {
      const v = this.d.viewer();
      if (v && v.ready && v.model) return v;
      await new Promise<void>((r) => { window.setTimeout(r, 100); });
    }
    return null;
  }

  /** the helper's sheet data of the model (fetched once); null = ready, else the plain reason it is not */
  private async ensureLive(model: string): Promise<string | null> {
    if (!model) return "no model";
    if (this.liveData && this.liveData.model === model) return null;
    if (!this.liveFetch) this.liveFetch = this.fetchLive(model).finally(() => { this.liveFetch = null; });
    return this.liveFetch;
  }

  private async fetchLive(model: string): Promise<string | null> {
    try {
      const data = await this.d.api<FusionColourLiveReply>("/api/colourlive?model=" + encodeURIComponent(model));
      const bytes = Uint8Array.from(atob(data.png), (c) => c.charCodeAt(0));
      const bmp = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
      const cv = document.createElement("canvas");
      cv.width = data.width; cv.height = data.height;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("no 2d canvas");
      ctx.drawImage(bmp, 0, 0);
      const px = ctx.getImageData(0, 0, data.width, data.height).data;
      const sheet = new LiveColour(px, data.width, data.height, data.pieces, (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), data.units ?? {});
      this.liveData = { model, data, sheet };
      this.liveIn = null;
      return null;
    } catch (e) {
      return reasonOf(e);
    }
  }

  // ---- colours as text (export / import: fusion-lab-colour-io.ts): the page gives the families and the one way to paint

  private ioHost(): FusionColourIoHost {
    return { families: () => this.ioFamilies(), variationNames: () => this.variations.map((v) => v.name), paint: (name, matched) => this.ioPaint(name, matched) };
  }

  /** every colour family by its words: a whole piece's families, then the families of each part of a piece that has several parts (a piece with one part is the same paint) */
  private ioFamilies(): (KnownFamily & { hex: string })[] {
    const out: (KnownFamily & { hex: string })[] = [];
    for (const p of this.picks) out.push({ piece: this.cardInfo(p.card).label, part: WHOLE_PIECE, family: p.group.name, id: "p|" + p.piece + "|" + p.group.id, hex: p.input.value });
    for (const g of this.unitGroups) {
      if (g.units.length < 2) continue;
      for (const u of g.units) for (const f of u.groups) {
        const pick = this.unitPicks.find((q) => q.piece === u.id && q.group.id === f.id);
        out.push({ piece: this.cardInfo(g.piece).label, part: u.label, family: f.name, id: "u|" + u.id + "|" + f.id, hex: pick ? pick.input.value : hex(f.mean) });
      }
    }
    return out;
  }

  /** the swatch an io id names ("p|<piece>|<family id>" or "u|<unit id>|<family id>"); a unit's families are built when first needed */
  private ioPick(id: string): Pick | null {
    const [kind, owner, gid] = id.split("|");
    if (kind === "p") return this.picks.find((q) => q.piece === owner && String(q.group.id) === gid) ?? null;
    const u = this.units.find((x) => x.id === owner);
    if (!u) return null;
    this.unitFamilies(u);
    return this.unitPicks.find((q) => q.piece === owner && String(q.group.id) === gid) ?? null;
  }

  /** the original colours, the matched ones on top, saved as a variation (the same path as Make variation) */
  private async ioPaint(name: string, matched: readonly MatchedColour[]): Promise<string> {
    if (!this.model) return "choose a torso first";
    const targets = matched.map((m) => ({ pick: this.ioPick(m.id), rgb: m.rgb }));
    this.picks.forEach((p) => { this.setInput(p, rgbOf(hex(p.group.mean))); });
    this.unitPicks.forEach((p) => { this.setInput(p, rgbOf(hex(p.group.mean))); });
    for (const t of targets) if (t.pick) this.setInput(t.pick, t.rgb);
    this.sel = -1; this.link = null; this.markSuggest(false); this.changed();
    if (!this.chosen().length) return "same";
    const before = this.variations;
    await this.apply(name, []);
    return this.variations !== before ? "saved" : "the helper did not save it";
  }

  /** nothing selected (Escape, a click on empty space in the 3D view, the Clear button); true when something was selected */
  clearSelection(): boolean {
    if (!this.selection) return false;
    this.select(null, true);
    return true;
  }

  // ---- variations

  private paintVariations(): void {
    this.varsBox.textContent = "";
    this.varBadge.textContent = String(this.variations.length);
    const model = this.model;
    if (!model) return;
    this.varsBox.appendChild(el("div", "small", this.variations.length ? "Variations of " + model + ":" : "No variations of " + model + " yet. Change a colour, give it a name and press Make variation."));
    const orig = el("div", "row");
    const origBtn = el("button", "mini", "Show the original"); origBtn.type = "button"; origBtn.onclick = () => { this.showOriginal(origBtn); };
    orig.append(el("span", "grow", "The original colours"), origBtn);
    this.varsBox.appendChild(orig);
    for (const v of this.variations) {
      const r = el("div", "row var");
      r.appendChild(el("span", "grow t", v.name));
      r.appendChild(el("span", "small", v.changes.length + (v.changes.length === 1 ? " change" : " changes")));
      const show = el("button", "mini", "Show"); show.type = "button";
      show.onclick = () => {
        const h = this.notify.begin("show:" + v.id, "Showing variation '" + v.name + "'...", [show]);
        if (!h) return;
        this.setPending("Variation '" + v.name + "' is on show.", h);
        this.d.show(v.id);
      };
      const del = el("button", "mini", "Delete"); del.type = "button";
      del.onclick = () => {
        void this.notify.run("delvar:" + v.id, "Deleting variation '" + v.name + "'...", [del], () => this.d.api<FusionVariationListReply>("/api/variations/delete", { model, slug: v.slug }), {
          ok: (x) => { this.variations = x.variations; this.paintVariations(); return "Deleted variation '" + v.name + "'."; },
          problem: (x) => (x.ok === false ? "The variation was not deleted: " + (x.error ?? "the helper said no.") : null),
          fail: (e) => "The variation was not deleted: " + reasonOf(e),
        });
      };
      r.append(show, del);
      this.varsBox.appendChild(r);
    }
  }
}
