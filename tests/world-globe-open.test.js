// World Globe open and first zoom stay off the main thread (B043, B044): the baked texture is 4096 x 2048, the picture is decoded
// by createImageBitmap (off the main thread), the scene is built once in the background and kept, the zoom's tiles decode off the
// main thread and the palette is read from the small square only. Source checks (the browser parts run in the live check).
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { readSource } from "./helpers/source.js";
import { GLOBE_TEXTURE, GLOBE_TEX_W, GLOBE_TEX_H } from "../web/world-globe-map.js";

const view = readSource(new URL("../web/world-globe-view.js", import.meta.url));
const zoomView = readSource(new URL("../web/world-globe-zoom-view.js", import.meta.url));
const vars = readSource(new URL("../web/game/vars.js", import.meta.url));

test("the globe texture is 4096 x 2048 (the constants and the file)", () => {
    assert.deepEqual([GLOBE_TEX_W, GLOBE_TEX_H], [4096, 2048]);
    const file = new URL(`../web/assets/world-globe/${GLOBE_TEXTURE}`, import.meta.url);
    if (!existsSync(file)) return;      // the folder is git-ignored: a checkout without it only checks the constants
    const head = readFileSync(file).subarray(0, 24);
    assert.equal(head.toString("latin1", 12, 16), "IHDR");
    assert.deepEqual([head.readUInt32BE(16), head.readUInt32BE(20)], [GLOBE_TEX_W, GLOBE_TEX_H]);
});

test("the open path never decodes the globe picture on the main thread", () => {
    // the picture is decoded as the file holds it: turning it over on the main thread (imageOrientation "flipY") cost a 17 - 28 ms
    // frame, so the upload turns each slice over (world-globe-upload.test.js)
    const load = view.slice(view.indexOf("async function loadGlobeTexture"), view.indexOf("async function loadRevealMask"));
    assert.match(load, /createImageBitmap\(await r\.blob\(\), \{ premultiplyAlpha: "none", colorSpaceConversion: "none" \}\)/);
    assert.doesNotMatch(load, /flipY/);
    assert.match(view, /loadGlobeTexture\(`\$\{dir\}\$\{GLOBE_TEXTURE\}`\)/);
    assert.doesNotMatch(view, /loadImage\(`\$\{dir\}\$\{GLOBE_TEXTURE\}`\)/, "no <img> decode of the globe picture");
    assert.match(view, /new THREE\.Texture\(image\)/);
    // open() builds nothing itself: it waits for the one background build, which `ensure` starts when the pause list asks
    const open = view.slice(view.indexOf("open(here, placesIn, revealIn) {"), view.indexOf("status: () => status"));
    assert.doesNotMatch(open, /buildGlobeScene\(|buildZoomScene\(|new THREE\./);
    assert.match(open, /prepare\(\)\.then\(/);
    assert.match(view, /if \(!kept && !building && !buildFailed\) \{\s*prepare\(\)/);
    assert.equal((view.match(/buildGlobeSceneInFrames\(r, assets\)/g) ?? []).length, 1, "built in one place only");
});

test("the built scene is kept after the book shuts", () => {
    const close = view.slice(view.indexOf("        close() {"));
    assert.doesNotMatch(close, /dispose\(/);
    assert.doesNotMatch(view, /const freeScene/);
    assert.match(close, /resetOpen\(\);/);
});

test("the pause list starts the background build", () => {
    assert.match(vars, /homeOpened: \(\) => \{\s*setTimeout\(\(\) => \{\s*if \(!statusOptions\.newMapScreen\(\)\) return;/);
    assert.match(vars, /globeStage\.prefetch\(h, globeBookPlaces\(h\)\);/);
    assert.match(readSource(new URL("../web/status-translated.js", import.meta.url)), /opts\.homeOpened\?\.\(\);/);
});

test("zoom: tiles decode off the main thread, the palette reads a small square only, every tint is made at build time", () => {
    assert.match(zoomView, /async function loadTileBitmap\(src\) \{[\s\S]*?createImageBitmap\(await r\.blob\(\)\)/);
    assert.match(zoomView, /tiles\.push\(\{ load: \(\) => loadTileBitmap\(url\)/);
    assert.match(zoomView, /const url = `assets-hd\/map-tiles\//);
    assert.doesNotMatch(zoomView, /jobs\.push\(loadImage\(/);
    assert.match(zoomView, /getContext\("2d", \{ willReadFrequently: true \}\)/);
    assert.match(zoomView, /const hs = half \?\? w \* PALETTE_HALF_SHARE;/);
    assert.match(zoomView, /for \(const t of targets\) tintOf\(t\);/);
    // the picture goes up in slices, each flushed to the GPU at once (web/world-globe-upload.ts)
    assert.match(readSource(new URL("../web/world-globe-upload.js", import.meta.url)), /gl\.flush\(\);/);
});
