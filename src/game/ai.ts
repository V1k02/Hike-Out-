import { DEG, clamp, rng, vecHeading, wrapAngle, type Rng } from '../core/math';
import { optimalSheet, type BoatInput, type BoatSim } from '../physics/boat';
import type { Environment } from '../physics/environment';
import type { CourseTracker } from './course';

/**
 * Simple racing AI: heads for the next mark, beats upwind on laylines,
 * gybes downwind at a VMG angle, orbits marks on the correct side,
 * trims to the optimal sheet and hikes/eases in gusts.
 */
export class AIController {
  boat: BoatSim;
  tracker: CourseTracker;
  skill: number;
  private rnd: Rng;
  private tackLock = 0;
  private trimNoise = 0;
  private noiseT = 0;
  private overstand: number;
  /** Debug: current waypoint. */
  wp = { x: 0, y: 0 };
  desired = 0;
  lane: number;
  private slowT = 0;
  private unstickT = 0;
  private unstickHeading = 0;

  constructor(boat: BoatSim, tracker: CourseTracker, skill = 1, seed = 1) {
    this.boat = boat;
    this.tracker = tracker;
    this.skill = skill;
    this.rnd = rng(seed);
    this.overstand = this.rnd.range(0, 4) * (1.4 - skill);
    this.lane = this.rnd.range(0.25, 0.75);
  }

  private waypoint(): { x: number; y: number } {
    const b = this.boat, tr = this.tracker, c = tr.course;
    if (!tr.started) {
      const s = c.start;
      // Aim at a spot on the line, a little on the course side.
      const px = s.ax + (s.bx - s.ax) * this.lane, py = s.ay + (s.by - s.ay) * this.lane;
      let nx = -(s.by - s.ay), ny = s.bx - s.ax;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      // orient normal toward the course side
      const first = c.marks[0] ?? { x: c.finish.cx, y: c.finish.cy };
      if ((first.x - px) * nx + (first.y - py) * ny < 0) { nx = -nx; ny = -ny; }
      return { x: px + nx * 80, y: py + ny * 80 };
    }
    if (tr.next < c.marks.length) {
      const m = c.marks[tr.next];
      const d = Math.hypot(b.x - m.x, b.y - m.y);
      const rot = m.round === 'port' ? -1 : 1;
      const a = tr.relAngle(m, b.x, b.y);
      const R = 36 + b.radius + Math.min(40, d * 0.06);
      let at: number;
      if (rot * a > 0.05) at = a + rot * 1.1; // already past: keep circling
      else at = a + rot * Math.min(Math.abs(a), 1.0) + rot * 0.45;
      const ang = m.rayAng + at;
      return { x: m.x + Math.cos(ang) * R, y: m.y + Math.sin(ang) * R };
    }
    const f = c.finish;
    return { x: f.cx, y: f.cy };
  }

  update(dt: number, env: Environment): BoatInput {
    const b = this.boat;
    this.tackLock -= dt;
    this.noiseT -= dt;
    if (this.noiseT <= 0) {
      this.noiseT = this.rnd.range(1, 3);
      this.trimNoise = this.rnd.range(-1, 1) * (1 - this.skill) * 0.35;
    }
    const wp = this.waypoint();
    this.wp = wp;
    const w = env.wind.sample(b.x, b.y);
    const bearing = vecHeading(wp.x - b.x, wp.y - b.y);
    const rel = wrapAngle(bearing - w.from);
    const close = b.noGo + (7 + this.overstand) * DEG;
    const run = 150 * DEG;
    let desired = bearing;
    const curSide = b.sailingSide; // +1 = starboard tack (wind from right)
    if (Math.abs(rel) < close) {
      // Beat: hold current tack unless it is hopeless or blocked.
      let side = curSide;
      const dist = Math.hypot(wp.x - b.x, wp.y - b.y);
      const blocked = this.blocked(env, wrapAngle(w.from - side * close), 220);
      if (blocked && this.tackLock <= 0) side = -side;
      // very close to target: favour the tack that points closer
      if (dist < 90 && this.tackLock <= 0) side = rel < 0 ? 1 : -1;
      if (side !== curSide) this.tackLock = 4;
      desired = wrapAngle(w.from - side * close);
    } else if (Math.abs(rel) > run) {
      let side = curSide;
      const blocked = this.blocked(env, wrapAngle(w.from - side * run), 220);
      if (blocked && this.tackLock <= 0) { side = -side; this.tackLock = 4; }
      desired = wrapAngle(w.from - side * run);
    } else if (this.blocked(env, bearing, 140)) {
      // reaching into land: bear away/up a bit
      desired = wrapAngle(bearing + 25 * DEG * (rel > 0 ? 1 : -1));
    }
    // Stuck against something? Bear away from it for a moment.
    if (b.speed < 12 && !b.capsized && !b.frozen && b.atwa > b.noGo) this.slowT += dt;
    else this.slowT = Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 2.5 && this.unstickT <= 0) {
      this.unstickT = 2.2;
      this.slowT = 0;
      this.unstickHeading = wrapAngle(w.from + Math.PI + this.rnd.range(-0.6, 0.6));
    }
    if (this.unstickT > 0) { this.unstickT -= dt; desired = this.unstickHeading; }
    this.desired = desired;
    const err = wrapAngle(desired - b.heading);
    // Tacks: turn through the wind, gybes: through the stern — shortest is fine for both.
    const steer = clamp(err * (1.6 + this.skill), -1, 1);

    const atwaDeg = b.atwa / DEG;
    let sheet = optimalSheet(atwaDeg) + this.trimNoise;
    if (b.heel > 0.62) sheet += (b.heel - 0.62) * 1.6;
    const hike = b.heel > 0.32 || (w.gust > 0.3 && b.atwa > b.noGo);
    return { steer, trim: 0, sheetAbs: clamp(sheet, 0, 1), hike };
  }

  private blocked(env: Environment, heading: number, look: number): boolean {
    const b = this.boat;
    const fx = Math.sin(heading), fy = -Math.cos(heading);
    for (const s of [0.5, 1]) {
      const x = b.x + fx * look * s, y = b.y + fy * look * s;
      if (env.landHit(x, y, 20)) return true;
      const [bx, by, bw, bh] = env.bounds;
      if (x < bx + 60 || y < by + 60 || x > bx + bw - 60 || y > by + bh - 60) return true;
    }
    return false;
  }
}
