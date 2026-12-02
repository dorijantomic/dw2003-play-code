// web/ui-c/kit-boxes.ts -- the shared-parts kit: KP-9 confirm and quantity box, KP-10 message band and balloon,
// KP-11 place card, KP-12 footer with keycaps (story 3.6). One DOM filler per part: a variant is an option of the
// filler, never a second function. Pure DOM: no game state, no session, no input. The row of KP-9 is the KP-2 focus
// row of story 3.4 and the keycap of KP-12 is the KP-8 keycap of story 3.5; both are handed in by the caller so this
// file never copies their look.
import { MIN_TEXT_PX } from "./text.js";

/** A rect in the mock's design px (3 per native px). */
export interface KitBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One row of the confirm box: the game's label and its optional right-anchored extra. */
export interface KitConfirmRow {
  label: string;
  extras?: string | undefined;
  focus?: boolean | undefined;
}

/** The KP-2 blade row filler (story 3.4) this part reuses for its rows. */
export type KitRowFiller = (row: KitConfirmRow) => HTMLElement;

/** A confirm box model: a prompt line and its rows. */
export interface KitConfirmModel {
  rows: KitConfirmRow[];
  prompt?: string | undefined;
  live?: boolean | undefined;
}

/** A quantity (number spinner) model: the count and its live edge. */
export interface KitSpinnerModel {
  count: number | string;
  live: boolean;
  prompt?: string | undefined;
}

/** KP-9 options: the KP-2 row filler, the prompt line and the live edge. */
export interface KitConfirmOpts {
  row?: KitRowFiller | undefined;
}

/** The balloon tail (C6): the body edge it hangs from, its base span and its tip, in design px. */
export interface KitMessageTail {
  side: "top" | "bottom";
  b0: number;
  b1: number;
  tip: [number, number];
}

/** A message band model: the system band and its lines. */
export interface KitBandModel {
  kind: "band";
  rect: KitBoxRect;
  lines: string[];
}

/** A balloon model: the body, an optional tail, the name tab and the more arrow. */
export interface KitBalloonModel {
  kind: "balloon";
  body: KitBoxRect;
  tail?: KitMessageTail | null | undefined;
  name?: string | undefined;
  text?: string | undefined;
  more?: boolean | undefined;
}

export type KitMessageModel = KitBandModel | KitBalloonModel;

/** One place-card bar: navy, blue or cyan, at the game's own design-px rect. */
export interface KitPlaceBar extends KitBoxRect {
  tone: "navy" | "blue" | "cyan";
}

/** The KP-11 model: the three bars and the area / place names. */
export interface KitPlaceCardModel {
  bars: KitPlaceBar[];
  area: string;
  place: string;
}

/** One keycap of a footer line: the pad token the game printed. */
export interface KitFooterKeycap {
  token: string;
  state: "on" | "off" | "empty";
}

/** The KP-8 keycap filler (story 3.5) this part reuses for its keycap line. */
export type KitKeycapFiller = (keycap: KitFooterKeycap) => HTMLElement;

/** One footer line: an optional keycap and its text. */
export interface KitFooterLine {
  keycap?: KitFooterKeycap | undefined;
  text: string;
}

/** The KP-12 model: one, two or many lines. */
export interface KitFooterModel {
  lines: KitFooterLine[];
}

/** KP-12 options: the KP-8 keycap filler. */
export interface KitFooterOpts {
  keycap?: KitKeycapFiller | undefined;
}

const DESIGN_ROW_H = 40;
const DESIGN_FOCUS_IN = 24;
const DESIGN_PLAIN_IN = 60;
const DESIGN_PROMPT_SIZE = 26;
const DESIGN_PROMPT_LINE = 40;
const DESIGN_COUNT_SIZE = 40;
const DESIGN_COUNT_LINE = 52;
const DESIGN_X_SIZE = 26;
const DESIGN_X_LINE = 40;
const DESIGN_ARROW_W = 24;
const DESIGN_ARROW_H = 56;
const DESIGN_BAND_SIZE = 32;
const DESIGN_BAND_LINE = 42;
const DESIGN_BALLOON_SIZE = 30;
const DESIGN_BALLOON_LINE = 42;
const DESIGN_NAME_SIZE = 22;
const DESIGN_NAME_LINE = 34;
const DESIGN_AREA_SIZE = 32;
const DESIGN_AREA_LINE = 44;
const DESIGN_PLACE_SIZE = 44;
const DESIGN_PLACE_LINE = 58;
const DESIGN_FOOT_SIZE = 28;
const DESIGN_FOOT_LINE = 40;
const DESIGN_MORE_W = 20;
const DESIGN_MORE_H = 30;

const el = (cls: string): HTMLElement => {
  const e = document.createElement("div");
  if (cls) e.className = cls;
  return e;
};

const length = (dp: number): string => `calc(${dp} * var(--d))`;

const box = (e: HTMLElement, r: KitBoxRect): void => {
  e.style.setProperty("left", length(r.x));
  e.style.setProperty("top", length(r.y));
  e.style.setProperty("width", length(r.w));
  e.style.setProperty("height", length(r.h));
};

const text = (cls: string, str: string, sizeDp: number): HTMLElement => {
  const e = el(`uic-kb-text ${cls}`);
  e.textContent = str;
  e.dataset.uicText = str;
  e.dataset.uicFits = "1";
  e.dataset.uicMinPx = String(MIN_TEXT_PX);
  e.style.setProperty("--uic-size", String(sizeDp));
  e.style.setProperty("--uic-min-px", String(MIN_TEXT_PX));
  return e;
};

const part = (name: string, cls: string): HTMLElement => {
  const e = el(`uic-kb-part ${cls}`);
  e.dataset.uicPart = name;
  return e;
};

const isConfirm = (m: KitConfirmModel | KitSpinnerModel): m is KitConfirmModel => Array.isArray((m as KitConfirmModel).rows);

/**
 * KP-9: the C5 confirm box and the number spinner. A model with `rows` is the confirm box; one with `count` is the
 * quantity box. The focused row is built by the KP-2 filler handed in `o.row` (story 3.4), never copied here; its
 * holder sits 24 design px in, a plain row 60. The edge is the live token when `live`, else the plain edge token.
 */
export function kitConfirm(m: KitConfirmModel | KitSpinnerModel, o: KitConfirmOpts = {}): HTMLElement {
  if (isConfirm(m)) {
    const root = part("confirm", "uic-kb-confirm");
    root.style.setProperty("--uic-confirm-edge", m.live ? "var(--c-focus)" : "var(--c-edge)");
    if (m.live) root.classList.add("uic-kb-live");
    const plate = el("uic-kb-confirm-plate");
    root.appendChild(plate);
    if (m.prompt) root.appendChild(text("uic-kb-confirm-prompt", m.prompt, DESIGN_PROMPT_SIZE)).style.setProperty("--uic-line", String(DESIGN_PROMPT_LINE));
    m.rows.forEach((row) => {
      const holder = el(`uic-kb-confirm-row${row.focus ? " uic-kb-on" : ""}`);
      holder.style.setProperty("left", length(row.focus ? DESIGN_FOCUS_IN : DESIGN_PLAIN_IN));
      holder.style.setProperty("height", length(DESIGN_ROW_H));
      if (o.row) {
        const built = o.row(row);
        if (row.focus) built.classList.add("uic-kb-confirm-focus");
        holder.appendChild(built);
      }
      root.appendChild(holder);
    });
    return root;
  }
  const root = part("quantity", "uic-kb-quantity");
  const edge = m.live ? "var(--c-focus)" : "var(--c-edge)";
  root.style.setProperty("--uic-quantity-edge", edge);
  if (m.live) root.classList.add("uic-kb-live");
  if (m.prompt) root.appendChild(text("uic-kb-quantity-prompt", m.prompt, DESIGN_PROMPT_SIZE));
  const plate = el("uic-kb-quantity-plate");
  plate.style.setProperty("--uic-quantity-edge", edge);
  root.appendChild(plate);
  const x = text("uic-kb-quantity-x", "X", DESIGN_X_SIZE);
  x.style.setProperty("--uic-line", String(DESIGN_X_LINE));
  root.appendChild(x);
  const count = text("uic-kb-quantity-count", String(m.count), DESIGN_COUNT_SIZE);
  count.style.setProperty("--uic-line", String(DESIGN_COUNT_LINE));
  root.appendChild(count);
  const up = el("uic-kb-arrow uic-kb-arrow-up");
  up.textContent = "\u25B2";
  up.setAttribute("aria-hidden", "true");
  up.style.setProperty("--uic-arrow-w", String(DESIGN_ARROW_W));
  up.style.setProperty("--uic-arrow-h", String(DESIGN_ARROW_H));
  root.appendChild(up);
  const down = el("uic-kb-arrow uic-kb-arrow-down");
  down.textContent = "\u25BC";
  down.setAttribute("aria-hidden", "true");
  down.style.setProperty("--uic-arrow-w", String(DESIGN_ARROW_W));
  down.style.setProperty("--uic-arrow-h", String(DESIGN_ARROW_H));
  root.appendChild(down);
  return root;
}

/**
 * KP-10: the message band and the NPC balloon. A balloon is one silhouette element (body + tail, the tail is a CSS
 * part of the same element), with an optional name tab and the more arrow, which is an element carrying
 * `data-uic-native`. The band takes its lines as the game's runs; the reveal stays the game's.
 */
export function kitMessage(m: KitMessageModel): HTMLElement {
  if (m.kind === "band") {
    const root = part("msgBand", "uic-kb-band");
    box(root, m.rect);
    m.lines.forEach((line) => {
      const t = text("uic-kb-band-line", line, DESIGN_BAND_SIZE);
      t.style.setProperty("--uic-line", String(DESIGN_BAND_LINE));
      root.appendChild(t);
    });
    return root;
  }
  const tail = m.tail ?? null;
  let x0 = m.body.x, y0 = m.body.y, x1 = m.body.x + m.body.w, y1 = m.body.y + m.body.h;
  if (tail) {
    x0 = Math.min(x0, tail.tip[0]);
    x1 = Math.max(x1, tail.tip[0]);
    y0 = Math.min(y0, tail.tip[1]);
    y1 = Math.max(y1, tail.tip[1]);
  }
  const root = part("balloon", "uic-kb-balloon");
  box(root, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  if (tail) {
    root.dataset.uicTail = tail.side;
    root.classList.add(tail.side === "top" ? "uic-kb-tail-top" : "uic-kb-tail-bottom");
    root.style.setProperty("--uic-tail-tip", length(tail.tip[0] - x0));
  }
  if (m.name) {
    const tab = el("uic-kb-balloon-name");
    const t = text("uic-kb-balloon-name-text", m.name, DESIGN_NAME_SIZE);
    t.style.setProperty("--uic-line", String(DESIGN_NAME_LINE));
    tab.appendChild(t);
    root.appendChild(tab);
  }
  if (m.text) {
    const t = text("uic-kb-balloon-text", m.text, DESIGN_BALLOON_SIZE);
    t.style.setProperty("--uic-line", String(DESIGN_BALLOON_LINE));
    box(t, { x: m.body.x - x0, y: m.body.y - y0, w: m.body.w, h: m.body.h });
    root.appendChild(t);
  }
  if (m.more) {
    const more = el("uic-kb-more");
    more.dataset.uicNative = JSON.stringify({ x: 0, y: 0, w: DESIGN_MORE_W, h: DESIGN_MORE_H });
    more.dataset.uicKind = "icon";
    more.style.setProperty("--uic-more-w", String(DESIGN_MORE_W));
    more.style.setProperty("--uic-more-h", String(DESIGN_MORE_H));
    root.appendChild(more);
  }
  return root;
}

/**
 * KP-11: the place card. The three bars (navy, blue, cyan) at the game's own design-px rects, the area name at
 * 32 / 44 and the place name at 44 / 58, both as text elements. The card's slit stays the scope's clip.
 */
export function kitPlaceCard(m: KitPlaceCardModel): HTMLElement {
  const root = part("place", "uic-kb-place");
  m.bars.forEach((b) => {
    const bar = el(`uic-kb-place-bar uic-kb-tone-${b.tone}`);
    box(bar, b);
    root.appendChild(bar);
  });
  const area = text("uic-kb-place-area", m.area, DESIGN_AREA_SIZE);
  area.style.setProperty("--uic-line", String(DESIGN_AREA_LINE));
  root.appendChild(area);
  const place = text("uic-kb-place-name", m.place, DESIGN_PLACE_SIZE);
  place.style.setProperty("--uic-line", String(DESIGN_PLACE_LINE));
  root.appendChild(place);
  return root;
}

/**
 * KP-12: the footer band under a page. One block for one line, two lines or many; each line with a keycap uses the
 * KP-8 keycap filler handed in `o.keycap` (story 3.5), never a copy. The text is one element per line.
 */
export function kitFooter(m: KitFooterModel, o: KitFooterOpts = {}): HTMLElement {
  const root = part("footer", "uic-kb-footer");
  const plate = el("uic-kb-footer-plate");
  root.appendChild(plate);
  m.lines.forEach((line) => {
    const row = el("uic-kb-footer-line");
    if (line.keycap && o.keycap) row.appendChild(o.keycap(line.keycap));
    const t = text("uic-kb-footer-text", line.text, DESIGN_FOOT_SIZE);
    t.style.setProperty("--uic-line", String(DESIGN_FOOT_LINE));
    row.appendChild(t);
    root.appendChild(row);
  });
  return root;
}

/** The four story-3.6 fillers, one per part (the part table of `kit-parts`). */
export const KIT_BOX_PARTS = Object.freeze({
  "KP-9": kitConfirm,
  "KP-10": kitMessage,
  "KP-11": kitPlaceCard,
  "KP-12": kitFooter,
});
