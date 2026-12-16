import { DEG, clamp, rng, vecHeading, wrapAngle, type Rng } from '../core/math';
import { optimalSheet, type BoatInput, type BoatSim } from '../physics/boat';
import type { Environment } from '../physics/environment';
import type { CourseTracker } from './course';
import { giveWay } from './rules';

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
  /** Seconds to the start signal (0 once racing). */
  countdown = 0;
  /** Penalty turns owed. */
  owed = 0;
  /** The other boats in the race, for right-of-way. */
  others: BoatSim[] = [];
  /** Mark this boat and another are both about to round (for mark-room), set by the race. */
  sharedMark: (o: BoatSim) => { x: number; y: number } | null = () => null;
  private penDir = 0;
  /** Pre-start: loitering behind the line, waiting for the right moment. */
  private holding = false;
  /** Pre-start: running at the line early, so spill wind. */
  private early = false;
  private alongLine = false;
  private behind = 0;
  private spill = false;
  private dirtyT = 0;
  private commitSide = 1;
  private commitT = 0;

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
      this.holding = false;
      this.early = false;
      this.alongLine = false;
      const behind = -((b.x - px) * nx + (b.y - py) * ny);
      this.behind = behind;
      if (behind < 0) return { x: px - nx * 90, y: py - ny * 90 };
      if (this.countdown > 0) {
        // Time needed to reach the line from here, plus a margin weaker sailors overdo.
        const v = b.cfg.maxSpeed * 0.55;
        const need = behind / v + 3 + (1 - this.skill) * 5;
        if (this.countdown > need + 1) this.holding = true;
        // Running in: where would we be at the gun at this speed? If over, spill wind.
        const vn = b.vx * nx + b.vy * ny;
        const atGun = -behind + Math.max(0, vn) * (this.countdown + 0.5);
        this.early = atGun > -10 - (1 - this.skill) * 40;
        // Right on the line with time to spare: bear off along it to kill the approach.
        if (behind < 20 + vn * 0.8 && this.countdown > 1.2 && vn > 10) {
          this.alongLine = true;
          const ax = -ny, ay = nx;
          const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
          const sgn = fx * ax + fy * ay >= 0 ? 1 : -1;
          return { x: b.x + ax * sgn * 200 - nx * 40, y: b.y + ay * sgn * 200 - ny * 40 };
        }
      }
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

  private crowded(r: number) {
    const b = this.boat;
    return this.others.some((o) => !o.capsized && Math.hypot(o.x - b.x, o.y - b.y) < r + o.cfg.length);
  }

  /** Penalty turns are taken in clear water: nobody close by. */
  private roomToTurn() {
    return !this.crowded(90);
  }

  /** Right of way: if we must keep clear of a boat we're about to meet, alter course. */
  private keepClear(desired: number, windFrom: number, noGo: number) {
    const b = this.boat;
    const look = 1.2 + 2 * this.skill;
    for (const o of this.others) {
      if (o.capsized) continue;
      const dx = o.x - b.x, dy = o.y - b.y;
      if (dx * dx + dy * dy > 260 * 260) continue;
      const dvx = o.vx - b.vx, dvy = o.vy - b.vy;
      const vv = dvx * dvx + dvy * dvy;
      const t = vv > 1e-3 ? clamp(-(dx * dvx + dy * dvy) / vv, 0, look) : 0;
      const cx = dx + dvx * t, cy = dy + dvy * t;
      if (Math.hypot(cx, cy) > b.radius + o.radius + 14) continue;
      const gw = giveWay(b, o, windFrom, this.sharedMark(o));
      if (!gw || gw.boat !== b) continue;
      // giving room at a mark, or stuck behind: slow down as well as steering clear
      if (gw.reason === 'markroom' || gw.reason === 'astern') this.spill = true;
      let hd = desired;
      if (gw.reason === 'windward') {
        // head up, away from the leeward boat
        const r = wrapAngle(b.heading - windFrom);
        hd = Math.abs(r) > noGo + 18 * DEG ? wrapAngle(b.heading - Math.sign(r) * 15 * DEG) : b.heading;
      } else {
        // duck behind the other boat's stern
        const ox = Math.sin(o.heading), oy = -Math.cos(o.heading);
        const L = o.cfg.length * 1.6;
        hd = vecHeading(o.x - ox * L - b.x, o.y - oy * L - b.y);
        if (gw.reason === 'astern') hd = wrapAngle(hd + (wrapAngle(hd - b.heading) >= 0 ? 0.25 : -0.25));
      }
      // Never tack to keep clear: stay on this tack, bearing away if need be.
      const side = b.twa >= 0 ? 1 : -1; // heading = windFrom - side*angle
      const ang = -side * wrapAngle(hd - windFrom);
      if (ang < 0) hd = wrapAngle(b.heading - side * 35 * DEG);
      else if (ang < noGo + 4 * DEG) hd = wrapAngle(windFrom - side * (noGo + 4 * DEG));
      return hd;
    }
    return desired;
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
    this.commitT -= dt;
    this.dirtyT = b.shadow > 0.12 ? this.dirtyT + dt : Math.max(0, this.dirtyT - dt * 2);
    const wp = this.waypoint();
    this.wp = wp;
    const w = env.wind.sample(b.x, b.y);
    // Penalty turns: spin on the spot (bear away first) until they're done.
    if (this.owed > 0 && !b.capsized && (this.penDir || this.roomToTurn())) {
      if (!this.penDir) this.penDir = -(Math.sign(b.twa) || 1);
      return { steer: this.penDir, trim: 0, sheetAbs: clamp(optimalSheet(b.atwa / DEG), 0, 1), hike: b.heel > 0.32 };
    }
    this.penDir = 0;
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
      // Don't tack into someone's path.
      if (side !== curSide && !blocked && this.crowded(70 + 40 * this.skill)) side = curSide;
      // Stuck in another boat's dirty air: tack away into clear air.
      if (side === curSide && this.dirtyT > 2 + (1 - this.skill) * 5 && this.tackLock <= 0 && b.speed > b.cfg.maxSpeed * 0.3 && !this.crowded(25)
        && !this.blocked(env, wrapAngle(w.from + side * close), 260)) {
        side = -side;
        this.dirtyT = 0;
        this.commitSide = side;
        this.commitT = 3;
      }
      // finish a tack we decided on, even though we're still on the old tack for a moment
      if (this.commitT > 0) side = this.commitSide;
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
    // Pre-start: too early to go? Sit with the sail flapping, pointing at the line.
    const luff0 = this.early || this.holding || this.alongLine;
    // Close to the line and early: luff head to wind and stop dead.
    if (this.holding && this.behind < 150) desired = wrapAngle(w.from - curSide * (b.noGo - 8 * DEG));
    this.spill = false;
    desired = this.keepClear(desired, w.from, b.noGo);
    this.desired = desired;
    const err = wrapAngle(desired - b.heading);
    // Tacks: turn through the wind, gybes: through the stern — shortest is fine for both.
    const steer = clamp(err * (1.6 + this.skill), -1, 1);

    const atwaDeg = b.atwa / DEG;
    let sheet = optimalSheet(atwaDeg) + this.trimNoise;
    if (b.heel > 0.62) sheet += (b.heel - 0.62) * 1.6;
    if (luff0 || this.spill) sheet = 1;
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
