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
  private landHits: number[] = [];
  private landN = { x: 0, y: 0 };
  private gateFor = -1;
  private env: Environment | null = null;
  /** Every buoy / line end on the course, for collision avoidance. */
  private buoys: { x: number; y: number; r: number }[] = [];
  private gatePick = 0;

  constructor(boat: BoatSim, tracker: CourseTracker, skill = 1, seed = 1) {
    this.boat = boat;
    this.tracker = tracker;
    this.skill = skill;
    this.rnd = rng(seed);
    this.overstand = this.rnd.range(0, 4) * (1.4 - skill);
    this.lane = this.rnd.range(0.25, 0.75);
    const c = tracker.course;
    for (const m of c.marks) {
      this.buoys.push({ x: m.x, y: m.y, r: 11 });
      if (m.gate) this.buoys.push({ x: m.gate.x, y: m.gate.y, r: 11 });
    }
    if (!c.drill) {
      for (const L of c.start === c.finish ? [c.start] : [c.start, c.finish]) {
        this.buoys.push({ x: L.ax, y: L.ay, r: 24 }, { x: L.bx, y: L.by, r: 8 });
      }
    }
  }

  /** A buoy close to our path along `heading` (excluding the one we are rounding). */
  private buoyAhead(heading: number, look: number, skip: { x: number; y: number } | null) {
    const b = this.boat;
    const fx = Math.sin(heading), fy = -Math.cos(heading);
    let best: { side: number; along: number } | null = null;
    for (const o of this.buoys) {
      if (skip && Math.hypot(o.x - skip.x, o.y - skip.y) < 3) continue;
      const dx = o.x - b.x, dy = o.y - b.y;
      const along = dx * fx + dy * fy;
      if (along < 0 || along > look) continue;
      const lat = dx * -fy + dy * fx; // + = buoy to our right
      if (Math.abs(lat) > o.r + b.radius + 10) continue;
      if (!best || along < best.along) best = { side: lat >= 0 ? 1 : -1, along };
    }
    return best;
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
      // Already on the course side without having crossed the line? Go back round first.
      const onCourse = (b.x - px) * nx + (b.y - py) * ny > 0;
      if (onCourse) return { x: px - nx * 90, y: py - ny * 90 };
      return { x: px + nx * 80, y: py + ny * 80 };
    }
    if (tr.next < c.marks.length) {
      const m = c.marks[tr.next];
      if (m.gate) {
        // Pick one gate buoy (the nearer one, chosen once) and round it like a mark.
        const g = m.gate;
        if (this.gateFor !== tr.next) {
          this.gateFor = tr.next;
          this.gatePick = Math.hypot(b.x - m.x, b.y - m.y) <= Math.hypot(b.x - g.x, b.y - g.y) ? 0 : 1;
        }
        const B = this.gatePick === 0 ? { x: m.x, y: m.y } : g;
        const round = m.gateLabels![this.gatePick].endsWith('s') ? 'starboard' : 'port';
        // outside of the turn = beyond the gate line
        let nx = -(g.y - m.y), ny = g.x - m.x;
        const nl = Math.hypot(nx, ny) || 1;
        nx = (nx / nl) * -m.gateSide; ny = (ny / nl) * -m.gateSide;
        return this.orbit(B.x, B.y, round, Math.atan2(ny, nx));
      }
      return this.orbit(m.x, m.y, m.round, m.rayAng);
    }
    // Finish: cross the nearest part of the line, square on.
    const f = c.finish;
    const lx = f.bx - f.ax, ly = f.by - f.ay;
    const ll = lx * lx + ly * ly || 1;
    const t = clamp(((b.x - f.ax) * lx + (b.y - f.ay) * ly) / ll, 0.2, 0.8);
    const px = f.ax + lx * t, py = f.ay + ly * t;
    let nx = -ly, ny = lx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    const side = (b.x - px) * nx + (b.y - py) * ny >= 0 ? 1 : -1;
    return { x: px - nx * side * 60, y: py - ny * side * 60 };
  }

  /** Called by the race when the boat grinds into land. */
  noteLandHit(nx: number, ny: number) {
    this.landHits.push(this.boat.t);
    this.landN = { x: nx, y: ny };
  }

  /** Waypoint that circles a buoy on the given side, crossing its outside ray. */
  private orbit(mx: number, my: number, round: 'port' | 'starboard', rayAng: number) {
    const b = this.boat;
    const d = Math.hypot(b.x - mx, b.y - my);
    const rot = round === 'port' ? -1 : 1;
    const a = wrapAngle(Math.atan2(b.y - my, b.x - mx) - rayAng);
    const cur = this.env ? this.env.currentAt(mx, my) : { x: 0, y: 0 };
    // give the mark more room when a current could sweep us onto it
    const R = 36 + b.radius + Math.min(40, d * 0.06) + Math.hypot(cur.x, cur.y) * 1.2;
    let at: number;
    if (rot * a > 0.05) at = a + rot * 1.1; // already past: keep circling
    else at = a + rot * Math.min(Math.abs(a), 1.0) + rot * 0.45;
    const ang = rayAng + at;
    return { x: mx + Math.cos(ang) * R, y: my + Math.sin(ang) * R };
  }

  update(dt: number, env: Environment): BoatInput {
    const b = this.boat;
    const tr = this.tracker;
    this.env = env;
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
      // Never tack without way on: a slow boat stalls in irons.
      if (side !== curSide && b.speed < b.cfg.maxSpeed * 0.22 && !blocked) side = curSide;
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
    // Don't sail into buoys we're not rounding.
    const cur = tr.started && tr.next < tr.course.marks.length ? tr.course.marks[tr.next] : null;
    const skip = cur ? (cur.gate ? (this.gatePick === 0 ? cur : cur.gate) : cur) : null;
    const threat = this.buoyAhead(desired, 150, skip);
    if (threat) {
      let alt = wrapAngle(desired - threat.side * 0.45);
      // can't head up past it? dip below it instead
      if (Math.abs(wrapAngle(alt - w.from)) < b.noGo + 3 * DEG) alt = wrapAngle(desired + threat.side * 0.6);
      desired = alt;
    }
    // Stuck against something? Bear away from it for a moment.
    if (b.speed < 12 && !b.capsized && !b.frozen && b.atwa > b.noGo) this.slowT += dt;
    else this.slowT = Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 2.5 && this.unstickT <= 0) {
      this.unstickT = 2.2;
      this.slowT = 0;
      this.unstickHeading = wrapAngle(w.from + Math.PI + this.rnd.range(-0.6, 0.6));
    }
    // Grinding along a shore? Head straight out to open water for a bit.
    this.landHits = this.landHits.filter((t) => b.t - t < 4);
    if (this.landHits.length >= 3 && this.unstickT <= 0) {
      this.landHits.length = 0;
      this.unstickT = 2.5;
      let hd = vecHeading(this.landN.x, this.landN.y);
      const rel = wrapAngle(hd - w.from);
      if (Math.abs(rel) < b.noGo + 15 * DEG) hd = wrapAngle(w.from + Math.sign(rel || 1) * (b.noGo + 25 * DEG));
      this.unstickHeading = hd;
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
