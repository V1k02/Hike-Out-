import { audio } from '../core/audio';
import { save } from '../core/save';
import { World } from '../game/world';
import { levelById } from '../levels';
import { h, ICONS, iconButton, uiRoot } from '../ui/dom';
import { settingsOverlay } from '../ui/screens';
import type { Ctx, Scene } from './scene';

/** Attract mode: an AI boat sails the lake behind the logo. */
export class TitleScene implements Scene {
  private ctx: Ctx;
  private world!: World;
  private el!: HTMLDivElement;
  private going = false;
  private settings: HTMLElement | null = null;

  constructor(ctx: Ctx) {
    this.ctx = ctx;
  }

  enter() {
    const level = levelById('lake-5')!;
    this.world = new World(this.ctx.app, { ...level, laylines: false }, 'optimist', { aiPlayer: true, countdown: false });
    this.world.camera.zoomMul = 1.1;
    this.ctx.app.stage.addChild(this.world.root);

    const go = h('button', { class: 'btn interactive', html: `<span style="width:22px;height:22px;display:inline-flex">${ICONS.play}</span><span>Set Sail</span>` });
    go.addEventListener('click', () => this.start());
    const toggleMute = () => {
      audio.unlock();
      audio.setMuted(!audio.muted);
      save.set('muted', audio.muted);
      mute.innerHTML = audio.muted ? ICONS.mute : ICONS.sound;
    };
    const mute = iconButton(audio.muted ? ICONS.mute : ICONS.sound, toggleMute, 'Sound');
    const gear = iconButton(ICONS.gear, () => {
      audio.unlock();
      audio.click();
      this.settings?.remove();
      this.settings = settingsOverlay({
        onClose: () => { this.settings?.remove(); this.settings = null; },
        onMute: toggleMute,
        onQuality: (q) => this.ctx.setQuality(q),
      });
      uiRoot().append(this.settings);
    }, 'Settings');
    const keys = this.ctx.input.isTouch
      ? 'Drag left side to steer · slider to trim · HIKE button to lean out'
      : 'A / D steer  ·  W / S trim the sail  ·  Space hike out  ·  Esc pause';
    this.el = h('div', { class: 'title' },
      h('div', { class: 'logo', html: 'Hike Out<span>!</span>' }),
      h('div', { class: 'tagline' }, 'A cozy little dinghy racing game'),
      go,
      h('div', { class: 'corner' }, mute, gear),
      h('div', { class: 'foot' }, keys),
    );
    uiRoot().append(this.el);
  }

  private start() {
    if (this.going || this.settings) return;
    this.going = true;
    audio.unlock();
    audio.setMuted(save.data.muted);
    audio.click();
    audio.whoosh();
    this.ctx.toMap();
  }

  update(dt: number) {
    if (this.ctx.input.hit(' ', 'enter')) this.start();
    this.world.update(dt, { steer: 0, trim: 0, sheetAbs: null, hike: false });
    // loop the course forever
    const p = this.world.race.player!;
    if (p.tracker.onFinishLeg) {
      p.tracker.next = 0;
    }
    const b = p.boat;
    const w = this.world.race.env.wind.sample(b.x, b.y);
    audio.ambience({ wind: w.speed * 0.8, gust: w.gust, speed: b.speed / b.cfg.maxSpeed * 0.6, luff: 0, rain: 0, on: true });
  }

  resize(w: number, h: number) {
    this.world.resize(w, h);
  }

  exit() {
    this.world.root.removeFromParent();
    this.world.destroy();
    this.el.remove();
    this.settings?.remove();
  }
}
