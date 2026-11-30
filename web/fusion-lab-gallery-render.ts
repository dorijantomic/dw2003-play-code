// Fusion Lab: the picture of one part. One shared canvas on the graphics card (WebGL2, never a software renderer) draws the corners the helper sends
// (/api/partgeom) with the Digimon's own sheet, in the same three-quarter view for every part, and gives a PNG data URL. Dev page only.
import { boundsOf, eyeFor, isSoftwareRenderer, VIEW_FOV } from "./fusion-lab-gallery.js";
import type { PartGeom } from "./fusion-lab-gallery.js";

const VERT = `#version 300 es
in vec3 aPos; in vec2 aUv; uniform mat4 uMvp; uniform mat4 uView; out vec2 vUv; out vec3 vView;
void main() { vUv = aUv; vView = (uView * vec4(aPos, 1.0)).xyz; gl_Position = uMvp * vec4(aPos, 1.0); }`;
const FRAG = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vView; uniform sampler2D uSheet; out vec4 outColour;
void main() {
  vec4 t = texture(uSheet, vUv);
  if (t.a < 0.5) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView)));
  if (n.z < 0.0) n = -n;                                   // both sides of a face count
  float lit = 0.55 + 0.45 * max(dot(n, normalize(vec3(-0.4, 0.6, 0.7))), 0.0);
  outColour = vec4(t.rgb * lit, 1.0);
}`;

type Mat = number[];
function mul(a: Mat, b: Mat): Mat {
  const o: Mat = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += (a[k * 4 + r] ?? 0) * (b[c * 4 + k] ?? 0); o[c * 4 + r] = s; }
  return o;
}
function lookAt(eye: readonly number[], at: readonly number[]): Mat {
  const f = [(at[0] ?? 0) - (eye[0] ?? 0), (at[1] ?? 0) - (eye[1] ?? 0), (at[2] ?? 0) - (eye[2] ?? 0)];
  const fl = Math.hypot(f[0] ?? 0, f[1] ?? 0, f[2] ?? 0) || 1; const fx = (f[0] ?? 0) / fl, fy = (f[1] ?? 0) / fl, fz = (f[2] ?? 0) / fl;
  let sx = fy * 0 - fz * 1, sy = fz * 0 - fx * 0, sz = fx * 1 - fy * 0;           // f x up(0,1,0)
  const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
  const ux = sy * fz - sz * fy, uy = sz * fx - sx * fz, uz = sx * fy - sy * fx;
  const e = eye;
  return [sx, ux, -fx, 0, sy, uy, -fy, 0, sz, uz, -fz, 0, -(sx * (e[0] ?? 0) + sy * (e[1] ?? 0) + sz * (e[2] ?? 0)), -(ux * (e[0] ?? 0) + uy * (e[1] ?? 0) + uz * (e[2] ?? 0)), fx * (e[0] ?? 0) + fy * (e[1] ?? 0) + fz * (e[2] ?? 0), 1];
}
function perspective(fovDeg: number, near: number, far: number): Mat {
  const f = 1 / Math.tan((fovDeg * Math.PI) / 360);
  return [f, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, (2 * far * near) / (near - far), 0];
}

export class PartRenderer {
  private readonly canvas = document.createElement("canvas");
  private readonly gl: WebGL2RenderingContext;
  private readonly prog: WebGLProgram;
  private readonly sheets = new Map<string, WebGLTexture>();
  private readonly gpu: string;

  constructor() {
    const gl = this.canvas.getContext("webgl2", { antialias: true, alpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("This browser has no WebGL2: the part pictures cannot be drawn.");
    this.gl = gl;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    this.gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
    console.info("Fusion Lab parts gallery, graphics card: " + this.gpu);
    if (isSoftwareRenderer(this.gpu)) throw new Error("The part pictures need the graphics card, but the browser uses a software renderer (" + this.gpu + ").");
    const make = (type: number, src: string): WebGLShader => {
      const s = gl.createShader(type);
      if (!s) throw new Error("WebGL could not make a shader.");
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Shader error: " + (gl.getShaderInfoLog(s) ?? ""));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, make(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Shader link error: " + (gl.getProgramInfoLog(p) ?? ""));
    this.prog = p;
  }

  gpuName(): string { return this.gpu; }

  /** the model's sheet on the card, kept for the next part of the same Digimon */
  private sheet(model: string, image: HTMLImageElement): WebGLTexture {
    const have = this.sheets.get(model);
    if (have) return have;
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.sheets.size > 24) { const first = this.sheets.keys().next().value; const old = first === undefined ? undefined : this.sheets.get(first); if (first !== undefined) this.sheets.delete(first); if (old) gl.deleteTexture(old); }
    this.sheets.set(model, t);
    return t;
  }

  /** draw one part, size x size pixels, see-through background; null when the part has no faces */
  draw(geom: PartGeom, image: HTMLImageElement, size: number): string | null {
    const gl = this.gl, b = boundsOf(geom.pos);
    if (!b || geom.pos.length < 9) return null;
    this.canvas.width = size; this.canvas.height = size;
    gl.viewport(0, 0, size, size);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    const eye = eyeFor(b);
    const view = lookAt(eye, [b.cx, b.cy, b.cz]);
    const dist = Math.hypot(eye[0] - b.cx, eye[1] - b.cy, eye[2] - b.cz);
    const mvp = mul(perspective(VIEW_FOV, dist / 50, dist * 4), view);
    // model coordinates (fuse: y down, front +z) -> view coordinates (-x, -y, -z)
    const flip: Mat = [-1, 0, 0, 0, 0, -1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1];
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, "uMvp"), false, mul(mvp, flip));
    gl.uniformMatrix4fv(gl.getUniformLocation(this.prog, "uView"), false, mul(view, flip));
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sheet(geom.model, image));
    gl.uniform1i(gl.getUniformLocation(this.prog, "uSheet"), 0);
    const bind = (name: string, data: number[], n: number): WebGLBuffer => {
      const buf = gl.createBuffer(), at = gl.getAttribLocation(this.prog, name);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, 0, 0);
      if (!buf) throw new Error("WebGL could not make a buffer.");
      return buf;
    };
    const bufs = [bind("aPos", geom.pos, 3), bind("aUv", geom.uv, 2)];
    gl.drawArrays(gl.TRIANGLES, 0, Math.floor(geom.pos.length / 3));
    for (const buf of bufs) gl.deleteBuffer(buf);
    return this.canvas.toDataURL("image/png");
  }
}
