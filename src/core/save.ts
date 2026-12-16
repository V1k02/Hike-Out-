import { BOATS, BOAT_ORDER, VENUE_UNLOCK, type BoatId } from '../config';
import { LEVELS } from '../levels';
import type { VenueId } from '../levels/types';
import { VENUE_ORDER } from '../levels/venues';

export interface LevelRecord {
  stars: number;
  /** [time, upright, clean] best-run flags */
  flags: [boolean, boolean, boolean];
  best: number;
}

export interface SaveData {
  v: 1;
  levels: Record<string, LevelRecord>;
  boat: BoatId;
  muted: boolean;
  quality: 'auto' | 'high' | 'low';
  seenBoats: BoatId[];
  seenVenues: VenueId[];
  /** Show a ghost of your best run when replaying a level. */
  ghost: boolean;
  /** Show the course minimap during races. */
  minimap: boolean;
}

const KEY = 'hikeout.save.v1';

const fresh = (): SaveData => ({
  v: 1, levels: {}, boat: 'optimist', muted: false, quality: 'auto', seenBoats: ['optimist'], seenVenues: ['lake'],
  ghost: true, minimap: true,
});

class SaveStore {
  data: SaveData;

  constructor() {
    this.data = fresh();
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) this.data = { ...fresh(), ...JSON.parse(raw) };
    } catch {
      /* private mode / corrupted: start fresh */
    }
  }

  persist() {
    try {
      localStorage.setItem(KEY, JSON.stringify(this.data));
    } catch {
      /* ignore quota / private mode */
    }
  }

  /** Stars available in the whole game (3 per course, school included). */
  get maxStars() {
    return Object.values(LEVELS).reduce((a, ls) => a + ls.length * 3, 0);
  }

  get totalStars() {
    return Object.values(this.data.levels).reduce((a, r) => a + r.stars, 0);
  }

  venueStars(v: VenueId) {
    return LEVELS[v].reduce((a, l) => a + (this.data.levels[l.id]?.stars ?? 0), 0);
  }

  venueUnlocked(v: VenueId) {
    return this.totalStars >= VENUE_UNLOCK[v];
  }

  /** A level is playable if its venue is unlocked and the previous level in the venue was finished. */
  levelUnlocked(id: string) {
    // Rules School lessons are always open, in any order.
    if (LEVELS.school.some((l) => l.id === id)) return true;
    for (const v of VENUE_ORDER) {
      const i = LEVELS[v].findIndex((l) => l.id === id);
      if (i < 0) continue;
      if (!this.venueUnlocked(v)) return false;
      if (i === 0) return true;
      return !!this.data.levels[LEVELS[v][i - 1].id];
    }
    return false;
  }

  boatUnlocked(b: BoatId) {
    return this.totalStars >= BOATS[b].unlockStars;
  }

  get unlockedBoats() {
    return BOAT_ORDER.filter((b) => this.boatUnlocked(b));
  }

  /** Records a finished run; returns what changed. */
  record(id: string, flags: [boolean, boolean, boolean], time: number) {
    const stars = flags.filter(Boolean).length;
    const prev = this.data.levels[id];
    const beforeBoats = this.unlockedBoats;
    const beforeVenues = VENUE_ORDER.filter((v) => this.venueUnlocked(v));
    const rec: LevelRecord = prev
      ? { stars: Math.max(prev.stars, stars), flags: stars >= prev.stars ? flags : prev.flags, best: Math.min(prev.best, time) }
      : { stars, flags, best: time };
    this.data.levels[id] = rec;
    this.persist();
    const newBoats = this.unlockedBoats.filter((b) => !beforeBoats.includes(b));
    const newVenues = VENUE_ORDER.filter((v) => this.venueUnlocked(v) && !beforeVenues.includes(v));
    return { rec, newBest: !prev || time < prev.best, newBoats, newVenues, prevStars: prev?.stars ?? 0 };
  }

  set<K extends keyof SaveData>(k: K, v: SaveData[K]) {
    this.data[k] = v;
    this.persist();
  }

  reset() {
    this.data = fresh();
    this.persist();
  }
}

export const save = new SaveStore();
