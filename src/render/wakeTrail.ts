import { Graphics } from 'pixi.js';
import type { BoatSim } from '../physics/boat';

interface TP { x: number; y: number; px: number; py: number; t: number; s: number; hb: number }

const MAX_AGE = 2.6;
const EVERY = 0.05;

/**
 * Continuous wake: a fading V of ripple lines spreading out behind each boat
 * plus a soft foam ribbon down the middle. Redrawn every frame from a short
 * history of stern positions.
 */
export class WakeTrail {
  g = new Graphics();
  private trails = new Map<BoatSim, { pts: TP[]; acc: number }>();
  private time = 0;

  update(dt: number, boats: BoatSim[]) {
    this.time += dt;
    const now = this.time;
    for (const b of boats) {
      let tr = this.trails.get(b);
      if (!tr) { tr = { pts: [], acc: 0 }; this.trails.set(b, tr); }
      tr.acc -= dt;
      const sp = Math.min(1.3, b.speed / b.cfg.maxSpeed);
      if (tr.acc <= 0) {
        tr.acc = EVERY;
        const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
        tr.pts.push({
          x: b.x - fx * b.cfg.length * 0.46, y: b.y - fy * b.cfg.length * 0.46,
          px: -fy, py: fx, t: now, s: b.capsized ? 0 : sp, hb: b.cfg.beam / 2,
        });
      }
      while (tr.pts.length && now - tr.pts[0].t > MAX_AGE) tr.pts.shift();
    }
    this.draw(now);
  }

  private draw(now: number) {
    const g = this.g;
    g.clear();
    for (const { pts } of this.trails.values()) {
      if (pts.length < 2) continue;
      // centre foam ribbon
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i];
        const age = (now - b.t) / MAX_AGE;
        const s = Math.min(a.s, b.s);
        if (s < 0.05) continue;
        const alpha = (1 - age) ** 2 * 0.22 * Math.min(1, s * 1.8);
        g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5 + age * 16 * s + s * 4, color: 0xffffff, alpha, cap: 'butt' });
      }
      // V ripple lines on both sides
      for (const side of [-1, 1]) {
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i];
          const s = Math.min(a.s, b.s);
          if (s < 0.05) continue;
          const ageA = now - a.t, ageB = now - b.t;
          const spread = 26 + 24 * s;
          const oa = a.hb * 0.7 + ageA * spread, ob = b.hb * 0.7 + ageB * spread;
          const wa = Math.sin(a.t * 9) * 1.5, wb = Math.sin(b.t * 9) * 1.5;
          const age = ageB / MAX_AGE;
          const alpha = (1 - age) ** 1.6 * 0.5 * Math.min(1, s * 2);
          g.moveTo(a.x + a.px * side * (oa + wa), a.y + a.py * side * (oa + wa))
            .lineTo(b.x + b.px * side * (ob + wb), b.y + b.py * side * (ob + wb))
            .stroke({ width: 2.2 + age * 2.5, color: 0xffffff, alpha, cap: 'butt' });
        }
      }
    }
  }

  destroy() {
    this.g.destroy();
  }
}
