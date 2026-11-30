// The part of three.js that web/fusion-lab-view.ts uses, as types. The vendored three.js in web/lib3d is plain JS: TypeScript infers its
// classes from the source and gets many of them wrong (positions, intersections, the canvas). The view takes `THREE` through
// this description once, so everything after it is checked. Type-only: nothing here is emitted.

export interface ViewVec3 {
  x: number; y: number; z: number;
  set(x: number, y: number, z: number): ViewVec3;
  copy(v: ViewVec3): ViewVec3;
  setScalar(n: number): ViewVec3;
}
export interface ViewVec2 { x: number; y: number; }

export interface ViewColor { setHex(hex: number): unknown; }

/** A material the view paints: colour and opacity (a plain material has both). */
export interface ViewPaint {
  color: ViewColor;
  opacity: number;
  depthWrite: boolean;
  polygonOffset: boolean;
  polygonOffsetFactor: number;
  polygonOffsetUnits: number;
  dispose(): void;
}

export interface ViewGeometry {
  dispose(): void;
  setAttribute(name: string, attribute: object): unknown;
  setIndex(indices: number[]): unknown;
  computeVertexNormals(): void;
}

export interface ViewObject {
  position: ViewVec3;
  scale: ViewVec3;
  renderOrder: number;
  userData: Record<string, unknown>;
  children: ViewObject[];
  add(...objects: ViewObject[]): unknown;
  remove(object: ViewObject): unknown;
  traverse(visit: (object: ViewObject) => void): void;
}

/** A mesh or a set of lines. */
export interface ViewDrawn extends ViewObject {
  geometry: ViewGeometry;
  material: ViewPaint;
}

export interface ViewCamera extends ViewObject {
  fov: number; aspect: number; near: number; far: number;
  updateProjectionMatrix(): void;
}

export type ViewScene = ViewObject;

export interface ViewRenderer {
  domElement: HTMLCanvasElement;
  setPixelRatio(ratio: number): void;
  setClearColor(hex: number, alpha: number): void;
  setSize(width: number, height: number, updateStyle: boolean): void;
  render(scene: ViewScene, camera: ViewCamera): void;
  getContext(): WebGLRenderingContext | WebGL2RenderingContext;
  dispose(): void;
}

export interface ViewBox {
  setFromPoints(points: ViewVec3[]): ViewBox;
  getCenter(into: ViewVec3): ViewVec3;
  getSize(into: ViewVec3): ViewVec3;
}

export interface ViewHit { object: ViewObject; distance: number; }
export interface ViewRaycaster {
  setFromCamera(coords: ViewVec2, camera: ViewCamera): void;
  intersectObjects(objects: ViewObject[], recursive: boolean): ViewHit[];
}

export interface ViewControls {
  target: ViewVec3;
  update(): void;
  dispose(): void;
  addEventListener(type: "change", listener: () => void): void;
}

/** The constructors the view calls. */
export interface ViewThree {
  Scene: new () => ViewScene;
  PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => ViewCamera;
  WebGLRenderer: new (options: { antialias: boolean; powerPreference: string }) => ViewRenderer;
  AmbientLight: new (color: number, intensity: number) => ViewObject;
  DirectionalLight: new (color: number, intensity: number) => ViewObject;
  Group: new () => ViewObject;
  Mesh: new (geometry: ViewGeometry, material: ViewPaint) => ViewDrawn;
  LineSegments: new (geometry: ViewGeometry, material: ViewPaint) => ViewDrawn;
  BufferGeometry: new () => ViewGeometry;
  BufferAttribute: new (array: Float32Array, itemSize: number) => object;
  Float32BufferAttribute: new (array: number[], itemSize: number) => object;
  SphereGeometry: new (radius: number, widthSegments: number, heightSegments: number) => ViewGeometry;
  MeshLambertMaterial: new (options: { color: number; side: number; transparent: boolean }) => ViewPaint;
  MeshBasicMaterial: new (options: { color: number; depthTest: boolean; transparent: boolean }) => ViewPaint;
  LineBasicMaterial: new (options: { color: number; depthTest: boolean; transparent: boolean; opacity: number }) => ViewPaint;
  Vector3: new (x: number, y: number, z: number) => ViewVec3;
  Vector2: new (x: number, y: number) => ViewVec2;
  Box3: new () => ViewBox;
  Raycaster: new () => ViewRaycaster;
  DoubleSide: number;
}
