// web/ui-c/kit-window-page.ts -- the kit render of the row window page (lab, shop root, inn, demo): the shared kit parts from the
// claimed clips, after the readers (read-window.ts) and the kit fills (kit-window.ts, kit-confirm.ts, lists.ts, message.ts). Pure:
// claims and runs in, part descriptors out. No game state. It lives apart from pages.ts because the window page's last old route (the
// message band) has left: screens.ts's composeWindow / composeHelp call this render, composeCapsule too.
import { applyRel } from "./geometry.js";
import { N, ID, textPart } from "./base.js";
import { isCursorToken } from "./icons.js";
import { clipRect, claimedPlate, restOfRuns } from "./generic.js";
import { takeIn, readWindow } from "./read-window.js";
import { renderArrows, renderBackdrop, renderDetail, renderFolderPlate, renderHeader, renderInfoCard, renderMoneyPlate, renderPartnerCard, renderPickHighlight, renderShopDetail, renderSwitchWindow } from "./kit-window.js";
import { renderConfirm, renderSpinner, renderSpinArrows } from "./kit-confirm.js";
import { composeListPieces, composeListGrid } from "./lists.js";
import { renderHint, cyclePulse } from "./pages.js";
import { renderBookRows, renderBookFooter } from "./kit-book.js";
import { renderBandWindow } from "./message.js";
import type { UiRect, UiTextOpts } from "./types.js";
import type { UiClaimedPart, UiPart, UiRun, UiScreenContext } from "./types.js";

type PagePart = UiClaimedPart;

/** The options of the window page: the backdrop wash, the list word / caption and the help counter's "text is a message" flag. */
export interface WindowPageCfg {
    wash?: boolean;
    caption?: string | null;
    messageWindow?: boolean;
    word?: string | null;
}

const lbl = (key: string, str: string | undefined, rect: UiRect, sizeDp: number, lineDp: number, o: UiTextOpts = {}) => textPart(key, o.role ?? "label", str ?? "", rect, sizeDp, lineDp, { color: o.color ?? null, align: o.align ?? "left", maxDp: o.maxDp ?? 0, rel: o.rel, spacing: o.spacing });

/** Parts by claim: header / hint / name / money plates with their text, the window of rows, any other claimed plate plain. */
export function renderWindowPage({ parts, runs, stage }: UiScreenContext, cfg: WindowPageCfg = {}): UiPart[] {
    const out: UiPart[] = [], used = new Set<UiRun>();
    if (cfg.wash) out.push({ key: "wash", kind: "wash", part: "wash", layer: "under", full: true });
    const lists = parts.filter((p: PagePart) => p.part === "listWin").map(clipRect);
    const overList = (p: PagePart) => { const r = clipRect(p); return lists.some((l) => r.x < l.x + l.w && l.x < r.x + r.w && r.y < l.y + l.h && l.y < r.y + r.h); };
    // a partner picker (the lab / gym info card, the shop's "Equip who?" cards): its header, hints and cards wear the C2 alloy look
    const picker = readWindow({ parts, runs }).picker;
    // a paged item list (the bag, the shop lists) or the card album: the kit reader + KP-13/KP-18 render (lists.ts) owns those parts
    const list = parts.some((p: PagePart) => p.part === "listWin");
    const album = !list && parts.some((p: PagePart) => p.part === "gridArt") && parts.some((p: PagePart) => p.part === "pagePlate");
    const cursors = parts.filter((p: PagePart) => p.part === "pickHl").map(clipRect);
    parts.forEach((p: PagePart, i) => {
        if (album && p.part === "pagePlate") return;
        if (list && (p.part === "listWin" || p.part === "money" || p.part === "hint" || p.part === "detail" || p.part === "shopDetail" || p.part === "tabHdr" || p.part === "name")) return;
        if (album && (p.part === "header" || p.part === "hint")) return;
        if (p.part === "backdrop") renderBackdrop(p, {}, out);
        else if (p.part === "window") renderBookRows(p, i, runs, used, out);
        else if (p.part === "confirm") renderConfirm(p, i, runs, used, out);
        else if (p.part === "question") {
            // the help counter's topic page draws its text in this same window with no cursor: there it is a message (C9 9 band). Only
            // the owner can tell (the Yes / No opens with an empty window too), so it says so: cfg.messageWindow (screens.js composeHelp)
            const r = clipRect(p);
            const cursorIn = runs.some((m) => isCursorToken(m.text) && m.x >= r.x - 1 && m.x < r.x + r.w && m.y + 4.5 >= r.y && m.y + 4.5 < r.y + r.h);
            if (cursorIn || !cfg.messageWindow) renderConfirm(p, i, runs, used, out, true);
            else renderBandWindow(p, i, runs, used, out);
        }
        else if (p.part === "spinner") renderSpinner(p, i, runs, used, out);
        else if (p.part === "spinArrows") renderSpinArrows(p, i, parts, out);
        else if (p.part === "header") renderHeader(p, i, runs, used, out, overList(p), picker);
        else if (p.part === "hint") renderHint(p, i, runs, used, out, picker);
        else if (p.part === "info") renderInfoCard(p, i, runs, used, out);
        else if (p.part === "switchWin") renderSwitchWindow(p, i, out);
        else if (p.part === "name") {
            out.push(claimedPlate(p, i));
            for (const m of takeIn(runs, clipRect(p), used)) out.push(lbl(`name${i}.t`, m.text, applyRel({ x: m.x, y: clipRect(p).y + 0.5, w: 150, h: N(40) }, p.rel), 26, 40, { rel: p.rel, maxDp: 440 }));
        } else if (p.part === "money") renderMoneyPlate(p, i, runs, used, out);
        else if (p.part === "shopDetail") renderShopDetail(p, i, runs, used, out);
        else if (p.part === "pcard") renderPartnerCard(p, i, cursors, runs, used, out);
        else if (p.part === "pickHl") { if (!picker) renderPickHighlight(p, i, out); }
        else if (p.part === "detail") renderDetail(p, runs, used, out);
        else if (p.part === "footer") renderBookFooter(p, runs, used, out, stage);
        else if (p.part === "folder") renderFolderPlate(p, i, out);
        else if (p.shape) out.push(claimedPlate(p, i));
    });
    if (list || album) composeListPieces(parts, runs, used, out, { word: cfg.word ?? "ITEMS", caption: album ? null : cfg.caption ?? "SHOP" });
    composeListGrid(parts, runs, used, out, { pulse: cyclePulse });
    renderArrows(runs, used, out);
    restOfRuns(runs, used, ID, out, "w");
    return out;
}

/** The lab / gym partner pickers: plates by claim (info card, hints, header, window, stat window, TP plate) and all their text; capsules are art. */
export function composeCapsule({ parts, runs }: UiScreenContext) {
    return renderWindowPage({ parts, runs }, {});
}
