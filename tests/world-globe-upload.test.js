// The World Globe's pictures go up to the GPU in small pieces (web/world-globe-upload.ts), so the pause list and the open never
// hold a frame for a whole 32 MB upload. Run here with a fake renderer and fake clock: which rows go where, how much work a
// frame gets, that the mips are made once at the end, and that the HD tiles of a place picture meet without gaps. The live
// numbers (frame gaps on the GPU) are in the job's notes.
import assert from "node:assert/strict";
import test from "node:test";
import { readSource } from "./helpers/source.js";
import { createPacer, emptyGpuTexture, uploadInPieces, uploadTiles, UPLOAD_FRAME_MS } from "../web/world-globe-upload.js";
import { placeTiles } from "../web/world-globe-zoom-view.js";

// ---- a fake GL and renderer ----
class FakeTexture {}
const calls = [];
class FakeGL2 {
    constructor() { this.TEXTURE0 = 1; this.TEXTURE_2D = 2; this.UNPACK_FLIP_Y_WEBGL = 3; this.UNPACK_PREMULTIPLY_ALPHA_WEBGL = 4; this.RGBA = 5; this.UNSIGNED_BYTE = 6; }
    texSubImage2D(target, level, x, y, w, h, format, type, src) { calls.push({ op: "sub", x, y, w, h, src }); }
    generateMipmap() { calls.push({ op: "mips" }); }
    flush() { calls.push({ op: "flush" }); }
}
globalThis.WebGL2RenderingContext = FakeGL2;
globalThis.WebGLTexture = FakeTexture;
/** createImageBitmap: a bitmap that remembers the rectangle and whether it was turned over */
globalThis.createImageBitmap = async (src, ...args) => {
    const rect = typeof args[0] === "number" ? args.slice(0, 4) : [0, 0, src.width, src.height];
    const opts = args.find((a) => a && typeof a === "object") ?? {};
    const w = opts.resizeWidth ?? rect[2], h = opts.resizeHeight ?? rect[3];
    return { width: w, height: h, rect, flip: opts.imageOrientation === "flipY", resized: opts.resizeWidth !== undefined, close() { this.closed = true; } };
};

function fakeRenderer() {
    const gl = new FakeGL2();
    const tex = new FakeTexture();
    return {
        getContext: () => gl,
        initTexture() {},
        properties: { get: () => ({ __webglTexture: tex }) },
        state: { activeTexture() {}, bindTexture() {}, unbindTexture() {}, pixelStorei() {} },
    };
}
/** a clock that moves only when a step "costs" something, and a frame wait that counts frames */
function fakeTime(costPerStep) {
    let t = 0, frames = 0;
    return {
        now: () => { t += costPerStep; return t; },
        nextFrame: async () => { frames++; t += 16; },
        frames: () => frames,
    };
}

test("the pacer works until the frame's budget is spent, then waits for the next frame", async () => {
    let t = 0, frames = 0;
    const pace = createPacer(4, async () => { frames++; t += 16; }, () => t);
    const order = [];
    for (let i = 0; i < 6; i++) await pace.run(() => { order.push(i); t += 1.5; });
    assert.deepEqual(order, [0, 1, 2, 3, 4, 5]);
    // 1.5 ms steps: three fit in a 4 ms frame (the third ends past it), so 6 steps = 2 waits at most
    assert.equal(frames, 1);
    assert.equal(pace.longest(), 1.5);
});

test("the pacer counts a long pause as a new frame", async () => {
    let t = 0, frames = 0;
    const pace = createPacer(4, async () => { frames++; }, () => t);
    await pace.run(() => { t += 5; });          // spends the whole budget
    t += 30;                                     // a frame or two pass on their own
    await pace.run(() => { t += 1; });
    assert.equal(frames, 0);
});

test("a whole picture goes up in slices that cover every row once, flipped bitmaps as they are", async () => {
    calls.length = 0;
    const r = fakeRenderer();
    const src = { width: 64, height: 1000, close() {} };
    const time = fakeTime(0.1);
    const tex = emptyGpuTexture(r, 64, 1000, { flipped: true, sRGB: true, anisotropy: 1 });
    const rep = await uploadInPieces(r, tex, src, { flipped: true, sRGB: true, anisotropy: 1, ...time });
    const subs = calls.filter((c) => c.op === "sub");
    assert.ok(subs.length > 3 && rep.slices === subs.length, "several slices");
    let next = 0;
    for (const c of subs) { assert.equal(c.y, next, "slices follow each other bottom up"); assert.equal(c.x, 0); assert.equal(c.w, 64); next += c.h; }
    assert.equal(next, 1000);
    for (const c of subs) assert.equal(c.src.flip, false, "a bitmap already bottom first is not turned again");
    assert.equal(calls.filter((c) => c.op === "mips").length, 1);
    assert.equal(calls.at(-2).op === "mips" || calls.at(-1).op === "flush", true, "the mips come after the last slice");
    assert.equal(calls.findLastIndex((c) => c.op === "sub") < calls.findIndex((c) => c.op === "mips"), true);
});

test("a picture with its first row on top is turned over slice by slice (the top rows land at the top of the texture)", async () => {
    calls.length = 0;
    const r = fakeRenderer();
    const src = { width: 32, height: 300, close() {} };
    const tex = emptyGpuTexture(r, 32, 300, { flipped: false, sRGB: true, anisotropy: 1 });
    await uploadInPieces(r, tex, src, { flipped: false, sRGB: true, anisotropy: 1, ...fakeTime(0.1) });
    const subs = calls.filter((c) => c.op === "sub");
    for (const c of subs) {
        assert.equal(c.src.flip, true);
        // the slice at texture rows [y, y + h) is picture rows [300 - y - h, 300 - y)
        assert.equal(c.src.rect[1], 300 - c.y - c.h);
        assert.equal(c.src.rect[3], c.h);
    }
});

test("each frame gets at most about UPLOAD_FRAME_MS of slices, and a slow slice makes the next ones smaller", async () => {
    calls.length = 0;
    const r = fakeRenderer();
    const src = { width: 16, height: 4000, close() {} };
    const time = fakeTime(3);               // every clock read costs 3 ms: a slice (two reads) = 3 ms, over a third of the budget
    const tex = emptyGpuTexture(r, 16, 4000, { flipped: true, sRGB: true, anisotropy: 1 });
    const rep = await uploadInPieces(r, tex, src, { flipped: true, sRGB: true, anisotropy: 1, ...time });
    assert.ok(time.frames() >= rep.slices / 2, "about a frame per step or two, not all slices in one frame");
    assert.ok(UPLOAD_FRAME_MS <= 8);
});

test("the HD tiles of a place picture meet exactly: no gap, no overlap, at full size and scaled", () => {
    const info = (w, h) => ({ name: "m", w, h, cols: Math.ceil(w / 1024), rows: Math.ceil(h / 1024), skip: [], tile: 1024, gutter: 4, scale: 2 });
    for (const [w, h, side] of [[3584, 2560, 4096], [5120, 3584, 4096], [7000, 3100, 4096], [5120, 3584, 2048]]) {
        const { width, height, tiles } = placeTiles(info(w, h), side);
        assert.ok(Math.max(width, height) <= side);
        const grid = new Uint8Array(width * height);
        for (const t of tiles) {
            assert.ok(t.dw > 0 && t.dh > 0 && t.dx >= 0 && t.dy >= 0 && t.dx + t.dw <= width && t.dy + t.dh <= height);
            for (let y = t.dy; y < t.dy + t.dh; y++) for (let x = t.dx; x < t.dx + t.dw; x++) grid[y * width + x]++;
        }
        assert.ok(grid.every((n) => n === 1), `${w}x${h} -> ${width}x${height}: every px covered exactly once`);
        if (side >= Math.max(w, h)) assert.ok(tiles.every((t) => t.dw === t.sw && t.dh === t.sh), "not scaled when it fits");
    }
});

test("a skipped tile is left out and the others still sit at their own places", () => {
    const { tiles } = placeTiles({ name: "m", w: 2048, h: 1024, cols: 2, rows: 1, skip: ["0_0"], tile: 1024, gutter: 4, scale: 2 }, 4096);
    assert.equal(tiles.length, 1);
    assert.deepEqual([tiles[0].dx, tiles[0].dy], [1024, 0]);
});

test("tiles go up one at a time at their place, scaled ones through the browser's resize, and the mips are made once", async () => {
    calls.length = 0;
    const r = fakeRenderer();
    const bm = (w, h) => ({ width: w, height: h, close() { this.closed = true; } });
    const loaded = [];
    const tiles = [
        { load: async () => { const b = bm(1032, 1032); loaded.push(b); return b; }, sx: 4, sy: 4, sw: 1024, sh: 1024, dx: 0, dy: 0, dw: 1024, dh: 1024 },
        { load: async () => { const b = bm(1032, 1032); loaded.push(b); return b; }, sx: 4, sy: 4, sw: 1024, sh: 1024, dx: 1024, dy: 0, dw: 820, dh: 820 },
    ];
    const tex = emptyGpuTexture(r, 2048, 1024, { flipped: false, sRGB: true, anisotropy: 1 });
    await uploadTiles(r, tex, 1024, tiles, { flipped: false, sRGB: true, anisotropy: 1, ...fakeTime(0.1) });
    const subs = calls.filter((c) => c.op === "sub");
    const first = subs.filter((c) => c.x === 0), second = subs.filter((c) => c.x === 1024);
    assert.equal(first.reduce((n, c) => n + c.h, 0), 1024);
    assert.equal(second.reduce((n, c) => n + c.h, 0), 820);
    assert.ok(first.every((c) => c.src.flip === true && !c.src.resized), "an unscaled tile is cut straight from the tile");
    // a tile 820 rows tall at the picture's top lies on texture rows 1024 - 0 - 820 = 204 .. 1024
    assert.equal(Math.min(...second.map((c) => c.y)), 204);
    assert.ok(loaded.every((b) => b.closed), "every decoded tile is freed");
    assert.equal(calls.filter((c) => c.op === "mips").length, 1);
});

test("the build never puts a whole picture up in one call", () => {
    const view = readSource(new URL("../web/world-globe-view.js", import.meta.url));
    const zoomView = readSource(new URL("../web/world-globe-zoom-view.js", import.meta.url));
    const up = readSource(new URL("../web/world-globe-upload.js", import.meta.url));
    // the globe: an empty texture first, then pieces (the one-piece path stays only for a GPU limit under the picture's width)
    assert.match(view, /emptyGpuTexture\(renderer, texW, texH, \{ flipped: false, sRGB: true, anisotropy \}\)/);
    assert.match(view, /await built\.fill\(\);/);
    assert.match(view, /buildGlobeSceneInFrames\(r, assets\)/);
    assert.match(view, /if \(urgent\) \{ nextAnimationFrame\(\)/, "an urgent build still takes one step per frame");
    // a place picture: tiles go up one by one, no canvas to stitch them into (its read-back held a frame 40 - 70 ms)
    assert.match(zoomView, /await uploadTiles\(renderer, tex, px\.height, px\.tiles, opts\)/);
    const stitch = zoomView.slice(zoomView.indexOf("export function placeTiles"), zoomView.indexOf("export async function loadZoomPicture"));
    assert.doesNotMatch(stitch, /createElement\("canvas"\)|drawImage/);
    assert.doesNotMatch(zoomView, /needsUpdate = true;\s*\n\s*renderer\.initTexture\(tex\)/);
    // the mips are made by one call after the last slice
    assert.equal((up.match(/generateMipmap\(/g) ?? []).length, 1);
    // resize quality: "high" costs 17 ms of main thread for a tile and gives the canvas's look no better than "medium"
    assert.match(up, /resizeQuality: "medium"/);
});

test("the game starts the globe's background build once it has loaded and stood idle", () => {
    const game = readSource(new URL("../web/game.js", import.meta.url));
    const vars = readSource(new URL("../web/game/vars.js", import.meta.url));
    assert.match(game, /init\(\)\.then\(\(\) => \{ startGlobeInBackground\(\); \}/);
    assert.match(vars, /export function startGlobeInBackground\(\) \{\s*setTimeout\(\(\) => \{\s*if \(!statusOptions\.newMapScreen\(\)\) return;[\s\S]*?\}, 4000\);/);
    // the dev page fills the texture too (it draws without the stage)
    assert.match(readSource(new URL("../web/world-globe.js", import.meta.url)), /const built = buildGlobeScene\(renderer, assets\);\s*await built\.fill\(\);/);
});
