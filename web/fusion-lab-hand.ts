// Fusion Lab: the 3D window of Part 1b. Two jobs in one dialog:
//   look(): after a donor is chosen, show it in 3D with the chosen piece's bones lit and the rest dimmed; the user uses the piece,
//           goes back, or chooses to mark it by hand.
//   mark(): open any Digimon, click bones (shift-click = the chain between two clicks), name the piece, save it to the helper
//           (~/dw3-fusion/part_overrides.json, private). fuse.py uses a marked piece before its own finding.
import { FusionBoneView } from "./fusion-lab-view.js";
import type { BoneLook } from "./fusion-lab-view.js";
import { PIECES } from "./fusion-lab-pieces.js";
import { bonesText, clearMark, clickBone, depthOrder, emptyMark, markFrom, shiftClickBone, specBones, splitChains, undoMark } from "./fusion-lab-marks.js";
import type { MarkState } from "./fusion-lab-marks.js";
import type { FusionNotify } from "./fusion-lab-notify.js";
import type { FusionCandidate, FusionOverridesReply, FusionSkeleton } from "./types/fusion-lab.js";

/** What the hand window needs from the page. */
export interface HandDeps {
  getJson: <T>(path: string) => Promise<T>;
  postJson: <T>(path: string, body: { model: string; piece: string; bones: number[] | null }) => Promise<T>;
  nameOf: (id: string) => string;
  /** the page's message line and busy buttons */
  notify: FusionNotify;
  /** a piece was saved or removed on this model: the page forgets what it knew about it */
  changed: (model: string) => void;
}

/** What to show in look(): one candidate chain of a donor, or several to choose from. */
export interface LookRequest {
  model: string;
  title: string;
  /** the piece slot this is for (arms-left ...): "Mark by hand instead" starts on it */
  pieceId: string;
  cands: FusionCandidate[];
  /** the plain reason the parts could not be read (a piece marked by hand that cannot be used), or null */
  problem: string | null;
  /** the chain already chosen (re-opened from a card), or null */
  chosen: string | null;
  /** the text of the main button */
  useLabel: string;
}
export type LookResult = { action: "use"; spec: string | null } | { action: "mark" } | { action: "back" };

function need<T extends HTMLElement>(id: string, kind: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof kind)) throw new Error("fusion-lab.html has no " + kind.name + " with id " + id);
  return e;
}

function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }

export class FusionHand {
  private readonly dlg = need("hand", HTMLDialogElement);
  private readonly title = need("handTitle", HTMLHeadingElement);
  private readonly stage = need("handStage", HTMLDivElement);
  private readonly hint = need("handHint", HTMLDivElement);
  private readonly hover = need("handHover", HTMLDivElement);
  private readonly closeBtn = need("handClose", HTMLButtonElement);
  private readonly lookPane = need("lookPane", HTMLDivElement);
  private readonly lookText = need("lookText", HTMLParagraphElement);
  private readonly lookSelWrap = need("lookSelWrap", HTMLLabelElement);
  private readonly lookSel = need("lookSel", HTMLSelectElement);
  private readonly lookNote = need("lookNote", HTMLDivElement);
  private readonly lookUse = need("lookUse", HTMLButtonElement);
  private readonly lookMark = need("lookMark", HTMLButtonElement);
  private readonly lookBack = need("lookBack", HTMLButtonElement);
  private readonly markPane = need("markPane", HTMLDivElement);
  private readonly markPiece = need("markPiece", HTMLSelectElement);
  private readonly markBones = need("markBones", HTMLSpanElement);
  private readonly markNote = need("markNote", HTMLDivElement);
  private readonly markUndo = need("markUndo", HTMLButtonElement);
  private readonly markClear = need("markClear", HTMLButtonElement);
  private readonly markSave = need("markSave", HTMLButtonElement);
  private readonly markSaved = need("markSaved", HTMLUListElement);
  private readonly deps: HandDeps;
  private view: FusionBoneView | null = null;
  private sk: FusionSkeleton | null = null;
  private mode: "look" | "mark" | null = null;
  private state: MarkState = emptyMark();
  private saved: Record<string, number[]> = {};
  /** the note under the bone list is the fork warning (so it is cleared when the marking is fixed) */
  private forkShown = false;
  private done: ((r: LookResult) => void) | null = null;
  private lookReq: LookRequest | null = null;

  constructor(deps: HandDeps) {
    this.deps = deps;
    for (const p of PIECES) { const o = document.createElement("option"); o.value = p.id; o.textContent = p.label; this.markPiece.appendChild(o); }
    this.closeBtn.onclick = () => { this.dlg.close(); };
    // The close event arrives as a later task. When a button closed this window and the next view (mark after look) has already opened it again,
    // that late event must not end the new view at once: only a window that is really closed means "back".
    this.dlg.addEventListener("close", () => { if (!this.dlg.open) this.finish({ action: "back" }); });
    this.lookBack.onclick = () => { this.finish({ action: "back" }); this.dlg.close(); };
    this.lookMark.onclick = () => { this.finish({ action: "mark" }); this.dlg.close(); };
    this.lookUse.onclick = () => { this.finish({ action: "use", spec: this.lookSpec() }); this.dlg.close(); };
    this.lookSel.onchange = () => { this.paintLook(); };
    this.markPiece.onchange = () => { this.state = markFrom(this.saved[this.markPiece.value] ?? []); this.paintMark(); };
    this.markUndo.onclick = () => { this.state = undoMark(this.state); this.paintMark(); };
    this.markClear.onclick = () => { this.state = clearMark(this.state); this.paintMark(); };
    this.markSave.onclick = () => { void this.saveMark(this.markPiece.value, depthOrder(this.sk?.par ?? [], this.state.sel)); };
  }

  private finish(r: LookResult): void {
    const d = this.done;
    this.done = null;
    if (d) d(r);
  }

  private ensureView(): FusionBoneView {
    if (!this.view) {
      this.view = new FusionBoneView(this.stage, {
        onPick: (bone, shift, same) => { this.pick(bone, shift, same); },
        onHover: (bone) => { this.hover.textContent = bone === null ? "" : "Bone " + bone; },
      });
      console.info("Fusion Lab 3D view, graphics card: " + this.view.gpuName());
    }
    return this.view;
  }

  private async load(model: string): Promise<boolean> {
    const view = this.ensureView();
    this.hint.textContent = "Loading " + this.deps.nameOf(model) + "...";
    try {
      const sk = await this.deps.getJson<FusionSkeleton>("/api/skeleton?model=" + encodeURIComponent(model));
      if (sk.error) throw new Error(sk.error);
      this.sk = sk; this.saved = { ...sk.by_hand };
      view.setModel(sk);
      return true;
    } catch (e) {
      this.sk = null;
      this.hint.textContent = "Could not load the model: " + errText(e);
      return false;
    }
  }

  // ---- look
  private lookSpec(): string | null {
    const req = this.lookReq;
    if (!req) return null;
    if (req.cands.length === 1) return null;        // the only one: the card needs no choice
    return this.lookSel.value || null;
  }

  private lookCand(): FusionCandidate | undefined {
    const req = this.lookReq;
    if (!req) return undefined;
    if (req.cands.length === 1) return req.cands[0];
    return req.cands.find((c) => c.spec === this.lookSel.value);
  }

  private paintLook(): void {
    const req = this.lookReq, view = this.view;
    if (!req || !view) return;
    const c = this.lookCand();
    this.lookNote.textContent = "";
    if (c) {
      view.showPiece(specBones(c.spec));
      this.lookText.textContent = "Lit: bones " + specBones(c.spec).join(", ") + ".";
      if (c.by_hand) this.lookNote.appendChild(note("small", "Set by hand."));
      else if (!c.trusted) this.lookNote.appendChild(note("warn", "The tool is not sure this is the right part" + (c.reasons.length ? " (" + [...new Set(c.reasons)].join("; ") + ")" : "") + ". Check the lit bones, or mark the piece by hand."));
    } else {
      view.paint(new Array<BoneLook>(this.sk?.n ?? 0).fill("plain"));
      this.lookText.textContent = req.problem ?? (req.cands.length ? "Choose which part to use." : "The tool found no such part on this Digimon. Mark it by hand to use it.");
    }
    this.lookUse.disabled = req.cands.length > 1 && !c;
    this.hint.textContent = "Drag to turn, scroll to zoom. The lit bones are the piece.";
  }

  /** Show the donor with the piece lit. Resolves when the user decides. */
  async look(req: LookRequest): Promise<LookResult> {
    this.mode = "look"; this.lookReq = req;
    this.title.textContent = req.title;
    this.lookPane.hidden = false; this.markPane.hidden = true;
    this.lookUse.textContent = req.useLabel;
    this.lookSel.textContent = "";
    this.lookSelWrap.hidden = req.cands.length < 2;
    if (req.cands.length > 1) {
      const none = document.createElement("option"); none.value = ""; none.textContent = "pick one"; this.lookSel.appendChild(none);
      for (const c of req.cands) {
        const o = document.createElement("option"); o.value = c.spec;
        const where = c.index === 0 ? "highest" : c.index === req.cands.length - 1 ? "lowest" : "middle";
        o.textContent = (c.by_hand ? "(set by hand) " : c.trusted ? "" : "(not sure) ") + where + " on the body, " + c.text;
        this.lookSel.appendChild(o);
      }
      this.lookSel.value = req.chosen && req.cands.some((c) => c.spec === req.chosen) ? req.chosen : "";
    }
    const result = new Promise<LookResult>((resolve) => { this.done = resolve; });
    this.dlg.showModal();
    if (await this.load(req.model)) this.paintLook(); else this.lookUse.disabled = true;
    return result;
  }

  // ---- mark
  private paintMark(): void {
    const view = this.view, sk = this.sk;
    if (!view || !sk) return;
    const piece = this.markPiece.value;
    const others: number[] = [];
    for (const [pid, bs] of Object.entries(this.saved)) if (pid !== piece) others.push(...bs);
    view.showMarks(this.state.sel, others);
    const cut = splitChains(sk.par, this.state.sel);
    this.markBones.textContent = bonesText(sk.par, this.state.sel) + (cut.chains.length > 1 ? " (" + cut.chains.length + " chains: " + cut.chains.map((c) => c.join(" ")).join(" | ") + ")" : "");
    this.markUndo.disabled = this.state.undo.length === 0;
    this.markClear.disabled = this.state.sel.length === 0;
    this.markSave.disabled = this.state.sel.length === 0 || cut.reason !== null;
    this.markSave.textContent = this.saved[piece] ? "Save over the old " + labelOf(piece).toLowerCase() : "Save as " + labelOf(piece).toLowerCase();
    if (cut.reason) { this.markNote.replaceChildren(note("warn", cut.reason + ".")); this.forkShown = true; }
    else if (this.state.note) { this.markNote.replaceChildren(note("warn", this.state.note)); this.forkShown = false; }
    else if (this.forkShown) { this.markNote.textContent = ""; this.forkShown = false; }
    this.paintSaved();
  }

  private paintSaved(): void {
    this.markSaved.textContent = "";
    const sk = this.sk;
    const ids = PIECES.map((p) => p.id).filter((id) => this.saved[id]);
    if (!ids.length || !sk) { const l = document.createElement("li"); l.className = "small"; l.textContent = "Nothing marked on this Digimon yet."; this.markSaved.appendChild(l); return; }
    for (const id of ids) {
      const bs = this.saved[id] ?? [];
      const l = document.createElement("li");
      const t = document.createElement("span"); t.textContent = labelOf(id) + ": bones " + bonesText(sk.par, bs);
      const edit = document.createElement("button"); edit.type = "button"; edit.className = "mini"; edit.textContent = "Edit";
      edit.onclick = () => { this.markPiece.value = id; this.state = markFrom(bs); this.markNote.textContent = ""; this.paintMark(); };
      const rm = document.createElement("button"); rm.type = "button"; rm.className = "mini"; rm.textContent = "Remove";
      rm.onclick = () => { void this.saveMark(id, null); };
      l.append(t, edit, rm);
      this.markSaved.appendChild(l);
    }
  }

  private pick(hit: number, shift: boolean, same: readonly number[]): void {
    if (this.mode !== "mark" || !this.sk) return;
    this.markNote.textContent = "";
    // bones drawn exactly on top of each other: a click takes the next one not marked yet, so each can be reached; when all are marked it unmarks the first
    const bone = shift ? hit : same.find((b) => !this.state.sel.includes(b)) ?? hit;
    this.state = shift ? shiftClickBone(this.state, this.sk.par, bone) : clickBone(this.state, bone);
    if (same.length > 1 && !shift) this.state = { ...this.state, note: "Bones " + same.join(", ") + " lie on the same spot: click again to take the next one." };
    this.paintMark();
  }

  private async saveMark(piece: string, bones: number[] | null): Promise<void> {
    const sk = this.sk;
    if (!sk) return;
    const who = this.deps.nameOf(sk.model) + ": " + labelOf(piece);
    const h = this.deps.notify.begin("mark-save", (bones ? "Saving " : "Removing the mark of ") + who + "...", [this.markSave]);
    if (!h) return;
    try {
      const d = await this.deps.postJson<FusionOverridesReply>("/api/overrides", { model: sk.model, piece, bones });
      if (d.error || !d.ok) { this.markNote.replaceChildren(note("err", d.error ?? "Could not save.")); h.fail("Not saved: " + (d.error ?? "could not save") + "."); return; }
      this.saved = { ...(d.pieces ?? {}) };
      this.deps.changed(sk.model);
      this.markNote.replaceChildren(note("ok", bones ? labelOf(piece) + " saved. fuse.py uses it before its own finding." : labelOf(piece) + " mark removed."));
      h.ok(bones ? who + " saved. The next build uses it." : who + " mark removed.");
      this.state = !bones && this.markPiece.value === piece ? emptyMark() : { ...this.state, note: "" };     // the saved message must not be replaced by the last click note
      this.paintMark();
    } catch (e) { this.markNote.replaceChildren(note("err", "Helper server not reachable: " + errText(e))); h.fail("Not saved: the helper did not answer (" + errText(e) + ")."); }
    finally { h.finish(); }
  }

  /** Open a Digimon for marking pieces. Resolves when the window closes. */
  async mark(model: string, pieceId: string | null): Promise<void> {
    this.mode = "mark"; this.lookReq = null;
    this.title.textContent = "Mark pieces by hand: " + this.deps.nameOf(model);
    this.lookPane.hidden = true; this.markPane.hidden = false;
    this.markNote.textContent = "";
    this.state = emptyMark();
    const closed = new Promise<LookResult>((resolve) => { this.done = resolve; });
    this.dlg.showModal();
    if (await this.load(model)) {
      if (pieceId && PIECES.some((p) => p.id === pieceId)) this.markPiece.value = pieceId;
      this.state = markFrom(this.saved[this.markPiece.value] ?? []);
      this.hint.textContent = "Click a bone to add or remove it. Shift-click a second bone to take the whole chain between the two. Drag to turn, scroll to zoom.";
      this.paintMark();
    } else { this.markSave.disabled = true; this.markUndo.disabled = true; this.markClear.disabled = true; }
    await closed;
  }
}

function labelOf(pieceId: string): string { return PIECES.find((p) => p.id === pieceId)?.label ?? pieceId; }

function note(cls: string, text: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls; d.textContent = text;
  return d;
}
