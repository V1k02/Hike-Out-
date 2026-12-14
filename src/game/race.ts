import { BOATS, CAPSIZE, PHYSICS, RACE, type BoatId } from '../config';
import { DEG, vecHeading } from '../core/math';
import type { LevelData } from '../levels/types';
import { BoatSim, emptyInput, type BoatEvent, type BoatInput } from '../physics/boat';
import { Environment } from '../physics/environment';
import { AIController } from './ai';
import { CourseTracker, buildCourse, type Course, type CourseEvent } from './course';

export interface Entrant {
  id: number;
  name: string;
  boat: BoatSim;
  tracker: CourseTracker;
  ai: AIController | null;
  isPlayer: boolean;
  sailColor: number;
  place: number;
  prevX: number;
  prevY: number;
  hitAt: number;
}

export type RaceEvent =
  | { kind: 'course'; who: Entrant; ev: CourseEvent }
  | { kind: 'boat'; who: Entrant; ev: BoatEvent }
  | { kind: 'go' }
  | { kind: 'tick'; n: number };

export type RacePhase = 'countdown' | 'racing' | 'done';

const RIVAL_NAMES = ['Gull', 'Puffin', 'Tern', 'Petrel', 'Skua'];
const RIVAL_COLORS = [0xff8a5c, 0x7ec8e3, 0xf6c85f, 0xb39ddb, 0x9fd8a4];

/** Headless race simulation: environment, boats, course tracking, collisions. */
export class Race {
  level: LevelData;
  env: Environment;
  course: Course;
  entrants: Entrant[] = [];
  player: Entrant | null = null;
  phase: RacePhase = 'countdown';
  countdown: number = RACE.countdown;
  time = 0;
  events: RaceEvent[] = [];
  /** Hold the countdown (intro card showing). */
  hold = false;
  private lastTick = 4;

  constructor(level: LevelData, playerBoat: BoatId | null, opts: { aiPlayer?: boolean; countdown?: boolean } = {}) {
    this.level = level;
    this.env = new Environment(level);
    this.course = buildCourse(level);
    const rivals = level.rivals ?? 0;
    const L = this.course.start;
    // Rivals line up along the start line behind it
    const pb = level.boat;
    if (playerBoat) {
      this.player = this.addEntrant('You', playerBoat, pb.x, pb.y, pb.heading * DEG, opts.aiPlayer ? 1 : null, true, BOATS[playerBoat].colors.sail);
    }
    if (rivals > 0) {
      const dx = L.bx - L.ax, dy = L.by - L.ay;
      const len = Math.hypot(dx, dy);
      const ux = dx / len, uy = dy / len;
      // back off from line toward the player's start side
      const nx = pb.x - L.cx, ny = pb.y - L.cy;
      const off = (nx * -uy + ny * ux) >= 0 ? 1 : -1;
      const back = Math.abs(nx * -uy + ny * ux);
      for (let i = 0; i < rivals; i++) {
        const t = (i + 1) / (rivals + 1);
        const along = (t - 0.5) * len * 0.9;
        let x = L.cx + ux * along + -uy * back * off;
        let y = L.cy + uy * along + ux * back * off;
        // don't stack on the player
        if (Math.hypot(x - pb.x, y - pb.y) < 50) { x += ux * 60; y += uy * 60; }
        const type = playerBoat ?? 'optimist';
        const skill = 0.82 + 0.16 * (i / Math.max(1, rivals - 1));
        this.addEntrant(RIVAL_NAMES[i % 5], type, x, y, pb.heading * DEG, skill, false, RIVAL_COLORS[i % 5]);
      }
    }
    for (const e of this.entrants) e.boat.place(e.boat.x, e.boat.y, e.boat.heading, this.env);
    const f = this.focus();
    this.env.wind.prewarm(f.x, f.y);
    if (opts.countdown === false) { this.phase = 'racing'; this.countdown = 0; }
    for (const e of this.entrants) e.boat.frozen = this.phase === 'countdown';
  }

  private addEntrant(name: string, type: BoatId, x: number, y: number, h: number, skill: number | null, isPlayer: boolean, sail: number) {
    const boat = new BoatSim(BOATS[type], x, y, h);
    const tracker = new CourseTracker(this.course);
    const e: Entrant = {
      id: this.entrants.length, name, boat, tracker, isPlayer, sailColor: sail, place: 0,
      ai: skill !== null ? new AIController(boat, tracker, skill, this.level.seed * 31 + this.entrants.length * 7) : null,
      prevX: x, prevY: y, hitAt: -10,
    };
    this.entrants.push(e);
    return e;
  }

  focus() {
    if (this.player) return { x: this.player.boat.x, y: this.player.boat.y };
    const e = this.entrants[0];
    return e ? { x: e.boat.x, y: e.boat.y } : { x: this.course.start.cx, y: this.course.start.cy };
  }

  /** Advance the race by dt (substeps internally). */
  update(dt: number, playerInput: BoatInput = emptyInput()) {
    const n = Math.max(1, Math.ceil(dt / PHYSICS.step - 0.01));
    const h = dt / n;
    for (let i = 0; i < n; i++) this.step(h, playerInput);
  }

  private step(dt: number, playerInput: BoatInput) {
    const f = this.focus();
    this.env.update(dt, f.x, f.y);

    if (this.phase === 'countdown') {
      if (!this.hold) this.countdown -= dt;
      const tick = Math.ceil(this.countdown);
      if (!this.hold && tick < this.lastTick && tick > 0) { this.lastTick = tick; this.events.push({ kind: 'tick', n: tick }); }
      if (this.countdown <= 0) {
        this.phase = 'racing';
        for (const e of this.entrants) e.boat.frozen = false;
        this.events.push({ kind: 'go' });
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
    }

    for (const e of this.entrants) {
      const b = e.boat;
      const input = e.ai ? e.ai.update(dt, this.env) : playerInput;
      e.prevX = b.x; e.prevY = b.y;
      if (e.tracker.finished && !e.isPlayer) {
        // finished rivals drift to a stop
        input.sheetAbs = 1;
        input.hike = false;
      }
      b.update(dt, this.env, input);
      this.collide(e);
      if (this.phase !== 'countdown') {
        for (const ev of e.tracker.update(e.prevX, e.prevY, b.x, b.y, this.time + e.tracker.penalty)) {
          this.events.push({ kind: 'course', who: e, ev });
        }
      }
      for (const ev of b.events) {
        if (ev.type === 'capsize') { e.tracker.capsizes++; e.tracker.penalty += CAPSIZE.timePenalty; }
        this.events.push({ kind: 'boat', who: e, ev });
      }
      b.events.length = 0;
    }
    this.updatePlaces();
    if (this.phase === 'racing' && this.player?.tracker.finished) this.phase = 'done';
    if (this.phase === 'racing' && !this.player && this.entrants.every((e) => e.tracker.finished)) this.phase = 'done';
  }

  private collide(e: Entrant) {
    const b = e.boat;
    const r = b.radius;
    // Marks
    const c = this.course;
    for (let i = 0; i < c.marks.length; i++) {
      const m = c.marks[i];
      this.circleHit(e, m.x, m.y, RACE.markRadius, () => {
        e.tracker.markHits++;
        b.events.push({ type: 'hitMark', power: i });
      });
    }
    // Start/finish line ends: committee boat at a, pin buoy at b
    for (const L of c.start === c.finish ? [c.start] : [c.start, c.finish]) {
      this.circleHit(e, L.ax, L.ay, 22, () => b.events.push({ type: 'hitBoat' }));
      this.circleHit(e, L.bx, L.by, 8, () => b.events.push({ type: 'hitMark', power: -1 }));
    }
    // Land
    const hit = this.env.landHit(b.x, b.y, r * 0.8);
    if (hit) {
      b.x += hit.nx * hit.depth;
      b.y += hit.ny * hit.depth;
      const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
      const into = -(fx * hit.nx + fy * hit.ny);
      if (into > 0.1 && b.speed > 20) {
        b.events.push({ type: 'hitLand', power: b.speed / b.cfg.maxSpeed });
        b.speed *= PHYSICS.bounce;
        // deflect heading along the shore
        const tx = -hit.ny, ty = hit.nx;
        const along = fx * tx + fy * ty >= 0 ? 1 : -1;
        const h = vecHeading(tx * along + hit.nx * 0.3, ty * along + hit.ny * 0.3);
        b.heading = h;
      }
    }
    // Other boats
    for (const o of this.entrants) {
      if (o.id <= e.id) continue;
      const dx = o.boat.x - b.x, dy = o.boat.y - b.y;
      const d = Math.hypot(dx, dy);
      const min = r + o.boat.radius;
      if (d < min && d > 0.01) {
        const push = (min - d) / 2;
        const nx = dx / d, ny = dy / d;
        b.x -= nx * push; b.y -= ny * push;
        o.boat.x += nx * push; o.boat.y += ny * push;
        if (b.speed + o.boat.speed > 40) {
          b.speed *= 0.8; o.boat.speed *= 0.8;
          b.events.push({ type: 'hitBoat' });
        }
      }
    }
  }

  private circleHit(e: Entrant, x: number, y: number, rad: number, onHit: () => void) {
    const b = e.boat;
    const dx = b.x - x, dy = b.y - y;
    const d = Math.hypot(dx, dy);
    const min = rad + b.radius * 0.75;
    if (d < min && d > 0.001) {
      const nx = dx / d, ny = dy / d;
      b.x = x + nx * min;
      b.y = y + ny * min;
      if (b.speed > 15 && !b.capsized) {
        if (b.t - e.hitAt > 1.2) {
          e.hitAt = b.t;
          onHit();
        }
        b.speed *= 0.6;
      }
    }
  }

  /** Progress metric for placings. */
  progress(e: Entrant): number {
    const t = e.tracker;
    if (t.finished) return 1e6 - t.finishTime;
    const tgt = t.target();
    const d = Math.hypot(tgt.x - e.boat.x, tgt.y - e.boat.y);
    return (t.started ? 1 : 0) * 1000 + t.next * 10000 - d;
  }

  private updatePlaces() {
    const sorted = [...this.entrants].sort((a, b) => this.progress(b) - this.progress(a));
    sorted.forEach((e, i) => (e.place = i + 1));
  }

  /** Race time incl. penalties for an entrant. */
  timeOf(e: Entrant) {
    return e.tracker.finished ? e.tracker.finishTime : this.time + e.tracker.penalty;
  }
}
