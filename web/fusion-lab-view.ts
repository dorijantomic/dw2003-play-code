// Fusion Lab: a 3D view of one Digimon in its rest pose, with each bone drawn on its own so a piece (a set of bones) can be
// lit and bones can be clicked. Dev page only. The data comes from the helper's /api/skeleton (fuse.py's own rest pose), so what
// is shown is exactly what fuse.py works with. Fuse coordinates are y down, left = x < 0, front = +z. The view uses (-x, -y, -z): the
// model stands up, its front looks toward -z where the camera starts, and the left side (x < 0) is on the viewer's left, the same
// as in the Lab's model viewer and the note under the body ("the left side is the one on your left").
import * as THREE_JS from "./lib3d/three.module.js";
import { OrbitControls as OrbitControlsJs } from "./lib3d/addons/OrbitControls.js";
import type { FusionSkeleton } from "./types/fusion-lab.js";
import type { ViewCamera, ViewControls, ViewDrawn, ViewObject, ViewPaint, ViewRaycaster, ViewRenderer, ViewScene, ViewThree, ViewVec3 } from "./types/fusion-lab-view.js";

// the vendored three.js is plain JS (see types/fusion-lab-view.ts): taken through the description of what this file calls
const T = THREE_JS as unknown as ViewThree;
const Orbit = OrbitControlsJs as unknown as new (camera: ViewCamera, dom: HTMLElement) => ViewControls;

/** how a bone is painted: dim = out of the way, plain = ordinary, lit = part of the piece shown, picked = in the selection being marked, saved = marked earlier */
export type BoneLook = "dim" | "plain" | "lit" | "picked" | "saved";

const COLOUR: Record<BoneLook, number> = { dim: 0x3b4252, plain: 0xb9b3a3, lit: 0x62d0c4, picked: 0xf0b04a, saved: 0x7fa8e8 };
const JOINT: Record<BoneLook, number> = { dim: 0x4a5266, plain: 0xece6d6, lit: 0xb4fff6, picked: 0xffd58a, saved: 0xbcd4ff };

export interface BoneViewHandlers {
  /** a click (not a drag) on a bone; shift = shift key held. same = every bone drawn on the very same spot under the pointer (bone is the first one; several when meshes lie exactly on top of each other) */
  onPick: (bone: number, shift: boolean, same: readonly number[]) => void;
  /** the bone under the pointer, or null */
  onHover: (bone: number | null) => void;
}

interface BoneObjects { mesh: ViewDrawn | null; joint: ViewDrawn; }

function boneOf(o: ViewObject): number | null {
  const b = o.userData["bone"];
  return typeof b === "number" ? b : null;
}

export class FusionBoneView {
  private readonly renderer: ViewRenderer;
  private readonly scene: ViewScene = new T.Scene();
  private readonly camera: ViewCamera = new T.PerspectiveCamera(38, 1, 0.01, 100);
  private readonly controls: ViewControls;
  private readonly root: ViewObject = new T.Group();
  private readonly ray: ViewRaycaster = new T.Raycaster();
  private bones: BoneObjects[] = [];
  private looks: BoneLook[] = [];
  private downAt: { x: number; y: number } | null = null;
  private hovered: number | null = null;
  private queued = false;
  private readonly watch: ResizeObserver;
  private readonly host: HTMLElement;
  private readonly handlers: BoneViewHandlers;

  constructor(host: HTMLElement, handlers: BoneViewHandlers) {
    this.host = host; this.handlers = handlers;
    this.renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x0a0d12, 1);
    host.appendChild(this.renderer.domElement);
    const sun = new T.DirectionalLight(0xffffff, 1.3);
    sun.position.set(-1, 1.5, -2);
    this.camera.add(sun);
    this.scene.add(new T.AmbientLight(0xffffff, 0.75), this.camera, this.root);
    this.controls = new Orbit(this.camera, this.renderer.domElement);
    this.controls.addEventListener("change", () => { this.draw(); });
    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", (e: PointerEvent) => { this.downAt = { x: e.clientX, y: e.clientY }; });
    dom.addEventListener("pointerup", (e: PointerEvent) => {
      const d = this.downAt; this.downAt = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) return;
      const same = this.bonesAt(e);
      const b = same[0];
      if (b !== undefined) this.handlers.onPick(b, e.shiftKey, same);
    });
    dom.addEventListener("pointermove", (e: PointerEvent) => {
      if (e.buttons) return;
      const b = this.boneAt(e);
      if (b !== this.hovered) { this.hovered = b; this.handlers.onHover(b); }
    });
    dom.addEventListener("pointerleave", () => { if (this.hovered !== null) { this.hovered = null; this.handlers.onHover(null); } });
    this.watch = new ResizeObserver(() => { this.resize(); });
    this.watch.observe(host);
    this.resize();
  }

  /** The graphics card's name as the browser reports it (the GPU check wants it printed). */
  gpuName(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  }

  private resize(): void {
    const w = Math.max(this.host.clientWidth, 1), h = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
  }

  private draw(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => { this.queued = false; this.renderer.render(this.scene, this.camera); });
  }

  private static point(k: number, x: number, y: number, z: number): ViewVec3 { return new T.Vector3(-x * k, -y * k, -z * k); }

  private clear(): void {
    for (const o of [...this.root.children]) {
      this.root.remove(o);
      o.traverse((c) => {
        const d = c as Partial<ViewDrawn>;
        if (d.geometry) d.geometry.dispose();
        if (d.material) d.material.dispose();
      });
    }
    this.bones = [];
  }

  /** Show a model. Every bone starts "plain". */
  setModel(sk: FusionSkeleton): void {
    this.clear();
    const k = 2 / Math.max(sk.height, 1);
    const all: ViewVec3[] = [];
    for (let b = 0; b < sk.n; b++) {
      const vs = sk.verts[b] ?? [], fs = sk.faces[b] ?? [];
      let mesh: ViewDrawn | null = null;
      if (vs.length >= 9 && fs.length >= 3) {
        const pos = new Float32Array(vs.length);
        for (let i = 0; i + 2 < vs.length; i += 3) {
          const p = FusionBoneView.point(k, vs[i] ?? 0, vs[i + 1] ?? 0, vs[i + 2] ?? 0);
          pos[i] = p.x; pos[i + 1] = p.y; pos[i + 2] = p.z; all.push(p);
        }
        const g = new T.BufferGeometry();
        g.setAttribute("position", new T.BufferAttribute(pos, 3));
        g.setIndex(fs);
        g.computeVertexNormals();
        mesh = new T.Mesh(g, new T.MeshLambertMaterial({ color: COLOUR.plain, side: T.DoubleSide, transparent: true }));
        mesh.userData["bone"] = b;
        this.root.add(mesh);
      }
      const o = sk.origin[b] ?? [0, 0, 0];
      const jp = FusionBoneView.point(k, o[0] ?? 0, o[1] ?? 0, o[2] ?? 0);
      all.push(jp);
      const joint = new T.Mesh(new T.SphereGeometry(0.022, 10, 8), new T.MeshBasicMaterial({ color: JOINT.plain, depthTest: false, transparent: true }));
      joint.position.copy(jp); joint.renderOrder = 10; joint.userData["bone"] = b;
      this.root.add(joint);
      this.bones.push({ mesh, joint });
    }
    const line: number[] = [];
    for (let b = 0; b < sk.n; b++) {
      const p = sk.par[b] ?? -1;
      if (p < 0) continue;
      const a = this.bones[b]?.joint.position, c = this.bones[p]?.joint.position;
      if (a && c) line.push(a.x, a.y, a.z, c.x, c.y, c.z);
    }
    const lg = new T.BufferGeometry();
    lg.setAttribute("position", new T.Float32BufferAttribute(line, 3));
    const sticks = new T.LineSegments(lg, new T.LineBasicMaterial({ color: 0x8e97a8, depthTest: false, transparent: true, opacity: 0.55 }));
    sticks.renderOrder = 9;
    this.root.add(sticks);
    this.looks = new Array<BoneLook>(sk.n).fill("plain");
    this.frame(all);
    this.paint(this.looks);
  }

  /** Put the camera in front (the model's face toward it), far enough to see the whole body. */
  private frame(points: ViewVec3[]): void {
    const box = new T.Box3().setFromPoints(points);
    const c = box.getCenter(new T.Vector3(0, 0, 0)), s = box.getSize(new T.Vector3(0, 0, 0));
    const r = Math.max(s.x, s.y, s.z, 0.5) / 2;
    const dist = r / Math.tan((this.camera.fov * Math.PI) / 360) * 1.25;
    this.camera.position.set(c.x, c.y, c.z - dist);
    this.controls.target.copy(c);
    this.camera.near = dist / 100; this.camera.far = dist * 10; this.camera.updateProjectionMatrix();
    this.controls.update();
    this.draw();
  }

  /** Paint every bone (one look per bone). */
  paint(looks: readonly BoneLook[]): void {
    this.looks = [...looks];
    this.bones.forEach((bo, b) => {
      const look = looks[b] ?? "plain";
      const dim = look === "dim";
      if (bo.mesh) {
        const m: ViewPaint = bo.mesh.material; m.color.setHex(COLOUR[look]); m.opacity = dim ? 0.22 : 1; m.depthWrite = !dim;
        // a marked bone is drawn in front of an unmarked mesh lying exactly on it (two bones can share one mesh): without this they fight over the pixels and the mark can vanish
        const marked = look === "lit" || look === "picked" || look === "saved";
        m.polygonOffset = marked; m.polygonOffsetFactor = marked ? -1 : 0; m.polygonOffsetUnits = marked ? -1 : 0;
      }
      const jm: ViewPaint = bo.joint.material;
      jm.color.setHex(JOINT[look]); jm.opacity = dim ? 0.35 : 1;
      bo.joint.scale.setScalar(look === "lit" || look === "picked" || look === "saved" ? 1.5 : 1);
    });
    this.draw();
  }

  /** `lit` bones are "lit", the others "dim" (the piece shown). */
  showPiece(lit: readonly number[]): void {
    const s = new Set(lit);
    this.paint(this.looks.map((_, b) => (s.has(b) ? "lit" : "dim")));
  }

  /** Selection being marked ("picked") over earlier marks ("saved"); everything else plain. */
  showMarks(picked: readonly number[], saved: readonly number[]): void {
    const p = new Set(picked), s = new Set(saved);
    this.paint(this.looks.map((_, b) => (p.has(b) ? "picked" : s.has(b) ? "saved" : "plain")));
  }

  /** Every bone under the pointer that is as near as the nearest one (joints first, then meshes); [] when none. Meshes lying on each other give several. */
  private bonesAt(e: PointerEvent): number[] {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), this.camera);
    const joints = this.ray.intersectObjects(this.bones.map((o) => o.joint), false);
    const meshes: ViewObject[] = [];
    for (const o of this.bones) if (o.mesh) meshes.push(o.mesh);
    const hits = joints.length ? joints : this.ray.intersectObjects(meshes, false);
    const first = hits[0];
    if (!first) return [];
    const out: number[] = [];
    for (const h of hits) {
      const b = boneOf(h.object);
      if (b !== null && Math.abs(h.distance - first.distance) < 1e-4 && !out.includes(b)) out.push(b);
    }
    return out;
  }

  private boneAt(e: PointerEvent): number | null { return this.bonesAt(e)[0] ?? null; }

  dispose(): void {
    this.watch.disconnect();
    this.clear();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
