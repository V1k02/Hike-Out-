import { Container, Graphics, Text, type Application } from 'pixi.js';
import { BOATS, WIND, type BoatId } from '../config';
import { clamp, formatTime } from '../core/math';
import type { LevelData } from '../levels/types';
import { VENUES, type Venue } from '../levels/venues';
import { BoatSim, type BoatInput } from '../physics/boat';
import { BoatView } from '../render/boatView';
import { Camera } from '../render/camera';
import { CourseView } from '../render/courseView';
import { LandSDF } from '../render/landSdf';
import { LandView } from '../render/landView';
import { Lighting } from '../render/lighting';
import { ParticleLayer } from '../render/particles';
import { getTextures } from '../render/textures';
import { WaterLayer } from '../render/water';
import { WakeTrail } from '../render/wakeTrail';
import { GhostPlayer, type GhostData } from './ghost';
import { Race, SHADOW_LENGTHS, shadowHalf, type Entrant, type RaceEvent } from './race';

/** A playable/renderable level: the race simulation plus every visual layer. */
export class World {
  app: Application;
  root = new Container();
  worldLayer = new Container();
  race: Race;
  venue: Venue;
  level: LevelData;
  camera = new Camera();
  water: WaterLayer;
  sdf: LandSDF;
  land: LandView;
  courseView: CourseView;
  boatViews: BoatView[] = [];
  private boatsLayer = new Container();
  /** Rules School overlays: wind shadows and mark zones. */
  private lessonFx = new Graphics();
  private ghost: { player: GhostPlayer; boat: BoatSim; view: BoatView } | null = null;
  private labels: { e: Entrant; t: Text; owed: number; ocs: boolean }[] = [];
  wake = new ParticleLayer(300);
  trail = new WakeTrail();
  spray = new ParticleLayer(300);
  streaks = new ParticleLayer(260);
  currentFx = new ParticleLayer(260);
  lighting: Lighting;
  time = 0;
  paused = false;
  /** Camera follows this entrant. */
  follow: Entrant | null;
  private emit = new Map<number, number>();
  private w = 1;
  private h = 1;
  onThunder: ((delay: number, power: number) => void) | null = null;

  constructor(app: Application, level: LevelData, playerBoat: BoatId | null, opts: { aiPlayer?: boolean; countdown?: boolean } = {}) {
    this.app = app;
    this.level = level;
    this.venue = VENUES[level.venue];
    const pal = this.venue.palette;
    this.race = new Race(level, playerBoat, opts);
    this.sdf = new LandSDF(this.race.env.land, level.bounds);
    this.water = new WaterLayer(pal, this.sdf);
    this.land = new LandView(this.race.env.land, pal, this.sdf, level.seed, level.venue);
    this.courseView = new CourseView(this.race.course, pal);
    this.water.setMarks(this.courseView.foamPoints());

    const boats = this.boatsLayer;
    for (const e of this.race.entrants) {
      const v = new BoatView(e.boat, e.sailColor, pal);
      if (!e.isPlayer) {
        const t = new Text({
          text: e.name,
          style: { fontFamily: 'Fredoka, Nunito, sans-serif', fontSize: 13, fontWeight: '600', fill: 0xffffff, stroke: { color: 0x0b1a26, width: 3, join: 'round' } },
          resolution: 2,
        });
        t.anchor.set(0.5);
        t.alpha = 0.8;
        v.setLabel(t);
        this.labels.push({ e, t, owed: 0, ocs: false });
      }
      this.boatViews.push(v);
      boats.addChild(v.container);
    }
    // player drawn on top
    const pv = this.boatViews.find((v) => v.boat === this.race.player?.boat);
    if (pv) boats.addChild(pv.container);

    this.worldLayer.addChild(
      this.currentFx.container, this.trail.g, this.wake.container, this.land.container,
      this.courseView.container, this.lessonFx, boats, this.spray.container, this.streaks.container,
    );
    this.lighting = new Lighting(this.venue);
    this.lighting.onThunder = (d, p) => this.onThunder?.(d, p);
    this.root.addChild(this.water.mesh, this.worldLayer, this.lighting.container);
    this.follow = this.race.player ?? this.race.entrants[0] ?? null;
    const f = this.race.focus();
    this.resize(app.screen.width, app.screen.height);
    this.camera.snap(f.x, f.y);
    // pre-populate ambient particles
    for (let i = 0; i < 40; i++) this.ambient(0.1);
  }

  resize(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.camera.resize(w, h);
  }

  /** Step simulation + visuals. Returns this frame's race events. */
  update(dt: number, input: BoatInput): RaceEvent[] {
    if (!this.paused) {
      this.race.update(dt, input);
      this.time += dt;
    }
    const events = this.race.events.splice(0);
    const vdt = this.paused ? 0 : dt;
    for (const ev of events) this.fx(ev);
    this.render(vdt);
    return events;
  }

  private fx(ev: RaceEvent) {
    const T = getTextures();
    if (ev.kind === 'boat') {
      const b = ev.who.boat;
      if (ev.ev.type === 'capsize') {
        for (let i = 0; i < 46; i++) {
          const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 140;
          this.spray.spawn(T.dot, { x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.6, scale: [0.18 + Math.random() * 0.2, 0.05], alpha: [0.95, 0], drag: 3 });
        }
        for (let k = 0; k < 3; k++) this.wake.spawn(T.ring, { x: b.x, y: b.y, life: 1.4 + k * 0.4, scale: [0.2, 1.2 + k * 0.4], alpha: [0.8, 0] });
        if (ev.who === this.follow) this.camera.shake = 1;
      } else if (ev.ev.type === 'hitMark' || ev.ev.type === 'hitLand' || ev.ev.type === 'hitBoat') {
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 70;
          this.spray.spawn(T.dot, { x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.45, scale: [0.15, 0.05], alpha: [0.9, 0], drag: 3 });
        }
        if (ev.who === this.follow) this.camera.shake = Math.max(this.camera.shake, 0.45);
      } else if (ev.ev.type === 'gybe' && (ev.ev.power ?? 0) > 0.1 && ev.who === this.follow) {
        this.camera.shake = Math.max(this.camera.shake, Math.min(0.5, (ev.ev.power ?? 0) * 0.8));
      }
    } else if (ev.kind === 'course' && ev.ev.type === 'round') {
      const i = ev.ev.index;
      if (ev.who.isPlayer) {
        this.water.pulseMark(this.courseView.markBuoy[i]);
        if (this.courseView.gateBuoy[i] !== undefined) this.water.pulseMark(this.courseView.gateBuoy[i]);
      }
    }
  }

  private ambient(dt: number) {
    const T = getTextures();
    const cam = this.camera;
    const vw = this.w / cam.zoom, vh = this.h / cam.zoom;
    const x0 = cam.x - vw * 0.6, y0 = cam.y - vh * 0.6;
    const env = this.race.env;
    const wind = env.wind;
    const area = (vw * vh) / 550000;
    // wind streaks
    let n = WIND.streakRate * wind.baseSpeed * area * dt;
    while (n > 0) {
      if (Math.random() > n) break;
      n -= 1;
      const x = x0 + Math.random() * vw * 1.2, y = y0 + Math.random() * vh * 1.2;
      const s = wind.sample(x, y);
      const tx = -Math.sin(s.from), ty = Math.cos(s.from);
      const spd = 70 + 70 * s.speed;
      const g = s.gust;
      this.streaks.spawn(T.streak, {
        x, y, vx: tx * spd, vy: ty * spd, life: 1.4 + Math.random() * 1.2,
        scale: [0.26 + g * 0.1, 0.3 + g * 0.1], stretch: 0.9 + s.speed * 0.5 + g * 0.5,
        alpha: [0.13 + g * 0.3, 0], rot: Math.atan2(ty, tx), fadeIn: 0.5,
      });
    }
    // current foam flecks
    if (env.currents.length) {
      const tries = Math.ceil(10 * area * dt * 60);
      for (let i = 0; i < tries; i++) {
        const x = x0 + Math.random() * vw * 1.2, y = y0 + Math.random() * vh * 1.2;
        const c = env.currentAt(x, y);
        const m = Math.hypot(c.x, c.y);
        if (m < 6 || Math.random() > m / 60 * 0.25) continue;
        if (this.sdf.at(x, y) < 10) continue;
        this.currentFx.spawn(T.streak, {
          x, y, vx: c.x * 1.0, vy: c.y * 1.0, life: 2.2 + Math.random() * 1.5,
          scale: [0.22, 0.26], stretch: 0.9 + m / 40, alpha: [0.55, 0], rot: Math.atan2(c.y, c.x), fadeIn: 0.6,
          tint: this.venue.palette.foam,
        });
      }
    }
  }

  private boatFx(dt: number) {
    const T = getTextures();
    for (const e of this.race.entrants) {
      const b = e.boat;
      if (b.capsized) continue;
      const spf = clamp(b.speed / b.cfg.maxSpeed, 0, 1.3);
      if (spf < 0.06) continue;
      const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
      const rx = Math.cos(b.heading), ry = Math.sin(b.heading);
      const L = b.cfg.length, hb = b.cfg.beam / 2;
      let t = (this.emit.get(e.id) ?? 0) - dt;
      while (t <= 0) {
        t += 0.09 / Math.max(0.35, spf);
        // little foam flecks curling off the quarters
        const side = Math.random() < 0.5 ? -1 : 1;
        const sxp = b.x - fx * L * 0.4 + rx * side * hb, syp = b.y - fy * L * 0.4 + ry * side * hb;
        this.wake.spawn(T.dot, {
          x: sxp, y: syp, vx: rx * side * 14 * spf, vy: ry * side * 14 * spf, life: 0.9 + spf * 0.6,
          scale: [0.07 + spf * 0.05, 0.12 + spf * 0.08], alpha: [0.55 * Math.min(1, spf * 2), 0], drag: 1.2,
        });
      }
      this.emit.set(e.id, t);
      // bow spray in gusts / waves at speed
      const sprayAmt = (b.gust * 1.2 + Math.max(0, b.waveBob) * this.race.env.waves * 0.6) * spf;
      if (sprayAmt > 0.25 && Math.random() < sprayAmt * dt * 40) {
        const side = Math.random() < 0.5 ? -1 : 1;
        const bx = b.x + fx * L * 0.42, by = b.y + fy * L * 0.42;
        const v = 50 + Math.random() * 60;
        this.spray.spawn(T.dot, {
          x: bx + rx * side * 3, y: by + ry * side * 3,
          vx: rx * side * v + fx * b.speed * 0.6, vy: ry * side * v + fy * b.speed * 0.6,
          life: 0.35 + Math.random() * 0.25, scale: [0.12 + Math.random() * 0.1, 0.04], alpha: [0.9, 0], drag: 4,
        });
      }
    }
  }

  render(dt: number) {
    const f = this.follow?.boat;
    const cam = this.camera;
    if (f) cam.update(dt, f.x, f.y, f.vx, f.vy, f.speed / f.cfg.maxSpeed);
    const env = this.race.env;
    const time = this.time;
    this.water.update(dt, this.w, this.h, cam.viewX, cam.viewY, cam.zoom, env, time);
    this.worldLayer.scale.set(cam.zoom);
    this.worldLayer.position.set(this.w / 2 - cam.viewX * cam.zoom, this.h / 2 - cam.viewY * cam.zoom);
    if (dt > 0) {
      this.ambient(dt);
      this.boatFx(dt);
    }
    this.wake.update(dt);
    if (dt > 0) this.trail.update(dt, this.race.entrants.map((e) => e.boat));
    this.spray.update(dt);
    this.streaks.update(dt);
    this.currentFx.update(dt);
    const wt = { x: env.wind.towardX, y: env.wind.towardY };
    for (const v of this.boatViews) v.update(time, wt);
    if (this.ghost) {
      const g = this.ghost;
      const on = g.player.apply(this.race.clock, g.boat);
      g.boat.windSpeed = env.wind.baseSpeed;
      // fade out once the ghost has finished
      g.view.container.alpha = on ? 0.42 : Math.max(0, g.view.container.alpha - dt * 0.8);
      if (g.view.container.alpha > 0) g.view.update(time, wt);
    }
    for (const L of this.labels) {
      // show rivals' penalties: owed turns, or over the line early
      const owed = L.e.owed, ocs = L.e.tracker.ocs;
      if (owed !== L.owed || ocs !== L.ocs) {
        L.owed = owed; L.ocs = ocs;
        L.t.text = L.e.name + (owed > 0 ? ` ↻${owed}` : '') + (ocs ? ' OCS' : '');
        L.t.style.fill = owed > 0 || ocs ? 0xffb199 : 0xffffff;
      }
    }
    this.drawLessonFx(time);
    const p = this.race.player ?? this.follow;
    const tr = p?.tracker;
    this.courseView.update(
      time, env.wind.from, tr?.next ?? 0, tr?.started ?? false, tr?.onFinishLeg ?? false,
      { show: !!this.level.laylines, close: (p?.boat.noGo ?? 0.7) + 0.12 },
      p ? { x: p.boat.x, y: p.boat.y } : null,
    );
    this.lighting.update(dt, this.w, this.h, cam.viewX, cam.viewY, cam.zoom, time, env.wind.towardX, env.wind.towardY, env.wind.baseSpeed);
  }

  private drawLessonFx(time: number) {
    const lesson = this.level.lesson;
    const g = this.lessonFx;
    g.clear();
    if (!lesson) return;
    if (lesson.shadows) {
      // each rival's wind shadow: soft dark bands fading downwind
      for (const e of this.race.entrants) {
        if (e.isPlayer) continue;
        const c = this.race.shadowCone(e);
        if (!c) continue;
        const px = -c.ay, py = c.ax;
        const bands = 6, reach = SHADOW_LENGTHS * c.L;
        for (let i = 0; i < bands; i++) {
          const a0 = 0.3 * c.L + (reach - 0.3 * c.L) * (i / bands), a1 = 0.3 * c.L + (reach - 0.3 * c.L) * ((i + 1) / bands);
          const h0 = shadowHalf(c.L, a0) * 0.8, h1 = shadowHalf(c.L, a1) * 0.8;
          const pt = (a: number, l: number) => [c.x + c.ax * a + px * l, c.y + c.ay * a + py * l];
          g.poly([...pt(a0, -h0), ...pt(a1, -h1), ...pt(a1, h1), ...pt(a0, h0)]).fill({ color: 0x0b2f45, alpha: 0.16 * (1 - i / bands) });
        }
      }
    }
    if (lesson.zone) {
      const L = this.race.player?.boat.cfg.length ?? 40;
      const r = 3 * L;
      for (const m of this.race.course.marks) {
        const n = 36, spin = time * 0.15;
        for (let i = 0; i < n; i += 2) {
          const a0 = spin + (i / n) * Math.PI * 2, a1 = spin + ((i + 1) / n) * Math.PI * 2;
          g.moveTo(m.x + Math.cos(a0) * r, m.y + Math.sin(a0) * r).lineTo(m.x + Math.cos(a1) * r, m.y + Math.sin(a1) * r);
        }
        g.stroke({ width: 2.5, color: 0xffffff, alpha: 0.55 });
        g.circle(m.x, m.y, r).fill({ color: 0xffffff, alpha: 0.05 });
      }
    }
  }

  /** Show a translucent replay of a previous run, driven by the race clock. */
  setGhost(data: GhostData) {
    const cfg = BOATS[data.boat] ?? BOATS.optimist;
    const boat = new BoatSim(cfg, 0, 0, 0);
    boat.luff = 0.05; boat.trimEff = 1;
    const player = new GhostPlayer(data);
    player.apply(this.race.clock, boat);
    const view = new BoatView(boat, 0xffffff, this.venue.palette);
    const t = new Text({
      text: `Best ${formatTime(data.time)}`,
      style: { fontFamily: 'Fredoka, Nunito, sans-serif', fontSize: 13, fontWeight: '600', fill: 0xffffff, stroke: { color: 0x0b1a26, width: 3, join: 'round' } },
      resolution: 2,
    });
    t.anchor.set(0.5);
    view.setLabel(t);
    view.container.alpha = 0.42;
    this.boatsLayer.addChildAt(view.container, 0);
    this.ghost = { player, boat, view };
  }

  /** Ghost position for the minimap, if it is still sailing. */
  ghostPos() {
    const g = this.ghost;
    return g && g.view.container.visible && !g.player.done ? { x: g.boat.x, y: g.boat.y } : null;
  }

  setGhostVisible(v: boolean) {
    if (this.ghost) this.ghost.view.container.visible = v;
  }

  get hasGhost() {
    return !!this.ghost;
  }

  /** World → screen coordinates. */
  toScreen(x: number, y: number) {
    const c = this.camera;
    return { x: (x - c.viewX) * c.zoom + this.w / 2, y: (y - c.viewY) * c.zoom + this.h / 2 };
  }

  destroy() {
    this.root.destroy({ children: true });
    this.sdf.destroy();
  }
}
