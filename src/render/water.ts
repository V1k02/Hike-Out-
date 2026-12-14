import { Geometry, Mesh, Shader, UniformGroup } from 'pixi.js';
import { WindField } from '../physics/wind';
import type { Environment } from '../physics/environment';
import type { Palette } from '../levels/venues';
import type { LandSDF } from './landSdf';
import { SDF_MAX } from './landSdf';
import { MAX_GUSTS, MAX_MARKS, WATER_FRAG, WATER_VERT } from './waterShader';

const rgb = (c: number) => new Float32Array([((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]);

/** Full-screen water quad drawn with the custom GLSL shader. */
export class WaterLayer {
  mesh: Mesh<Geometry, Shader>;
  u: UniformGroup;
  private gusts = new Float32Array(MAX_GUSTS * 4);
  private marks = new Float32Array(MAX_MARKS * 4);
  markPulse: number[] = [];

  constructor(pal: Palette, sdf: LandSDF) {
    const geometry = new Geometry({
      attributes: {
        aPosition: [0, 0, 1, 0, 1, 1, 0, 1],
        aUV: [0, 0, 1, 0, 1, 1, 0, 1],
      },
      indexBuffer: [0, 1, 2, 0, 2, 3],
    });
    this.u = new UniformGroup({
      uRes: { value: new Float32Array([1, 1]), type: 'vec2<f32>' },
      uCam: { value: new Float32Array([0, 0]), type: 'vec2<f32>' },
      uZoom: { value: 1, type: 'f32' },
      uTime: { value: 0, type: 'f32' },
      uWind: { value: new Float32Array([0, 1]), type: 'vec2<f32>' },
      uWindSpeed: { value: 1, type: 'f32' },
      uSwell: { value: new Float32Array([0, 1]), type: 'vec2<f32>' },
      uWaves: { value: 0, type: 'f32' },
      uDeep: { value: rgb(pal.deep), type: 'vec3<f32>' },
      uMid: { value: rgb(pal.mid), type: 'vec3<f32>' },
      uShallow: { value: rgb(pal.shallow), type: 'vec3<f32>' },
      uFoam: { value: rgb(pal.foam), type: 'vec3<f32>' },
      uGlint: { value: rgb(pal.glint), type: 'vec3<f32>' },
      uGust: { value: rgb(pal.gust), type: 'vec3<f32>' },
      uGlintAmt: { value: pal.glintAmt, type: 'f32' },
      uLandRect: { value: new Float32Array(sdf.rect), type: 'vec4<f32>' },
      uMaxD: { value: SDF_MAX, type: 'f32' },
      uGusts: { value: this.gusts, type: 'vec4<f32>', size: MAX_GUSTS },
      uMarks: { value: this.marks, type: 'vec4<f32>', size: MAX_MARKS },
      uMarkCount: { value: 0, type: 'f32' },
      uDetail: { value: 1, type: 'f32' },
    });
    const shader = Shader.from({
      gl: { vertex: WATER_VERT, fragment: WATER_FRAG, name: 'water' },
      resources: {
        waterUniforms: this.u,
        uLand: sdf.texture.source,
      },
    });
    this.mesh = new Mesh({ geometry, shader });
  }

  setMarks(pts: { x: number; y: number; r: number }[]) {
    const n = Math.min(MAX_MARKS, pts.length);
    for (let i = 0; i < n; i++) {
      this.marks[i * 4] = pts[i].x;
      this.marks[i * 4 + 1] = pts[i].y;
      this.marks[i * 4 + 2] = pts[i].r;
      this.marks[i * 4 + 3] = 0;
    }
    this.markPulse = new Array(n).fill(1);
    this.u.uniforms.uMarkCount = n;
  }

  pulseMark(i: number) {
    if (i >= 0 && i < this.markPulse.length) this.markPulse[i] = 0;
  }

  update(dt: number, w: number, h: number, camX: number, camY: number, zoom: number, env: Environment, time: number) {
    this.mesh.scale.set(w, h);
    const U = this.u.uniforms as Record<string, any>;
    U.uRes[0] = w; U.uRes[1] = h;
    U.uCam[0] = camX; U.uCam[1] = camY;
    U.uZoom = zoom;
    U.uTime = time;
    const wind = env.wind;
    U.uWind[0] = wind.towardX; U.uWind[1] = wind.towardY;
    U.uWindSpeed = wind.baseSpeed;
    U.uSwell[0] = env.swellX; U.uSwell[1] = env.swellY;
    U.uWaves = env.waves;
    this.gusts.fill(0);
    const gs = wind.gusts;
    for (let i = 0; i < Math.min(MAX_GUSTS, gs.length); i++) {
      const g = gs[i];
      this.gusts[i * 4] = g.x;
      this.gusts[i * 4 + 1] = g.y;
      this.gusts[i * 4 + 2] = g.r;
      this.gusts[i * 4 + 3] = Math.min(1, (g.strength / 0.55) * WindField.envelope(g));
    }
    for (let i = 0; i < this.markPulse.length; i++) {
      this.markPulse[i] = Math.min(1, this.markPulse[i] + dt * 0.7);
      this.marks[i * 4 + 3] = this.markPulse[i];
    }
    this.u.update();
  }

  destroy() {
    this.mesh.destroy();
  }
}
