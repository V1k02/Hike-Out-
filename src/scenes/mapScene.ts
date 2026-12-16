import { Chart } from '../ui/chart';
import { uiRoot } from '../ui/dom';
import { settingsOverlay } from '../ui/screens';
import { audio } from '../core/audio';
import { save } from '../core/save';
import type { Ctx, Scene } from './scene';

/** Level select on a nautical chart. */
export class MapScene implements Scene {
  private ctx: Ctx;
  private chart!: Chart;
  private focus?: string;
  private settings: HTMLElement | null = null;

  constructor(ctx: Ctx, focus?: string) {
    this.ctx = ctx;
    this.focus = focus;
  }

  enter() {
    this.chart = new Chart((id) => this.ctx.toGame(id), () => this.ctx.toTitle(), this.focus, () => this.openSettings());
    uiRoot().append(this.chart.el);
  }

  private openSettings() {
    this.settings?.remove();
    this.settings = settingsOverlay({
      onClose: () => this.closeSettings(),
      onMute: () => { audio.unlock(); audio.setMuted(!audio.muted); save.set('muted', audio.muted); },
      onQuality: (q) => this.ctx.setQuality(q),
    });
    uiRoot().append(this.settings);
  }

  private closeSettings() {
    this.settings?.remove();
    this.settings = null;
  }

  update() {
    if (this.ctx.input.hit('escape')) {
      if (this.settings) this.closeSettings();
      else if (this.chart.cardOpen) this.chart.closeCard();
      else this.ctx.toTitle();
    }
  }

  resize() {
    this.chart.rebuild();
  }

  exit() {
    this.chart.el.remove();
    this.closeSettings();
  }
}
