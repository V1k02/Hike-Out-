import { formatTime } from '../core/math';
import { h, ICONS, iconButton } from './dom';

export interface HudState {
  time: number;
  penalty: number;
  next: number;
  total: number;
  started: boolean;
  onFinish: boolean;
  place: number;
  fleet: number;
  speedKn: number;
  heel: number;
  windFrom: number;
  windKn: number;
  gust: number;
  heading: number;
  noGo: number;
  sheet: number;
  sheetOpt: number;
  sheetWin: number;
  luff: number;
  tight: number;
  stamina: number;
  hiking: number;
  /** 0..1 reaching power zone with good trim. */
  power: number;
  /** In another boat's wind shadow. */
  dirty?: boolean;
  /** Start sequence running: `time` is negative (seconds to GO). */
  pre?: boolean;
  /** Over the start line: early before GO, or OCS after it. */
  over?: 'early' | 'ocs' | null;
  /** Penalty turns owed and progress 0..1 of the one in hand. */
  owed?: number;
  turnProg?: number;
}

const arc = (r: number, a0: number, a1: number) => {
  // angles in degrees, 0 = up, clockwise
  const p = (a: number) => [Math.sin((a * Math.PI) / 180) * r, -Math.cos((a * Math.PI) / 180) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

const ordinal = (n: number) => n + (n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th');

/** In-race HUD: timer, progress, speed, heel, wind dial, trim gauge, stamina, toasts, coach tips. */
export class Hud {
  el: HTMLDivElement;
  private timeNum: HTMLSpanElement;
  private pen: HTMLSpanElement;
  private pips: HTMLDivElement;
  private placeEl: HTMLDivElement;
  private speedNum: HTMLSpanElement;
  private heelNeedle: SVGGElement;
  private heelBox: HTMLDivElement;
  private windBox: HTMLDivElement;
  private windNoGo: SVGPathElement;
  private windArrow: SVGGElement;
  private windBoat: SVGGElement;
  private windKn: HTMLDivElement;
  private windPz: SVGGElement;
  private speedBox!: HTMLDivElement;
  private trimSweet: HTMLDivElement;
  private trimHandle: HTMLDivElement;
  private stamina: HTMLDivElement;
  private staminaFill: HTMLDivElement;
  private toasts: HTMLDivElement;
  private coach: HTMLDivElement;
  private countdown: HTMLDivElement;
  private timerCard!: HTMLDivElement;
  private overEl: HTMLDivElement;
  private penCard: HTMLDivElement;
  private penRing: SVGCircleElement;
  private penText: HTMLSpanElement;
  offscreen: HTMLDivElement;
  private offArrow: HTMLDivElement;
  private offDist: HTMLDivElement;
  private last = { time: '', pen: '', pips: '', place: '', speed: '', kn: '', noGo: -1, over: '' };
  private coachTimer = 0;
  muteBtn: HTMLButtonElement;

  private finishPip: boolean;

  constructor(opts: { onPause: () => void; onMute: () => void; muted: boolean; total: number; rivals: number; progressLabel?: string; finishPip?: boolean }) {
    this.finishPip = opts.finishPip ?? true;
    this.timeNum = h('span', { class: 'num' }, '0:00.0');
    this.pen = h('span', { class: 'pen' });
    this.pips = h('div', { class: 'pips' });
    this.placeEl = h('div', { class: 'card place' });
    if (!opts.rivals) this.placeEl.style.display = 'none';

    this.speedNum = h('span', { class: 'num' }, '0.0');
    const heelSvg = `
      <svg viewBox="-66 -62 132 70">
        <path d="${arc(52, -90, 90)}" stroke="#d8e4e8" stroke-width="11" fill="none" stroke-linecap="round"/>
        <path d="${arc(52, -90, -72)}" stroke="#ff4d4d" stroke-width="11" fill="none" stroke-linecap="round"/>
        <path d="${arc(52, 72, 90)}" stroke="#ff4d4d" stroke-width="11" fill="none" stroke-linecap="round"/>
        <path d="${arc(52, -72, -50)}" stroke="#ffc531" stroke-width="11" fill="none"/>
        <path d="${arc(52, 50, 72)}" stroke="#ffc531" stroke-width="11" fill="none"/>
        <path d="${arc(52, -50, 50)}" stroke="#7ed9a6" stroke-width="11" fill="none"/>
        <g class="needle"><path d="M0 4 L-4 0 L0 -48 L4 0 Z" fill="#12455c"/><circle r="6" fill="#12455c"/></g>
        <g transform="translate(0,-14)"><ellipse rx="16" ry="5" fill="#fff" stroke="#12455c" stroke-width="2"/></g>
      </svg>`;
    this.heelBox = h('div', { class: 'card gauge heel' }, h('div', { html: heelSvg }), h('div', { class: 'lbl' }, 'Heel'));
    this.heelNeedle = this.heelBox.querySelector('.needle') as SVGGElement;

    const windSvg = `
      <svg viewBox="-50 -50 100 100">
        <circle r="46" fill="#eef6f8" stroke="#d1e1e6" stroke-width="2"/>
        <g class="pz" stroke="rgba(47,191,113,0.55)" stroke-width="7" fill="none">
          <path d="${arc(40, 75, 120)}"/><path d="${arc(40, -120, -75)}"/>
        </g>
        <path class="nogo" fill="rgba(255,77,77,0.28)" stroke="rgba(255,77,77,0.6)" stroke-width="1"/>
        <g fill="#9ab7c2">${[0, 90, 180, 270].map((a) => `<rect x="-1" y="-45" width="2" height="6" transform="rotate(${a})"/>`).join('')}</g>
        <text y="-30" text-anchor="middle" font-family="Fredoka" font-weight="600" font-size="10" fill="#9ab7c2">N</text>
        <g class="boat"><path d="M0 -20 C6 -12 7 0 6 14 L-6 14 C-7 0 -6 -12 0 -20Z" fill="#fff" stroke="#12455c" stroke-width="2.2" stroke-linejoin="round"/></g>
        <g class="warrow"><path d="M0 -46 L0 -26" stroke="#12455c" stroke-width="4" stroke-linecap="round"/><path d="M-7 -30 L0 -20 L7 -30 Z" fill="#12455c"/>
          <path d="M-9 -47 L-9 -38 M9 -47 L9 -38" stroke="#12455c" stroke-width="2" stroke-linecap="round" opacity="0.5"/></g>
      </svg>`;
    this.windBox = h('div', { class: 'card gauge wind' }, h('div', { html: windSvg }), (this.windKn = h('div', { class: 'kn' }, '')));
    this.windNoGo = this.windBox.querySelector('.nogo') as SVGPathElement;
    this.windArrow = this.windBox.querySelector('.warrow') as SVGGElement;
    this.windBoat = this.windBox.querySelector('.boat') as SVGGElement;
    this.windPz = this.windBox.querySelector('.pz') as SVGGElement;

    this.trimSweet = h('div', { class: 'sweet' });
    this.trimHandle = h('div', { class: 'handle' });
    const trim = h('div', { class: 'card gauge trim' },
      h('div', { class: 'lbl' }, 'Trim'),
      h('div', { class: 'ends' }, 'IN'),
      h('div', { class: 'track' }, this.trimSweet, this.trimHandle),
      h('div', { class: 'ends' }, 'OUT'),
    );

    this.staminaFill = h('div', { class: 'fill' });
    this.stamina = h('div', { class: 'card stamina' }, h('span', { class: 'lbl' }, 'HIKE'), h('div', { class: 'bar' }, this.staminaFill));
    this.toasts = h('div', { class: 'toasts' });
    this.coach = h('div', { class: 'card coach hidden' });
    this.countdown = h('div', { class: 'countdown' });
    this.offArrow = h('div', { class: 'arrow', html: ICONS.arrow });
    this.offDist = h('div', { class: 'dist' });
    this.offscreen = h('div', { class: 'offscreen' }, this.offArrow, this.offDist);

    this.overEl = h('div', { class: 'card flag over hidden' });
    this.penCard = h('div', { class: 'card flag penturn hidden', html: `<svg viewBox="-20 -20 40 40"><circle r="15" fill="none" stroke="#f3d6cc" stroke-width="6"/><circle class="ring" r="15" fill="none" stroke="#ff7a45" stroke-width="6" stroke-linecap="round" transform="rotate(-90)" stroke-dasharray="94.25" stroke-dashoffset="94.25"/><path d="M-5 -6 A8 8 0 1 0 6 -4" fill="none" stroke="#12455c" stroke-width="2.6" stroke-linecap="round"/><path d="M2 -9 L7 -4 L1 -1" fill="none" stroke="#12455c" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>` });
    this.penRing = this.penCard.querySelector('.ring') as SVGCircleElement;
    this.penText = h('span', {});
    this.penCard.append(this.penText);
    this.muteBtn = iconButton(opts.muted ? ICONS.mute : ICONS.sound, opts.onMute, 'Sound');
    this.el = h('div', { class: 'hud' },
      h('div', { class: 'tl' },
        (this.timerCard = h('div', { class: 'card timer' }, this.timeNum, this.pen)),
        h('div', { class: 'card progress' }, h('span', {}, opts.progressLabel ?? 'Course'), this.pips),
        this.placeEl,
        this.overEl,
        this.penCard,
      ),
      h('div', { class: 'tr' }, this.muteBtn, iconButton(ICONS.pause, opts.onPause, 'Pause')),
      h('div', { class: 'bl' },
        (this.speedBox = h('div', { class: 'card gauge speed' }, h('div', { class: 'pw' }, 'POWER'), h('div', {}, this.speedNum, h('span', { class: 'unit' }, ' kn')), h('div', { class: 'lbl' }, 'Speed'))),
        this.heelBox,
      ),
      h('div', { class: 'br' }, this.windBox, trim),
      this.stamina, this.toasts, this.coach, this.countdown, this.offscreen,
    );
  }

  setMuted(m: boolean) {
    this.muteBtn.innerHTML = m ? ICONS.mute : ICONS.sound;
  }

  update(s: HudState, dt: number) {
    const t = s.pre ? `−${formatTime(Math.max(0, -s.time))}` : formatTime(s.time + s.penalty);
    this.timerCard.classList.toggle('pre', !!s.pre);
    const over = s.over ?? null;
    const overKey = over ?? '';
    if (overKey !== this.last.over) {
      this.last.over = overKey;
      this.overEl.classList.toggle('hidden', !over);
      this.overEl.innerHTML = over === 'early'
        ? '<b>Over the line!</b><span>Get back behind it before GO</span>'
        : over === 'ocs' ? '<b>OCS — over early</b><span>Go back behind the start line, then start</span>' : '';
    }
    const owed = s.owed ?? 0;
    this.penCard.classList.toggle('hidden', owed <= 0);
    if (owed > 0) {
      const txt = `${owed} penalty turn${owed > 1 ? 's' : ''}`;
      if (this.penText.textContent !== txt) this.penText.textContent = txt;
      this.penRing.setAttribute('stroke-dashoffset', (94.25 * (1 - (s.turnProg ?? 0))).toFixed(1));
    }
    if (t !== this.last.time) { this.timeNum.textContent = t; this.last.time = t; }
    const pen = s.penalty > 0 ? `+${s.penalty.toFixed(0)}s` : '';
    if (pen !== this.last.pen) { this.pen.textContent = pen; this.last.pen = pen; }
    const pipKey = `${s.next}/${s.total}/${s.started}/${s.onFinish}`;
    if (pipKey !== this.last.pips) {
      this.last.pips = pipKey;
      this.pips.innerHTML = '';
      for (let i = 0; i < s.total; i++) {
        const cls = !s.started ? '' : i < s.next ? 'done' : i === s.next ? 'next' : '';
        this.pips.append(h('div', { class: `pip ${cls}` }));
      }
      if (this.finishPip) this.pips.append(h('div', { class: `pip finish ${s.onFinish ? 'next' : ''}` }));
    }
    if (s.fleet > 1) {
      const pl = `${ordinal(s.place)} / ${s.fleet}`;
      if (pl !== this.last.place) { this.placeEl.textContent = pl; this.last.place = pl; }
    }
    const sp = s.speedKn.toFixed(1);
    if (sp !== this.last.speed) { this.speedNum.textContent = sp; this.last.speed = sp; }

    const hv = Math.max(-1.08, Math.min(1.08, s.heel));
    this.heelNeedle.setAttribute('transform', `rotate(${(hv * 90).toFixed(1)})`);
    this.heelBox.classList.toggle('danger', Math.abs(s.heel) > 0.8);

    const wf = (s.windFrom * 180) / Math.PI;
    const ng = (s.noGo * 180) / Math.PI;
    if (Math.abs(ng - this.last.noGo) > 0.5) {
      this.last.noGo = ng;
      this.windNoGo.setAttribute('d', `M0 0 L${Math.sin((-ng * Math.PI) / 180) * 44} ${-Math.cos((-ng * Math.PI) / 180) * 44} ${arc(44, -ng, ng).replace(/^M[^A]+/, '')} Z`);
    }
    this.windNoGo.setAttribute('transform', `rotate(${wf.toFixed(1)})`);
    this.windArrow.setAttribute('transform', `rotate(${wf.toFixed(1)})`);
    this.windPz.setAttribute('transform', `rotate(${wf.toFixed(1)})`);
    this.speedBox.classList.toggle('power', s.power > 0.6);
    this.windBox.classList.toggle('inpower', s.power > 0.6);
    this.windBoat.setAttribute('transform', `rotate(${((s.heading * 180) / Math.PI).toFixed(1)})`);
    const kn = `${s.windKn.toFixed(0)} kn${s.dirty ? ' · dirty air' : s.gust > 0.25 ? ' · gust!' : ''}`;
    if (kn !== this.last.kn) { this.windKn.textContent = kn; this.last.kn = kn; }
    this.windBox.classList.toggle('gust', s.gust > 0.25 && !s.dirty);
    this.windBox.classList.toggle('dirty', !!s.dirty);

    const H = 128;
    const lo = Math.max(0, s.sheetOpt - s.sheetWin), hi = Math.min(1, s.sheetOpt + s.sheetWin);
    this.trimSweet.style.top = `${lo * H}px`;
    this.trimSweet.style.height = `${(hi - lo) * H}px`;
    this.trimHandle.style.top = `${s.sheet * H}px`;
    this.trimHandle.className = `handle ${s.luff > 0.35 ? 'loose' : s.tight > 0.35 ? 'tight' : 'good'}`;

    this.stamina.style.opacity = s.stamina < 0.98 || s.hiking > 0.1 ? '1' : '0';
    this.staminaFill.style.width = `${(s.stamina * 100).toFixed(1)}%`;

    if (this.coachTimer > 0) {
      this.coachTimer -= dt;
      if (this.coachTimer <= 0) this.coach.classList.add('hidden');
    }
  }

  toast(text: string, kind: '' | 'good' | 'bad' = '', ms = 1800) {
    const t = h('div', { class: `toast ${kind}` }, text);
    this.toasts.append(t);
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove();
    setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, ms);
  }

  showCoach(html: string, secs = 4) {
    this.coach.innerHTML = html;
    this.coach.classList.remove('hidden');
    this.coachTimer = secs;
  }

  showCount(text: string) {
    this.countdown.textContent = text;
    this.countdown.classList.remove('pop');
    void this.countdown.offsetWidth;
    this.countdown.classList.add('pop');
  }

  /** Position the off-screen next-target arrow (screen coords) or hide it. */
  setOffscreen(x: number, y: number, ang: number, dist: number, show: boolean, finish: boolean) {
    this.offscreen.style.opacity = show ? '1' : '0';
    if (!show) return;
    this.offscreen.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    this.offArrow.style.transform = `rotate(${((ang * 180) / Math.PI).toFixed(1)}deg)`;
    this.offArrow.style.background = finish ? '#2fbf71' : '';
    this.offDist.textContent = `${Math.round(dist / 10)} m`;
  }
}
