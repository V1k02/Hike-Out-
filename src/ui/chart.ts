import { BOATS, BOAT_ORDER, VENUE_UNLOCK, type BoatId } from '../config';
import { audio } from '../core/audio';
import { formatTime, rng, smoothPoly } from '../core/math';
import { save } from '../core/save';
import { LEVELS } from '../levels';
import type { LessonRule, LevelData } from '../levels/types';
import { ALL_VENUES, VENUES, VENUE_ORDER } from '../levels/venues';
import { h, ICONS, iconButton, STAR_SVG } from './dom';
import { lessonGoalText } from './screens';

const W = 1000, H = 620;

const NODES: Record<string, [number, number][]> = {
  lake: [[128, 190], [168, 150], [222, 140], [268, 168], [262, 222]],
  estuary: [[340, 252], [384, 286], [428, 316], [476, 346], [528, 368]],
  sea: [[650, 150], [700, 112], [752, 146], [806, 112], [858, 152]],
  cape: [[690, 405], [740, 432], [796, 448], [850, 432], [898, 402]],
};
const LABELS: Record<string, [number, number]> = {
  lake: [200, 82], estuary: [430, 400], sea: [754, 62], cape: [800, 376],
};
/** Label positions in portrait VIEW coordinates (chart rotated 90°). */
const LABELS_PORTRAIT: Record<string, [number, number]> = {
  lake: [240, 96], estuary: [128, 470], sea: [470, 600], cape: [340, 790],
};

/** The Rules School pond, bottom-left of the chart (chart coords). */
const POND = { x: 150, y: 522, rx: 92, ry: 50 };
const SCHOOL_LABEL: [number, number] = [150, 436];
const SCHOOL_LABEL_PORTRAIT: [number, number] = [110, 296];
const RULE_TAG: Record<LessonRule, string> = {
  portStarboard: 'Rule 10', penalty: 'Rule 44', windward: 'Rule 11', astern: 'Rule 12',
  downwind: 'Rule 10', dirtyAir: 'Tactics', markRoom: 'Rule 18', start: 'Starting',
};

const MAINLAND = [-40, -40, 600, -40, 586, 50, 622, 118, 592, 190, 616, 262, 582, 330, 604, 392, 646, 432, 704, 458, 764, 486, 830, 478, 902, 462, 942, 488, 888, 530, 808, 560, 760, 604, 700, 660, -40, 660];
const ISLANDS = [
  [692, 262, 712, 248, 736, 256, 730, 276, 704, 280],
  [856, 286, 880, 272, 902, 286, 894, 310, 866, 308],
  [770, 210, 784, 200, 796, 210, 788, 222],
  [940, 200, 962, 190, 976, 206, 960, 220],
];

const pathOf = (pts: number[], smooth = true) => {
  const p = smooth ? smoothPoly(pts, 6) : pts;
  let d = `M${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  for (let i = 2; i < p.length; i += 2) d += ` L${p[i].toFixed(1)} ${p[i + 1].toFixed(1)}`;
  return d + ' Z';
};

function boatIcon(id: BoatId, sail = '#fffcf3') {
  const c = BOATS[id].colors;
  const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');
  const hull = id === 'optimist'
    ? 'M22 14 Q32 10 42 14 L44 52 Q32 56 20 52 Z'
    : id === 'laser' ? 'M32 6 Q44 22 42 54 L22 54 Q20 22 32 6Z' : 'M32 4 Q46 22 44 56 L20 56 Q18 22 32 4Z';
  return `<svg viewBox="0 0 64 64"><ellipse cx="34" cy="36" rx="16" ry="24" fill="rgba(11,58,85,0.15)"/>
    <path d="${hull}" fill="${hex(c.hull)}" stroke="#9aa5b1" stroke-width="1.5"/>
    <path d="M32 ${id === 'optimist' ? 18 : 20} L52 40 Q40 36 32 ${id === 'optimist' ? 44 : 46} Z" fill="${sail}" stroke="#b9b2a2" stroke-width="1.2"/>
    <circle cx="27" cy="40" r="4" fill="${hex(c.accent)}"/></svg>`;
}

/** Full-screen nautical chart: venues, level nodes, boat picker. */
export class Chart {
  el: HTMLDivElement;
  private svg!: SVGSVGElement;
  private card: HTMLElement | null = null;
  private onPlay: (id: string) => void;
  private onBack: () => void;
  private portrait = false;
  private focus?: string;
  private boatsEl!: HTMLDivElement;
  private info!: HTMLDivElement;

  private onSettings?: () => void;

  constructor(onPlay: (id: string) => void, onBack: () => void, focus?: string, onSettings?: () => void) {
    this.onSettings = onSettings;
    this.onPlay = onPlay;
    this.onBack = onBack;
    this.focus = focus;
    this.el = h('div', { class: 'chart interactive' });
    this.build();
  }

  /** Chart coords → view coords (rotated 90° in portrait). */
  private P(x: number, y: number): [number, number] {
    return this.portrait ? [H - y, x] : [x, y];
  }

  build() {
    this.portrait = window.innerHeight > window.innerWidth * 1.05;
    const vw = this.portrait ? H : W, vh = this.portrait ? W : H;
    const artT = this.portrait ? `matrix(0,1,-1,0,${H},0)` : '';
    const R = rng(42);
    let soundings = '';
    for (let i = 0; i < 70; i++) {
      const x = R.range(600, 990), y = R.range(20, 600);
      if (x < 640 && y < 420) continue;
      if (y > 470 && x < 900) continue;
      const [px, py] = this.P(x, y);
      soundings += `<text x="${px.toFixed(0)}" y="${py.toFixed(0)}" class="snd">${Math.floor(R.range(3, 40))}</text>`;
    }
    let grid = '';
    for (let x = 100; x < W; x += 100) grid += `<line x1="${x}" y1="0" x2="${x}" y2="${H}"/>`;
    for (let y = 100; y < H; y += 100) grid += `<line x1="0" y1="${y}" x2="${W}" y2="${y}"/>`;
    const route = VENUE_ORDER.flatMap((v) => NODES[v]).map(([x, y]) => this.P(x, y));
    const routeD = route.map(([x, y], i) => `${i ? 'L' : 'M'}${x} ${y}`).join(' ');
    const [cx, cy] = this.portrait ? [70, 940] : [930, 560];

    const svg = `
<svg class="map" viewBox="-12 -12 ${vw + 24} ${vh + 24}" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="paper" width="6" height="6" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="#e3eef0"/><circle cx="1" cy="1" r="0.5" fill="#d5e5e9"/></pattern>
    <pattern id="landtex" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="#f1e4bd"/><line x1="0" y1="0" x2="0" y2="8" stroke="#e6d5a6" stroke-width="1.4"/></pattern>
    <clipPath id="frame"><rect x="0" y="0" width="${vw}" height="${vh}" rx="6"/></clipPath>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#0b3a55" flood-opacity="0.25"/></filter>
  </defs>
  <style>
    .snd { font: 600 9px Nunito, sans-serif; fill: #8fb0bd; text-anchor: middle; }
    .lbl { font: 600 19px Fredoka, sans-serif; fill: #12455c; text-anchor: middle; }
    .lbl2 { font: 800 10.5px Nunito, sans-serif; fill: #6b8794; text-anchor: middle; letter-spacing: 1.4px; text-transform: uppercase; }
    .num { font: 600 15px Fredoka, sans-serif; fill: #fff; text-anchor: middle; dominant-baseline: central; pointer-events: none; }
  </style>
  <rect x="-12" y="-12" width="${vw + 24}" height="${vh + 24}" fill="#d8cfb4"/>
  <rect x="0" y="0" width="${vw}" height="${vh}" fill="url(#paper)" rx="6"/>
  <g clip-path="url(#frame)"><g transform="${artT}">
    <g stroke="#9cc3cf" stroke-width="1.2" fill="none" stroke-dasharray="2 5" opacity="0.8">
      <path d="${pathOf(MAINLAND)}" transform="translate(26,10)"/>
      <path d="${pathOf(MAINLAND)}" transform="translate(56,22)"/>
      ${ISLANDS.map((p) => `<path d="${pathOf(p)}" transform="translate(4,4) scale(1)"/>`).join('')}
    </g>
    <path d="${pathOf(MAINLAND)}" fill="#cfe6ec" transform="translate(9,4)"/>
    <path d="${pathOf(MAINLAND)}" fill="url(#landtex)" stroke="#b49a63" stroke-width="2"/>
    ${ISLANDS.map((p) => `<path d="${pathOf(p)}" fill="url(#landtex)" stroke="#b49a63" stroke-width="1.6"/>`).join('')}
    <ellipse cx="205" cy="182" rx="108" ry="70" fill="#cfe6ec" stroke="#b49a63" stroke-width="2"/>
    <ellipse cx="205" cy="182" rx="80" ry="48" fill="none" stroke="#9cc3cf" stroke-width="1.2" stroke-dasharray="2 5"/>
    <path d="M290 205 C330 240, 360 270, 420 312 S 540 370, 640 412" stroke="#b49a63" stroke-width="30" fill="none" stroke-linecap="round"/>
    <path d="M290 205 C330 240, 360 270, 420 312 S 540 370, 640 412" stroke="#cfe6ec" stroke-width="26" fill="none" stroke-linecap="round"/>
    <path d="M300 214 C330 240, 360 270, 420 312 S 540 370, 640 412" stroke="#9cc3cf" stroke-width="1.2" fill="none" stroke-dasharray="2 5"/>
    <g stroke="#7a6a48" stroke-width="1.4" fill="#8aa16b" opacity="0.75">
      ${[[70, 60], [90, 300], [330, 120], [430, 180], [160, 380], [300, 470], [480, 520], [520, 110], [380, 460], [40, 420]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5"/><circle cx="${x + 9}" cy="${y + 4}" r="4"/>`).join('')}
    </g>
    <g stroke="#b49a63" stroke-width="1.2" fill="none" opacity="0.6">${[[290, 560], [240, 300], [400, 560]].map(([x, y]) => `<path d="M${x} ${y} l10 -14 l10 14 M${x + 14} ${y} l8 -10 l8 10"/>`).join('')}</g>
    <g transform="translate(905,440)"><rect x="-4" y="-22" width="8" height="22" fill="#fff" stroke="#7a6a48" stroke-width="1.5"/><rect x="-4" y="-16" width="8" height="5" fill="#ff6b3d"/><circle cy="-25" r="5" fill="#ffd23f" opacity="0.9"/></g>
  </g></g>
  <g stroke="#b8cdd4" stroke-width="0.6" opacity="0.6">${this.portrait ? '' : grid}</g>
  ${soundings}
  <g class="school" role="button" aria-label="Rules School">
    <g clip-path="url(#frame)"><g transform="${artT}">${this.pondArt()}</g></g>
  </g>
  <path d="${routeD}" fill="none" stroke="#ff7a45" stroke-width="2.4" stroke-dasharray="1 7" stroke-linecap="round" opacity="0.8"/>
  <g transform="translate(${cx},${cy})" opacity="0.85">
    <circle r="44" fill="none" stroke="#8a7650" stroke-width="1.2"/><circle r="36" fill="none" stroke="#8a7650" stroke-width="0.8" stroke-dasharray="1 3"/>
    <path d="M0 -50 L7 0 L0 50 L-7 0Z" fill="#12455c"/><path d="M-50 0 L0 -7 L50 0 L0 7Z" fill="#4b7486"/>
    <path d="M0 -50 L7 0 L-7 0Z" fill="#ff7a45"/>
    <text y="-56" class="lbl" style="font-size:14px">N</text>
  </g>
  <g class="nodes"></g>
  <rect x="0" y="0" width="${vw}" height="${vh}" fill="none" stroke="#8a7650" stroke-width="3" rx="6"/>
  <rect x="5" y="5" width="${vw - 10}" height="${vh - 10}" fill="none" stroke="#8a7650" stroke-width="1" rx="4" stroke-dasharray="14 6"/>
</svg>`;
    this.el.innerHTML = svg;
    this.svg = this.el.querySelector('svg.map') as SVGSVGElement;
    const nodes = this.svg.querySelector('.nodes')!;
    let markup = '';
    for (const v of VENUE_ORDER) {
      const venue = VENUES[v];
      const unlocked = save.venueUnlocked(v);
      const [lx, ly] = this.portrait ? LABELS_PORTRAIT[v] : this.P(...LABELS[v]);
      const stars = save.venueStars(v);
      markup += `<g filter="url(#soft)"><rect x="${lx - 92}" y="${ly - 22}" width="184" height="44" rx="14" fill="#fffaf0" opacity="0.92"/></g>
        <text x="${lx}" y="${ly - 2}" class="lbl">${unlocked ? '' : '🔒 '}${venue.name}</text>
        <text x="${lx}" y="${ly + 14}" class="lbl2">${unlocked ? `${venue.subtitle} · ★ ${stars}/15` : `★ ${VENUE_UNLOCK[v]} to unlock`}</text>`;
      LEVELS[v].forEach((l, i) => {
        const [x, y] = this.P(...NODES[v][i]);
        const ok = save.levelUnlocked(l.id);
        const rec = save.data.levels[l.id];
        const col = rec ? (rec.stars === 3 ? '#ffc531' : '#38a9c8') : ok ? '#ff7a45' : '#a9b6bb';
        const st = [0, 1, 2].map((k) => `<path transform="translate(${x - 14 + k * 14},${y + 25}) scale(0.5) translate(-12,-12)" d="M12 2.6l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="${rec && rec.stars > k ? '#ffc531' : '#e2dccd'}" stroke="${rec && rec.stars > k ? '#e8a400' : '#c4bba7'}" stroke-width="1.6"/>`).join('');
        const pulse = ok && !rec ? `<circle cx="${x}" cy="${y}" r="17" fill="none" stroke="#ff7a45" stroke-width="2"><animate attributeName="r" values="17;27" dur="1.4s" repeatCount="indefinite"/><animate attributeName="opacity" values="0.8;0" dur="1.4s" repeatCount="indefinite"/></circle>` : '';
        markup += `<g class="node ${ok ? '' : 'locked'}" data-id="${l.id}">
          ${pulse}
          <circle cx="${x}" cy="${y + 3}" r="17" fill="#0b3a55" opacity="0.18"/>
          <circle class="disc" cx="${x}" cy="${y}" r="17" fill="${col}" stroke="#fff" stroke-width="3"/>
          <text x="${x}" y="${y + 1}" class="num">${ok ? i + 1 : '·'}</text>
          ${st}
        </g>`;
      });
    }
    // Rules School label on the pond
    {
      const [lx, ly] = this.portrait ? SCHOOL_LABEL_PORTRAIT : this.P(...SCHOOL_LABEL);
      const st = save.venueStars('school');
      const max = LEVELS.school.length * 3;
      const fresh = !LEVELS.school.some((l) => save.data.levels[l.id]);
      markup += `<g class="school-lbl">
        <g filter="url(#soft)"><rect x="${lx - 84}" y="${ly - 22}" width="168" height="44" rx="14" fill="#fffaf0" opacity="0.94"/></g>
        ${fresh ? `<rect x="${lx - 84}" y="${ly - 22}" width="168" height="44" rx="14" fill="none" stroke="#ff7a45" stroke-width="2.5"><animate attributeName="opacity" values="1;0.2;1" dur="1.6s" repeatCount="indefinite"/></rect>` : ''}
        <text x="${lx}" y="${ly - 2}" class="lbl">📘 ${VENUES.school.name}</text>
        <text x="${lx}" y="${ly + 14}" class="lbl2">${fresh ? 'Learn the rules · tap' : `${LEVELS.school.length} lessons · ★ ${st}/${max}`}</text>
      </g>`;
    }
    nodes.innerHTML = markup;
    for (const sel of ['.school', '.school-lbl']) {
      this.svg.querySelector(sel)?.addEventListener('click', () => { audio.click(); this.openSchool(); });
    }
    nodes.querySelectorAll('.node').forEach((n) => {
      n.addEventListener('click', () => {
        const id = (n as SVGGElement).dataset.id!;
        if (!save.levelUnlocked(id)) { audio.warn(); return; }
        audio.click();
        this.openCard(id);
      });
    });

    // top bar
    const total = h('div', { class: 'card total', html: `${STAR_SVG(true, 24)}<span>${save.totalStars} / ${save.maxStars}</span>` });
    const right = h('div', { class: 'tb-right' }, total);
    if (this.onSettings) right.append(iconButton(ICONS.gear, () => { audio.click(); this.onSettings?.(); }, 'Settings'));
    const top = h('div', { class: 'topbar' }, iconButton(ICONS.back, () => { audio.click(); this.onBack(); }, 'Back'), right);
    this.el.append(top);

    // boats
    this.info = h('div', { class: 'boatinfo' });
    this.boatsEl = h('div', { class: 'card boats' });
    this.renderBoats();
    this.el.append(this.boatsEl);

    if (this.focus?.startsWith('school-')) this.openSchool(this.focus);
    else if (this.focus) {
      const n = this.svg.querySelector(`.node[data-id="${this.focus}"] .disc`);
      n?.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.15)' }, { transform: 'scale(1)' }], { duration: 600, iterations: 2 });
    }
  }

  private renderBoats() {
    this.boatsEl.innerHTML = '';
    const col = h('div', { style: 'display:flex;flex-direction:column;gap:6px' });
    const row = h('div', { style: 'display:flex;gap:10px;justify-content:center' });
    for (const id of BOAT_ORDER) {
      const cfg = BOATS[id];
      const ok = save.boatUnlocked(id);
      const isNew = ok && !save.data.seenBoats.includes(id);
      const card = h('div', { class: `boatcard ${save.data.boat === id ? 'sel' : ''} ${ok ? '' : 'locked'}`, title: cfg.blurb },
        h('div', { html: boatIcon(id) }),
        h('div', { class: 'nm' }, cfg.name),
        h('div', { class: 'lk' }, ok ? (save.data.boat === id ? 'Selected' : 'Tap to pick') : `★ ${cfg.unlockStars} to unlock`),
        isNew ? h('div', { class: 'new' }, 'NEW') : null,
      );
      card.addEventListener('click', () => {
        if (!ok) { audio.warn(); return; }
        audio.click();
        save.set('boat', id);
        if (!save.data.seenBoats.includes(id)) save.set('seenBoats', [...save.data.seenBoats, id]);
        this.renderBoats();
      });
      row.append(card);
    }
    this.info.textContent = BOATS[save.data.boat].blurb;
    col.append(this.info, row);
    this.boatsEl.append(col);
  }

  private openCard(id: string) {
    this.card?.remove();
    const v = ALL_VENUES.find((vv) => LEVELS[vv].some((l) => l.id === id))!;
    const level = LEVELS[v].find((l) => l.id === id) as LevelData;
    const rec = save.data.levels[id];
    const idx = LEVELS[v].indexOf(level) + 1;
    const stars = [0, 1, 2].map((k) => STAR_SVG(!!rec && rec.stars > k, 26)).join('');
    const play = h('button', { class: 'btn interactive', html: `<span style="width:20px;height:20px;display:inline-flex">${ICONS.play}</span><span>Sail!</span>` });
    play.addEventListener('click', () => { audio.click(); this.onPlay(id); });
    const close = iconButton(ICONS.close, () => this.closeCard(), 'Close');
    close.classList.add('close');
    const feats: string[] = [];
    if (level.objective) feats.push(`🎯 ${level.objective.count} ${level.objective.kind}`);
    if (level.courseName) feats.push(`🚩 ${level.courseName}`);
    if (level.wind.gusts) feats.push(level.wind.gusts.strength !== undefined && level.wind.gusts.strength < 0.35 ? '💨 Light puffs' : '💨 Gusts');
    if (level.wind.shiftAmp && level.wind.shiftAmp >= 8) feats.push('↻ Wind shifts');
    if (level.current?.length) feats.push('〰 Current');
    if (level.waves) feats.push('🌊 Swell');
    if (level.rivals) feats.push(`⛵ ${level.rivals} rivals`);
    const ls = level.lesson;
    if (ls) {
      feats.length = 0;
      feats.push(`📘 ${RULE_TAG[ls.rule]}`, `🎯 ${lessonGoalText(level)}`);
    }
    const back = ls ? h('button', { class: 'btn secondary small interactive' }, '‹ Lessons') : null;
    back?.addEventListener('click', () => { audio.click(); this.openSchool(id); });
    const panel = h('div', { class: 'panel levelcard' },
      close,
      h('div', { class: 'lbl2', style: 'font-weight:800;color:#ff7a45;letter-spacing:1.4px;font-size:12px;text-transform:uppercase' }, `${VENUES[v].name} · ${idx}`),
      h('h3', {}, level.name),
      h('p', {}, level.blurb ?? ''),
      h('div', { class: 'stats' },
        h('span', { class: 'chip', html: stars }),
        ls ? null : h('span', { class: 'chip' }, level.rivals ? (level.goalPlace && level.goalPlace > 1 ? `🏁 Top ${level.goalPlace} for ★` : '🏁 Win for ★') : `⏱ Par ${formatTime(level.par)}`),
        rec ? h('span', { class: 'chip' }, `Best ${formatTime(rec.best)}`) : null,
        ...feats.map((f) => h('span', { class: 'chip' }, f)),
      ),
      back ? h('div', { class: 'btnrow' }, back, play) : play,
    );
    const ov = h('div', { class: 'overlay' }, panel);
    ov.addEventListener('click', (e) => { if (e.target === ov) this.closeCard(); });
    this.card = ov;
    this.el.append(ov);
  }

  /** The pond's art, in chart coordinates (drawn under the venue's rotate-for-portrait transform). */
  private pondArt() {
    const { x, y, rx, ry } = POND;
    const buoys: [number, number][] = [[x - 40, y - 18], [x + 34, y - 26], [x + 10, y + 26]];
    return `
      <ellipse cx="${x + 6}" cy="${y + 4}" rx="${rx + 6}" ry="${ry + 4}" fill="#e6d5a6" opacity="0.7"/>
      <ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="#cfe6ec" stroke="#b49a63" stroke-width="2"/>
      <ellipse cx="${x}" cy="${y}" rx="${rx - 22}" ry="${ry - 14}" fill="none" stroke="#9cc3cf" stroke-width="1.2" stroke-dasharray="2 5"/>
      <path d="M${x - 30} ${y + 12} l40 -10 l30 14" stroke="#ff7a45" stroke-width="1.4" fill="none" stroke-dasharray="3 4" opacity="0.8"/>
      ${buoys.map(([bx, by]) => `<circle cx="${bx}" cy="${by}" r="4" fill="#ffd23f" stroke="#8a7650" stroke-width="1.2"/>`).join('')}
      <g transform="translate(${x + 54},${y + 6}) rotate(-35)"><path d="M0 -8 Q4 -2 3 7 L-3 7 Q-4 -2 0 -8Z" fill="#fff" stroke="#5c7a86" stroke-width="1"/><path d="M0 -4 L-7 4 L0 4Z" fill="#ff7a45"/></g>
      <g transform="translate(${x - 52},${y + 8}) rotate(25)"><path d="M0 -8 Q4 -2 3 7 L-3 7 Q-4 -2 0 -8Z" fill="#fff" stroke="#5c7a86" stroke-width="1"/><path d="M0 -4 L7 4 L0 4Z" fill="#38a9c8"/></g>
      <rect x="${x - 98}" y="${y + 30}" width="30" height="5" fill="#a07f4a" transform="rotate(-20 ${x - 83} ${y + 32})"/>
      <g transform="translate(${x - 108},${y + 46})"><rect x="-13" y="-12" width="26" height="16" rx="2" fill="#fffaf0" stroke="#7a6a48" stroke-width="1.4"/><path d="M-16 -12 L0 -22 L16 -12Z" fill="#ff7a45" stroke="#7a6a48" stroke-width="1.4"/><line x1="20" y1="4" x2="20" y2="-26" stroke="#7a6a48" stroke-width="1.4"/><path d="M20 -26 L32 -22 L20 -18Z" fill="#38a9c8"/></g>`;
  }

  /** Rules School lesson list. */
  private openSchool(focus?: string) {
    this.card?.remove();
    const rows = LEVELS.school.map((l, i) => {
      const rec = save.data.levels[l.id];
      const stars = [0, 1, 2].map((k) => STAR_SVG(!!rec && rec.stars > k, 16)).join('');
      const row = h('button', { class: `lesson-row interactive ${l.id === focus ? 'focus' : ''} ${rec ? 'done' : ''}` },
        h('span', { class: 'n' }, String(i + 1)),
        h('span', { class: 'nm' }, h('b', {}, l.name), h('small', {}, `${RULE_TAG[l.lesson!.rule]} · ${l.blurb ?? ''}`)),
        h('span', { class: 'st', html: stars }),
      );
      row.addEventListener('click', () => { audio.click(); this.openCard(l.id); });
      return row;
    });
    const close = iconButton(ICONS.close, () => this.closeCard(), 'Close');
    close.classList.add('close');
    const panel = h('div', { class: 'panel levelcard schoolcard' },
      close,
      h('div', { class: 'lbl2', style: 'font-weight:800;color:#ff7a45;letter-spacing:1.4px;font-size:12px;text-transform:uppercase' }, `${VENUES.school.subtitle} · ★ ${save.venueStars('school')}/${LEVELS.school.length * 3}`),
      h('h3', {}, VENUES.school.name),
      h('p', {}, 'Short lessons on the racing rules and racing skills. Each one shows the situation first, then you sail it. A foul ends the lesson. Play them in any order.'),
      h('div', { class: 'lessons' }, ...rows),
    );
    const ov = h('div', { class: 'overlay' }, panel);
    ov.addEventListener('click', (e) => { if (e.target === ov) this.closeCard(); });
    this.card = ov;
    this.el.append(ov);
    panel.querySelector('.focus')?.scrollIntoView({ block: 'nearest' });
  }

  closeCard() {
    this.card?.remove();
    this.card = null;
  }

  get cardOpen() { return !!this.card; }

  rebuild() {
    const p = window.innerHeight > window.innerWidth * 1.05;
    if (p !== this.portrait) {
      this.el.innerHTML = '';
      this.card = null;
      this.build();
    }
  }
}
