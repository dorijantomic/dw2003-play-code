// The battle effect sheets as ImageBitmaps (bug B046).
//
// A PNG sheet drawn straight from an <img> is decoded on the MAIN thread by its first drawImage:
// arch00.png (512 x 35103 = 72 MB decoded, the hit spark of EVERY attack) took 58-74 ms there, the
// attack's own sheet 5-33 ms more; at 6x CPU slowdown that was one 595 ms frame. createImageBitmap
// decodes off the main thread (from the file's bytes, see fetchSheetFile), so a sheet is made into a bitmap BEFORE it is needed and the draw
// passes only ever see finished bitmaps.
//
// Rules this module keeps:
//  - `images[arch]` is a bitmap or undefined. It is never an <img>: no draw can decode on the main thread.
//  - A sheet that is not ready when a draw asks for it is started (front of the queue) and the draw
//    finds undefined, so drawEffects / drawUnderEffects skip THAT sprite for the frame (it appears on
//    the first frame the bitmap exists). Nothing waits.
//  - One sheet at a time, so the main thread never gets a burst of hand-offs.
//  - Types 2 (hit spark of every attack) is made at idle time after the game loads and stays; the other
//    sheets are made for the techs of the coming fight and released when the next fight is known.
import type { ClipArchive, EffectManifest } from "./effect-player.js";

/** What the draw passes read: bitmaps by archive id; undefined while the sheet is not ready. */
export type EffectSheetImages = Record<string, ImageBitmap | undefined>;

/** The part of the effects manifest this module reads: the sheet file of each archive and the archive of each effect type. */
export interface EffectSheetManifest extends EffectManifest {
  archives?: Record<string, ClipArchive & { sheet?: string }>;
}

/** Sprites a draw pass skipped because their sheet was not ready yet (a diagnostic; must stay 0 in normal play). `holds`/`heldMs`: actions that waited at their start for a sheet (ActorAnimator, B048) and how long. */
export const effectSheetStats = { skipped: 0, holds: 0, heldMs: 0 };

/** The effect type every attack spawns at its impact (the hit spark, tech-effects-decode.md). */
export const HIT_SPARK_TYPE = 2;

/** The decode call, injectable so a test can count and order the jobs. */
export type MakeBitmap = (file: Blob) => Promise<ImageBitmap>;
/** The file call, injectable for the same reason. */
export type LoadSheetFile = (url: string) => Promise<Blob>;

/**
 * The sheet file's bytes. The bitmap is made from these bytes (createImageBitmap(blob) decodes on a
 * worker). createImageBitmap(<img>) is NOT used: measured, it blocks the main thread for the whole
 * decode of a sheet (arch00: 166 ms at 4x CPU slowdown). The native sheet is read on purpose: the clip
 * rects are in native px.
 */
async function fetchSheetFile(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`failed to load ${url}`);
  return res.blob();
}

export class EffectSheets {
  private readonly bitmaps = new Map<string, ImageBitmap>();
  private readonly failed = new Set<string>();
  private readonly queue: string[] = [];
  private running: string | null = null;
  private keep = new Set<string>();   // set by warm(); a sheet a draw asked for stays until the next warm()
  /** archive id -> bitmap, a getter per archive: reading it starts the job when nothing has. */
  readonly images: EffectSheetImages = {};

  private readonly manifest: EffectSheetManifest;
  private readonly base: string;
  private readonly loadFile: LoadSheetFile;
  private readonly makeBitmap: MakeBitmap;

  constructor(
    manifest: EffectSheetManifest,
    base: string,
    loadFile: LoadSheetFile = fetchSheetFile,
    makeBitmap: MakeBitmap = (file) => createImageBitmap(file),
  ) {
    this.manifest = manifest; this.base = base; this.loadFile = loadFile; this.makeBitmap = makeBitmap;
    for (const arch of Object.keys(manifest.archives ?? {})) {
      Object.defineProperty(this.images, arch, { enumerable: true, get: () => this.bitmapFor(arch) });
    }
  }

  /** The bitmap when it is ready; otherwise queue the job (at the front) and answer undefined. */
  bitmapFor(arch: string): ImageBitmap | undefined {
    const ready = this.bitmaps.get(arch);
    if (ready) return ready;
    this.request(arch, true);
    return undefined;
  }

  isReady(arch: string): boolean { return this.bitmaps.has(arch); }

  /**
   * The archives among these that are not drawable yet (not made, and not a sheet that failed or does not
   * exist, which would never come). Each one is started at the front of the queue, so asking is also the
   * request. An empty answer = every sheet is ready.
   */
  pending(archs: Iterable<string>): string[] {
    const out: string[] = [];
    for (const arch of archs) {
      if (this.bitmaps.has(arch) || this.failed.has(arch) || !this.manifest.archives?.[arch]?.sheet) continue;
      this.request(arch, true);
      out.push(arch);
    }
    return out;
  }

  /** The archive each of these effect types draws from (types the manifest does not know are left out). */
  archivesForTypes(types: Iterable<number>): string[] {
    const out = new Set<string>();
    for (const t of types) {
      const entry = this.manifest.types?.[String(t)];
      if (entry) out.add(String(entry.arch));
    }
    return [...out];
  }

  /** The archives that stay resident: the hit spark of every attack. */
  universalArchives(): string[] { return this.archivesForTypes([HIT_SPARK_TYPE]); }

  /**
   * Make these sheets ready, queued behind anything already waiting. Every other sheet except the
   * hit spark is released (its bitmap closed), so memory follows the fight in front of the player.
   */
  warm(archs: Iterable<string>): void {
    this.keep = new Set([...this.universalArchives(), ...archs]);
    for (const [arch, bmp] of this.bitmaps) {
      if (!this.keep.has(arch)) { bmp.close(); this.bitmaps.delete(arch); }
    }
    for (let i = this.queue.length - 1; i >= 0; i--) if (!this.keep.has(this.queue[i]!)) this.queue.splice(i, 1);
    for (const arch of this.keep) this.request(arch, false);
  }

  /** Bytes the resident bitmaps hold decoded (RGBA, 4 bytes a texel). */
  residentBytes(): number {
    let n = 0;
    for (const b of this.bitmaps.values()) n += b.width * b.height * 4;
    return n;
  }

  private request(arch: string, front: boolean): void {
    if (this.bitmaps.has(arch) || this.failed.has(arch) || !this.manifest.archives?.[arch]?.sheet) return;
    const at = this.queue.indexOf(arch);
    if (at >= 0) {
      if (front && at > 0) { this.queue.splice(at, 1); this.queue.unshift(arch); }
      return;
    }
    if (this.running === arch) return;
    if (front) this.queue.unshift(arch); else this.queue.push(arch);
    this.pump();
  }

  private pump(): void {
    if (this.running !== null) return;
    const arch = this.queue.shift();
    if (arch === undefined) return;
    this.running = arch;
    const sheet = this.manifest.archives?.[arch]?.sheet;
    void this.loadFile(`${this.base}/${sheet}`)
      .then((file) => this.makeBitmap(file))
      .then((bmp) => {
        this.bitmaps.set(arch, bmp);
      })
      .catch(() => { this.failed.add(arch); })   // a missing optional sheet stays missing, like before
      .finally(() => { this.running = null; this.pump(); });
  }
}

/** What loadEffectAssets hands out: the manifest, the bitmaps the draw passes read and the loader behind them. */
export interface EffectAssets {
  manifest: EffectSheetManifest;
  images: EffectSheetImages;
  sheets: EffectSheets;
}

const shared = new Map<string, Promise<EffectAssets>>();
let loadedAssets: EffectAssets | null = null;

/** The effect assets once loadEffectAssets has finished, else null (for code that cannot wait: the animator's per-tick check). */
export function effectSheetsNow(): EffectSheets | null { return loadedAssets?.sheets ?? null; }

/** The manifest and the sheet loader, made once per base path. No sheet is fetched until it is asked for. */
export function loadEffectAssets(base = "assets/battle/effects"): Promise<EffectAssets> {
  let p = shared.get(base);
  if (!p) {
    p = (async () => {
      const manifest = await (await fetch(`${base}/manifest.json`)).json() as EffectSheetManifest;
      const sheets = new EffectSheets(manifest, base);
      loadedAssets = { manifest, images: sheets.images, sheets };
      return loadedAssets;
    })();
    p.catch(() => shared.delete(base));
    shared.set(base, p);
  }
  return p;
}

/** After the game has loaded and the browser has nothing to do: make the hit spark sheet and keep it. */
export function warmEffectSheetsWhenIdle(base = "assets/battle/effects"): void {
  const run = () => { void loadEffectAssets(base).then((a) => a.sheets.warm([])).catch(() => {}); };
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 4000 });
  else setTimeout(run, 2000);
}
