import { Container, Sprite, type Texture } from 'pixi.js';

interface Particle {
  s: Sprite;
  x: number; y: number; vx: number; vy: number;
  life: number; max: number;
  s0: number; s1: number;
  sx: number; // x-stretch
  a0: number; a1: number;
  rot: number; vr: number;
  drag: number;
  fadeIn: number;
}

export interface SpawnOpts {
  x: number; y: number;
  vx?: number; vy?: number;
  life: number;
  scale?: [number, number];
  stretch?: number;
  alpha?: [number, number];
  rot?: number; vr?: number;
  drag?: number;
  tint?: number;
  fadeIn?: number;
}

/** Pooled sprite particles. One layer per depth (wake below boats, spray above, etc.). */
export class ParticleLayer {
  container = new Container();
  private live: Particle[] = [];
  private pool: Sprite[] = [];
  max: number;

  constructor(max = 600, blend: 'normal' | 'add' = 'normal') {
    this.max = max;
    if (blend === 'add') this.container.blendMode = 'add';
  }

  get count() { return this.live.length; }

  spawn(tex: Texture, o: SpawnOpts) {
    if (this.live.length >= this.max) return;
    let s = this.pool.pop();
    if (!s) {
      s = new Sprite(tex);
      s.anchor.set(0.5);
      this.container.addChild(s);
    } else {
      s.texture = tex;
      s.visible = true;
    }
    s.tint = o.tint ?? 0xffffff;
    const sc = o.scale ?? [1, 1];
    const al = o.alpha ?? [1, 0];
    const p: Particle = {
      s, x: o.x, y: o.y, vx: o.vx ?? 0, vy: o.vy ?? 0, life: 0, max: o.life,
      s0: sc[0], s1: sc[1], sx: o.stretch ?? 1, a0: al[0], a1: al[1],
      rot: o.rot ?? 0, vr: o.vr ?? 0, drag: o.drag ?? 0, fadeIn: o.fadeIn ?? 0,
    };
    this.live.push(p);
    this.apply(p);
  }

  private apply(p: Particle) {
    const t = p.life / p.max;
    const sc = p.s0 + (p.s1 - p.s0) * t;
    let a = p.a0 + (p.a1 - p.a0) * t;
    if (p.fadeIn > 0 && p.life < p.fadeIn) a *= p.life / p.fadeIn;
    p.s.position.set(p.x, p.y);
    p.s.scale.set(sc * p.sx, sc);
    p.s.rotation = p.rot;
    p.s.alpha = a;
  }

  update(dt: number) {
    const L = this.live;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.life += dt;
      if (p.life >= p.max) {
        p.s.visible = false;
        this.pool.push(p.s);
        L[i] = L[L.length - 1];
        L.pop();
        continue;
      }
      if (p.drag) {
        const k = Math.exp(-p.drag * dt);
        p.vx *= k; p.vy *= k;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      this.apply(p);
    }
  }

  clear() {
    for (const p of this.live) { p.s.visible = false; this.pool.push(p.s); }
    this.live.length = 0;
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
