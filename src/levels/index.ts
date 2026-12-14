import cape from './data/cape.json';
import estuary from './data/estuary.json';
import lake from './data/lake.json';
import sea from './data/sea.json';
import type { LevelData, VenueFile, VenueId } from './types';

const files = [lake, estuary, sea, cape] as unknown as VenueFile[];

export const LEVELS: Record<VenueId, LevelData[]> = {
  lake: files[0].levels,
  estuary: files[1].levels,
  sea: files[2].levels,
  cape: files[3].levels,
};

export const ALL_LEVELS: LevelData[] = files.flatMap((f) => f.levels);

export const levelById = (id: string) => ALL_LEVELS.find((l) => l.id === id);

export function nextLevel(id: string): LevelData | undefined {
  const i = ALL_LEVELS.findIndex((l) => l.id === id);
  return i >= 0 ? ALL_LEVELS[i + 1] : undefined;
}
