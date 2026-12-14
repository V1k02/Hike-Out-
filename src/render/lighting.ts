import { Container, Sprite, TilingSprite } from 'pixi.js';
import type { Venue } from '../levels/venues';
import { ParticleLayer } from './particles';
import { getTextures } from './textures';

/** Screen-space atmosphere: cloud shadows, fog, colour grade, sun glow, vignette, rain, lightning. */
export class Lighting {
  container = new Container();
  private clouds: TilingSprite;
  private fog: TilingSprite | null = null;
  private grade: Sprite;
  private glow: Sprite;
  private vignette: Sprite;
  private flash: Sprite;
  private rain: ParticleLayer | null = null;
  private venue: Venue;
  private flashT = -1;
  private nextBolt = 6;
  onThunder: ((delay: number, power: number) => void) | null = null;
  rainRate: number;

  constructor(venue: Venue) {
    this.venue = venue;
    const T = getTextures();
    const p = venue.palette;
    this.clouds = new TilingSprite({ texture: T.clouds, width: 100, height: 100 });
    this.clouds.tint = p.shadow;
    this.clouds.alpha = p.clouds;
    this.container.addChild(this.clouds);
    if (p.fog > 0) {
      this.fog = new TilingSprite({ texture: T.clouds, width: 100, height: 100 });
      this.fog.tint = p.fogColor;
      this.fog.alpha = p.fog;
      this.container.addChild(this.fog);
    }
    this.grade = new Sprite(T.white);
    this.grade.tint = p.grade;
    this.grade.alpha = p.gradeAlpha;
    this.grade.blendMode = 'multiply';
    this.container.addChild(this.grade);
    this.glow = new Sprite(T.glow);
    this.glow.anchor.set(0.5);
    this.glow.tint = p.glow;
    this.glow.alpha = p.glowAlpha;
    this.glow.blendMode = 'add';
    this.container.addChild(this.glow);
    this.rainRate = venue.rain;
    if (venue.rain > 0) {
      this.rain = new ParticleLayer(500);
      this.container.addChild(this.rain.container);
    }
    this.vignette = new Sprite(T.vignette);
    this.vignette.tint = p.vignetteColor;
    this.vignette.alpha = p.vignette;
    this.container.addChild(this.vignette);
    this.flash = new Sprite(T.white);
    this.flash.alpha = 0;
    this.flash.blendMode = 'add';
    this.flash.tint = 0xdfe6ff;
    this.container.addChild(this.flash);
  }

  update(dt: number, w: number, h: number, camX: number, camY: number, zoom: number, time: number, windX: number, windY: number, windSpeed: number) {
    const cs = 3.2 * zoom;
    this.clouds.width = w;
    this.clouds.height = h;
    this.clouds.tileScale.set(cs);
    // world anchored + drifting with the wind
    const driftX = windX * time * 14, driftY = windY * time * 14;
    this.clouds.tilePosition.set(-(camX - driftX) * zoom + w / 2, -(camY - driftY) * zoom + h / 2);
    if (this.fog) {
      this.fog.width = w;
      this.fog.height = h;
      this.fog.tileScale.set(1.8 * zoom);
      this.fog.tilePosition.set(-(camX - driftX * 2.2) * zoom * 1.25 + w / 2, -(camY - driftY * 2.2) * zoom * 1.25 + h / 2);
    }
    this.grade.width = w;
    this.grade.height = h;
    const p = this.venue.palette;
    this.glow.position.set(p.glowPos[0] * w, p.glowPos[1] * h);
    const gs = (Math.max(w, h) * 1.5) / 256;
    this.glow.scale.set(gs * (1 + Math.sin(time * 0.3) * 0.03));
    this.vignette.width = w;
    this.vignette.height = h;
    this.flash.width = w;
    this.flash.height = h;

    // rain: screen-space streaks slanting with the wind
    if (this.rain) {
      const T = getTextures();
      const n = Math.floor((w * h) / 9000 * this.rainRate * dt * 6) + (Math.random() < 0.5 ? 1 : 0);
      const vx = windX * 260 * windSpeed, vy = 900 + windY * 200;
      const ang = Math.atan2(vy, vx) - Math.PI / 2;
      for (let i = 0; i < n; i++) {
        this.rain.spawn(T.drop, {
          x: Math.random() * (w + 200) - 100, y: Math.random() * h * 0.9 - 40,
          vx, vy, life: 0.28 + Math.random() * 0.25, scale: [0.6 + Math.random() * 0.5, 0.7],
          alpha: [0.38, 0.1], rot: ang, fadeIn: 0.05,
        });
      }
      this.rain.update(dt);
    }

    // lightning
    if (this.venue.lightning) {
      this.nextBolt -= dt;
      if (this.nextBolt <= 0) {
        this.nextBolt = 9 + Math.random() * 14;
        this.flashT = 0;
        this.onThunder?.(0.4 + Math.random() * 1.2, 0.6 + Math.random() * 0.4);
      }
      if (this.flashT >= 0) {
        this.flashT += dt;
        const t = this.flashT;
        const a = t < 0.08 ? 0.55 : t < 0.16 ? 0.05 : t < 0.24 ? 0.35 : Math.max(0, 0.35 - (t - 0.24) * 1.2);
        this.flash.alpha = a;
        if (t > 0.6) { this.flashT = -1; this.flash.alpha = 0; }
      }
    }
  }

  destroy() {
    this.container.destroy({ children: true });
  }
}
