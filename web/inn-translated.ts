// Browser adapter for the translated inn rest screen (engine/dw3/ui/inn-session.ts). The logic runs in
// the engine; this file loads its data (the eshtlnam bank, the UI font, the cursor glyphs), ticks the
// session on the display clock, turns the walker's button calls into the pressed pad word, paints the
// CMFONT window clips, the text and the rest fade, and plays the packed sounds. It never executes
// original instructions.
//
// Same API as web/inn.js (createInn), so game.js can swap the factory in one line.
//
// The rest itself (F0x8001104C: full HP/MP for party slots 0..2) is applied here through restAtInn when
// the session calls onRest; the screen has already charged the BIT, which is read back from it.
//
// Sound: 0x4004000D is JINGLE04, a common-bank exclusive-register sound (bit 30), and the id the
// screen saves from 0x80055C34 and replays is whatever held that register
// (docs/research/audio/sound-system.md, "The exclusive-track register"). Neither is the SEQ music, so
// both go through sfx.playPacked and the bgm track is left playing.
import { innForStage, quoteInnStay, restAtInn, ui } from "./vendor/engine.js";
import type { EngineUi } from "./types/battle.js";
import * as uiC from "./ui-c/index.js";
import { composeWindow } from "./ui-c/screens.js";
import { createNativeScreenRenderer } from "./native-screen-render.js";
import { drawNativeTextWidgets } from "./native-screen-text.js";
import { applyInnRest } from "./inn.js";
import { fetchBytes, loadResidentResources } from "./resident-data.js";
import { CLOSE_NOTIFY, DISPOSE_ALWAYS, createTranslatedScreenHost } from "./translated-screen-host.js";
import type { InnScreen } from "./types/inn-translated.js";
import type { ResidentTextResources } from "../engine/dw3/ui/resident-text-host.js";
import type { InnSession } from "../engine/dw3/ui/inn-session.js";
import type { PackedSfx, ResidentGlyphs, ThrownError, WalkerState } from "./types/translated-screens.js";

const PACK_NAMES: Record<string, string> = { 0x02860000: "cmfont" };
const packName = (handle: number) => PACK_NAMES[handle >>> 0] ?? null;

const DATA_LABEL = "Inn data";

const bankCache = new Map<number, Promise<Uint8Array>>();
const loadBank = (language: number) => {
    const id = (ui as EngineUi).innBankId(language);
    if (!bankCache.has(id)) bankCache.set(id, fetchBytes(`inn-banks/${id}.bin`, DATA_LABEL).catch((e) => { bankCache.delete(id); throw e; }));
    return bankCache.get(id)!;
};

// The deployed partner blocks, as web/inn.js prices them: index 0 is partnerStats, the rest partyStats.
function partyOf(state: WalkerState) {
    const chars = state?.party;
    if (!Array.isArray(chars) || !chars.length) return [];
    const stats = Array.isArray(state.partyStats) ? state.partyStats : [];
    return chars.map((_, i) => (i === 0 ? state.partnerStats : stats[i]) ?? {});
}

export function createInnTranslated(sfx: PackedSfx | null = null, bgm = null) {
    const inn: InnScreen = {
        _open: false, _failed: false, _error: null, _session: null, _clock: null, _state: null, _record: null,
        _party: [], _onClose: null, _queued: 0, _ticks: 0, _closes: 0, _sounds: [], _music: [], _request: 0,
        _bgm: bgm, time: 0,
    };
    const renderer = createNativeScreenRenderer({ pack: "cmfont", packs: { "646:0": "cmfont" } }, packName);

    // Taken away by the caller, the session is disposed before onClose runs, as this screen always
    // did; a session that ended by itself already tore itself down, so the finish path disposes
    // nothing. No `_pending` flag here, and `_session` stays readable after the close.
    const host = createTranslatedScreenHost(inn, {
        closeMode: CLOSE_NOTIFY, closeDispose: DISPOSE_ALWAYS,
        tracksPending: false, countsCloses: true, clearSession: false,
    });

    const playSound = (id: number) => {
        const key = id >>> 0;
        inn._sounds.push(key);
        if (inn._sounds.length > 256) inn._sounds.splice(0, inn._sounds.length - 256);
        sfx?.playPacked?.(key);
    };

    function fail(error: ThrownError) {
        inn._error = error;
        inn._failed = true;
        console.error("Translated inn failed", error);
    }

    inn.isOpen = () => inn._open;
    /** Selected row: 0 = Stay in Inn, 1 = Do not stay in Inn. */
    inn.selection = () => inn._session?.state()?.selection ?? 0;

    inn.load = async () => {
        const shared = await loadResidentResources();
        renderer.ready();
        return shared;
    };

    function language(state: WalkerState) {
        const selected = state?.languageByte;
        return Number.isInteger(selected) && selected >= 0 && selected <= 6 ? selected : 2;
    }

    /** The rest effect: BIT already charged by the screen; heal slots 0..2 and persist. */
    function rest(session: InnSession) {
        const state = inn._state;
        if (!state) return;
        const before = Number(state.bits ?? 0);
        const result = restAtInn(inn._party, inn._record.pricePerDigimon, before);
        state.bits = session.bits();
        if (result.rested) applyInnRest(state, inn._party, result.party);
        if (typeof localStorage !== "undefined") {
            localStorage.setItem("bits", String(state.bits));
            localStorage.setItem("partnerStats", JSON.stringify(state.partnerStats));
            localStorage.setItem("partyStats", JSON.stringify(state.partyStats ?? []));
        }
    }

    /**
     * @param state  game state (bits, party, partnerStats/partyStats, languageByte)
     * @param opts   { map, onClose } — `map` is the scene the player stands on ("s235" or 235).
     * @returns the quote, or null when that map has no inn.
     */
/** What the inn is handed: the stage it is entered from, the party to quote for, and what to call on the way out. */
interface InnOpenArgs {
    map?: string | number;
    party?: any[];
    onClose?: (() => void) | null;
}

    inn.open = async (state, opts: InnOpenArgs = {} as InnOpenArgs) => {
        const record = innForStage(opts.map);
        if (!record) return null;
        const request = host.begin();
        const party = opts.party ?? partyOf(state);
        const quote = quoteInnStay(party, record.pricePerDigimon, state?.bits ?? 0);
        // The screen is UP from the moment it is asked for, not from the moment its bank has
        // finished loading (web/translated-screen-host.js, begin). This adapter once set `_open`
        // only after its await, so a close() that landed while the bank was still loading was
        // swallowed: finish() saw a closed screen and returned, and the open then went on to raise
        // a rest screen the caller had already dismissed. That is how a stay ended up alive
        // underneath the memory card, taking the card's own confirm as a second "Stay in Inn"
        // (tools/verify_inn_rest.mjs, "the card did not charge the stay a second time").
        try {
            const lang = language(state);
            const [shared, bank] = await Promise.all([loadResidentResources(), loadBank(lang)]);
            if (!host.current(request)) return quote;
            inn._session?.dispose();
            // ETS item 9: web/resident-data.ts types the glyph table as {}; it is the engine's CursorGlyphTable
            const session = new (ui as EngineUi).InnSession(shared as ResidentTextResources);
            inn._state = state;
            inn._record = record;
            inn._party = party;
            host.attach(opts.onClose ?? null);
            inn._queued = 0;
            inn._ticks = 0;
            inn._music = [];
            inn._failed = false;
            inn._error = null;
            inn.time = 0;
            session.open({
                inn: record, partyCount: Math.min(3, party.length), bits: Number(state?.bits ?? 0) | 0,
                language: lang, bank, exclusiveSound: sfx?.exclusiveId?.() ?? 0,
            }, {
                onRest: () => rest(session),
                onMusic: (id, kind) => inn._music.push([id >>> 0, kind]),
                onClose: () => host.finish(),
            });
            inn._session = session;
            inn._clock = new (ui as EngineUi).MenuDisplayClock();
        } catch (error) {
            if (host.current(request)) { inn._open = false; fail(error); }
            return null;
        }
        return quote;
    };

    /** Abandon the screen (the field left another way); onClose still runs, as web/inn.js close() does. */
    inn.close = () => {
        host.close();
    };

    // Button calls become the pressed word of the next display tick (logical bits: Up 4, Down 6,
    // Confirm 13, Cancel 14). The screen reads Up/Down from the pressed or repeat word.
    inn.moveUp = () => { inn._queued |= (ui as EngineUi).INN_PAD_UP; };
    inn.moveDown = () => { inn._queued |= (ui as EngineUi).INN_PAD_DOWN; };
    inn.confirm = () => { inn._queued |= (ui as EngineUi).INN_PAD_CONFIRM; };
    inn.cancel = () => { inn._queued |= (ui as EngineUi).INN_PAD_CANCEL; };

    inn.tick = (dt) => {
        if (!inn._open || inn._failed || !inn._session) return;
        inn.time += dt;
        try {
            for (const frame of inn._clock!.advanceMenu(dt)) {
                const session: InnSession = inn._session;
                const pressed = inn._queued;
                inn._queued = 0;
                session.tick({ pressed, repeat: 0 }, frame.tick);
                inn._ticks++;
                for (const id of session.takeSounds()) playSound(id);
                if (!session.isOpen() || inn._session !== session) return;
            }
        } catch (error) {
            fail(error);
        }
    };

    // Screen space: call after ctx.restore(), same contract as web/inn.js.
    inn.draw = (ctx, viewW = 320, viewH = 240) => {
        if (!inn._open || !inn._session) return;
        const s = Math.max(1, Math.min(viewW / 320, viewH / 240));
        const { calls, contextMarkers } = inn._session.drawIntents();
        ctx.save();
        ctx.scale(s, s);
        uiC.scope("ui-inn", ctx, { enable: true, compose: composeWindow, dim: 0 }, () => {
            renderer.draw(ctx, calls, null, [], contextMarkers, []);
            inn._painted = drawNativeTextWidgets(ctx, inn._session.textWidgets()).texts;
        });
        ctx.restore();
        drawFade(ctx, inn._session.fadeIntent(), viewW, viewH);
    };

    // F0x80011E74: a flat (L, L, L) quad over the whole display with blend mode 2, background minus
    // foreground: every channel loses L, clamped at 0. Canvas has no subtract mode, so it is built
    // exactly from difference and add: 255 - min(255, (255 - dst) + L) = max(0, dst - L).
    // GUESS: the quad sits over the inn windows (it is in the same layer at depth 0, the windows at 1).
    function drawFade(ctx: CanvasRenderingContext2D, fade: ReturnType<InnSession["fadeIntent"]>, viewW: number, viewH: number) {
        if (!fade || fade.level <= 0) return;
        const L = fade.level & 0xff;
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        const w = ctx.canvas?.width ?? viewW, h = ctx.canvas?.height ?? viewH;
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "difference";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "lighter";
        ctx.fillStyle = `rgb(${L},${L},${L})`;
        ctx.fillRect(0, 0, w, h);
        ctx.globalCompositeOperation = "difference";
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
    }

    inn.diagnostics = () => ({
        execution: "translated", open: inn._open, failed: inn._failed, error: inn._error?.message ?? null,
        inn: inn._record ? { stage: inn._record.stage, name: inn._record.name, price: inn._record.pricePerDigimon } : null,
        ticks: inn._ticks, closes: inn._closes, sounds: inn._sounds.slice(), music: inn._music.slice(),
        painted: (inn._painted ?? []).slice(), state: inn._session?.state?.() ?? null,
        fade: inn._session?.fadeIntent?.() ?? null, rests: inn._session?.rests ?? 0, renderer: renderer.stats,
    });

    return inn;
}
