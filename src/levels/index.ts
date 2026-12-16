import cape from './data/cape.json';
import estuary from './data/estuary.json';
import lake from './data/lake.json';
import school from './data/school.json';
import sea from './data/sea.json';
import type { LevelData, VenueFile, VenueId } from './types';

const files = [lake, estuary, sea, cape, school] as unknown as VenueFile[];

export const LEVELS: Record<VenueId, LevelData[]> = {
  lake: files[0].levels,
  estuary: files[1].levels,
  sea: files[2].levels,
  cape: files[3].levels,
  school: files[4].levels,
};

export const ALL_LEVELS: LevelData[] = files.flatMap((f) => f.levels);

export const levelById = (id: string) => ALL_LEVELS.find((l) => l.id === id);

/** Next level: the next lesson in the Rules School, else the next course of the main voyage. */
export function nextLevel(id: string): LevelData | undefined {
  const l = levelById(id);
  if (!l) return undefined;
  const list = l.venue === 'school' ? LEVELS.school : ALL_LEVELS.filter((x) => x.venue !== 'school');
  return list[list.indexOf(l) + 1];
}
