/**
 * Headless course check: sails every level with the AI and reports times.
 *   npm run sim            — report only
 *   npm run sim -- --write — also write par times into the level JSON
 *   npm run sim -- --boat laser lake-2
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { BoatId } from '../src/config';
import { Race } from '../src/game/race';
import type { VenueFile } from '../src/levels/types';

const args = process.argv.slice(2);
const write = args.includes('--write');
const bi = args.indexOf('--boat');
const boat = (bi >= 0 ? args[bi + 1] : 'optimist') as BoatId;
const only = args.filter((a, i) => !a.startsWith('--') && (bi < 0 || i !== bi + 1));
const PAR_MARGIN = 1.12;

let failures = 0;
for (const venue of ['lake', 'estuary', 'sea', 'cape']) {
  const url = new URL(`../src/levels/data/${venue}.json`, import.meta.url);
  const file = JSON.parse(readFileSync(url, 'utf8')) as VenueFile;
  for (const level of file.levels) {
    if (only.length && !only.includes(level.id)) continue;
    if (level.objective) { console.log(`· ${level.id.padEnd(10)} ${level.name.padEnd(16)} drill — par set by hand (${level.par}s)`); continue; }
    const times: number[] = [];
    let capsizes = 0, hits = 0, ok = true, fouls = 0, ocs = 0, late = 0;
    for (let run = 0; run < 3; run++) {
      const lv = { ...level, seed: level.seed + run * 101 };
      const race = new Race(lv, boat, { aiPlayer: true });
      race.hold = false;
      const dt = 1 / 60;
      let t = 0;
      let started = -1;
      const drain = () => {
        for (const ev of race.events) {
          if (ev.kind === 'course' && ev.ev.type === 'ocs') ocs++;
          if (ev.kind === 'course' && ev.ev.type === 'start' && ev.who.isPlayer) started = race.time;
        }
        race.events.length = 0;
      };
      while (race.phase !== 'done' && t < 500) { race.update(dt); drain(); t += dt; }
      late += Math.max(0, started);
      const p = race.player!;
      // keep the clock running until the rivals are home too (for their times)
      while (t < 700 && race.entrants.some((e) => !e.tracker.finished)) { race.phase = 'racing'; race.update(dt); drain(); t += dt; }
      fouls += race.entrants.reduce((a, e) => a + e.fouls, 0);
      if (!p.tracker.finished) {
        ok = false;
        console.log(`  ✗ ${level.id} run ${run}: DNF at mark ${p.tracker.next}/${p.tracker.total} started=${p.tracker.started} pos=(${p.boat.x.toFixed(0)},${p.boat.y.toFixed(0)})`);
        break;
      }
      times.push(p.tracker.finishTime);
      capsizes += p.tracker.capsizes;
      hits += p.tracker.markHits;
      const rivals = race.entrants.filter((e) => !e.isPlayer);
      if (rivals.length && run === 0) {
        const rt = rivals.map((r) => (r.tracker.finished ? r.tracker.finishTime.toFixed(1) : `DNF@${r.tracker.next}`)).join(', ');
        console.log(`    you ${p.tracker.finishTime.toFixed(1)} · rivals: ${rt}`);
      }
    }
    if (!ok) { failures++; continue; }
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    const par = Math.ceil(avg * PAR_MARGIN);
    console.log(`${ok ? '✓' : '✗'} ${level.id.padEnd(10)} ${level.name.padEnd(16)} ai ${avg.toFixed(1)}s  par→${par}s  capsizes ${capsizes}  hits ${hits}  fouls ${fouls}  ocs ${ocs}  start +${(late / 3).toFixed(1)}s`);
    if (write && boat === 'optimist') level.par = par;
  }
  if (write) writeFileSync(url, JSON.stringify(file, null, 1) + '\n');
}
if (failures) { console.log(`${failures} level(s) failed`); process.exitCode = 1; }
