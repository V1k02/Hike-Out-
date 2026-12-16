import type { BoatId } from '../config';
import { wrapAngle } from '../core/math';
import type { BoatSim } from '../physics/boat';

/**
 * Ghost of the best run: the player's boat sampled on the race clock
 * (which starts at -15 s, the beginning of the start sequence), stored
 * per level in localStorage and replayed as a translucent boat.
 */
export interface GhostData {
  v: 1;
  boat: BoatId;
  /** Finish time of the run (for display). */
  time: number;
  /** Sample spacing (s) and clock time of the first sample. */
  dt: number;
  t0: number;
  /** Flat samples: x, y, heading·1000, boom·1000, visHeel·1000, hiking·100, flags. */
  d: number[];
}

const STRIDE = 7;
const DT = 0.15;
const key = (id: string) => `hikeout.ghost.v1.${id}`;

export function loadGhost(levelId: string): GhostData | null {
  try {
    const raw = localStorage.getItem(key(levelId));
    if (!raw) return null;
    const g = JSON.parse(raw) as GhostData;
    return g.v === 1 && Array.isArray(g.d) && g.d.length >= STRIDE * 2 ? g : null;
  } catch {
    return null;
  }
}

export function saveGhost(levelId: string, g: GhostData) {
  try {
    localStorage.setItem(key(levelId), JSON.stringify(g));
  } catch {
    /* quota / private mode: no ghost */
  }
}

export class GhostRecorder {
  private d: number[] = [];
  private t0 = NaN;
  private nextT = -Infinity;

  /** Call every frame with the race clock. */
  sample(clock: number, b: BoatSim) {
    if (clock < this.nextT) return;
    if (isNaN(this.t0)) { this.t0 = clock; this.nextT = clock; }
    // keep samples on a fixed grid even if frames are uneven
    while (this.nextT <= clock) {
      this.d.push(
        Math.round(b.x), Math.round(b.y), Math.round(b.heading * 1000), Math.round(b.boom * 1000),
        Math.round(b.visHeel * 1000), Math.round(b.hiking * 100), (b.capsized ? 1 : 0) | (b.boomSide > 0 ? 2 : 0),
      );
      this.nextT += DT;
    }
  }

  finish(boat: BoatId, time: number): GhostData | null {
    if (this.d.length < STRIDE * 2) return null;
    return { v: 1, boat, time, dt: DT, t0: this.t0, d: this.d };
  }
}

/** Drives a puppet BoatSim from ghost samples. */
export class GhostPlayer {
  data: GhostData;
  private n: number;
  done = false;

  constructor(data: GhostData) {
    this.data = data;
    this.n = data.d.length / STRIDE;
  }

  /** Pose the puppet at race clock `clock`; returns false past the end of the run. */
  apply(clock: number, b: BoatSim): boolean {
    const g = this.data, d = g.d;
    const f = (clock - g.t0) / g.dt;
    if (f >= this.n - 1) { this.done = true; return false; }
    const i = Math.max(0, Math.floor(f)), k = Math.min(1, Math.max(0, f - i));
    const a = i * STRIDE, c = Math.min(this.n - 1, i + 1) * STRIDE;
    const lerp = (j: number) => d[a + j] + (d[c + j] - d[a + j]) * k;
    const px = b.x, py = b.y;
    b.x = lerp(0);
    b.y = lerp(1);
    const h0 = d[a + 2] / 1000, h1 = d[c + 2] / 1000;
    b.heading = wrapAngle(h0 + wrapAngle(h1 - h0) * k);
    b.boom = lerp(3) / 1000;
    b.visHeel = lerp(4) / 1000;
    b.hiking = lerp(5) / 100;
    const fl = d[a + 6];
    b.capsized = (fl & 1) === 1;
    b.boomSide = fl & 2 ? 1 : -1;
    const dist = Math.hypot(b.x - px, b.y - py);
    b.speed = b.speed * 0.8 + Math.min(400, dist * 60) * 0.2;
    return true;
  }
}
