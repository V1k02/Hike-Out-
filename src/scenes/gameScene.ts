import { CAPSIZE, PENALTY, PHYSICS, type BoatId } from '../config';
import { audio } from '../core/audio';
import { DEG } from '../core/math';
import { save } from '../core/save';
import { AIController } from '../game/ai';
import { World } from '../game/world';
import { nextLevel } from '../levels';
import type { LevelData } from '../levels/types';
import { optimalSheet } from '../physics/boat';
import { h, uiRoot } from '../ui/dom';
import { Hud } from '../ui/hud';
import { introOverlay, lessonFailOverlay, pauseOverlay, resultsOverlay, settingsOverlay } from '../ui/screens';
import { GhostRecorder, loadGhost, saveGhost } from '../game/ghost';
import { TouchControls } from '../ui/touch';
import { FOUL_TEXT, type FoulReason } from '../game/rules';
import { formatTime } from '../core/math';
import { MiniMap } from '../ui/courseMap';
import type { Ctx, Scene } from './scene';

type State = 'intro' | 'race' | 'paused' | 'finishing' | 'results';

const KN = 26; // world units/s per knot (display only)

export class GameScene implements Scene {
  private ctx: Ctx;
  private level: LevelData;
  private boatId: BoatId;
  private world!: World;
  private hud!: Hud;
  private touch: TouchControls | null = null;
  private root!: HTMLDivElement;
  private overlay: HTMLElement | null = null;
  private state: State = 'intro';
  private finishT = 0;
  private coachCd = new Map<string, number>();
  private ironsT = 0;
  private luffT = 0;
  private tightT = 0;
  private gustWarned = false;
  private lastGo = 0;
  private coach: boolean;
  private minimap: MiniMap | null = null;
  private steerHardT = 0;
  private powerT = 0;
  private raceT = 0;
  private recorder = new GhostRecorder();
  private onHide = () => { if (document.hidden) this.pause(); };

  constructor(ctx: Ctx, level: LevelData) {
    this.ctx = ctx;
    this.level = level;
    this.boatId = save.data.boat;
    this.coach = level.venue === 'lake' || level.id.endsWith('-1');
  }

  enter() {
    const { app, input } = this.ctx;
    this.world = new World(app, this.level, this.boatId, { countdown: true });
    this.world.race.hold = true;
    this.world.onThunder = (d, p) => audio.thunder(d, p);
    // Replaying a finished level: race your best run's ghost.
    if (this.level.id in save.data.levels) {
      const g = loadGhost(this.level.id);
      if (g) {
        this.world.setGhost(g);
        this.world.setGhostVisible(save.data.ghost);
      }
    }
    app.stage.addChild(this.world.root);

    this.root = h('div', { class: 'game-ui' });
    this.root.style.cssText = 'position:absolute;inset:0';
    this.hud = new Hud({
      onPause: () => this.pause(),
      onMute: () => this.toggleMute(),
      muted: audio.muted,
      total: this.level.objective?.count ?? this.level.marks.length,
      rivals: this.level.rivals ?? 0,
      progressLabel: this.level.objective ? (this.level.objective.kind === 'tacks' ? 'Tacks' : 'Gybes') : 'Course',
      finishPip: !this.level.objective,
    });
    this.root.append(this.hud.el);
    if (!this.level.objective && !this.level.lesson) {
      const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
      this.minimap = new MiniMap(this.level, this.world.race.entrants.map((e) => ({ color: hex(e.sailColor), player: e.isPlayer })));
      this.hud.el.append(this.minimap.el);
      this.minimap.el.style.display = save.data.minimap ? '' : 'none';
    }
    if (input.isTouch) {
      document.body.classList.add('is-touch');
      this.touch = new TouchControls(input);
      this.root.append(this.touch.el);
    }
    uiRoot().append(this.root);
    input.enabled = true;
    document.addEventListener('visibilitychange', this.onHide);
    this.showIntro();
  }

  private showIntro() {
    this.state = 'intro';
    this.setOverlay(introOverlay(this.level, this.boatId, this.ctx.input.isTouch, () => this.startCountdown()));
    if (this.ctx.input.isTouch) this.overlay!.addEventListener('click', () => this.startCountdown());
  }

  private startCountdown() {
    if (this.state !== 'intro') return;
    audio.unlock();
    this.setOverlay(null);
    this.state = 'race';
    this.world.race.hold = false;
    if (this.world.race.phase === 'countdown' && (this.coach || this.level.id === 'estuary-1' || this.level.lesson?.rule === 'start')) {
      this.hint('prestart', '<b>15 seconds to the start!</b> Be close to the start line at GO — but <b>behind it</b>. Cross early and you have to go back.', 6, 9999);
    }
    // Debug: ?autopilot lets the AI sail the player's boat.
    if (new URLSearchParams(location.search).has('autopilot')) {
      const p = this.world.race.player!;
      p.ai = new AIController(p.boat, p.tracker, 1, 7);
    }
  }

  private setOverlay(el: HTMLElement | null) {
    this.overlay?.remove();
    this.overlay = el;
    if (el) this.root.append(el);
  }

  private toggleMute() {
    audio.unlock();
    audio.setMuted(!audio.muted);
    save.set('muted', audio.muted);
    this.hud.setMuted(audio.muted);
  }

  private pause() {
    if (this.state !== 'race') return;
    this.state = 'paused';
    this.world.paused = true;
    this.showPause();
  }

  private showPause() {
    this.setOverlay(pauseOverlay({
      onSettings: () => this.setOverlay(settingsOverlay({
        onClose: () => this.showPause(),
        onMute: () => this.toggleMute(),
        onQuality: (q) => this.ctx.setQuality(q),
        onChange: () => {
          this.world.setGhostVisible(save.data.ghost);
          if (this.minimap) this.minimap.el.style.display = save.data.minimap ? '' : 'none';
        },
      })),
      onResume: () => this.resume(),
      onRestart: () => this.ctx.toGame(this.level.id),
      onMap: () => this.ctx.toMap(this.level.id),
      onMute: () => this.toggleMute(),
      muted: audio.muted,
      isTouch: this.ctx.input.isTouch,
    }));
  }

  private resume() {
    this.state = 'race';
    this.world.paused = false;
    this.setOverlay(null);
  }

  private hint(key: string, html: string, secs = 4, cooldown = 14) {
    const t = this.world.time;
    if ((this.coachCd.get(key) ?? -999) > t) return;
    this.coachCd.set(key, t + cooldown);
    this.hud.showCoach(html, secs);
  }

  update(dt: number) {
    const { input } = this.ctx;
    // keys
    if (input.hit('escape', 'p')) {
      if (this.state === 'race') this.pause();
      else if (this.state === 'paused') this.resume();
    }
    if (input.hit('r') && (this.state === 'race' || this.state === 'paused' || this.state === 'results')) {
      this.ctx.toGame(this.level.id);
      return;
    }
    if (input.hit('m')) this.toggleMute();
    if (this.state === 'intro' && input.hit(' ', 'enter')) this.startCountdown();
    if (this.state === 'results' && input.hit('enter')) {
      const nx = nextLevel(this.level.id);
      if (nx && save.levelUnlocked(nx.id)) this.ctx.toGame(nx.id);
      else this.ctx.toMap(this.level.id);
    }

    const race = this.world.race;
    const player = race.player!;
    const b = player.boat;
    const bi = this.state === 'race' && race.phase !== 'done' ? input.boatInput() : { steer: 0, trim: 0, sheetAbs: null, hike: false };
    if (this.state === 'finishing' || this.state === 'results') { bi.sheetAbs = 0.9; }
    const events = this.world.update(dt, bi);
    if (!player.tracker.finished && this.state !== 'intro') this.recorder.sample(race.clock, b);

    for (const ev of events) {
      if (ev.kind === 'tick') { this.hud.showCount(String(ev.n)); audio.tick(ev.n); }
      else if (ev.kind === 'go') { this.hud.showCount('GO!'); audio.horn(); this.lastGo = this.world.time; }
      else if (ev.kind === 'objectiveTooSoon') {
        this.hint('toosoon', 'Too quick! <b>Settle on the new course</b> for a couple of seconds before the next one — that one didn’t count.', 4, 6);
      }
      else if (ev.kind === 'objective') {
        const word = this.level.objective!.kind === 'tacks' ? 'Tack' : 'Gybe';
        this.hud.toast(`${word} ${ev.n}/${ev.total} ✓`, 'good');
        audio.chime();
        if (ev.n === 1 && ev.total > 1) {
          this.hint('drill1', word === 'Tack'
            ? 'Nice tack! Now <b>build speed</b> before the next one — a fast boat turns through the wind quickly.'
            : 'Nice gybe! Bear away onto a run again, then gybe back.', 5, 999);
        }
      }
      else if (ev.kind === 'course') {
        if (ev.who !== player) continue;
        const e = ev.ev;
        if (e.type === 'start') {
          const late = race.time;
          this.startDelay = late;
          this.hud.toast(late < 2 ? `Great start! +${late.toFixed(1)}s` : `Started! +${late.toFixed(1)}s`, 'good');
          audio.chime();
        } else if (e.type === 'ocs') {
          this.hud.toast('Over early!', 'bad', 2400);
          audio.warn();
          this.hint('ocs', 'You were <b>over the start line</b> at GO. Sail back to the pre-start side of the line, then cross it again to start.', 6, 10);
        } else if (e.type === 'ocsClear') {
          this.hud.toast('Back behind — now start!', 'good');
        }
        else if (e.type === 'round') {
          const left = race.course.marks.length - e.index - 1;
          this.hud.toast(left > 0 ? `Mark ${e.index + 1} ✓` : 'Last mark ✓ — to the finish!', 'good');
          audio.chime();
        } else if (e.type === 'wrongWay') {
          const m = race.course.marks[e.index];
          this.hint('wrong', `Wrong side! Go around keeping the buoy on your <b>${m.round === 'port' ? 'LEFT' : 'RIGHT'}</b>.`, 4, 6);
          audio.warn();
        } else if (e.type === 'finish') {
          audio.fanfare();
          this.state = 'finishing';
          this.finishT = 0;
          input.enabled = false;
        }
      } else if (ev.kind === 'foul') {
        if (ev.who === player && this.level.lesson && this.state === 'race') {
          this.failLesson(ev.reason, ev.victim.name);
          continue;
        }
        if (ev.who === player) {
          audio.warn();
          this.hud.toast(`Foul! ${PENALTY.turns} penalty turns`, 'bad', 2600);
          this.hint('foul', `${FOUL_TEXT[ev.reason]} Sail clear and do <b>${PENALTY.turns} full 360° turns</b> — or lose ${PENALTY.unservedTime}s per turn at the finish.`, 7, 3);
        } else if (ev.victim === player) {
          this.hud.toast(`${ev.who.name} fouled you — they must turn`, '', 2400);
        }
      } else if (ev.kind === 'penaltyTurn') {
        if (ev.who === player) {
          this.hud.toast(ev.left > 0 ? `Turn done — ${ev.left} to go` : 'Penalty done ✓', 'good');
          audio.chime();
        }
      } else if (ev.kind === 'unserved') {
        if (ev.who === player) this.unserved = true;
        if (ev.who === player) this.hud.toast(`+${ev.seconds}s — penalty turns not taken`, 'bad', 2600);
      } else if (ev.kind === 'boat') {
        const mine = ev.who === player;
        const e = ev.ev;
        if (!mine) {
          if (e.type === 'capsize' && Math.hypot(ev.who.boat.x - b.x, ev.who.boat.y - b.y) < 500) this.hud.toast(`${ev.who.name} capsized!`);
          continue;
        }
        switch (e.type) {
          case 'tack': audio.tack(); break;
          case 'boomCross': audio.sailSnap(e.power ?? 0.4); break;
          case 'gybe':
            audio.sailSnap(0.6 + (e.power ?? 0));
            if (this.level.objective?.kind === 'gybes' && (e.mag ?? 0) > 0.8) {
              this.hint('rough', 'Big swing! <b>Pull the sheet in a little</b> just before you gybe, then ease out again after.', 5, 8);
            }
            if ((e.power ?? 0) > 0.25) this.hud.toast('Crash gybe!', 'bad', 1200);
            break;
          case 'capsize':
            audio.splash(true);
            this.hud.toast(`Capsized! +${CAPSIZE.timePenalty}s`, 'bad', 2600);
            this.hint('capsize', 'Too much heel! In gusts, <b>hike out</b> and <b>ease the sheet</b> before you tip.', 5, 20);
            break;
          case 'righted': audio.splash(false); break;
          case 'hitMark': audio.bump(); if ((e.power ?? 0) >= 0) this.hud.toast('Touched a mark!', 'bad'); break;
          case 'hitLand': audio.bump(); this.hud.toast('Ran aground!', 'bad'); break;
          case 'hitBoat': audio.bump(); break;
        }
      }
    }

    // coaching & warnings
    if (this.state === 'race' && race.phase === 'racing' && !b.capsized) {
      this.raceT += dt;
      this.drillCoach();
      this.lessonCoach(dt);
      // trying to turn with no speed
      this.steerHardT = Math.abs(bi.steer) > 0.7 && b.turnAuthority < 0.45 && b.atwa < b.noGo + 12 * DEG ? this.steerHardT + dt : 0;
      if (this.steerHardT > 1.0) this.hint('slowturn', 'Too slow to turn! The rudder needs water flowing past it — <b>bear away and build speed</b>, then tack.', 4, 12);
      this.powerT = b.power > 0.7 ? this.powerT + dt : 0;
      if (this.coach && this.powerT > 1.5) this.hint('power', '<b>Power zone!</b> Sailing across the wind (a reach) is the fastest point of sail.', 4, 9999);
      const inIrons = b.atwa < b.noGo && b.speed < 30;
      this.ironsT = inIrons ? this.ironsT + dt : 0;
      if (this.ironsT > 1.6) this.hint('irons', "You're <b>in irons</b> (pointing into the wind). Steer away from the wind to fill the sail.", 4, 10);
      this.luffT = b.luff > 0.55 && b.atwa > b.noGo + 5 * DEG ? this.luffT + dt : 0;
      if (this.coach && this.luffT > 2.2) this.hint('luff', 'The sail is flapping — <b>sheet in</b> (<kbd>W</kbd> / slider up) until the telltales stream.', 4, 16);
      this.tightT = b.tight > 0.55 ? this.tightT + dt : 0;
      if (this.coach && this.tightT > 2.2) this.hint('tight', 'Sail is over-sheeted — <b>ease out</b> (<kbd>S</kbd>) for more speed.', 4, 16);
      if (b.heel > 0.82) this.hint('heel', 'Heeling hard! Hold <kbd>Space</kbd> to <b>hike</b> or <b>ease the sheet</b>.', 3, 12);
      if (b.gust > 0.35 && !this.gustWarned) { this.gustWarned = true; this.hud.toast('Gust!', '', 1200); }
      if (b.gust < 0.1) this.gustWarned = false;
      if (!player.tracker.started && this.world.time - this.lastGo > 8 && this.lastGo > 0) this.hint('start', 'Cross the <b>start line</b> (dashed line) to begin.', 4, 12);
    }

    // finishing → results
    if (this.state === 'finishing') {
      this.finishT += dt;
      if (this.finishT > 1.6) this.showResults();
    }

    // HUD
    const w = race.env.wind.sample(b.x, b.y);
    const atwaDeg = b.atwa / DEG;
    const opt = optimalSheet(atwaDeg);
    const win = (b.cfg.trimWidth * 0.75) / (PHYSICS.boomMax - PHYSICS.boomMin);
    const tr = player.tracker;
    this.hud.update({
      time: tr.finished ? tr.finishTime - tr.penalty : race.phase === 'countdown' ? -race.countdown : race.time,
      pre: race.phase === 'countdown',
      over: race.phase === 'countdown' && !race.course.drill && tr.onCourseSide(b.x, b.y) ? 'early' : tr.ocs ? 'ocs' : null,
      owed: player.owed,
      turnProg: race.turnProgress(player),
      penalty: tr.penalty,
      next: this.level.objective ? race.objectiveDone : tr.next,
      total: this.level.objective ? this.level.objective.count : tr.total,
      started: tr.started,
      onFinish: tr.onFinishLeg,
      place: player.place,
      fleet: race.entrants.length,
      speedKn: b.speed / KN,
      heel: b.visHeel,
      windFrom: w.from,
      windKn: w.speed * (1 - b.shadow) * 12,
      dirty: b.shadow > 0.08,
      gust: w.gust,
      heading: b.heading,
      noGo: b.noGo,
      sheet: b.sheet,
      sheetOpt: opt,
      sheetWin: win,
      luff: b.luff,
      tight: b.tight,
      stamina: b.stamina,
      hiking: b.hiking,
      power: b.power,
    }, dt);
    this.touch?.update(b.sheet, opt, win);

    // off-screen target arrow
    const tgt = tr.target();
    const sp = this.world.toScreen(tgt.x, tgt.y);
    const W = this.ctx.app.screen.width, H = this.ctx.app.screen.height;
    const m = 56;
    const off = sp.x < m || sp.y < m + 40 || sp.x > W - m || sp.y > H - m - 90;
    this.minimap?.update(race.entrants.map((e) => e.boat), tr.finished ? null : tgt, w.from, this.world.ghostPos());
    if (off && !tr.finished && this.state !== 'intro' && !this.level.objective) {
      const cx = W / 2, cy = H / 2;
      const dx = sp.x - cx, dy = sp.y - cy;
      const s = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m - 70) / Math.abs(dy || 1e-6));
      this.hud.setOffscreen(cx + dx * s, cy + dy * s, Math.atan2(dy, dx) + Math.PI / 2, Math.hypot(tgt.x - b.x, tgt.y - b.y), true, tr.onFinishLeg);
    } else this.hud.setOffscreen(0, 0, 0, 0, false, false);

    // audio beds
    audio.ambience({
      wind: w.speed,
      gust: w.gust,
      speed: Math.min(1.3, b.speed / b.cfg.maxSpeed),
      luff: b.capsized ? 0 : b.luff * Math.min(1, w.speed),
      rain: this.world.venue.rain,
      on: this.state !== 'paused',
    });
  }

  private drillCoach() {
    const o = this.level.objective;
    if (!o) return;
    if (this.raceT > 0.6 && this.world.race.objectiveDone === 0) {
      if (o.kind === 'tacks') this.hint('drill0', 'Steer <b>toward the wind</b> and keep turning until the bow passes through it and the sail fills on the <b>other side</b>. That is a tack!', 7, 18);
      else this.hint('drill0', 'Turn <b>away from the wind</b> until it is behind you, then keep turning so the <b>stern</b> passes through the wind — the boom swings across. That is a gybe!', 7, 18);
    }
    if (this.world.race.stalls > this.stallsSeen) {
      this.stallsSeen = this.world.race.stalls;
      this.hint('stall', 'Stalled <b>in irons</b> — you ran out of speed halfway through. Bear away, let her pick up speed, then try again.', 5, 4);
    }
  }

  private stallsSeen = 0;
  private startDelay = NaN;
  private unserved = false;
  private dirtyT = 0;
  private cues = new Set<string>();

  /** The lesson's goal star: met or not, and its label. */
  private lessonGoal(time: number): { ok: boolean; label: string } {
    const ls = this.level.lesson!;
    const race = this.world.race;
    const par = `Under ${formatTime(this.level.par).replace(/\.\d$/, '')}`;
    switch (ls.rule) {
      case 'penalty': return { ok: !this.unserved, label: 'Both turns before the finish' };
      case 'dirtyAir': return { ok: this.dirtyT < (ls.dirtyMax ?? 5), label: `Under ${ls.dirtyMax ?? 5} s in dirty air` };
      case 'start': return { ok: this.startDelay <= (ls.startWithin ?? 2), label: `Start within ${ls.startWithin ?? 2} s of GO` };
      default:
        if (ls.beat) {
          const r = race.entrants.find((e) => e.name === ls.beat);
          return { ok: !r || !r.tracker.finished || r.tracker.finishTime > time, label: `Finish ahead of ${ls.beat}` };
        }
        return { ok: time <= this.level.par, label: par };
    }
  }

  /** Lesson-specific coaching at the key moment. */
  private lessonCoach(dt: number) {
    const ls = this.level.lesson;
    if (!ls) return;
    const race = this.world.race;
    const p = race.player!;
    const b = p.boat;
    if (b.shadow > 0.08) this.dirtyT += dt;
    const cue = (key: string, html: string, secs = 5) => {
      if (this.cues.has(key)) return;
      this.cues.add(key);
      this.hud.showCoach(html, secs);
    };
    const other = race.entrants.find((e) => !e.isPlayer);
    const d = other ? Math.hypot(other.boat.x - b.x, other.boat.y - b.y) : Infinity;
    switch (ls.rule) {
      case 'portStarboard':
        if (d < 300 && b.twa < 0) cue('meet', '<b>"Starboard!"</b> Gull is on starboard tack — you are on port. <b>Bear away</b> to pass behind her, or <b>tack</b> now.');
        break;
      case 'penalty':
        if (this.raceT > 0.3) cue('go', 'Start turning! <b>Steer hard one way</b> and keep going round — the ring top left fills up.');
        break;
      case 'windward': {
        const luffAt = ls.boats[0]?.luff?.[0] ?? 99;
        if (b.t > luffAt + 0.2) cue('luff', 'Puffin is <b>luffing</b> (heading up)! You are windward: <b>head up too</b> and keep clear.', 4);
        break;
      }
      case 'astern':
        if (d < 120) cue('close', 'You are <b>clear astern</b>: don\'t touch her. <b>Steer to one side</b> now to overtake.');
        break;
      case 'downwind':
        if (d < 290) cue('meet', 'Your boom is on your <b>right</b> → you are on <b>port</b>. Skua (boom left) is on <b>starboard</b>: keep clear!');
        break;
      case 'dirtyAir':
        if (b.shadow > 0.1) cue('dirty', '<b>Dirty air!</b> You are in Gull\'s wind shadow (see the wind dial). <b>Tack away</b> to find clear wind.', 5);
        break;
      case 'markRoom': {
        const m = race.course.marks[0];
        if (m && Math.hypot(m.x - b.x, m.y - b.y) < 3 * b.cfg.length * 2.2) cue('zone', 'Nearly at the zone. Petrel is <b>inside</b> — <b>ease off</b>, let her round first, then go round close behind her.', 5);
        break;
      }
    }
  }

  private failLesson(reason: FoulReason, victim: string) {
    this.state = 'results';
    this.ctx.input.enabled = false;
    audio.warn();
    this.setOverlay(lessonFailOverlay({
      level: this.level, reason, victim,
      onRetry: () => this.ctx.toGame(this.level.id),
      onMap: () => this.ctx.toMap(this.level.id),
    }));
  }

  private showResults() {
    this.state = 'results';
    const race = this.world.race;
    const p = race.player!;
    const tr = p.tracker;
    const time = tr.finishTime;
    const rivals = this.level.rivals ?? 0;
    const goal = this.level.goalPlace ?? 1;
    const o = this.level.objective;
    const lg = this.level.lesson ? this.lessonGoal(time) : null;
    const flags: [boolean, boolean, boolean] = lg ? [true, lg.ok, tr.capsizes === 0 && tr.markHits === 0] : [
      rivals ? p.place <= goal : time <= this.level.par,
      tr.capsizes === 0,
      o ? (o.kind === 'tacks' ? race.stalls === 0 : race.roughGybes === 0) : tr.markHits === 0 && p.fouls === 0,
    ];
    const labels: [string, string, string] = lg ? [this.level.lesson!.rule === 'penalty' ? 'Penalty taken' : 'Rule kept — no fouls', lg.label, 'No capsize or buoy hits'] : [
      rivals ? (goal > 1 ? `Finish top ${goal}` : 'Win the race') : `Under ${Math.floor(this.level.par / 60)}:${String(Math.floor(this.level.par % 60)).padStart(2, '0')}`,
      'No capsize',
      o ? (o.kind === 'tacks' ? 'No stalls in irons' : 'Controlled gybes') : rivals ? 'Clean racing' : 'Clean roundings',
    ];
    const res = save.record(this.level.id, flags, time);
    // keep the ghost of the best run (or the first one)
    if (res.newBest || !loadGhost(this.level.id)) {
      const g = this.recorder.finish(this.boatId, time);
      if (g) saveGhost(this.level.id, g);
    }
    const nx = nextLevel(this.level.id);
    this.setOverlay(resultsOverlay({
      level: this.level, time, best: res.rec.best, newBest: res.newBest && !!res.prevStars,
      flags, labels, place: p.place, fleet: race.entrants.length,
      newBoats: res.newBoats, newVenues: res.newVenues,
      hasNext: !!nx && save.levelUnlocked(nx.id),
      onRetry: () => this.ctx.toGame(this.level.id),
      onMap: () => this.ctx.toMap(this.level.id),
      onNext: () => nx && this.ctx.toGame(nx.id),
    }));
  }

  resize(w: number, h: number) {
    this.world.resize(w, h);
  }

  exit() {
    document.removeEventListener('visibilitychange', this.onHide);
    this.world.root.removeFromParent();
    this.world.destroy();
    this.root.remove();
    this.touch?.reset();
    document.body.classList.remove('is-touch');
    audio.ambience({ wind: 0, gust: 0, speed: 0, luff: 0, rain: 0, on: false });
    this.ctx.input.enabled = true;
  }
}
