import { Chart } from '../ui/chart';
import { uiRoot } from '../ui/dom';
import type { Ctx, Scene } from './scene';

/** Level select on a nautical chart. */
export class MapScene implements Scene {
  private ctx: Ctx;
  private chart!: Chart;
  private focus?: string;

  constructor(ctx: Ctx, focus?: string) {
    this.ctx = ctx;
    this.focus = focus;
  }

  enter() {
    this.chart = new Chart((id) => this.ctx.toGame(id), () => this.ctx.toTitle(), this.focus);
    uiRoot().append(this.chart.el);
  }

  update() {
    if (this.ctx.input.hit('escape')) {
      if (this.chart.cardOpen) this.chart.closeCard();
      else this.ctx.toTitle();
    }
  }

  resize() {
    this.chart.rebuild();
  }

  exit() {
    this.chart.el.remove();
  }
}
