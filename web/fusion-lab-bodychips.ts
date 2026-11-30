// Fusion Lab: the row of body-type buttons (All, Humanoid, Beast, ...) that sits above a Digimon list: the pickers and the parts gallery.
// One row per list; one click shows only that kind. The grouping itself is fusion-lab-bodygroups.ts.
import { BODY_GROUPS, countBodyGroups, inBodyGroup } from "./fusion-lab-bodygroups.js";
import type { BodyFilterId, BodyIndex } from "./fusion-lab-bodygroups.js";

export class BodyChips {
  private filter: BodyFilterId = "all";
  private readonly buttons = new Map<BodyFilterId, HTMLButtonElement>();
  private index: BodyIndex = new Map();
  private readonly onChange: () => void;

  /** `host` is emptied and filled with the buttons; `onChange` runs after a click */
  constructor(host: HTMLElement, onChange: () => void) {
    this.onChange = onChange;
    host.textContent = "";
    host.classList.add("bodychips");
    host.setAttribute("role", "group");
    host.setAttribute("aria-label", "Kind of Digimon");
    const all: { id: BodyFilterId; label: string }[] = [{ id: "all", label: "All" }, ...BODY_GROUPS];
    for (const g of all) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = g.label; b.dataset["group"] = g.id;
      b.onclick = () => { this.filter = g.id; this.mark(); this.onChange(); };
      this.buttons.set(g.id, b); host.appendChild(b);
    }
    this.mark();
  }

  get value(): BodyFilterId { return this.filter; }

  /** the groups of every Digimon id, from the helper */
  setIndex(index: BodyIndex): void { this.index = index; }

  /** true when the Digimon `id` passes the chosen kind */
  accepts(id: string): boolean { return inBodyGroup(this.index, id, this.filter); }

  /** back to All (a list was opened) */
  reset(): void { this.filter = "all"; this.mark(); }

  /** put the number of Digimon of each kind on the buttons (`ids` = the ids the list holds before this filter); a kind with none is greyed */
  count(ids: readonly string[]): void {
    const n = countBodyGroups(this.index, ids);
    for (const [id, b] of this.buttons) {
      const label = id === "all" ? "All" : (BODY_GROUPS.find((g) => g.id === id)?.label ?? id);
      b.textContent = label + " " + n[id];
      b.disabled = n[id] === 0 && id !== this.filter;
    }
  }

  private mark(): void { for (const [id, b] of this.buttons) b.setAttribute("aria-pressed", String(id === this.filter)); }
}
