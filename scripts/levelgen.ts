/**
 * Authoring helper: builds the level JSON files in src/levels/data/.
 * The JSON files are the source of truth for the game — this script just
 * makes it easier to lay out shores/islands. Run:  npm run levels
 * (re-running overwrites the JSON but keeps existing par times; run
 * `npm run sim -- --write` to recompute them after changing a course).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { rng } from '../src/core/math';
import type { LandPiece, Lesson, LevelData, MarkData, VenueFile, VenueId } from '../src/levels/types';

const R = (n: number) => Math.round(n);

function island(cx: number, cy: number, rx: number, ry: number, seed: number, n = 9, kind: LandPiece['kind'] = 'land', trees = 1): LandPiece {
  const r = rng(seed);
  const pts: number[] = [];
  const rot = r.range(0, Math.PI);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const k = r.range(0.78, 1.18);
    const x = Math.cos(a) * rx * k, y = Math.sin(a) * ry * k;
    pts.push(R(cx + x * Math.cos(rot) - y * Math.sin(rot)), R(cy + x * Math.sin(rot) + y * Math.cos(rot)));
  }
  return { pts, kind, trees };
}

/** Wobbly shoreline along one side of the bounds. */
function shore(side: 'n' | 's' | 'w' | 'e', b: [number, number, number, number], seed: number, wobble = 90, step = 320, depth = 900, trees = 1): LandPiece {
  const r = rng(seed);
  const [bx, by, bw, bh] = b;
  const pts: number[] = [];
  const pad = 600;
  if (side === 'n' || side === 's') {
    const y0 = side === 'n' ? by : by + bh;
    const out = side === 'n' ? -depth : depth;
    const xs: number[] = [];
    for (let x = bx - pad; x <= bx + bw + pad; x += step) xs.push(x);
    if (side === 's') xs.reverse();
    pts.push(R(xs[0]), R(y0 + out));
    for (const x of xs) pts.push(R(x), R(y0 + r.range(-wobble, wobble) + (side === 'n' ? 40 : -40)));
    pts.push(R(xs[xs.length - 1]), R(y0 + out));
  } else {
    const x0 = side === 'w' ? bx : bx + bw;
    const out = side === 'w' ? -depth : depth;
    const ys: number[] = [];
    for (let y = by - pad; y <= by + bh + pad; y += step) ys.push(y);
    if (side === 'e') ys.reverse();
    pts.push(R(x0 + out), R(ys[0]));
    for (const y of ys) pts.push(R(x0 + r.range(-wobble, wobble) + (side === 'w' ? 40 : -40)), R(y));
    pts.push(R(x0 + out), R(ys[ys.length - 1]));
  }
  // The generator builds polygons whose winding may be either way; that's fine.
  return { pts, kind: 'land', trees };
}

const frame = (b: [number, number, number, number], seed: number, sides = 'nswe', wobble = 90) =>
  sides.split('').map((s, i) => shore(s as 'n', b, seed + i * 13, wobble));

const M = (x: number, y: number, round: 'port' | 'starboard' = 'port'): MarkData => ({ x, y, round });

// ----------------------------------------------------------------------------
// Regatta course builders. Positions are given in a wind frame:
//   u = distance upwind of the origin, a = distance to the right (facing upwind).
// ----------------------------------------------------------------------------
type P2 = [number, number];
type Frame = (a: number, u: number) => P2;
function windFrame(ox: number, oy: number, windFrom: number): Frame {
  const f = (windFrom * Math.PI) / 180;
  const ux = Math.sin(f), uy = -Math.cos(f); // upwind
  const rx = Math.cos(f), ry = Math.sin(f); // right of upwind
  return (a, u) => [R(ox + ux * u + rx * a), R(oy + uy * u + ry * a)];
}
const mk = (p: P2, round: 'port' | 'starboard' = 'port', label?: string): MarkData => ({ x: p[0], y: p[1], round, ...(label ? { label } : {}) });
const gate = (a: P2, b: P2, label?: string): MarkData => ({ x: a[0], y: a[1], round: 'port', gate: b, ...(label ? { label } : {}) });

interface CourseParts {
  start: { a: P2; b: P2 };
  finish?: { a: P2; b: P2 };
  marks: MarkData[];
  boat: { x: number; y: number; heading: number };
  courseName: string;
}

/** Start line across the wind at u = 0 (committee boat on the right), boat waiting below it on starboard. */
function startLine(F: Frame, windFrom: number, w = 480, bias = 0): Pick<CourseParts, 'start' | 'boat'> {
  const [bx, by] = F(-60 + bias, -110);
  return { start: { a: F(w / 2 + bias, 0), b: F(-w / 2 + bias, 0) }, boat: { x: bx, y: by, heading: (windFrom + 310) % 360 } };
}

/** Windward–leeward ("sausage") with a leeward gate; finish back through the start line. */
function windwardLeeward(F: Frame, windFrom: number, L: number, laps = 1): CourseParts {
  const m1 = mk(F(0, L), 'port', '1');
  const g = gate(F(-125, 240), F(125, 240), '2');
  const marks = [m1];
  for (let i = 1; i < laps + 1; i++) marks.push(g, m1);
  return { ...startLine(F, windFrom), marks, courseName: `Windward–Leeward${laps > 1 ? ` · ${laps} laps` : ''}` };
}

/** Triangle + windward: S – 1 – 2 – 3 – 1 – Finish (downwind through the start line). */
function triangle(F: Frame, windFrom: number, L: number): CourseParts {
  const m1 = mk(F(0, L), 'port', '1');
  return {
    ...startLine(F, windFrom),
    marks: [m1, mk(F(-0.62 * L, 0.58 * L), 'port', '2'), mk(F(0, 0.16 * L), 'port', '3'), m1],
    courseName: 'Triangle',
  };
}

/** Olympic-style trapezoid. Outer: S–1–2–3s/3p–2–3p–F. Inner: S–1–4s/4p–1–2–3p–F. Reaching finish. */
function trapezoid(F: Frame, windFrom: number, L: number, loop: 'inner' | 'outer'): CourseParts {
  const m1 = mk(F(0, L), 'port', '1');
  const m2 = mk(F(-0.56 * L, 0.84 * L), 'port', '2');
  const g3 = gate(F(-0.56 * L - 120, 0.2 * L), F(-0.56 * L + 120, 0.2 * L), '3');
  const m3p = mk(F(-0.56 * L + 120, 0.2 * L), 'port', '3p');
  const g4 = gate(F(-120, 0.24 * L), F(120, 0.24 * L), '4');
  const marks = loop === 'outer' ? [m1, m2, g3, m2, m3p] : [m1, g4, m1, m2, m3p];
  return {
    ...startLine(F, windFrom, 460, 70),
    finish: { a: F(-0.3 * L, 0.06 * L), b: F(-0.3 * L, 0.3 * L) },
    marks,
    courseName: `Trapezoid · ${loop === 'outer' ? 'Outer' : 'Inner'} loop`,
  };
}

/** Bounds that comfortably contain a course. */
function boundsFor(c: { start?: { a: P2; b: P2 }; finish?: { a: P2; b: P2 }; marks: MarkData[]; boat: { x: number; y: number } }, pad = 480): [number, number, number, number] {
  const pts: P2[] = [[c.boat.x, c.boat.y]];
  if (c.start) pts.push(c.start.a, c.start.b);
  if (c.finish) pts.push(c.finish.a, c.finish.b);
  for (const m of c.marks) { pts.push([m.x, m.y]); if (m.gate) pts.push(m.gate); }
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad;
  return [R(x0), R(y0), R(Math.max(...xs) + pad - x0), R(Math.max(...ys) + pad - y0)];
}

function lvl(venue: VenueId, n: number, d: Omit<LevelData, 'id' | 'venue' | 'seed' | 'par'> & { par?: number }): LevelData {
  // par: explicit (drills) or kept from the existing JSON (see writeAll); `npm run sim -- --write` recomputes.
  return { id: `${venue}-${n}`, venue, seed: 1000 * (['lake', 'estuary', 'sea', 'cape', 'school'].indexOf(venue) + 1) + n * 17, par: d.par ?? NaN, ...d };
}

// ----------------------------------------------------------------------------
// 1. SHELTERED LAKE — sunny morning, light breeze: the basics, one at a time
// ----------------------------------------------------------------------------
const lake: LevelData[] = [];
{
  const b: [number, number, number, number] = [-1300, -1700, 2600, 2200];
  lake.push(lvl('lake', 1, {
    name: 'Tacking',
    blurb: 'Lesson 1: turn through the wind. Do three tacks.',
    bounds: b,
    wind: { from: 0, speed: 0.9, gusts: { strength: 0.18, interval: 9 } },
    land: [...frame(b, 11), island(-950, -1150, 120, 90, 5)],
    marks: [],
    boat: { x: 0, y: 200, heading: 310 },
    objective: { kind: 'tacks', count: 3 },
    par: 24,
    tips: [
      'Steer with A / D (or ← →). Trim the sail with W / S (or ↑ ↓).',
      "You can't sail straight into the wind — that's the red NO-GO wedge on the wind dial.",
      'To TACK, steer toward the wind and keep turning until the bow passes through it and the sail fills on the other side.',
      'Speed is steering: a fast boat swings through a tack, a slow one stalls "in irons".',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-1300, -1700, 2600, 2400];
  lake.push(lvl('lake', 2, {
    name: 'Gybing',
    blurb: 'Lesson 2: turn your stern through the wind. Do three gybes.',
    bounds: b,
    wind: { from: 0, speed: 0.95, gusts: { strength: 0.2, interval: 8 } },
    land: [...frame(b, 21), island(980, 300, 110, 80, 9)],
    marks: [],
    boat: { x: 0, y: -1250, heading: 150 },
    objective: { kind: 'gybes', count: 3 },
    par: 22,
    tips: [
      'Sail AWAY from the wind with the sheet eased right out (S / ↓) — the boom nearly square.',
      'To GYBE, keep turning until the STERN passes through the wind. The boom swings across fast!',
      'Pull the sheet in a little (W) just before the gybe to keep the swing controlled, then ease out again.',
    ],
  }));
}
{
  const F = windFrame(0, 0, 0);
  const c = {
    start: { a: F(240, 0), b: F(-240, 0) },
    finish: { a: F(-760, 300), b: F(-760, 560) },
    marks: [mk(F(260, 680), 'port'), mk(F(-220, 280), 'starboard')],
    boat: { x: -60, y: 110, heading: 310 },
  };
  const b = boundsFor(c);
  lake.push(lvl('lake', 3, {
    name: 'Rounding Marks',
    blurb: 'Lesson 3: start, then round buoys on the correct side.',
    bounds: b,
    wind: { from: 0, speed: 1.0, gusts: { strength: 0.25, interval: 8 } },
    land: [...frame(b, 31), island(b[0] + b[2] - 260, b[1] + 300, 110, 80, 3)],
    ...c,
    courseName: 'Slalom',
    laylines: true,
    tips: [
      'START SEQUENCE: you get 15 seconds. Be just BEHIND the dashed start line at GO, then cross it at full speed.',
      'Over the line before GO? You are OCS (over early): go back behind the line and cross again.',
      'PORT rounding: keep the buoy on your LEFT. STARBOARD: keep it on your RIGHT. The arrow at each buoy shows the way.',
      'Mark 1 is upwind: zig-zag up to it, using the dashed laylines to know when to tack.',
      'Finish through the green line on the left.',
    ],
  }));
}
{
  // Reaching slalom: every leg is a fast reach, alternating gybes at the marks.
  const F = windFrame(0, 0, 0);
  const c = {
    start: { a: F(0, 220), b: F(0, -220) },
    finish: { a: F(-470, -900), b: F(-470, -1140) },
    marks: [mk(F(560, -260), 'starboard'), mk(F(-560, -520), 'port'), mk(F(560, -780), 'starboard')],
    boat: { x: -110, y: 0, heading: 100 },
  };
  const b = boundsFor(c);
  lake.push(lvl('lake', 4, {
    name: 'Power Reach',
    blurb: 'Lesson 4: reaching is fastest. Feel the power zone.',
    bounds: b,
    wind: { from: 0, speed: 1.0, gusts: { strength: 0.4, interval: 7 } },
    land: [...frame(b, 41)],
    ...c,
    courseName: 'Reaching slalom',
    laylines: false,
    tips: [
      'Sailing ACROSS the wind — a reach — is the fastest point of sail: the green POWER arcs on the wind dial.',
      'Trim until the POWER badge lights up on your speed. Each mark here is a gybe — keep it smooth.',
      'Dark rippled patches are GUSTS: more speed, but more heel. Hold SPACE to HIKE OUT.',
    ],
  }));
}
{
  const F = windFrame(0, 0, 0);
  const c = windwardLeeward(F, 0, 950, 1);
  const b = boundsFor(c, 560);
  lake.push(lvl('lake', 5, {
    name: 'Lake Cup',
    blurb: 'Your first race: two rivals, a windward mark and a leeward gate.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 5, shiftPeriod: 40, gusts: { strength: 0.48, interval: 6 } },
    land: [...frame(b, 51), island(b[0] + 200, b[1] + 320, 120, 150, 15), island(b[0] + b[2] - 170, b[1] + b[3] - 420, 90, 80, 16)],
    ...c,
    laylines: true,
    rivals: 2,
    rivalSkill: [0.42, 0.6],
    goalPlace: 2,
    tips: [
      'Your first race! Finish in the TOP TWO for the race star.',
      'RIGHT OF WAY: a boat on STARBOARD tack (wind over its right side) has right of way over PORT tack. Hit a boat you should have avoided and you owe 2 penalty turns.',
      'Up to mark 1, then down through the GATE — sail between the two buoys — back up to 1 and finish through the start line.',
      'The small map (top right) shows the whole course. Tap it to hide.',
    ],
  }));
}

// ----------------------------------------------------------------------------
// 2. RIVER ESTUARY — golden hour, wind shifts and current
// ----------------------------------------------------------------------------
const estuary: LevelData[] = [];
function riverBanks(b: [number, number, number, number], seed: number, northY: number, southY: number, amp = 120): LandPiece[] {
  const r = rng(seed);
  const [bx, , bw] = b;
  const n: number[] = [], s: number[] = [];
  const x0 = bx - 700, x1 = bx + bw + 700;
  n.push(x0, northY - 1100);
  s.push(x1, southY + 1100);
  for (let x = x0; x <= x1; x += 300) n.push(R(x), R(northY + Math.sin(x * 0.0015 + seed) * amp + r.range(-50, 50)));
  for (let x = x1; x >= x0; x -= 300) s.push(R(x), R(southY + Math.sin(x * 0.0013 + seed * 2) * amp + r.range(-50, 50)));
  n.push(x1, northY - 1100);
  s.push(x0, southY + 1100);
  return [{ pts: n, kind: 'land', trees: 1.2 }, { pts: s, kind: 'land', trees: 1.2 }];
}
{
  const b: [number, number, number, number] = [-1300, -1250, 2600, 1950];
  const F = windFrame(-150, 330, 0);
  estuary.push(lvl('estuary', 1, {
    name: 'Ebb Tide',
    blurb: 'Windward–leeward across the tide. Aim upstream.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 5, shiftPeriod: 45, gusts: { strength: 0.35, interval: 8 } },
    current: [{ a: [-1900, -250], b: [2000, -250], width: 1300, speed: 30 }],
    land: [...riverBanks(b, 3, -1180, 560)],
    ...windwardLeeward(F, 0, 900, 1),
    laylines: true,
    tips: [
      'The river flows from left to right (watch the drifting foam) and carries you downstream.',
      'Point upstream of the marks so the current sweeps you onto them.',
      'Downwind, sail through the GATE — between the two buoys.',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-1300, -1450, 2600, 2150];
  const F = windFrame(0, 380, 0);
  estuary.push(lvl('estuary', 2, {
    name: 'Shifty Breeze',
    blurb: 'Two laps while the wind swings. Tack on the headers.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 15, shiftPeriod: 28, gusts: { strength: 0.35, interval: 8 } },
    current: [{ a: [-1900, -450], b: [2000, -450], width: 900, speed: 22 }],
    land: [...riverBanks(b, 7, -1380, 600, 90)],
    ...windwardLeeward(F, 0, 1000, 2),
    laylines: true,
    tips: [
      'The wind direction shifts back and forth here. Watch the wind dial.',
      'If the wind swings ahead of you (a header), tack: the new tack is now favoured.',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-1800, -800, 3400, 1350];
  estuary.push(lvl('estuary', 3, {
    name: 'Upstream',
    blurb: 'Run against the tide, beat back with it.',
    bounds: b,
    wind: { from: 75, speed: 1.0, shiftAmp: 10, shiftPeriod: 35 },
    current: [{ a: [-2400, -100], b: [2400, -100], width: 900, speed: 36 }],
    land: [...riverBanks(b, 11, -720, 470, 80), island(-320, -420, 150, 55, 33, 8, 'marsh')],
    start: { a: [900, -360], b: [900, 160] },
    marks: [M(-1200, -60, 'starboard')],
    boat: { x: 1010, y: -60, heading: 260 },
    laylines: true,
    tips: ['Upstream is downwind today — the tide is against you. Hug the bank where the current is weaker.'],
  }));
}
{
  const b: [number, number, number, number] = [-1300, -1200, 2600, 1800];
  estuary.push(lvl('estuary', 4, {
    name: 'Sandbars',
    blurb: 'Thread the marshy banks.',
    bounds: b,
    wind: { from: 340, speed: 1.05, shiftAmp: 12, shiftPeriod: 32, gusts: { strength: 0.4, interval: 8 } },
    current: [{ a: [-2000, -300], b: [2000, -300], width: 700, speed: 30 }],
    land: [
      ...riverBanks(b, 17, -1120, 520, 100),
      island(-420, -380, 220, 80, 41, 9, 'marsh'),
      island(520, -620, 200, 70, 42, 9, 'marsh'),
    ],
    start: { a: [260, 300], b: [-220, 300] },
    marks: [M(-700, -860, 'starboard'), M(840, -300, 'starboard')],
    boat: { x: 0, y: 400, heading: 300 },
    laylines: true,
  }));
}
{
  const b: [number, number, number, number] = [-1450, -1500, 2900, 2250];
  const F = windFrame(150, 420, 10);
  estuary.push(lvl('estuary', 5, {
    name: 'Golden Regatta',
    blurb: 'A classic triangle against two rivals, with tide and shifts.',
    bounds: b,
    wind: { from: 10, speed: 1.05, shiftAmp: 12, shiftPeriod: 30, gusts: { strength: 0.48, interval: 7 } },
    current: [{ a: [-2000, -450], b: [2000, -450], width: 1000, speed: 26 }],
    land: [...riverBanks(b, 23, -1430, 640, 90), island(1050, 300, 140, 60, 51, 8, 'marsh')],
    ...triangle(F, 10, 1000),
    laylines: false,
    rivals: 2,
    rivalSkill: [0.62, 0.78],
  }));
}

// ----------------------------------------------------------------------------
// 3. OPEN SEA — overcast, big gusts, swell
// ----------------------------------------------------------------------------
const sea: LevelData[] = [];
{
  const b: [number, number, number, number] = [-1300, -1100, 2800, 1900];
  sea.push(lvl('sea', 1, {
    name: 'Swell',
    blurb: 'Surf the waves downwind.',
    bounds: b,
    wind: { from: 30, speed: 1.1, gusts: { strength: 0.55, interval: 7 } },
    waves: 0.9,
    land: [island(-900, -700, 120, 90, 61, 8, 'rock'), island(1150, 400, 90, 70, 62, 7, 'rock')],
    start: { a: [-150, -300], b: [-150, 260] },
    marks: [M(850, 200, 'port'), M(400, -700, 'port')],
    boat: { x: -260, y: 0, heading: 120 },
    laylines: false,
    tips: ['Swell rolls downwind. Sailing downwind on a wave face gives you a surf boost.'],
  }));
}
{
  const F = windFrame(0, 0, 0);
  const c = windwardLeeward(F, 0, 1050, 1);
  const b = boundsFor(c, 600);
  sea.push(lvl('sea', 2, {
    name: 'Gust Lines',
    blurb: 'Strong, frequent gusts on a windward–leeward. Ease, hike, survive.',
    bounds: b,
    wind: { from: 0, speed: 1.1, shiftAmp: 6, shiftPeriod: 40, gusts: { strength: 0.72, interval: 4.5 } },
    waves: 0.7,
    land: [island(-820, -1150, 100, 80, 71, 7, 'rock')],
    ...c,
    laylines: false,
    tips: ['Look upwind for dark patches: steer into gusts on the beat, ride them downwind.'],
  }));
}
{
  const b: [number, number, number, number] = [-1300, -1600, 2700, 2200];
  sea.push(lvl('sea', 3, {
    name: 'Rocky Passage',
    blurb: 'Weave through the skerries.',
    bounds: b,
    wind: { from: 350, speed: 1.1, shiftAmp: 8, shiftPeriod: 36, gusts: { strength: 0.62, interval: 6 } },
    waves: 0.9,
    land: [
      island(-200, -700, 140, 110, 81, 8, 'rock'),
      island(450, -1050, 110, 90, 82, 8, 'rock'),
      island(700, -350, 90, 70, 83, 7, 'rock'),
      island(-850, -1200, 150, 120, 84, 8, 'rock'),
    ],
    start: { a: [260, 220], b: [-260, 220] },
    marks: [M(-560, -900, 'starboard'), M(980, -880, 'starboard'), M(260, -300, 'starboard')],
    boat: { x: 0, y: 330, heading: 300 },
    laylines: false,
  }));
}
{
  const F = windFrame(0, 0, 20);
  const c = trapezoid(F, 20, 1050, 'outer');
  const b = boundsFor(c, 600);
  sea.push(lvl('sea', 4, {
    name: 'Outer Loop',
    blurb: 'Olympic trapezoid, outer loop. Long reaches in big waves.',
    bounds: b,
    wind: { from: 20, speed: 1.15, shiftAmp: 8, shiftPeriod: 40, gusts: { strength: 0.66, interval: 5.5 } },
    waves: 1.1,
    land: [island(b[0] + 150, b[1] + 250, 130, 100, 91, 8, 'rock'), island(b[0] + b[2] - 150, b[1] + b[3] - 200, 110, 90, 92, 7, 'rock')],
    ...c,
    laylines: false,
    tips: [
      'Trapezoid, outer loop: up to 1, reach to 2, down through gate 3, back up to 2, round 3p, then reach to the finish.',
      'The reach from 1 to 2 is in the power zone: trim hard and hike!',
    ],
  }));
}
{
  const F = windFrame(0, 0, 0);
  const c = trapezoid(F, 0, 1050, 'inner');
  const b = boundsFor(c, 600);
  sea.push(lvl('sea', 5, {
    name: 'Inner Loop',
    blurb: 'Trapezoid, inner loop, against two rivals in a building sea.',
    bounds: b,
    wind: { from: 0, speed: 1.15, shiftAmp: 9, shiftPeriod: 34, gusts: { strength: 0.75, interval: 5 } },
    waves: 1.2,
    land: [island(b[0] + 140, b[1] + 220, 110, 90, 101, 8, 'rock'), island(b[0] + b[2] - 160, b[1] + 260, 100, 80, 102, 7, 'rock')],
    ...c,
    laylines: false,
    rivals: 2,
    rivalSkill: [0.72, 0.86],
    tips: ['Trapezoid, inner loop: up to 1, down through gate 4, back up to 1, reach to 2, down to 3p, then reach to the finish.'],
  }));
}

// ----------------------------------------------------------------------------
// 4. STORMY CAPE — dusk storm, everything plus rival boats
// ----------------------------------------------------------------------------
const cape: LevelData[] = [];
const capeLand = (seed: number, extra: LandPiece[] = []): LandPiece[] => [
  {
    pts: [-3200, -3000, -1150, -2600, -1000, -1900, -1180, -1300, -950, -900, -1050, -400, -820, 0, -980, 500, -1150, 1000, -3200, 1400],
    kind: 'land', trees: 0.6,
  },
  island(-700, -1650, 70, 60, seed, 7, 'rock'),
  ...extra,
];
{
  const b: [number, number, number, number] = [-1050, -1550, 2300, 2150];
  const F = windFrame(60, 80, 10);
  cape.push(lvl('cape', 1, {
    name: 'Squall Line',
    blurb: 'Storm racing: windward–leeward against a full-strength fleet.',
    bounds: b,
    wind: { from: 10, speed: 1.15, shiftAmp: 8, shiftPeriod: 35, gusts: { strength: 0.75, interval: 5 } },
    waves: 1.0,
    land: capeLand(111),
    ...windwardLeeward(F, 10, 1050, 1),
    rivals: 2,
    tips: ['These rivals sail hard. Win the race for the gold star.'],
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1600, 2400, 2200];
  cape.push(lvl('cape', 2, {
    name: 'Lighthouse',
    blurb: 'Round the point beneath the lighthouse.',
    bounds: b,
    wind: { from: 30, speed: 1.15, shiftAmp: 10, shiftPeriod: 32, gusts: { strength: 0.75, interval: 5 } },
    waves: 1.1,
    land: capeLand(121, [island(500, -800, 150, 110, 122, 8, 'rock')]),
    start: { a: [300, 200], b: [-300, 200] },
    marks: [M(-640, -1100, 'starboard'), M(1050, -900, 'starboard'), M(400, -100, 'starboard')],
    boat: { x: -40, y: 320, heading: 330 },
    rivals: 3,
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1500, 2500, 2100];
  cape.push(lvl('cape', 3, {
    name: 'Rip Current',
    blurb: 'A rip runs off the headland.',
    bounds: b,
    wind: { from: 0, speed: 1.2, shiftAmp: 10, shiftPeriod: 30, gusts: { strength: 0.8, interval: 5 } },
    waves: 1.1,
    current: [{ a: [-900, -700], b: [1300, -500], width: 600, speed: 38 }],
    land: capeLand(131),
    start: { a: [300, 50], b: [-300, 50] },
    marks: [M(-200, -1150, 'port'), M(900, -620, 'port'), M(100, -150, 'port')],
    courseName: 'Triangle',
    boat: { x: -40, y: 170, heading: 50 },
    rivals: 3,
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1650, 2400, 2250];
  const F = windFrame(280, 60, 0);
  cape.push(lvl('cape', 4, {
    name: 'Shifting Storm',
    blurb: 'Trapezoid inner loop. Big shifts, big gusts, four rivals.',
    bounds: b,
    wind: { from: 0, speed: 1.2, shiftAmp: 17, shiftPeriod: 26, gusts: { strength: 0.85, interval: 4.5 } },
    waves: 1.2,
    land: capeLand(141, [island(1150, -500, 100, 80, 142, 7, 'rock')]),
    ...trapezoid(F, 0, 1050, 'inner'),
    rivals: 4,
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1800, 2700, 2400];
  const F = windFrame(380, 120, 15);
  cape.push(lvl('cape', 5, {
    name: 'Cape Crown',
    blurb: 'The championship: trapezoid outer loop. Everything at once.',
    bounds: b,
    wind: { from: 15, speed: 1.25, shiftAmp: 14, shiftPeriod: 28, gusts: { strength: 0.9, interval: 4.5 } },
    waves: 1.3,
    current: [{ a: [-900, -900], b: [1500, -700], width: 500, speed: 30 }],
    land: capeLand(151, [island(1450, -1300, 110, 90, 152, 7, 'rock')]),
    ...trapezoid(F, 15, 1100, 'outer'),
    rivals: 5,
  }));
}

// ----------------------------------------------------------------------------
// 5. RULES SCHOOL — a club pond with one racing rule or skill per lesson.
//    Steady wind from the north (0°), no gusts or shifts, so the scripted
//    meetings play out the same way every time. Lessons without a start line
//    begin under way ("flying start").
// ----------------------------------------------------------------------------
const school: LevelData[] = [];
const pond = (b: [number, number, number, number], seed: number) => frame(b, seed, 'nswe', 70);
const steady = { from: 0, speed: 0.95, gusts: false as const };
/** Unit vector of a compass heading (deg). */
const dir = (h: number): P2 => [Math.sin((h * Math.PI) / 180), -Math.cos((h * Math.PI) / 180)];
/** A finish line centred at c, `half` long each side, square to heading h. */
const lineAcross = (c: P2, h: number, half: number) => {
  const [dx, dy] = dir(h);
  return { a: [R(c[0] - dy * half), R(c[1] + dx * half)] as P2, b: [R(c[0] + dy * half), R(c[1] - dx * half)] as P2 };
};
function lesson(n: number, d: Omit<LevelData, 'id' | 'venue' | 'seed' | 'par' | 'wind' | 'land'> & { lesson: Lesson; wind?: LevelData['wind']; par?: number }) {
  // par ≈ 1.25 × a clean AI run of the lesson (scratch lessons sim); used by the time-goal lessons
  const par = [31, 24, 17, 20, 18, 42, 32, 36][n - 1];
  school.push(lvl('school', n, { wind: steady, land: pond(d.bounds, 500 + n * 7), laylines: false, par, ...d }));
}

// 1. Port & starboard (rule 10), upwind. You are on port; Gull on starboard is on a collision course.
lesson(1, {
  name: 'Port & Starboard',
  blurb: 'Upwind on port tack, a starboard boat is coming. Keep clear!',
  bounds: [-900, -1350, 2200, 1700],
  finish: { a: [-300, -950], b: [950, -950] },
  marks: [],
  boat: { x: 0, y: 0, heading: 50 },
  courseName: 'Beat to the finish',
  lesson: {
    rule: 'portStarboard',
    rule_text: 'On opposite tacks, the boat on <b>port tack</b> (wind over her left side, boom on the right) must <b>keep clear</b> of the boat on <b>starboard tack</b>. (Rule 10)',
    boats: [{ name: 'Gull', x: 690, y: 0, heading: -50, mode: 'hold' }],
  },
  tips: [
    'You are on PORT tack: the wind comes over your left side. Gull, on STARBOARD tack, has right of way.',
    'Either DUCK: bear away a little and pass behind her stern, then head up again. Or TACK early, well before you meet.',
    'Cross the finish line upwind without touching Gull.',
  ],
});

// 2. Penalty turns (rule 44.2): you start owing two turns.
lesson(2, {
  name: 'Penalty Turns',
  blurb: 'You just hit a boat. Take your two-turns penalty, then finish.',
  bounds: [-900, -1000, 2300, 1700],
  finish: lineAcross([1000, 0], 90, 330),
  marks: [],
  boat: { x: 0, y: 0, heading: 90 },
  courseName: 'Turns, then finish',
  lesson: {
    rule: 'penalty',
    rule_text: 'Broke a rule? Sail <b>well clear</b> of other boats and promptly make <b>two turns</b> in the same direction — each turn includes one <b>tack</b> and one <b>gybe</b>. (Rule 44.2)',
    owed: 2,
    boats: [{ name: 'Gull', x: -60, y: -110, heading: -50, mode: 'hold' }],
  },
  tips: [
    'You owe 2 penalty turns (see the card top left). Steer hard and keep turning the same way.',
    'Each full circle takes you through the wind (a tack) and through downwind (a gybe). Keep some speed or you will stall in irons.',
    'Then cross the finish line. Turns not taken cost 15 s each.',
  ],
});

// 3. Windward keeps clear (rule 11) + a luffing leeward boat (rule 16).
lesson(3, {
  name: 'Windward Boat',
  blurb: 'Side by side on a reach. Puffin is to leeward — and she luffs.',
  bounds: [-1900, -850, 2400, 1400],
  finish: { a: [-1550, -560], b: [-1550, 260] },
  marks: [],
  boat: { x: 28, y: -75, heading: 270 },
  courseName: 'Reach to the finish',
  lesson: {
    rule: 'windward',
    rule_text: 'On the same tack and overlapped, the <b>windward</b> boat (the one nearer the wind) must <b>keep clear</b> of the leeward boat. (Rule 11) The leeward boat may <b>luff</b> (head up), but slowly enough to give you room to respond. (Rule 16)',
    boats: [{ name: 'Puffin', x: 0, y: 0, heading: 270, mode: 'hold', luff: [2.5, 4, 35] }],
  },
  tips: [
    'Both of you are on starboard tack. You are WINDWARD of Puffin, so you keep clear.',
    'When Puffin heads up toward you, head up too (and trim in) to keep your distance.',
    'Reach the finish line without touching her.',
  ],
});

// 4. Clear astern keeps clear (rule 12): overtaking a slower boat on a broad reach.
{
  const h = 200; // starboard broad reach
  const [dx, dy] = dir(h);
  lesson(4, {
    name: 'Overtaking',
    blurb: 'Tern is slower and right in front of you. Get past her cleanly.',
    bounds: [-1100, -650, 1700, 2050],
    finish: lineAcross([R(dx * 1150), R(dy * 1150)], h, 420),
    marks: [],
    boat: { x: R(-dx * 130), y: R(-dy * 130), heading: h },
    courseName: 'Broad reach to the finish',
    lesson: {
      rule: 'astern',
      rule_text: 'A boat <b>clear astern</b> must keep clear of the boat <b>clear ahead</b> on the same tack. (Rule 12) Once you overlap her you are the windward or the leeward boat, and rule 11 applies.',
      beat: 'Tern',
      boats: [{ name: 'Tern', x: 0, y: 0, heading: h, mode: 'hold', perf: 0.72 }],
    },
    tips: [
      'You are clear astern of Tern, so you must not hit her from behind.',
      'Steer to one side well before you catch her. Passing to WINDWARD you become the windward boat and must still keep clear. Passing to LEEWARD gives you right of way — but she must have room to react.',
      'Finish ahead of Tern for the lesson star.',
    ],
  });
}

// 5. Running downwind: your tack is the side opposite your boom (rule 10 + definitions).
lesson(5, {
  name: 'Downwind Tacks',
  blurb: 'Running downwind, which boat has right of way? Look at the booms.',
  bounds: [-1000, -600, 2000, 2100],
  finish: { a: [-650, 1150], b: [650, 1150] },
  marks: [],
  boat: { x: -130, y: 0, heading: 165 },
  courseName: 'Run to the finish',
  lesson: {
    rule: 'downwind',
    rule_text: 'Sailing downwind, your tack is the side <b>opposite your boom</b>. Boom on your <b>right</b> (starboard) side = <b>port tack</b>: keep clear of boats with their boom on the left. (Rule 10 and the definitions)',
    boats: [{ name: 'Skua', x: 130, y: 0, heading: 195, mode: 'hold' }],
  },
  tips: [
    'Your boom is out on the RIGHT, so you are on PORT tack. Skua has her boom on the LEFT: she is on starboard and has right of way.',
    'Keep clear: slow down or steer behind her, or gybe early so you are both on starboard (then the windward boat keeps clear).',
    'Cross the finish line downwind without touching Skua.',
  ],
});

// 6. Dirty air: wind shadow behind and to leeward of another boat. Tactic, not a rule.
lesson(6, {
  name: 'Dirty Air',
  blurb: 'Stuck behind Gull, you are sailing in her wind shadow. Get clear air.',
  bounds: [-1700, -1450, 2700, 1800],
  finish: { a: [-1600, -1100], b: [700, -1100] },
  marks: [],
  boat: { x: 40, y: 130, heading: -50 },
  courseName: 'Beat to the finish',
  lesson: {
    rule: 'dirtyAir',
    rule_text: 'A sail bends and slows the wind behind it. Downwind of another boat — up to about <b>seven boat lengths</b> back along her wind — you sail in her <b>wind shadow</b> ("dirty air") and go slower. <b>Tack away</b> (or bear off) into clear air.',
    shadows: true,
    dirtyMax: 5,
    boats: [{ name: 'Gull', x: 0, y: 0, heading: -50, mode: 'hold', perf: 0.97 }],
  },
  tips: [
    'The dark wedge behind Gull is her wind shadow. Inside it your wind (and speed) drops: watch the wind dial say DIRTY AIR.',
    'Tack onto port to sail out of it. After the tack you are on port tack, so keep clear of starboard boats.',
    'Spend less than 5 seconds in dirty air for the lesson star, then beat to the finish.',
  ],
});

// 7. Mark-room (rule 18): you are the outside boat at the mark.
{
  const h = 135; // port broad reach toward the mark
  const [dx, dy] = dir(h);
  const lx = dy, ly = -dx; // left of heading (toward the mark side)
  const petrel: P2 = [R(lx * 70), R(ly * 70)];
  const mark: P2 = [R(petrel[0] + dx * 650 + lx * 48), R(petrel[1] + dy * 650 + ly * 48)];
  lesson(7, {
    name: 'Mark Room',
    blurb: 'Two boats, one mark. Petrel is on the inside: give her room.',
    bounds: [-700, -900, 2000, 1900],
    marks: [mk(mark, 'port', '1')],
    finish: { a: [mark[0] - 500, mark[1] - 650], b: [mark[0] + 380, mark[1] - 650] },
    boat: { x: 0, y: 0, heading: h },
    courseName: 'Round 1, then beat to the finish',
    lesson: {
      rule: 'markRoom',
      zone: true,
      rule_text: 'When boats are <b>overlapped</b> as the first of them reaches the <b>zone</b> (three boat lengths around the mark), the <b>outside</b> boat must give the <b>inside</b> boat room to sail round the mark. (Rule 18)',
      boats: [{ name: 'Petrel', x: petrel[0], y: petrel[1], heading: h, mode: 'course', skill: 1 }],
    },
    tips: [
      'Round mark 1 keeping it on your LEFT (port), then beat up to the finish line.',
      'Petrel is overlapped on the INSIDE (between you and the mark). The dashed circle is the zone: inside it you must give her room to round.',
      'Ease off and let her round first, then turn in close behind her ("wide in, tight out").',
    ],
  });
}

// 8. The start: OCS (rule 29.1) and timing.
{
  const F = windFrame(0, 0, 0);
  lesson(8, {
    name: 'Perfect Start',
    blurb: 'Cross the line at full speed, just after the gun — not before.',
    bounds: [-900, -1150, 1800, 1550],
    start: { a: F(260, 0), b: F(-260, 0) },
    marks: [mk(F(0, 620), 'port', '1')],
    boat: { x: 0, y: 150, heading: 310 },
    courseName: 'Start – 1 – Finish',
    rivals: 2,
    rivalSkill: [0.55, 0.7],
    lesson: {
      rule: 'start',
      rule_text: 'At the starting signal your whole boat must be <b>behind the start line</b>. If you are over early (OCS) you must sail back to the pre-start side and start again. (Rule 29.1) The best start: on the line, at full speed, right at GO.',
      startWithin: 2,
      boats: [],
    },
    tips: [
      'You have 15 seconds. Hang back a few boat lengths, sails eased, then trim in and go so you reach the line right at GO.',
      'Cross the line within 2 seconds of GO for the lesson star. Over early? Go back behind the line.',
      'Then round mark 1 and finish back through the start line. Do not touch the rivals!',
    ],
  });
}

export const ALL: Record<VenueId, LevelData[]> = { lake, estuary, sea, cape, school };

export function writeAll(dir = new URL('../src/levels/data/', import.meta.url)) {
  for (const [venue, levels] of Object.entries(ALL)) {
    const url = new URL(`${venue}.json`, dir);
    const old = new Map<string, number>();
    if (existsSync(url)) for (const l of (JSON.parse(readFileSync(url, 'utf8')) as VenueFile).levels) old.set(l.id, l.par);
    for (const l of levels) if (Number.isNaN(l.par)) l.par = old.get(l.id) ?? 90;
    const file: VenueFile = { venue: venue as VenueId, levels };
    writeFileSync(new URL(`${venue}.json`, dir), JSON.stringify(file, null, 1) + '\n');
  }
}

if (process.argv[1] && process.argv[1].endsWith('levelgen.ts')) {
  writeAll();
  console.log('wrote level JSON');
}
