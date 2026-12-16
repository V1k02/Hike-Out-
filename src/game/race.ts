import { BOATS, CAPSIZE, PENALTY, PHYSICS, RACE, type BoatId } from '../config';
import { DEG, vecHeading, wrapAngle } from '../core/math';
import type { LevelData } from '../levels/types';
import { BoatSim, emptyInput, optimalSheet, type BoatEvent, type BoatInput } from '../physics/boat';
import { Environment } from '../physics/environment';
import { AIController } from './ai';
import { CourseTracker, buildCourse, type Course, type CourseEvent } from './course';
import { giveWay, type FoulReason } from './rules';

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
  /** Penalty turns still owed for right-of-way fouls. */
  owed: number;
  /** Signed heading change accumulated toward the current penalty turn (rad). */
  turnAccum: number;
  lastHeading: number;
  /** Fouls committed this race. */
  fouls: number;
  /** Boat clock time of the last completed tack (rule 15: a boat that gains right of way must give room). */
  tackedAt: number;
}

export type RaceEvent =
  | { kind: 'course'; who: Entrant; ev: CourseEvent }
  | { kind: 'boat'; who: Entrant; ev: BoatEvent }
  | { kind: 'go' }
  | { kind: 'objective'; n: number; total: number }
  | { kind: 'objectiveTooSoon' }
  | { kind: 'tick'; n: number }
  /** `who` hit `victim` and must take penalty turns. */
  | { kind: 'foul'; who: Entrant; victim: Entrant; reason: FoulReason }
  | { kind: 'penaltyTurn'; who: Entrant; left: number; progress: number }
  | { kind: 'unserved'; who: Entrant; seconds: number };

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
  private lastFoul = new Map<number, number>();
  /** Hold the countdown (intro card showing). */
  hold = false;
  private lastTick = 99;
  /** Drill progress (tacks / gybes done). */
  objectiveDone = 0;
  /** Drill quality: times the player stalled in irons, gybes with the boom fully out. */
  stalls = 0;
  roughGybes = 0;
  private ironsT = 0;
  private lastObjT = -99;

  constructor(level: LevelData, playerBoat: BoatId | null, opts: { aiPlayer?: boolean; countdown?: boolean } = {}) {
    this.level = level;
    this.env = new Environment(level);
    this.course = buildCourse(level);
    const rivals = level.rivals ?? 0;
    const L = this.course.start;
    const dx = L.bx - L.ax, dy = L.by - L.ay;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    // unit normal pointing to the course side of the start line
    let nx = -uy, ny = ux;
    const first = this.course.marks[0] ?? { x: this.course.finish.cx, y: this.course.finish.cy };
    if ((first.x - L.cx) * nx + (first.y - L.cy) * ny < 0) { nx = -nx; ny = -ny; }
    // Everyone starts well behind the line so the start sequence has room.
    const pb = { ...level.boat };
    if (!this.course.drill) {
      const behind = -((pb.x - L.cx) * nx + (pb.y - L.cy) * ny);
      if (behind < RACE.startBack) {
        const p = this.clearSpot(pb.x, pb.y, -nx, -ny, RACE.startBack - behind);
        pb.x = p.x; pb.y = p.y;
      }
    }
    if (playerBoat) {
      this.player = this.addEntrant('You', playerBoat, pb.x, pb.y, pb.heading * DEG, opts.aiPlayer ? 1 : null, true, BOATS[playerBoat].colors.sail);
    }
    if (rivals > 0) {
      const back = Math.max(RACE.startBack, -((pb.x - L.cx) * nx + (pb.y - L.cy) * ny));
      for (let i = 0; i < rivals; i++) {
        const t = (i + 1) / (rivals + 1);
        const along = (t - 0.5) * len * 0.9;
        // two staggered rows so nobody starts overlapped
        const row = back + (i % 2) * 70;
        let x = L.cx + ux * along - nx * row;
        let y = L.cy + uy * along - ny * row;
        // don't stack on the player
        if (Math.hypot(x - pb.x, y - pb.y) < 50) { x += ux * 60; y += uy * 60; }
        const p = this.clearSpot(x, y, nx, ny, 0);
        const type = playerBoat ?? 'optimist';
        const [lo, hi] = level.rivalSkill ?? [0.82, 0.98];
        const skill = lo + (hi - lo) * (i / Math.max(1, rivals - 1));
        const e = this.addEntrant(RIVAL_NAMES[i % 5], type, p.x, p.y, pb.heading * DEG, skill, false, RIVAL_COLORS[i % 5]);
        // weaker sailors are also a touch slower
        e.boat.perf = Math.min(1, 0.6 + 0.5 * skill);
      }
    }
    for (const e of this.entrants) e.boat.place(e.boat.x, e.boat.y, e.boat.heading, this.env);
    for (const e of this.entrants) {
      e.lastHeading = e.boat.heading;
      if (e.ai) {
        e.ai.others = this.entrants.map((o) => o.boat).filter((b) => b !== e.boat);
        // aim for the bit of line in front of you, so boats don't cross each other
        if (!this.course.drill) e.ai.lane = Math.min(0.92, Math.max(0.08, ((e.boat.x - L.ax) * ux + (e.boat.y - L.ay) * uy) / len));
      }
    }
    if (this.course.drill && this.player) {
      // Drills start under way with the sail trimmed, so the first manoeuvre can work.
      const b = this.player.boat;
      b.sheet = optimalSheet(b.atwa / DEG);
      b.speed = b.cfg.maxSpeed * 0.4;
    }
    const f = this.focus();
    this.env.wind.prewarm(f.x, f.y);
    if (opts.countdown === false || this.course.drill) { this.phase = 'racing'; this.countdown = 0; }
  }

  /** Move from (x,y) by dist along (dx,dy), backing off if that lands on land. */
  private clearSpot(x: number, y: number, dx: number, dy: number, dist: number) {
    for (let d = dist; d >= 0; d -= 20) {
      const px = x + dx * d, py = y + dy * d;
      if (!this.env.landHit(px, py, 40)) return { x: px, y: py };
    }
    return { x, y };
  }

  /** Seconds since the start sequence began (negative before GO): the ghost timeline. */
  get clock() {
    return this.time - this.countdown;
  }

  private addEntrant(name: string, type: BoatId, x: number, y: number, h: number, skill: number | null, isPlayer: boolean, sail: number) {
    const boat = new BoatSim(BOATS[type], x, y, h);
    const tracker = new CourseTracker(this.course);
    const e: Entrant = {
      id: this.entrants.length, name, boat, tracker, isPlayer, sailColor: sail, place: 0,
      ai: skill !== null ? new AIController(boat, tracker, skill, this.level.seed * 31 + this.entrants.length * 7) : null,
      prevX: x, prevY: y, hitAt: -10, owed: 0, turnAccum: 0, lastHeading: h, fouls: 0, tackedAt: -10,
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
    // Drills start without a countdown: everything waits while the intro card is up.
    if (this.hold && this.phase === 'racing') return;

    if (this.phase === 'countdown') {
      // The intro card holds everything; after that, boats sail freely until GO.
      if (this.hold) return;
      this.countdown -= dt;
      const tick = Math.ceil(this.countdown);
      if (tick < this.lastTick && tick > 0) {
        this.lastTick = tick;
        if (tick === 10 || tick <= 5) this.events.push({ kind: 'tick', n: tick });
      }
      if (this.countdown <= 0) {
        this.countdown = 0;
        this.phase = 'racing';
        this.events.push({ kind: 'go' });
        for (const e of this.entrants) {
          for (const ev of e.tracker.checkStart(e.boat.x, e.boat.y)) this.events.push({ kind: 'course', who: e, ev });
        }
      }
    } else if (this.phase === 'racing') {
      this.time += dt;
    }

    for (const e of this.entrants) {
      const b = e.boat;
      if (e.ai) { e.ai.countdown = this.phase === 'countdown' ? this.countdown : 0; e.ai.owed = e.owed; }
      const input = e.ai ? e.ai.update(dt, this.env) : playerInput;
      e.prevX = b.x; e.prevY = b.y;
      if (e.tracker.finished && !e.isPlayer) {
        // finished rivals drift to a stop
        input.sheetAbs = 1;
        input.hike = false;
      }
      b.update(dt, this.env, input);
      this.collide(e);
      this.penaltyTurns(e);
      if (this.phase !== 'countdown') {
        for (const ev of e.tracker.update(e.prevX, e.prevY, b.x, b.y, this.time + e.tracker.penalty)) {
          if (ev.type === 'finish' && e.owed > 0) {
            // turns not taken: time penalty instead
            const secs = e.owed * PENALTY.unservedTime;
            e.tracker.penalty += secs;
            e.tracker.finishTime += secs;
            this.events.push({ kind: 'unserved', who: e, seconds: secs });
            e.owed = 0;
          }
          this.events.push({ kind: 'course', who: e, ev });
        }
      }
      for (const ev of b.events) {
        if (ev.type === 'tack') e.tackedAt = b.t;
        if (ev.type === 'capsize') { e.tracker.capsizes++; e.tracker.penalty += CAPSIZE.timePenalty; }
        this.events.push({ kind: 'boat', who: e, ev });
        if (e.isPlayer) this.drillEvent(e, ev);
      }
      b.events.length = 0;
      if (e.isPlayer && this.level.objective && this.phase === 'racing' && !e.tracker.finished) {
        // stuck head-to-wind with no way on
        const stuck = b.atwa < b.noGo && b.speed < b.cfg.maxSpeed * 0.07 && !b.capsized;
        this.ironsT = stuck ? this.ironsT + dt : 0;
        if (this.ironsT > 1.2) { this.stalls++; this.ironsT = -1e9; }
        if (!stuck) this.ironsT = 0;
      }
    }
    this.updatePlaces();
    if (this.phase === 'racing' && this.player?.tracker.finished) this.phase = 'done';
    if (this.phase === 'racing' && !this.player && this.entrants.every((e) => e.tracker.finished)) this.phase = 'done';
  }

  /** Count full turns while penalty turns are owed. */
  private penaltyTurns(e: Entrant) {
    const b = e.boat;
    const d = wrapAngle(b.heading - e.lastHeading);
    e.lastHeading = b.heading;
    if (e.owed <= 0 || b.capsized) { e.turnAccum = 0; return; }
    // net rotation: turning back the other way undoes progress
    e.turnAccum += d;
    const progress = Math.min(1, Math.abs(e.turnAccum) / (Math.PI * 2));
    if (progress >= 1) {
      e.owed--;
      e.turnAccum = 0;
      this.events.push({ kind: 'penaltyTurn', who: e, left: e.owed, progress: 1 });
    }
  }

  /** Turn progress 0..1 of the penalty turn in hand (for the HUD). */
  turnProgress(e: Entrant) {
    return Math.min(1, Math.abs(e.turnAccum) / (Math.PI * 2));
  }

  private drillEvent(e: Entrant, ev: BoatEvent) {
    const o = this.level.objective;
    if (!o || e.tracker.finished || this.phase !== 'racing') return;
    const hit = (o.kind === 'tacks' && ev.type === 'tack') || (o.kind === 'gybes' && ev.type === 'gybe');
    if (ev.type === 'gybe' && (ev.mag ?? 0) > 0.8) this.roughGybes++;
    if (!hit) return;
    // A manoeuvre only counts once you have settled on the previous course.
    if (this.time - this.lastObjT < 2.5) {
      this.lastObjT = this.time;
      this.events.push({ kind: 'objectiveTooSoon' });
      return;
    }
    this.lastObjT = this.time;
    this.objectiveDone++;
    this.events.push({ kind: 'objective', n: this.objectiveDone, total: o.count });
    if (this.objectiveDone >= o.count) {
      e.tracker.complete(this.time + e.tracker.penalty);
      this.events.push({ kind: 'course', who: e, ev: { type: 'finish' } });
    }
  }

  private collide(e: Entrant) {
    const b = e.boat;
    const r = b.radius;
    // Marks
    const c = this.course;
    for (let i = 0; i < c.marks.length; i++) {
      const m = c.marks[i];
      const onHit = () => {
        e.tracker.markHits++;
        b.events.push({ type: 'hitMark', power: i });
      };
      this.circleHit(e, m.x, m.y, RACE.markRadius, onHit);
      if (m.gate) this.circleHit(e, m.gate.x, m.gate.y, RACE.markRadius, onHit);
    }
    // Start/finish line ends: committee boat at a, pin buoy at b
    if (!c.drill) for (const L of c.start === c.finish ? [c.start] : [c.start, c.finish]) {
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
      if (into > 0.1 && b.speed > 20) e.ai?.noteLandHit(hit.nx, hit.ny);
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
        // Only a real bump (closing on each other) costs speed, and at most once a second.
        const closing = (o.boat.vx - b.vx) * nx + (o.boat.vy - b.vy) * ny;
        if (closing < -PENALTY.minClosing && b.t - e.hitAt > 1 && o.boat.t - o.hitAt > 1) {
          e.hitAt = b.t; o.hitAt = o.boat.t;
          b.speed *= 0.85; o.boat.speed *= 0.85;
          b.events.push({ type: 'hitBoat' });
          // Right of way: the boat that had to keep clear takes penalty turns.
          let gw = giveWay(b, o.boat, this.env.wind.sample(b.x, b.y).from);
          // Tacked right in front of the other boat? Then the fault is yours (rules 13 & 15).
          if (gw) {
            const row = gw.boat === b ? o : e;
            if (row.boat.t - row.tackedAt < 1.5 && gw.reason !== 'tacking') gw = { boat: row.boat, reason: 'tacking' };
          }
          // one incident per pair: ongoing contact doesn't keep adding penalties
          const key = Math.min(e.id, o.id) * 64 + Math.max(e.id, o.id);
          const fresh = this.time + (RACE.countdown - this.countdown) - (this.lastFoul.get(key) ?? -99) > 6;
          if (gw && fresh && !e.tracker.finished && !o.tracker.finished) {
            this.lastFoul.set(key, this.time + (RACE.countdown - this.countdown));
            const who = gw.boat === b ? e : o, victim = who === e ? o : e;
            who.owed += PENALTY.turns;
            who.fouls++;
            this.events.push({ kind: 'foul', who, victim, reason: gw.reason });
          }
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
