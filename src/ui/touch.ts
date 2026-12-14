import type { Input } from '../core/input';
import { h } from './dom';

/** On-screen touch controls: drag-to-steer zone, sheet slider, hike button. */
export class TouchControls {
  el: HTMLDivElement;
  private knob: HTMLDivElement;
  private knobDot: HTMLDivElement;
  private thumb: HTMLDivElement;
  private sweet: HTMLDivElement;
  private track: HTMLDivElement;
  private input: Input;
  private steerId: number | null = null;
  private steerX0 = 0;
  private sheetId: number | null = null;

  constructor(input: Input) {
    this.input = input;
    this.knobDot = h('div', { class: 'dot' });
    this.knob = h('div', { class: 'knob' }, this.knobDot);
    const zone = h('div', { class: 'steerzone' }, this.knob);
    this.thumb = h('div', { class: 'thumb' }, 'TRIM');
    this.sweet = h('div', { class: 'sweet' });
    this.track = h('div', { class: 'sheet' }, h('div', { class: 'lab', style: 'top:-18px' }, 'IN'), this.sweet, this.thumb, h('div', { class: 'lab', style: 'bottom:-18px' }, 'OUT'));
    const hike = h('button', { class: 'hike' }, 'HIKE');
    this.el = h('div', { class: 'touch' }, zone, this.track, hike);

    zone.addEventListener('pointerdown', (e) => {
      if (this.steerId !== null) return;
      this.steerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const r = zone.getBoundingClientRect();
      this.steerX0 = e.clientX;
      this.knob.style.display = 'block';
      this.knob.style.left = `${e.clientX - r.left}px`;
      this.knob.style.top = `${e.clientY - r.top}px`;
      this.knobDot.style.transform = 'translateX(0)';
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.steerId) return;
      const dx = Math.max(-1, Math.min(1, (e.clientX - this.steerX0) / 60));
      this.input.touchSteer = Math.sign(dx) * Math.pow(Math.abs(dx), 1.3);
      this.knobDot.style.transform = `translateX(${dx * 38}px)`;
    });
    const endSteer = (e: PointerEvent) => {
      if (e.pointerId !== this.steerId) return;
      this.steerId = null;
      this.input.touchSteer = 0;
      this.knob.style.display = 'none';
    };
    zone.addEventListener('pointerup', endSteer);
    zone.addEventListener('pointercancel', endSteer);

    const setSheet = (e: PointerEvent) => {
      const r = this.track.getBoundingClientRect();
      const v = Math.max(0, Math.min(1, (e.clientY - r.top - 20) / (r.height - 40)));
      this.input.touchSheet = v;
    };
    this.track.addEventListener('pointerdown', (e) => {
      this.sheetId = e.pointerId;
      this.track.setPointerCapture(e.pointerId);
      setSheet(e);
    });
    this.track.addEventListener('pointermove', (e) => { if (e.pointerId === this.sheetId) setSheet(e); });
    const endSheet = (e: PointerEvent) => { if (e.pointerId === this.sheetId) this.sheetId = null; };
    this.track.addEventListener('pointerup', endSheet);
    this.track.addEventListener('pointercancel', endSheet);

    const hikeOn = (e: PointerEvent) => { e.preventDefault(); this.input.touchHike = true; hike.classList.add('on'); hike.setPointerCapture(e.pointerId); };
    const hikeOff = () => { this.input.touchHike = false; hike.classList.remove('on'); };
    hike.addEventListener('pointerdown', hikeOn);
    hike.addEventListener('pointerup', hikeOff);
    hike.addEventListener('pointercancel', hikeOff);
  }

  /** Keep the slider showing the boat's actual sheet + sweet spot. */
  update(sheet: number, opt: number, win: number) {
    if (this.sheetId === null && this.input.keyboardTrim) this.input.touchSheet = null;
    const r = this.track.clientHeight || 200;
    const y = 20 + sheet * (r - 40);
    this.thumb.style.top = `${y}px`;
    const lo = Math.max(0, opt - win), hi = Math.min(1, opt + win);
    this.sweet.style.top = `${20 + lo * (r - 40) - 6}px`;
    this.sweet.style.height = `${(hi - lo) * (r - 40) + 12}px`;
  }

  reset() {
    this.input.touchSteer = 0;
    this.input.touchHike = false;
    this.input.touchSheet = null;
  }
}
