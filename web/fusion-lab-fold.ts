// Fusion Lab: every panel folds and unfolds by clicking its header; the state is remembered in localStorage.
// A panel is a section.panel with a .panel-head (its h2 is the key and the keyboard handle); a details element folds by its own summary.

const PREFIX = "fusionlab.fold.";

/** the part of Storage the folds need */
export interface FoldStore { getItem(key: string): string | null; setItem(key: string, value: string): void; }

function store(): FoldStore | null {
  try { return window.localStorage; } catch { return null; }
}

function saved(s: FoldStore | null, id: string): "0" | "1" | null {
  try {
    const v = s ? s.getItem(PREFIX + id) : null;
    return v === "0" || v === "1" ? v : null;
  } catch { return null; }
}

function remember(s: FoldStore | null, id: string, folded: boolean): void {
  try { if (s) s.setItem(PREFIX + id, folded ? "1" : "0"); } catch { /* storage full or blocked: the fold just is not remembered */ }
}

/** the click came from a control inside the header (a button, a field): it is not a fold click */
function isControl(t: EventTarget | null, head: Element): boolean {
  if (!(t instanceof Element)) return false;
  const c = t.closest("button, input, select, textarea, a, label");
  return c !== null && head.contains(c);
}

function foldPanel(panel: HTMLElement, head: HTMLElement, s: FoldStore | null): void {
  const h = head.querySelector("h2");
  const id = h ? h.id || h.textContent || "" : "";
  if (!h || !id) return;
  h.tabIndex = 0;
  h.setAttribute("role", "button");
  const set = (folded: boolean, keep: boolean): void => {
    panel.classList.toggle("folded", folded);
    h.setAttribute("aria-expanded", String(!folded));
    if (keep) remember(s, id, folded);
  };
  set(saved(s, id) === "1", false);
  head.addEventListener("click", (e) => { if (!isControl(e.target, head)) set(!panel.classList.contains("folded"), true); });
  h.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); set(!panel.classList.contains("folded"), true); }
  });
}

/** make every panel and details block under root foldable; call once the panels have their headers */
export function initFold(root: ParentNode): void {
  const s = store();
  root.querySelectorAll<HTMLElement>("section.panel").forEach((panel) => {
    const head = panel.querySelector<HTMLElement>(":scope > .panel-head");
    if (head) foldPanel(panel, head, s);
  });
  root.querySelectorAll<HTMLDetailsElement>("details[id]").forEach((d) => {
    const v = saved(s, d.id);
    if (v !== null) d.open = v === "0";
    d.addEventListener("toggle", () => { remember(s, d.id, !d.open); });
  });
}
