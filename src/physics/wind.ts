import { WIND } from '../config';
import { DEG, TAU, noise1, rng, smoothstep, type Rng } from '../core/math';
import type { GustSettings, WindSettings } from '../levels/types';

/** Gust patches are longer along the wind: along-wind distance is scaled by this. */
const GUST_STRETCH = 0.72;

export interface Gust {
  x: number;
  y: number;
  r: number;
  strength: number;
  shift: number;
  age: number;
  life: number;
  seed: number;
}

export interface WindSample {
  /** Direction wind blows FROM (rad, compass). */
  from: number;
  speed: number;
  /** 0..1 how much of a gust we're in. */
  gust: number;
}

/** Wind field: base wind with slow oscillating shifts plus drifting gust patches. */
export class WindField {
  baseFrom: number;
  baseSpeed: number;
  shiftAmp: number;
  shiftPeriod: number;
  gustCfg: GustSettings | null;
  gusts: Gust[] = [];
  time = 0;
  private spawnTimer = 0;
  private rnd: Rng;
  private seed: number;
  /** Current base wind from (incl. shift). */
  from = 0;
  /** Strength multiplier for weather (storm can scale). */
  gustScale = 1;

  constructor(s: WindSettings, seed: number) {
    this.baseFrom = s.from * DEG;
    this.baseSpeed = s.speed;
    this.shiftAmp = (s.shiftAmp ?? 0) * DEG;
    this.shiftPeriod = s.shiftPeriod ?? 40;
    // Gusts are opt-in per level: undefined/false = steady breeze.
    this.gustCfg = s.gusts ? { ...WIND.gust, ...s.gusts } : null;
    this.seed = seed;
    this.rnd = rng(seed);
    this.from = this.baseFrom;
    this.spawnTimer = this.gustCfg ? this.gustCfg.interval * 0.3 : 0;
  }

  /** Direction the wind travels TOWARD as unit vector. */
  get towardX() { return -Math.sin(this.from); }
  get towardY() { return Math.cos(this.from); }

  /** Prewarm so gusts are already on the water at the start. */
  prewarm(fx: number, fy: number, seconds = 12) {
    for (let t = 0; t < seconds; t += 0.25) this.update(0.25, fx, fy);
    this.time = 0;
  }

  update(dt: number, fx: number, fy: number) {
    this.time += dt;
    const p = this.shiftPeriod;
    this.from =
      this.baseFrom +
      this.shiftAmp * (0.65 * Math.sin((TAU * this.time) / p) + 0.35 * noise1((this.time / p) * 1.7, this.seed));

    const g = this.gustCfg;
    if (!g) return;
    const tx = this.towardX, ty = this.towardY;
    const travel = g.travel * this.baseSpeed;
    for (const gu of this.gusts) {
      gu.age += dt;
      gu.x += tx * travel * dt;
      gu.y += ty * travel * dt;
    }
    this.gusts = this.gusts.filter((gu) => gu.age < gu.life);

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0 && this.gusts.length < g.maxActive) {
      this.spawnTimer = g.interval * this.rnd.range(0.6, 1.4);
      // Spawn upwind of the focus so the player sees it coming.
      const up = this.rnd.range(200, 750);
      const side = this.rnd.range(-650, 650);
      const px = -ty, py = tx;
      this.gusts.push({
        x: fx - tx * up + px * side,
        y: fy - ty * up + py * side,
        r: this.rnd.range(g.radius[0], g.radius[1]),
        strength: g.strength * this.gustScale * this.rnd.range(0.7, 1.15),
        shift: this.rnd.range(-g.shift, g.shift) * DEG,
        age: 0,
        life: this.rnd.range(g.life[0], g.life[1]),
        seed: this.rnd.next() * 100,
      });
    }
  }

  /** 0..1 envelope of a gust over its life. */
  static envelope(g: Gust) {
    const u = g.age / g.life;
    return smoothstep(0, 0.25, u) * (1 - smoothstep(0.7, 1, u));
  }

  sample(x: number, y: number): WindSample {
    let speed = this.baseSpeed;
    let from = this.from;
    let gust = 0;
    const tx = this.towardX, ty = this.towardY;
    for (const g of this.gusts) {
      const dx = x - g.x, dy = y - g.y;
      // same stretched-downwind shape as the water shader draws
      const al = (dx * tx + dy * ty) * GUST_STRETCH, ac = -dx * ty + dy * tx;
      const d2 = al * al + ac * ac;
      if (d2 > g.r * g.r) continue;
      const d = Math.sqrt(d2) / g.r;
      const f = (1 - smoothstep(0.3, 1, d)) * WindField.envelope(g);
      speed += g.strength * f;
      from += g.shift * f;
      gust = Math.max(gust, f * Math.min(1, g.strength / 0.4));
    }
    return { from, speed, gust };
  }
}
