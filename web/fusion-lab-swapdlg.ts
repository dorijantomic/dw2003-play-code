// Fusion Lab: the "Swap by bones" window. Two 3D views side by side: the torso Digimon (click a bone = it and everything hanging from it lights; click a lit
// bone = only that bone leaves the set) and the donor (the helper's best suggestion lit, "Is this the bone you want?", or click your own, same rule).
// The rules are in fusion-lab-swap.ts; every set is checked by the helper (/api/subtree, /api/suggest) so a refusal comes in its plain words.
import { FusionBoneView } from "./fusion-lab-view.js";
import { plainWhy, rootOf, toggleBones } from "./fusion-lab-swap.js";
import type { FusionSkeleton, FusionSubtreeReply, FusionSuggestReply, FusionSuggestion } from "./types/fusion-lab.js";

export interface SwapDeps {
  getJson: <T>(path: string) => Promise<T>;
  nameOf: (id: string) => string;
  /** opens the page's Digimon search; gives the id picked, or null when it was closed */
  pickDonor: () => Promise<string | null>;
  /** opens the parts gallery for these torso bones; gives the Digimon and bones of the card clicked, or null when it was closed */
  pickPart: (baseModel: string, bones: number[]) => Promise<{ model: string; bones: number[] } | null>;
}
/** what the user decided: swap these torso bones for those donor bones, or (donor null) keep the torso's own bones and only change their size, or (attach a torso bone number) add the donor bones on that torso bone and keep every torso bone */
/** a swap set up before the window is shown: the donor, its bones, and the torso bones to light (none = nothing lit) */
export interface SwapPreset { donor: string; donorBones: number[]; baseBones: number[]; }
export interface SwapResult { donor: string | null; baseBones: number[]; donorBones: number[]; attach: number | null; }

function need<T extends HTMLElement>(id: string, kind: new () => T): T {
  const e = document.getElementById(id);
  if (!(e instanceof kind)) throw new Error("fusion-lab.html has no " + kind.name + " with id " + id);
  return e;
}
function errText(e: unknown): string { return e instanceof Error ? e.message : String(e); }
function say(box: HTMLElement, text: string, cls: string): void { box.className = cls; box.textContent = text; }

/** one 3D view with its set of lit bones and the helper's verdict on it */
class SetPane {
  readonly view: FusionBoneView;
  sk: FusionSkeleton | null = null;
  model: string | null = null;
  sel: number[] = [];
  ok = false;
  why = "";
  /** "left" / "right" / null (the middle of the body) / undefined (not known: a suggestion) */
  side: string | null | undefined = null;
  /** bones to show in the "swapped before" colour */
  saved: number[] = [];
  private token = 0;
  private readonly onChange: () => void;
  private readonly getJson: SwapDeps["getJson"];

  constructor(stage: HTMLElement, hover: HTMLElement, getJson: SwapDeps["getJson"], onChange: () => void, onClick: (bone: number, shift: boolean) => void) {
    this.getJson = getJson; this.onChange = onChange;
    this.view = new FusionBoneView(stage, {
      onPick: (bone, shift) => { onClick(bone, shift); },
      onHover: (bone) => { hover.textContent = bone === null ? "" : "Bone " + bone; },
    });
  }

  async load(model: string): Promise<void> {
    const sk = await this.getJson<FusionSkeleton>("/api/skeleton?model=" + encodeURIComponent(model));
    if (sk.error) throw new Error(sk.error);
    this.sk = sk; this.model = model; this.sel = []; this.ok = false; this.why = ""; this.side = null;
    this.view.setModel(sk);
  }

  dispose(): void { this.token++; this.view.dispose(); }

  paint(): void { this.view.showMarks(this.sel, this.saved); }

  /** set the selection to `bones`, checked by the helper unless `verdict` already says */
  async set(bones: number[], verdict: { ok: boolean; why: string | null; side: string | null | undefined } | null): Promise<void> {
    const mine = ++this.token;
    this.sel = bones; this.paint();
    if (!bones.length) { this.ok = false; this.why = ""; this.side = null; this.onChange(); return; }
    let v = verdict;
    if (!v && this.model) {
      try {
        const d = await this.getJson<FusionSuggestReply>("/api/suggest?base=" + this.model + "&bones=" + bones.join(",") + "&donor=" + this.model);
        v = { ok: d.ok, why: d.error ?? d.why, side: d.base_side ?? null };
      } catch (e) { v = { ok: false, why: errText(e), side: null }; }
    }
    if (mine !== this.token) return;
    this.ok = v?.ok ?? false; this.why = plainWhy(v?.why); this.side = v ? v.side : null;
    this.onChange();
  }

  /** a click on a bone: a lit one leaves the set, an unlit one lights its whole subtree (shift: added to the set) */
  async click(bone: number, shift: boolean): Promise<void> {
    if (!this.model) return;
    if (this.sel.includes(bone)) { await this.set(toggleBones(this.sel, bone, [], false), null); return; }
    let t: FusionSubtreeReply;
    try { t = await this.getJson<FusionSubtreeReply>("/api/subtree?model=" + this.model + "&bone=" + bone); }
    catch (e) { this.ok = false; this.why = errText(e); this.onChange(); return; }
    if (t.error) { this.ok = false; this.why = t.error; this.onChange(); return; }
    const bones = toggleBones(this.sel, bone, t.bones, shift);
    await this.set(bones, shift ? null : { ok: t.ok, why: t.why, side: t.side });
  }
}

export class FusionSwapDialog {
  private readonly dlg = need("swap", HTMLDialogElement);
  private readonly title = need("swapTitle", HTMLHeadingElement);
  private readonly closeBtn = need("swapClose", HTMLButtonElement);
  private readonly baseHead = need("swapBaseHead", HTMLHeadingElement);
  private readonly baseText = need("swapBaseText", HTMLDivElement);
  private readonly baseClear = need("swapBaseClear", HTMLButtonElement);
  private readonly donorHead = need("swapDonorHead", HTMLHeadingElement);
  private readonly donorText = need("swapDonorText", HTMLDivElement);
  private readonly donorPick = need("swapDonorPick", HTMLButtonElement);
  private readonly partPick = need("swapPartPick", HTMLButtonElement);
  private readonly ask = need("swapAsk", HTMLDivElement);
  private readonly go = need("swapGo", HTMLButtonElement);
  private readonly sizeOnly = need("swapSizeOnly", HTMLButtonElement);
  private readonly addHere = need("swapAddHere", HTMLButtonElement);
  private readonly deps: SwapDeps;
  private basePane: SetPane | null = null;
  private donorPaneV: SetPane | null = null;
  private baseModel = "";
  private donor: string | null = null;
  private sugg: FusionSuggestion[] = [];
  private suggWhy = "";
  /** which suggestion is lit (asking), or -1 once the donor set is the user's own or accepted */
  private shown = 0;
  private asking = false;
  private done: ((r: SwapResult | null) => void) | null = null;
  private asked = 0;

  constructor(deps: SwapDeps) {
    this.deps = deps;
    this.closeBtn.onclick = () => { this.dlg.close(); };
    this.dlg.addEventListener("close", () => { if (!this.dlg.open) this.finish(null); });
    this.baseClear.onclick = () => { void this.basePane?.set([], null); };
    this.donorPick.onclick = () => { void this.chooseDonor(); };
    this.partPick.onclick = () => { void this.choosePart(); };
    this.sizeOnly.onclick = () => {
      const b = this.basePane;
      if (!b || !b.ok || !b.sel.length) return;
      this.finish({ donor: null, baseBones: [...b.sel], donorBones: [], attach: null });
      this.dlg.close();
    };
    this.addHere.onclick = () => {
      const at = this.attachBone(), d = this.donorPaneV;
      if (at === null || !d || !this.donor || !this.readyAdd()) return;
      this.finish({ donor: this.donor, baseBones: [], donorBones: [...d.sel], attach: at });
      this.dlg.close();
    };
    this.go.onclick = () => {
      const b = this.basePane, d = this.donorPaneV;
      if (!b || !d || !this.donor || !this.ready()) return;
      this.finish({ donor: this.donor, baseBones: [...b.sel], donorBones: [...d.sel], attach: null });
      this.dlg.close();
    };
  }

  private finish(r: SwapResult | null): void { const d = this.done; this.done = null; if (d) d(r); }

  private ready(): boolean {
    const b = this.basePane, d = this.donorPaneV;
    return !!b && !!d && b.ok && b.sel.length > 0 && !!this.donor && !this.asking && d.ok && d.sel.length > 0;
  }

  /** the torso bone "Add here" hangs the donor part on: the top bone of the lit torso set (the bone that was clicked) */
  private attachBone(): number | null {
    const b = this.basePane;
    return b && b.sk && b.sel.length ? rootOf(b.sk.par, b.sel) : null;
  }

  /** a part can be added on the lit torso bone: the donor set is chosen and the helper accepts it (the torso set need not be swappable: nothing is replaced) */
  private readyAdd(): boolean {
    const d = this.donorPaneV;
    return this.attachBone() !== null && !!d && !!this.donor && !this.asking && d.ok && d.sel.length > 0;
  }

  private panes(): { base: SetPane; donor: SetPane } {
    if (!this.basePane) this.basePane = new SetPane(need("swapBaseStage", HTMLDivElement), need("swapBaseHover", HTMLDivElement), this.deps.getJson, () => { this.baseChanged(); }, (b, s) => { void this.basePane?.click(b, s); });
    if (!this.donorPaneV) this.donorPaneV = new SetPane(need("swapDonorStage", HTMLDivElement), need("swapDonorHover", HTMLDivElement), this.deps.getJson, () => { this.paintAll(); }, (b, s) => { void this.donorClick(b, s); });
    return { base: this.basePane, donor: this.donorPaneV };
  }

  private async donorClick(bone: number, shift: boolean): Promise<void> {
    const d = this.donorPaneV;
    if (!d || !this.donor) return;
    if (this.asking) { this.asking = false; await d.set([], null); }       // clicking the donor yourself = choosing your own
    await d.click(bone, shift);
  }

  /** the torso set changed: the donor suggestions are asked again */
  private baseChanged(): void {
    this.paintAll();
    if (this.donor) void this.suggest();
  }

  private async chooseDonor(): Promise<void> {
    const id = await this.deps.pickDonor();
    if (!id || !this.dlg.open) return;
    const { donor } = this.panes();
    this.donor = id;
    say(this.donorText, "Loading " + this.deps.nameOf(id) + "...", "small");
    try { await donor.load(id); } catch (e) { this.donor = null; say(this.donorText, "Could not load " + this.deps.nameOf(id) + ": " + errText(e), "err"); return; }
    await this.suggest();
  }

  /** the parts gallery: the best bones of every Digimon for the lit torso bones; a click on a card sets the donor and its bones at once */
  private async choosePart(): Promise<void> {
    const { base, donor } = this.panes();
    if (!base.ok || !base.sel.length) return;
    const got = await this.deps.pickPart(this.baseModel, [...base.sel]);
    if (!got || !this.dlg.open) return;
    this.donor = got.model;
    say(this.donorText, "Loading " + this.deps.nameOf(got.model) + "...", "small");
    try { await donor.load(got.model); } catch (e) { this.donor = null; say(this.donorText, "Could not load " + this.deps.nameOf(got.model) + ": " + errText(e), "err"); return; }
    this.asking = false; this.sugg = []; this.suggWhy = "";
    await donor.set(got.bones, { ok: true, why: null, side: undefined });
    this.paintAll();
  }

  /** light the torso bones (checked by the helper), then load the donor and light its bones: the same state as clicking a gallery card in this window */
  private async applyPreset(p: SwapPreset): Promise<void> {
    const { base, donor } = this.panes();
    if (p.baseBones.length) await base.set([...p.baseBones], null);
    if (!this.dlg.open) return;
    this.donor = p.donor;
    say(this.donorText, "Loading " + this.deps.nameOf(p.donor) + "...", "small");
    try { await donor.load(p.donor); } catch (e) { this.donor = null; say(this.donorText, "Could not load " + this.deps.nameOf(p.donor) + ": " + errText(e), "err"); return; }
    this.asking = false; this.sugg = []; this.suggWhy = "";
    await donor.set([...p.donorBones], { ok: true, why: null, side: undefined });
    this.paintAll();
  }

  /** ask the helper which donor bones fit the chosen torso bones best */
  private async suggest(): Promise<void> {
    const { base, donor } = this.panes();
    const mine = ++this.asked;
    this.sugg = []; this.suggWhy = ""; this.shown = 0;
    if (!this.donor || !base.sel.length || !base.ok) { this.asking = false; await donor.set([], null); this.paintAll(); return; }
    try {
      const d = await this.deps.getJson<FusionSuggestReply>("/api/suggest?base=" + this.baseModel + "&bones=" + base.sel.join(",") + "&donor=" + this.donor);
      if (mine !== this.asked) return;
      if (d.error) throw new Error(d.error);
      this.sugg = d.suggestions; this.suggWhy = d.ok ? "" : plainWhy(d.why);
    } catch (e) { if (mine !== this.asked) return; this.suggWhy = errText(e); }
    this.asking = this.sugg.length > 0;
    await donor.set([], null);
    this.paintAll();
  }

  private paintAll(): void {
    const b = this.basePane, d = this.donorPaneV;
    if (!b || !d) return;
    this.baseHead.textContent = "1. The part of " + this.deps.nameOf(this.baseModel) + " to replace";
    this.donorHead.textContent = this.donor ? "2. The part of " + this.deps.nameOf(this.donor) + " to put there" : "2. Choose the Digimon to take it from";
    // torso
    if (!b.sel.length) say(this.baseText, "Click a bone. It lights up with everything that hangs from it. Click a lit bone to take just that one out.", "small");
    else if (!b.ok) say(this.baseText, "Bones " + b.sel.join(", ") + " cannot be swapped: " + b.why + ".", "warn");
    else say(this.baseText, "Bones " + b.sel.join(", ") + (b.side ? " (" + b.side + " side)" : " (middle of the body)") + ". Click a lit bone to take it out.", "ok");
    this.baseClear.disabled = !b.sel.length;
    b.paint();
    // donor
    this.ask.textContent = "";
    this.donorPick.textContent = this.donor ? "Another Digimon..." : "Choose a Digimon...";
    this.partPick.disabled = !(b.ok && b.sel.length > 0);
    if (!this.donor) say(this.donorText, "Choose the Digimon whose part you want.", "small");
    else if (!b.sel.length) say(this.donorText, "Choose the torso part first.", "small");
    else if (this.asking) this.paintAsk();
    else if (d.sel.length) {
      if (d.ok) say(this.donorText, "Bones " + d.sel.join(", ") + (d.side === undefined ? "" : d.side ? " (" + d.side + " side)" : " (middle of the body)") + ". Click a lit bone to take it out, or another bone to start again.", "ok");
      else say(this.donorText, "Bones " + d.sel.join(", ") + " cannot be used: " + d.why + ".", "warn");
      this.addAskButtons();
      d.paint();
    } else {
      const own = "Click a bone of " + this.deps.nameOf(this.donor) + ". It lights up with everything that hangs from it.";
      say(this.donorText, !b.ok ? own + " The torso bones cannot be swapped, but a part can still be added on them (Add here)." : this.suggWhy ? this.suggWhy + "." : this.sugg.length ? own : "Nothing on " + this.deps.nameOf(this.donor) + " fits. Click the bone you want.", !b.ok ? "small" : this.suggWhy ? "warn" : "small");
      this.addAskButtons();
      d.paint();
    }
    this.go.disabled = !this.ready();
    this.sizeOnly.disabled = !b.ok || !b.sel.length;
    const at = this.attachBone();
    this.addHere.disabled = !this.readyAdd();
    this.addHere.textContent = at === null ? "Add here" : "Add here (torso bone " + at + ")";
  }

  /** the lit suggestion, its reason, and the question */
  private paintAsk(): void {
    const d = this.donorPaneV;
    const s = this.sugg[this.shown];
    if (!d || !s) return;
    d.view.showPiece(s.bones);
    say(this.donorText, (this.shown === 0 ? "Best match: bones " : "Other choice: bones ") + s.bones.join(", ") + ". " + s.reason.charAt(0).toUpperCase() + s.reason.slice(1) + ". Is this the bone you want?", "small");
    const use = document.createElement("button"); use.type = "button"; use.className = "btn main"; use.textContent = "Use this";
    use.onclick = () => { this.asking = false; void d.set(s.bones, { ok: true, why: null, side: undefined }).then(() => { this.paintAll(); }); };
    this.ask.appendChild(use);
    this.sugg.forEach((o, i) => {
      if (i === this.shown) return;
      const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.textContent = (i === 0 ? "Best match: " : "Other: ") + "bones " + o.bones.join(", ");
      b.onclick = () => { this.shown = i; this.paintAll(); };
      this.ask.appendChild(b);
    });
    this.ask.appendChild(this.ownButton());
  }

  private ownButton(): HTMLButtonElement {
    const own = document.createElement("button"); own.type = "button"; own.className = "btn"; own.textContent = "Pick my own";
    own.onclick = () => { this.asking = false; void this.donorPaneV?.set([], null).then(() => { this.paintAll(); }); };
    return own;
  }

  /** after a choice was made or none fits: the way back to the suggestions */
  private addAskButtons(): void {
    if (this.sugg.length) {
      const again = document.createElement("button"); again.type = "button"; again.className = "btn"; again.textContent = "Show the suggestions again";
      again.onclick = () => { this.asking = true; this.shown = 0; void this.donorPaneV?.set([], null).then(() => { this.paintAll(); }); };
      this.ask.appendChild(again);
    }
  }

  /** Open the window on the torso Digimon. `taken` = torso bones already in a swap (shown in their own colour). Resolves with the choice, or null. */
  async open(baseModel: string, taken: readonly number[], preset: SwapPreset | null = null): Promise<SwapResult | null> {
    this.baseModel = baseModel; this.donor = null; this.sugg = []; this.suggWhy = ""; this.asking = false; this.shown = 0;
    this.title.textContent = "Swap by bones";
    const result = new Promise<SwapResult | null>((resolve) => { this.done = resolve; });
    this.dlg.showModal();
    this.donorPaneV?.dispose(); this.donorPaneV = null;       // the donor view starts empty
    const { base } = this.panes();
    this.go.disabled = true; this.sizeOnly.disabled = true; this.addHere.disabled = true;
    this.baseText.textContent = "Loading " + this.deps.nameOf(baseModel) + "...";
    try {
      await base.load(baseModel);
      base.saved = [...taken];
    } catch (e) { say(this.baseText, "Could not load the model: " + errText(e), "err"); return result; }
    console.info("Fusion Lab swap view, graphics card: " + base.view.gpuName());
    base.paint();
    this.paintAll();
    if (preset) await this.applyPreset(preset);
    return result;
  }
}
