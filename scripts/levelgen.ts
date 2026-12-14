/**
 * Authoring helper: builds the level JSON files in src/levels/data/.
 * The JSON files are the source of truth for the game — this script just
 * makes it easier to lay out shores/islands. Run:  npm run levels
 * (it preserves nothing: re-running overwrites the JSON, then run `npm run sim`
 * to recompute par times).
 */
import { writeFileSync } from 'node:fs';
import { rng } from '../src/core/math';
import type { LandPiece, LevelData, MarkData, VenueFile, VenueId } from '../src/levels/types';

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

function lvl(venue: VenueId, n: number, d: Omit<LevelData, 'id' | 'venue' | 'seed' | 'par'> & { par?: number }): LevelData {
  return { id: `${venue}-${n}`, venue, seed: 1000 * (['lake', 'estuary', 'sea', 'cape'].indexOf(venue) + 1) + n * 17, par: d.par ?? 90, ...d };
}

// ----------------------------------------------------------------------------
// 1. SHELTERED LAKE — sunny morning, steady breeze, the basics
// ----------------------------------------------------------------------------
const lake: LevelData[] = [];
{
  const b: [number, number, number, number] = [-700, -720, 2350, 1350];
  lake.push(lvl('lake', 1, {
    name: 'First Breeze',
    blurb: 'A gentle reach out to the buoy and back.',
    bounds: b,
    wind: { from: 0, speed: 0.95 },
    land: [...frame(b, 11), island(1250, 420, 120, 90, 5)],
    start: { a: [0, -360], b: [0, 180] },
    marks: [M(950, -150, 'port')],
    boat: { x: -110, y: -60, heading: 90 },
    laylines: false,
    tips: [
      'Steer with A / D (or ← →). Drag on the left side on touch screens.',
      'Trim with W / S (or ↑ ↓): watch the telltales on the sail — keep them streaming.',
      'Cross the start line, then round the buoy keeping it on your LEFT (port).',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-950, -1400, 1900, 1950];
  lake.push(lvl('lake', 2, {
    name: 'Into the Wind',
    blurb: 'Learn to beat upwind and tack.',
    bounds: b,
    wind: { from: 0, speed: 1.0 },
    land: [...frame(b, 21), island(-620, -600, 110, 80, 9)],
    start: { a: [230, 0], b: [-230, 0] },
    marks: [M(0, -1000, 'port')],
    boat: { x: -60, y: 110, heading: 50 },
    laylines: true,
    tips: [
      "You can't sail straight into the wind (the red wedge on the wind dial).",
      'Zig-zag upwind ~45° off the wind. Turn through the wind to TACK.',
      'The dashed laylines show when one tack will reach the buoy.',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1400, 2350, 1950];
  lake.push(lvl('lake', 3, {
    name: 'Triangle',
    blurb: 'Beat, reach and run around a classic triangle.',
    bounds: b,
    wind: { from: 15, speed: 1.0 },
    land: [...frame(b, 31), island(-700, -300, 140, 110, 3)],
    start: { a: [240, 0], b: [-240, 0] },
    marks: [M(-40, -1000, 'port'), M(720, -500, 'port'), M(60, -210, 'port')],
    boat: { x: -40, y: 110, heading: 60 },
    laylines: true,
    tips: [
      'Downwind, ease the sheet right out (S / ↓). The boom should be almost square.',
      'Turning your stern through the wind is a GYBE — quick, but the boom swings hard.',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-900, -1450, 2200, 1900];
  lake.push(lvl('lake', 4, {
    name: 'Island Hop',
    blurb: 'Gusts arrive. Hike out to keep her flat.',
    bounds: b,
    wind: { from: 340, speed: 1.0, gusts: { strength: 0.42, interval: 7 } },
    land: [...frame(b, 41), island(260, -560, 230, 170, 12, 10, 'land', 1.4)],
    start: { a: [220, 150], b: [-220, 150] },
    marks: [M(-380, -1000, 'starboard'), M(860, -620, 'starboard')],
    boat: { x: 60, y: 260, heading: 300 },
    laylines: true,
    tips: [
      'Dark rippled patches are GUSTS: more speed, but more heel.',
      'Hold SPACE to HIKE OUT (sit out over the side) and stay flat. Ease the sheet if you heel too far.',
      'This course goes clockwise: keep the buoys on your RIGHT (starboard).',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-950, -1450, 1900, 1950];
  lake.push(lvl('lake', 5, {
    name: 'Lake Cup',
    blurb: 'Twice around the windward-leeward. Gusty.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 5, shiftPeriod: 40, gusts: { strength: 0.5, interval: 6 } },
    land: [...frame(b, 51), island(-680, -760, 120, 160, 15), island(680, -300, 90, 80, 16)],
    start: { a: [250, 0], b: [-250, 0] },
    marks: [M(0, -1050, 'port'), M(40, -220, 'port'), M(0, -1050, 'port')],
    boat: { x: -40, y: 110, heading: 310 },
    laylines: true,
    tips: ['Two laps: windward, leeward, windward, then finish.'],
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
  const b: [number, number, number, number] = [-1200, -900, 2600, 1500];
  estuary.push(lvl('estuary', 1, {
    name: 'Ebb Tide',
    blurb: 'The tide pulls you downstream. Aim high.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 5, shiftPeriod: 45 },
    current: [{ a: [-1900, -150], b: [2000, -150], width: 1100, speed: 32 }],
    land: [...riverBanks(b, 3, -820, 520)],
    start: { a: [-300, 320], b: [-750, 320] },
    marks: [M(-100, -560, 'port')],
    boat: { x: -560, y: 420, heading: 50 },
    laylines: true,
    tips: [
      'The river flows left → right (watch the drifting foam). It carries you downstream.',
      'Point upstream of the buoy so the current sweeps you onto it.',
    ],
  }));
}
{
  const b: [number, number, number, number] = [-1200, -1300, 2400, 1900];
  estuary.push(lvl('estuary', 2, {
    name: 'Shifty Breeze',
    blurb: 'The wind swings. Tack on the headers.',
    bounds: b,
    wind: { from: 0, speed: 1.0, shiftAmp: 15, shiftPeriod: 28 },
    current: [{ a: [-1900, -400], b: [2000, -400], width: 900, speed: 22 }],
    land: [...riverBanks(b, 7, -1180, 520, 90)],
    start: { a: [240, 300], b: [-240, 300] },
    marks: [M(0, -820, 'port')],
    boat: { x: -40, y: 410, heading: 50 },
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
    land: [...riverBanks(b, 11, -720, 470, 80), island(-250, 330, 160, 60, 33, 8, 'marsh')],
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
  const b: [number, number, number, number] = [-1300, -1350, 2600, 1950];
  estuary.push(lvl('estuary', 5, {
    name: 'Golden Regatta',
    blurb: 'Triangle with tide, shifts and gusts.',
    bounds: b,
    wind: { from: 10, speed: 1.05, shiftAmp: 12, shiftPeriod: 30, gusts: { strength: 0.48, interval: 7 } },
    current: [{ a: [-2000, -450], b: [2000, -450], width: 1000, speed: 30 }],
    land: [...riverBanks(b, 23, -1250, 560, 90), island(-850, -300, 150, 60, 51, 8, 'marsh')],
    start: { a: [250, 300], b: [-250, 300] },
    marks: [M(-40, -980, 'port'), M(720, -420, 'port'), M(60, 80, 'port')],
    boat: { x: -40, y: 410, heading: 50 },
    laylines: false,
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
  const b: [number, number, number, number] = [-1100, -1500, 2200, 2100];
  sea.push(lvl('sea', 2, {
    name: 'Gust Lines',
    blurb: 'Strong, frequent gusts. Ease, hike, survive.',
    bounds: b,
    wind: { from: 0, speed: 1.1, shiftAmp: 6, shiftPeriod: 40, gusts: { strength: 0.72, interval: 4.5 } },
    waves: 0.7,
    land: [island(-820, -1100, 100, 80, 71, 7, 'rock')],
    start: { a: [250, 0], b: [-250, 0] },
    marks: [M(0, -1100, 'port'), M(0, -200, 'port')],
    boat: { x: -40, y: 110, heading: 310 },
    laylines: false,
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
  const b: [number, number, number, number] = [-1400, -1500, 2900, 2100];
  sea.push(lvl('sea', 4, {
    name: 'Long Reach',
    blurb: 'Big triangle, big waves.',
    bounds: b,
    wind: { from: 20, speed: 1.15, shiftAmp: 8, shiftPeriod: 40, gusts: { strength: 0.7, interval: 5.5 } },
    waves: 1.1,
    land: [island(-1000, -400, 160, 120, 91, 8, 'rock'), island(1100, -1150, 110, 90, 92, 7, 'rock')],
    start: { a: [260, 150], b: [-260, 150] },
    marks: [M(-120, -1150, 'port'), M(950, -450, 'port'), M(-100, -150, 'port')],
    boat: { x: -40, y: 260, heading: 70 },
    laylines: false,
  }));
}
{
  const b: [number, number, number, number] = [-1100, -1600, 2200, 2200];
  sea.push(lvl('sea', 5, {
    name: 'Offshore',
    blurb: 'Two laps in a building sea.',
    bounds: b,
    wind: { from: 0, speed: 1.15, shiftAmp: 9, shiftPeriod: 34, gusts: { strength: 0.78, interval: 5 } },
    waves: 1.2,
    land: [island(-780, -500, 120, 100, 101, 8, 'rock'), island(760, -1250, 100, 80, 102, 7, 'rock')],
    start: { a: [250, 0], b: [-250, 0] },
    marks: [M(0, -1100, 'port'), M(40, -200, 'port'), M(0, -1100, 'port')],
    boat: { x: -40, y: 110, heading: 310 },
    laylines: false,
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
  const b: [number, number, number, number] = [-1050, -1500, 2300, 2100];
  cape.push(lvl('cape', 1, {
    name: 'Squall Line',
    blurb: 'Your first race against the fleet.',
    bounds: b,
    wind: { from: 10, speed: 1.15, shiftAmp: 8, shiftPeriod: 35, gusts: { strength: 0.75, interval: 5 } },
    waves: 1.0,
    land: capeLand(111),
    start: { a: [300, 0], b: [-300, 0] },
    marks: [M(0, -1050, 'port'), M(80, -180, 'port')],
    boat: { x: -40, y: 120, heading: 50 },
    rivals: 2,
    tips: ['Rival boats! Beat the fleet to the finish for the gold star.'],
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
    boat: { x: -40, y: 170, heading: 50 },
    rivals: 3,
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1600, 2300, 2200];
  cape.push(lvl('cape', 4, {
    name: 'Shifting Storm',
    blurb: 'Big shifts. Big gusts. Four rivals.',
    bounds: b,
    wind: { from: 0, speed: 1.2, shiftAmp: 17, shiftPeriod: 26, gusts: { strength: 0.85, interval: 4.5 } },
    waves: 1.2,
    land: capeLand(141, [island(800, -700, 110, 90, 142, 7, 'rock')]),
    start: { a: [300, 0], b: [-300, 0] },
    marks: [M(0, -1150, 'port'), M(60, -200, 'port'), M(0, -1150, 'port')],
    boat: { x: -40, y: 120, heading: 310 },
    rivals: 4,
  }));
}
{
  const b: [number, number, number, number] = [-1050, -1700, 2600, 2300];
  cape.push(lvl('cape', 5, {
    name: 'Cape Crown',
    blurb: 'The championship. Everything at once.',
    bounds: b,
    wind: { from: 15, speed: 1.25, shiftAmp: 14, shiftPeriod: 28, gusts: { strength: 0.9, interval: 4.5 } },
    waves: 1.3,
    current: [{ a: [-900, -900], b: [1500, -700], width: 500, speed: 30 }],
    land: capeLand(151, [island(650, -1250, 120, 90, 152, 7, 'rock'), island(1200, -200, 90, 80, 153, 7, 'rock')]),
    start: { a: [320, 150], b: [-320, 150] },
    marks: [M(-120, -1250, 'port'), M(1050, -650, 'port'), M(80, -80, 'port'), M(-120, -1250, 'port')],
    boat: { x: -40, y: 270, heading: 50 },
    rivals: 5,
  }));
}

export const ALL: Record<VenueId, LevelData[]> = { lake, estuary, sea, cape };

export function writeAll(dir = new URL('../src/levels/data/', import.meta.url)) {
  for (const [venue, levels] of Object.entries(ALL)) {
    const file: VenueFile = { venue: venue as VenueId, levels };
    writeFileSync(new URL(`${venue}.json`, dir), JSON.stringify(file, null, 1) + '\n');
  }
}

if (process.argv[1] && process.argv[1].endsWith('levelgen.ts')) {
  writeAll();
  console.log('wrote level JSON');
}
