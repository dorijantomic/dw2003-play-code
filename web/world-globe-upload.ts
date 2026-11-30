// The World Globe's pictures go up to the GPU in small pieces, one slice of rows per step, so no frame waits for a whole
// 32 MB texture (a single texImage2D of the 4096 x 2048 globe, or of a 4096 x 4096 place picture, held a frame for 150-190 ms).
// The texture is made empty at its final size (all mip levels reserved), each slice is cut from the decoded picture off the main
// thread (createImageBitmap with a rectangle) and sent with texSubImage2D, then the mip levels are made, once, from level 0.
// A place picture is never drawn into one canvas first (that read-back cost a 40-70 ms frame): its decoded HD tiles go up one by
// one, each at its own place in the texture.
import * as THREE from "./lib3d/three.module.js";
import type { Texture } from "./lib3d/three.module.js";
import type { GlobeRenderer } from "./types/world-globe-view.js";
import { backgroundTurn } from "./background-gate.js";

/** The longest the upload spends on the main thread in one frame (ms); the next step waits for the next frame. */
export const UPLOAD_FRAME_MS = 4;
/** The first slice's height in rows; later ones grow or shrink to fit UPLOAD_FRAME_MS. */
export const UPLOAD_FIRST_ROWS = 64;
/** The most rows one slice may hold. */
export const UPLOAD_MAX_ROWS = 256;
/** A pause this long between two steps counts as a new frame (the step before it spent its time in an earlier one). */
const NEW_FRAME_GAP_MS = 12;

/** A picture the pieces are cut from. */
export type UploadSource = ImageBitmap | HTMLCanvasElement;

export interface UploadOptions {
    /** the picture's rows are bottom first already (a bitmap made with imageOrientation "flipY"); a canvas is turned on upload */
    flipped: boolean;
    sRGB: boolean;
    anisotropy: number;
    /** waits for the next step (default: the next animation frame); tests pass their own */
    nextFrame?: () => Promise<void>;
    /** the clock in ms (default performance.now); tests pass their own */
    now?: () => number;
}

/** What one upload did: for checks. */
export interface UploadReport {
    slices: number;
    /** the longest single step on the main thread (ms) */
    longestMs: number;
    /** the mip levels call (ms) */
    mipsMs: number;
}

/** One HD tile of a place picture: how to get it decoded (the browser decodes off the main thread; only a few tiles are held at
 *  a time), the rectangle of it that holds picture (its gutter cut off), and where that goes in the picture (top-left origin) at
 *  the size it is drawn. */
export interface TilePlacement {
    load(): Promise<ImageBitmap>;
    sx: number; sy: number; sw: number; sh: number;
    dx: number; dy: number; dw: number; dh: number;
}

/** an empty mipmapped texture of the given size on the GPU (the memory reserved, nothing in it yet) */
export function emptyGpuTexture(renderer: GlobeRenderer, w: number, h: number, o: UploadOptions): Texture {
    const tex = new THREE.DataTexture(null, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
    tex.source.dataReady = false;       // reserve the memory only: there is no data to send yet
    tex.colorSpace = o.sRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    // every mip level is named (no data) so the GPU memory is reserved without one big mip-making call; the upload makes them
    tex.mipmaps = Array.from({ length: Math.floor(Math.log2(Math.max(w, h))) + 1 }, (_, i) => ({ data: null, width: Math.max(1, w >> i), height: Math.max(1, h >> i) }));
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = o.anisotropy;
    tex.flipY = false;
    tex.needsUpdate = true;
    renderer.initTexture(tex);
    return tex;
}

/** wait for the next animation frame at which the game is calm (web/background-gate.ts; a timer where there are no frames) */
export const nextAnimationFrame = (): Promise<void> => backgroundTurn();

/** Keeps main-thread work in small steps: `run(fn)` does `fn` at once while the work done in this frame is under `budgetMs`, else
 *  after the next frame. Wrap each small step of a long job (a slice cut, a slice sent) in it. */
export interface Pacer {
    run<T>(fn: () => T): Promise<T>;
    /** the longest single step so far (ms) */
    longest(): number;
}

export function createPacer(budgetMs = UPLOAD_FRAME_MS, wait: () => Promise<void> = nextAnimationFrame, now: () => number = () => performance.now()): Pacer {
    let spent = 0, lastEnd = -Infinity, longest = 0;
    return {
        async run<T>(fn: () => T): Promise<T> {
            if (now() - lastEnd > NEW_FRAME_GAP_MS) spent = 0;
            if (spent >= budgetMs) { await wait(); spent = 0; }
            const t0 = now();
            const r = fn();
            const t1 = now();
            const dt = t1 - t0;
            spent += dt;
            if (dt > longest) longest = dt;
            lastEnd = t1;
            return r;
        },
        longest: () => longest,
    };
}

/** the GL texture three.js made for `tex` */
function glTextureOf(renderer: GlobeRenderer, tex: Texture): WebGLTexture {
    const t: unknown = renderer.properties.get(tex).__webglTexture;
    if (!(t instanceof WebGLTexture)) throw new Error("world-globe-upload: the texture has no GPU object");
    return t;
}

/** What sending needs: the GL context, the texture, the pacer and how many rows a slice holds now. */
interface Sender {
    /** the pacer every step goes through */
    pace: Pacer;
    /** send the rectangle (`sx`, `sy`, `sw`, `sh`) of `source` so that its lowest row lands on texture row `glY` at column `x`;
     *  a source that is not `flipped` has its first row on top and is turned over */
    region(source: UploadSource | ImageBitmap, flipped: boolean, sx: number, sy: number, sw: number, sh: number, x: number, glY: number): Promise<void>;
    mips(): Promise<number>;
    slices(): number;
    longest(): number;
}

function createSender(renderer: GlobeRenderer, tex: Texture, o: UploadOptions): Sender {
    const gl = renderer.getContext();
    if (!(gl instanceof WebGL2RenderingContext)) throw new Error("world-globe-upload: WebGL 2 needed");
    const handle = glTextureOf(renderer, tex);
    const now = o.now ?? ((): number => performance.now());
    const pace = createPacer(UPLOAD_FRAME_MS, o.nextFrame ?? nextAnimationFrame, now);
    let rows = UPLOAD_FIRST_ROWS, slices = 0;
    const bind = (): void => {
        renderer.state.activeTexture(gl.TEXTURE0);
        renderer.state.bindTexture(gl.TEXTURE_2D, handle);
    };
    return {
        async region(source, flipped, sx, sy, sw, sh, x, glY) {
            let off = 0;
            while (off < sh) {
                const n = Math.min(rows, sh - off);
                // rows of the picture as stored: a flipped one holds row 0 = bottom already; a canvas / plain bitmap is turned over
                const srcY = flipped ? sy + off : sy + sh - off - n;
                const piece = await pace.run(() => createImageBitmap(source, sx, srcY, sw, n, {
                    imageOrientation: flipped ? "none" : "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
                }));
                const t0 = now();
                await pace.run(() => {
                    bind();
                    renderer.state.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
                    renderer.state.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
                    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, glY + off, sw, n, gl.RGBA, gl.UNSIGNED_BYTE, piece);
                    gl.flush();
                    renderer.state.unbindTexture();
                    piece.close();
                });
                slices++;
                const dt = now() - t0;
                // grow while a step is well inside the budget, shrink when it was over
                if (dt > UPLOAD_FRAME_MS) rows = Math.max(16, Math.floor(rows / 2));
                else if (dt < UPLOAD_FRAME_MS / 3) rows = Math.min(UPLOAD_MAX_ROWS, rows * 2);
                off += n;
            }
        },
        async mips() {
            const t0 = now();
            await pace.run(() => {
                bind();
                gl.generateMipmap(gl.TEXTURE_2D);
                gl.flush();
                renderer.state.unbindTexture();
            });
            const ms = now() - t0;
            await (o.nextFrame ?? nextAnimationFrame)();
            return ms;
        },
        slices: () => slices,
        longest: pace.longest,
        pace,
    };
}

/** Send `source` (all of it) into `tex` (made by emptyGpuTexture) slice by slice: each step takes a few ms on the main thread at
 *  most and then waits for the next frame, so the game keeps its frame rate. Resolves once the mip levels are made too. */
export async function uploadInPieces(renderer: GlobeRenderer, tex: Texture, source: UploadSource, o: UploadOptions): Promise<UploadReport> {
    const send = createSender(renderer, tex, o);
    await send.region(source, o.flipped, 0, 0, source.width, source.height, 0, 0);
    const mipsMs = await send.mips();
    return { slices: send.slices(), longestMs: send.longest(), mipsMs };
}

/** How many tiles are decoding ahead of the one being sent. */
const TILES_AHEAD = 3;

/** Send a place picture's HD tiles into `tex` (texH rows tall): each tile, scaled to its drawn size off the main thread when that
 *  differs from its own, goes to its own place in slices, then the mip levels are made. */
export async function uploadTiles(renderer: GlobeRenderer, tex: Texture, texH: number, tiles: readonly TilePlacement[], o: UploadOptions): Promise<UploadReport> {
    const send = createSender(renderer, tex, o);
    const ahead = new Map<number, Promise<ImageBitmap>>();
    const start = (i: number): void => {
        const t = tiles[i];
        if (!t || ahead.has(i)) return;
        const p = t.load();
        p.catch(() => undefined);       // a failure shows when this tile's turn comes
        ahead.set(i, p);
    };
    try {
        for (let i = 0; i < tiles.length; i++) {
            for (let j = i; j <= i + TILES_AHEAD; j++) start(j);
            const t = tiles[i];
            const loaded = ahead.get(i);
            if (!t || !loaded) continue;
            const bitmap = await loaded;
            ahead.delete(i);
            const glY = texH - t.dy - t.dh;
            try {
                if (t.dw === t.sw && t.dh === t.sh) {
                    // drawn at its own size: its slices are cut straight from the decoded tile
                    await send.region(bitmap, false, t.sx, t.sy, t.sw, t.sh, t.dx, glY);
                } else {
                    // drawn smaller: turned over and scaled by the browser (medium = the quality the canvas gave: "high" costs 17 ms
                    // here for no better picture), then sent in slices
                    const flat = await send.pace.run(() => createImageBitmap(bitmap, t.sx, t.sy, t.sw, t.sh, {
                        imageOrientation: "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none",
                        resizeWidth: t.dw, resizeHeight: t.dh, resizeQuality: "medium",
                    }));
                    try {
                        await send.region(flat, true, 0, 0, t.dw, t.dh, t.dx, glY);
                    } finally {
                        flat.close();
                    }
                }
            } finally {
                bitmap.close();
            }
        }
    } finally {
        for (const p of ahead.values()) p.then((bm) => { bm.close(); }, () => undefined);
    }
    const mipsMs = await send.mips();
    return { slices: send.slices(), longestMs: send.longest(), mipsMs };
}
