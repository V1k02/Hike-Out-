import { RACE } from '../config';
import { segIntersect, sideOf, wrapAngle } from '../core/math';
import type { LevelData, Rounding } from '../levels/types';

export interface CourseMark {
  x: number;
  y: number;
  round: Rounding;
  /** Unit vector of the "outside" ray a boat must cross to round. */
  rayX: number;
  rayY: number;
  rayAng: number;
}

export interface Line { ax: number; ay: number; bx: number; by: number; cx: number; cy: number }

export interface Course {
  marks: CourseMark[];
  start: Line;
  finish: Line;
  /** Which side of the start line the course is on (sideOf sign). */
  courseSide: number;
}

const mkLine = (a: [number, number], b: [number, number]): Line => ({
  ax: a[0], ay: a[1], bx: b[0], by: b[1], cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2,
});

export function buildCourse(level: LevelData): Course {
  const start = mkLine(level.start.a, level.start.b);
  const finish = level.finish ? mkLine(level.finish.a, level.finish.b) : start;
  const pts: { x: number; y: number }[] = [
    { x: start.cx, y: start.cy },
    ...level.marks,
    { x: finish.cx, y: finish.cy },
  ];
  const marks: CourseMark[] = level.marks.map((m, i) => {
    const P = pts[i], N = pts[i + 2];
    let ix = 0, iy = 0;
    const pl = Math.hypot(P.x - m.x, P.y - m.y) || 1;
    const nl = Math.hypot(N.x - m.x, N.y - m.y) || 1;
    ix = (P.x - m.x) / pl + (N.x - m.x) / nl;
    iy = (P.y - m.y) / pl + (N.y - m.y) / nl;
    let rx: number, ry: number;
    const il = Math.hypot(ix, iy);
    if (il > 0.3) {
      rx = -ix / il; ry = -iy / il;
    } else {
      // Nearly straight through: ray points to the side the boat passes on.
      let dx = N.x - P.x, dy = N.y - P.y;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      if (m.round === 'port') { rx = -dy; ry = dx; } else { rx = dy; ry = -dx; }
    }
    return { x: m.x, y: m.y, round: m.round, rayX: rx, rayY: ry, rayAng: Math.atan2(ry, rx) };
  });
  const first = pts[1];
  const courseSide = sideOf(start.ax, start.ay, start.bx, start.by, first.x, first.y) || 1;
  return { marks, start, finish, courseSide };
}

export type CourseEvent =
  | { type: 'start' }
  | { type: 'round'; index: number }
  | { type: 'finish' }
  | { type: 'wrongWay'; index: number };

/** Per-boat progress around the course. */
export class CourseTracker {
  course: Course;
  next = 0;
  started = false;
  finished = false;
  finishTime = 0;
  markHits = 0;
  capsizes = 0;
  penalty = 0;
  /** Time each mark was rounded. */
  splits: number[] = [];

  constructor(course: Course) {
    this.course = course;
  }

  get total() { return this.course.marks.length; }
  get onFinishLeg() { return this.next >= this.course.marks.length; }

  /** Point the boat should head toward next (mark or finish line centre). */
  target(): { x: number; y: number } {
    const c = this.course;
    if (!this.started) return { x: c.start.cx, y: c.start.cy };
    if (this.next < c.marks.length) return c.marks[this.next];
    return { x: c.finish.cx, y: c.finish.cy };
  }

  relAngle(m: CourseMark, x: number, y: number) {
    return wrapAngle(Math.atan2(y - m.y, x - m.x) - m.rayAng);
  }

  update(px: number, py: number, x: number, y: number, time: number): CourseEvent[] {
    const ev: CourseEvent[] = [];
    if (this.finished) return ev;
    const c = this.course;
    if (!this.started) {
      const s = c.start;
      if (segIntersect(px, py, x, y, s.ax, s.ay, s.bx, s.by) >= 0) {
        const side = sideOf(s.ax, s.ay, s.bx, s.by, x, y);
        if (side === c.courseSide) {
          this.started = true;
          ev.push({ type: 'start' });
        }
      }
      return ev;
    }
    if (this.next < c.marks.length) {
      const m = c.marks[this.next];
      const d = Math.hypot(x - m.x, y - m.y);
      if (d < RACE.roundingRadius) {
        const a0 = this.relAngle(m, px, py);
        const a1 = this.relAngle(m, x, y);
        if (Math.abs(a0) < Math.PI / 2 && Math.abs(a1) < Math.PI / 2) {
          const ok = m.round === 'port' ? a0 > 0 && a1 <= 0 : a0 < 0 && a1 >= 0;
          const wrong = m.round === 'port' ? a0 < 0 && a1 >= 0 : a0 > 0 && a1 <= 0;
          if (ok) {
            this.splits.push(time);
            ev.push({ type: 'round', index: this.next });
            this.next++;
          } else if (wrong && d < 160) {
            ev.push({ type: 'wrongWay', index: this.next });
          }
        }
      }
      return ev;
    }
    const f = c.finish;
    if (segIntersect(px, py, x, y, f.ax, f.ay, f.bx, f.by) >= 0) {
      this.finished = true;
      this.finishTime = time;
      ev.push({ type: 'finish' });
    }
    return ev;
  }
}
