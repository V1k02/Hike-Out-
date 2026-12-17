import type { VenueId } from './types';

export interface Palette {
  deep: number;
  mid: number;
  shallow: number;
  foam: number;
  glint: number;
  gust: number;
  /** Glint intensity 0..1.5 */
  glintAmt: number;
  land: number;
  landEdge: number;
  beach: number;
  tree: number;
  treeDark: number;
  rock: number;
  rockDark: number;
  marsh: number;
  shadow: number;
  shadowAlpha: number;
  /** Sun-shadow offset per unit of height. */
  sun: [number, number];
  /** Colour grading: multiply tint + alpha. */
  grade: number;
  gradeAlpha: number;
  /** Additive sun glow colour, alpha and screen position (0..1). */
  glow: number;
  glowAlpha: number;
  glowPos: [number, number];
  vignette: number;
  vignetteColor: number;
  /** Cloud shadow strength. */
  clouds: number;
  fog: number;
  fogColor: number;
  mark: number;
  markStripe: number;
  /** CSS colours for UI accents. */
  ui: { bg: string; ink: string; accent: string };
}

export interface Venue {
  id: VenueId;
  name: string;
  subtitle: string;
  mechanic: string;
  palette: Palette;
  rain: number;
  lightning: boolean;
  /** Position on the chart map (0..1). */
  chart: { x: number; y: number };
}

export const VENUES: Record<VenueId, Venue> = {
  lake: {
    id: 'lake',
    name: 'Sheltered Lake',
    subtitle: 'Sunny morning',
    mechanic: 'Learn the basics in a steady breeze',
    rain: 0,
    lightning: false,
    chart: { x: 0.2, y: 0.3 },
    palette: {
      deep: 0x1d7fa8, mid: 0x38a9c8, shallow: 0x96e3d4, foam: 0xffffff, glint: 0xfff8de, gust: 0x0f5b80, glintAmt: 1.0,
      land: 0xa4d78d, landEdge: 0x86c17a, beach: 0xf6e7bd, tree: 0x5dab6c, treeDark: 0x3f8a57,
      rock: 0xc4bfae, rockDark: 0x9c978a, marsh: 0x9fcf7c,
      shadow: 0x0b3a55, shadowAlpha: 0.24, sun: [-0.22, 0.3],
      grade: 0xfff3dc, gradeAlpha: 0.22, glow: 0xfff0c0, glowAlpha: 0.32, glowPos: [0.88, 0.05],
      vignette: 0.16, vignetteColor: 0x0a3045, clouds: 0.12, fog: 0, fogColor: 0xffffff,
      mark: 0xff7a45, markStripe: 0xffffff,
      ui: { bg: '#e8f7f4', ink: '#12455c', accent: '#ff7a45' },
    },
  },
  estuary: {
    id: 'estuary',
    name: 'River Estuary',
    subtitle: 'Golden hour',
    mechanic: 'Wind shifts and tidal current',
    rain: 0,
    lightning: false,
    chart: { x: 0.46, y: 0.56 },
    palette: {
      deep: 0x235f73, mid: 0x3f8a8a, shallow: 0xc9c48e, foam: 0xfff1d2, glint: 0xffd47a, gust: 0x173f50, glintAmt: 1.25,
      land: 0xcdb96b, landEdge: 0xb09b52, beach: 0xedd295, tree: 0x7f9148, treeDark: 0x5a6a31,
      rock: 0xb8a37a, rockDark: 0x8f7c58, marsh: 0xa7ae5c,
      shadow: 0x3b220c, shadowAlpha: 0.3, sun: [-0.55, 0.22],
      grade: 0xffd6a0, gradeAlpha: 0.34, glow: 0xffa64d, glowAlpha: 0.42, glowPos: [0.05, 0.1],
      vignette: 0.3, vignetteColor: 0x3b1c08, clouds: 0.08, fog: 0, fogColor: 0xffe2b8,
      mark: 0xff5a5f, markStripe: 0xfff3e0,
      ui: { bg: '#fbefd9', ink: '#5a3412', accent: '#ff8c42' },
    },
  },
  sea: {
    id: 'sea',
    name: 'Open Sea',
    subtitle: 'Overcast',
    mechanic: 'Bigger gusts and rolling swell',
    rain: 0,
    lightning: false,
    chart: { x: 0.74, y: 0.3 },
    palette: {
      deep: 0x2b4b63, mid: 0x46697f, shallow: 0x8eaab3, foam: 0xeef3f5, glint: 0xe7eef2, gust: 0x172f40, glintAmt: 0.35,
      land: 0x8f9a92, landEdge: 0x737d77, beach: 0xc9c6b8, tree: 0x6b8574, treeDark: 0x4e6658,
      rock: 0x9aa0a2, rockDark: 0x6c7275, marsh: 0x8b9b84,
      shadow: 0x0d1c26, shadowAlpha: 0.14, sun: [-0.08, 0.12],
      grade: 0xe3e9ec, gradeAlpha: 0.3, glow: 0xffffff, glowAlpha: 0.1, glowPos: [0.5, -0.1],
      vignette: 0.32, vignetteColor: 0x0d1c26, clouds: 0.2, fog: 0.16, fogColor: 0xdfe7ea,
      mark: 0xffb02e, markStripe: 0x22313d,
      ui: { bg: '#e9eef0', ink: '#22313d', accent: '#ffb02e' },
    },
  },
  school: {
    id: 'school',
    name: 'Rules School',
    subtitle: 'Club pond',
    mechanic: 'Right of way and racing skills, one rule at a time',
    rain: 0,
    lightning: false,
    chart: { x: 0.13, y: 0.78 },
    palette: {
      deep: 0x1f86a6, mid: 0x3cb3c6, shallow: 0xa6ead6, foam: 0xffffff, glint: 0xfffbe6, gust: 0x0f5b80, glintAmt: 1.05,
      land: 0xaedb8f, landEdge: 0x8cc47b, beach: 0xf8ecc6, tree: 0x62b070, treeDark: 0x438f5a,
      rock: 0xc9c3b2, rockDark: 0xa19b8d, marsh: 0xa3d27f,
      shadow: 0x0b3a55, shadowAlpha: 0.24, sun: [-0.25, 0.28],
      grade: 0xfff5e0, gradeAlpha: 0.2, glow: 0xfff0c0, glowAlpha: 0.3, glowPos: [0.12, 0.04],
      vignette: 0.14, vignetteColor: 0x0a3045, clouds: 0.1, fog: 0, fogColor: 0xffffff,
      mark: 0xffb02e, markStripe: 0x12455c,
      ui: { bg: '#e8f7f4', ink: '#12455c', accent: '#ffb02e' },
    },
  },
  cape: {
    id: 'cape',
    name: 'Stormy Cape',
    subtitle: 'Dusk storm',
    mechanic: 'Everything at once — plus rival boats',
    rain: 1,
    lightning: true,
    chart: { x: 0.82, y: 0.74 },
    palette: {
      deep: 0x1b2242, mid: 0x2c3a60, shallow: 0x5a6e90, foam: 0xd3dcee, glint: 0xffa48f, gust: 0x0c1028, glintAmt: 0.7,
      land: 0x4a5a5a, landEdge: 0x354242, beach: 0x6f6f72, tree: 0x2f4c47, treeDark: 0x1f3533,
      rock: 0x575c6c, rockDark: 0x3a3e4b, marsh: 0x4e5e52,
      shadow: 0x05060f, shadowAlpha: 0.2, sun: [0.2, 0.18],
      grade: 0xc9b6dd, gradeAlpha: 0.36, glow: 0xff6f61, glowAlpha: 0.3, glowPos: [0.5, -0.05],
      vignette: 0.5, vignetteColor: 0x0a0a1e, clouds: 0.22, fog: 0.1, fogColor: 0x9aa3c4,
      mark: 0xff6b3d, markStripe: 0xffffff,
      ui: { bg: '#2a2f4a', ink: '#f0eefc', accent: '#ff6b3d' },
    },
  },
};

export const VENUE_ORDER: VenueId[] = ['lake', 'estuary', 'sea', 'cape'];
/** Every venue, the side school included. */
export const ALL_VENUES: VenueId[] = [...VENUE_ORDER, 'school'];
