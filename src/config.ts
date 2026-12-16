/**
 * Hike Out! — tuning file.
 *
 * Everything that changes how the game *feels* lives here: boat polars, trim
 * windows, heel/capsize behaviour, gust strength, camera, star rules.
 * Angles are in DEGREES in this file (converted where used). Speeds are in
 * world units per second (≈ pixels at zoom 1). Wind speed 1.0 = "normal breeze".
 */

export type BoatId = 'optimist' | 'laser' | 'i420';

export interface BoatConfig {
  id: BoatId;
  name: string;
  blurb: string;
  /** [true wind angle (deg), speed factor 0..1]. Values inside the no-go zone should be 0. */
  polar: [number, number][];
  /** Top speed on the best point of sail in wind 1.0 (units/s). */
  maxSpeed: number;
  /** How quickly the boat accelerates toward polar speed (1/s). */
  accel: number;
  /** How quickly the boat coasts down when target speed is lower (1/s) — momentum through tacks. */
  decel: number;
  /** Max turn rate at good speed (deg/s). */
  turnRate: number;
  /** Fraction of turn rate available when stopped (so you can always escape irons, slowly). */
  minTurn: number;
  /** How fast the rudder follows input (1/s) — higher = twitchier. */
  rudderResponse: number;
  /** Speed lost per second while turning hard (fraction). */
  turnDrag: number;
  /** Trim window width (deg). Smaller = needs more careful trim. */
  trimWidth: number;
  /** Heeling power of the rig. */
  heelPower: number;
  /** Righting moment of hull + sailor (not hiking). */
  righting: number;
  /** Extra righting from full hiking (multiplier on righting). */
  hikeStrength: number;
  /** Heel impulse multiplier when gybing in strong wind. */
  gybeRisk: number;
  /** Tendency to round up into the wind when heeled (deg/s at full heel). */
  weatherHelm: number;
  /** Visual / collision size. */
  length: number;
  beam: number;
  mastPos: number; // from bow, fraction of length
  boomLength: number;
  mastHeight: number;
  hullShape: 'pram' | 'dinghy' | 'skiff';
  colors: { hull: number; deck: number; sail: number; accent: number };
  /** Total stars required to unlock. */
  unlockStars: number;
}

export const BOATS: Record<BoatId, BoatConfig> = {
  optimist: {
    id: 'optimist',
    name: 'Optimist',
    blurb: 'Forgiving little pram. Hard to capsize, wide trim window.',
    polar: [
      [0, 0], [40, 0], [44, 0.3], [52, 0.52], [65, 0.74], [80, 0.93], [95, 1.0],
      [112, 0.97], [130, 0.84], [150, 0.74], [170, 0.68], [180, 0.66],
    ],
    maxSpeed: 132,
    accel: 0.8,
    decel: 0.42,
    turnRate: 105,
    minTurn: 0.25,
    rudderResponse: 6,
    turnDrag: 0.16,
    trimWidth: 24,
    heelPower: 0.82,
    righting: 1.15,
    hikeStrength: 0.9,
    gybeRisk: 0.55,
    weatherHelm: 10,
    length: 40,
    beam: 19,
    mastPos: 0.2,
    boomLength: 30,
    mastHeight: 58,
    hullShape: 'pram',
    colors: { hull: 0xfdfaf2, deck: 0xe9dfc8, sail: 0xfffcf3, accent: 0xff7b54 },
    unlockStars: 0,
  },
  laser: {
    id: 'laser',
    name: 'Laser',
    blurb: 'Single-hander. Faster and twitchier — hike hard in gusts.',
    polar: [
      [0, 0], [41, 0], [45, 0.34], [55, 0.6], [70, 0.82], [85, 0.96], [100, 1.0],
      [118, 0.96], [140, 0.82], [160, 0.74], [180, 0.69],
    ],
    maxSpeed: 172,
    accel: 0.95,
    decel: 0.36,
    turnRate: 125,
    minTurn: 0.15,
    rudderResponse: 10,
    turnDrag: 0.2,
    trimWidth: 17,
    heelPower: 1.05,
    righting: 1.0,
    hikeStrength: 1.0,
    gybeRisk: 1.0,
    weatherHelm: 16,
    length: 52,
    beam: 18,
    mastPos: 0.28,
    boomLength: 34,
    mastHeight: 80,
    hullShape: 'dinghy',
    colors: { hull: 0xf4f6f8, deck: 0xdfe6ea, sail: 0xfbfdff, accent: 0xd9534f },
    unlockStars: 7,
  },
  i420: {
    id: 'i420',
    name: '420',
    blurb: 'Two-person racer. Fastest of all, but the trim window is tiny.',
    polar: [
      [0, 0], [39, 0], [43, 0.36], [52, 0.62], [68, 0.84], [85, 0.97], [105, 1.0],
      [125, 0.97], [148, 0.84], [168, 0.75], [180, 0.7],
    ],
    maxSpeed: 200,
    accel: 1.05,
    decel: 0.34,
    turnRate: 115,
    minTurn: 0.15,
    rudderResponse: 8,
    turnDrag: 0.2,
    trimWidth: 11,
    heelPower: 1.1,
    righting: 1.12,
    hikeStrength: 1.15,
    gybeRisk: 0.85,
    weatherHelm: 14,
    length: 58,
    beam: 22,
    mastPos: 0.32,
    boomLength: 34,
    mastHeight: 88,
    hullShape: 'skiff',
    colors: { hull: 0x2c3e66, deck: 0xe8edf3, sail: 0xfbfdff, accent: 0x3cc6c0 },
    unlockStars: 20,
  },
};

export const BOAT_ORDER: BoatId[] = ['optimist', 'laser', 'i420'];

export const PHYSICS = {
  /** Physics substep (s). */
  step: 1 / 60,
  /** Wind speed → boat speed exponent (speed ∝ wind^k). */
  windSpeedExponent: 0.6,
  /** Boom angle range controlled by the sheet (deg from centerline). */
  boomMin: 6,
  boomMax: 88,
  /** Optimal boom angle for each true wind angle: [twa, boom]. */
  trimCurve: [
    [35, 6], [45, 9], [60, 18], [90, 38], [120, 58], [150, 74], [180, 86],
  ] as [number, number][],
  /** Too-tight is punished less than too-loose by this factor on window width. */
  tightWindowFactor: 1.5,
  /** Minimum drive even with awful trim (so you never fully stop on a reach). */
  minTrimEff: 0.12,
  /** Sheet change speed with keys (per second, full range = 1). */
  sheetRate: 0.7,
  /** Side force by true wind angle: [twa, factor]. */
  sideForce: [
    [0, 0.05], [38, 0.15], [45, 0.9], [70, 1.0], [100, 0.92], [140, 0.55], [180, 0.22],
  ] as [number, number][],
  /** Heel produced by side force 1.0 with righting 1.0 (1.0 = capsize). */
  heelBase: 0.52,
  /** Over-sheeting adds this much heel (fraction) at full stall. */
  tightHeelBonus: 0.55,
  heelSpring: 12,
  heelDamping: 5.2,
  /** Heel above this starts costing speed. */
  heelDragStart: 0.55,
  heelDragMax: 0.45,
  /** Capsize threshold (normalized heel). */
  capsizeAt: 1.0,
  /** Hiking stamina drain/recover per second. */
  hikeDrain: 0.11,
  hikeRecover: 0.16,
  /** How fast the sailor moves out/in (1/s). */
  hikeSpeed: 5,
  /** Degrees past dead-downwind before the boom gybes across. */
  gybeHysteresis: 12,
  /** Base heel impulse of a gybe (scaled by wind^2, boom angle, boat gybeRisk). */
  gybeKick: 2.6,
  /** Leeway drift factor (units/s per side force). */
  leeway: 7,
  /** Boat speed (fraction of maxSpeed) at which the rudder reaches full turn rate. */
  fullTurnSpeed: 0.36,
  /** Shape of turn rate vs speed (>1 = slow boats lose steering quickly). */
  turnCurve: 1.25,
  /** Reaching "power zone": true wind angles (deg) where the boat accelerates hardest. */
  powerZone: [75, 120] as [number, number],
  /** Extra acceleration in the power zone with good trim (fraction). */
  powerAccel: 0.6,
  /** Extra decel while in the no-go zone (1/s). */
  ironsDecel: 0.2,
  /** Collision restitution with buoys / land. */
  bounce: 0.35,
};

export const CAPSIZE = {
  /** Total time capsized incl. righting (s). */
  duration: 3.4,
  /** Added to race time (s). */
  timePenalty: 5,
  /** Boat comes back up at this true wind angle (deg) — a close reach, ready to go. */
  recoverTwa: 62,
};

export const WIND = {
  /** Gust defaults; venues/levels can override. */
  gust: {
    /** Average seconds between gusts. */
    interval: 7,
    /** Extra wind speed at the core of a gust (added to base 1.0). */
    strength: 0.5,
    /** Radius range (units). */
    radius: [200, 340] as [number, number],
    /** Lifetime range (s). */
    life: [9, 14] as [number, number],
    /** Gusts also veer/back the wind by up to this (deg). */
    shift: 8,
    /** Gust travel speed relative to base wind (units/s at wind 1). */
    travel: 55,
    maxActive: 8,
  },
  /** Wind streak particles per second at wind 1. */
  streakRate: 16,
};

export const CAMERA = {
  /** Lookahead distance per unit of speed (s). */
  lookahead: 0.9,
  follow: 3.2,
  /** World units that should fit in the smaller screen dimension. */
  viewSize: 500,
  minZoom: 0.5,
  maxZoom: 2.4,
  /** Zoom out a bit at speed. */
  speedZoomOut: 0.1,
  shakeDecay: 3,
};

export const RACE = {
  /** Start sequence length (s): boats sail freely, then must be behind the line at GO. */
  countdown: 15,
  /** Boats begin this far behind the start line. */
  startBack: 230,
  /** Distance from mark centre that counts as a touch (added to boat radius). */
  markRadius: 11,
  /** A rounding must happen within this distance of the mark. */
  roundingRadius: 340,
  /** Time-star threshold as multiple of par (1.0 = par). */
  parFactor: 1.0,
};

/** Right-of-way fouls. */
export const PENALTY = {
  /** Full turns owed by the boat at fault (rule 44.2: two turns). */
  turns: 2,
  /** Time added per turn still owed at the finish (s). */
  unservedTime: 15,
  /** Closing speed (units/s) for contact to count as a collision. */
  minClosing: 25,
};

/** Total stars needed to unlock each venue. */
export const VENUE_UNLOCK: Record<string, number> = {
  lake: 0,
  estuary: 8,
  sea: 18,
  cape: 29,
  school: 0,
};

export const DEBUG = {
  showFps: false,
};
