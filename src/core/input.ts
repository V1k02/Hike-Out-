import type { BoatInput } from '../physics/boat';

/** Keyboard + touch input, merged into a BoatInput each frame. */
export class Input {
  private keys = new Set<string>();
  private pressed = new Set<string>();
  /** Touch state, written by the touch controls UI. */
  touchSteer = 0;
  touchSheet: number | null = null;
  touchHike = false;
  isTouch = false;
  enabled = true;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      this.keys.add(k);
      this.pressed.add(k);
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
    this.isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    window.addEventListener('touchstart', () => (this.isTouch = true), { passive: true, once: true });
  }

  down(...k: string[]) { return k.some((x) => this.keys.has(x)); }

  /** True once per key press. */
  hit(...k: string[]) {
    let r = false;
    for (const x of k) if (this.pressed.has(x)) r = true;
    return r;
  }

  endFrame() { this.pressed.clear(); }

  /** Whether any keyboard sheet key is being used (so touch slider follows the boat). */
  get keyboardTrim() { return this.down('w', 's', 'arrowup', 'arrowdown'); }

  boatInput(): BoatInput {
    if (!this.enabled) return { steer: 0, trim: 0, sheetAbs: null, hike: false };
    let steer = 0;
    if (this.down('a', 'arrowleft')) steer -= 1;
    if (this.down('d', 'arrowright')) steer += 1;
    if (steer === 0) steer = this.touchSteer;
    let trim = 0;
    if (this.down('w', 'arrowup')) trim += 1;
    if (this.down('s', 'arrowdown')) trim -= 1;
    const hike = this.down(' ', 'shift') || this.touchHike;
    return { steer, trim, sheetAbs: trim === 0 ? this.touchSheet : null, hike };
  }
}
