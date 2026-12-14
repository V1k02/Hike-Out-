export type VenueId = 'lake' | 'estuary' | 'sea' | 'cape';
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
  start: { a: P2; b: P2 };
  finish?: { a: P2; b: P2 };
  marks: MarkData[];
  boat: { x: number; y: number; heading: number };
  /** Target time in seconds for the time star. */
  par: number;
  laylines?: boolean;
  rivals?: number;
  /** Tutorial tips shown at the start (and optionally later). */
  tips?: string[];
  /** Short flavour text on the chart. */
  blurb?: string;
}

export interface VenueFile {
  venue: VenueId;
  levels: LevelData[];
}
