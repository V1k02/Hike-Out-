import { Container, Graphics } from 'pixi.js';
import { rng } from '../core/math';
import type { LandPoly } from '../physics/environment';
import type { Palette } from '../levels/venues';
import type { LandSDF } from './landSdf';

const shade = (c: number, f: number) => {
  const r = Math.min(255, Math.max(0, Math.round(((c >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((c >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((c & 255) * f)));
  return (r << 16) | (g << 8) | b;
};
export { shade };

/** Static land: beaches, grass, terraces, trees, rocks and reeds. Built once per level. */
export class LandView {
  container = new Container();

  constructor(land: LandPoly[], pal: Palette, sdf: LandSDF, seed: number, venue: string) {
    const g = new Graphics();
    const [sx, sy] = pal.sun;
    // 1) beach / rock skirts (drawn for all pieces first so overlaps merge cleanly)
    for (const L of land) {
      if (L.kind === 'rock') {
        g.poly(L.pts).stroke({ width: 10, color: pal.rockDark, join: 'round' });
      } else {
        g.poly(L.pts).stroke({ width: L.kind === 'marsh' ? 16 : 26, color: L.kind === 'marsh' ? shade(pal.marsh, 0.85) : pal.beach, join: 'round' });
      }
    }
    // 2) shadowed edge (gives thickness) then top fill
    for (const L of land) {
      const base = L.kind === 'rock' ? pal.rockDark : L.kind === 'marsh' ? shade(pal.marsh, 0.82) : pal.landEdge;
      const off = L.kind === 'rock' ? 7 : 4;
      g.poly(L.pts.map((v, i) => v + (i % 2 === 0 ? sx : sy) * off * 2)).fill({ color: base });
    }
    for (const L of land) {
      const top = L.kind === 'rock' ? pal.rock : L.kind === 'marsh' ? pal.marsh : pal.land;
      g.poly(L.pts).fill({ color: top });
    }
    this.container.addChild(g);

    // 3) inner terraces via the SDF (contour bands), drawn as soft blobs
    const deco = new Graphics();
    const R = rng(seed * 7 + 3);
    for (const L of land) {
      const area = (L.maxX - L.minX) * (L.maxY - L.minY);
      if (L.kind === 'land') {
        // trees
        const count = Math.min(420, Math.floor((area / 9000) * L.trees));
        const trees: [number, number, number][] = [];
        for (let i = 0; i < count * 3 && trees.length < count; i++) {
          const x = R.range(L.minX, L.maxX), y = R.range(L.minY, L.maxY);
          const d = sdf.at(x, y);
          if (d > -34) continue;
          // clumpy distribution
          const clump = Math.sin(x * 0.006 + seed) * Math.cos(y * 0.007 - seed) + R.range(-0.4, 0.6);
          if (clump < 0.1) continue;
          const r = R.range(9, 19) * (venue === 'cape' ? 0.85 : 1);
          trees.push([x, y, r]);
        }
        trees.sort((a, b) => a[1] - b[1]);
        for (const [x, y, r] of trees) deco.circle(x + sx * r * 1.6, y + sy * r * 1.6, r * 1.02).fill({ color: pal.shadow, alpha: pal.shadowAlpha * 1.2 });
        for (const [x, y, r] of trees) {
          if (venue === 'cape' || venue === 'sea') {
            // pines: star-ish shapes
            const pts: number[] = [];
            const n = 7;
            for (let k = 0; k < n * 2; k++) {
              const a = (k / (n * 2)) * Math.PI * 2;
              const rr = k % 2 === 0 ? r : r * 0.62;
              pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
            }
            deco.poly(pts).fill({ color: pal.treeDark });
            deco.circle(x - sx * r * 0.6, y - sy * r * 0.6, r * 0.45).fill({ color: pal.tree });
          } else {
            deco.circle(x, y, r).fill({ color: pal.treeDark });
            deco.circle(x - sx * r * 0.7, y - sy * r * 0.7, r * 0.7).fill({ color: pal.tree });
            deco.circle(x - sx * r * 1.25, y - sy * r * 1.25, r * 0.26).fill({ color: shade(pal.tree, 1.2), alpha: 0.85 });
          }
        }
        // a few meadow flowers / grass tufts near the shore
        if (venue === 'lake' || venue === 'estuary') {
          for (let i = 0; i < count * 0.6; i++) {
            const x = R.range(L.minX, L.maxX), y = R.range(L.minY, L.maxY);
            const d = sdf.at(x, y);
            if (d > -16 || d < -80) continue;
            deco.circle(x, y, R.range(1.6, 2.6)).fill({ color: venue === 'lake' ? 0xffffff : 0xffe08a, alpha: 0.85 });
          }
        }
      } else if (L.kind === 'rock') {
        const n = Math.min(10, Math.floor(area / 6000) + 2);
        for (let i = 0; i < n; i++) {
          const x = R.range(L.minX, L.maxX), y = R.range(L.minY, L.maxY);
          if (sdf.at(x, y) > -12) continue;
          const r = R.range(5, 12);
          deco.ellipse(x, y + 2, r * 1.1, r * 0.8).fill({ color: pal.rockDark });
          deco.ellipse(x - 1, y - 1, r, r * 0.7).fill({ color: shade(pal.rock, 1.08) });
        }
      } else {
        // marsh reeds
        const n = Math.min(260, Math.floor(area / 500));
        for (let i = 0; i < n; i++) {
          const x = R.range(L.minX, L.maxX), y = R.range(L.minY, L.maxY);
          if (sdf.at(x, y) > -6) continue;
          const h = R.range(5, 10);
          deco.moveTo(x, y).lineTo(x + R.range(-2, 2), y - h).stroke({ width: 1.6, color: shade(pal.marsh, 0.7), cap: 'round' });
        }
      }
    }
    this.container.addChild(deco);
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
