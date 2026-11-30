// Fusion Lab, Colours tab: "Export colours" (copy the colours of every part as text for an AI) and "Import colours" (paste what the AI sent back: one or many
// variations, each applied through the normal colour path and saved as its own variation). The text maths is in fusion-lab-colour-text.ts; the page gives the families
// and the way to paint (FusionColourIoHost), so there is only one colour engine.
import { formatColours, freeName, matchRows, parseColours } from "./fusion-lab-colour-text.js";
import type { FusionColourIoHost, ImportReport } from "./types/fusion-lab-colour-text.js";
import type { FusionNotify } from "./fusion-lab-notify.js";
import { reasonOf } from "./fusion-lab-notify.js";

function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** a list of names for a sentence: the first few, then "and n more" */
function some(items: readonly string[], n = 6): string {
  return items.slice(0, n).join("; ") + (items.length > n ? "; and " + (items.length - n) + " more" : "");
}

/** the words after an import: what was saved, what was not found, what was not a colour */
export function importWords(r: ImportReport): string {
  const parts: string[] = [];
  parts.push(r.saved.length ? "Saved " + r.saved.length + (r.saved.length === 1 ? " variation: " : " variations: ") + r.saved.join(", ") + "." : "No variation was saved.");
  if (r.unknown.length) parts.push("These names are not on this Digimon (the rest was still applied): " + some(r.unknown) + ".");
  if (r.bad.length) parts.push("These lines have no colour I can read (use #rrggbb): " + some(r.bad) + ".");
  if (r.same.length) parts.push("No change from the original colours, not saved: " + r.same.join(", ") + ".");
  if (r.failed.length) parts.push("Not saved: " + some(r.failed) + ".");
  if (r.ignored) parts.push(r.ignored + (r.ignored === 1 ? " line was" : " lines were") + " not a colour line and was skipped.");
  return parts.join(" ");
}

/** read the text and paint every variation of it; one report */
export async function importColours(text: string, host: FusionColourIoHost): Promise<ImportReport> {
  const parsed = parseColours(text);
  const rep: ImportReport = { saved: [], unknown: [], bad: [], same: [], failed: [], ignored: parsed.ignored };
  const known = host.families();
  const taken = host.variationNames();
  for (const v of parsed.variations) {
    for (const b of v.bad) if (!rep.bad.includes(b)) rep.bad.push(b);
    const m = matchRows(v.rows, known);
    for (const u of m.unknown) if (!rep.unknown.includes(u)) rep.unknown.push(u);
    if (!m.matched.length) { if (v.rows.length) rep.failed.push(v.name + " (no name matched)"); continue; }
    const name = freeName(v.name, taken);
    const out = await host.paint(name, m.matched);
    if (out === "saved") { rep.saved.push(name); taken.push(name); }
    else if (out === "same") rep.same.push(v.name);
    else rep.failed.push(v.name + " (" + out + ")");
  }
  return rep;
}

/** the two buttons and the paste box */
export function buildColourIo(host: FusionColourIoHost, notify: FusionNotify): HTMLElement {
  const row = mk("div", "row");
  const exp = mk("button", "btn", "Export colours"); exp.type = "button";
  exp.title = "Copy the colour of every part as text. Give it to an AI (Gemini...) and ask for variations, then use Import colours.";
  const dl = mk("button", "mini", "Download .txt"); dl.type = "button";
  const imp = mk("button", "btn", "Import colours"); imp.type = "button";
  imp.title = "Paste or open the text an AI made: every variation in it is applied and saved.";
  row.append(exp, dl, imp);

  const text = (): string | null => {
    const fams = host.families();
    if (!fams.length) { notify.say("error", "There are no colours to export yet. Choose a torso and press Find colours first."); return null; }
    return formatColours(fams.map((f) => ({ piece: f.piece, part: f.part, family: f.family, hex: f.hex })));
  };
  exp.onclick = () => {
    const t = text();
    if (t === null) return;
    const lines = t.split("\n").filter((l) => l !== "" && !l.startsWith("//")).length;
    navigator.clipboard.writeText(t).then(
      () => { notify.say("ok", "Copied " + lines + " colour lines. Paste them to an AI and ask for variations (it changes only the hex colours), then press Import colours."); },
      () => { notify.say("error", "The browser did not let me copy. Press Download .txt instead."); },
    );
  };
  dl.onclick = () => {
    const t = text();
    if (t === null) return;
    const a = mk("a");
    const url = URL.createObjectURL(new Blob([t], { type: "text/plain" }));
    a.href = url; a.download = "digimon-colours.txt";
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => { URL.revokeObjectURL(url); }, 2000);
    notify.say("ok", "Saved digimon-colours.txt to your downloads.");
  };

  const dlg = mk("dialog");
  const body = mk("div");
  body.style.cssText = "padding:14px;display:flex;flex-direction:column;gap:8px";
  const area = mk("textarea"); area.rows = 12; area.spellcheck = false;
  area.placeholder = "Variation: Fire\nHead / Whole piece / orange: #FF6A00\n...";
  area.setAttribute("aria-label", "Colour text to import");
  area.style.cssText = "width:100%;box-sizing:border-box;font-family:monospace";
  const file = mk("input"); file.type = "file"; file.accept = ".txt,text/plain";
  file.setAttribute("aria-label", "Open a colour text file");
  const acts = mk("div", "row");
  const go = mk("button", "btn main", "Apply and save"); go.type = "button";
  const cancel = mk("button", "btn", "Cancel"); cancel.type = "button";
  acts.append(go, cancel);
  body.append(mk("h3", undefined, "Import colours"), mk("div", "small", "Paste the text the AI sent back (one or several variations), or open a .txt file. Each variation is applied and saved as its own variation."), area, file, acts);
  dlg.appendChild(body);
  row.appendChild(dlg);
  imp.onclick = () => { if (!dlg.open) dlg.showModal(); area.focus(); };
  cancel.onclick = () => { dlg.close(); };
  file.onchange = () => {
    const f = file.files && file.files[0];
    if (!f) return;
    f.text().then((t) => { area.value = t; }, (e: unknown) => { notify.say("error", "Could not read that file: " + reasonOf(e)); });
  };
  go.onclick = () => {
    if (!parseColours(area.value).variations.length) { notify.say("error", "I found no colour lines. Each line looks like: Head / Whole piece / orange: #FF6A00"); return; }
    dlg.close();
    const h = notify.begin("import-colours", "Importing colours...", [imp, exp]);
    if (!h) return;
    importColours(area.value, host).then(
      (r) => { if (r.saved.length) h.ok(importWords(r)); else h.fail(importWords(r)); },
      (e: unknown) => { h.fail("Import failed: " + reasonOf(e)); },
    );
  };
  return row;
}
