import { buildCourse, courseSequence, markCentre, type Course } from '../game/course';
import type { LevelData } from '../levels/types';
import { buildLand } from '../physics/environment';

const NS = 'http://www.w3.org/2000/svg';
const f1 = (n: number) => n.toFixed(1);

interface Fit { s: number; ox: number; oy: number; W: number; H: number }

/** World → map pixel transform that fits the course (+ padding) into W×H, north up. */
function fitCourse(level: LevelData, course: Course, W: number, H: number, pad: number): Fit {
  const pts: { x: number; y: number }[] = [level.boat];
  if (!course.drill) {
    const { start: s, finish: f } = course;
    pts.push({ x: s.ax, y: s.ay }, { x: s.bx, y: s.by }, { x: f.ax, y: f.ay }, { x: f.bx, y: f.by });
  }
  for (const m of course.marks) { pts.push(m); if (m.gate) pts.push(m.gate); }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
  const w = Math.max(400, maxX - minX), hh = Math.max(400, maxY - minY);
  const s = Math.min((W - pad * 2) / w, (H - pad * 2) / hh);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return { s, ox: W / 2 - cx * s, oy: H / 2 - cy * s, W, H };
}

const P = (F: Fit, x: number, y: number): [number, number] => [x * F.s + F.ox, y * F.s + F.oy];

function arrowHead(x: number, y: number, ang: number, size: number, color: string) {
  const c = Math.cos(ang), s = Math.sin(ang);
  const pt = (a: number, b: number) => `${f1(x + c * a - s * b)},${f1(y + s * a + c * b)}`;
  return `<polygon points="${pt(size, 0)} ${pt(-size * 0.6, size * 0.7)} ${pt(-size * 0.6, -size * 0.7)}" fill="${color}"/>`;
}

/** Static course drawing (land, legs, marks, lines, wind) as SVG markup. */
function courseSvg(level: LevelData, course: Course, F: Fit, o: { legs: boolean; labels: boolean; lineLabels: boolean; scale: number }) {
  const k = o.scale;
  const out: string[] = [];
  // land
  for (const L of buildLand(level.land)) {
    let d = '';
    for (let i = 0; i < L.pts.length; i += 2) {
      const [x, y] = P(F, L.pts[i], L.pts[i + 1]);
      d += (i ? 'L' : 'M') + f1(x) + ' ' + f1(y);
    }
    const fill = L.kind === 'rock' ? '#c9c2b4' : L.kind === 'marsh' ? '#cfe0b4' : '#eadfba';
    out.push(`<path d="${d}Z" fill="${fill}" stroke="#b9a97c" stroke-width="${1.2 * k}"/>`);
  }
  if (course.drill) return out.join('');

  // legs: start → marks → finish, repeated legs drawn side by side
  if (o.legs) {
    const pts = [{ x: course.start.cx, y: course.start.cy }, ...course.marks.map(markCentre), { x: course.finish.cx, y: course.finish.cy }];
    const used: { a: { x: number; y: number }; b: { x: number; y: number } }[] = [];
    const same = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) < 5;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const n = used.filter((u) => (same(u.a, a) && same(u.b, b)) || (same(u.a, b) && same(u.b, a))).length;
      used.push({ a, b });
      let [ax, ay] = P(F, a.x, a.y);
      let [bx, by] = P(F, b.x, b.y);
      const len = Math.hypot(bx - ax, by - ay);
      if (len < 4) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len;
      const off = (n ? (n % 2 ? 1 : -1) * Math.ceil(n / 2) : 0) * 7 * k;
      ax += -uy * off; ay += ux * off; bx += -uy * off; by += ux * off;
      const trim = 9 * k;
      ax += ux * trim; ay += uy * trim; bx -= ux * trim; by -= uy * trim;
      out.push(`<line x1="${f1(ax)}" y1="${f1(ay)}" x2="${f1(bx)}" y2="${f1(by)}" stroke="#2f6f9f" stroke-width="${1.8 * k}" stroke-dasharray="${5 * k} ${4 * k}" opacity="0.75"/>`);
      out.push(arrowHead((ax + bx) / 2, (ay + by) / 2, Math.atan2(uy, ux), 5 * k, '#2f6f9f'));
    }
  }
  // lines
  const line = (L: Course['start'], color: string, label: string) => {
    const [ax, ay] = P(F, L.ax, L.ay), [bx, by] = P(F, L.bx, L.by);
    out.push(`<line x1="${f1(ax)}" y1="${f1(ay)}" x2="${f1(bx)}" y2="${f1(by)}" stroke="${color}" stroke-width="${2.2 * k}" stroke-dasharray="${4 * k} ${3 * k}"/>`);
    out.push(`<rect x="${f1(ax - 4 * k)}" y="${f1(ay - 4 * k)}" width="${8 * k}" height="${8 * k}" rx="${2 * k}" fill="#fff" stroke="#12455c" stroke-width="${1.2 * k}"/>`);
    out.push(`<circle cx="${f1(bx)}" cy="${f1(by)}" r="${3.2 * k}" fill="#ffd23f" stroke="#12455c" stroke-width="${1 * k}"/>`);
    if (o.lineLabels) {
      // label on the course side of the line, clear of the waiting boat
      const [cx, cy] = P(F, L.cx, L.cy);
      let nx = -(by - ay), ny = bx - ax;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl; ny /= nl;
      const first = course.marks[0] ? P(F, markCentre(course.marks[0]).x, markCentre(course.marks[0]).y) : [cx, cy - 1];
      if ((first[0] - cx) * nx + (first[1] - cy) * ny < 0) { nx = -nx; ny = -ny; }
      out.push(`<text x="${f1(cx + nx * 13 * k)}" y="${f1(cy + ny * 13 * k + 3.5 * k)}" class="cm-lbl" font-size="${9.5 * k}" text-anchor="middle">${label}</text>`);
    }
  };
  if (course.start === course.finish) line(course.start, '#12455c', 'START / FINISH');
  else { line(course.start, '#12455c', 'START'); line(course.finish, '#2fbf71', 'FINISH'); }

  // marks (deduped) with labels and rounding arrows
  const drawn: { x: number; y: number; labels: string[] }[] = [];
  const buoy = (x: number, y: number, label: string) => {
    let d = drawn.find((b) => Math.hypot(b.x - x, b.y - y) < 5);
    if (!d) { d = { x, y, labels: [] }; drawn.push(d); }
    if (!d.labels.includes(label)) d.labels.push(label);
  };
  course.marks.forEach((m) => {
    if (m.gate) {
      buoy(m.x, m.y, m.gateLabels![0]);
      buoy(m.gate.x, m.gate.y, m.gateLabels![1]);
      const [ax, ay] = P(F, m.x, m.y), [bx, by] = P(F, m.gate.x, m.gate.y);
      out.push(`<line x1="${f1(ax)}" y1="${f1(ay)}" x2="${f1(bx)}" y2="${f1(by)}" stroke="#ff7a45" stroke-width="${1.2 * k}" stroke-dasharray="${2 * k} ${2 * k}" opacity="0.8"/>`);
    } else {
      buoy(m.x, m.y, m.label);
      if (o.legs) {
        // little arc showing which way round
        const [x, y] = P(F, m.x, m.y);
        const dir = m.round === 'port' ? -1 : 1;
        const R = 10 * k, a0 = m.rayAng - dir * 1.2, a1 = m.rayAng + dir * 0.9;
        const sx = x + Math.cos(a0) * R, sy = y + Math.sin(a0) * R, ex = x + Math.cos(a1) * R, ey = y + Math.sin(a1) * R;
        out.push(`<path d="M${f1(sx)} ${f1(sy)} A${R} ${R} 0 0 ${dir > 0 ? 1 : 0} ${f1(ex)} ${f1(ey)}" fill="none" stroke="#ff7a45" stroke-width="${1.6 * k}"/>`);
        out.push(arrowHead(ex, ey, a1 + (dir * Math.PI) / 2, 3.6 * k, '#ff7a45'));
      }
    }
  });
  for (const b of drawn) {
    const [x, y] = P(F, b.x, b.y);
    out.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${4.2 * k}" fill="#ff7a45" stroke="#fff" stroke-width="${1.4 * k}"/>`);
    if (o.labels) out.push(`<text x="${f1(x + 9 * k)}" y="${f1(y - 7 * k)}" class="cm-mark" font-size="${11 * k}">${b.labels.join('·')}</text>`);
  }
  return out.join('');
}

function windBadge(windFrom: number, x: number, y: number, k: number) {
  const deg = (windFrom * 180) / Math.PI;
  return `<g transform="translate(${x},${y})">
    <circle r="${15 * k}" fill="rgba(255,255,255,0.85)"/>
    <g class="cm-wind" transform="rotate(${f1(deg)})">
      <path d="M0 ${-11 * k} L0 ${6 * k}" stroke="#12455c" stroke-width="${2.6 * k}" stroke-linecap="round"/>
      <path d="M${-5 * k} ${3 * k} L0 ${10 * k} L${5 * k} ${3 * k}Z" fill="#12455c"/>
    </g>
    <text y="${26 * k}" text-anchor="middle" class="cm-lbl" font-size="${8.5 * k}">WIND</text>
  </g>`;
}

/** Course board shown on the intro card: the whole course, legs in order, like a regatta notice board. */
export function courseBoard(level: LevelData): HTMLElement {
  const course = buildCourse(level);
  const wrap = document.createElement('div');
  wrap.className = 'course-board';
  if (level.objective) {
    wrap.innerHTML = drillSvg(level.objective.kind, (level.wind.from * Math.PI) / 180);
    return wrap;
  }
  const W = 360, H = 250;
  const F = fitCourse(level, course, W, H, 34);
  const svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
    <rect width="${W}" height="${H}" rx="14" fill="#d4ecf2"/>
    ${courseSvg(level, course, F, { legs: true, labels: true, lineLabels: true, scale: 1 })}
    ${boatIcon(P(F, level.boat.x, level.boat.y), level.boat.heading, 1)}
    ${windBadge((level.wind.from * Math.PI) / 180, 26, 26, 1)}
  </svg>`;
  wrap.innerHTML = svg;
  const seq = courseSequence(course);
  const cap = document.createElement('div');
  cap.className = 'seq';
  cap.innerHTML = `${level.courseName ? `<b>${level.courseName}</b>` : ''}<span>${seq}</span>`;
  wrap.append(cap);
  return wrap;
}

function boatIcon([x, y]: [number, number], headingDeg: number, k: number, color = '#fff') {
  return `<g transform="translate(${f1(x)},${f1(y)}) rotate(${headingDeg})"><path d="M0 ${-7 * k} C${3 * k} ${-4 * k} ${3 * k} ${2 * k} ${2.4 * k} ${5 * k} L${-2.4 * k} ${5 * k} C${-3 * k} ${2 * k} ${-3 * k} ${-4 * k} 0 ${-7 * k}Z" fill="${color}" stroke="#12455c" stroke-width="${1.3 * k}"/></g>`;
}

/** Illustrations for the drill levels: a zig-zag beat (tacks) or a downwind zig-zag (gybes). */
function drillSvg(kind: 'tacks' | 'gybes', _windFrom: number) {
  const W = 360, H = 250;
  const boat = (x: number, y: number, hdg: number, boomSide: number) => {
    const b = 16 * boomSide;
    return `<g transform="translate(${x},${y}) rotate(${hdg})">
      <path d="M0 -14 C6 -8 6 4 5 10 L-5 10 C-6 4 -6 -8 0 -14Z" fill="#fff" stroke="#12455c" stroke-width="1.8"/>
      <path d="M0 -5 Q${b * 0.9} 2 ${b * 0.55} 13" fill="none" stroke="#ff7a45" stroke-width="3" stroke-linecap="round"/>
    </g>`;
  };
  let body = '';
  if (kind === 'tacks') {
    const pts = [[90, 225], [175, 165], [110, 110], [195, 52]];
    body += `<path d="M${pts.map((p) => p.join(' ')).join(' L')}" fill="none" stroke="#2f6f9f" stroke-width="2.2" stroke-dasharray="6 5"/>`;
    // no-go wedge
    body += `<path d="M290 150 L255 75 A82 82 0 0 1 325 75 Z" fill="rgba(255,77,77,0.18)" stroke="rgba(255,77,77,0.5)"/>
      <text x="290" y="168" text-anchor="middle" class="cm-lbl" font-size="10">NO-GO ZONE</text>`;
    body += boat(132, 195, 55, -1) + boat(142, 137, -50, 1) + boat(152, 81, 55, -1);
    for (const [x, y] of pts.slice(1, 3)) body += `<circle cx="${x}" cy="${y}" r="13" fill="none" stroke="#2fbf71" stroke-width="2.5"/><text x="${x + (x > 150 ? 18 : -18)}" y="${y + 4}" text-anchor="middle" class="cm-mark" font-size="11">TACK</text>`;
  } else {
    const pts = [[120, 30], [200, 95], [130, 160], [205, 225]];
    body += `<path d="M${pts.map((p) => p.join(' ')).join(' L')}" fill="none" stroke="#2f6f9f" stroke-width="2.2" stroke-dasharray="6 5"/>`;
    body += boat(160, 62, 130, 1) + boat(165, 128, 225, -1) + boat(168, 192, 130, 1);
    for (const [x, y] of pts.slice(1, 3)) body += `<circle cx="${x}" cy="${y}" r="13" fill="none" stroke="#2fbf71" stroke-width="2.5"/><text x="${x + (x > 150 ? 20 : -20)}" y="${y + 4}" text-anchor="middle" class="cm-mark" font-size="11">GYBE</text>`;
    body += `<text x="290" y="120" text-anchor="middle" class="cm-lbl" font-size="10">STERN TURNS</text><text x="290" y="134" text-anchor="middle" class="cm-lbl" font-size="10">THROUGH THE WIND</text>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" rx="14" fill="#d4ecf2"/>${body}${windBadge(0, 290, 40, 1.1)}</svg>`;
}

/** Live minimap for the HUD: course, boats, next mark. North up. */
export class MiniMap {
  el: HTMLDivElement;
  private F: Fit;
  private dots: SVGGElement[] = [];
  private next: SVGCircleElement;
  private wind: SVGGElement;
  private course: Course;
  private ghost: SVGCircleElement;

  constructor(level: LevelData, colors: { color: string; player: boolean }[]) {
    this.course = buildCourse(level);
    const W = 150, H = 150;
    this.F = fitCourse(level, this.course, W, H, 14);
    this.el = document.createElement('div');
    this.el.className = 'card minimap interactive';
    this.el.title = 'Course map (click to hide)';
    this.el.innerHTML = `<svg viewBox="0 0 ${W} ${H}">
      <rect width="${W}" height="${H}" rx="12" fill="#d4ecf2"/>
      ${courseSvg(level, this.course, this.F, { legs: true, labels: true, lineLabels: false, scale: 0.6 })}
      <circle class="nx" r="7" fill="none" stroke="#12455c" stroke-width="1.6"/>
      ${windBadge(0, 14, 14, 0.6)}
      <circle class="gh" r="3.2" fill="rgba(255,255,255,0.7)" stroke="#12455c" stroke-width="0.8" stroke-dasharray="1.5 1.2" style="display:none"/>
      <g class="boats"></g>
    </svg>`;
    this.ghost = this.el.querySelector('.gh') as SVGCircleElement;
    this.next = this.el.querySelector('.nx') as SVGCircleElement;
    this.wind = this.el.querySelector('.cm-wind') as SVGGElement;
    const g = this.el.querySelector('.boats') as SVGGElement;
    // rivals first so the player draws on top
    const order = colors.map((c, i) => ({ ...c, i })).sort((a, b) => Number(a.player) - Number(b.player));
    for (const c of order) {
      const d = document.createElementNS(NS, 'g');
      d.innerHTML = c.player
        ? `<path d="M0 -6 L4 4 L0 2 L-4 4Z" fill="#fff" stroke="#12455c" stroke-width="1.4" stroke-linejoin="round"/>`
        : `<circle r="3" fill="${c.color}" stroke="#12455c" stroke-width="0.8"/>`;
      g.append(d);
      this.dots[c.i] = d;
    }
    this.el.addEventListener('click', () => this.el.classList.toggle('mini'));
  }

  update(boats: { x: number; y: number; heading: number }[], next: { x: number; y: number } | null, windFrom: number, ghost: { x: number; y: number } | null = null) {
    const F = this.F;
    if (ghost) {
      const [x, y] = P(F, ghost.x, ghost.y);
      this.ghost.setAttribute('cx', f1(Math.max(4, Math.min(F.W - 4, x))));
      this.ghost.setAttribute('cy', f1(Math.max(4, Math.min(F.H - 4, y))));
      this.ghost.style.display = '';
    } else this.ghost.style.display = 'none';
    boats.forEach((b, i) => {
      const d = this.dots[i];
      if (!d) return;
      let [x, y] = P(F, b.x, b.y);
      x = Math.max(4, Math.min(F.W - 4, x));
      y = Math.max(4, Math.min(F.H - 4, y));
      d.setAttribute('transform', `translate(${f1(x)},${f1(y)}) rotate(${f1((b.heading * 180) / Math.PI)})`);
    });
    if (next) {
      const [x, y] = P(F, next.x, next.y);
      this.next.setAttribute('cx', f1(x));
      this.next.setAttribute('cy', f1(y));
      this.next.style.display = '';
    } else this.next.style.display = 'none';
    this.wind.setAttribute('transform', `rotate(${f1((windFrom * 180) / Math.PI)})`);
  }
}
