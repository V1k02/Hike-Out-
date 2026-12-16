import { CAPSIZE, PHYSICS, type BoatConfig } from '../config';
import { DEG, clamp, damp, invLerp, lerp, smoothstep, table, wrapAngle } from '../core/math';
import type { Environment } from './environment';

export interface BoatInput {
  /** -1 (left) .. 1 (right) */
  steer: number;
  /** -1 (ease out) .. 1 (sheet in) — rate control (keyboard). */
  trim: number;
  /** Absolute sheet target 0 (tight) .. 1 (eased) — touch slider / AI. null = use trim rate. */
  sheetAbs: number | null;
  hike: boolean;
}

export const emptyInput = (): BoatInput => ({ steer: 0, trim: 0, sheetAbs: null, hike: false });

export type BoatEventType = 'tack' | 'gybe' | 'boomCross' | 'capsize' | 'righted' | 'hitMark' | 'hitLand' | 'hitBoat';
export interface BoatEvent { type: BoatEventType; power?: number; /** gybe: boom angle as fraction of fully eased. */ mag?: number }

/** Optimal boom angle (deg) for a true wind angle (deg). */
export const optimalBoom = (atwaDeg: number) => table(PHYSICS.trimCurve, atwaDeg);
/** Optimal sheet value (0 tight .. 1 eased) for a true wind angle (deg). */
export const optimalSheet = (atwaDeg: number) => invLerp(PHYSICS.boomMin, PHYSICS.boomMax, optimalBoom(atwaDeg));
/** 0..1: how far a true wind angle (deg) is inside the reaching "power zone". */
export const powerZone = (atwaDeg: number) =>
  smoothstep(PHYSICS.powerZone[0] - 14, PHYSICS.powerZone[0], atwaDeg) *
  (1 - smoothstep(PHYSICS.powerZone[1], PHYSICS.powerZone[1] + 18, atwaDeg));

/** First polar angle with non-zero speed = edge of the no-go zone (deg). */
export const noGoAngle = (cfg: BoatConfig) => {
  for (const [a, v] of cfg.polar) if (v > 0) return a - 1;
  return 45;
};

export class BoatSim {
  cfg: BoatConfig;
  x: number;
  y: number;
  heading: number;
  speed = 0;
  vx = 0;
  vy = 0;
  rudder = 0;
  /** 0 = sheeted tight, 1 = fully eased. */
  sheet = 0.45;
  /** +1 boom on starboard (right) side, -1 port. */
  boomSide = -1;
  /** Signed actual boom angle (rad, + = starboard). */
  boom = 0;
  boomVel = 0;
  private boomStiff = 30;
  /** Heel magnitude toward leeward, 0..1 (1 = capsize). */
  heel = 0;
  heelVel = 0;
  /** Signed visual heel (+ = heeled to starboard). */
  visHeel = 0;
  hiking = 0;
  stamina = 1;
  capsized = false;
  capsizeT = 0;
  /** Signed true wind angle (rad); + = wind from starboard. */
  twa = 0;
  windSpeed = 1;
  gust = 0;
  polarF = 0;
  trimEff = 1;
  /** 0..1 how much the sail is luffing (too loose / head to wind). */
  luff = 0;
  /** 0..1 how over-sheeted. */
  tight = 0;
  /** Signed trim error (deg): + too loose, - too tight. */
  trimErr = 0;
  sailingSide = 1;
  /** 0..1 how much of the rudder's full turn rate is available at the current speed. */
  turnAuthority = 1;
  /** 0..1 in the power zone (reaching) with good trim. */
  power = 0;
  /** Speed handicap (rivals on easy levels sail a bit slower). */
  perf = 1;
  frozen = false;
  /** 0..1 wind-speed loss from other boats' wind shadow ("dirty air"), set by the race. */
  shadow = 0;
  noGo: number;
  events: BoatEvent[] = [];
  /** Accumulated time (for animations). */
  t = 0;
  waveBob = 0;
  /** Distance sailed (for stats). */
  distance = 0;

  constructor(cfg: BoatConfig, x: number, y: number, heading: number) {
    this.cfg = cfg;
    this.x = x;
    this.y = y;
    this.heading = heading;
    this.noGo = noGoAngle(cfg) * DEG;
  }

  get atwa() { return Math.abs(this.twa); }
  get radius() { return this.cfg.length * 0.42; }

  /** Place the boat facing a heading, resetting dynamics. */
  place(x: number, y: number, heading: number, env: Environment) {
    this.x = x; this.y = y; this.heading = heading;
    this.speed = 0; this.vx = 0; this.vy = 0; this.heel = 0; this.heelVel = 0;
    const w = env.wind.sample(x, y);
    this.twa = wrapAngle(w.from - heading);
    this.boomSide = this.twa >= 0 ? -1 : 1;
    this.sailingSide = Math.sign(this.twa) || 1;
    this.boom = this.boomSide * 20 * DEG;
  }

  update(dt: number, env: Environment, input: BoatInput) {
    this.t += dt;
    const cfg = this.cfg;
    const w = env.wind.sample(this.x, this.y);
    if (this.shadow > 0) w.speed *= 1 - this.shadow;
    this.windSpeed = w.speed;
    this.gust = w.gust;
    this.twa = wrapAngle(w.from - this.heading);

    if (this.capsized) { this.updateCapsize(dt, env, w.from); return; }

    // ---- steering ----------------------------------------------------
    const steerIn = this.frozen ? input.steer * 0.25 : input.steer;
    this.rudder += (steerIn - this.rudder) * damp(cfg.rudderResponse, dt);
    const speedFrac = clamp(this.speed / (cfg.maxSpeed * 0.5), 0, 1);
    // Rudder authority grows with water flow: fast boats tack quickly, slow ones barely turn.
    const flow = Math.pow(clamp(this.speed / (cfg.maxSpeed * PHYSICS.fullTurnSpeed), 0, 1), PHYSICS.turnCurve);
    this.turnAuthority = lerp(cfg.minTurn, 1, flow);
    let turn = cfg.turnRate * DEG * this.rudder * this.turnAuthority;
    // weather helm: heeled boats round up toward the wind
    turn += Math.sign(this.twa) * this.heel * this.heel * cfg.weatherHelm * DEG;
    this.heading = wrapAngle(this.heading + turn * dt);
    this.twa = wrapAngle(w.from - this.heading);
    const atwa = Math.abs(this.twa);
    const atwaDeg = atwa / DEG;

    // ---- sheet -------------------------------------------------------
    if (input.sheetAbs !== null) this.sheet += (input.sheetAbs - this.sheet) * damp(7, dt);
    else this.sheet -= input.trim * PHYSICS.sheetRate * dt;
    this.sheet = clamp(this.sheet, 0, 1);

    // ---- boom side, tacks & gybes --------------------------------------
    const desiredSide = this.twa >= 0 ? -1 : 1;
    if (desiredSide !== this.boomSide) {
      if (atwa < Math.PI / 2) {
        this.boomSide = desiredSide;
      } else if (Math.PI - atwa > PHYSICS.gybeHysteresis * DEG) {
        // Gybe! boom slams across.
        const boomMag = Math.abs(this.boom) / (PHYSICS.boomMax * DEG);
        const power = Math.max(0, w.speed - 0.55) ** 2 * boomMag;
        this.boomSide = desiredSide;
        this.boomStiff = 75;
        this.heelVel += PHYSICS.gybeKick * cfg.gybeRisk * power * (1 - 0.35 * this.hiking);
        this.speed *= 0.97;
        this.events.push({ type: 'gybe', power, mag: boomMag });
      }
    }
    const side = atwa > this.noGo ? Math.sign(this.twa) || 1 : this.sailingSide;
    if (side !== this.sailingSide && atwa > this.noGo + 4 * DEG) {
      if (atwa < Math.PI / 2) this.events.push({ type: 'tack' });
      this.sailingSide = side;
    }

    // ---- boom dynamics -------------------------------------------------
    const B = lerp(PHYSICS.boomMin, PHYSICS.boomMax, this.sheet);
    const windLimit = Math.max(2, atwaDeg - 4);
    const targetMag = Math.min(B, windLimit) * DEG;
    const target = this.boomSide * targetMag;
    const prevBoom = this.boom;
    this.boomStiff += (30 - this.boomStiff) * damp(2.5, dt);
    const boomAcc = (target - this.boom) * this.boomStiff - this.boomVel * 2 * Math.sqrt(this.boomStiff) * 0.75;
    this.boomVel += boomAcc * dt;
    this.boom += this.boomVel * dt;
    if (Math.sign(prevBoom) !== Math.sign(this.boom) && Math.abs(this.boomVel) > 1.2) {
      this.events.push({ type: 'boomCross', power: Math.min(1, Math.abs(this.boomVel) / 8) * w.speed });
    }

    // ---- trim & drive --------------------------------------------------
    const optB = optimalBoom(atwaDeg);
    const err = B - optB;
    this.trimErr = err;
    const wWin = cfg.trimWidth;
    const tWin = wWin * PHYSICS.tightWindowFactor;
    const inIrons = atwa < this.noGo;
    this.luff = inIrons ? 1 : err > 0 ? smoothstep(wWin * 0.35, wWin * 1.7, err) : 0;
    if (B > windLimit) this.luff = Math.max(this.luff, 0.9);
    this.tight = err < 0 ? smoothstep(0, tWin * 1.6, -err) : 0;
    const e = err > 0 ? err / wWin : err / tWin;
    this.trimEff = Math.max(PHYSICS.minTrimEff, Math.exp(-e * e));
    this.polarF = table(cfg.polar, atwaDeg);
    this.power = powerZone(atwaDeg) * smoothstep(0.55, 0.85, this.trimEff);

    const windF = Math.pow(Math.max(0.05, w.speed), PHYSICS.windSpeedExponent);
    const heelDrag = 1 - PHYSICS.heelDragMax * smoothstep(PHYSICS.heelDragStart, 1, this.heel);
    // Swell: surf downwind, slowed slightly by chop upwind.
    let waveF = 1;
    if (env.waves > 0) {
      const s = env.swellAt(this.x, this.y);
      this.waveBob = s;
      const downwind = smoothstep(100, 170, atwaDeg);
      const upwind = 1 - smoothstep(50, 100, atwaDeg);
      waveF = 1 + env.waves * (downwind * 0.16 * Math.max(0, s) - upwind * 0.05 * (1 + s) * 0.5);
    }
    const target_v = this.frozen ? 0 : cfg.maxSpeed * this.perf * this.polarF * this.trimEff * windF * heelDrag * waveF;
    const rate = target_v > this.speed
      ? cfg.accel * (1 + PHYSICS.powerAccel * this.power)
      : cfg.decel + (inIrons ? PHYSICS.ironsDecel : 0);
    this.speed += (target_v - this.speed) * damp(rate, dt);
    this.speed *= 1 - Math.abs(this.rudder) * cfg.turnDrag * speedFrac * dt;
    if (this.speed < 0) this.speed = 0;

    // ---- hiking --------------------------------------------------------
    const wantHike = input.hike && this.stamina > 0.03 && !this.frozen;
    this.hiking += ((wantHike ? 1 : 0) - this.hiking) * damp(PHYSICS.hikeSpeed, dt);
    if (wantHike) this.stamina = Math.max(0, this.stamina - PHYSICS.hikeDrain * dt);
    else this.stamina = Math.min(1, this.stamina + PHYSICS.hikeRecover * dt);

    // ---- heel ----------------------------------------------------------
    const sf =
      table(PHYSICS.sideForce, atwaDeg) * (1 - this.luff * 0.85) * (1 + PHYSICS.tightHeelBonus * this.tight) * cfg.heelPower;
    const force = w.speed * w.speed * sf;
    const righting = cfg.righting * (1 + cfg.hikeStrength * this.hiking * (0.45 + 0.55 * Math.sqrt(this.stamina)));
    const heelTarget = this.frozen ? 0 : (PHYSICS.heelBase * force) / righting;
    const heelAcc = (heelTarget - this.heel) * PHYSICS.heelSpring - this.heelVel * PHYSICS.heelDamping;
    this.heelVel += heelAcc * dt;
    this.heel += this.heelVel * dt;
    if (this.heel < 0) { this.heel = 0; this.heelVel = Math.max(0, this.heelVel); }
    this.visHeel += (this.boomSide * this.heel - this.visHeel) * damp(9, dt);

    if (this.heel >= PHYSICS.capsizeAt) {
      this.capsize();
      return;
    }

    // ---- integrate -------------------------------------------------------
    const fx = Math.sin(this.heading), fy = -Math.cos(this.heading);
    const rx = Math.cos(this.heading), ry = Math.sin(this.heading);
    const leeway = PHYSICS.leeway * force * (1 - 0.5 * speedFrac) * (this.frozen ? 0 : 1);
    const cur = env.currentAt(this.x, this.y);
    const bp = env.boundaryPush(this.x, this.y);
    this.vx = fx * this.speed + rx * this.boomSide * leeway + cur.x + bp.x;
    this.vy = fy * this.speed + ry * this.boomSide * leeway + cur.y + bp.y;
    if (this.frozen) { this.vx = 0; this.vy = 0; }
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.distance += this.speed * dt;
  }

  capsize() {
    this.capsized = true;
    this.capsizeT = 0;
    this.heel = 1;
    this.events.push({ type: 'capsize' });
  }

  private updateCapsize(dt: number, env: Environment, windFrom: number) {
    this.capsizeT += dt;
    const T = CAPSIZE.duration;
    const t = this.capsizeT;
    this.speed *= 1 - damp(3, dt);
    this.rudder *= 1 - damp(4, dt);
    this.hiking *= 1 - damp(6, dt);
    this.stamina = Math.min(1, this.stamina + PHYSICS.hikeRecover * dt);
    // Tip over, lie flat, then right.
    if (t < 0.45) this.heel = lerp(1, 1.65, smoothstep(0, 0.45, t));
    else if (t < T - 1.0) this.heel = 1.65 + Math.sin(t * 3) * 0.03;
    else this.heel = lerp(1.65, 0, smoothstep(T - 1.0, T, t));
    this.visHeel = this.boomSide * this.heel;
    this.luff = 1;
    const cur = env.currentAt(this.x, this.y);
    // Capsized boats drift downwind slowly
    const dx = -Math.sin(windFrom) * 12, dy = Math.cos(windFrom) * 12;
    const fx = Math.sin(this.heading), fy = -Math.cos(this.heading);
    this.vx = fx * this.speed + cur.x + dx;
    this.vy = fy * this.speed + cur.y + dy;
    this.x += this.vx * dt;
    this.y += this.vy * dt;
    // While righting, swing the bow to a close reach on the same tack.
    if (t > T - 1.0) {
      const side = this.sailingSide || 1;
      const goal = wrapAngle(windFrom - side * CAPSIZE.recoverTwa * DEG);
      this.heading = wrapAngle(this.heading + wrapAngle(goal - this.heading) * damp(4, dt));
    }
    if (t >= T) {
      this.capsized = false;
      this.heel = 0;
      this.heelVel = 0;
      this.sheet = Math.max(this.sheet, 0.55);
      this.boomSide = this.twa >= 0 ? -1 : 1;
      this.events.push({ type: 'righted' });
    }
  }
}
