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
  /** Gate: the second buoy. Passing between (x,y) and gate counts. */
  gate?: { x: number; y: number };
  /** Which side of the gate line the boat approaches from (sideOf sign). */
  gateSide: number;
  /** Display label ("1", "3s/3p"...). */
  label: string;
  /** Gate buoy labels: [label for (x,y), label for gate]. */
  gateLabels?: [string, string];
}

export interface Line { ax: number; ay: number; bx: number; by: number; cx: number; cy: number }

export interface Course {
  marks: CourseMark[];
  start: Line;
  finish: Line;
  /** Which side of the start line the course is on (sideOf sign). */
  courseSide: number;
  /** Drill level: no start/finish line, finish comes from the objective. */
  drill: boolean;
  /** Flying start (lessons): already racing, only a finish line (start === finish). */
  flying: boolean;
}

const mkLine = (a: [number, number], b: [number, number]): Line => ({
  ax: a[0], ay: a[1], bx: b[0], by: b[1], cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2,
});

/** Centre of a mark or gate. */
export const markCentre = (m: { x: number; y: number; gate?: { x: number; y: number } | [number, number] }) => {
  if (!m.gate) return { x: m.x, y: m.y };
  const g = Array.isArray(m.gate) ? { x: m.gate[0], y: m.gate[1] } : m.gate;
  return { x: (m.x + g.x) / 2, y: (m.y + g.y) / 2 };
};

export function buildCourse(level: LevelData): Course {
  const drill = !level.start && !!level.objective;
  const flying = !level.start && !level.objective && !!level.finish;
  const st = level.start ?? { a: [level.boat.x - 1, level.boat.y] as [number, number], b: [level.boat.x + 1, level.boat.y] as [number, number] };
  let start = mkLine(st.a, st.b);
  const finish = level.finish ? mkLine(level.finish.a, level.finish.b) : start;
  if (flying) start = finish;
  const pts: { x: number; y: number }[] = [
    flying ? { x: level.boat.x, y: level.boat.y } : { x: start.cx, y: start.cy },
    ...level.marks.map(markCentre),
    { x: finish.cx, y: finish.cy },
  ];
  // Default labels: physical buoys numbered in order of first use.
  const seen: { x: number; y: number; label: string }[] = [];
  const marks: CourseMark[] = level.marks.map((m, i) => {
    const C = pts[i + 1], P = pts[i], N = pts[i + 2];
    let ix = 0, iy = 0;
    const pl = Math.hypot(P.x - C.x, P.y - C.y) || 1;
    const nl = Math.hypot(N.x - C.x, N.y - C.y) || 1;
    ix = (P.x - C.x) / pl + (N.x - C.x) / nl;
    iy = (P.y - C.y) / pl + (N.y - C.y) / nl;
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
    let label = m.label;
    if (!label) {
      const prev = seen.find((s) => Math.hypot(s.x - C.x, s.y - C.y) < 5);
      label = prev ? prev.label : String(seen.length + 1);
    }
    if (!seen.some((s) => s.label === label)) seen.push({ x: C.x, y: C.y, label });
    const cm: CourseMark = { x: m.x, y: m.y, round: m.round, rayX: rx, rayY: ry, rayAng: Math.atan2(ry, rx), gateSide: 0, label };
    if (m.gate) {
      const g = { x: m.gate[0], y: m.gate[1] };
      cm.gate = g;
      cm.gateSide = sideOf(m.x, m.y, g.x, g.y, P.x, P.y) || 1;
      // "s" = the buoy on your right as you sail through (rounded to starboard)
      const dx = C.x - P.x, dy = C.y - P.y;
      const rightX = -dy, rightY = dx;
      const aRight = (m.x - C.x) * rightX + (m.y - C.y) * rightY > 0;
      cm.gateLabels = aRight ? [`${label}s`, `${label}p`] : [`${label}p`, `${label}s`];
      cm.label = `${label}s/${label}p`;
    }
    return cm;
  });
  const first = pts[1];
  const courseSide = sideOf(start.ax, start.ay, start.bx, start.by, first.x, first.y) || 1;
  return { marks, start, finish, courseSide, drill, flying };
}

/** Competition-style course sequence, e.g. "Start – 1 – 4s/4p – 1 – Finish". */
export function courseSequence(c: Course): string {
  if (c.drill) return '';
  if (c.flying) return [...c.marks.map((m) => m.label), 'Finish'].join(' – ');
  return ['Start', ...c.marks.map((m) => m.label + (m.gate ? '' : m.round === 'port' ? '' : ' (stbd)')), 'Finish'].join(' – ');
}

export type CourseEvent =
  | { type: 'start' }
  | { type: 'round'; index: number }
  | { type: 'finish' }
  | { type: 'wrongWay'; index: number }
  /** On the course side of the start line at GO: must return behind it. */
  | { type: 'ocs' }
  | { type: 'ocsClear' };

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
  /** Over the line early: must get back to the pre-start side before starting. */
  ocs = false;

  constructor(course: Course) {
    this.course = course;
    if (course.drill || course.flying) this.started = true;
  }

  get total() { return this.course.marks.length; }
  get onFinishLeg() { return this.next >= this.course.marks.length; }

  /** Point the boat should head toward next (mark/gate centre or finish line centre). */
  target(): { x: number; y: number } {
    const c = this.course;
    if (!this.started) return { x: c.start.cx, y: c.start.cy };
    if (this.next < c.marks.length) return markCentre(c.marks[this.next]);
    return { x: c.finish.cx, y: c.finish.cy };
  }

  relAngle(m: CourseMark, x: number, y: number) {
    return wrapAngle(Math.atan2(y - m.y, x - m.x) - m.rayAng);
  }

  /** Is (x,y) on the course side of the (infinite) start line? */
  onCourseSide(x: number, y: number) {
    const s = this.course.start;
    return sideOf(s.ax, s.ay, s.bx, s.by, x, y) === this.course.courseSide;
  }

  /** Called at the starting signal. */
  checkStart(x: number, y: number): CourseEvent[] {
    if (this.course.drill || this.started || !this.onCourseSide(x, y)) return [];
    this.ocs = true;
    return [{ type: 'ocs' }];
  }

  /** Finish now (drill objective complete). */
  complete(time: number) {
    if (this.finished) return;
    this.finished = true;
    this.finishTime = time;
  }

  update(px: number, py: number, x: number, y: number, time: number): CourseEvent[] {
    const ev: CourseEvent[] = [];
    if (this.finished || this.course.drill) return ev;
    const c = this.course;
    if (!this.started) {
      const s = c.start;
      if (this.ocs) {
        if (!this.onCourseSide(x, y)) { this.ocs = false; ev.push({ type: 'ocsClear' }); }
        return ev;
      }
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
      if (m.gate) {
        const g = m.gate;
        if (segIntersect(px, py, x, y, m.x, m.y, g.x, g.y) >= 0) {
          if (sideOf(m.x, m.y, g.x, g.y, x, y) === -m.gateSide) {
            this.splits.push(time);
            ev.push({ type: 'round', index: this.next });
            this.next++;
          } else {
            ev.push({ type: 'wrongWay', index: this.next });
          }
        }
        return ev;
      }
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
