import { Container, Graphics, Text } from 'pixi.js';
import { DEG } from '../core/math';
import type { Course } from '../game/course';
import type { Palette } from '../levels/venues';
import { shade } from './landView';

interface Buoy {
  x: number;
  y: number;
  c: Container;
  flag: Graphics;
  phase: number;
  r: number;
  color: number;
}

const dashedLine = (g: Graphics, ax: number, ay: number, bx: number, by: number, dash: number, gap: number, style: { width: number; color: number; alpha: number }, offset = 0) => {
  const len = Math.hypot(bx - ax, by - ay);
  const ux = (bx - ax) / len, uy = (by - ay) / len;
  let d = -(offset % (dash + gap));
  while (d < len) {
    const s = Math.max(0, d), e = Math.min(len, d + dash);
    if (e > s) g.moveTo(ax + ux * s, ay + uy * s).lineTo(ax + ux * e, ay + uy * e);
    d += dash + gap;
  }
  g.stroke({ ...style, cap: 'round' });
};

/** Buoys, start/finish line, committee boat, next-mark highlight and laylines. */
export class CourseView {
  container = new Container();
  private lines = new Graphics();
  private hint = new Graphics();
  private buoys: Buoy[] = [];
  /** course mark index → buoy index */
  markBuoy: number[] = [];
  private committee = new Container();
  private committeeFlag = new Graphics();
  private course: Course;
  private labels: Text[] = [];

  constructor(course: Course, pal: Palette) {
    this.course = course;
    this.container.addChild(this.lines, this.hint);

    const addBuoy = (x: number, y: number, r: number, color: number, stripe: number) => {
      const c = new Container();
      const g = new Graphics();
      // shadow
      g.ellipse(pal.sun[0] * 14, pal.sun[1] * 14, r * 1.05, r * 0.85).fill({ color: pal.shadow, alpha: pal.shadowAlpha * 1.1 });
      // body
      g.circle(0, 0, r).fill({ color: shade(color, 0.78) });
      g.circle(-r * 0.12, -r * 0.14, r * 0.86).fill({ color });
      g.ellipse(0, -r * 0.05, r * 0.9, r * 0.28).fill({ color: stripe, alpha: 0.95 });
      g.circle(-r * 0.35, -r * 0.42, r * 0.22).fill({ color: 0xffffff, alpha: 0.55 });
      // pole
      g.circle(0, 0, 1.8).fill({ color: 0x2b2f3a });
      const flag = new Graphics();
      c.addChild(g, flag);
      c.position.set(x, y);
      this.container.addChild(c);
      const b: Buoy = { x, y, c, flag, phase: Math.random() * 10, r, color };
      this.buoys.push(b);
      return this.buoys.length - 1;
    };

    course.marks.forEach((m, i) => {
      const existing = this.buoys.findIndex((b) => Math.hypot(b.x - m.x, b.y - m.y) < 5);
      this.markBuoy[i] = existing >= 0 ? existing : addBuoy(m.x, m.y, 10, pal.mark, pal.markStripe);
    });
    // mark numbers
    this.buoys.forEach((b, bi) => {
      const ids = this.markBuoy.map((v, i) => (v === bi ? i + 1 : 0)).filter(Boolean);
      if (!ids.length) return;
      const t = new Text({
        text: ids.join(' · '),
        style: { fontFamily: 'Fredoka, Nunito, sans-serif', fontSize: 15, fontWeight: '600', fill: 0xffffff, stroke: { color: 0x0b2233, width: 3, join: 'round' } },
        resolution: 2,
      });
      t.anchor.set(0.5);
      t.position.set(b.x + 20, b.y + 20);
      t.alpha = 0.85;
      this.labels.push(t);
      this.container.addChild(t);
    });

    // start / finish ends
    const lines = course.start === course.finish ? [course.start] : [course.start, course.finish];
    for (const L of lines) addBuoy(L.bx, L.by, 7, 0xffd23f, 0x2b2f3a);
    // committee boat at start a
    const cb = new Graphics();
    const hull = [0, -30, 9, -18, 11, 8, 9, 26, -9, 26, -11, 8, -9, -18];
    cb.poly(hull.map((v, i) => v + (i % 2 === 0 ? pal.sun[0] * 10 : pal.sun[1] * 10))).fill({ color: pal.shadow, alpha: pal.shadowAlpha });
    cb.poly(hull).fill({ color: 0xffffff });
    cb.poly(hull).stroke({ width: 1.2, color: 0x9aa5b1 });
    cb.roundRect(-7, -8, 14, 18, 4).fill({ color: 0x2f6f9f });
    cb.roundRect(-5, -6, 10, 6, 2).fill({ color: 0x9fd3f5 });
    cb.rect(-8, 14, 16, 8).fill({ color: 0xe9eef2 });
    this.committee.addChild(cb, this.committeeFlag);
    this.committee.position.set(course.start.ax, course.start.ay);
    this.container.addChild(this.committee);
  }

  /** Buoy positions + radii for the water shader foam rings. */
  foamPoints() {
    return this.buoys.map((b) => ({ x: b.x, y: b.y, r: b.r + 1 }));
  }

  update(
    time: number, windFrom: number, nextMark: number, started: boolean, onFinish: boolean,
    laylines: { show: boolean; close: number }, focus: { x: number; y: number } | null,
  ) {
    const wx = -Math.sin(windFrom), wy = Math.cos(windFrom); // toward
    for (const b of this.buoys) {
      const bob = Math.sin(time * 2.1 + b.phase);
      b.c.scale.set(1 + bob * 0.04);
      b.c.rotation = Math.sin(time * 1.3 + b.phase) * 0.06;
      // flag streams downwind and flutters
      const f = b.flag;
      f.clear();
      const len = 15;
      const flut = Math.sin(time * 13 + b.phase) * 2.2;
      const px = -wy, py = wx;
      const tipX = wx * len + px * flut, tipY = wy * len + py * flut;
      const top = -b.r * 0.4 - 6; // fake height
      f.moveTo(0, top).lineTo(tipX * 0.5 + px * 3.5, top + tipY * 0.5 + py * 3.5).lineTo(tipX, top + tipY).lineTo(tipX * 0.5 - px * 1, top + tipY * 0.5 - py * 1).closePath()
        .fill({ color: b.color === 0xffd23f ? 0x2f6f9f : 0xffffff });
      f.moveTo(0, 0).lineTo(0, top).stroke({ width: 1.6, color: 0x2b2f3a });
    }
    // committee boat swings head to wind, flag streams
    this.committee.rotation = windFrom;
    const cf = this.committeeFlag;
    cf.clear();
    const fl = Math.sin(time * 12) * 2;
    cf.moveTo(0, 18).lineTo(-fl - 4, 34).lineTo(fl, 40).lineTo(4, 30).closePath().fill({ color: onFinish ? 0x2fbf71 : 0xff7a45 });

    // start / finish line
    const g = this.lines;
    g.clear();
    const s = this.course.start;
    const col = !started ? 0xffffff : onFinish ? 0xffd23f : 0xffffff;
    const alpha = !started || onFinish ? 0.8 : 0.28;
    dashedLine(g, s.ax, s.ay, s.bx, s.by, 14, 10, { width: 3, color: col, alpha }, -time * 12);
    if (this.course.finish !== s) {
      const f = this.course.finish;
      dashedLine(g, f.ax, f.ay, f.bx, f.by, 14, 10, { width: 3, color: 0xffd23f, alpha: onFinish ? 0.85 : 0.25 }, -time * 12);
    }

    // next mark highlight + rounding arrow + laylines
    const h = this.hint;
    h.clear();
    if (started && nextMark < this.course.marks.length) {
      const m = this.course.marks[nextMark];
      const pulse = (time * 0.9) % 1;
      h.circle(m.x, m.y, 18 + pulse * 26).stroke({ width: 2.5, color: 0xffffff, alpha: (1 - pulse) * 0.7 });
      // arrow showing the direction around the mark
      const dir = m.round === 'port' ? -1 : 1;
      const R = 40;
      const a0 = m.rayAng - dir * 1.25, a1 = m.rayAng + dir * 1.0;
      const steps = 18;
      for (let i = 0; i <= steps; i++) {
        const a = a0 + ((a1 - a0) * i) / steps;
        const x = m.x + Math.cos(a) * R, y = m.y + Math.sin(a) * R;
        if (i === 0) h.moveTo(x, y);
        else h.lineTo(x, y);
      }
      h.stroke({ width: 3, color: 0xffffff, alpha: 0.75, cap: 'round' });
      const ex = m.x + Math.cos(a1) * R, ey = m.y + Math.sin(a1) * R;
      const tx = -Math.sin(a1) * dir, ty = Math.cos(a1) * dir; // tangent in travel direction
      const nx = Math.cos(a1), ny = Math.sin(a1);
      h.poly([ex + tx * 9, ey + ty * 9, ex - tx * 3 + nx * 7, ey - ty * 3 + ny * 7, ex - tx * 3 - nx * 7, ey - ty * 3 - ny * 7]).fill({ color: 0xffffff, alpha: 0.85 });

      if (laylines.show && focus) {
        // only when the mark is upwind of the boat
        const bx = focus.x - m.x, by = focus.y - m.y;
        const downwindness = (bx * wx + by * wy) / (Math.hypot(bx, by) || 1);
        if (downwindness > 0.35) {
          const c = laylines.close + 2 * DEG;
          for (const sgn of [-1, 1]) {
            const a = windFrom + Math.PI + sgn * c; // heading from mark downwind along the layline
            const dx = Math.sin(a), dy = -Math.cos(a);
            dashedLine(h, m.x + dx * 30, m.y + dy * 30, m.x + dx * 1400, m.y + dy * 1400, 18, 16, { width: 2, color: 0xffffff, alpha: 0.32 }, time * 20);
          }
        }
      }
    } else if (started && onFinish) {
      const f = this.course.finish;
      const pulse = (time * 0.9) % 1;
      h.circle(f.cx, f.cy, 20 + pulse * 30).stroke({ width: 2.5, color: 0xffd23f, alpha: (1 - pulse) * 0.6 });
    }
    // fade labels for rounded marks
    this.labels.forEach((t) => (t.alpha = 0.85));
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
