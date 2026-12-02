// web/ui-c/sheets.ts -- look C kit T4: the info sheets (design C4) and the fight report (M-6). The composers here are thin:
// the readers (read-sheet.ts, read-report.ts) turn the frame into the model and the kit renders (sheets-kit.ts) place it.
//   composeVictory   the Data Burst victory page (one `vic` part from the owner's read-only view)
//   composeReport    the fight report (STFRPT, cyan family): reader + sheets-kit render
// Strings are the game's own runs; positions are the game's own draw positions (the `rel` matrix carries the folds and slides).
import { isCursorToken } from "./icons.js";
import { renderReport } from "./sheets-kit.js";
import type { UiClaimedPart, UiPart, UiReportCfg, UiReportContext, UiRect, UiRun, UiSheetDef } from "./types.js";

export { SHEET, FORM_SHEET, FORM_LIST, panelRows, rowsFromRuns, tpRuns } from "./read-sheet.js";
export { readReport, REPORT } from "./read-report.js";
export { composeSheetKit, composeOpenStatusSheet, renderExpPlate } from "./sheets-kit.js";

/** The native rect of a claimed clip before its matrix (the game's draw position + the clip's pixel bounds). */
export const localRect = (p: UiClaimedPart): UiRect => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });
const mid = (r: { y: number; }) => r.y + 4.5;
const inside = (r: { x: number; y: number; }, rc: UiRect) => r.x >= rc.x - 1 && r.x < rc.x + rc.w && mid(r) >= rc.y && mid(r) < rc.y + rc.h;
const take = (runs: UiRun[], used: Set<UiRun>, rc: UiRect) => runs.filter((r) => !used.has(r) && inside(r, rc));

export function composeVictory({ parts, runs, stage }: UiReportContext, cfg: UiReportCfg): UiPart[] {
    const used = new Set<UiRun>(), v = cfg.view ?? {}, S = stage ?? { x0: 0, y0: 0, x1: 320, y1: 240 };
    const band = parts.find((p) => p.part === "msgBand");
    const lines = (band ? take(runs, used, localRect(band)) : []).filter((m) => !isCursorToken(m.text)).sort((a, b) => a.y - b.y || a.x - b.x).map((m) => String(m.text).trim()).filter(Boolean);
    runs.forEach((m) => used.add(m));                 // everything else of the native page is replaced by the part
    const head = lines[0] ?? "", rest = lines.slice(1).join(" ").trim();
    const num = (t: string) => Number(String(t).replace(/[^0-9]/g, "")) || 0;
    const d = { key: "vic", kind: "vic", part: "vic", layer: "over", rect: { x: S.x0, y: S.y0, w: S.x1 - S.x0, h: S.y1 - S.y0 }, sx: 1, sy: 1, page: "text", big: lines.join(" "), small: "" } as UiSheetDef;
    if (/exp/i.test(head) && (v.partners ?? []).length) {
        const rows = v.rows ?? [];
        d.page = "exp";
        d.rings = (v.partners ?? []).map((p, i) => {
            const pr = (v.progress ?? []).find((q) => q.index === p.pos) ?? null, up = !!(pr?.levelUp || rows[i]?.levelUp);
            const names = (xs: unknown): string[] => (Array.isArray(xs) ? xs : []).map((t) => (typeof t === "string" ? t : (t?.name ?? ""))).filter(Boolean);
            return { name: String(p.name ?? ""), lv: pr?.oldLevel ?? p.level ?? 1, lvTo: pr?.newLevel ?? p.level ?? 1, a: pr?.ringA ?? 0, b: pr?.ringB ?? 0, gain: rows[i]?.target! > 0 ? Math.max(0, rows[i]!.target! - (p.preExp ?? 0)) : (pr?.xp ?? 0), up,
                learned: names(pr?.learnedTechs), digi: names(pr?.unlocked) };
        });
        d.up = d.rings!.some((r) => r.up);
    } else if (/bit/i.test(head)) {
        d.page = "bit"; d.num = num(rest || head);
        const dr = v.reward?.droppedItem;
        if (dr?.name) d.item = { name: String(dr.name), qty: "" };
    } else if (/item/i.test(head)) {
        d.page = "item"; d.big = rest || head; d.small = "";
    } else {
        d.small = lines.length > 1 ? head : ""; d.big = lines.length > 1 ? rest : head;
        // a learned tech / digivolve page: which partner learned it (the progress records), so the page can show that partner's ring
        const key = String(d.big).trim().toLowerCase(), nm = (xs: unknown): string[] => (Array.isArray(xs) ? xs : []).map((t) => String(typeof t === "string" ? t : (t?.name ?? "")).trim().toLowerCase());
        const found = (v.partners ?? []).map((p) => { const pr = (v.progress ?? []).find((q) => q.index === p.pos) ?? null; return { p, pr, tech: nm(pr?.learnedTechs).includes(key), digi: nm(pr?.unlocked).includes(key) }; }).find((h) => h.tech || h.digi);
        if (found) d.learn = { kind: found.digi ? "digi" : "tech", partner: String(found.p.name ?? ""), lv: found.pr?.newLevel ?? found.p.level ?? 1 };
        else if (d.small && /digivolv/i.test(d.small)) d.learn = { kind: "digi", partner: "", lv: 0 };
        else if (d.small && /learn|tech/i.test(d.small)) d.learn = { kind: "tech", partner: "", lv: 0 };
    }
    return [d as UiPart];
}

/** The fight report (STFRPT, cyan family). `pulse(row)` = the highlight colour cycle. */

/** The fight report (STFRPT, cyan family). `pulse(row)` = the highlight colour cycle. */
export function composeReport(ctx: UiReportContext, cfg: UiReportCfg = {}): UiPart[] {
    if (cfg.view) return composeVictory(ctx, cfg);
    return renderReport(ctx, cfg);
}
