/**
 * Procedural audio: no samples, everything synthesised with Web Audio.
 * Continuous beds (wind, water, luffing flutter, rain) are driven every frame;
 * one-shots cover sail snaps, splashes, chimes, countdown and UI.
 */
export class Audio {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private wind!: { g: GainNode; f: BiquadFilterNode; g2: GainNode; f2: BiquadFilterNode };
  private water!: { g: GainNode; f: BiquadFilterNode };
  private luff!: { g: GainNode; am: GainNode; osc: OscillatorNode };
  private rain!: { g: GainNode };
  private ambienceOn = false;
  muted = false;
  private volume = 0.8;

  /** Must be called from a user gesture. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);

    // 3 s of pinkish noise
    const len = ctx.sampleRate * 3;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099;
      b1 = 0.963 * b1 + w * 0.2965;
      b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2;
    }

    const loop = () => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      s.loopStart = Math.random();
      s.start(0, Math.random() * 2.5);
      return s;
    };

    // wind: two band-passed layers (body + whistle)
    {
      const src = loop();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.7;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      const src2 = loop();
      const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1400; f2.Q.value = 6;
      const g2 = ctx.createGain(); g2.gain.value = 0;
      src2.connect(f2).connect(g2).connect(this.master);
      this.wind = { g, f, g2, f2 };
    }
    // water: low-passed hiss + slow wash
    {
      const src = loop();
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 600; f.Q.value = 0.5;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      this.water = { g, f };
    }
    // luffing flutter: noise amplitude-modulated by a fast oscillator
    {
      const src = loop();
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 1.2;
      const am = ctx.createGain(); am.gain.value = 0;
      const osc = ctx.createOscillator(); osc.type = 'square'; osc.frequency.value = 13;
      const oscG = ctx.createGain(); oscG.gain.value = 0.5;
      osc.connect(oscG).connect(am.gain);
      osc.start();
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(am).connect(g).connect(this.master);
      this.luff = { g, am, osc };
    }
    // rain
    {
      const src = loop();
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 2500;
      const g = ctx.createGain(); g.gain.value = 0;
      src.connect(f).connect(g).connect(this.master);
      this.rain = { g };
    }
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : this.volume, this.ctx.currentTime, 0.05);
  }

  /** Drive the continuous beds. All inputs 0..~2. */
  ambience(o: { wind: number; gust: number; speed: number; luff: number; rain: number; on: boolean }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime, k = 0.12;
    const on = o.on ? 1 : 0;
    this.ambienceOn = o.on;
    const w = o.wind + o.gust * 0.8;
    this.wind.g.gain.setTargetAtTime(on * (0.1 + w * 0.12), t, k);
    this.wind.f.frequency.setTargetAtTime(350 + w * 380, t, k);
    this.wind.g2.gain.setTargetAtTime(on * Math.max(0, w - 1.1) * 0.05, t, k);
    this.wind.f2.frequency.setTargetAtTime(1200 + w * 500 + Math.sin(t * 0.7) * 150, t, k);
    this.water.g.gain.setTargetAtTime(on * (0.04 + o.speed * 0.32), t, k);
    this.water.f.frequency.setTargetAtTime(380 + o.speed * 900 + Math.sin(t * 1.3) * 60, t, k);
    this.luff.g.gain.setTargetAtTime(on * o.luff * (0.06 + w * 0.06), t, 0.06);
    this.luff.osc.frequency.setTargetAtTime(9 + w * 7, t, 0.2);
    this.rain.g.gain.setTargetAtTime(on * o.rain * 0.12, t, 0.3);
  }

  get running() { return this.ambienceOn; }

  private burst(o: { dur: number; type: BiquadFilterType; f0: number; f1: number; q?: number; gain: number; attack?: number; delay?: number }) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.delay ?? 0);
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.gain, t + (o.attack ?? 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 2);
    s.stop(t + o.dur + 0.05);
  }

  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', delay = 0, slide = 0) {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  sailSnap(power = 0.5) {
    const p = Math.min(1.2, 0.3 + power);
    this.burst({ dur: 0.12, type: 'bandpass', f0: 1600, f1: 500, q: 1.5, gain: 0.35 * p });
    this.burst({ dur: 0.18, type: 'lowpass', f0: 400, f1: 80, gain: 0.25 * p, delay: 0.01 });
  }

  tack() {
    this.burst({ dur: 0.5, type: 'bandpass', f0: 900, f1: 1400, q: 2, gain: 0.08, attack: 0.15 });
  }

  splash(big = true) {
    this.burst({ dur: big ? 1.1 : 0.4, type: 'lowpass', f0: big ? 3000 : 2200, f1: 150, gain: big ? 0.6 : 0.25, attack: 0.01 });
    if (big) this.burst({ dur: 0.7, type: 'bandpass', f0: 600, f1: 120, q: 0.8, gain: 0.3, delay: 0.08 });
  }

  bump() {
    this.tone(140, 0.18, 0.25, 'sine', 0, 0.6);
    this.burst({ dur: 0.2, type: 'lowpass', f0: 1200, f1: 200, gain: 0.15 });
  }

  chime() {
    this.tone(880, 0.9, 0.18, 'sine');
    this.tone(1318.5, 0.9, 0.1, 'sine', 0.06);
    this.tone(1760, 0.6, 0.05, 'triangle', 0.12);
  }

  star(i: number) {
    const notes = [659.3, 784, 987.8];
    const f = notes[Math.min(2, i)];
    this.tone(f, 0.6, 0.2, 'triangle');
    this.tone(f * 2, 0.4, 0.06, 'sine', 0.02);
  }

  fanfare() {
    [523.3, 659.3, 784, 1046.5].forEach((f, i) => this.tone(f, 0.5, 0.14, 'triangle', i * 0.09));
  }

  tick(n: number) {
    this.tone(n > 0 ? 660 : 990, n > 0 ? 0.15 : 0.5, 0.18, 'square');
  }

  horn() {
    this.tone(220, 0.7, 0.16, 'sawtooth');
    this.tone(221.5, 0.7, 0.12, 'sawtooth');
  }

  click() {
    this.tone(1200, 0.05, 0.08, 'sine', 0, 0.7);
  }

  whoosh() {
    this.burst({ dur: 0.45, type: 'bandpass', f0: 300, f1: 2200, q: 0.8, gain: 0.12, attack: 0.2 });
  }

  thunder(delay: number, power: number) {
    this.burst({ dur: 2.8, type: 'lowpass', f0: 400, f1: 40, gain: 0.5 * power, attack: 0.05, delay });
    this.burst({ dur: 1.5, type: 'lowpass', f0: 900, f1: 80, gain: 0.25 * power, attack: 0.02, delay: delay + 0.1 });
  }

  warn() {
    this.tone(520, 0.12, 0.1, 'triangle');
    this.tone(520, 0.12, 0.1, 'triangle', 0.16);
  }
}

export const audio = new Audio();
