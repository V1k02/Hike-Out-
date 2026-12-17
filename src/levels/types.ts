export type VenueId = 'lake' | 'estuary' | 'sea' | 'cape' | 'school';
export type Rounding = 'port' | 'starboard';
export type P2 = [number, number];

export interface GustSettings {
  interval: number;
  strength: number;
  radius: [number, number];
  life: [number, number];
  shift: number;
  travel: number;
  maxActive: number;
}

export interface WindSettings {
  /** Direction the wind blows FROM, compass degrees (0 = from north/top of screen). */
  from: number;
  /** 1.0 = normal breeze. */
  speed: number;
  /** Oscillating wind shift amplitude (deg) and period (s). */
  shiftAmp?: number;
  shiftPeriod?: number;
  /** Gusts: false to disable, or overrides of the defaults in config. */
  gusts?: Partial<GustSettings> | false;
}

export interface CurrentZone {
  /** Flow goes from a to b; zone is a capsule of the given width around segment a-b. */
  a: P2;
  b: P2;
  width: number;
  speed: number;
}

export interface LandPiece {
  /** Flat polygon [x0,y0,x1,y1,...] — smoothed with Catmull-Rom unless smooth=false. */
  pts: number[];
  kind?: 'land' | 'rock' | 'marsh';
  smooth?: boolean;
  /** Decoration density multiplier. */
  trees?: number;
}

export interface MarkData {
  x: number;
  y: number;
  round: Rounding;
  /** Second buoy: makes this a GATE — sail between the two buoys (then round either). */
  gate?: P2;
  /** Display name, e.g. "1", "3p". Gates show "<label>s/<label>p". Defaults to its order. */
  label?: string;
}

/** Drill levels: no course, just perform a manoeuvre N times. */
export interface Objective {
  kind: 'tacks' | 'gybes';
  count: number;
}

/** Rules School: which rule or skill a lesson teaches (picks the intro animation). */
export type LessonRule = 'portStarboard' | 'penalty' | 'windward' | 'astern' | 'downwind' | 'dirtyAir' | 'markRoom' | 'start';

/** A boat placed by the lesson. */
export interface LessonBoat {
  name: string;
  x: number;
  y: number;
  /** Compass degrees. */
  heading: number;
  /** Starting speed as a fraction of max speed (default 0.7). */
  speed?: number;
  /**
   * hold: a stand-on boat that keeps a constant angle to the true wind (its starting one,
   * or `twa`), optionally luffing (heading up) for a while, as a right-of-way boat may.
   * course: sails the course like a normal rival.
   */
  mode: 'hold' | 'course';
  /** hold: signed true-wind angle (deg, + = wind over starboard). */
  twa?: number;
  /** hold: from `luff[0]` s, head up by `luff[2]` degrees for `luff[1]` s, then bear away again. */
  luff?: [number, number, number];
  /** Boat speed multiplier (slower boat to overtake). */
  perf?: number;
  /** course mode: AI skill 0..1. */
  skill?: number;
  /** Sail colour (default: rival colours). */
  color?: number;
}

export interface Lesson {
  rule: LessonRule;
  boats: LessonBoat[];
  /** Lesson goal: finish ahead of this boat (it must sail the course). */
  beat?: string;
  /** Start the lesson owing this many penalty turns. */
  owed?: number;
  /** Draw the boats' wind shadows on the water. */
  shadows?: boolean;
  /** Dirty-air lesson: goal star for spending less than this many seconds in another boat's wind shadow. */
  dirtyMax?: number;
  /** Draw the three-length zone around the marks. */
  zone?: boolean;
  /** Start lesson: cross the line within this many seconds of GO for the goal star. */
  startWithin?: number;
  /** Short statement of the rule, shown on the intro card. */
  rule_text: string;
}

export interface LevelData {
  id: string;
  name: string;
  venue: VenueId;
  seed: number;
  /** World rectangle [x, y, w, h] the course lives in (soft boundary). */
  bounds: [number, number, number, number];
  wind: WindSettings;
  current?: CurrentZone[];
  /** Swell strength 0..1.5. */
  waves?: number;
  land: LandPiece[];
  /** Start line (a = committee boat end, b = pin). Omitted for drills. */
  start?: { a: P2; b: P2 };
  finish?: { a: P2; b: P2 };
  marks: MarkData[];
  boat: { x: number; y: number; heading: number };
  /** Target time in seconds for the time star. */
  par: number;
  laylines?: boolean;
  rivals?: number;
  /** Rival skill range (0..1). Lower = slower, sloppier. Default [0.82, 0.98]. */
  rivalSkill?: [number, number];
  /** Place needed for the race star when there are rivals (default 1). */
  goalPlace?: number;
  /** Drill objective (replaces the course). */
  objective?: Objective;
  /** Course type shown on the course board, e.g. "Trapezoid · Outer loop". */
  courseName?: string;
  /** Tutorial tips shown at the start (and optionally later). */
  tips?: string[];
  /** Short flavour text on the chart. */
  blurb?: string;
  /** Rules School lesson: scripted boats + rule. Lessons without `start` begin under way. */
  lesson?: Lesson;
}

export interface VenueFile {
  venue: VenueId;
  levels: LevelData[];
}
