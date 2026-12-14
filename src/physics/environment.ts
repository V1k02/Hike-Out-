import { TAU, clamp, pointInPoly, polyClosest, smoothPoly, smoothstep } from '../core/math';
import type { CurrentZone, LandPiece, LevelData } from '../levels/types';
import { WindField } from './wind';

export interface LandPoly {
  pts: number[];
  kind: 'land' | 'rock' | 'marsh';
  minX: number; minY: number; maxX: number; maxY: number;
  trees: number;
}

export const SWELL_LENGTH = 300;
export const SWELL_FREQ = 1.15; // rad/s

export function buildLand(pieces: LandPiece[]): LandPoly[] {
  return pieces.map((p) => {
    const pts = p.smooth === false ? p.pts.slice() : smoothPoly(p.pts, 7);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < pts.length; i += 2) {
      minX = Math.min(minX, pts[i]); maxX = Math.max(maxX, pts[i]);
      minY = Math.min(minY, pts[i + 1]); maxY = Math.max(maxY, pts[i + 1]);
    }
    return { pts, kind: p.kind ?? 'land', minX, minY, maxX, maxY, trees: p.trees ?? 1 };
  });
}

/** Everything about the water a boat sails on: wind, current, swell, land, bounds. */
export class Environment {
  wind: WindField;
  currents: CurrentZone[];
  waves: number;
  land: LandPoly[];
  bounds: [number, number, number, number];
  /** Swell travel direction (fixed, from base wind). */
  swellX: number;
  swellY: number;

  constructor(level: LevelData) {
    this.wind = new WindField(level.wind, level.seed);
    this.currents = level.current ?? [];
    this.waves = level.waves ?? 0;
    this.land = buildLand(level.land);
    this.bounds = level.bounds;
    this.swellX = this.wind.towardX;
    this.swellY = this.wind.towardY;
  }

  get time() { return this.wind.time; }

  currentAt(x: number, y: number): { x: number; y: number } {
    let cx = 0, cy = 0;
    for (const c of this.currents) {
      const ax = c.a[0], ay = c.a[1], bx = c.b[0], by = c.b[1];
      const abx = bx - ax, aby = by - ay;
      const len = Math.hypot(abx, aby) || 1;
      const t = ((x - ax) * abx + (y - ay) * aby) / (len * len);
      const tc = clamp(t, 0, 1);
      const d = Math.hypot(x - (ax + abx * tc), y - (ay + aby * tc));
      const half = c.width / 2;
      let f = 1 - smoothstep(half * 0.55, half, d);
      // fade at the ends
      f *= smoothstep(-0.08, 0.05, t) * (1 - smoothstep(0.95, 1.08, t));
      if (f <= 0) continue;
      cx += (abx / len) * c.speed * f;
      cy += (aby / len) * c.speed * f;
    }
    return { x: cx, y: cy };
  }

  /** Swell phase value at a point, -1..1 (matches the water shader). */
  swellAt(x: number, y: number): number {
    if (this.waves <= 0) return 0;
    const q = x * this.swellX + y * this.swellY;
    return Math.sin((q / SWELL_LENGTH) * TAU - this.time * SWELL_FREQ);
  }

  /** Is this point on land (with margin r)? Returns push-out info. */
  landHit(x: number, y: number, r: number): { nx: number; ny: number; depth: number } | null {
    for (const L of this.land) {
      if (x < L.minX - r || x > L.maxX + r || y < L.minY - r || y > L.maxY + r) continue;
      const inside = pointInPoly(x, y, L.pts);
      const c = polyClosest(x, y, L.pts);
      if (inside || c.d < r) {
        let nx = x - c.x, ny = y - c.y;
        const len = Math.hypot(nx, ny) || 1;
        nx /= len; ny /= len;
        if (inside) { nx = -nx; ny = -ny; }
        const depth = inside ? c.d + r : r - c.d;
        return { nx, ny, depth };
      }
    }
    return null;
  }

  /** Soft course boundary: returns push vector (units/s) when outside bounds. */
  boundaryPush(x: number, y: number): { x: number; y: number; out: number } {
    const [bx, by, bw, bh] = this.bounds;
    const m = 120;
    let px = 0, py = 0;
    if (x < bx + m) px = (bx + m - x);
    if (x > bx + bw - m) px = -(x - (bx + bw - m));
    if (y < by + m) py = (by + m - y);
    if (y > by + bh - m) py = -(y - (by + bh - m));
    const out = Math.hypot(px, py);
    return { x: px * 1.2, y: py * 1.2, out };
  }

  update(dt: number, fx: number, fy: number) {
    this.wind.update(dt, fx, fy);
  }
}
