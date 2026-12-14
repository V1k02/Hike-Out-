import { Container, Graphics } from 'pixi.js';
import type { BoatConfig } from '../config';
import { clamp, smoothPoly } from '../core/math';
import type { BoatSim } from '../physics/boat';
import type { Palette } from '../levels/venues';
import { shade } from './landView';

const SKIN = 0xf3c9a1;

function hullOutline(cfg: BoatConfig): number[] {
  const L = cfg.length, hb = cfg.beam / 2;
  let half: [number, number][];
  if (cfg.hullShape === 'pram') {
    half = [[0.5 * hb, 0.5 * L], [0.8 * hb, 0.42 * L], [0.98 * hb, 0.18 * L], [1.0 * hb, -0.2 * L], [0.92 * hb, -0.5 * L]];
  } else if (cfg.hullShape === 'dinghy') {
    half = [[0.12 * hb, 0.5 * L], [0.6 * hb, 0.34 * L], [0.95 * hb, 0.06 * L], [1.0 * hb, -0.2 * L], [0.84 * hb, -0.5 * L]];
  } else {
    half = [[0.1 * hb, 0.5 * L], [0.62 * hb, 0.32 * L], [0.98 * hb, 0.02 * L], [1.0 * hb, -0.25 * L], [0.88 * hb, -0.5 * L]];
  }
  const pts: number[] = [];
  for (const [u, v] of half) pts.push(u, v);
  for (let i = half.length - 1; i >= 0; i--) pts.push(-half[i][0], half[i][1]);
  return smoothPoly(pts, 4);
}

interface Frame { x: number; y: number; fx: number; fy: number; rx: number; ry: number; squash: number; shift: number }

/** Draws one boat (hull, sailor, rig, sail, telltales, shadow) every frame from its sim state. */
export class BoatView {
  container = new Container();
  private shadow = new Graphics();
  private body = new Graphics();
  private sail = new Graphics();
  private hull: number[];
  private deck: number[];
  boat: BoatSim;
  sailColor: number;
  private pal: Palette;
  private label: Container | null = null;

  constructor(boat: BoatSim, sailColor: number, pal: Palette) {
    this.boat = boat;
    this.sailColor = sailColor;
    this.pal = pal;
    this.hull = hullOutline(boat.cfg);
    this.deck = this.hull.map((v) => v * 0.78);
    this.container.addChild(this.shadow, this.body, this.sail);
  }

  setLabel(c: Container) {
    this.label = c;
    this.container.addChild(c);
  }

  /** Local (u = right, v = forward) → world, with heel squash. */
  private P(f: Frame, u: number, v: number, z = 0): [number, number] {
    const uu = u * f.squash + f.shift * (1 + z * 0.02);
    return [f.x + f.rx * uu + f.fx * v, f.y + f.ry * uu + f.fy * v];
  }

  private poly(f: Frame, pts: number[], dx = 0, dy = 0): number[] {
    const out: number[] = new Array(pts.length);
    for (let i = 0; i < pts.length; i += 2) {
      const [x, y] = this.P(f, pts[i], pts[i + 1]);
      out[i] = x + dx;
      out[i + 1] = y + dy;
    }
    return out;
  }

  update(time: number, windToward: { x: number; y: number }) {
    const b = this.boat, cfg = b.cfg, pal = this.pal;
    const L = cfg.length, hb = cfg.beam / 2;
    const vh = b.visHeel; // signed, + = heeled to starboard
    const ah = Math.abs(vh);
    const heelAng = ah <= 1 ? ah * 0.8 : 0.8 + ((ah - 1) / 0.65) * (Math.PI / 2 - 0.8);
    const hs = Math.sign(vh) || 1;
    const bob = 1 + b.waveBob * 0.035;
    const f: Frame = {
      x: b.x, y: b.y,
      fx: Math.sin(b.heading) * bob, fy: -Math.cos(b.heading) * bob,
      rx: Math.cos(b.heading) * bob, ry: Math.sin(b.heading) * bob,
      squash: Math.cos(heelAng * 0.55),
      shift: hs * Math.sin(heelAng) * hb * 0.35,
    };
    const [sx, sy] = pal.sun;

    // ---- rig geometry ------------------------------------------------------
    const mastV = L * (0.5 - cfg.mastPos);
    const mastH = cfg.mastHeight;
    const boomDirU = Math.sin(b.boom), boomDirV = -Math.cos(b.boom);
    const clewU = boomDirU * cfg.boomLength, clewV = mastV + boomDirV * cfg.boomLength;
    const [tx, ty] = this.P(f, 0, mastV, 4);
    const [cx, cy] = this.P(f, clewU, clewV, 6);
    // Stylised sail projection: the sail cloth "lies" downwind of the boom,
    // further over when heeled (twist), so it always reads as a bellied triangle.
    let bx = cx - tx, by = cy - ty;
    const bl = Math.hypot(bx, by) || 1;
    bx /= bl; by /= bl;
    let pnx = -by, pny = bx;
    if (pnx * windToward.x + pny * windToward.y < 0) { pnx = -pnx; pny = -pny; }
    const press = 1 - b.luff * 0.6;
    const flutter = b.luff * Math.sin(time * 21) * 0.18;
    const lean = mastH * (0.3 + 0.45 * Math.sin(heelAng)) * (press + flutter) * (0.85 + 0.15 * Math.min(1.3, b.windSpeed));
    const up = Math.cos(heelAng) * mastH;
    const hx = tx + pnx * lean + bx * lean * 0.18;
    const hy = ty + pny * lean + by * lean * 0.18;
    // ---- shadow --------------------------------------------------------------
    const sh = this.shadow;
    sh.clear();
    const hullSh = this.poly(f, this.hull, sx * 6, sy * 6);
    sh.poly(hullSh).fill({ color: pal.shadow, alpha: pal.shadowAlpha });
    // sail shadow: project head by its height along the sun vector
    const shx = hx + sx * up, shy = hy + sy * up;
    sh.moveTo(tx + sx * 4, ty + sy * 4)
      .lineTo(shx, shy)
      .lineTo(cx + sx * 6, cy + sy * 6)
      .closePath()
      .fill({ color: pal.shadow, alpha: pal.shadowAlpha * 0.75 });

    // ---- hull ------------------------------------------------------------------
    const g = this.body;
    g.clear();
    const hullW = this.poly(f, this.hull);
    // waterline foam lip when moving
    const sp = clamp(b.speed / cfg.maxSpeed, 0, 1);
    if (sp > 0.05) g.poly(hullW).stroke({ width: 3 + sp * 3, color: 0xffffff, alpha: 0.25 + sp * 0.35, join: 'round' });
    g.poly(hullW).fill({ color: cfg.colors.hull });
    // topside shading on the low (heeled) side
    g.poly(this.poly(f, this.hull.map((v, i) => (i % 2 === 0 ? v * 0.9 + hs * hb * 0.08 : v * 0.96)))).fill({ color: shade(cfg.colors.hull, 0.86), alpha: 0.5 * Math.min(1, ah * 2) });
    g.poly(hullW).stroke({ width: 1.2, color: shade(cfg.colors.hull, 0.6), alpha: 0.6, join: 'round' });
    const deckW = this.poly(f, this.deck);
    if (cfg.hullShape === 'pram') {
      g.poly(deckW).fill({ color: 0xd9b98a });
      // thwart & gunwale detail
      const [a1, a2] = this.P(f, -hb * 0.78, -L * 0.05), [b1, b2] = this.P(f, hb * 0.78, -L * 0.05);
      g.moveTo(a1, a2).lineTo(b1, b2).stroke({ width: 3, color: 0xc29a66 });
    } else {
      g.poly(deckW).fill({ color: cfg.colors.deck });
      // cockpit
      const ck: number[] = [];
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        ck.push(Math.cos(a) * hb * 0.48, -L * 0.18 + Math.sin(a) * L * 0.2);
      }
      g.poly(this.poly(f, ck)).fill({ color: shade(cfg.colors.deck, 0.72) });
      // stripe
      g.poly(this.poly(f, this.hull.map((v, i) => (i % 2 === 0 ? v * 0.97 : v * 0.97)))).stroke({ width: 1.5, color: cfg.colors.accent, alpha: 0.9 });
    }

    // capsized: show the hull's underside rolling up
    if (ah > 1.05) {
      const k = Math.min(1, (ah - 1.05) / 0.4);
      g.poly(this.poly(f, this.hull.map((v, i) => (i % 2 === 0 ? v * 0.95 - hs * hb * 0.25 : v * 0.97)))).fill({ color: shade(cfg.colors.hull, 0.72), alpha: 0.85 * k });
      const [cbx, cby] = this.P(f, -hs * hb * 0.2, -L * 0.05);
      const [cex, cey] = this.P(f, -hs * hb * 0.2, -L * 0.3);
      g.moveTo(cbx, cby).lineTo(cex, cey).stroke({ width: 3, color: 0x2b2f3a, alpha: k, cap: 'round' });
    }

    // ---- rudder & tiller --------------------------------------------------------
    const rudA = -b.rudder * 0.55;
    const [rx0, ry0] = this.P(f, 0, -L * 0.5);
    const rdx = Math.sin(rudA), rdv = -Math.cos(rudA);
    const [rx1, ry1] = this.P(f, rdx * 6, -L * 0.5 + rdv * 6);
    const [tx1, ty1] = this.P(f, -rdx * 15, -L * 0.5 - rdv * 15);
    g.moveTo(rx0, ry0).lineTo(rx1, ry1).stroke({ width: 2.2, color: 0x5b6670, cap: 'round' });
    g.moveTo(rx0, ry0).lineTo(tx1, ty1).stroke({ width: 1.8, color: 0x9a7448, cap: 'round' });

    // ---- sailors ----------------------------------------------------------------
    const windSide = -b.boomSide; // sailor sits to windward
    const hikeOut = b.hiking;
    const crew = cfg.id === 'i420' ? 2 : 1;
    for (let c = 0; c < crew && b.capsized && ah > 1.2; c++) {
      // sailors swimming beside the upturned hull
      const [px, py] = this.P(f, -hs * (hb * 1.6 + c * 8), -L * 0.1 + c * 10);
      const bob2 = Math.sin(time * 4 + c) * 1.2;
      g.circle(px, py + bob2, 7).stroke({ width: 1.5, color: 0xffffff, alpha: 0.5 });
      g.circle(px, py + bob2, 4.5).fill({ color: c === 0 ? cfg.colors.accent : 0xffc94d });
      g.circle(px, py + bob2 - 1.5, 3.4).fill({ color: SKIN });
    }
    for (let c = 0; c < crew && !(b.capsized && ah > 1.2); c++) {
      const v = c === 0 ? -L * 0.22 : -L * 0.02;
      const out = c === 0 ? hb * (0.55 + hikeOut * 0.55) : hb * (0.7 + hikeOut * 1.25);
      const [px, py] = this.P(f, windSide * out, v);
      const [hx2, hy2] = this.P(f, windSide * (out + 2 + hikeOut * 4), v + 1);
      // body (life jacket), elongated when hiking
      const bodyR = 5.4;
      g.ellipse(px, py, bodyR + hikeOut * 1.5, bodyR).fill({ color: c === 0 ? cfg.colors.accent : 0xffc94d });
      g.circle(hx2, hy2 - 1.5, 3.6).fill({ color: SKIN });
      g.circle(hx2 - f.fx * 1.2, hy2 - f.fy * 1.2 - 2.2, 3.1).fill({ color: c === 0 ? 0x2b2f3a : 0x6b3e26 });
    }

    // ---- boom & mast -------------------------------------------------------------
    g.moveTo(tx, ty).lineTo(cx, cy).stroke({ width: 2.4, color: 0x3a4250, cap: 'round' });
    g.circle(tx, ty, 2.6).fill({ color: 0x3a4250 });

    // ---- sail ----------------------------------------------------------------------
    const s = this.sail;
    s.clear();
    // belly direction: perpendicular to the foot, toward downwind
    let nx = -(cy - ty), ny = cx - tx;
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl; ny /= nl;
    if (nx * windToward.x + ny * windToward.y < 0) { nx = -nx; ny = -ny; }
    const luff = b.luff;
    const full = (1 - luff * 0.85) * clamp(0.5 + b.windSpeed * 0.5, 0.5, 1.4) * (0.55 + 0.45 * b.trimEff);
    const footLen = Math.hypot(cx - tx, cy - ty);
    const belly = footLen * 0.2 * full;
    const ft = time * (18 + b.windSpeed * 8);
    const flap = luff * footLen * 0.16;
    // foot control point
    const fmx = (tx + cx) / 2 + nx * belly + nx * flap * Math.sin(ft * 1.3), fmy = (ty + cy) / 2 + ny * belly + ny * flap * Math.sin(ft * 1.3);
    // leech: head → clew, two control points that flutter when luffing
    const l1x = hx + (cx - hx) * 0.33 + nx * belly * 0.8 + nx * flap * Math.sin(ft), l1y = hy + (cy - hy) * 0.33 + ny * belly * 0.8 + ny * flap * Math.sin(ft);
    const l2x = hx + (cx - hx) * 0.66 + nx * belly * 1.0 + nx * flap * Math.sin(ft + 2.1), l2y = hy + (cy - hy) * 0.66 + ny * belly * 1.0 + ny * flap * Math.sin(ft + 2.1);
    const sc = this.sailColor;
    s.moveTo(tx, ty).lineTo(hx, hy).bezierCurveTo(l1x, l1y, l2x, l2y, cx, cy).quadraticCurveTo(fmx, fmy, tx, ty).closePath()
      .fill({ color: sc });
    // depth shading: inner panel near the foot
    s.moveTo(tx, ty)
      .lineTo(tx + (hx - tx) * 0.45, ty + (hy - ty) * 0.45)
      .quadraticCurveTo((tx + cx) / 2 + nx * belly * 1.2, (ty + cy) / 2 + ny * belly * 1.2, cx, cy)
      .quadraticCurveTo(fmx, fmy, tx, ty).closePath()
      .fill({ color: shade(sc, 0.88), alpha: 0.55 });
    // seams
    for (const k of [0.33, 0.62]) {
      const ax = tx + (hx - tx) * k, ay = ty + (hy - ty) * k;
      const bx = hx + (cx - hx) * (1 - k * 0.7) + nx * belly * 0.7, by = hy + (cy - hy) * (1 - k * 0.7) + ny * belly * 0.7;
      s.moveTo(ax, ay).lineTo(bx, by).stroke({ width: 0.8, color: shade(sc, 0.75), alpha: 0.5 });
    }
    s.moveTo(tx, ty).lineTo(hx, hy).bezierCurveTo(l1x, l1y, l2x, l2y, cx, cy).quadraticCurveTo(fmx, fmy, tx, ty).closePath()
      .stroke({ width: 1, color: shade(sc, 0.62), alpha: 0.7, join: 'round' });
    // class insignia near the head
    const ix = hx + (cx - hx) * 0.18 + (tx - hx) * 0.12, iy = hy + (cy - hy) * 0.18 + (ty - hy) * 0.12;
    if (cfg.id === 'laser') s.circle(ix, iy, 3).fill({ color: cfg.colors.accent });
    else if (cfg.id === 'i420') s.poly([ix - 3, iy + 2, ix + 3, iy + 2, ix, iy - 3]).fill({ color: cfg.colors.accent });
    else s.rect(ix - 2.5, iy - 2.5, 5, 5).fill({ color: cfg.colors.accent });

    // telltales: stream aft when trimmed, flick about when not
    const bad = clamp(Math.max(luff, b.tight) * 1.3, 0, 1);
    for (const k of [0.38, 0.68]) {
      const ax = tx + (hx - tx) * k + nx * 3, ay = ty + (hy - ty) * k + ny * 3;
      let dx = cx - tx, dy = cy - ty;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const wob = Math.sin(time * 22 + k * 9) * bad * 1.4 + Math.sin(time * 37 + k) * bad * 0.6;
      const ca = Math.cos(wob), sa = Math.sin(wob);
      const ex = ax + (dx * ca - dy * sa) * 8, ey = ay + (dx * sa + dy * ca) * 8;
      s.moveTo(ax, ay).lineTo(ex, ey).stroke({ width: 1.4, color: bad > 0.45 ? 0xff4d4d : 0x2fbf71, cap: 'round' });
    }

    if (this.label) this.label.position.set(b.x, b.y - L * 0.9 - 14);
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
