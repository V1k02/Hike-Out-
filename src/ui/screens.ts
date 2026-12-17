import { BOATS, type BoatId } from '../config';
import { audio } from '../core/audio';
import { formatTime } from '../core/math';
import type { LevelData, VenueId } from '../levels/types';
import { VENUES } from '../levels/venues';
import { courseBoard } from './courseMap';
import { lessonDemo } from './lessonDemo';
import { FOUL_TEXT, type FoulReason } from '../game/rules';
import { LEVELS } from '../levels';
import { h, ICONS, STAR_SVG } from './dom';
import { save } from '../core/save';

const btn = (label: string, icon: string, cls: string, onClick: () => void) => {
  const b = h('button', { class: `btn ${cls} interactive`, html: `${icon ? `<span style="width:20px;height:20px;display:inline-flex">${icon}</span>` : ''}<span>${label}</span>` });
  b.addEventListener('click', () => { audio.click(); onClick(); });
  return b;
};

const fmtKeys = (s: string) =>
  s.replace(/\b(A|D|W|S|SPACE|R|ESC)\b(?![a-z])/g, '<kbd>$1</kbd>').replace(/([←→↑↓])/g, '<kbd>$1</kbd>');

export function introOverlay(level: LevelData, boat: BoatId, isTouch: boolean, onGo: () => void): HTMLDivElement {
  const v = VENUES[level.venue];
  const idx = Number(level.id.split('-')[1]);
  let tips = level.tips ?? [];
  if (isTouch) {
    tips = tips.map((t) =>
      t.replace('Steer with A / D (or ← →). Drag on the left side on touch screens.', 'Steer by dragging left/right anywhere on the left side of the screen.')
        .replace('Trim with W / S (or ↑ ↓)', 'Trim with the slider on the right')
        .replace('Hold SPACE to HIKE OUT', 'Hold the HIKE button to hike out')
        .replace(' (S / ↓)', '')
        .replace(/W \/ S|\(W\)|\(S\)/g, 'the sheet slider')
        .replace('A / D', 'the steering drag'),
    );
  }
  const list = h('ul', {}, ...tips.map((t) => h('li', {}, h('span', { html: fmtKeys(t) }))));
  const o = level.objective;
  const ls = level.lesson;
  const goal = level.goalPlace && level.goalPlace > 1 ? `Top ${level.goalPlace} of ${(level.rivals ?? 0) + 1}` : `Beat ${level.rivals} rival${level.rivals === 1 ? '' : 's'}`;
  const meta = ls ? h('div', { class: 'meta' },
    h('span', { class: 'chip' }, `⛵ ${BOATS[boat].name}`),
    h('span', { class: 'chip goal' }, `🎯 ${lessonGoalText(level)}`),
  ) : h('div', { class: 'meta' },
    h('span', { class: 'chip' }, `⛵ ${BOATS[boat].name}`),
    o ? h('span', { class: 'chip goal' }, `🎯 ${o.count} ${o.kind}`) : null,
    h('span', { class: 'chip' }, level.rivals ? `🏁 ${goal}` : `⏱ Par ${formatTime(level.par)}`),
    !o ? h('span', { class: 'chip' }, `◎ ${level.marks.length} leg${level.marks.length === 0 ? '' : 's'} + finish`) : null,
  );
  const go = btn(isTouch ? 'Tap to start' : 'Ready  (Space)', ICONS.play, '', onGo);
  const panel = h('div', { class: 'panel intro' },
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'venue' }, `${v.name} · ${idx}/${LEVELS[level.venue].length}`),
        h('h2', {}, level.name),
        h('div', { class: 'sub' }, level.blurb ?? ''),
        ls ? h('div', { class: 'rulebox', html: ls.rule_text }) : null,
        tips.length ? list : null,
        meta,
      ),
      ls ? lessonDemo(ls.rule) : courseBoard(level),
    ),
    h('div', { class: 'row' }, go),
  );
  return h('div', { class: `overlay clear ${ls ? 'lesson' : ''}` }, panel);
}

/** The second-star goal of a Rules School lesson, as shown before the start. */
export function lessonGoalText(level: LevelData): string {
  const ls = level.lesson!;
  switch (ls.rule) {
    case 'penalty': return 'Both turns, then finish';
    case 'dirtyAir': return `Under ${ls.dirtyMax ?? 5} s in dirty air`;
    case 'start': return `Start within ${ls.startWithin ?? 2} s of GO`;
    default: return ls.beat ? `Finish ahead of ${ls.beat}` : `Finish under ${formatTime(level.par).replace(/\.\d$/, '')}`;
  }
}

/** A foul in a Rules School lesson ends the run: explain the rule and replay the demo. */
export function lessonFailOverlay(o: { level: LevelData; reason: FoulReason; victim: string; onRetry: () => void; onMap: () => void }) {
  const ls = o.level.lesson!;
  const panel = h('div', { class: 'panel lessonfail' },
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'venue' }, o.level.name),
        h('h2', {}, `Foul with ${o.victim}!`),
        h('div', { class: 'sub', html: ls.rule === 'downwind' ? FOUL_TEXT[o.reason] : FOUL_TEXT[o.reason].replace(/ \(Running downwind[^)]*\.\)/, '') }),
        h('div', { class: 'rulebox', html: ls.rule_text }),
      ),
      lessonDemo(ls.rule),
    ),
    h('div', { class: 'row' }, btn('Chart', ICONS.map, 'secondary small', o.onMap), btn('Try again', ICONS.retry, '', o.onRetry)),
  );
  return h('div', { class: 'overlay' }, panel);
}

/** Settings: sound, ghost, minimap, graphics. Changes save immediately. */
export function settingsOverlay(o: { onClose: () => void; onMute: () => void; onQuality: (q: 'auto' | 'high' | 'low') => void; onChange?: () => void }) {
  const toggle = (label: string, desc: string, get: () => boolean, set: (v: boolean) => void) => {
    const sw = h('button', { class: `switch interactive ${get() ? 'on' : ''}`, 'aria-label': label });
    sw.addEventListener('click', () => {
      audio.click();
      set(!get());
      sw.classList.toggle('on', get());
      o.onChange?.();
    });
    return h('div', { class: 'set-row' }, h('div', { class: 'set-txt' }, h('b', {}, label), h('span', {}, desc)), sw);
  };
  const qs = (['auto', 'high', 'low'] as const).map((q) => {
    const b = h('button', { class: `seg interactive ${save.data.quality === q ? 'on' : ''}` }, q === 'auto' ? 'Auto' : q === 'high' ? 'High' : 'Low');
    b.addEventListener('click', () => {
      audio.click();
      o.onQuality(q);
      for (const x of qs) x.classList.toggle('on', x === b);
    });
    return b;
  });
  const panel = h('div', { class: 'panel settings' },
    h('h2', {}, 'Settings'),
    toggle('Sound', 'Wind, water and effects', () => !audio.muted, () => o.onMute()),
    toggle('Ghost of best run', 'Race against a replay of your best time on levels you have finished', () => save.data.ghost, (v) => save.set('ghost', v)),
    toggle('Course minimap', 'Small course map in the corner during races', () => save.data.minimap, (v) => save.set('minimap', v)),
    h('div', { class: 'set-row' }, h('div', { class: 'set-txt' }, h('b', {}, 'Graphics'), h('span', {}, 'Low renders fewer pixels on slower devices')), h('div', { class: 'segs' }, ...qs)),
    h('div', { class: 'row' }, btn('Done', '', '', o.onClose)),
  );
  return h('div', { class: 'overlay' }, panel);
}

export function pauseOverlay(o: { onResume: () => void; onRestart: () => void; onMap: () => void; onMute: () => void; onSettings: () => void; muted: boolean; isTouch: boolean }) {
  const mute = btn(o.muted ? 'Sound off' : 'Sound on', o.muted ? ICONS.mute : ICONS.sound, 'secondary small', () => {
    o.onMute();
    const m = audio.muted;
    mute.innerHTML = `<span style="width:20px;height:20px;display:inline-flex">${m ? ICONS.mute : ICONS.sound}</span><span>${m ? 'Sound off' : 'Sound on'}</span>`;
  });
  const keys = o.isTouch ? '' : `<div class="sub" style="margin-top:16px;font-size:13px;line-height:1.7">
    <kbd>A</kbd><kbd>D</kbd> steer · <kbd>W</kbd><kbd>S</kbd> trim · <kbd>Space</kbd> hike · <kbd>R</kbd> restart · <kbd>Esc</kbd> pause</div>`;
  const panel = h('div', { class: 'panel' },
    h('h2', {}, 'Paused'),
    h('div', { class: 'row' }, btn('Resume', ICONS.play, '', o.onResume)),
    h('div', { class: 'row' }, btn('Restart', ICONS.retry, 'secondary small', o.onRestart), btn('Chart', ICONS.map, 'secondary small', o.onMap), mute,
      btn('Settings', ICONS.gear, 'secondary small', o.onSettings)),
    h('div', { html: keys }),
  );
  return h('div', { class: 'overlay' }, panel);
}

export interface ResultInfo {
  level: LevelData;
  time: number;
  best: number;
  newBest: boolean;
  flags: [boolean, boolean, boolean];
  labels: [string, string, string];
  place: number;
  fleet: number;
  newBoats: BoatId[];
  newVenues: VenueId[];
  hasNext: boolean;
  onRetry: () => void;
  onMap: () => void;
  onNext: () => void;
}

export function resultsOverlay(r: ResultInfo): HTMLDivElement {
  const slots = r.flags.map((got, i) =>
    h('div', { class: `starslot ${got ? 'pending' : ''}` },
      h('div', { class: 's', html: `${STAR_SVG(false, 64)}<div class="on">${STAR_SVG(true, 64)}</div>` }),
      h('div', { class: 'why' }, r.labels[i]),
    ),
  );
  const unlocks: HTMLElement[] = [];
  for (const b of r.newBoats) unlocks.push(h('div', { class: 'unlock' }, `🎉 New boat unlocked: ${BOATS[b].name}!`));
  for (const v of r.newVenues) unlocks.push(h('div', { class: 'unlock' }, `🗺️ New venue unlocked: ${VENUES[v].name}!`));
  const title = r.level.lesson ? 'Lesson complete!' : r.fleet > 1 ? (r.place === 1 ? 'Victory!' : `${r.place}${r.place === 2 ? 'nd' : r.place === 3 ? 'rd' : 'th'} place`) : 'Finished!';
  const next = btn('Next', ICONS.next, '', r.onNext);
  if (!r.hasNext) next.style.display = 'none';
  const panel = h('div', { class: 'panel results' },
    h('div', { class: 'sub', style: 'margin:0' }, r.level.name),
    h('h2', {}, title),
    h('div', { class: 'time' }, formatTime(r.time)),
    h('div', { class: `best ${r.newBest ? 'new' : ''}` }, r.newBest ? '★ New best time!' : `Best ${formatTime(r.best)}`),
    h('div', { class: 'stars' }, ...slots),
    ...unlocks,
    h('div', { class: 'row' }, btn('Retry', ICONS.retry, 'secondary small', r.onRetry), btn('Chart', ICONS.map, 'secondary small', r.onMap), next),
  );
  // animate stars in, one by one
  let k = 0;
  r.flags.forEach((got, i) => {
    if (!got) return;
    const delay = 450 + k * 420;
    k++;
    setTimeout(() => {
      slots[i].classList.add('got');
      audio.star(i);
      const s = slots[i].querySelector('.s') as HTMLElement;
      for (let j = 0; j < 10; j++) {
        const a = (j / 10) * Math.PI * 2;
        const sp = h('div', { class: 'spark' });
        sp.style.setProperty('--dx', `${Math.cos(a) * 46}px`);
        sp.style.setProperty('--dy', `${Math.sin(a) * 46}px`);
        if (j % 2) sp.style.background = '#ff7a45';
        s.append(sp);
        setTimeout(() => sp.remove(), 800);
      }
    }, delay);
  });
  return h('div', { class: 'overlay' }, panel);
}
