import { Texture } from 'pixi.js';
import type { LandPoly } from '../physics/environment';

export const SDF_MAX = 400;
const CELL = 8;

/**
 * Signed distance field of the land (world units, + = water), baked once per level
 * into a small texture. The water shader uses it for depth colour and shore foam;
 * decoration placement uses it on the CPU.
 */
export class LandSDF {
  rect: [number, number, number, number];
  w: number;
  h: number;
  data: Float32Array;
  texture: Texture;

  constructor(land: LandPoly[], bounds: [number, number, number, number]) {
    const margin = 900;
    const x0 = bounds[0] - margin, y0 = bounds[1] - margin;
    const w = Math.ceil((bounds[2] + margin * 2) / CELL);
    const h = Math.ceil((bounds[3] + margin * 2) / CELL);
    this.w = w;
    this.h = h;
    this.rect = [x0, y0, w * CELL, h * CELL];

    // Rasterise land mask
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    for (const L of land) {
      ctx.beginPath();
      for (let i = 0; i < L.pts.length; i += 2) {
        const px = (L.pts[i] - x0) / CELL, py = (L.pts[i + 1] - y0) / CELL;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    }
    const img = ctx.getImageData(0, 0, w, h).data;
    const N = w * h;
    const inside = new Uint8Array(N);
    for (let i = 0; i < N; i++) inside[i] = img[i * 4] > 127 ? 1 : 0;

    const dOut = chamfer(inside, w, h, 0); // distance for water pixels to nearest land
    const dIn = chamfer(inside, w, h, 1); // distance for land pixels to nearest water
    this.data = new Float32Array(N);
    const out = ctx.createImageData(w, h);
    for (let i = 0; i < N; i++) {
      const sd = (inside[i] ? -(dIn[i] - 0.5) : dOut[i] - 0.5) * CELL;
      this.data[i] = sd;
      const v = Math.round(Math.max(0, Math.min(1, 0.5 + sd / (2 * SDF_MAX))) * 255);
      out.data[i * 4] = v;
      out.data[i * 4 + 1] = v;
      out.data[i * 4 + 2] = v;
      out.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
    this.texture = Texture.from(c);
    this.texture.source.style.addressMode = 'clamp-to-edge';
    this.texture.source.style.scaleMode = 'linear';
  }

  /** Signed distance (world units) at a world point, bilinear. */
  at(x: number, y: number): number {
    const fx = (x - this.rect[0]) / CELL - 0.5, fy = (y - this.rect[1]) / CELL - 0.5;
    const ix = Math.max(0, Math.min(this.w - 2, Math.floor(fx)));
    const iy = Math.max(0, Math.min(this.h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - ix)), ty = Math.max(0, Math.min(1, fy - iy));
    const d = this.data, w = this.w;
    const a = d[iy * w + ix], b = d[iy * w + ix + 1], c = d[(iy + 1) * w + ix], e = d[(iy + 1) * w + ix + 1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + e) * tx * ty;
  }

  destroy() {
    this.texture.destroy(true);
  }
}

/** 3-4 chamfer distance transform: distance (in cells) from pixels != target to nearest pixel == target... */
function chamfer(mask: Uint8Array, w: number, h: number, region: number): Float32Array {
  // distance for pixels in `region` to the nearest pixel NOT in region
  const INF = 1e9;
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = mask[i] === region ? INF : 0;
  const A = 1, B = Math.SQRT2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x > 0) v = Math.min(v, d[i - 1] + A);
      if (y > 0) {
        v = Math.min(v, d[i - w] + A);
        if (x > 0) v = Math.min(v, d[i - w - 1] + B);
        if (x < w - 1) v = Math.min(v, d[i - w + 1] + B);
      }
      d[i] = v;
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (v === 0) continue;
      if (x < w - 1) v = Math.min(v, d[i + 1] + A);
      if (y < h - 1) {
        v = Math.min(v, d[i + w] + A);
        if (x < w - 1) v = Math.min(v, d[i + w + 1] + B);
        if (x > 0) v = Math.min(v, d[i + w - 1] + B);
      }
      d[i] = v;
    }
  }
  return d;
}
