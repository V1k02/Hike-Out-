import type { BoatSim } from '../physics/boat';

/**
 * Simplified Racing Rules of Sailing, part 2 (when boats meet):
 *  - rule 13: a boat tacking / head to wind keeps clear of boats sailing
 *  - rule 10: on opposite tacks, port tack keeps clear of starboard tack
 *  - rule 12: on the same tack, not overlapped, the boat clear astern keeps clear
 *  - rule 11: on the same tack, overlapped, the windward boat keeps clear
 *  - rule 18: near a mark (inside the zone of three hull lengths) the outside boat gives an
 *    overlapped inside boat room to round; a boat clear astern gives the boat ahead room.
 *    Not between boats on opposite tacks beating to windward, and not while tacking.
 * A boat's tack is set by her windward side; when running (more than 90° from the wind)
 * that is the side opposite her boom, so sailing by the lee does not change tack.
 */
export type FoulReason = 'tacking' | 'port' | 'astern' | 'windward' | 'markroom';

export interface GiveWay { boat: BoatSim; reason: FoulReason }

/** +1 starboard tack (wind over the starboard side), -1 port tack, 0 head to wind / tacking. */
export function tackOf(b: BoatSim): number {
  if (b.atwa < b.noGo) return 0;
  if (b.atwa > Math.PI / 2) return -b.boomSide;
  return b.twa >= 0 ? 1 : -1;
}

/** Zone around a mark: three hull lengths. */
export const zoneOf = (a: BoatSim, b: BoatSim) => 3 * Math.max(a.cfg.length, b.cfg.length);

/** +1 if b is clear ahead of a, -1 if a is clear ahead of b, 0 if overlapped. */
function aheadOf(a: BoatSim, b: BoatSim) {
  const hx = Math.sin(a.heading) + Math.sin(b.heading), hy = -Math.cos(a.heading) - Math.cos(b.heading);
  const hl = Math.hypot(hx, hy) || 1;
  const along = ((b.x - a.x) * hx + (b.y - a.y) * hy) / hl;
  const lat = Math.abs(((b.x - a.x) * hy - (b.y - a.y) * hx) / hl);
  const Lm = (a.cfg.length + b.cfg.length) / 2;
  // Hulls are circles (r = 0.42 L) for contact, so a bow-into-stern hit happens ~0.84 L apart:
  // nearly in line counts as clear astern from 0.55 L, off to one side only from 0.85 L.
  const lim = lat < Lm * 0.35 ? Lm * 0.55 : Lm * 0.85;
  return along > lim ? 1 : along < -lim ? -1 : 0;
}

/** Which of two meeting boats must keep clear, or null (both capsized / both tacking). */
export function giveWay(a: BoatSim, b: BoatSim, windFrom: number, mark: { x: number; y: number } | null = null): GiveWay | null {
  if (a.capsized || b.capsized) return null;
  const ta = tackOf(a), tb = tackOf(b);
  if (ta === 0 && tb === 0) return null;
  // Rule 18: mark-room, for boats about to round the same mark.
  if (mark && ta !== 0 && tb !== 0) {
    const da = Math.hypot(a.x - mark.x, a.y - mark.y), db = Math.hypot(b.x - mark.x, b.y - mark.y);
    const beatingOpposite = ta !== tb && a.atwa < Math.PI / 2 && b.atwa < Math.PI / 2;
    if (Math.min(da, db) < zoneOf(a, b) && !beatingOpposite) {
      const ah = aheadOf(a, b);
      if (ah === 0) return { boat: da > db ? a : b, reason: 'markroom' };
      return { boat: ah > 0 ? a : b, reason: ta === tb ? 'astern' : 'markroom' };
    }
  }
  if (ta === 0) return { boat: a, reason: 'tacking' };
  if (tb === 0) return { boat: b, reason: 'tacking' };
  if (ta !== tb) return ta < 0 ? { boat: a, reason: 'port' } : { boat: b, reason: 'port' };
  // Same tack: clear astern or overlapped?
  const ah = aheadOf(a, b);
  if (ah > 0) return { boat: a, reason: 'astern' };
  if (ah < 0) return { boat: b, reason: 'astern' };
  const ux = Math.sin(windFrom), uy = -Math.cos(windFrom); // upwind
  return a.x * ux + a.y * uy > b.x * ux + b.y * uy ? { boat: a, reason: 'windward' } : { boat: b, reason: 'windward' };
}

export const FOUL_TEXT: Record<FoulReason, string> = {
  port: 'You were on <b>port tack</b> — the boat on <b>starboard tack</b> has right of way. (Running downwind, your tack is the side <b>opposite your boom</b>.)',
  windward: 'You were the <b>windward</b> boat — keep clear of the boat to leeward.',
  astern: 'You were <b>clear astern</b> — keep clear of the boat ahead.',
  tacking: 'You were <b>tacking</b> (or had just tacked) — a boat tacking must keep clear, and a boat that has just gained right of way must give the other room.',
  markroom: 'At the mark the <b>inside</b> boat gets <b>room</b> to round — you were outside (or clear astern) and had to give it.',
};
