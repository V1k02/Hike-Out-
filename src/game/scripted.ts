import { DEG, clamp, smoothstep, wrapAngle } from '../core/math';
import type { LessonBoat } from '../levels/types';
import { optimalSheet, type BoatInput, type BoatSim } from '../physics/boat';
import type { Environment } from '../physics/environment';
import { AIController } from './ai';
import type { CourseTracker } from './course';

/**
 * Rules School "stand-on" boat: holds a constant angle to the true wind, trims well,
 * and never alters course to keep clear — like a right-of-way boat should. It may luff
 * (head up) gradually for a while, giving the other boat room to respond (rule 16).
 */
export class HoldPilot extends AIController {
  private twa: number;
  private luff: [number, number, number] | null;

  constructor(boat: BoatSim, tracker: CourseTracker, spec: LessonBoat, seed: number) {
    super(boat, tracker, 1, seed);
    this.twa = spec.twa !== undefined ? spec.twa * DEG : NaN;
    this.luff = spec.luff ?? null;
  }

  update(_dt: number, env: Environment): BoatInput {
    const b = this.boat;
    const w = env.wind.sample(b.x, b.y);
    if (Number.isNaN(this.twa)) this.twa = wrapAngle(w.from - b.heading);
    let twa = this.twa;
    if (this.luff) {
      // ramp up over 2.2 s (giving room to respond), hold, ramp back down
      const [t0, dur, by] = this.luff;
      const t = b.t;
      const k = smoothstep(t0, t0 + 2.2, t) * (1 - smoothstep(t0 + dur, t0 + dur + 1.5, t));
      const side = Math.sign(twa) || 1;
      twa = side * Math.max(b.noGo + 6 * DEG, Math.abs(twa) - by * DEG * k);
    }
    const desired = wrapAngle(w.from - twa);
    this.desired = desired;
    const err = wrapAngle(desired - b.heading);
    const steer = clamp(err * 2.2, -1, 1);
    let sheet = optimalSheet(b.atwa / DEG);
    if (b.heel > 0.62) sheet += (b.heel - 0.62) * 1.6;
    return { steer, trim: 0, sheetAbs: clamp(sheet, 0, 1), hike: b.heel > 0.3 };
  }
}
