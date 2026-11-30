// Fusion Lab (dev page). Talks to tools/fusion_lab_server.py on localhost:8791, which runs ~/dw3-fusion/tools/fuse.py.
// A body with nine clickable pieces: the torso Digimon gives the skeleton and every move; each other piece can come from any Digimon.
// An empty piece keeps the torso Digimon's own. The pure rules are in fusion-lab-logic.ts and fusion-lab-pieces.ts.
import type {
  FusionBattleReply, FusionBossBalance, FusionBossInfo, FusionBossDeleteReply, FusionBossReply, FusionBossTuneReply, FusionBossesReply, FusionBossThemeReply, FusionStage, FusionThemeInfo, FusionThemesReply, FusionStagesReply, FusionBuildReply, FusionCandidate, FusionCheckReply, FusionCandidatesReply,
  FusionFavorite, FusionFavoritesReply, FusionBodyFactsReply, FusionHasReply, FusionLabBody, FusionLabRecipe, FusionModelsReply, FusionNote, FusionPieceInfo,
  FusionPieceView, FusionRandomReply, FusionSkeleton, FusionSubtreeReply, FusionSuggestReply, FusionVariationBody, FusionVariationListReply,
} from "./types/fusion-lab.js";
import { SIZE_MAX, SIZE_MIN, choicesFromOps, emptyChoices, isAddBonesOp, opLabel, opsFromChoices, withSize } from "./fusion-lab-pieces.js";
import type { AddBonesOp, BuildOp, OwnRow, PartKind, PieceChoice, PieceChoices, RecipeOp, Side, SwapOp } from "./fusion-lab-pieces.js";
import { addAddOp, addBonesOp, addOwn, addPieceIdOf, addSwap, addWords, copyAdd, copyOp, copyOwn, nestedWords, ownBonesOp, ownOpsOf, ownWords, parentsOf, pieceIdOf, removeSwap, rootOf, setAddSize, setOwnSize, setSwapSize, splitOps, swapOp, swapWords, twinOf } from "./fusion-lab-swap.js";
import { FusionSwapDialog } from "./fusion-lab-swapdlg.js";
import type { SwapPreset } from "./fusion-lab-swapdlg.js";
import { FusionGallery } from "./fusion-lab-gallery-ui.js";
import { BodyChips } from "./fusion-lab-bodychips.js";
import { buildBodyIndex } from "./fusion-lab-bodygroups.js";
import { baseSetFor, donorSideFor, isPartKind, KIND_CHIPS, SWAP_CHIPS } from "./fusion-lab-gallery.js";
import type { BasePart, GalleryCard } from "./fusion-lab-gallery.js";
import { bossListFailed, bossListOf } from "./fusion-lab-boss-file.js";
import type { BossList } from "./fusion-lab-boss-file.js";
import { FusionLibrary } from "./fusion-lab-library.js";
import type { LibEntry } from "./fusion-lab-library.js";
import { FusionBossForm } from "./fusion-lab-bossform.js";
import type { BossData } from "./fusion-lab-bossform.js";
import { moreNamesWords, nameWarning } from "./fusion-lab-library-logic.js";
import type { LibApiBody } from "./fusion-lab-library-logic.js";
import {
  DOLL, SIDE_NOTE, carryOverToTorso, clearPiece, copyToOtherSide, donorSideWords, donorState, isEmptyRecipe,
  matchEntries, nounOf, otherSide, otherSideId, saveHeadingWords, sizeWords, topUsable, torsoMisfits,
} from "./fusion-lab-logic.js";
import type { DollCell, DonorEntry, HasMap } from "./fusion-lab-logic.js";
import { FusionHand } from "./fusion-lab-hand.js";
import { FusionColour } from "./fusion-lab-colour.js";
import { initFold } from "./fusion-lab-fold.js";
import { FusionNotify } from "./fusion-lab-notify.js";
import { boneRange } from "./fusion-lab-colour-names.js";
import type { ViewerHandle } from "./fusion-lab-colour.js";
import { cleanSource, knownSet, suggestNames } from "./fusion-lab-names.js";
import { LiveSize, chainsOfSet } from "./fusion-lab-size.js";
import type { LowestFn, SizeModel, SizePieces } from "./fusion-lab-size.js";

const API = "http://localhost:8791";

/** a page element the HTML must have: found by id and checked to be the kind the code uses (a missing one stops the page loudly) */
function elOf<T extends HTMLElement>(id: string, kind: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof kind)) throw new Error("fusion-lab.html has no " + kind.name + " with id " + id);
  return e;
}
const helperNote = elOf("helper", HTMLSpanElement);
const randomBtn = elOf("random", HTMLButtonElement);
const randomWhy = elOf("randomWhy", HTMLDivElement);
const gridBox = elOf("grid", HTMLDivElement);
const sideNote = elOf("sideNote", HTMLParagraphElement);
const buildBtn = elOf("build", HTMLButtonElement);
const veil = elOf("veil", HTMLDivElement);
const veilNote = elOf("veilNote", HTMLSpanElement);
const staleBox = elOf("stale", HTMLSpanElement);
const step4Hint = elOf("step4Hint", HTMLElement);
const statusBox = elOf("status", HTMLSpanElement);
const problemsBox = elOf("problems", HTMLDivElement);
const errorBox = elOf("error", HTMLDivElement);
const summaryBox = elOf("summary", HTMLDivElement);
const rawBox = elOf("raw", HTMLPreElement);
const battleBtn = elOf("battleBtn", HTMLButtonElement);
const battleBox = elOf("battle", HTMLDivElement);
const rookieNote = elOf("rookieNote", HTMLParagraphElement);
const favNameInput = elOf("favName", HTMLInputElement);
const nameIdeas = elOf("nameIdeas", HTMLSpanElement);
const moreNamesBtn = elOf("moreNames", HTMLButtonElement);
const saveBtn = elOf("save", HTMLButtonElement);
const saveMsg = elOf("saveMsg", HTMLSpanElement);
const nameWarnBox = elOf("nameWarn", HTMLDivElement);
const toStep4Btn = elOf("toStep4", HTMLButtonElement);
const resIdBox = elOf("resId", HTMLSpanElement);
const viewer = elOf("viewer", HTMLIFrameElement);
const picker = elOf("picker", HTMLDialogElement);
const pickTitle = elOf("pickTitle", HTMLHeadingElement);
const pickNote = elOf("pickNote", HTMLDivElement);
const pickList = elOf("pickList", HTMLDivElement);
const pickSearch = elOf("pickSearch", HTMLInputElement);
const pickItems = elOf("pickItems", HTMLUListElement);
const pickBodyHost = elOf("pickBody", HTMLDivElement);
/** the body-type buttons above the Digimon list: one click shows only Humanoid, Beast, Dragon ... */
const pickBody = new BodyChips(pickBodyHost, () => paintList());
const pickSide = elOf("pickSide", HTMLDivElement);
const pickClose = elOf("pickClose", HTMLButtonElement);
const torsoBox = elOf("torsoBox", HTMLDivElement);
const editorBox = elOf("editor", HTMLDivElement);
const editorEmpty = elOf("editorEmpty", HTMLParagraphElement);
const liveBox = elOf("live", HTMLDivElement);
const libCount = elOf("libCount", HTMLSpanElement);
const nameEcho = elOf("nameEcho", HTMLElement);
const msgLine = elOf("msg", HTMLDivElement);
const msgText = elOf("msgText", HTMLSpanElement);

/** THE feedback of the page (fusion-lab-notify.ts): notify.say / notify.begin / notify.run tell the player what is happening, what happened and what went wrong */
const libMsgLine = elOf("libMsg", HTMLDivElement);
const libMsgText = elOf("libMsgText", HTMLSpanElement);
// one message line for the page, and the same words inside the Library drawer (it covers the page line while it is open)
const notify = new FusionNotify({ show: (kind, text) => { msgLine.className = "msgline " + kind; msgText.textContent = text; libMsgLine.className = "msgline " + kind; libMsgText.textContent = text; } });

interface LastBuild { model: string; recipe: FusionLabRecipe; key: string; }
const TORSO = "torso";
let entries: DonorEntry[] = [];
let entryById = new Map<string, DonorEntry>();
let has: HasMap = {};
let baseId: string | null = null;  // the torso Digimon
let choices: PieceChoices = emptyChoices();
let swaps: SwapOp[] = [];          // the swaps by bones (fusion-lab-swap.ts): torso bones <- donor bones
let owns: OwnRow[] = [];           // the torso's own bone sets with a size and no donor ("Only change its size")
let adds: AddBonesOp[] = [];       // donor bone sets hung on a torso bone as new pieces ("Add here")
let lastBuild: LastBuild | null = null;
let reuseOut: string | null = null; // a re-opened favourite is rebuilt under its own id
let building = false;
const views = new Map<string, FusionPieceView>();
/** the editor of one piece (the controls that open when the piece is picked): its box, the line under its title and the button that opens the Digimon picker */
interface EditorParts { box: HTMLDivElement; sub: HTMLSpanElement; choose: HTMLButtonElement; }
const editors = new Map<string, EditorParts>();
let selected: string | null = null;     // the piece whose editor is open
/** the order of the piece list (the torso has its own card above it) */
const LIST_ORDER: readonly string[] = ["head", "arms-left", "arms-right", "legs-left", "legs-right", "tail", "wings-left", "wings-right"];
const candCache = new Map<string, Promise<FusionCandidate[]>>();
/** the pseudo cell of the "Mark pieces by hand" picker (no slot: any Digimon can be opened) */
const MARK_CELL: DollCell = { id: "mark", label: "Mark pieces by hand", col: 1, row: 1, slot: null };
const SWAP_CELL: DollCell = { id: "swap", label: "Swap by bones", col: 1, row: 1, slot: null };
const TORSO_CELL: DollCell = DOLL.find((c) => c.id === TORSO) ?? MARK_CELL;

async function api<T>(path: string, body?: FusionLabBody | FusionVariationBody | { model: string } | LibApiBody | { model: string; piece: string; bones: number[] | null }): Promise<T> {
  const r = await fetch(API + path, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {});
  // ETS item 40: the helper server's JSON is given its type once, here, in one small function; every caller names the reply it expects
  return r.json() as Promise<T>;
}

// ETS item 42: a caught value is unknown; the instanceof check is the narrowing
function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }

/** a piece's name for the message line: a card's own label, a swap row's words, else "This piece" */
function pieceLabel(id: string): string { return views.get(id)?.cell.label ?? swapLabel(id) ?? "This piece"; }

function nameOf(id: string | null): string { return id ? (entryById.get(id)?.name ?? id) : ""; }
function blockedOf(id: string | null): string | null { return id ? (entryById.get(id)?.blocked ?? null) : null; }
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// ---- parts the helper finds on a model (cached: a model never changes under its id, except a rebuilt favourite)
function loadCands(model: string, kind: PartKind, side: Side | null): Promise<FusionCandidate[]> {
  const paired = kind === "arms" || kind === "legs" || kind === "wings";
  const key = model + "|" + kind + "|" + (paired ? (side ?? "") : "");
  const hit = candCache.get(key);
  if (hit) return hit;
  const p = api<FusionCandidatesReply>("/api/candidates?model=" + encodeURIComponent(model) + "&kind=" + kind + (side ? "&side=" + side : ""))
    .then((d) => { if (d.error) throw new Error(d.error); return d.candidates; });
  candCache.set(key, p);
  p.catch(() => { candCache.delete(key); });
  return p;
}

const KEYWORD_CHAINS: readonly string[] = ["upper", "lower", "top", "bottom"];

/** the chain this card will build with: the one picked, else the only candidate; null = still to be picked */
function effChain(chain: string | null, cands: FusionCandidate[] | null): string | null {
  if (!cands) return chain;
  const only = cands[0];
  if (cands.length === 1 && only) return only.spec;
  if (chain && (cands.some((c) => c.spec === chain) || KEYWORD_CHAINS.includes(chain))) return chain;
  return null;
}

function candOf(cands: FusionCandidate[] | null, chain: string | null): FusionCandidate | undefined {
  return cands && chain ? cands.find((c) => c.spec === chain) : undefined;
}

// ---- notes: what the helper said, in plain words, per piece
const emptyInfo = (): FusionPieceInfo => ({ baseCands: null, donorCands: null, locked: null, canAdd: false, notes: [] });

/** this card ADDS its piece (the torso has none): known once the torso's parts were read, before that what a saved favourite said */
function isAddCard(v: FusionPieceView, ch: PieceChoice): boolean { return v.info.baseCands !== null ? v.info.canAdd : ch.add === true; }

function trustText(who: string, c: FusionCandidate): string {
  const why = c.reasons.length ? [...new Set(c.reasons)].join("; ") : "the tool is not sure this is the right part";
  return `${who}: ${why}. You can still use it, but the result may look wrong.`;
}

function notesOf(v: FusionPieceView): FusionNote[] {
  const slot = v.cell.slot, ch = choices[v.cell.id];
  if (!slot || !ch || !ch.donor) return [];
  const out: FusionNote[] = [...v.info.notes];
  const { baseCands, donorCands } = v.info;
  if (baseCands && baseCands.length > 1 && !effChain(ch.baseChain, baseCands)) out.push({ level: "block", text: "Choose which torso part this replaces." });
  if (donorCands && donorCands.length > 1 && !effChain(ch.donorChain, donorCands)) out.push({ level: "block", text: "Choose which part of " + nameOf(ch.donor) + " to use." });
  const bc = candOf(baseCands, effChain(ch.baseChain, baseCands)), dc = candOf(donorCands, effChain(ch.donorChain, donorCands));
  if (bc && !bc.trusted) out.push({ level: "warn", text: trustText("Torso part", bc) });
  if (dc && !dc.trusted) out.push({ level: "warn", text: trustText(nameOf(ch.donor) + " part", dc) });
  if (bc && bc.by_hand) out.push({ level: "info", text: "Torso part: set by hand." });
  if (dc && dc.by_hand) out.push({ level: "info", text: nameOf(ch.donor) + " part: set by hand." });
  if (bc) for (const lim of bc.limits) out.push({ level: "block", text: "This torso cannot take this piece: " + lim });
  return out;
}

function chainSelect(label: string, cands: FusionCandidate[], value: string | null, onPick: (spec: string | null) => void): HTMLLabelElement {
  const wrap = el("label", undefined, label);
  const sel = el("select");
  const none = el("option", undefined, "pick one"); none.value = ""; sel.appendChild(none);
  for (const c of cands) {
    const o = el("option");
    o.value = c.spec;
    const where = c.index === 0 ? "highest" : c.index === cands.length - 1 ? "lowest" : "middle";
    o.textContent = (c.trusted ? "" : "(not sure) ") + where + " on the body, " + c.text;
    sel.appendChild(o);
  }
  sel.value = value ?? "";
  sel.onchange = () => onPick(sel.value || null);
  wrap.appendChild(sel);
  return wrap;
}

// ---- the cards
function actionButton(text: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", "mini", text); b.type = "button"; b.onclick = onClick; return b;
}

function requireView(id: string): FusionPieceView {
  const v = views.get(id);
  if (!v) throw new Error("no card " + id);
  return v;
}

function render(v: FusionPieceView): void {
  const id = v.cell.id, slot = v.cell.slot, ch = choices[id];
  v.nameEl.textContent = v.cell.label;
  v.notesEl.textContent = ""; v.chainsEl.textContent = ""; v.actsEl.textContent = "";
  v.el.classList.remove("has", "bad", "locked");
  if (id === TORSO) {
    v.donorEl.textContent = baseId ? nameOf(baseId) : "Choose a torso";
    v.howEl.textContent = baseId ? "Gives the skeleton and every move." : "Every other piece hangs on it.";
    const blocked = blockedOf(baseId);
    if (blocked) { v.notesEl.appendChild(el("div", "err", "This torso cannot be fused: " + blocked)); v.el.classList.add("bad"); }
    return;
  }
  if (!slot || !ch) return;
  const notes = notesOf(v);
  if (ch.donor) {
    v.el.classList.add("has");
    v.donorEl.textContent = nameOf(ch.donor);
    const adding = isAddCard(v, ch);
    v.howEl.textContent = [(adding ? "added: " : "") + (donorSideWords(slot, ch) ?? (adding ? "its " + nounOf(slot.kind) : "")), sizeWords(ch.size)].filter((t) => t).join(", ");
    if (blockedOf(ch.donor)) notes.push({ level: "block", text: "Cannot be fused: " + blockedOf(ch.donor) });
    if (notes.some((n) => n.level === "block")) v.el.classList.add("bad");
    const baseCands = v.info.baseCands, donorCands = v.info.donorCands;
    if (baseCands && baseCands.length > 1) {
      v.chainsEl.appendChild(chainSelect("Torso part it replaces", baseCands, effChain(ch.baseChain, baseCands), (spec) => { setChoice(id, { baseChain: spec }); }));
    }
    if (donorCands && donorCands.length > 1) {
      v.chainsEl.appendChild(chainSelect("Part of " + nameOf(ch.donor) + " to use", donorCands, effChain(ch.donorChain, donorCands), (spec) => { setChoice(id, { donorChain: spec }); }));
    }
    const other = otherSideId(id);
    if (other && slot.side) { const cb = actionButton("Copy to " + otherSide(slot.side), () => { /* set below */ }); cb.onclick = () => { copySide(id, other, cb); }; v.actsEl.appendChild(cb); }
    v.chainsEl.appendChild(sizeControl(id, ch.size ?? null));
    v.actsEl.appendChild(actionButton("See in 3D", () => { void lookAt(v.cell, ch.donor ?? "", ch.donorSide, ch); }));
    v.actsEl.appendChild(actionButton(adding ? "Remove" : "Clear", () => { void clearOne(id); }));
  } else if (v.info.canAdd) {
    v.donorEl.textContent = "Add one";
    v.howEl.textContent = `${nameOf(baseId)} has no ${slot.kind === "wings" ? (slot.side ? `${slot.side} wing` : "wings") : nounOf(slot.kind)}. You can add one from another Digimon.`;
  } else if (v.info.locked) {
    v.el.classList.add("locked");
    v.donorEl.textContent = "Not available";
    v.howEl.textContent = "";
    notes.push({ level: "info", text: v.info.locked });
  } else {
    v.donorEl.textContent = baseId ? "Torso's own" : "Pick a torso first";
    const own = sizeWords(ch.size);
    v.howEl.textContent = baseId ? (own ? own.charAt(0).toUpperCase() + own.slice(1) + ". " : "") + "You can take it from another Digimon, or only change its size." : "";
    if (baseId) v.chainsEl.appendChild(sizeControl(id, ch.size ?? null));
    const other = otherSideId(id);
    if (baseId && other && slot.side) { const cb = actionButton("Copy to " + otherSide(slot.side), () => { /* set below */ }); cb.onclick = () => { copySide(id, other, cb); }; v.actsEl.appendChild(cb); }
  }
  for (const n of notes) v.notesEl.appendChild(el("div", n.level === "block" ? "err" : n.level === "warn" ? "warn" : "small", n.text));
  const ed = editors.get(id);
  if (ed) {
    const how = v.howEl.textContent ?? "";
    ed.sub.textContent = ch.donor ? [v.donorEl.textContent, how].filter((t) => t).join(": ") : how || (v.donorEl.textContent ?? "");
    ed.choose.hidden = !baseId || (!ch.donor && v.info.locked !== null);
    ed.choose.textContent = ch.donor ? "Change part" : v.info.canAdd ? "Add one: pick a part" : "Pick a part";
  }
}

/** keep the size of a piece (a card id, or "piece-N" for a swap by bones); false when there is no such piece */
function storeSize(id: string, size: number | null): boolean {
  if (id.startsWith("add-")) {
    const i = adds.findIndex((o) => addPieceIdOf(o) === id);
    const old = adds[i];
    if (!old) return false;
    adds = adds.map((o, k) => (k === i ? setAddSize(old, size) : o));
    return true;
  }
  if (id.startsWith("piece-")) {
    const i = swaps.findIndex((o) => swapIdOf(o) === id);
    const old = swaps[i];
    if (old) { swaps = swaps.map((o, k) => (k === i ? setSwapSize(old, size) : o)); return true; }
    const j = owns.findIndex((o) => ownIdOf(o) === id);
    const row = owns[j];
    if (!row) return false;
    owns = owns.map((o, k) => (k === j ? setOwnSize(row, size) : o));
    return true;
  }
  const old = choices[id];
  if (!old) return false;
  choices = { ...choices, [id]: withSize(old, size) };
  return true;
}

/** the size of a piece: a slider and a number (percent of the automatic size), Auto puts it back. Only the final value re-draws the cards, so a drag is not interrupted. */
function sizeControl(id: string, size: number | null): HTMLLabelElement {
  const box = el("label", "size");
  const pct = Math.round((size ?? 1) * 100);
  const text = el("span", undefined, "Size");
  const range = el("input"); range.type = "range"; range.min = String(SIZE_MIN * 100); range.max = String(SIZE_MAX * 100); range.step = "5"; range.value = String(pct);
  const num = el("input", "num"); num.type = "number"; num.min = String(SIZE_MIN * 100); num.max = String(SIZE_MAX * 100); num.step = "5"; num.value = String(pct);
  num.setAttribute("aria-label", "Size in percent");
  const unit = el("span", "small", size === null ? "% (automatic)" : "%");
  const set = (value: number, final: boolean): void => {
    if (!Number.isFinite(value)) return;
    const f = Math.min(SIZE_MAX, Math.max(SIZE_MIN, value / 100));
    if (!storeSize(id, f)) return;
    range.value = String(Math.round(f * 100)); if (document.activeElement !== num) num.value = String(Math.round(f * 100));
    unit.textContent = Math.abs(f - 1) < 1e-9 ? "% (automatic)" : "%";
    liveSize(id, f);
    if (final) { refreshStatus(); notify.say("ok", pieceLabel(id) + (Math.abs(f - 1) < 1e-9 ? ": size back to automatic. Not built yet." : ": size " + Math.round(f * 100) + "%. Not built yet.")); }
  };
  range.oninput = () => { set(Number(range.value), false); };
  range.onchange = () => { set(Number(range.value), true); };
  num.onchange = () => { set(Number(num.value), true); };
  box.append(text, range, num, unit);
  if (size !== null) {
    const auto = el("button", "mini", "Auto"); auto.type = "button";
    auto.onclick = (ev) => { ev.preventDefault(); if (storeSize(id, null)) { liveSize(id, 1); refreshStatus(); notify.say("ok", pieceLabel(id) + ": size back to automatic. Not built yet."); } };
    box.appendChild(auto);
  }
  return box;
}

function buildCards(): void {
  gridBox.textContent = ""; torsoBox.textContent = "";
  const rank = (id: string): number => (id === TORSO ? -1 : LIST_ORDER.indexOf(id));
  for (const cell of [...DOLL].sort((x, y) => rank(x.id) - rank(y.id))) {
    const isTorso = cell.id === TORSO;
    const card = el("div", "piece" + (isTorso ? " torso" : ""));
    const pick = el("button", "pick"); pick.type = "button";
    const nameEl = el("span", "pname"), donorEl = el("span", "donor"), howEl = el("span", "how");
    const text = el("span", "t"); text.append(nameEl, donorEl, howEl);
    if (isTorso) pick.append(text, el("span", "chg", "Change")); else pick.append(el("span", "dot"), text);
    const notesEl = el("div", "notes"), chainsEl = el("div", "chains"), actsEl = el("div", "acts");
    const view: FusionPieceView = { cell, el: card, pick, nameEl, donorEl, howEl, notesEl, chainsEl, actsEl, info: emptyInfo(), token: 0 };
    views.set(cell.id, view);
    if (isTorso) {
      card.append(pick, notesEl);
      pick.onclick = () => { openPicker(cell); };
      torsoBox.appendChild(card);
    } else {
      card.appendChild(pick);
      pick.setAttribute("aria-pressed", "false");
      pick.onclick = () => { selectPiece(cell.id); };
      gridBox.appendChild(card);
      const box = el("div", "editor"); box.hidden = true;
      const head = el("div", "edhead"); const sub = el("span", "small");
      head.append(el("h4", undefined, cell.label), sub);
      const choose = el("button", "btn", "Pick a part"); choose.type = "button";
      choose.onclick = () => { void openGallery(cell); };
      const row = el("div", "row"); row.appendChild(choose);
      box.append(head, row, notesEl, chainsEl, actsEl);
      editorBox.appendChild(box);
      editors.set(cell.id, { box, sub, choose });
    }
    render(view);
  }
}

/** open the editor of one piece only (null = none); the list row shows which one */
function selectPiece(id: string | null): void {
  selected = id;
  for (const [pid, v] of views) if (pid !== TORSO) v.pick.setAttribute("aria-pressed", String(pid === id));
  for (const [pid, e] of editors) e.box.hidden = pid !== id;
  editorEmpty.hidden = id !== null;
}

// ---- reading the parts for a card (torso side and donor side)
async function refreshPiece(v: FusionPieceView): Promise<void> {
  const slot = v.cell.slot;
  if (!slot) { render(v); return; }
  v.token += 1;
  const token = v.token;
  const ch = choices[v.cell.id];
  const info = emptyInfo();
  v.info = info;
  render(v);
  if (!baseId) return;
  const kind = slot.kind;
  try {
    const bc = await loadCands(baseId, kind, slot.side);
    if (token !== v.token) return;
    info.baseCands = bc;
    if (!bc.length && (kind === "tail" || kind === "wings")) {
      // nothing to replace: a piece is ADDED (wings too on one side only: a torso with a wing on the other side takes this side alone)
      info.canAdd = true;
    } else if (!bc.length) info.locked = `${nameOf(baseId)} has no ${kind} to replace. Only a tail or wings can be added to a torso.`;
    else if (bc.every((c) => c.limits.length > 0)) info.locked = "This torso cannot take this piece: " + (bc[0]?.limits[0] ?? "it has a limit");
    if (info.locked && ch && ch.donor) info.notes.push({ level: "block", text: info.locked.replace(/\.$/, "") + ". Clear this piece or pick another torso." });
    if (ch && ch.donor) {
      const dside = slot.side ? (ch.donorSide ?? slot.side) : null;
      const dc = await loadCands(ch.donor, kind, dside);
      if (token !== v.token) return;
      info.donorCands = dc;
      if (!dc.length) info.notes.push({ level: "block", text: `The tool cannot find ${nameOf(ch.donor)}'s ${slot.side && dside ? dside + " " : ""}${nounOf(kind)} in its model, so it cannot be used.` });
    }
  } catch (e) {
    const why = errText(e);
    info.notes.push({ level: "block", text: why.startsWith("Marked by hand") ? why : "Could not read the parts: " + why });
  }
  render(v);
  refreshStatus();
}

async function refreshAll(): Promise<void> {
  const mis = baseId ? torsoMisfits(choices, nameOf(baseId), has[baseId]) : {};
  for (const [id, text] of Object.entries(mis)) { const v = views.get(id); if (v) { v.info = { ...emptyInfo(), notes: [{ level: "block", text }] }; render(v); } }
  render(requireView(TORSO));
  await Promise.all([...views.values()].map((v) => refreshPiece(v)));
  refreshStatus();
}

function setChoice(id: string, patch: Partial<PieceChoice>): void {
  const old = choices[id];
  if (!old) return;
  choices = { ...choices, [id]: { ...old, ...patch } };
  refreshStatus();
}

/** Copy to the other side: the donor piece, its size and its colour changes go to the other side (a side that keeps the torso's own makes the other keep it too), then the model is built again (only that piece is made new) */
function copySide(id: string, other: string, button: HTMLButtonElement): void {
  const words = pieceLabel(id) + " to " + pieceLabel(other);
  const h = notify.begin("copy:" + id, "Copying " + words + "...", [button]);
  if (!h) return;
  colour.carryTo(id, other);
  choices = copyToOtherSide(choices, id);
  afterChoicesChanged([other]).then(() => {
    if (lastBuild && !building && problems().length === 0) { h.ok("Copied " + words + ". Building again..."); void build(); }
    else { colour.dropCarry(); h.ok("Copied " + words + ". Not built yet."); }
  }).catch((e: unknown) => { colour.dropCarry(); h.fail("Could not copy " + words + ": " + errText(e)); });
}

/** True when a model was built before and nothing stops a new build now: a row action that changed the recipe then builds again by itself (the same as Swap and Copy do) */
function canRebuild(): boolean { return lastBuild !== null && !building && problems().length === 0; }

/** The one ending of every row action that changed the recipe (Remove, Copy of a size-only part): build again, or say it is not built yet */
function rebuildAfter(done: string): void {
  if (lastBuild && !building && lastBuild.key === JSON.stringify(recipe())) { notify.say("ok", done + " The model already matches the body."); return; }
  if (canRebuild()) { notify.say("working", done + " Building again..."); void build(); }
  else notify.say("ok", done + " Not built yet.");
}

/** Clear / Remove / "keep the torso's own piece": the piece goes back to the torso's own (an added piece is removed) */
async function clearOne(id: string): Promise<void> {
  const v = views.get(id), ch = choices[id];
  const adding = v && ch ? isAddCard(v, ch) : false;
  const label = pieceLabel(id);
  const choose = editors.get(id)?.choose;
  const h = notify.begin("piece:" + id, label + ": " + (adding ? "removing..." : "going back to the torso's own piece..."), choose ? [choose] : []);
  if (!h) return;
  try {
    choices = clearPiece(choices, id);
    await afterChoicesChanged([id]);
    const done = label + (adding ? ": removed." : ": back to the torso's own piece.");
    h.finish();
    rebuildAfter(done);
  } catch (e) { h.fail(label + ": could not change it: " + errText(e)); }
}

async function afterChoicesChanged(ids: string[]): Promise<void> {
  for (const id of ids) { const v = views.get(id); if (v) await refreshPiece(v); }
  refreshStatus();
}

// ---- the recipe and what stops a build
function recipe(): FusionLabRecipe {
  const eff: PieceChoices = {};
  for (const [id, ch] of Object.entries(choices)) {
    const v = views.get(id);
    if (v && ch.donor) {
      const { add: _was, ...plain } = ch;
      eff[id] = { ...plain, baseChain: effChain(ch.baseChain, v.info.baseCands), donorChain: effChain(ch.donorChain, v.info.donorCands), ...(isAddCard(v, ch) ? { add: true } : {}) };
    } else eff[id] = ch;
  }
  const ops: RecipeOp[] = [...opsFromChoices(eff, ownChainsOf), ...swaps, ...ownOpsOf(owns), ...adds];
  return { base: baseId, ops };
}

function problems(): string[] {
  const out: string[] = [];
  if (!baseId) out.push("Choose a torso.");
  else if (blockedOf(baseId)) out.push("Torso: " + blockedOf(baseId));
  if (isEmptyRecipe(choices) && !swaps.length && !ownOpsOf(owns).length && !adds.length) out.push("Take at least one piece from another Digimon, or change the size of one of the torso's own.");
  for (const cell of DOLL) {
    const v = views.get(cell.id), ch = choices[cell.id];
    if (!v || !ch || !ch.donor) continue;
    if (blockedOf(ch.donor)) out.push(cell.label + ": " + nameOf(ch.donor) + " cannot be fused.");
    for (const n of notesOf(v)) if (n.level === "block") out.push(cell.label + ": " + n.text);
  }
  return out;
}

// ---- name ideas: blends of the names of the Digimon in the fusion (see fusion-lab-names.ts)
let ideaKey = "";                 // the Digimon the shown ideas were made for
let ideaSeed = 0;
let ideaShown: string[] = [];     // every idea shown for this set of Digimon
let knownNames = knownSet([]);    // names of real Digimon, never suggested

/** names of the Digimon in the fusion: torso, then the head donor, then the other pieces */
function ideaSources(): string[] {
  const ids = [baseId, ...DOLL.map((c) => choices[c.id]?.donor ?? null)];
  const out: string[] = [];
  for (const id of ids) {
    const e = id ? entryById.get(id) : undefined;
    const n = e ? cleanSource(e.fusion ? e.name.replace(/\s*\([^)]*\)\s*$/, "") : e.name) : null;   // a fusion counts by its own name (the id in brackets goes)
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** what the shown ideas were made for: the Digimon names, or (none usable, a fusion on its own) the torso */
function ideaKeyNow(sources: readonly string[]): string { return sources.length ? sources.join("|") : "torso:" + (baseId ?? ""); }

function showIdeas(fresh: boolean): void {
  const sources = ideaSources();
  const key = ideaKeyNow(sources);
  if (fresh || key !== ideaKey) { ideaKey = key; ideaSeed = 1; ideaShown = []; } else ideaSeed++;
  const asked = sources.length > 0 || baseId !== null;           // a torso is chosen: the maker always gives four names
  let ideas = asked ? suggestNames({ sources, known: knownNames, seed: ideaSeed, count: 4, exclude: ideaShown }) : [];
  if (!ideas.length && ideaShown.length && asked) { ideaShown = []; ideas = suggestNames({ sources, known: knownNames, seed: ideaSeed, count: 4, exclude: [] }); }
  ideaShown.push(...ideas.map((s) => s.name));
  nameIdeas.textContent = "";
  for (const s of ideas) {
    const b = el("button", "btn idea", s.name);
    b.type = "button";
    b.onclick = () => { favNameInput.value = s.name; favNameInput.focus(); nameChanged(); notify.say("ok", "Name set to " + s.name + ". Press Save to library in Step 4 to keep it."); };
    nameIdeas.appendChild(b);
  }
  if (!ideas.length) nameIdeas.appendChild(el("span", "small", asked ? "No name ideas could be made: type your own name." : "Name ideas come from the Digimon in the fusion: choose a torso first."));
  moreNamesBtn.disabled = ideas.length === 0;
}

function refreshIdeas(): void {
  if (ideaKeyNow(ideaSources()) !== ideaKey) showIdeas(true);
}

/** the name box changed: the echo in Step 4, the warning for a real Digimon name, the Next button */
function nameChanged(): void {
  const name = favNameInput.value.trim();
  nameEcho.textContent = name || "not named yet";
  const warn = nameWarning(name, knownNames);
  nameWarnBox.textContent = warn ?? "";
  nameWarnBox.hidden = warn === null;
  favNameInput.setAttribute("aria-invalid", String(warn !== null));
  toStep4Btn.disabled = name === "" || warn !== null;
  refreshSaveWords();
}

/** the Save button says Save changes when this fusion is already in the Library */
function refreshSaveWords(): void {
  const inLib = lastBuild !== null && libData.favs.some((f) => f.model === lastBuild?.model);
  saveBtn.textContent = inLib ? "Save changes" : "Save to library";
}

function refreshStatus(): void {
  refreshIdeas();
  const p = problems();
  const key = JSON.stringify(recipe());
  const stale = !lastBuild || lastBuild.key !== key;
  buildBtn.disabled = building || p.length > 0;
  buildBtn.textContent = lastBuild ? "Rebuild" : "Build";
  staleBox.textContent = building ? "" : !lastBuild ? "Nothing built yet." : stale ? "The body changed since this model was built." : "This model matches the body.";
  staleBox.className = lastBuild && !stale ? "small" : "stale";
  step4Hint.textContent = saveHeadingWords(lastBuild !== null, lastBuild !== null && !stale);
  paintNotes(p);
  renderLive();
  nameChanged();
  bossForm.sync();
  for (const v of views.values()) render(v);
  renderSwaps();
}

/** the plain warnings under the Build bar: what stops a build first, then the pieces the tool is not sure about; the rest is in the piece's own editor */
function paintNotes(stops: string[]): void {
  const warns: string[] = [];
  for (const cell of DOLL) {
    const v = views.get(cell.id);
    if (!v) continue;
    for (const n of notesOf(v)) if (n.level === "warn") warns.push(cell.label + ": " + n.text);
  }
  const all = [...stops.map((t) => ({ t, cls: "note err" })), ...warns.map((t) => ({ t, cls: "note" }))];
  problemsBox.textContent = "";
  for (const n of all.slice(0, 3)) problemsBox.appendChild(el("div", n.cls, n.t));
  if (all.length > 3) problemsBox.appendChild(el("div", "small", "and " + (all.length - 3) + " more: open the piece in the list to read them."));
}

/** live counts of what the body has now (no build needed): pieces taken from other Digimon, sizes changed, colour families changed */
function renderLive(): void {
  const sizes = (): number => {
    let n = 0;
    for (const ch of Object.values(choices)) if (ch.size !== undefined && ch.size !== null && Math.abs(ch.size - 1) > 1e-9) n++;
    for (const o of [...swaps, ...adds, ...owns]) if (o.size !== undefined && Math.abs(o.size - 1) > 1e-9) n++;
    return n;
  };
  const pieces = Object.values(choices).filter((ch) => ch.donor).length + swaps.length + adds.length;
  const fams = colour.changedCount();
  const part = (label: string, n: number): HTMLSpanElement => { const sp = el("span", undefined, label + " "); sp.appendChild(el("b", undefined, String(n))); return sp; };
  liveBox.textContent = "";
  liveBox.append(part("Pieces from other Digimon", pieces), part("Sizes changed", sizes()), part("Colour families changed", fams));
}

// ---- swaps by bones: the rows under the body, the clicking window, copy to the other side
const swapRowsBox = elOf("swapRows", HTMLDivElement);
const parCache = new Map<string, number[]>();         // bone parents per model (to name a swap "piece-<first torso bone>")
const twinCache = new Map<string, Promise<{ side: Side | null; twin: number[] | null }>>();
let swapToken = 0;
let swapPicked: string | null = null;                 // the swap row a click on the 3D model picked

function swapIdOf(o: SwapOp): string | null {
  const par = baseId ? parCache.get(baseId) : undefined;
  return par ? pieceIdOf(par, o.base_bones) : null;
}
function ownIdOf(o: OwnRow): string | null {
  const par = baseId ? parCache.get(baseId) : undefined;
  return par ? pieceIdOf(par, o.base_bones) : null;
}

/** the torso parts (chain specs) an own piece card stands for: what the helper found on the torso for that card; null = not read yet */
function ownChainsOf(id: string): string[] | null {
  const cands = views.get(id)?.info.baseCands;
  return cands && cands.length ? cands.map((c) => c.spec) : null;
}

/** the parents of a model's bones, read once */
async function loadPar(model: string): Promise<number[]> {
  const hit = parCache.get(model);
  if (hit) return hit;
  const sk = await api<FusionSkeleton>("/api/skeleton?model=" + encodeURIComponent(model));
  if (sk.error) throw new Error(sk.error);
  parCache.set(model, sk.par);
  return sk.par;
}

/** the side of a torso bone set and its twin on the other side (the helper's suggestions of the torso against itself) */
function twinFor(model: string, bones: readonly number[]): Promise<{ side: Side | null; twin: number[] | null }> {
  const key = model + "|" + bones.join(",");
  const hit = twinCache.get(key);
  if (hit) return hit;
  const p = api<FusionSuggestReply>("/api/suggest?base=" + encodeURIComponent(model) + "&bones=" + bones.join(",") + "&donor=" + encodeURIComponent(model))
    .then((d) => ({ side: d.base_side ?? null, twin: d.ok ? twinOf(d.suggestions, bones) : null }));
  twinCache.set(key, p);
  p.catch(() => { twinCache.delete(key); });
  return p;
}

function renderSwaps(): void {
  const token = ++swapToken;
  swapRowsBox.textContent = "";
  const model = baseId;
  if (!model) return;
  if ((swaps.length || owns.length || adds.length) && !parCache.has(model)) { void loadPar(model).then(() => { if (token === swapToken) renderSwaps(); }).catch(() => { /* the rows show without sizes */ }); }
  const parOf = parCache.get(model);
  const parents = parOf ? parentsOf(parOf, swaps) : swaps.map(() => -1);
  for (const [k, op] of swaps.entries()) {
    const id = swapIdOf(op);
    const row = el("div", "swaprow" + (id !== null && id === swapPicked ? " sel" : ""));
    const mother = swaps[parents[k] ?? -1];
    row.appendChild(el("div", "t", swapWords(op, nameOf) + (mother ? " (hangs on the swap of bones " + mother.base_bones.join(", ") + ")" : "")));
    const acts = el("div", "acts");
    if (id) acts.appendChild(sizeControl(id, op.size ?? null));
    const copy = el("span");
    acts.appendChild(copy);
    acts.appendChild(actionButton("Remove", () => {
      const r = removeSwap(parOf ?? [], swaps, op);
      swaps = r.swaps; colour.dropCarry();
      errorBox.textContent = nestedWords(r.kept);
      refreshStatus();
      rebuildAfter("Swap removed." + (r.kept.length ? " " + nestedWords(r.kept) : ""));
    }));
    row.appendChild(acts);
    swapRowsBox.appendChild(row);
    void twinFor(model, op.base_bones).then((t) => {
      if (token !== swapToken || !t.twin || !t.side) return;
      const twin = t.twin;
      copy.appendChild(actionButton("Copy to " + otherSide(t.side), () => { void copySwap(op, twin); }));
    }).catch(() => { /* no twin shown */ });
  }
  for (const row of owns) {
    const id = ownIdOf(row);
    const line = el("div", "swaprow" + (id !== null && id === swapPicked ? " sel" : ""));
    line.appendChild(el("div", "t", ownWords(row)));
    const acts = el("div", "acts");
    if (id) acts.appendChild(sizeControl(id, row.size ?? null));
    const copy = el("span");
    acts.appendChild(copy);
    acts.appendChild(actionButton("Remove", () => { owns = owns.filter((o) => o !== row); refreshStatus(); rebuildAfter("Size-only part removed."); }));
    line.appendChild(acts);
    swapRowsBox.appendChild(line);
    void twinFor(model, row.base_bones).then((t) => {
      if (token !== swapToken || !t.twin || !t.side) return;
      const twin = t.twin;
      copy.appendChild(actionButton("Copy to " + otherSide(t.side), () => {
        owns = addOwn(owns, copyOwn(row, twin));
        const par = parCache.get(model);
        const to = par ? pieceIdOf(par, twin) : null;
        if (to && row.size !== undefined) liveSize(to, row.size);
        refreshStatus(); rebuildAfter("Size-only part copied to the other side.");
      }));
    }).catch(() => { /* no twin shown */ });
  }
  for (const op of adds) {
    const id = addPieceIdOf(op);
    const line = el("div", "swaprow" + (id === swapPicked ? " sel" : ""));
    line.appendChild(el("div", "t", addWords(op, nameOf)));
    const acts = el("div", "acts");
    acts.appendChild(sizeControl(id, op.size ?? null));
    const copy = el("span");
    acts.appendChild(copy);
    acts.appendChild(actionButton("Remove", () => { adds = adds.filter((o) => o !== op); colour.dropCarry(); refreshStatus(); rebuildAfter("Added part removed."); }));
    line.appendChild(acts);
    swapRowsBox.appendChild(line);
    void addTwin(model, op).then((t) => {
      if (token !== swapToken || !t) return;
      copy.appendChild(actionButton("Copy to " + otherSide(t.side), () => { void copyAddRow(op, t.attach, t.donorBones); }));
    }).catch(() => { /* no twin shown */ });
  }
}

/** the other side of an added part: the twin of its torso bone, and the donor's own bones on its other side (null = the donor part is in the middle: its bones stay). null = no twin. */
async function addTwin(model: string, op: AddBonesOp): Promise<{ side: Side; attach: number; donorBones: number[] | null } | null> {
  const par = await loadPar(model);
  const sub = await api<FusionSubtreeReply>("/api/subtree?model=" + encodeURIComponent(model) + "&bone=" + op.attach_bone);
  if (sub.error) return null;
  const t = await twinFor(model, sub.bones);
  const attach = t.twin ? rootOf(par, t.twin) : null;
  if (!t.side || attach === null) return null;
  const d = await twinFor(op.donor, op.donor_bones);
  if (d.side && !d.twin) return null;                     // a donor part on one side with no twin cannot be put on the other
  return { side: t.side, attach, donorBones: d.twin };
}

/** Copy to the other side for an added part: same donor part and size on the twin torso bone, then the model is built again */
async function copyAddRow(op: AddBonesOp, attach: number, donorBones: number[] | null): Promise<void> {
  notify.say("working", "Copying the added part to the other side...");
  const twin = copyAdd(op, attach, donorBones);
  colour.carryTo(addPieceIdOf(op), addPieceIdOf(twin));
  adds = addAddOp(adds, twin);
  refreshStatus();
  if (!building && problems().length === 0) void build(); else colour.dropCarry();
}

/** Copy to the other side: the same donor part (size and colours too) goes on the twin bones, then the model is built again */
async function copySwap(op: SwapOp, twin: number[]): Promise<void> {
  let par: number[] | undefined;
  notify.say("working", "Copying the swap to the other side...");
  try { par = baseId ? await loadPar(baseId) : undefined; } catch (e) { errorBox.textContent = "Could not read the torso: " + errText(e); notify.say("error", errorBox.textContent); return; }   // the colours need the piece names, so wait for the skeleton
  const src = swapIdOf(op), dst = par ? pieceIdOf(par, twin) : null;
  if (src && dst) colour.carryTo(src, dst);
  swaps = addSwap(swaps, copyOp(op, twin));
  refreshStatus();
  if (!building && problems().length === 0) void build(); else colour.dropCarry();
}

/** the parts gallery: pick a part by seeing it (fusion-lab-gallery-ui.ts) */
const gallery = new FusionGallery({ api: API, getJson: <T,>(path: string) => api<T>(path), nameOf });

/** a card was clicked in the gallery: use that part. A card of another kind than the piece being filled goes to that kind's own piece (the one on the same side). */
function usePart(cell: DollCell, card: GalleryCard, baseParts: readonly BasePart[]): void {
  if (isPartKind(card.kind)) { void usePartBySwap(card, baseParts); return; }
  const slot = cell.slot;
  let target = cell;
  if (!slot || slot.kind !== card.kind) {
    const side: Side | null = slot && slot.side ? slot.side : card.side;
    const found = DOLL.find((c) => c.slot !== null && c.slot.kind === card.kind && (c.slot.side === null || c.slot.side === (side ?? "left")));
    if (!found) { notify.say("error", "There is no piece for this kind of part."); return; }
    target = found;
    selectPiece(target.id);
  }
  const tside = target.slot ? target.slot.side : null;
  void applyDonor(target.id, card.model, donorSideFor(card, tside), card.spec);
}

/** a card of a part that is no limb (horn, mane, weapon...): the swap-by-bones window opens with the donor and its bones set. The torso bones lit are the base's own bones of that kind
 *  (its set on the card's side); a base without that kind gets the donor lit only and is told to light the place itself. */
async function usePartBySwap(card: GalleryCard, baseParts: readonly BasePart[]): Promise<void> {
  const set = baseSetFor(card, baseParts);
  const what = nameOf(card.model) + "'s " + card.kind;
  notify.say("info", set
    ? "Swap by bones: " + what + " takes the place of your torso's " + card.kind + " (bones " + set.bones.join(", ") + ", lit for you). Click other bones to change that."
    : "Swap by bones: your torso has no " + card.kind + " of its own. " + what + " is lit on the right; light the bones where it should go, then Swap or Add here.");
  await openSwap({ donor: card.model, donorBones: card.bones, baseBones: set ? set.bones : [] });
}

/** the gallery of a piece: kind chips preselected, the old Digimon search one click away */
async function openGallery(cell: DollCell): Promise<void> {
  const slot = cell.slot;
  if (!slot || !baseId) { openPicker(cell); return; }
  const adding = views.get(cell.id)?.info.canAdd === true;
  const r = await gallery.open({ title: cell.label + (adding ? ": add one" : ": pick a part"), kind: slot.kind, chipSet: KIND_CHIPS, base: baseId, side: slot.side, bones: [] });
  if (r.action === "pick") usePart(cell, r.card, r.baseParts);
  else if (r.action === "byName") openPicker(cell);
}

/** the swap window's gallery: the best bones of every Digimon to take the place of the chosen torso bones */
async function pickSwapPart(base: string, bones: number[]): Promise<{ model: string; bones: number[] } | null> {
  const r = await gallery.open({ title: "Swap by bones: pick the part to put there", kind: "bones", chipSet: SWAP_CHIPS, base, side: null, bones });
  return r.action === "pick" ? { model: r.card.model, bones: r.card.bones } : null;
}

const swapDlg = new FusionSwapDialog({ getJson: <T,>(path: string) => api<T>(path), nameOf, pickDonor: () => pickSwapDonor(), pickPart: pickSwapPart });

/** a colour card's words: the piece and the Digimon it comes from, read from the recipe of the model the colours belong to */
function colourCardInfo(pid: string): { label: string; donor: string | null } | null {
  const rc: FusionLabRecipe = lastBuild ? lastBuild.recipe : { base: baseId, ops: [] };
  const torsoName = rc.base ? nameOf(rc.base) : null;
  if (pid === TORSO) return { label: "Torso", donor: torsoName };
  const slot = DOLL.find((c) => c.id === pid);
  if (slot) {
    const side = /-(left|right)$/.exec(pid)?.[1];
    const kind = pid.replace(/-(left|right)$/, "");
    const op = rc.ops.find((o): o is BuildOp => o.part !== "piece" && o.part === kind && (o.side === undefined || o.side === side));
    return { label: op && op.add === true ? "Added " + slot.label.toLowerCase() : slot.label, donor: op ? nameOf(op.donor) : torsoName };
  }
  const par = rc.base ? parCache.get(rc.base) : undefined;
  const swap = rc.ops.find((o): o is SwapOp => o.part === "piece" && !isAddBonesOp(o) && o.donor !== null && "donor_bones" in o && !!par && pieceIdOf(par, o.base_bones) === pid);
  if (swap) return { label: "Swapped piece (" + boneRange(swap.base_bones) + ")", donor: nameOf(swap.donor) };
  const add = rc.ops.find((o): o is AddBonesOp => isAddBonesOp(o) && addPieceIdOf(o) === pid);
  if (add) return { label: "Added piece (" + boneRange(add.donor_bones) + ")", donor: nameOf(add.donor) };
  return null;
}

/** the words of a swap row in the colour list */
function swapLabel(pieceId: string): string | null {
  const added = adds.find((o) => addPieceIdOf(o) === pieceId);
  if (added) return "Added: " + addWords(added, nameOf).replace(/^added: /, "");
  const op = swaps.find((o) => swapIdOf(o) === pieceId);
  return op ? "Swap: " + swapWords(op, nameOf) : null;
}

async function openSwap(preset: SwapPreset | null = null): Promise<void> {
  if (!baseId) { errorBox.textContent = "Choose a torso first."; notify.say("error", "Choose a torso first."); openPicker(TORSO_CELL); return; }
  errorBox.textContent = "";
  try { await loadPar(baseId); } catch (e) { errorBox.textContent = "Could not read the torso: " + errText(e); notify.say("error", "Could not read the torso: " + errText(e)); return; }
  const r = await swapDlg.open(baseId, swaps.flatMap((o) => o.base_bones), preset);
  if (!r) return;
  if (r.donor === null) { owns = addOwn(owns, ownBonesOp(r.baseBones)); refreshStatus(); notify.say("ok", "Only the size of bones " + r.baseBones.join(", ") + " will change: set it in its row under Swap a part by bones. Not built yet."); return; }      // only the size: the row's slider does the rest
  if (r.attach !== null) {                                    // Add here: every torso bone stays, the donor part hangs on the lit bone
    const keep = adds;
    adds = addAddOp(adds, addBonesOp(r.attach, r.donor, r.donorBones));
    refreshStatus();
    if (problems().length > 0) { notify.say("error", "The part is added to the body but cannot be built yet: " + (problems()[0] ?? "")); return; }
    if (!(await build())) {
      adds = keep;
      errorBox.textContent = "This part was not added. " + errorBox.textContent;
      notify.say("error", errorBox.textContent);
      refreshStatus();
    }
    return;
  }
  const before = swaps;
  swaps = addSwap(swaps, swapOp(r.baseBones, r.donor, r.donorBones));
  refreshStatus();
  if (problems().length > 0) { notify.say("error", "The swap is on the body but cannot be built yet: " + (problems()[0] ?? "")); return; }
  if (!(await build())) {
    // the helper refused (its plain words are in the error box): the swap is not added
    swaps = before;
    errorBox.textContent = "This swap was not added. " + errorBox.textContent;
    notify.say("error", errorBox.textContent);
    refreshStatus();
  }
}

// ---- the picker
interface PickRow { own: boolean; entry: DonorEntry | null; usable: boolean; reason: string | null; }
let pickCell: DollCell | null = null;
let pickRows: PickRow[] = [];
let pickActive = -1;

/** the clicking window waits here for the Digimon picked in the search (null = the search was closed) */
let donorWaiter: ((id: string | null) => void) | null = null;
function settleDonor(id: string | null): void { const w = donorWaiter; donorWaiter = null; if (w) w(id); }
function pickSwapDonor(): Promise<string | null> {
  return new Promise<string | null>((resolve) => { donorWaiter = resolve; openPicker(SWAP_CELL); });
}

function pickKind(): PartKind | null { return pickCell && pickCell.slot ? pickCell.slot.kind : null; }

function paintList(): void {
  const kind = pickKind();
  pickRows = [];
  const marking = pickCell === MARK_CELL;
  if (pickCell && pickCell.id !== TORSO && !marking && pickCell !== SWAP_CELL) pickRows.push({ own: true, entry: null, usable: true, reason: null });
  const adding = pickCell !== null && views.get(pickCell.id)?.info.canAdd === true;
  const found = matchEntries(entries, pickSearch.value);
  pickBody.count(found.map((e) => e.id));
  const matches = found.filter((e) => pickBody.accepts(e.id));
  // marking bones is allowed on any Digimon, also the ones that cannot be fused
  for (const e of matches) { const s = marking ? { usable: true, reason: null } : donorState(e, kind, has); pickRows.push({ own: false, entry: e, usable: s.usable, reason: s.reason }); }
  const first = marking ? (matches[0] ?? null) : topUsable(matches, kind, has);
  pickActive = pickRows.findIndex((r) => r.entry !== null && r.entry === first);
  pickItems.textContent = "";
  if (!matches.length) pickItems.appendChild(el("li", "off", pickSearch.value.trim() ? "No Digimon matches \"" + pickSearch.value.trim() + "\"." : "No Digimon of this kind."));
  pickRows.forEach((r, i) => {
    const li = el("li", (r.own ? "own " : "") + (r.usable ? "" : "off "));
    li.setAttribute("role", "option");
    if (r.own) li.textContent = adding ? "Do not add one" : "Keep the torso's own piece";
    else if (r.entry) {
      li.appendChild(el("span", undefined, r.entry.name));
      if (r.reason) li.appendChild(el("span", "why2", r.reason));
      li.setAttribute("aria-disabled", String(!r.usable));
      if (r.entry.blocked) li.title = r.entry.blocked;
    }
    if (r.usable) li.onclick = () => { void choose(r); };
    li.dataset["row"] = String(i);
    pickItems.appendChild(li);
  });
  markActive();
}

function markActive(): void {
  pickItems.querySelectorAll("li").forEach((li) => {
    const on = li.dataset["row"] === String(pickActive);
    li.classList.toggle("on", on);
    li.setAttribute("aria-selected", String(on));
    if (on) li.scrollIntoView({ block: "nearest" });
  });
}

function stepActive(dir: 1 | -1): void {
  let i = pickActive;
  for (let n = 0; n < pickRows.length; n++) {
    i += dir;
    if (i < 0 || i >= pickRows.length) return;
    if (pickRows[i]?.usable) { pickActive = i; markActive(); return; }
  }
}

function openPicker(cell: DollCell): void {
  pickCell = cell;
  pickTitle.textContent = cell === SWAP_CELL ? "Swap by bones: take the part from" : cell === MARK_CELL ? "Mark pieces by hand: which Digimon?" : cell.id === TORSO ? "Choose the torso" : cell.label + (views.get(cell.id)?.info.canAdd ? ": add one from" : ": take it from");
  pickNote.textContent = cell === SWAP_CELL
    ? "Greyed names cannot be fused."
    : cell === MARK_CELL
    ? "Any Digimon can be opened, also the ones that cannot be fused."
    : cell.id === TORSO
      ? "The torso Digimon gives the skeleton and every move. Greyed names cannot be fused."
      : "Greyed names have no " + nounOf(cell.slot ? cell.slot.kind : "head") + " or cannot be fused.";
  pickList.hidden = false; pickSide.hidden = true;
  pickSearch.value = "";
  pickBody.reset();
  paintList();
  picker.showModal();
  pickSearch.focus();
}

async function choose(r: PickRow): Promise<void> {
  const cell = pickCell;
  if (!cell) return;
  if (cell === SWAP_CELL) { if (r.entry) { settleDonor(r.entry.id); picker.close(); } return; }
  if (cell === MARK_CELL) { if (r.entry) { picker.close(); await hand.mark(r.entry.id, null); } return; }
  if (cell.id === TORSO) { if (r.entry) { picker.close(); await setTorso(r.entry.id); } return; }
  const slot = cell.slot;
  if (!slot) return;
  if (r.own || !r.entry) { picker.close(); await clearOne(cell.id); return; }
  const donor = r.entry.id;
  if (!slot.side) { picker.close(); void lookAt(cell, donor, null, null); return; }
  let left: FusionCandidate[] = [], right: FusionCandidate[] = [];
  try { [left, right] = await Promise.all([loadCands(donor, slot.kind, "left"), loadCands(donor, slot.kind, "right")]); }
  catch (e) { left = []; right = []; }
  if (left.length && right.length) { showSideStep(cell, donor); return; }
  const only: Side | null = left.length ? "left" : right.length ? "right" : null;
  picker.close();
  void lookAt(cell, donor, only && only !== slot.side ? only : null, null);
}

function showSideStep(cell: DollCell, donor: string): void {
  const slot = cell.slot;
  if (!slot || !slot.side) return;
  const noun = nounOf(slot.kind), other = otherSide(slot.side);
  pickTitle.textContent = cell.label + ": which " + noun + " of " + nameOf(donor) + "?";
  pickNote.textContent = SIDE_NOTE;
  pickList.hidden = true; pickSide.hidden = false;
  pickSide.textContent = "";
  const same = el("button"); same.type = "button";
  same.append(el("b", undefined, "Its " + slot.side + " " + noun), document.createTextNode("Same side as this piece."));
  same.onclick = () => { picker.close(); void lookAt(cell, donor, null, null); };
  const flip = el("button"); flip.type = "button";
  flip.append(el("b", undefined, "Its " + other + " " + noun), document.createTextNode("Mirrored: flipped onto the " + slot.side + " side."));
  flip.onclick = () => { picker.close(); void lookAt(cell, donor, other, null); };
  pickSide.append(same, flip);
  same.focus();
}

async function applyDonor(id: string, donor: string, donorSide: Side | null, donorChain: string | null): Promise<void> {
  const label = pieceLabel(id), who = nameOf(donor);
  const choose = editors.get(id)?.choose;
  const h = notify.begin("piece:" + id, label + ": reading the parts of " + who + "...", choose ? [choose] : []);
  if (!h) return;
  try {
    choices = { ...choices, [id]: { donor, donorSide, baseChain: null, donorChain } };
    await afterChoicesChanged([id]);
    const v = views.get(id), ch = choices[id];
    const block = v ? notesOf(v).find((n) => n.level === "block") : undefined;
    if (block) h.fail(label + ": " + block.text);
    else h.ok(label + ": " + (v && ch && isAddCard(v, ch) ? "added from " : "now from ") + who + ". Not built yet.");
  } catch (e) { h.fail(label + ": could not read the parts of " + who + ": " + errText(e)); }
}

// ---- the 3D window: see the piece of the chosen donor, or mark one by hand
const hand = new FusionHand({
  getJson: <T,>(path: string) => api<T>(path),
  postJson: <T,>(path: string, body: { model: string; piece: string; bones: number[] | null }) => api<T>(path, body),
  nameOf,
  notify,
  changed: (model) => { handChanged(model); },
});

/** a piece was marked or unmarked on a model: forget the parts the helper found there and read them again */
function handChanged(model: string): void {
  for (const k of [...candCache.keys()]) if (k.startsWith(model + "|")) candCache.delete(k);
  void api<FusionHasReply>("/api/has").then((d) => { has = d.has; }).catch(() => { /* the old answer stays */ });
  void refreshAll();
}

/** Show the donor in 3D with the piece lit. existing = the card already uses this donor (Use keeps its torso part). */
async function lookAt(cell: DollCell, donor: string, donorSide: Side | null, existing: PieceChoice | null): Promise<void> {
  const slot = cell.slot;
  if (!slot || !donor) return;
  const dside = slot.side ? (donorSide ?? slot.side) : null;
  let cands: FusionCandidate[] = [], problem: string | null = null;
  try { cands = await loadCands(donor, slot.kind, dside); } catch (e) { problem = errText(e); }
  const side = dside ? dside + " " : "";
  const r = await hand.look({
    model: donor, pieceId: dside ? slot.kind + "-" + dside : slot.kind, cands, problem, chosen: existing ? existing.donorChain : null,
    title: cell.label + ": " + nameOf(donor) + "'s " + side + nounOf(slot.kind),
    useLabel: existing ? "Keep this piece" : "Use this piece",
  });
  if (r.action === "use") {
    if (existing) { setChoice(cell.id, { donorChain: r.spec }); await afterChoicesChanged([cell.id]); }
    else await applyDonor(cell.id, donor, donorSide, r.spec);
  } else if (r.action === "mark") {
    await hand.mark(donor, dside ? slot.kind + "-" + dside : slot.kind);
    await lookAt(cell, donor, donorSide, existing);
  } else if (!existing) openPicker(cell);
}

async function setTorso(id: string): Promise<void> {
  const h = notify.begin("torso", "Reading the parts of " + nameOf(id) + "...", []);
  if (!h) return;
  try {
    baseId = id; reuseOut = null;
    swaps = []; owns = []; adds = [];                  // bone numbers belong to one torso
    choices = carryOverToTorso(choices);
    await refreshAll();
    if (!lastBuild || lastBuild.recipe.base !== id) show(id);       // nothing built for this torso yet: it is shown as it is, so a size of its own pieces can be seen at once
    const bad = blockedOf(id);
    if (bad) h.fail("Torso " + nameOf(id) + " cannot be fused: " + bad); else h.ok("Torso is now " + nameOf(id) + ". Pick pieces from other Digimon, then Build.");
  } catch (e) { h.fail("Could not read " + nameOf(id) + ": " + errText(e)); }
}

pickSearch.oninput = () => paintList();
pickSearch.onkeydown = (ev) => {
  if (ev.key === "ArrowDown") { ev.preventDefault(); stepActive(1); }
  else if (ev.key === "ArrowUp") { ev.preventDefault(); stepActive(-1); }
  else if (ev.key === "Enter") { ev.preventDefault(); const r = pickRows[pickActive]; if (r && r.usable) void choose(r); }
};
pickClose.onclick = () => picker.close();
picker.addEventListener("close", () => { settleDonor(null); });
picker.addEventListener("click", (ev) => { if (ev.target === picker) picker.close(); });

// ---- battle data (tools/fusion_battle.py, plain words)
const STAT_WORDS: Record<string, string> = { str: "Strength", def: "Defence", spt: "Spirit", wis: "Wisdom", spd: "Speed" };
function li(ul: HTMLUListElement, text: string | null, cls?: string): HTMLLIElement { const e = el("li", cls); e.textContent = text; ul.appendChild(e); return e; }
function heading(box: HTMLElement, text: string): void { const h = el("div", "small", text); h.style.marginTop = "8px"; h.style.color = "var(--lit)"; box.appendChild(h); }

function battleMessage(text: string): void { battleBox.textContent = text; battleBox.className = "err"; }

function renderBattle(d: FusionBattleReply): void {
  battleBox.textContent = "";
  battleBox.className = "";
  heading(battleBox, "Who may fuse");
  let ul = el("ul");
  for (const e of d.eligibility) li(ul, e.name + ": " + (e.blocked || "allowed."), e.blocked ? "err" : "ok");
  battleBox.appendChild(ul);
  heading(battleBox, "Where each part's numbers come from");
  ul = el("ul");
  for (const sr of d.sources) {
    const e = li(ul, sr.text, sr.kind === "none" ? "err" : "");
    if (sr.stats.length) e.appendChild(el("div", "small", sr.stats.join("; ")));
  }
  battleBox.appendChild(ul);
  heading(battleBox, "Stats: the largest value among the parts' Digimon, plus a quarter of the second largest");
  if (!d.stats || !d.kept) battleBox.appendChild(el("div", "warn", d.unavailable ?? ""));
  else {
    ul = el("ul");
    for (const [key, st] of Object.entries(d.stats)) li(ul, (STAT_WORDS[key] ?? key) + ": " + st.text);
    battleBox.appendChild(ul);
    const k = d.kept;
    heading(battleBox, "Kept from the torso (" + k.from + ")");
    ul = el("ul");
    li(ul, "Resistances: " + Object.entries(k.resistances).map(([a, b]) => a + " " + b).join(", "));
    li(ul, "Status resists: " + Object.entries(k.status_resist).map(([a, b]) => a + " " + b).join(", "));
    li(ul, "Family group " + k.family + ", drop " + k.drop_item + " (rate " + k.drop_rate + ").");
    battleBox.appendChild(ul);
  }
  heading(battleBox, "Attacks (a fusion fights with Fight and two specials)");
  ul = el("ul");
  for (const m of d.moves) {
    const e = li(ul, m.slot_text + ": " + m.name + " (id " + m.id + ", emitter " + m.emitter + "). " + m.reason +
      (m.clip != null ? ". Plays on the torso model's clip " + m.clip + " (" + m.clip_kind + "; " + (m.base_authors_clip ? "the torso model has its own" : "the torso model has none, the game borrows or builds it") + ")." : ""));
    for (const f of m.flags) e.appendChild(el("div", "warn", "Flag: " + f));
  }
  battleBox.appendChild(ul);
  if (d.notes.length) { ul = el("ul"); for (const n of d.notes) li(ul, n, "small"); battleBox.appendChild(ul); }
  heading(battleBox, "As a boss");
  ul = el("ul");
  if (d.level) {
    li(ul, "Level " + d.level.level + " (the highest), HP " + d.level.hp + " (the parts' HP added), stat scale " + d.level.stat_scale + " (the highest). Each part:");
    for (const t of d.level.from) li(ul, t, "small");
  }
  for (const b of d.blockers) li(ul, "Not ready: " + b, "err");
  if (d.boss_ready) li(ul, "Ready: save it as a favourite, then Make boss.", "ok");
  battleBox.appendChild(ul);
}

/** shows the battle data; returns the problem in words, or null when it is shown */
async function showBattle(): Promise<string | null> {
  const rc = recipe();
  if (!rc.base || !rc.ops.length) { const t = "Choose a torso and at least one piece to see battle data."; battleMessage(t); return t; }
  try {
    const d = await api<FusionBattleReply>("/api/battle", { base: rc.base, ops: rc.ops });
    if (d.error) { battleMessage(d.error); return d.error; }
    renderBattle(d);
    return null;
  } catch (e) { const t = "Helper server not reachable: " + errText(e); battleMessage(t); return t; }
}

// ---- build
const colour = new FusionColour({
  root: elOf("colours", HTMLElement),
  api: <T,>(path: string, body?: FusionVariationBody) => api<T>(path, body),
  model: () => (lastBuild ? lastBuild.model : baseId),
  show: (m) => { show(m); },
  shown: () => shownModel,
  swapLabel: (pid) => swapLabel(pid),
  notify,
  cardInfo: (pid) => colourCardInfo(pid),
  boneOwners: (model) => boneOwnersOf(model),
  changed: () => { renderLive(); },
  theme: () => themeOfModel(lastBuild ? lastBuild.model : baseId),
  viewer: () => {
    const win = viewer.contentWindow as (Window & { _model?: object; _viewer?: { texReady: boolean; setSheet: ViewerHandle["setSheet"]; pick: ViewerHandle["pick"] } }) | null;
    const vw = win ? win._viewer : undefined;
    return win && vw ? { model: win._model ?? null, ready: vw.texReady, setSheet: (u, r, w, h) => vw.setSheet(u, r, w, h), pick: (done) => { vw.pick(done); } } : null;
  },
});

/** the 3D window's own page: the model it shows, and the hook that tells the Lab which bone a click on the model hit */
type ViewerWindow = Window & { _model?: SizeModel; _viewer?: { onBone: ((bone: number | null, face?: number | null) => void) | null } };
viewer.addEventListener("load", () => {
  colour.viewerLoaded();
  const win = viewer.contentWindow as ViewerWindow | null;
  const vw = win ? win._viewer : undefined;
  if (vw) vw.onBone = (bone, face) => { void modelClicked(bone, face ?? null); };
  if (win) win.addEventListener("keydown", escapeClearsSelection);
});
/** Escape clears the part selection (typing in a box keeps Escape for the box); the 3D window has its own keyboard focus after a click, so it listens too */
function escapeClearsSelection(ev: KeyboardEvent): void {
  if (ev.key !== "Escape" || ev.defaultPrevented) return;
  const t = ev.target;
  if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || document.querySelector("dialog[open]")) return;
  if (colour.clearSelection()) ev.preventDefault();
}
document.addEventListener("keydown", escapeClearsSelection);
initFold(document.body);                      // every fold (details with an id) is remembered in localStorage

/** LIVE size: the pieces of the shown build (from the helper) and the viewer's model they are applied to */
let livePieces: { model: string; pieces: SizePieces } | null = null;
let live: LiveSize | null = null;
function loadLivePieces(model: string): Promise<boolean> {
  return api<{ model: string; pieces: SizePieces }>("/api/pieceinfo?model=" + encodeURIComponent(model))
    .then((d) => { livePieces = { model: d.model, pieces: d.pieces }; return true; })
    .catch(() => { livePieces = null; return false; });
}

/** the torso's own piece (no donor in the build) as the live size needs it: its chains, built at the automatic size 1. A card = every torso part the helper found for it; "piece-N" = an own bone row. */
function ownLivePiece(id: string): SizePieces[string] | null {
  const par = baseId ? parCache.get(baseId) : undefined;
  if (!par) return null;
  let bones: number[] = [];
  if (id.startsWith("piece-")) {
    const row = owns.find((o) => ownIdOf(o) === id);
    if (row) bones = row.base_bones;
  } else {
    for (const c of views.get(id)?.info.baseCands ?? []) bones = bones.concat((c.spec.match(/\d+/g) ?? []).map(Number));
  }
  return bones.length ? { chains: chainsOfSet(par, bones), size: 1 } : null;
}
/** move the size of one piece in the 3D view now (no helper call, no build); 1 = the automatic size */
function liveSize(id: string, size: number): void {
  const shown = shownModel;
  if (!shown) return;
  const win = viewer.contentWindow as (Window & { _model?: SizeModel; _b3d?: { buildBoneWorldMatrices(model: SizeModel, frame: number): { mats: ArrayLike<number>[] } } }) | null;
  const m = win ? win._model : undefined;
  if (!livePieces || livePieces.model !== shown) { void loadLivePieces(shown).then((ok) => { if (ok && shownModel === shown) liveSize(id, size); }); return; }
  if (!m) return;
  if (!livePieces.pieces[id]) {                       // a piece the shown model was not built with: the torso's own (size 1)
    if (baseId && !parCache.has(baseId)) { void loadPar(baseId).then(() => { if (shownModel === shown) liveSize(id, size); }).catch(() => { /* no live size */ }); return; }
    const own = ownLivePiece(id);
    if (own) livePieces.pieces[id] = own;
  }
  if (!live || live.model !== m) {
    const b3d = win ? win._b3d : undefined;
    // the lowest leg vertex with the game's own bone maths (y of matrix x vertex): a legs size keeps the feet on the floor
    const lowest: LowestFn | null = b3d ? (model, bones, frame) => {
      const mats = b3d.buildBoneWorldMatrices(model, frame).mats;
      let low = -Infinity;
      for (const bi of bones) {
        const mt = mats[bi], bone = model.bones[bi];
        if (!mt || !bone) continue;
        for (const v of bone.verts) low = Math.max(low, (mt[1] ?? 0) * (v[0] ?? 0) + (mt[5] ?? 0) * (v[1] ?? 0) + (mt[9] ?? 0) * (v[2] ?? 0) + (mt[13] ?? 0));
      }
      return low;
    } : null;
    live = new LiveSize(m, livePieces.pieces, lowest);
  }
  live.set(id, size);
}

/** which piece owns each bone of a model: the pieces of the build (from the helper), and the torso's own pieces as the live size reads them */
function claimOwners(known: SizePieces): Map<number, string> {
  const owners = new Map<number, string>();
  const claim = (id: string, chains: number[][]): void => { for (const c of chains) for (const b of c) if (!owners.has(b)) owners.set(b, id); };
  for (const [id, p] of Object.entries(known)) claim(id, p.chains);
  const ids = [...DOLL.map((c) => c.id).filter((id) => id !== TORSO), ...owns.map((o) => ownIdOf(o) ?? "")].filter((id) => id !== "" && !known[id]);
  for (const id of ids) { const own = ownLivePiece(id); if (own) claim(id, own.chains); }
  return owners;
}
function boneOwners(): Map<number, string> {
  return claimOwners(livePieces && livePieces.model === shownModel ? livePieces.pieces : {});
}
/** the same for the model the colours belong to (not always the one on show: a variation can be) */
async function boneOwnersOf(model: string): Promise<Map<number, string>> {
  const d = await api<{ model: string; pieces: SizePieces }>("/api/pieceinfo?model=" + encodeURIComponent(model));
  if (baseId && !parCache.has(baseId)) { try { await loadPar(baseId); } catch (e) { /* the torso's own pieces are then not told apart */ } }
  return claimOwners(d.pieces);
}

/** a click on the 3D model: the piece the bone belongs to (walking up to the nearest piece) opens in Step 1; the torso opens its picker; a click on nothing does nothing */
async function modelClicked(bone: number | null, face: number | null = null): Promise<void> {
  const shown = shownModel, win = viewer.contentWindow as ViewerWindow | null;
  const model = win ? win._model : undefined;
  if (bone === null && stepNo === 2) { colour.clearSelection(); return; }                  // a click on empty space clears the part selection
  if (bone === null || !shown || !model) return;
  if (!livePieces || livePieces.model !== shown) await loadLivePieces(shown);
  if (baseId && !parCache.has(baseId)) { try { await loadPar(baseId); } catch (e) { /* the torso's own pieces are then not told apart */ } }
  if (shown !== shownModel) return;
  const colourModel = lastBuild ? lastBuild.model : baseId;
  let owners = boneOwners();
  if (stepNo === 2 && colourModel && colourModel !== shown) { try { owners = await boneOwnersOf(colourModel); } catch (e) { /* the pieces of the model on show are used */ } }   // a saved variation can be on show: its bones are the model's
  let id: string | null = null;
  const seen = new Set<number>();
  for (let x = bone; x >= 0 && !seen.has(x); x = (model.bones[x]?.parent_slot ?? 0) - 1) {
    seen.add(x);
    const owner = owners.get(x);
    if (owner) { id = owner; break; }
  }
  if (stepNo === 2) {                                                      // Step 2: the click selects the part (a bone of the piece, or a horn island) and opens the colour card of the piece
    const part = colour.selectAtBone(bone, face);
    if (part !== null) { notify.say("ok", "Selected " + part + ". The 3D view lights it. Click it again, or press Whole piece, to widen."); return; }
    const want = id ?? TORSO, opened = colour.openCard(want);
    const pid = opened ? want : TORSO;
    if (!opened) colour.openCard(TORSO);
    const info = colourCardInfo(pid);
    notify.say("ok", (opened ? "Opened the colour card" : "That part has no colour card of its own. Opened the torso's card") + (info ? ": " + info.label + (info.donor ? " - " + info.donor : "") : "") + ".");
    return;
  }
  setStep(1);
  if (id === null) { selectPiece(null); openPicker(TORSO_CELL); return; }
  if (views.has(id)) { selectPiece(id); views.get(id)?.el.scrollIntoView({ block: "nearest" }); return; }
  swapPicked = id;                                                         // a swap, an own part or an added part: its row in the swap fold
  selectPiece(null);
  elOf("swapFold", HTMLDetailsElement).open = true;
  renderSwaps();
  swapRowsBox.querySelector(".swaprow.sel")?.scrollIntoView({ block: "nearest" });
}

let shownModel: string | null = null;
function show(model: string | null): void {
  live = null; shownModel = model;
  if (model && ((lastBuild && model === lastBuild.model) || model === baseId)) void loadLivePieces(model);
  resIdBox.textContent = model ? "(" + model + ")" : "";
  viewer.src = model ? "model-viewer.html?model=" + encodeURIComponent(model) + "&t=" + Date.now() : "about:blank";
}

/** the build checks, asked after the model is already shown; the helper measures again only the pieces that changed since the last check */
let checkRun = 0;
async function runChecks(model: string, buildText: string, builtWords: string): Promise<void> {
  const mine = ++checkRun;
  summaryBox.textContent = "Checking the new model...";
  const h = notify.begin("check:" + mine, builtWords + " Checking the new model...", []);
  try {
    const d = await api<FusionCheckReply>("/api/check", { model });
    if (mine !== checkRun) { h?.finish(); return; }                 // a newer build came in: its own checks fill the box
    summaryBox.textContent = "";
    if (!d.ok) { errorBox.textContent = "Checks failed: " + (d.error || "unknown error"); h?.fail(builtWords + " Checks failed: " + (d.error || "unknown error")); return; }
    const ul = el("ul");
    for (const s of d.summary) li(ul, s);
    li(ul, "Checks took " + d.seconds + " s.", "small");
    summaryBox.appendChild(ul);
    rawBox.textContent = buildText + "\n\n" + d.output;
    h?.ok(builtWords + " Checks fine (" + d.seconds + " s). The numbers are in the Check summary.");
  } catch (e) {
    if (mine === checkRun) { summaryBox.textContent = "Checks not available: " + errText(e); h?.fail(builtWords + " Checks not available: " + errText(e)); } else h?.finish();
  }
}

/** true when the model was built */
async function build(): Promise<boolean> {
  const rc = recipe();
  let built = false;
  errorBox.textContent = ""; summaryBox.textContent = ""; saveMsg.textContent = "";
  if (problems().length) { refreshStatus(); notify.say("error", "Not built: " + (problems()[0] ?? "")); return false; }
  const h = notify.begin("build", "Building...", [buildBtn]);
  if (!h) return false;
  building = true; saveBtn.disabled = true; buildBtn.disabled = true;
  veil.classList.add("on");
  const t0 = Date.now();
  const tick = window.setInterval(() => { const sec = Math.round((Date.now() - t0) / 1000); veilNote.textContent = "Building for " + sec + " s. A build takes about a second."; h.update("Building... " + sec + " s"); }, 500);
  staleBox.textContent = "";
  statusBox.textContent = "Building...";
  try {
    const body: FusionLabBody = reuseOut ? { base: rc.base, ops: rc.ops, out: reuseOut } : { base: rc.base, ops: rc.ops };
    const d = await api<FusionBuildReply>("/api/build", body);
    window.clearInterval(tick);                                   // the words of the build are final: no later tick may replace the check words
    rawBox.textContent = (d.command ? d.command + "\n\n" : "") + (d.output || "");
    if (!d.ok || !d.model) { colour.dropCarry(); errorBox.textContent = "Build failed: " + (d.error || "unknown error"); statusBox.textContent = ""; h.fail("Build failed: " + (d.error || "unknown error")); return false; }
    built = true;
    statusBox.textContent = "Built " + d.model + " in " + d.seconds + " s.";
    for (const k of [...candCache.keys()]) if (k.startsWith(d.model + "|")) candCache.delete(k);
    lastBuild = { model: d.model, recipe: rc, key: JSON.stringify(rc) };
    show(d.model);
    void colour.load();
    void showBattle();
    void runChecks(d.model, rawBox.textContent, "Built " + d.model + " in " + d.seconds + " s.");
    await loadLists();
  } catch (e) {
    colour.dropCarry();
    errorBox.textContent = "Helper server not reachable on " + API + " (" + errText(e) + "). Start it as in DW2003-INDEX.md.";
    statusBox.textContent = "";
    h.fail("Build failed: the helper did not answer (" + errText(e) + "). Start it as in DW2003-INDEX.md.");
  } finally {
    window.clearInterval(tick);
    veil.classList.remove("on");
    building = false;
    h.finish();
    saveBtn.disabled = !lastBuild;
    refreshStatus();
  }
  return built;
}

async function save(): Promise<void> {
  const name = favNameInput.value.trim();
  if (!lastBuild) return;
  if (!name) { saveMsg.textContent = "Give it a name first (Step 3)."; notify.say("error", "Give it a name first (Step 3)."); setStep(3); favNameInput.focus(); return; }
  const warn = nameWarning(name, knownNames);
  if (warn) { saveMsg.textContent = warn; notify.say("error", warn); setStep(3); favNameInput.focus(); return; }
  const h = notify.begin("save", "Saving '" + name + "' to the Library...", [saveBtn]);
  if (!h) return;
  try {
    const d = await api<FusionFavoritesReply>("/api/favorites", { name, recipe: lastBuild.recipe, model: lastBuild.model });
    saveMsg.textContent = d.ok ? "Saved." : (d.error || "Save failed.");
    if (d.ok) { await loadFavs(); h.ok("Saved '" + name + "' to the Library (" + lastBuild.model + "). Boss controls for it are in Step 4."); } else h.fail("Not saved: " + (d.error || "the helper said no."));
  } catch (e) { saveMsg.textContent = "Save failed."; h.fail("Not saved: the helper did not answer (" + errText(e) + ")."); }
}

/** put a saved fusion back on the body; resolves when its pieces are shown again */
async function reopen(f: FusionFavorite): Promise<void> {
  reuseOut = f.model;
  baseId = f.recipe.base;
  choices = choicesFromOps(f.recipe.ops);
  const parts = splitOps(f.recipe.ops);
  swaps = parts.swaps; owns = parts.owns; adds = parts.adds;
  favNameInput.value = f.name;
  lastBuild = { model: f.model, recipe: f.recipe, key: "" };
  saveBtn.disabled = false; errorBox.textContent = ""; summaryBox.textContent = ""; randomWhy.textContent = "";
  statusBox.textContent = "Loaded " + f.name + ". Rebuild makes it again under the same id.";
  show(f.model);
  colour.dropCarry();
  void colour.load();
  void showBattle();
  await refreshAll();
  if (lastBuild && lastBuild.model === f.model) lastBuild.key = JSON.stringify(recipe());
  refreshStatus();
}

// ---- the Library (fusion-lab-library.ts) and the boss form of Step 4 (fusion-lab-bossform.ts) share what the helper knows
const libData: BossData = { favs: [], bossIds: new Set<string>(), info: {}, stages: [], themes: [], error: null };

function recipeTextOf(f: FusionFavorite): string {
  return "Torso " + (f.recipe.base ? nameOf(f.recipe.base) : "?") + "; " + (f.recipe.ops.map((o) => opLabel(o) + (o.donor ? " from " + nameOf(o.donor) : ": its own, size x" + o.size)).join(", ") || "no pieces");
}

function libEntries(): LibEntry[] {
  return libData.favs.map((f): LibEntry => {
    const id = "lab_" + f.model;
    const info = libData.info[id];
    const stage = info?.stage ?? null;
    return {
      model: f.model, name: f.name, recipeText: recipeTextOf(f), saved: f.saved, isBoss: libData.bossIds.has(id),
      balance: info?.balance?.band ? info.balance : null,
      stageName: info?.balance?.stage_name ?? libData.stages.find((x) => x.id === stage)?.name ?? stage,
      themeName: info?.theme?.name ?? null,
    };
  });
}

const library = new FusionLibrary({
  list: elOf("libItems", HTMLDivElement),
  search: elOf("libQ", HTMLInputElement),
  filters: elOf("libF", HTMLDivElement),
  api: <T,>(path: string, body?: LibApiBody) => api<T>(path, body),
  notify,
  load: async (model) => {
    const f = libData.favs.find((x) => x.model === model);
    if (!f) throw new Error("this fusion is not in the Library any more");
    setStep(1);
    await reopen(f);
  },
  editBoss: () => { setStep(4); elOf("bossFold", HTMLDetailsElement).open = true; },
  refresh: () => loadFavs(),
  close: () => { closeLibrary(); },
});

const bossForm = new FusionBossForm({
  root: elOf("bossBox", HTMLDivElement),
  badge: elOf("bossBadge", HTMLSpanElement),
  api: <T,>(path: string, body?: LibApiBody) => api<T>(path, body),
  notify,
  current: () => (lastBuild ? lastBuild.model : null),
  shown: () => shownModel,
  keepColours: (name) => colour.keepForBoss(name),
  refresh: () => loadFavs(),
  changed: () => { library.setEntries(libEntries()); },
});

/** the theme of a fusion for the colour panel's "Suggest theme colours": the one picked on its form, else the one its boss has */
function themeOfModel(model: string | null): string | null { return bossForm.themeOf(model); }

async function loadFavs(): Promise<void> {
  let d: FusionFavoritesReply;
  try { d = await api<FusionFavoritesReply>("/api/favorites"); } catch (e) { library.setError("The Lab helper (port 8791) did not answer (" + errText(e) + "), so the saved fusions are not known."); return; }
  if (!Array.isArray(d.favorites)) { library.setError(d.error ?? "The Lab helper gave no list of saved fusions."); return; }
  // a boss list the helper cannot give is an ERROR shown in words (B074), never "no boss"
  let list: BossList;
  try { list = bossListOf(await api<FusionBossesReply>("/api/bosses")); } catch (e) { list = bossListFailed(e); }
  if (!libData.themes.length) { try { libData.themes = (await api<FusionThemesReply>("/api/themes")).themes ?? []; } catch (e) { libData.themes = []; } }
  if (!libData.stages.length) { try { libData.stages = (await api<FusionStagesReply>("/api/stages")).stages; } catch (e) { libData.stages = []; } }
  libData.favs = d.favorites;
  libData.bossIds = list.ids;
  libData.info = list.info;
  libData.error = list.error;
  libCount.textContent = String(d.favorites.length);
  library.setError(list.error ? "The boss list could not be read: " + list.error : null);
  library.setEntries(libEntries());
  bossForm.update(libData);
  refreshSaveWords();
}

/** every Digimon name the game has (enemies and partners), on top of the Lab's own list, so a suggestion is never one of them */
/** which body kinds each Digimon is (Humanoid, Beast ...): from the helper; without them the buttons stay hidden */
async function loadBodyKinds(): Promise<void> {
  try {
    const d = await api<FusionBodyFactsReply>("/api/bodyfacts");
    const index = buildBodyIndex(d.facts);
    pickBody.setIndex(index); gallery.setBodyIndex(index);
    pickBodyHost.hidden = index.size === 0;
  } catch (e) { pickBodyHost.hidden = true; }
}

async function loadKnownNames(): Promise<void> {
  try {
    const [d, en] = await Promise.all([
      fetch("/assets/data/digimon.json").then((r) => r.json() as Promise<{ digimon: { name: string }[] }>),
      fetch("/assets/data/enemies.json").then((r) => r.json() as Promise<{ enemies: { enemy_id: string }[] }>),
    ]);
    knownNames = knownSet([...knownNames, ...d.digimon.map((x) => x.name), ...en.enemies.map((x) => x.enemy_id)]);
    showIdeas(true);
  } catch (e) { /* the Lab's own list still guards the names */ }
}

async function loadLists(): Promise<void> {
  const d = await api<FusionModelsReply>("/api/models");
  rookieNote.textContent = d.rookie_note;
  entries = [
    ...d.models.map((m): DonorEntry => ({ id: m.id, name: m.name, blocked: m.blocked, fusion: false })),
    ...d.fusions.map((f): DonorEntry => ({ id: f.id, name: (f.name ?? "Fusion") + " (" + f.id + ")", blocked: f.blocked, fusion: true })),
  ];
  entryById = new Map(entries.map((e) => [e.id, e]));
  knownNames = knownSet(entries.filter((e) => !e.fusion).map((e) => e.name));
  void loadKnownNames();
  await loadBodyKinds();
  await loadFavs();
}

async function randomFusion(): Promise<void> {
  errorBox.textContent = ""; randomWhy.textContent = "";
  const h = notify.begin("random", "Choosing a random fusion...", [randomBtn]);
  if (!h) return;
  setStep(1);
  try {
    const d = await api<FusionRandomReply>("/api/random");
    if (d.error) { errorBox.textContent = d.error; h.fail("Random failed: " + d.error); return; }
    reuseOut = null;
    baseId = d.base;
    swaps = []; owns = [];
    choices = choicesFromOps(d.ops);
    const ul = el("ul");
    li(ul, "Torso " + d.base_name + " (picked at random, not a rookie).");
    for (const r of d.reasons) li(ul, r);
    randomWhy.appendChild(ul);
    await refreshAll();
    h.ok("Random fusion: torso " + d.base_name + ", " + d.ops.length + " change" + (d.ops.length === 1 ? "" : "s") + ". The reasons are in Step 1. Press Build to make it.");
  } catch (e) { errorBox.textContent = "Helper server not reachable: " + errText(e); h.fail("Random failed: the helper did not answer (" + errText(e) + ")."); }
  finally { h.finish(); }
}

// ---- the four steps (the open one is remembered) and the library drawer
const STEP_KEY = "fusionlab.step";
const stepTabs = [1, 2, 3, 4].map((n) => elOf("tab" + n, HTMLButtonElement));
let stepNo = 1;

function setStep(n: number): void {
  stepNo = n;
  stepTabs.forEach((t, i) => { const on = i + 1 === n; t.setAttribute("aria-selected", String(on)); t.tabIndex = on ? 0 : -1; });
  [1, 2, 3, 4].forEach((k) => { elOf("step" + k, HTMLElement).hidden = k !== n; });
  try { window.localStorage.setItem(STEP_KEY, String(n)); } catch { /* not remembered */ }
}

stepTabs.forEach((t, i) => {
  t.onclick = () => { setStep(i + 1); };
  t.onkeydown = (ev) => {
    const to = ev.key === "ArrowRight" ? i + 1 : ev.key === "ArrowLeft" ? i - 1 : -1;
    const next = stepTabs[to];
    if (next) { ev.preventDefault(); setStep(to + 1); next.focus(); }
  };
});

const drawer = elOf("drawer", HTMLElement);
const scrim = elOf("scrim", HTMLDivElement);
const libOpenBtn = elOf("libOpen", HTMLButtonElement);
const libCloseBtn = elOf("libClose", HTMLButtonElement);
let libReturn: HTMLElement | null = null;
function openLibrary(): void {
  libReturn = document.activeElement instanceof HTMLElement ? document.activeElement : libOpenBtn;
  drawer.classList.add("on"); scrim.classList.add("on");
  libOpenBtn.setAttribute("aria-expanded", "true");
  library.opened(true);
  elOf("libQ", HTMLInputElement).focus();
}
function closeLibrary(): void {
  if (!drawer.classList.contains("on")) return;
  drawer.classList.remove("on"); scrim.classList.remove("on");
  libOpenBtn.setAttribute("aria-expanded", "false");
  library.opened(false);
  (libReturn && libReturn.isConnected ? libReturn : libOpenBtn).focus();
}
libOpenBtn.onclick = () => { if (drawer.classList.contains("on")) closeLibrary(); else openLibrary(); };
elOf("libOpen2", HTMLButtonElement).onclick = () => { openLibrary(); };
libCloseBtn.onclick = () => { closeLibrary(); };
scrim.onclick = () => { closeLibrary(); };
document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && drawer.classList.contains("on") && !picker.open) closeLibrary(); });
elOf("nameEdit", HTMLButtonElement).onclick = () => { setStep(3); favNameInput.focus(); };
favNameInput.addEventListener("input", () => { nameChanged(); });
toStep4Btn.onclick = () => { setStep(4); };

randomBtn.onclick = () => { void randomFusion(); };
elOf("markOpen", HTMLButtonElement).onclick = () => { openPicker(MARK_CELL); };
elOf("swapOpen", HTMLButtonElement).onclick = () => { void openSwap(); };
buildBtn.onclick = () => { void build(); };
battleBtn.onclick = () => {
  void notify.run("battle", "Reading the battle data...", [battleBtn], () => showBattle(), { ok: () => "Battle data is shown in the Battle data fold (Step 4).", problem: (r) => r });
};
saveBtn.onclick = () => { void save(); };
moreNamesBtn.onclick = () => { showIdeas(false); notify.say("ok", moreNamesWords([...nameIdeas.querySelectorAll("button")].map((b) => b.textContent ?? ""))); };
sideNote.textContent = SIDE_NOTE + " A piece taken from the opposite side is mirrored.";
buildCards();
{
  let first = 1;
  try { first = Number(window.localStorage.getItem(STEP_KEY)); } catch { /* the first step */ }
  setStep(first >= 1 && first <= 4 ? Math.trunc(first) : 1);
}
refreshStatus();
loadLists()
  .then(async () => { helperNote.textContent = "helper connected"; helperNote.className = "small up"; try { has = (await api<FusionHasReply>("/api/has")).has; } catch (e) { has = {}; } })
  .catch((e) => { helperNote.textContent = "helper NOT reachable on " + API + ": " + errText(e); helperNote.className = "small down"; });
