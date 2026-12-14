import { Texture } from 'pixi.js';

/** Procedurally generated textures shared by all render layers. */
export interface TexSet {
  dot: Texture;
  ring: Texture;
  arc: Texture;
  streak: Texture;
  vignette: Texture;
  clouds: Texture;
  glow: Texture;
  drop: Texture;
  white: Texture;
}

let cache: TexSet | null = null;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

export function getTextures(): TexSet {
  if (cache) return cache;
  // soft dot
  const [dc, dx] = canvas(64, 64);
  let g = dx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.75)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  dx.fillStyle = g;
  dx.fillRect(0, 0, 64, 64);

  // ring
  const [rc, rx] = canvas(128, 128);
  rx.strokeStyle = 'white';
  rx.lineWidth = 7;
  rx.shadowColor = 'white';
  rx.shadowBlur = 6;
  rx.beginPath();
  rx.arc(64, 64, 52, 0, Math.PI * 2);
  rx.stroke();

  // arc (wake ripple) — a short curved stroke, convex side to +x
  const [ac, ax] = canvas(64, 128);
  ax.strokeStyle = 'white';
  ax.lineCap = 'round';
  ax.lineWidth = 6;
  ax.shadowColor = 'white';
  ax.shadowBlur = 4;
  ax.beginPath();
  ax.arc(-30, 64, 76, -0.62, 0.62);
  ax.stroke();

  // streak
  const [sc, sx] = canvas(128, 8);
  g = sx.createLinearGradient(0, 0, 128, 0) as unknown as CanvasGradient;
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.75, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  sx.fillStyle = g;
  sx.beginPath();
  sx.roundRect(0, 2, 128, 4, 2);
  sx.fill();

  // vignette
  const [vc, vx] = canvas(512, 512);
  g = vx.createRadialGradient(256, 256, 120, 256, 256, 362);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.25)');
  g.addColorStop(1, 'rgba(0,0,0,1)');
  vx.fillStyle = g;
  vx.fillRect(0, 0, 512, 512);

  // glow
  const [gc, gx] = canvas(256, 256);
  g = gx.createRadialGradient(128, 128, 0, 128, 128, 128);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.4, 'rgba(255,255,255,0.4)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  gx.fillStyle = g;
  gx.fillRect(0, 0, 256, 256);

  // tileable clouds: soft radial blobs drawn with wrap-around
  const N = 512;
  const [cc, cx] = canvas(N, N);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * N, y = rnd() * N;
    const r = 30 + rnd() * 90;
    const a = 0.18 + rnd() * 0.3;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        const gx = x + ox, gy = y + oy;
        if (gx + r < 0 || gy + r < 0 || gx - r > N || gy - r > N) continue;
        const gr = cx.createRadialGradient(gx, gy, 0, gx, gy, r);
        gr.addColorStop(0, `rgba(255,255,255,${a})`);
        gr.addColorStop(0.6, `rgba(255,255,255,${a * 0.45})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        cx.fillStyle = gr;
        cx.fillRect(gx - r, gy - r, r * 2, r * 2);
      }
    }
  }

  // rain drop
  const [rdc, rdx] = canvas(4, 48);
  g = rdx.createLinearGradient(0, 0, 0, 48);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(255,255,255,0.9)');
  rdx.fillStyle = g;
  rdx.fillRect(1, 0, 2, 48);

  cache = {
    dot: Texture.from(dc),
    ring: Texture.from(rc),
    arc: Texture.from(ac),
    streak: Texture.from(sc),
    vignette: Texture.from(vc),
    clouds: Texture.from(cc),
    glow: Texture.from(gc),
    drop: Texture.from(rdc),
    white: Texture.WHITE,
  };
  return cache;
}
