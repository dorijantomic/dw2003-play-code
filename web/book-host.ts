// web/book-host.js -- runs ONE book screen (GLOSSARY, OPTIONS) over the pause menu's way out and back.
//
// How a book is opened: the pause list's row ends the list with { kind: "book", book, row } (engine/dw3/ui/
// pause-root-session.ts), web/status-translated.js calls opts.onBook(book, row), and web/game.js calls open(book, backToPause).
// The host then owns the screen the way the Card Album does (web/game.js menu.onCardAlbum): the field is frozen under it,
// every press is the book's, and when it shuts the pause list comes back on the row the player left.
//
// A book is: {
//   windows: ["title", "body", ...]      the folds, opened in this order, shut in reverse (web/ui-kit.js createFoldChain)
//   wall: boolean                        true = the drifting status wall behind it (full-screen pages); false = the dimmed field
//   act(buttons: Set<string>): "back" | null     one displayed frame's acting buttons (web/ui-kit-input.js); "back" shuts the book
//   tick?(): void                        one displayed frame, after act
//   draw(ctx, view): void                view = { progress(windowName), ticks, dt }, dt = seconds of the last frame; drawn in the 320 x 240 box
//   close?(): void                       the host is dropping the book (shut for good, or a lab reset)
// }
import { createKitInput, WORD } from "./ui-kit-input.js";
import { createFoldChain, dimField, SFX_OPEN, SFX_CLOSE } from "./ui-kit.js";
import { createStatusBackdrop } from "./status-backdrop.js";
import { isPadButton } from "./vendor/engine.js";
import * as uiC from "./ui-c/index.js";
import { partHook } from "./ui-c/capture.js";
import { composeBookScreen } from "./ui-c/screens.js";
import type { Book, BookBack, BookHost, BookHostArgs } from "./types/screens.js";

/** The look C layer of the open book (web/ui-c/books.js composes it). */
export const BOOK_UI_KEY = "ui-book";
/** The status backdrop's scroll in native px (web/screenpack.js drawPackBackdrop: 25 px a second, a 96 px tile). */
const backdropScroll = (t: number) => (t * 25) % 96;

/** After the book has shut, wait for the player to let go of the pad (at most this many displayed frames) before the pause list returns. */
export const RELEASE_WAIT_FRAMES = 25;

export function createBookHost({ sfx = null, factories = {}, fx = () => (typeof window !== "undefined" ? window.__fx : null), setFx = (k, v) => window.__setFx?.(k, v), setFxMany = (o) => window.__setFxMany?.(o) }: BookHostArgs = {}): BookHost {
    const input = createKitInput();
    const backdrop = createStatusBackdrop();
    let book: Book | null = null, chain: ReturnType<typeof createFoldChain> | null = null, onBack: BookBack | null = null;
    let ticks = 0, closing = false, waited = 0, lastDt = 0;

    const host: BookHost = {
        isOpen: () => book !== null,
        /** Open `name` (a key of `factories`). `held` is the pad set right now (the confirm that chose the row is still down). */
        open(name: string, back: BookBack | null = null, held: any = []) {
            const make = factories[name];
            if (!make || book) return false;
            book = make({ sfx, fx, setFx, setFxMany, host });
            onBack = back; ticks = 0; closing = false; waited = 0;
            chain = createFoldChain(book.windows, {
                onStart: (_name, opening) => sfx?.playPacked?.(opening ? SFX_OPEN : SFX_CLOSE),
            });
            input.reset(held);
            backdrop.reset();
            chain.open();
            return true;
        },
        /** Force it shut at once (a lab reset). */
        close() { book?.close?.(); book = null; chain = null; onBack = null; uiC.hide(BOOK_UI_KEY); },
        /** One real frame: `dt` seconds, `held` = web/game.js state.keys. */
        update(dt: number, held: Set<string>) {
            if (!book) return;
            lastDt = dt;
            backdrop.update(dt);
            for (const act of input.advance(dt, held)) {
                ticks++;
                chain.tick();
                // A press while the windows are still folding in is the book's, not the fade's: a menu must feel instant, so the
                // page keys act on the opening frames too. The button that OPENED the book is not in `act` (input.reset blocks it
                // until it is let go), so the confirm that chose the row never turns a page. `tick` still waits for the open state.
                const phase = chain.phase();
                if (!closing && (phase === "open" || phase === "opening")) {
                    if (book.act(act) === "back") { closing = true; sfx?.play?.("system01"); chain.close(); }
                    if (phase === "open") book.tick?.();
                } else if (closing && chain.phase() === "shut") {
                    const down = [...held].some(isPadButton);
                    if (down && ++waited < RELEASE_WAIT_FRAMES) continue;
                    const back = onBack;
                    host.close();
                    // the buttons still down: the pause list must ignore them until they are let go (status-translated blockUntilReleased)
                    back?.([...held].filter(isPadButton));
                    return;
                }
            }
        },
        /** Paint over everything else. `viewW` x `viewH` is the canvas (640 x 480), `padL` the wide-screen pad each side. */
        draw(ctx: CanvasRenderingContext2D, viewW: number, viewH: number, padL = 0, sidesByField = false) {
            if (!book) return;
            ctx.save();
            // sidesByField (wide overworld): the field cover dims the strips (web/game.js drawWideSideCovers), so the dim and the wall stop at the box.
            dimField(ctx, viewW, viewH, sidesByField ? 0 : padL, book.wall ? 1 : 0.5);
            // Same space as the native pause screen (web/game.js: ctx is the 640 x 480 box, the wide-screen strips lie outside
            // it at -padL and viewW + padL). Never stretch: one scale for both axes, box centred in the view.
            const k = Math.min(viewW / 320, viewH / 240);
            ctx.translate((viewW - 320 * k) / 2, (viewH - 240 * k) / 2);
            ctx.scale(k, k);
            // look C (web/ui-c): one scope in the 320 x 240 box; the book's clips, its drawText runs and the parts it hands over (bars,
            // map boxes, the wall's scroll) become the C layer. The canvas keeps the dim of the field under it.
            const s = book;
            uiC.scope(BOOK_UI_KEY, ctx, { enable: true, texts: true, compose: composeBookScreen(s.look) }, () => {
                if (s.wall && !partHook(ctx, { part: "backdrop", x: backdropScroll(backdrop.time()), y: backdropScroll(backdrop.time()), w: 320, h: 240 })) {
                    if (sidesByField) { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, 320, 240); ctx.clip(); }
                    backdrop.draw(ctx, 320, 240);
                    if (sidesByField) ctx.restore();
                }
                s.draw(ctx, { progress: (n) => chain.folds[n].progress(), ticks, dt: lastDt });
            });
            ctx.restore();
        },
    };
    return host;
}

export { WORD };
