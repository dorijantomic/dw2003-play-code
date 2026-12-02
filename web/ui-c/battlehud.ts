// web/ui-c/battlehud.js -- look C kit: the battle HUD and the battle menus (design C8 + C9 parts). One scope ("ui-battle", web/battle.js)
// takes the whole 2D chrome of a battle frame: the enemy's HP plate, the player's partner rings (HP, MP, DV arcs and core text, from the owner's read-only "battleData" part; the party markers are the small rings), the close-up bezel, and whichever of
// the six translated menus is up (commands, techniques, items, Tag, Digivolve, DNA) or the message window. Pure: the claimed draw-call
// parts (claims.js pgfgc00) and the text runs in, part descriptors in native units out. Every string is the game's own run, every
// position the game's own draw position; the focused row is the row the game's own marker copy lands in (part "focus", web/battle-
// menu-adapter.js), so the overlay never keeps a cursor of its own.
import { relRect } from "./kit.js";
import { clipRect, runText, restOfRuns } from "./generic.js";
import type { UiBattleData, UiBattleHit, UiClaimedPart, UiDialTilt, UiDockListRow, UiHpBarHook, UiPart, UiPopClass, UiRect, UiReportContext, UiRingOpts, UiRingValues, UiRingVariant, UiStage, UiTextOpts } from "./types.js";
import { N, ID, textPart, plate, rowPlate, chip, corners, messageBand, bandLine, HUD, FAMILY_C, ringFrame, PAGE_KEY, ringPart, ringTexts, dockPart, popPart, triangle, frac, designUnit, DESIGN, foePart, spinePart, tlPart } from "./base.js";
import type { UiRun } from "./types.js";
import type { UiMatrix } from "./types.js";


/**
 * C8 sizes (native). Plates: the name slab 7 / 11 in and 5 down (132 / 196 dp wide, 13 tall), the bar track 21 down (132 / 133 x 8).
 * Command rows: 17 tall (51 dp), key box 40 dp wide, the row plate 16 right of the key box start (24 with focus), the label 8 into the
 * plate (50 dp with focus, after the chevron 4 in and 16 dp down). Labels Oxanium 28 / 51, plate names Oxanium 26 / 39, HP JetBrains Mono 28 / 42.
 */
export const BATTLE = Object.freeze({
    slabIn: { enemy: 7, player: 11 }, slabDown: 5, slabW: { enemy: 132, player: N(196) }, slabH: 13, nameIn: N(19),
    barDown: 21, barW: { enemy: 132, player: 133 }, barH: 8,
    rowH: N(51), keyW: N(40), plateIn: 16, plateOn: 8, labelIn: 8, labelOn: N(50), chevIn: 4, chevDown: N(16),
    labelDp: 28, labelLineDp: 51, nameDp: 26, nameLineDp: 39, hpDp: 28, hpLineDp: 42,
});
const PIP = ["", "var(--c-pip-hurt)", "var(--c-pip-down)", "var(--c-pip-sick)"];
/**
 * Where everything sits, in the mock's design px (hud-PartyRadialHUD / CommandArcMenu / EnemyTargetHUD / TurnOrder / TopLeft on a 1440 x 900 stage), mapped onto
 * the real stage by `designUnit` (native per design px). The main dial hugs the stage's bottom left (centre `cx` right of the left edge, `bottom` above the bottom
 * edge); the two small dials stand above it at the mock's offsets from the main dial's centre; the wheel's box hangs from the main dial's centre. `stage` = the
 * visible native rect { x0, y0, x1, y1 } (index.js visibleNative). Pure.
 */
export const HUD_DESIGN = Object.freeze({
    main: { side: 232, cx: 152.6, bottom: 24.6 },
    mini: [{ side: 122, dx: -64.3, dy: -183 }, { side: 100, dx: 74.4, dy: -172.6 }],
    foe: { top: 20, h: 58, w: 480, wFrac: 0.54, w2: 820, w2Frac: 0.6, gap: 16 },
    spine: { right: 28, top: 24, w: 56, h: 190 },
    tl: { left: 28, top: 24, topAmbush: 28, status: 420, tech: 300, hStatus: 84, hTech: 230, gap: 16, narrowW: 1100 },
});
export function dockLayout(stage: { x0: number; y0: number; x1: number; y1: number; }) {
    const S = stage ?? { x0: 0, y0: 0, x1: 320, y1: 240 }, n = designUnit(S), { main: m, mini: o } = HUD_DESIGN;
    const box = (cx: number, cy: number, side: number) => ({ x: cx - side / 2, y: cy - side / 2, w: side, h: side, cx, cy, R: side / 2 });
    const mc = { x: S.x0 + m.cx * n, y: S.y1 - (m.bottom + m.side / 2) * n };
    const main = box(mc.x, mc.y, m.side * n);
    const others = o.map((q) => box(mc.x + q.dx * n, mc.y + q.dy * n, q.side * n));
    return { main, others, n, nav: { x: mc.x + DESIGN.navDx * n, y: mc.y + DESIGN.navDy * n, n } };
}

/**
 * The enemy plate(s) at the top centre (hud-EnemyTargetHUD): 480 design px wide (54 % of a narrow stage), one plate per foe side by side (820 in all for 2+).
 * ONE data shape, N plates: `foes` = [{ name, level, hp, maxHp }]. Native units, pure.
 */
export function foeLayout(S: { x1: number; x0: number; y0: number; y1: number; }, count = 1) {
    const n = designUnit(S), Wd = (S.x1 - S.x0) / n, cnt = Math.max(1, count | 0), F = HUD_DESIGN.foe;
    const total = cnt > 1 ? Math.min(F.w2, F.w2Frac * Wd) : Math.min(F.w, F.wFrac * Wd), dw = (total - F.gap * (cnt - 1)) / cnt;
    const x0 = S.x0 + (Wd - total) / 2 * n;
    return Array.from({ length: cnt }, (_, i) => ({ x: x0 + i * (dw + F.gap) * n, y: S.y0 + F.top * n, w: dw * n, h: F.h * n, dw }));
}
/** The bar's colour state: green, yellow below 50 %, red below 25 %. */
export const foeState = (ratio: number) => (ratio < 0.25 ? "low" : ratio < 0.5 ? "mid" : "ok");

/** The turn spine (top right): who acts now (the biggest node, at the bottom), then who follows, then the next round's first. `now` = "player" | "enemy". Top to bottom. Pure. */
export function turnSpine(S: { x1: number; x0: number; y0: number; y1: number; }, now: string, pName: unknown, eName: string) {
    const n = designUnit(S), P = HUD_DESIGN.spine, other = now === "enemy" ? "player" : "enemy";
    const seq = [now, other, now], turns = ["now", "next", "later"];
    const letter = (side: string) => String((side === "enemy" ? eName : pName) ?? "?").trim().charAt(0).toUpperCase() || "?";
    const nodes = seq.map((side, i) => ({ side, turn: turns[i] ?? "now", letter: letter(side) })).reverse();
    return { rect: { x: S.x1 - (P.right + P.w) * n, y: S.y0 + P.top * n, w: P.w * n, h: P.h * n }, nodes };
}
/** The top-left plate's box: left of the enemy plate on a wide stage, under it on a narrow one (a phone). */
export function tlLayout(S: { x1: number; x0: number; y0: number; y1: number; }, foe: { x: number; w: number; }, mode: string) {
    const n = designUnit(S), T = HUD_DESIGN.tl, Wd = (S.x1 - S.x0) / n, narrow = Wd < T.narrowW, F = HUD_DESIGN.foe;
    const x = S.x0 + T.left * n, cap = (mode === "tech" || mode === "desc" ? T.tech : T.status) * n;
    const room = narrow ? (Wd - T.left - 2 * HUD_DESIGN.spine.right - HUD_DESIGN.spine.w) * n : foe.x - T.gap * n - x;
    const y = narrow ? S.y0 + (F.top + F.h + 10) * n : S.y0 + (mode === "ambush" ? T.topAmbush : T.top) * n;
    return { x, y, w: Math.max(40 * n, Math.min(cap, room)), h: (mode === "tech" ? T.hTech : T.hStatus) * n };
}
/** A counter blow named in the full message line ("<Name> countered for N damage!"): the pop lands on the side opposite the one that countered. */
export function classifyCounter(line: unknown, who: { player: string; enemy: string; actor: string; }, note: UiBattleHit | null | undefined): UiPopClass | null {
    const t = String(line ?? "").replace(/\s+/g, " ").trim(), m = t.match(/countered for (\d+) damage/i);
    if (!m) return null;
    const by = [who.player, who.enemy].filter(Boolean).find((nm) => t.includes(nm + " countered")) ?? null;
    if (!by) return null;
    return { kind: "counter", side: by === who.player ? "enemy" : "player", n: +m[1]!, tag: "COUNTER", evt: `c${note?.seq ?? 0}:${t}` };
}
const POP_STATUS: [string, RegExp, string][] = [["poison", /poison/i, "POISON"], ["frozen", /frozen|paraly[sz]/i, "FROZEN"], ["confuse", /confus/i, "CONFUSED"], ["sleep", /asleep|sleep/i, "SLEEP"]];
const statusOf = (t: string) => { for (const [k, re, tag] of POP_STATUS) if (re.test(t)) return { status: k, tag }; return null; };
/**
 * What the pop is, from the game's own line and the read-only hit note (battle.js noteHit): { kind: dmg | heal | miss | counter | status, side (who it lands on), n, tone, tag, status, evt } or null.
 * A flag (crit / weak / resist) is used only when the note is the blow that line names (the note's damage equals the line's figure); every case shows only when the game really made it.
 */
export function classifyPop(line: unknown, who: { player: string; enemy: string; actor: string; }, note: UiBattleHit | null | undefined): UiPopClass | null {
    const t = String(line ?? "").replace(/\s+/g, " ").trim();
    if (!t) return null;
    const sideOf = (nm: string | null) => (nm && nm === who.enemy ? "enemy" : nm && nm === who.player ? "player" : null);
    const named = [who.player, who.enemy].filter(Boolean).find((nm) => t.startsWith(nm + " ")) ?? null;
    let m: RegExpMatchArray | null;
    if ((m = t.match(/(\d+)\s*damage/i))) {
        const n = +m[1]!, st = statusOf(t.replace(/\d+\s*damage.*$/i, ""));
        const action = t.match(/^(.+?) (attacks|uses) ?(.*?)!\s*(.*)$/i);
        const victim = action ? (sideOf(action[1]!.trim()) === "enemy" ? "player" : "enemy") : named ? sideOf(named) : (who.enemy && t.indexOf(who.enemy) >= 0 ? "enemy" : "player");
        const fresh = !st && note && note.kind === "hit" && note.hit && note.dmg === n;
        const eff = fresh ? note!.eff! : 1;      // ETS item 9: a fresh note carries its effectiveness
        const tone = fresh && note!.crit ? "crit" : eff >= 1.5 ? "weak" : eff <= 0.75 && fresh ? "resist" : "";
        const tag = tone === "crit" ? "CRITICAL" : tone === "weak" ? "WEAK" : tone === "resist" ? "RESIST" : st ? st.tag : "";
        return { kind: "dmg", side: victim ?? "enemy", n, tone, tag, status: st?.status ?? "", evt: fresh ? `n${note!.seq}:${n}` : `d:${victim}:${t}` };
    }
    if ((m = t.match(/(?:(?:recovers?|restores?|restored|healed|drained)\s+(\d+)\s*HP|(\d+)\s*HP\s+(?:healed|restored|recovered))/i))) {
        const s = sideOf(named) ?? who.actor ?? null;          // "<N>HP healed!" names nobody: it lands on the one who acts (the partner's item)
        if (s) return { kind: "heal", side: s, n: +(m[1] ?? m[2])!, evt: `h:${s}:${t}` };
    }
    if (/\bevad(?:e|ed)\b/i.test(t)) {
        const s = sideOf(named);
        if (s) return { kind: "miss", side: s, n: 0, evt: `m:${s}:${t}` };
    }
    const st = /recover|cured|wore off/i.test(t) ? null : statusOf(t);
    if (st && t.length <= 72) {
        const s = sideOf(named) ?? (who.player && t.includes(who.player) ? "player" : "enemy");
        return { kind: "status", side: s, n: 0, tag: st.tag, status: st.status, evt: `s:${s}:${t}` };
    }
    return null;
}
const inside = (r: UiRect, x: number, y: number) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
/** The centre of a run's glyph row (native text rows are 9 high). */
const runAt = (m: UiRun) => ({ x: (m.right != null ? m.right - (m.w ?? 0) / 2 : m.x + (m.w ?? 0) / 2), y: m.y + 4.5 });
/** Raw native rect of a part (its draw position + the clip's pixel bounds), before its matrix. */
const raw = (p: UiClaimedPart) => ({ x: p.x + (p.bx ?? 0), y: p.y + (p.by ?? 0), w: p.w ?? 0, h: p.h ?? 0 });

/** The free runs whose centre lies in `r` (raw native), taken out of the pool. */
function take(runs: UiRun[], used: Set<unknown>, r: UiRect) {
    const got: UiRun[] = [];
    for (const m of runs) {
        if (used.has(m) || m.text === "") continue;
        const c = runAt(m);
        if (inside(r, c.x, c.y)) { used.add(m); got.push(m); }
    }
    return got;
}

/** A row label (Oxanium 28 / 51, or the given sizes) at native x, filling the row's height. */
const rowLabel = (key: string, m: UiRun, x: number, row: UiRect, right: number, rel: UiMatrix, on: boolean, o: UiTextOpts = {}) => textPart(key, "label", m.text,
    relRect(rel)(x, row.y + row.h / 2 - N(o.lineDp ?? BATTLE.labelLineDp) / 2, Math.max(8, right - x), N(o.lineDp ?? BATTLE.labelLineDp)),
    o.sizeDp ?? BATTLE.labelDp, o.lineDp ?? BATTLE.labelLineDp, { color: on ? "var(--c-orange-ink)" : (m.face ?? null), rel, maxDp: Math.max(24, Math.round((right - x) * 3)) });

const isNumRun = (m: UiRun) => /^[0-9/]+$/.test(String(m.text).trim());
/**
 * The game writes "value / maximum" as three runs (the value right-anchored, the slash, the maximum right-anchored); with a smooth font
 * they drift apart, so a number-slash-number group on one line becomes one right-anchored run on the maximum's edge.
 */
export function joinNumbers(list: UiRun[]) {
    const out: UiRun[] = [], rest = [...list].sort((a, b) => a.y - b.y || runAt(a).x - runAt(b).x);
    for (let i = 0; i < rest.length; i++) {
        const a = rest[i]!, s = rest[i + 1]!, b = rest[i + 2];      // ETS item 9: i is below rest.length; s is read only when b exists
        if (b && isNumRun(a) && String(s.text).trim() === "/" && isNumRun(b) && Math.abs(a.y - s.y) < 2 && Math.abs(a.y - b.y) < 2) {
            const right = b.right ?? (b.x + (b.w ?? 0)), x = a.right != null ? a.right - (a.w ?? 0) : a.x;
            out.push({ ...b, text: `${String(a.text).trim()}/${String(b.text).trim()}`, x, right, w: right - x, kind: 3 });
            i += 2;
        } else out.push(a);
    }
    return out;
}
/** Runs inside a box that are not row labels: numbers stay numbers (amber), small labels dim, as generic.runText does. */
const boxRuns = (key: string, list: UiRun[], rel: UiMatrix, out: UiPart[], on = false) => joinNumbers(list).forEach((m, i) => out.push(runText(m, `${key}.t${i}`, rel, on ? { color: "var(--c-orange-ink)" } : {})));

/**
 * The battle screen. `cfg.view` = the close-up's window (native, BATTLE_UI_LAYOUT.portraitView): the bezel leaves it open.
 */
export function composeBattle({ parts, runs, stage }: UiReportContext, cfg: { stage?: UiStage | undefined; view?: UiRect | undefined; } = {}) {
    const out: UiPart[] = [], used = new Set<unknown>();
    const S = stage ?? cfg.stage ?? { x0: 0, y0: 0, x1: 320, y1: 240 };
    const data = (parts.find((p) => p.part === "battleData") as unknown as UiBattleData | undefined) ?? null;      // ETS item 9: the owner's part carries the battle numbers     // the owner's read-only "battleData" part (battle.js drawBattleHud): the numbers the rings show
    const fullScreen = !!data && (data.st === 13 || data.st === 15);       // the DV / DNA pickers are whole screens of their own: no rings over them
    const lay = data ? dockLayout(S) : null;
    const ringRight = lay ? lay.main.x + lay.main.w + 4 : 0;
    const arcList = !!data && !fullScreen && parts.some((p) => p.part === "listWin" || p.part === "tagRow");
    const listRows: UiDockListRow[] = [];
    const tagRowY = new Map<UiDockListRow, number>();       // the Tag rows' game y: the game draws them in any order, the list reads top to bottom
    const pager = runs.some((m) => PAGE_KEY.test(String(m.text).trim()));
    const foeList = !data ? [] : (data.foes ?? (data.enemy ? [data.enemy] : []));        // ONE data shape, N bars
    const foeBox = foeLayout(S, foeList.length || 1);
    const desc = { text: "", el: "" };       // the list's description (top left) and the focused row's element
    const enemyPips: UiClaimedPart[] = [];
    const actor = !data ? null : (data.st === 6 ? "enemy" : [2, 3, 4, 5, 11, 13, 15].includes(data.st) ? "player" : null);
    // keep clear of the ring: a plate that would start inside it starts right of it
    const clear = (r: UiRect): UiRect => (lay && !fullScreen && r.x < ringRight ? { ...r, x: ringRight, w: Math.max(8, r.w - (ringRight - r.x)) } : r);
    const focus = parts.filter((p) => p.part === "focus").map((p) => ({ p, at: { x: p.x + p.w / 2, y: p.y + p.h / 2 }, hit: false }));
    const isOn = (r: UiRect) => { let on = false; for (const f of focus) if (inside(r, f.at.x, f.at.y)) { f.hit = true; on = true; } return on; };
    const tracks: Record<string, UiRect> = {};
    let banner = null as string | null, counterLine = null as string | null;

    // the page keys (L1 / R1 under a list or a stat panel) are chips wherever they are drawn
    runs.forEach((m, i) => {
        if (!PAGE_KEY.test(String(m.text).trim())) return;
        used.add(m);
        if (arcList) return;                 // the arc list shows the two keys beside its title
        const w = Math.max(10, (m.w ?? 10) + 4);
        out.push(chip(`page${i}`, { x: m.x - 2, y: m.y - 1, w, h: 11 }, ID, { edge: "var(--c-under)", body: null }));
        out.push(textPart(`page${i}.t`, "label", m.text, { x: m.x - 2, y: m.y - 1, w, h: 11 }, 16, 33, { align: "center", spacing: 0 }));
    });

    const cmds: { p: UiClaimedPart; r: UiRect; pr: UiRect; on: boolean; k: string; rel: UiMatrix | undefined; }[] = [];
    // KP-2: the command / form row is the kit's blade row (plain "row", focused "bl" with the one focus mark); no C8 key box or chevron.
    // `rawR` finds the game's runs (native); `plate` is that row's own box already through the clip's matrix (the fold still rides it).
    const kitRow = (rawR: UiRect, plate: UiRect, on: boolean, k: string, rel: UiMatrix | undefined) => {
        const row = { x: rawR.x, y: rawR.y, w: rawR.w, h: BATTLE.rowH };
        const px = rawR.x + BATTLE.plateIn + (on ? BATTLE.plateOn : 0), pw = rawR.w - 18;
        out.push({ ...rowPlate(`${k}.plate`, plate, on, rel, "cmdRow", HUD.edge), focus: on });
        take(runs, used, rawR).forEach((m, j) => out.push(rowLabel(`${k}.l${j}`, m, px + (on ? BATTLE.labelOn : BATTLE.labelIn), row, px + pw - N(20), rel, on)));
    };
    const rowPlateRect = (r: UiRect, on: boolean): UiRect => ({ x: r.x + BATTLE.plateIn + (on ? BATTLE.plateOn : 0), y: r.y, w: r.w - 18, h: BATTLE.rowH });
    // KP-8: a picker's selector key is the kit keycap (key body, sky hairline; the picked row's key is lit, never focused: the row owns the mark).
    const keycapPart = (key: string, rect: UiRect, on: boolean, rel: UiMatrix | undefined) => {
        out.push(plate(key, "keycap", rect, rel, { shape: "key", underEdge: "all", edge: on ? "var(--c-focus)" : FAMILY_C.keyEdge, body: on ? FAMILY_C.slotOn : FAMILY_C.keyBody, shadow: 0 }));
    };
    // KP-5: a picker's HP / MP track; the ratio comes from the game's own "HP cur/max" runs, never stored in a model.
    const statRatio = (list: UiRun[], label: string): number | null => {
        const text = list.map((m) => String(m.text)).join(" ").replace(/\s+/g, " ");
        const hit = new RegExp(`${label}\\s*([0-9]+)\\s*\\/\\s*([0-9]+)`, "i").exec(text);
        const max = hit ? Number(hit[2]) : 0;
        return hit && max > 0 ? Math.max(0, Math.min(1, Number(hit[1]) / max)) : null;
    };
    parts.forEach((p, i) => {
        const rel = p.rel ?? ID, R = (r: UiRect) => relRect(rel)(r.x, r.y, r.w, r.h), k = `b${i}`;
        switch (p.part) {
        case "battleData": break;
        case "hudPlate": {
            const side = p.side === "enemy" ? "enemy" : "player", r = raw(p);
            if (side === "player") {
                // the player's plate is the ring now: its own name and HP runs are taken so they are not written twice
                take(runs, used, { x: r.x, y: r.y, w: r.w, h: r.h });
                break;
            }
            if (data) {                         // the enemy is the plate at the top centre (foePart), never a window or a ring
                take(runs, used, { x: r.x, y: r.y, w: r.w, h: r.h });
                break;
            }
            out.push(plate(`hud.${side}`, "hudPlate", R(r), rel, { edge: HUD.edge, body: HUD.body, shadow: 6 }));
            const slab = { x: r.x + BATTLE.slabIn[side], y: r.y + BATTLE.slabDown, w: BATTLE.slabW[side], h: BATTLE.slabH };
            out.push(plate(`hud.${side}.slab`, "nameSlab", R(slab), rel, { shape: "srs", edge: HUD.slab, body: null, shadow: 0 }));
            tracks[side] = { x: slab.x, y: r.y + BATTLE.barDown, w: BATTLE.barW[side], h: BATTLE.barH };
            // the name: the kind 1 run on the plate's top row
            const name = take(runs, used, { x: r.x, y: r.y, w: r.w, h: 14 });
            name.forEach((m, j) => out.push(rowLabel(`hud.${side}.name${j || ""}`, m, slab.x + BATTLE.nameIn, slab, slab.x + slab.w - 6, rel, false, { sizeDp: BATTLE.nameDp, lineDp: BATTLE.nameLineDp })));
            // the HP numbers (shown, slash, maximum: three runs of the game) as one amber run on the maximum's right edge
            const nums = take(runs, used, { x: r.x, y: slab.y - 2, w: r.w, h: slab.h + 4 }).sort((a, b) => runAt(a).x - runAt(b).x);
            if (nums.length) {
                const last = nums[nums.length - 1]!, right = last.right ?? (last.x + (last.w ?? 0));
                const lineN = N(BATTLE.hpLineDp), w = 72;
                out.push(textPart(`hud.${side}.hp`, "number", nums.map((m) => m.text).join(""), R({ x: right - w, y: slab.y + slab.h / 2 - lineN / 2, w, h: lineN }),
                    BATTLE.hpDp, BATTLE.hpLineDp, { align: "right", color: "var(--c-num)", rel }));
            }
            break;
        }
        case "hpBar": {
            const side = p.side === "enemy" ? "enemy" : "player";
            if (side === "player") break;          // the ring's HP arc
            if (data) break;
            const t = tracks[side] ?? raw(p);
            const ratio = (p as unknown as UiHpBarHook).full > 0 ? p.w / (p as unknown as UiHpBarHook).full : 1;      // ETS item 9: the hook part carries the bar's full width as `full`
            const [a, b] = (p as unknown as UiHpBarHook).colors ?? ["var(--c-hp)", "var(--c-hp)"];
            // KP-5: the kit bar (recessed trough, the game's ratio, the enemy keeps its right end), not the C8 hudBar helper.
            out.push({ key: `hud.${side}.bar`, kind: "bar", part: "hpBar", layer: "over", rect: R(t), ratio, track: "var(--c-track)", color: `linear-gradient(90deg, ${a}, ${b})`, slant: 12, dir: side === "enemy" ? "rtl" : "ltr", sx: rel.a, sy: rel.d });
            break;
        }
        case "pip": {
            if (raw(p).x > 160) break;             // the player's party markers are the small rings
            if (data) { enemyPips.push(p); break; }
            const r = raw(p), state = p.base! & 3, active = p.base! < 0x3c;
            const base = active ? HUD.edge : "var(--c-pip-off)";
            const c = state ? (active ? PIP[state] : `color-mix(in srgb, ${PIP[state]} 60%, var(--c-hud-body))`) : base;
            out.push(plate(`pip${i}`, "pip", R({ x: r.x + 1, y: r.y + r.h / 2 - 4, w: r.w - 2, h: 8 }), rel, { shape: "key", edge: c, body: null, shadow: 0, layer: "over" }));
            break;
        }
        case "dvFrame": case "dvInner": case "dvFill": break;          // the ring's DV arc is the whole gauge
        case "bezel": {
            if (data && data.face === false) break;          // no picture in the close-up this frame: no empty frame
            const r = raw(p);
            const v = cfg.view ?? { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 };
            ringFrame("bezel", r, v, rel, out);
            break;
        }
        case "cmdRow": {
            const r = raw(p), on = isOn(r);
            if (p.base === 34) { cmds.push({ p, r, pr: R(rowPlateRect(r, on)), on, k, rel }); break; }       // the six commands: the dock, once the ring is known (below)
            kitRow(r, R(rowPlateRect(r, on)), on, k, rel);
            break;
        }
        case "tagRow": {
            // key box, the name plate (16 .. 84) and the HP / MP box (86 .. 186) of one Tag partner
            const r = raw(p), on = isOn(r);
            const row = { x: r.x, y: r.y, w: r.w, h: BATTLE.rowH };
            if (arcList) {
                const nm = take(runs, used, { x: r.x, y: r.y, w: 86, h: BATTLE.rowH }).map((m) => m.text).join(" ").trim();
                const nums = joinNumbers(take(runs, used, { x: r.x + 86, y: r.y, w: Math.max(8, r.w - 86), h: r.h })).map((m) => String(m.text).trim().replace(/^[A-Z]+/, ""));
                // the mock's Tag row: the name and LV on the left, the partner's HP (or KO) on the right, from the owner's own numbers for that partner
                const who = (data?.others ?? []).find((q) => String(q.name ?? "").trim() === nm);
                if (nm) {
                    const tagListRow: UiDockListRow = { t: nm, chip: who && who.level != null && String(who.level) !== "" ? `LV ${who.level}` : "", r: who ? (who.hp > 0 ? `${Math.round(who.hp)} HP` : "KO") : (nums[0] ?? ""), on };
                    tagRowY.set(tagListRow, r.y);
                    listRows.push(tagListRow);
                }
                break;
            }
            keycapPart(`${k}.key`, R({ x: r.x, y: r.y, w: BATTLE.keyW, h: BATTLE.rowH }), on, rel);
            const px = r.x + BATTLE.plateIn, pw = 68;
            out.push({ ...rowPlate(`${k}.plate`, R({ x: px, y: r.y, w: pw, h: BATTLE.rowH }), on, rel, "tagRow", HUD.edge), focus: on });
            take(runs, used, { x: r.x, y: r.y, w: 86, h: BATTLE.rowH }).forEach((m, j) => out.push(rowLabel(`${k}.l${j}`, m, px + (on ? BATTLE.labelOn : BATTLE.labelIn), row, px + pw - N(24), rel, on)));
            const box = { x: r.x + 86, y: r.y, w: Math.max(8, r.w - 86), h: r.h };
            const stat = take(runs, used, box), hpRatio = statRatio(stat, "HP"), mpRatio = statRatio(stat, "MP"), barX = box.x + 2, barW = Math.max(8, box.w - 4);
            // KP-5: the partner's HP and MP tracks under their game-drawn number rows (no C8 chip box, no C8 key box above).
            if (hpRatio != null) out.push({ key: `${k}.hp`, kind: "bar", part: "tagHp", layer: "over", rect: R({ x: barX, y: box.y + 10, w: barW, h: Math.max(2, Math.round(N(12))) }), ratio: hpRatio, track: "var(--c-track)", color: "var(--c-hp)", slant: 6, sx: rel.a, sy: rel.d });
            if (mpRatio != null) out.push({ key: `${k}.mp`, kind: "bar", part: "tagMp", layer: "over", rect: R({ x: barX, y: box.y + 24, w: barW, h: Math.max(2, Math.round(N(9))) }), ratio: mpRatio, track: "var(--c-track)", color: "var(--c-mpbar)", slant: 6, sx: rel.a, sy: rel.d });
            boxRuns(`${k}.box`, stat, rel, out);
            break;
        }
        case "listWin": {
            // the technique / item window: one row per 12 x 12 selector box of the sheet, the row line (132 x 1) gives the row's width
            const r = raw(p);
            if (!arcList) out.push(plate(`${k}.win`, "listWindow", R(r), rel, { edge: HUD.edge, body: HUD.body, shadow: 6 }));
            const boxes = (p.layers ?? []).filter((l: { w: number; h: number; }) => l.w === 12 && l.h === 12).sort((a: { y: number; }, b: { y: number; }) => a.y - b.y);
            const line = (p.layers ?? []).find((l: { h: number; w: number; }) => l.h === 1 && l.w >= 60);
            const lineEnd = line ? p.x + line.x + line.w : r.x + r.w - 6;
            if (arcList) {                     // the rows go to the arc: the game's own runs, plus the tech cost and element from battleData
                boxes.forEach((b, j) => {
                    const bx = p.x + b.x, row = { x: bx, y: p.y + b.y - 1, w: lineEnd - bx, h: 13 };
                    const got = take(runs, used, { x: bx, y: row.y, w: r.x + r.w - bx, h: row.h });
                    const on = isOn(row), name = got.filter((m) => m.right == null && m.kind !== 3).map((m) => m.text).join(" ").trim();
                    const tech = data.techs?.[(data.techTop ?? 0) + j], item = data.items?.[(data.itemTop ?? 0) + j];
                    if (tech) listRows.push({ t: tech.name, chip: String(tech.element ?? "").toUpperCase(), el: String(tech.element ?? ""), r: String(tech.cost), dis: !data.free && tech.cost > data.mp, on, cost: data.free ? 0 : tech.cost });
                    else if (name) listRows.push({ t: name, r: item ? `x${item.qty}` : "", on });
                });
                break;
            }
            boxes.forEach((b, j) => {
                const bx = p.x + b.x, row = { x: bx, y: p.y + b.y - 1, w: lineEnd - bx, h: 13 };
                const on = isOn(row);
                keycapPart(`${k}.r${j}.key`, R({ x: bx, y: row.y, w: 12, h: row.h }), on, rel);
                const plateR = { x: bx + 14, y: row.y, w: Math.max(8, lineEnd - bx - 14), h: row.h };
                out.push({ ...rowPlate(`${k}.r${j}`, R(plateR), on, rel, "listRow", HUD.edge), focus: on });
                take(runs, used, { x: bx, y: row.y, w: r.x + r.w - bx, h: row.h }).forEach((m, q) => out.push(m.right != null || m.kind === 3
                    ? runText(m, `${k}.r${j}.t${q}`, rel, on ? { color: "var(--c-orange-ink)" } : {})
                    : rowLabel(`${k}.r${j}.t${q}`, m, m.x, row, plateR.x + plateR.w - 2, rel, on, { sizeDp: 24, lineDp: 36 })));
            });
            break;
        }
        case "mpPlate": {
            // the MP plate: its sheet pieces below y 18 are the plate, the 8 px strip at x 0 is the connector up to the HP plate
            const ls = p.layers ?? [];
            const body = ls.filter((l: { y: number; }) => l.y >= 18);
            if (!body.length) break;
            const x0 = Math.min(...body.map((l) => l.x)), y0 = Math.min(...body.map((l) => l.y));
            const x1 = Math.max(...body.map((l) => l.x + l.w)), y1 = Math.max(...body.map((l) => l.y + l.h));
            const box = { x: p.x + x0, y: p.y + y0, w: x1 - x0, h: y1 - y0 };
            if (arcList) { take(runs, used, { x: box.x, y: box.y - 2, w: box.w + 4, h: box.h + 2 }); break; }      // the MP lives on the ring now (the list rows show the cost)
            out.push(plate(`${k}.plate`, "mpPlate", R(box), rel, { shape: "chip", edge: HUD.edge, body: HUD.body, shadow: 4 }));
            boxRuns(k, take(runs, used, { x: box.x, y: box.y - 2, w: box.w + 4, h: box.h + 2 }), rel, out);
            break;
        }
        case "qtyPlate": case "statPanel": case "notice": {
            const r = clear(raw(p));
            if (arcList && p.part === "qtyPlate") { take(runs, used, r); break; }      // the quantity is on the item's row
            out.push(plate(`${k}.plate`, p.part, R(r), rel, { shape: r.h < 30 ? "chip" : "ch", edge: HUD.edge, body: HUD.body, shadow: r.h < 30 ? 4 : 6 }));
            const got = take(runs, used, r);
            if (p.part === "notice") got.forEach((m, j) => out.push(bandLine(`${k}.l${j}`, m, r.x + r.w - 4, rel)));
            else boxRuns(k, got, rel, out);
            break;
        }
        case "strip": {
            // the DNA species strip: the kit's blade row with the species name (plain or the one focus look)
            const r = raw(p), on = isOn(r), row = { x: r.x, y: r.y, w: r.w, h: BATTLE.rowH };
            out.push({ ...rowPlate(`${k}.plate`, R({ x: r.x, y: r.y, w: r.w, h: BATTLE.rowH }), on, rel, "strip", HUD.edge), focus: on });
            take(runs, used, r).forEach((m, j) => out.push(rowLabel(`${k}.l${j}`, m, r.x + BATTLE.labelIn, row, r.x + r.w - N(24), rel, on)));
            break;
        }
        case "msgPane": {
            // the message window / the list's description pane: the C9 9 band, its lines in the band face, numbers amber
            const r0 = raw(p);
            const got = take(runs, used, r0);
            const text = got.slice().sort((a, b) => a.y - b.y || a.x - b.x).map((m) => String(m.text)).join(" ").replace(/\s+/g, " ").trim();
            if (data && ![2, 3, 4, 11, 13, 15].includes(data.st) && /countered for/i.test(text)) counterLine = text;
            const shown = counterLine ? text.replace(/\s*[^!]*countered[^!]*!\s*$/i, "").trim() || text : text;      // the counter sentence is its own pop: the banner keeps the blow only
            if (data && ![2, 3, 4, 11, 13, 15].includes(data.st) && text && text.length <= 72) { banner = shown; break; }      // an action line = the hit banner
            if (arcList && data) {
                // the list's description is the plate at the top left (tlPart; no box, no MP plate: the cost is on the row)
                const full = got.filter((m) => m.kind === 1 && m.right == null && String(m.text).trim() !== "MP").sort((a, b) => a.y - b.y || a.x - b.x).map((m) => String(m.text).trim()).filter(Boolean).join(" ").replace(/\s+/g, " ");
                desc.text = full;
                break;
            }
            const r = clear(r0);
            messageBand(`${k}.band`, R(r), rel, out);
            got.forEach((m, j) => out.push(m.kind === 1 && m.right == null ? bandLine(`${k}.l${j}`, { ...m, x: Math.max(m.x, r.x + 6) }, r.x + r.w - 4, rel) : runText(m, `${k}.n${j}`, rel)));
            break;
        }
        default: break;
        }
    });

    // the command menu: with the ring present the six words ride the wheel (blades on the rail, the focused one amber at the middle, parts: hudparts.js fillDock);
    // without a ring (no battleData) or with a seventh row it stays the game's list of plates
    cmds.sort((a, b) => a.r.y - b.r.y);                   // the game may draw them in any order: slot i = the i-th row from the top
    const dockOn = !!data && !!lay && !fullScreen && cmds.length > 0 && cmds.length <= 6;
    const TITLE: Record<string, string> = { 3: "TECH", 4: "ITEM", 11: "TAG", 13: "DV", 15: "DNA" };
    let spend: number | null = null;
    if (dockOn && data && lay) {
        const words = cmds.map((c) => take(runs, used, c.r).map((m) => m.text).join(" "));
        const at = cmds.findIndex((c) => c.on);
        out.push(dockPart("dock.cmd", S, lay.nav, words, at, { dvPct: Math.floor(frac(data.gauge, data.maxGauge ?? 1000) * 100) }));
    } else if (arcList && listRows.length && data && lay) {
        if (tagRowY.size) listRows.sort((a, b) => (tagRowY.get(a) ?? 0) - (tagRowY.get(b) ?? 0));
        const rows = listRows.slice(0, 6), at = rows.findIndex((c) => c.on), hit = at >= 0 ? rows[at] : undefined;
        const title = TITLE[data.st] ?? "", top = title === "TECH" ? (data.techTop ?? 0) : title === "ITEM" ? (data.itemTop ?? 0) : 0;
        const total = title === "TECH" ? data.techs?.length : title === "ITEM" ? data.items?.length : rows.length;
        out.push(dockPart("dock.list", S, lay.nav, rows.map((c) => c.t), at, { rows, title, pager, idx: top + Math.max(0, at), total: total ?? rows.length }));
        if (hit && (hit.cost ?? 0) > 0) spend = hit.cost ?? null;
        desc.el = hit?.el ?? "";
    } else cmds.forEach((c) => kitRow(c.r, c.pr, c.on, c.k, c.rel));
    if (data) {
        // the party dials' one tilted plane: the mock's section is the 308 x 356 box whose centre sits (+31, -67) design px from the main dial's centre; the depths are the mock's translateZ
        const tiltAt = (z: number): UiDialTilt => ({ cx: lay!.main.cx + 31 * lay!.n, cy: lay!.main.cy - 67 * lay!.n, z, n: lay!.n });
        const one = (key: string, variant: UiRingVariant, rect: { x: number; y: number; w: number; h: number; cx: number; cy: number; R: number; } | undefined, v: UiRingValues, menu: boolean | undefined, o: UiRingOpts = {}) => { out.push(ringPart(key, rect, variant, v, menu, o), ...ringTexts(key, rect!, variant, v, o)); };
        if (!fullScreen) {
            // the ambient glow + dark anchor behind the whole left HUD (the mock's 560 x 470 design box, offset (-76, -184) from the main dial's box): under every dial and the wheel
            const gf = lay!.main.w / 222;      // 222 = the mock's dial size the glow box is measured in (hudparts RING_SHAPE.main.size)
            out.push({ key: "ring.glow", kind: "wash", part: "glow", layer: "under", cls: "uic-glow-stage", rect: { x: lay!.main.x - 76 * gf, y: lay!.main.y - 184 * gf, w: 560 * gf, h: 470 * gf }, sx: 1, sy: 1 });
            one("ring.main", "main", lay!.main, data, dockOn || (arcList && listRows.length > 0), { act: actor === "player", struts: (data.others ?? []).slice(0, 2).map((_, i) => { const q = lay!.others[i]!; return { x: +((q.cx - lay!.main.cx) / lay!.n).toFixed(1), y: +((q.cy - lay!.main.cy) / lay!.n).toFixed(1), r: +(q.R / lay!.n).toFixed(1) }; }), mpPrev: spend, real: data.hpReal, eReal: data.eHpReal, tilt: tiltAt(24) });
            (data.others ?? []).slice(0, 2).forEach((o, i: number) => one(`ring.o${i + 1}`, "mini", lay!.others[i], o, false, { tilt: tiltAt(i === 0 ? -32 : -48) }));
        }
        if (actor === "player" && !fullScreen) out.push({ ...triangle("act.player", lay!.main.cx, lay!.main.y + lay!.main.h + 3, "up", ID, "var(--c-cyan)"), nb: true });      // nb: a marker in the side area never bleeds to the screen edge
        // the enemy plate at the top centre (hud-EnemyTargetHUD): a rose flag, the name, its HP over the maximum (the game's own numbers), the LV in gold, the
        // segmented HP bar whose drained part holds amber for a moment (the ghost). N foes = N plates side by side.
        const hot = actor === "enemy", eN = String(foeList[0]?.name ?? "");
        const pips = enemyPips.sort((a, b) => raw(a).x - raw(b).x).map((p) => ({ state: (p.base ?? 0) & 3, active: (p.base ?? 0) < 0x3c }));
        foeList.forEach((f, i) => {
            const B = foeBox[i], maxHp = Number(f.maxHp ?? 0), hp = Math.max(0, Number(f.hp ?? 0));
            if (!B) return;
            const ratio = maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0;
            out.push(foePart(`foe${i}`, { x: B.x, y: B.y, w: B.w, h: B.h }, { name: String(f.name ?? ""), level: `LV ${f.level ?? ""}`, hp, maxHp, ratio, state: foeState(ratio), dw: B.dw, hot, pips: i === 0 ? pips : [] }));
        });
        // who acts: the turn spine at the top right (read-only: the game's state and the side it opens with)
        const bannerNow = banner && eN && banner.startsWith(eN + " ") ? "enemy" : null;
        const spine = turnSpine(S, actor ?? bannerNow ?? (data.pFirst === false ? "enemy" : "player"), data.name, eN);
        out.push(spinePart("turn", spine.rect, spine.nodes));
        // the top-left plate (hud-TopLeft): the list's description over its element crystal, else the game's own line (the opening "Ambush!" is the big banner)
        const foe0 = foeBox[0] ?? { x: S.x0, w: 0 };
        if (desc.text) {
            const mode = desc.el ? "tech" as const : "desc" as const, r = tlLayout(S, foe0, mode);
            out.push(tlPart("tl", r, mode, desc.text, r.w / lay.n, desc.el));
        } else if (banner) {
            const mode = /^\s*ambush\b/i.test(banner) ? "ambush" : "status", r = tlLayout(S, foe0, mode);
            out.push(tlPart("tl", r, mode, banner, r.w / lay.n));
        }
        // the damage pop: ONE per hit event, typed from the game's own line and the read-only hit note
        const names = { player: String(data.name ?? ""), enemy: eN, actor: actor ?? bannerNow ?? "player" };
        const popRect = (side: string) => {
            if (side === "player") return { x: lay!.main.x + lay!.main.w + 4, y: lay!.main.cy - 26, w: 70, h: 44 };
            const sw = S.x1 - S.x0, pw = 76, ph = 56, sc = data.eScr, floor = (foeBox[0]?.y ?? S.y0) + (foeBox[0]?.h ?? 0) + 1;
            let pr = { x: S.x0 + (sw - pw) / 2, y: floor + 2, w: pw, h: ph };       // without the renderer's projection: under the enemy block
            if (sc && Number.isFinite(sc.x) && Number.isFinite(sc.topY)) {
                const cx = S.x0 + sc.x * sw, cy = S.y0 + (sc.topY + (sc.footY - sc.topY) * 0.25) * (S.y1 - S.y0);
                const ringsRight = lay!.main.x + lay!.main.w + 2;
                pr = { x: Math.min(Math.max(cx - pw / 2, S.x0 + 2, cy + 28 > lay!.others[0]!.y ? ringsRight : S.x0 + 2), S.x1 - pw - 2), y: Math.min(Math.max(cy - 28, floor), S.y1 - 58), w: pw, h: ph };
            }
            return pr;
        };
        const pops: [string, UiPopClass][] = [];
        if (banner) { const c = classifyPop(banner, names, data.hitNote); if (c) pops.push(["pop", c]); }
        if (counterLine) { const c = classifyCounter(counterLine, names, data.hitNote); if (c) pops.push(["pop.c", c]); }
        pops.forEach(([key, c]) => out.push(popPart(key, popRect(c!.side), c!.n, c!.side, { kind: c!.kind, tone: c!.tone, tag: c!.tag, status: c!.status, evt: c!.evt })));
    }
    // a marker the game drew where no row is (should not happen): show it as focus corners, so focus is never lost
    focus.forEach((f, j) => { if (!f.hit) out.push(corners(`focus${j}`, relRect(f.p.rel ?? ID)(f.p.x, f.p.y, f.p.w, f.p.h))); });
    restOfRuns(runs, used, ID, out, "bt");
    return out;
}
