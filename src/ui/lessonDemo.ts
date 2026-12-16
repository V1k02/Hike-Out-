import type { LessonRule } from '../levels/types';

/**
 * Rules School intro animations: a short looping top-down diagram of the situation,
 * wind from the top of the picture, with captions. Boats follow time-stamped key
 * points (Catmull-Rom smoothed); heading comes from the direction of travel and the
 * boom from the angle to the wind, so tacks and gybes show the boom swinging across.
 * Each boat carries a P / S badge: its tack, read from the side opposite its boom.
 */

const NS = 'http://www.w3.org/2000/svg';
const W = 320, H = 230;
const f1 = (n: number) => n.toFixed(1);
const DEG = Math.PI / 180;

type Key = [number, number, number, number?]; // t, x, y, explicit heading (deg)

interface DemoBoat {
  name: string;
  color: string;
  keys: Key[];
  /** Highlight this boat as "you". */
  you?: boolean;
  /** Shows a wind shadow wedge behind the boat. */
  shadow?: boolean;
  /** Override the drawn tack badge: e.g. 'OCS'. */
  tag?: (t: number) => string | null;
}

interface Demo {
  dur: number;
  boats: DemoBoat[];
  marks?: [number, number][];
  zone?: number;
  lines?: { a: [number, number]; b: [number, number]; label?: string; color?: string }[];
  captions: [number, string][];
}

// ---------------------------------------------------------------------------- path helpers

const cr = (p0: number, p1: number, p2: number, p3: number, u: number) =>
  0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);

function posAt(keys: Key[], t: number): [number, number] {
  if (t <= keys[0][0]) return [keys[0][1], keys[0][2]];
  const n = keys.length;
  if (t >= keys[n - 1][0]) return [keys[n - 1][1], keys[n - 1][2]];
  let i = 0;
  while (i < n - 2 && keys[i + 1][0] <= t) i++;
  const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(n - 1, i + 2)];
  const u = (t - k1[0]) / (k2[0] - k1[0] || 1);
  return [cr(k0[1], k1[1], k2[1], k3[1], u), cr(k0[2], k1[2], k2[2], k3[2], u)];
}

function headingAt(keys: Key[], t: number): number {
  // explicit heading on the segment's start key wins (boats that sit still)
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1][0] <= t) i++;
  const k = keys[i];
  if (k[3] !== undefined && (i === keys.length - 1 || keys[i + 1][3] !== undefined)) {
    const k2 = keys[Math.min(keys.length - 1, i + 1)];
    const u = k2[0] > k[0] ? Math.min(1, Math.max(0, (t - k[0]) / (k2[0] - k[0]))) : 0;
    const a = k[3]!, b = k2[3] ?? a;
    const d = ((((b - a) % 360) + 540) % 360) - 180;
    return a + d * u;
  }
  const [x0, y0] = posAt(keys, t - 0.12), [x1, y1] = posAt(keys, t + 0.12);
  if (Math.hypot(x1 - x0, y1 - y0) < 0.05) return k[3] ?? 0;
  return Math.atan2(x1 - x0, -(y1 - y0)) / DEG;
}

/** Boom angle (deg, + = out to the boat's right) for a heading, wind from 0°. */
function boomFor(h: number) {
  const twa = ((((0 - h) % 360) + 540) % 360) - 180; // + = wind over starboard
  const a = Math.abs(twa);
  const out = a < 35 ? 0 : Math.min(80, 8 + (a - 35) * 0.62);
  return twa >= 0 ? -out : out;
}

const loop = (cx: number, cy: number, r: number, t0: number, dur: number, startAng: number, turns: number, dirSign: number): Key[] => {
  const out: Key[] = [];
  const n = Math.round(14 * turns);
  for (let i = 1; i <= n; i++) {
    const u = i / n;
    const a = startAng + dirSign * u * turns * Math.PI * 2;
    out.push([t0 + u * dur, cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return out;
};

// ---------------------------------------------------------------------------- scenarios

const YOU = '#ff7a45', GULL = '#7ec8e3', PUFFIN = '#f6c85f', TERN = '#b39ddb', SKUA = '#9fd8a4', PETREL = '#e88ca5';

function demoFor(rule: LessonRule): Demo {
  switch (rule) {
    case 'portStarboard':
      return {
        dur: 8,
        boats: [
          { name: 'Gull', color: GULL, keys: [[0, 262, 205], [8, 42, -15]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 52, 205], [1.8, 112, 145], [2.9, 140, 144], [3.9, 178, 148], [4.8, 206, 124], [6.2, 240, 86], [8, 284, 40]] },
        ],
        captions: [
          [0, 'You are on <b>port</b> tack (boom on your right). Gull is on <b>starboard</b> (boom on her left).'],
          [2, 'Port keeps clear of starboard: <b>bear away</b> and duck behind her stern…'],
          [4.8, '…then head up again. Or tack early, well before you meet.'],
        ],
      };
    case 'penalty': {
      const keys: Key[] = [[0, 30, 150], [1.2, 100, 150]];
      keys.push(...loop(100, 115, 35, 1.2, 4.2, Math.PI / 2, 2, -1));
      keys.push([6.1, 170, 150], [7.5, 290, 150]);
      return {
        dur: 7.5,
        boats: [{ name: 'You', color: YOU, you: true, keys }],
        captions: [
          [0, 'After a foul, get clear of the other boats…'],
          [1.2, '…and make <b>two full turns</b> the same way.'],
          [2.4, 'Each turn takes you through the wind (a <b>tack</b>) and through downwind (a <b>gybe</b>).'],
          [5.8, 'Two turns done: you are back in the race.'],
        ],
      };
    }
    case 'windward':
      return {
        dur: 8,
        boats: [
          { name: 'Puffin', color: PUFFIN, keys: [[0, 300, 160], [2, 230, 160], [3.4, 184, 144], [4.8, 142, 116], [6, 108, 110], [8, 40, 112]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 296, 114], [2, 226, 114], [3.4, 180, 98], [4.8, 138, 68], [6, 104, 62], [8, 36, 64]] },
        ],
        captions: [
          [0, 'Same tack, overlapped: you are the <b>windward</b> boat, Puffin is <b>leeward</b>.'],
          [2, 'Puffin <b>luffs</b> (heads up) — slowly, giving you room.'],
          [3.4, 'Windward keeps clear: <b>head up with her</b> and keep your distance.'],
        ],
      };
    case 'astern':
      return {
        dur: 8,
        boats: [
          { name: 'Tern', color: TERN, keys: [[0, 205, 37], [8, 140, 197]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 226, -14], [2.2, 193, 40], [3.6, 157, 86], [5, 136, 134], [6.4, 118, 185], [8, 101, 228]] },
        ],
        captions: [
          [0, 'You are <b>clear astern</b> of Tern and faster: you must not hit her.'],
          [2.2, 'Steer to one side <b>early</b>, before you catch her.'],
          [3.8, 'Overlapped to windward, you are now the <b>windward</b> boat: keep clear while you pass.'],
        ],
      };
    case 'downwind':
      return {
        dur: 8,
        boats: [
          { name: 'Skua', color: SKUA, keys: [[0, 196, 14], [8, 136, 200]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 70, 8], [2, 96, 42], [3, 122, 52], [4, 152, 62], [5.2, 174, 98], [6.6, 192, 145], [8, 206, 198]] },
        ],
        captions: [
          [0, 'Downwind, your tack is the side <b>opposite your boom</b>: yours is on the right → <b>port</b>. Skua\'s is on the left → <b>starboard</b>.'],
          [2.2, 'Port keeps clear: <b>head up</b> and pass <b>behind</b> her…'],
          [5, '…then bear away again once you are clear.'],
        ],
      };
    case 'dirtyAir':
      return {
        dur: 8,
        boats: [
          { name: 'Gull', color: GULL, shadow: true, keys: [[0, 210, 150], [8, 50, -10]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 226, 226], [2.4, 190, 190], [3.2, 182, 178], [3.8, 190, 166], [5.5, 232, 124], [8, 296, 60]] },
        ],
        captions: [
          [0, 'Behind and to leeward of Gull you sail in her <b>wind shadow</b> — less wind, less speed.'],
          [2.6, '<b>Tack away</b> into clear air…'],
          [4.4, '…and you are fast again. (Seen from above, the shadow lies downwind of her sail.)'],
        ],
      };
    case 'markRoom':
      return {
        dur: 8.5,
        marks: [[214, 150]],
        zone: 68,
        boats: [
          { name: 'Petrel', color: PETREL, keys: [[0, 70, 20], [2.4, 160, 118], [3.2, 196, 166], [3.9, 220, 174], [4.6, 240, 152], [5.4, 262, 128], [6.6, 300, 88], [8.5, 350, 36]] },
          { name: 'You', color: YOU, you: true, keys: [[0, 46, 44], [2.6, 140, 140], [3.8, 168, 176], [4.9, 200, 200], [5.7, 228, 190], [6.5, 248, 170], [7.4, 270, 148], [8.5, 298, 120]] },
        ],
        captions: [
          [0, 'Overlapped when you reach the <b>zone</b> (3 boat lengths): Petrel is <b>inside</b>.'],
          [2.6, 'The outside boat gives <b>mark-room</b>: ease off and let her round first…'],
          [5, '…then go round close behind her: <b>wide in, tight out</b>.'],
        ],
      };
    case 'start':
      return {
        dur: 9,
        lines: [{ a: [60, 96], b: [262, 96], label: 'START' }],
        boats: [
          { name: 'Gull', color: GULL, keys: [[0, 160, 150, 315], [1.8, 160, 150, 315], [3.2, 134, 122], [4.4, 108, 92], [5, 100, 80], [5.8, 94, 90], [6.4, 102, 108], [7, 100, 120], [8, 100, 110], [9, 88, 84]], tag: (t) => (t > 4.3 && t < 6.2 ? 'OCS' : null) },
          { name: 'You', color: YOU, you: true, keys: [[0, 230, 180, 315], [3.1, 230, 180, 315], [4.3, 206, 156], [5.4, 160, 104], [6.2, 144, 86], [9, 80, 20]] },
        ],
        captions: [
          [0, 'Before GO, stay <b>behind the line</b> — a few lengths back, sails eased.'],
          [3.1, 'Time it: sheet in and build speed to hit the line <b>at GO</b>.'],
          [4.3, 'Gull crossed <b>before GO</b>: she is OCS (on the course side)…'],
          [5.4, '<b>GO!</b> You cross at full speed. Gull must dip back behind the line and start again.'],
        ],
      };
  }
}

// ---------------------------------------------------------------------------- rendering

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Looping animated diagram for a lesson's rule. Stops itself when removed from the page. */
export function lessonDemo(rule: LessonRule): HTMLDivElement {
  const demo = demoFor(rule);
  const wrap = document.createElement('div');
  wrap.className = 'lesson-demo';
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}` });
  wrap.append(svg);
  const cap = document.createElement('div');
  cap.className = 'cap';
  wrap.append(cap);

  svg.append(el('rect', { width: W, height: H, rx: 14, fill: '#cdebf2' }));
  // ripples
  const rip = el('g', { stroke: '#b4dde8', 'stroke-width': 1.4, fill: 'none', 'stroke-linecap': 'round' });
  for (let i = 0; i < 16; i++) {
    const x = (i * 83) % W, y = (i * 47 + 20) % H;
    rip.append(el('path', { d: `M${x} ${y} q6 -3 12 0 t12 0` }));
  }
  svg.append(rip);
  // wind arrow
  const wind = el('g', { transform: 'translate(22,16)' });
  wind.innerHTML = `<rect x="-14" y="-10" width="28" height="44" rx="9" fill="#fff" opacity="0.85"/>
    <path d="M0 -4 L0 18" stroke="#12455c" stroke-width="3" stroke-linecap="round"/><path d="M-6 14 L0 24 L6 14Z" fill="#12455c"/>
    <text y="32" text-anchor="middle" font-family="Nunito" font-weight="800" font-size="7" fill="#4b7486">WIND</text>`;
  const shadows = el('g');
  svg.append(shadows);
  for (const L of demo.lines ?? []) {
    svg.append(el('line', { x1: L.a[0], y1: L.a[1], x2: L.b[0], y2: L.b[1], stroke: '#fff', 'stroke-width': 3, 'stroke-dasharray': '8 6' }));
    svg.append(el('circle', { cx: L.a[0], cy: L.a[1], r: 5, fill: '#ffd23f', stroke: '#2b2f3a', 'stroke-width': 1.5 }));
    svg.append(el('rect', { x: L.b[0] - 5, y: L.b[1] - 12, width: 10, height: 24, rx: 4, fill: '#fff', stroke: '#9aa5b1' }));
    if (L.label) {
      const t = el('text', { x: (L.a[0] + L.b[0]) / 2, y: L.a[1] - 7, 'text-anchor': 'middle', 'font-family': 'Nunito', 'font-weight': 800, 'font-size': 9, fill: '#fff' });
      t.textContent = L.label;
      svg.append(t);
    }
  }
  for (const [x, y] of demo.marks ?? []) {
    if (demo.zone) svg.append(el('circle', { cx: x, cy: y, r: demo.zone, fill: 'rgba(255,255,255,0.18)', stroke: '#fff', 'stroke-width': 1.6, 'stroke-dasharray': '5 5' }));
    svg.append(el('circle', { cx: x, cy: y, r: 6.5, fill: '#ff7a45', stroke: '#fff', 'stroke-width': 2 }));
  }
  const trails = el('g', { fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.55 });
  svg.append(trails);
  const parts = demo.boats.map((b) => {
    const trail = el('polyline', { stroke: b.you ? '#fff' : '#e8f6fa', 'stroke-dasharray': '3 4' });
    trails.append(trail);
    const g = el('g');
    const body = el('g');
    body.append(el('path', { d: 'M0 -13 C5 -8 6 0 5 11 L-5 11 C-6 0 -5 -8 0 -13Z', fill: '#fff', stroke: b.you ? '#12455c' : '#5c7a86', 'stroke-width': b.you ? 2 : 1.4 }));
    const sail = el('path', { fill: b.color, stroke: '#12455c', 'stroke-width': 1, opacity: 0.95 });
    body.append(sail);
    g.append(body);
    const badge = el('g');
    const bc = el('circle', { r: 6.5, stroke: '#fff', 'stroke-width': 1.5 });
    const bt = el('text', { y: 3, 'text-anchor': 'middle', 'font-family': 'Fredoka', 'font-weight': 600, 'font-size': 8.5, fill: '#fff' });
    badge.append(bc, bt);
    const name = el('text', { 'text-anchor': 'middle', 'font-family': 'Fredoka', 'font-weight': 600, 'font-size': 9, fill: '#12455c', stroke: '#fff', 'stroke-width': 3, 'paint-order': 'stroke' });
    name.textContent = b.name;
    g.append(badge, name);
    svg.append(g);
    const shadow = b.shadow ? el('path', { fill: 'rgba(11,47,69,0.18)' }) : null;
    if (shadow) shadows.append(shadow);
    return { b, g, body, sail, badge, bc, bt, name, trail, shadow };
  });
  svg.append(wind);

  let capIdx = -1;
  const t0 = performance.now();
  const frame = () => {
    if (!wrap.isConnected && performance.now() - t0 > 1000) return; // removed: stop
    const total = demo.dur + 1.2;
    const t = Math.min(demo.dur, ((performance.now() - t0) / 1000) % total);
    for (const p of parts) {
      const [x, y] = posAt(p.b.keys, t);
      const hd = headingAt(p.b.keys, t);
      const boom = boomFor(hd);
      p.g.setAttribute('transform', `translate(${f1(x)},${f1(y)})`);
      p.body.setAttribute('transform', `rotate(${f1(hd)})`);
      // sail: mast near the bow, boom out to one side, belly to leeward
      const bl = 15, br = boom * DEG;
      const ex = Math.sin(br) * bl, ey = -5 + Math.cos(br) * bl;
      const bx = Math.sign(boom || 1) * 5;
      p.sail.setAttribute('d', `M0 -5 Q${f1(ex / 2 + bx)} ${f1((ey - 5) / 2)} ${f1(ex)} ${f1(ey)} L0 -5Z`);
      // tack badge: the side opposite the boom (S = boom on the left)
      const tag = p.b.tag?.(t) ?? (Math.abs(boom) < 4 ? '–' : boom < 0 ? 'S' : 'P');
      p.bc.setAttribute('fill', tag === 'S' ? '#2fbf71' : tag === 'P' ? '#ff4d4d' : tag === 'OCS' ? '#b8361a' : '#9aa5b1');
      p.bc.setAttribute('r', tag === 'OCS' ? '9' : '6.5');
      p.bt.setAttribute('font-size', tag === 'OCS' ? '7' : '8.5');
      p.bt.textContent = tag;
      p.badge.setAttribute('transform', 'translate(13,-10)');
      p.name.setAttribute('y', '24');
      // trail
      const pts: string[] = [];
      for (let k = 12; k >= 0; k--) {
        const tt = t - k * 0.15;
        if (tt < 0) continue;
        const [px, py] = posAt(p.b.keys, tt);
        pts.push(`${f1(px)},${f1(py)}`);
      }
      p.trail.setAttribute('points', pts.join(' '));
      if (p.shadow) {
        // wedge downwind (down the picture), skewed back along the apparent wind
        const fx = Math.sin(hd * DEG), fy = -Math.cos(hd * DEG);
        const ax0 = -fx * 0.25, ay0 = 1 - fy * 0.25;
        const al = Math.hypot(ax0, ay0);
        const ax = ax0 / al, ay = ay0 / al;
        const px = -ay, py = ax;
        const len = 120;
        p.shadow.setAttribute('d', `M${f1(x + px * 8)} ${f1(y + py * 8)} L${f1(x + ax * len + px * 38)} ${f1(y + ay * len + py * 38)} L${f1(x + ax * len - px * 38)} ${f1(y + ay * len - py * 38)} L${f1(x - px * 8)} ${f1(y - py * 8)}Z`);
      }
    }
    let ci = 0;
    for (let i = 0; i < demo.captions.length; i++) if (t >= demo.captions[i][0]) ci = i;
    if (ci !== capIdx) {
      capIdx = ci;
      cap.innerHTML = demo.captions[ci][1];
      cap.classList.remove('in');
      void cap.offsetWidth;
      cap.classList.add('in');
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return wrap;
}
