// Fusion Lab: the BOSS form of Step 4 for the saved fusion that is open: stage, theme chips, difficulty picker, Strength and HP sliders with live words,
// Make / Update boss and Remove boss. The numbers come from the helper (tools/fusion_battle.py, fusion_theme.py); this file only asks and says.
// Every change says at once what happened ("Boss updated: Hard, 1.6 win ratio.") on the shared message line and near the buttons.
import type {
  FusionBossBalance, FusionBossDeleteReply, FusionBossInfo, FusionBossReply, FusionBossThemeReply, FusionBossTuneReply, FusionFavorite, FusionStage, FusionThemeInfo,
} from "./types/fusion-lab.js";
import { removeBossNote } from "./fusion-lab-boss-file.js";
import { THEME_CHOICES, bossThemeLines, themePreviewLines } from "./fusion-lab-theme.js";
import { DIFFICULTIES, balanceText, bossShort, bossUpdated, labelOn } from "./fusion-lab-library-logic.js";
import type { LibApiBody } from "./fusion-lab-library-logic.js";
import { reasonOf } from "./fusion-lab-notify.js";
import type { KeepForBoss } from "./fusion-lab-colour.js";
import type { ActionHandle, FusionNotify } from "./fusion-lab-notify.js";

/** what the page read from the helper: the saved fusions, the bosses (info by "lab_<model>"), the stages and the themes; the form edits `info` in place after a change */
export interface BossData {
  favs: FusionFavorite[];
  bossIds: Set<string>;
  info: Record<string, FusionBossInfo>;
  stages: FusionStage[];
  themes: FusionThemeInfo[];
  /** why the boss list could not be read (null = it was read) */
  error: string | null;
}

export interface BossFormDeps {
  root: HTMLElement;
  /** the badge in the fold's title ("Boss: Hard") */
  badge: HTMLElement;
  api: <T>(path: string, body?: LibApiBody) => Promise<T>;
  notify: FusionNotify;
  /** the fusion that is built or loaded now (null = none) */
  current: () => string | null;
  /** the model on show in the 3D window: a colour variation of this fusion makes the boss fight in it */
  shown: () => string | null;
  /** colour changes on show but not kept are saved as a variation and shown first (the boss fights in what the Lab shows); "none" = nothing to keep */
  keepColours: (fusionName: string) => Promise<KeepForBoss>;
  /** read the lists again (after a boss is made or removed) */
  refresh: () => Promise<void>;
  /** a boss's numbers changed in `info`: the Library line should say it */
  changed: () => void;
}

const MIN_STRENGTH = 25, MAX_STRENGTH = 1000, MIN_HP = 10, MAX_HP = 1000;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

interface Note { text: string; cls: "ok" | "err" | "small"; }

export class FusionBossForm {
  private readonly d: BossFormDeps;
  private data: BossData | null = null;
  /** the stage and the theme picked for a fusion (by model); a theme "" = None picked on purpose */
  private readonly stagePick = new Map<string, string>();
  private readonly themePick = new Map<string, string>();
  /** what each fusion's form said last */
  private readonly notes = new Map<string, Note>();
  /** the sliders of the fusion drawn now */
  private strength = 100;
  private hpPct = 100;
  private touched = false;
  private timer = 0;
  private seq = 0;
  private drawnKey = "";
  private lastModel = "";
  private ui: { strengthOut: HTMLElement; hpOut: HTMLElement; strengthIn: HTMLInputElement; hpIn: HTMLInputElement; level: HTMLElement | null; stats: HTMLElement | null; picker: HTMLButtonElement[] } | null = null;

  constructor(deps: BossFormDeps) { this.d = deps; }

  /** the theme picked on the fusion's form, else the one its boss has (for "Suggest theme colours") */
  themeOf(model: string | null): string | null {
    if (!model) return null;
    return (this.themePick.has(model) ? this.themePick.get(model) : this.data?.info["lab_" + model]?.theme?.id) || null;
  }

  /** new data from the helper: draw again */
  update(data: BossData): void {
    this.data = data;
    this.draw();
  }

  /** the open fusion may have changed (a build, a load): draw again only if it did */
  sync(): void {
    if (this.data && this.keyNow() !== this.drawnKey) this.draw();
  }

  private keyNow(): string {
    const m = this.d.current();
    const saved = m !== null && this.data !== null && this.data.favs.some((f) => f.model === m);
    return (m ?? "") + "|" + String(saved);
  }

  private favOf(model: string | null): FusionFavorite | null {
    return model && this.data ? this.data.favs.find((f) => f.model === model) ?? null : null;
  }

  private infoOf(model: string): FusionBossInfo | undefined { return this.data?.info["lab_" + model]; }
  private isBoss(model: string): boolean { return this.data?.bossIds.has("lab_" + model) === true; }

  private setNote(model: string, text: string, cls: Note["cls"]): void {
    this.notes.set(model, { text, cls });
    if (this.d.current() === model) this.draw();
  }

  private draw(): void {
    const root = this.d.root;
    this.drawnKey = this.keyNow();
    window.clearTimeout(this.timer);
    root.textContent = "";
    this.ui = null;
    const model = this.d.current();
    const data = this.data;
    const fav = this.favOf(model);
    if (!model || !data || !fav) {
      this.d.badge.hidden = true;
      root.appendChild(el("div", "note", model ? "Save the fusion first (Save to library above). A boss is made from a saved fusion." : "Build a fusion and save it first. A boss is made from a saved fusion."));
      return;
    }
    if (model !== this.lastModel) { this.lastModel = model; this.touched = false; this.strength = 100; this.hpPct = 100; }
    const boss = this.isBoss(model);
    const info = this.infoOf(model);
    const balance = info?.balance?.band ? info.balance : null;     // a boss saved before the strength scaler has no band until it is updated
    this.d.badge.hidden = !boss;
    this.d.badge.textContent = boss ? "Boss: " + (balance ? balance.label : "no numbers yet") : "";
    if (data.error) root.appendChild(el("div", "note err", "The boss list could not be read: " + data.error));
    this.strength = balance ? balance.strength : this.strength;
    this.hpPct = balance ? balance.hp_pct : this.hpPct;
    if (!balance && !this.touched) { this.strength = 100; this.hpPct = 100; }

    // stage
    const stageRow = el("div", "row");
    const stageLab = el("label", "small", "Stage"); stageLab.htmlFor = "bossStage";
    const stage = el("select", "field"); stage.id = "bossStage";
    const none = el("option", undefined, "Stage this boss belongs to..."); none.value = ""; stage.appendChild(none);
    for (const st of data.stages) { const o = el("option", undefined, st.name); o.value = st.id; stage.appendChild(o); }
    stage.value = this.stagePick.get(model) ?? info?.stage ?? "";
    stageRow.append(stageLab, stage);
    root.appendChild(stageRow);

    // theme chips
    const themeSec = el("div", "sec");
    themeSec.appendChild(el("span", "small", "Theme"));
    const chips = el("div", "pillrow"); chips.setAttribute("role", "group"); chips.setAttribute("aria-label", "Theme of this boss");
    const picked = this.themePick.get(model) ?? info?.theme?.id ?? "";
    const chipButtons: HTMLButtonElement[] = [];
    for (const t of THEME_CHOICES) {
      const c = el("button", "chip", t.name); c.type = "button";
      c.setAttribute("aria-pressed", String(t.id === picked));
      c.onclick = () => { void this.pickTheme(fav, t.id, t.name, chipButtons); };
      chips.appendChild(c); chipButtons.push(c);
    }
    themeSec.appendChild(chips);
    const themeLines = el("div", "small themelines");
    for (const l of this.themeLines(model, boss, info)) themeLines.appendChild(el("div", undefined, l));
    themeSec.appendChild(themeLines);
    root.appendChild(themeSec);

    // difficulty
    const diffSec = el("div", "sec");
    diffSec.appendChild(el("span", "small", "Difficulty"));
    const seg = el("div", "seg diff"); seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Difficulty of this boss");
    const picker: HTMLButtonElement[] = [];
    const lit = balance ? labelOn(balance.label) : null;
    for (const name of DIFFICULTIES) {
      const b = el("button", undefined, name); b.type = "button"; b.dataset["d"] = name;
      b.setAttribute("aria-pressed", String(lit === name));
      b.disabled = !boss || !balance;
      b.onclick = () => { void this.pickDifficulty(fav, name, picker); };
      seg.appendChild(b); picker.push(b);
    }
    diffSec.appendChild(seg);
    if (!boss) diffSec.appendChild(el("div", "small", "The picker works once the boss is made. Until then the sliders below set how strong it starts."));
    else if (!balance) diffSec.appendChild(el("div", "small", "Pick the stage and press Update boss to give this boss its strength numbers."));
    root.appendChild(diffSec);

    // sliders
    const strengthIn = el("input"); strengthIn.type = "range"; strengthIn.id = "bossStr"; strengthIn.min = String(MIN_STRENGTH); strengthIn.max = String(MAX_STRENGTH); strengthIn.step = "1"; strengthIn.value = String(this.strength);
    const hpIn = el("input"); hpIn.type = "range"; hpIn.id = "bossHp"; hpIn.min = String(MIN_HP); hpIn.max = String(MAX_HP); hpIn.step = "1"; hpIn.value = String(this.hpPct);
    const strengthOut = el("span", "num small", this.strength + "%"); strengthOut.setAttribute("aria-live", "off");
    const hpOut = el("span", "num small", this.hpPct + "%");
    const sRow = el("div", "slider"); const sLab = el("label", undefined, "Strength"); sLab.htmlFor = "bossStr";
    sRow.append(sLab, strengthIn, strengthOut);
    const hRow = el("div", "slider"); const hLab = el("label", undefined, "HP"); hLab.htmlFor = "bossHp";
    hRow.append(hLab, hpIn, hpOut);
    root.append(sRow, hRow, el("div", "small", "100% is fair for the stage. Strength " + MIN_STRENGTH + "-" + MAX_STRENGTH + "%, HP " + MIN_HP + "-" + MAX_HP + "%."));
    const level = balance ? el("b", undefined, balance.label) : null;
    const stats = el("div", "stat");
    this.ui = { strengthOut, hpOut, strengthIn, hpIn, level, stats, picker };
    this.paintStats(balance);
    root.appendChild(stats);
    strengthIn.oninput = () => { this.strength = Number(strengthIn.value); this.touched = true; strengthOut.textContent = this.strength + "%"; this.slid(fav); };
    hpIn.oninput = () => { this.hpPct = Number(hpIn.value); this.touched = true; hpOut.textContent = this.hpPct + "%"; this.slid(fav); };

    // buttons
    const acts = el("div", "row");
    const make = el("button", "btn main", boss ? "Update boss" : "Make boss"); make.type = "button";
    const remove = el("button", "btn danger", "Remove boss"); remove.type = "button";
    make.disabled = stage.value === "";
    stage.onchange = () => { this.stagePick.set(model, stage.value); make.disabled = stage.value === ""; hint.hidden = stage.value !== ""; };
    make.onclick = () => { void this.make(fav, stage.value, make, remove, boss); };
    remove.onclick = () => { void this.remove(fav, make, remove); };
    acts.appendChild(make);
    if (boss) acts.appendChild(remove);
    const hint = el("span", "small warn", "Pick the stage first."); hint.hidden = stage.value !== "";
    acts.appendChild(hint);
    root.appendChild(acts);
    const note = this.notes.get(model);
    if (note) { const n = el("div", note.cls, note.text); n.setAttribute("role", "status"); root.appendChild(n); }
    else if (boss && balance) root.appendChild(el("div", "small", balanceText(balance)));
    if (boss) root.appendChild(el("div", "small", "In the game: tick F2 -> Extras -> Fusion bosses, then dev toolset (F2) -> Battles -> Fusion Lab bosses."));
  }

  private paintStats(b: FusionBossBalance | null): void {
    const ui = this.ui;
    if (!ui || !ui.stats) return;
    ui.stats.textContent = "";
    const add = (k: string, v: string): void => { const c = el("div", undefined, k); c.appendChild(el("b", undefined, v)); ui.stats?.appendChild(c); };
    if (!b) { add("Label", "after Make boss"); return; }
    add("Label", b.label);
    add("A hit takes", b.dmg_pct + "% of a partner");
    add("Party needs", b.t_win + " turns");
    add("Win ratio", String(Math.round(b.ratio * 100) / 100));
    if (b.label === "Not winnable") ui.stats.appendChild(el("div", "note", "This boss cannot be won with a normal party. That is allowed here."));
  }

  private themeLines(model: string, boss: boolean, info: FusionBossInfo | undefined): string[] {
    if (boss && info?.theme) return bossThemeLines(info.theme);
    const id = this.themePick.get(model);
    const t = id ? this.data?.themes.find((x) => x.id === id) : undefined;
    if (!t) return id ? ["The theme list could not be read from the helper."] : [];
    return [...themePreviewLines(t), boss ? "" : "The theme is applied when you press Make boss."].filter((x) => x !== "");
  }

  /** a chip was clicked: a boss takes the theme at once (the helper refits it), a fusion that is not a boss yet only remembers it */
  private async pickTheme(fav: FusionFavorite, id: string, name: string, chips: HTMLButtonElement[]): Promise<void> {
    this.themePick.set(fav.model, id);
    if (!this.isBoss(fav.model)) {
      this.d.notify.say("ok", id ? "Theme " + name + " picked. It is applied when you press Make boss." : "No theme. The boss keeps its own moves and resistances.");
      this.draw();
      return;
    }
    const h = this.d.notify.begin("theme:" + fav.model, id ? "Setting the theme " + name + "..." : "Taking the theme off...", chips);
    if (!h) return;
    try {
      const r = await this.d.api<FusionBossThemeReply>("/api/boss/theme", { model: fav.model, theme: id });
      if (!r.ok) { this.fail(h, fav.model, "Theme not set: " + (r.error ?? "the helper said no") + "."); return; }
      await this.d.refresh();
      const b = this.infoOf(fav.model)?.balance;
      const text = (id ? "Theme " + name + " set. " : "Theme removed: the boss has its own moves and resistances again. ") + (b?.band ? bossShort(b) + "." : "Pick the stage and press Update boss to give it strength numbers.");
      this.notes.set(fav.model, { text, cls: "ok" });
      h.ok(text);
      this.draw();
    } catch (e) { this.fail(h, fav.model, "Theme not set: the Lab helper did not answer (" + reasonOf(e) + ")."); }
  }

  private fail(h: ActionHandle, model: string, text: string): void {
    this.notes.set(model, { text, cls: "err" });
    h.fail(text);
    this.draw();
  }

  /** a difficulty button: the helper sets the strength for that label */
  private async pickDifficulty(fav: FusionFavorite, label: string, picker: HTMLButtonElement[]): Promise<void> {
    window.clearTimeout(this.timer);
    const h = this.d.notify.begin("tune:" + fav.model, "Setting the difficulty to " + label + "...", picker);
    if (!h) return;
    try {
      const r = await this.d.api<FusionBossTuneReply>("/api/boss/tune", { model: fav.model, label });
      if (!r.ok || !r.balance) { h.fail("Difficulty not changed: " + (r.error ?? "the helper said no") + "."); return; }
      this.applyBalance(fav.model, r.balance);
      h.ok(bossUpdated(r.balance));
    } catch (e) { h.fail("Difficulty not changed: the Lab helper did not answer (" + reasonOf(e) + ")."); }
  }

  /** a slider moved: for a boss the helper refits it after a short pause (the newest answer wins) */
  private slid(fav: FusionFavorite): void {
    window.clearTimeout(this.timer);
    this.paintStats(this.infoOf(fav.model)?.balance ?? null);
    if (!this.isBoss(fav.model)) return;
    const mine = ++this.seq;
    this.d.notify.say("working", "Updating the boss...");
    this.timer = window.setTimeout(() => {
      void this.d.api<FusionBossTuneReply>("/api/boss/tune", { model: fav.model, strength: this.strength, hpPct: this.hpPct }).then((r) => {
        if (mine !== this.seq) return;
        if (r.ok && r.balance) { this.applyBalance(fav.model, r.balance); this.d.notify.say("ok", bossUpdated(r.balance)); }
        else this.d.notify.say("error", "Boss not updated: " + (r.error ?? "the helper said no") + ".");
      }, (e: unknown) => { if (mine === this.seq) this.d.notify.say("error", "Boss not updated: the Lab helper did not answer (" + reasonOf(e) + ")."); });
    }, 150);
  }

  /** the helper's new numbers: the sliders, the picker and the stat boxes follow them, and the Library line is drawn again */
  private applyBalance(model: string, b: FusionBossBalance): void {
    const rec = this.data?.info["lab_" + model];
    if (rec) rec.balance = b; else if (this.data) this.data.info["lab_" + model] = { balance: b };
    this.strength = b.strength; this.hpPct = b.hp_pct;
    const ui = this.ui;
    if (ui && this.d.current() === model) {
      ui.strengthIn.value = String(b.strength); ui.hpIn.value = String(b.hp_pct);
      ui.strengthOut.textContent = b.strength + "%"; ui.hpOut.textContent = b.hp_pct + "%";
      const lit = labelOn(b.label);
      for (const p of ui.picker) { p.setAttribute("aria-pressed", String(p.dataset["d"] === lit)); p.disabled = false; }
      this.paintStats(b);
    }
    this.d.badge.textContent = "Boss: " + b.label;
    this.notes.delete(model);
    this.d.changed();
  }

  /** Make boss / Update boss */
  private async make(fav: FusionFavorite, stage: string, make: HTMLButtonElement, remove: HTMLButtonElement, wasBoss: boolean): Promise<void> {
    if (!stage) { this.d.notify.say("error", "Pick the stage this boss belongs to first."); return; }
    window.clearTimeout(this.timer);
    this.seq++;
    const h = this.d.notify.begin("boss:" + fav.model, (wasBoss ? "Updating the boss of '" : "Making a boss of '") + fav.name + "'...", [make, remove]);
    if (!h) return;
    try {
      const theme = this.themePick.get(fav.model);
      let shown = this.d.shown();
      let keptNote = "";
      const k = await this.d.keepColours(fav.name);
      if (k.kind === "failed") { this.fail(h, fav.model, "Boss not " + (wasBoss ? "updated" : "made") + ": your colour changes could not be saved first (" + k.error + ")."); return; }
      if (k.kind === "kept") { shown = k.id; keptNote = " Your colour changes were not kept yet, so they were saved as the variation '" + k.name + "' first."; h.update("Colours saved as '" + k.name + "'. " + (wasBoss ? "Updating" : "Making") + " the boss..."); }
      const body: LibApiBody = { model: fav.model, shown, stage, ...(wasBoss || this.touched ? { strength: this.strength, hpPct: this.hpPct } : {}), ...(theme !== undefined ? { theme } : {}) };
      const r = await this.d.api<FusionBossReply>("/api/boss", body);
      if (!(r.ok && r.boss)) { this.fail(h, fav.model, "Boss not " + (wasBoss ? "updated" : "made") + ": " + (r.error ?? "the helper said no") + "."); return; }
      const where = r.boss.modelFolder !== fav.model ? " It fights in the colour variation " + r.boss.modelFolder + "." : "";
      const text = (wasBoss ? "Boss updated: " : "Boss made: ") + bossShort(r.boss.balance) + ". Stage " + r.boss.balance.stage_name + "." + where + keptNote;
      this.notes.set(fav.model, { text, cls: "ok" });
      this.touched = false;
      await this.d.refresh();
      h.ok(text);
    } catch (e) { this.fail(h, fav.model, "Boss not " + (wasBoss ? "updated" : "made") + ": the Lab helper did not answer (" + reasonOf(e) + ")."); }
  }

  /** Remove boss: the helper's answer in its own words */
  private async remove(fav: FusionFavorite, make: HTMLButtonElement, remove: HTMLButtonElement): Promise<void> {
    window.clearTimeout(this.timer);
    this.seq++;
    const h = this.d.notify.begin("boss:" + fav.model, "Removing the boss of '" + fav.name + "'...", [make, remove]);
    if (!h) return;
    try {
      const note = removeBossNote(await this.d.api<FusionBossDeleteReply>("/api/boss/delete", { model: fav.model }));
      this.notes.set(fav.model, note);
      this.touched = false;
      if (note.cls === "err") { h.fail(note.text); this.draw(); return; }
      await this.d.refresh();
      h.ok(note.text);
    } catch (e) { this.fail(h, fav.model, "Remove boss failed: the Lab helper did not answer (" + reasonOf(e) + ")."); }
  }
}
