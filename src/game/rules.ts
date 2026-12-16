import type { BoatSim } from '../physics/boat';

/**
 * Simplified Racing Rules of Sailing, part 2 (when boats meet):
 *  - rule 13: a boat tacking / head to wind keeps clear of boats sailing
 *  - rule 10: on opposite tacks, port tack keeps clear of starboard tack
 *  - rule 12: on the same tack, not overlapped, the boat clear astern keeps clear
 *  - rule 11: on the same tack, overlapped, the windward boat keeps clear
 */
export type FoulReason = 'tacking' | 'port' | 'astern' | 'windward';

export interface GiveWay { boat: BoatSim; reason: FoulReason }

/** +1 starboard tack (wind over the starboard side), -1 port tack, 0 head to wind / tacking. */
export function tackOf(b: BoatSim): number {
  if (b.atwa < b.noGo) return 0;
  return b.twa >= 0 ? 1 : -1;
}

/** Which of two meeting boats must keep clear, or null (both capsized / both tacking). */
export function giveWay(a: BoatSim, b: BoatSim, windFrom: number): GiveWay | null {
  if (a.capsized || b.capsized) return null;
  const ta = tackOf(a), tb = tackOf(b);
  if (ta === 0 && tb === 0) return null;
  if (ta === 0) return { boat: a, reason: 'tacking' };
  if (tb === 0) return { boat: b, reason: 'tacking' };
  if (ta !== tb) return ta < 0 ? { boat: a, reason: 'port' } : { boat: b, reason: 'port' };
  // Same tack: clear astern or overlapped?
  const hx = Math.sin(a.heading) + Math.sin(b.heading), hy = -Math.cos(a.heading) - Math.cos(b.heading);
  const hl = Math.hypot(hx, hy) || 1;
  const along = ((b.x - a.x) * hx + (b.y - a.y) * hy) / hl; // + = b ahead of a
  const Lm = (a.cfg.length + b.cfg.length) / 2;
  if (along > Lm * 0.85) return { boat: a, reason: 'astern' };
  if (along < -Lm * 0.85) return { boat: b, reason: 'astern' };
  const ux = Math.sin(windFrom), uy = -Math.cos(windFrom); // upwind
  return a.x * ux + a.y * uy > b.x * ux + b.y * uy ? { boat: a, reason: 'windward' } : { boat: b, reason: 'windward' };
}

export const FOUL_TEXT: Record<FoulReason, string> = {
  port: 'You were on <b>port tack</b> — the boat on <b>starboard tack</b> has right of way.',
  windward: 'You were the <b>windward</b> boat — keep clear of the boat to leeward.',
  astern: 'You were <b>clear astern</b> — keep clear of the boat ahead.',
  tacking: 'You were <b>tacking</b> — a boat tacking must keep clear.',
};
