// FART BUBBLE — fully procedural Web Audio. Zero audio files.
import { BASS_PATTERN } from './beat.js';

const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
const CHIME = [72, 76, 79, 84, 88, 91, 96, 100]; // escalating chain-pop chimes

export class AudioEngine {
  constructor(opts = {}) {
    this.ctx = null;
    this.master = null;
    this.noiseBuf = null;
    this.muted = false;
    this.onStateChange = opts.onStateChange || null;
  }

  /** Create/resume the AudioContext. Must be called from a real user gesture. */
  unlock() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return false;
      try {
        this.ctx = new AC();
      } catch {
        return false;
      }
      this.ctx.addEventListener?.('statechange', () => this.onStateChange?.(this.ctx.state));
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      try {
        const res = this.ctx.resume();
        res?.then?.(() => this.onStateChange?.(this.ctx.state)).catch?.(() => {});
      } catch {
        /* resume blocked until next user gesture */
      }
    }
    this.onStateChange?.(this.ctx.state);
    return this.ctx.state === 'running';
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  get ready() {
    return !!this.ctx && !this.muted && this.ctx.state === 'running';
  }

  /** Enveloped oscillator with optional pitch sweep (f -> f1) and vibrato. */
  tone({ type = 'square', f = 440, f1 = f, dur = 0.12, vol = 0.2, delay = 0, attack = 0.005, vib = 0, vibHz = 30, lp = 0, lp1 = 0 }) {
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f), t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    let out = osc;
    if (lp) {
      const filt = c.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(lp, t0);
      filt.frequency.exponentialRampToValueAtTime(Math.max(40, lp1 || lp), t0 + dur);
      osc.connect(filt);
      out = filt;
    }
    out.connect(g);
    g.connect(this.master);
    if (vib) {
      const lfo = c.createOscillator();
      const lg = c.createGain();
      lfo.type = 'square';
      lfo.frequency.value = vibHz;
      lg.gain.value = vib;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.02);
    }
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  /** Filtered noise burst. */
  noise({ dur = 0.08, vol = 0.15, f = 1200, q = 1, type = 'bandpass', delay = 0 }) {
    const c = this.ctx;
    const t0 = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = c.createBiquadFilter();
    filt.type = type;
    filt.frequency.value = f;
    filt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(t0, Math.random() * 0.3);
    src.stop(t0 + dur + 0.02);
  }

  /** Comical pitch-bent bubbly fart; every one is a little different. */
  fart(mega, soft) {
    const r = Math.random;
    const base = (mega ? 62 : 88) * (0.8 + r() * 0.5);
    const dur = 0.15 + r() * 0.14 + (mega ? 0.12 : 0);
    const vol = soft ? 0.16 : 0.3;
    const up = r() < 0.25; // sometimes it squeaks upward
    this.tone({
      type: 'sawtooth', f: base * (up ? 0.8 : 1.7), f1: base * (up ? 1.5 : 0.6), dur, vol,
      vib: base * (0.25 + r() * 0.25), vibHz: 24 + r() * 22, lp: 900, lp1: 240,
    });
    this.noise({ dur: dur * 0.7, vol: vol * 0.3, f: 260 + r() * 200, q: 2 });
    // The bubble forming: a little rising "bloop".
    this.tone({ type: 'sine', f: 320 + r() * 80, f1: 760 + r() * 240, dur: 0.07, vol: vol * 0.45, delay: dur * 0.75 });
  }

  /** One step of the Auto-Fart funk groove. */
  beatStep(step) {
    const note = BASS_PATTERN[step % BASS_PATTERN.length];
    if (note) {
      this.tone({ type: 'square', f: midiHz(note), dur: 0.2, vol: 0.14, lp: 700, lp1: 180 });
      this.tone({ type: 'triangle', f: midiHz(note), dur: 0.22, vol: 0.2 });
    }
    if (step % 4 === 0) this.tone({ type: 'sine', f: 150, f1: 42, dur: 0.14, vol: 0.4 }); // kick
    if (step % 4 === 2) this.noise({ dur: 0.09, vol: 0.12, f: 1800, q: 0.8 }); // snare
    this.noise({ dur: 0.03, vol: step % 2 ? 0.07 : 0.035, f: 7000, type: 'highpass' }); // hat
  }

  /** Translate a game event into sound. */
  handle(e) {
    if (!this.ready) return;
    switch (e.t) {
      case 'fart':
        this.fart(e.mega, e.beat);
        break;
      case 'beat':
        this.beatStep(e.step);
        break;
      case 'jump':
        this.tone({ type: 'square', f: 240, f1: 560, dur: 0.13, vol: 0.12, vib: 14, vibHz: 38 });
        break;
      case 'land':
        this.tone({ type: 'sine', f: 120, f1: 60, dur: 0.06, vol: 0.14 });
        break;
      case 'bounce':
        this.tone({ type: 'sine', f: e.boost ? 220 : 180, f1: e.boost ? 880 : 620, dur: 0.2, vol: 0.24, vib: 30, vibHz: 18 });
        this.tone({ type: 'triangle', f: 90, f1: 200, dur: 0.1, vol: 0.2 });
        break;
      case 'trap':
        this.tone({ type: 'triangle', f: 400, f1: 1200, dur: 0.1, vol: 0.2 });
        this.tone({ type: 'sine', f: 900, f1: 500, dur: 0.12, vol: 0.12, delay: 0.08 });
        break;
      case 'pop': {
        this.noise({ dur: 0.05, vol: 0.2, f: 2400, q: 0.7 });
        if (e.enemy) {
          const n = CHIME[Math.min(Math.max(e.combo, 1), CHIME.length) - 1];
          this.tone({ type: 'triangle', f: midiHz(n), dur: 0.28, vol: 0.26 });
          this.tone({ type: 'square', f: midiHz(n + 12), dur: 0.12, vol: 0.06 });
          if (e.mult >= 2) this.tone({ type: 'triangle', f: midiHz(n + 7), dur: 0.3, vol: 0.16, delay: 0.05 });
        } else {
          this.tone({ type: 'sine', f: 700, f1: 300, dur: 0.06, vol: 0.12 });
        }
        break;
      }
      case 'fizz':
        this.noise({ dur: 0.04, vol: 0.04, f: 3200, q: 1 });
        break;
      case 'clink':
        this.tone({ type: 'square', f: 1500, f1: 1100, dur: 0.05, vol: 0.1 });
        break;
      case 'breakfree':
        this.tone({ type: 'sawtooth', f: 180, f1: 420, dur: 0.22, vol: 0.2, vib: 60, vibHz: 50 });
        break;
      case 'pickup': {
        const seq = {
          coin: [84, 91],
          beans: [60, 64, 67, 72],
          pizza: [72, 76, 79, 84],
          chili: [67, 72, 76, 79, 84],
          garlic: [62, 66, 69, 74, 81],
        }[e.kind] || [84];
        seq.forEach((n, i) => this.tone({ type: 'square', f: midiHz(n), dur: 0.09, vol: 0.13, delay: i * 0.06 }));
        if (e.kind === 'chili') this.noise({ dur: 0.9, vol: 0.12, f: 500, q: 0.5, delay: 0.1 });
        break;
      }
      case 'nova':
        this.tone({ type: 'sawtooth', f: 160, f1: 52, dur: 0.32, vol: 0.24, vib: 18, vibHz: 28 });
        this.noise({ dur: 0.22, vol: 0.16, f: 900, q: 1.2 });
        [72, 76, 79, 84].forEach((n, i) => this.tone({ type: 'triangle', f: midiHz(n), dur: 0.14, vol: 0.12, delay: 0.04 + i * 0.04 }));
        break;
      case 'hype':
        this.tone({ type: 'triangle', f: midiHz(79), dur: 0.08, vol: 0.14 });
        this.tone({ type: 'triangle', f: midiHz(86), dur: 0.14, vol: 0.16, delay: 0.06 });
        break;
      case 'hurt':
        this.tone({ type: 'sawtooth', f: 330, f1: 70, dur: 0.3, vol: 0.28, vib: 20, vibHz: 14 });
        this.noise({ dur: 0.12, vol: 0.2, f: 500, q: 1 });
        break;
      case 'splash':
        this.noise({ dur: 0.3, vol: 0.22, f: 400, q: 1.5 });
        this.tone({ type: 'sine', f: 90, f1: 300, dur: 0.25, vol: 0.2 });
        break;
      case 'zone':
        [64, 67, 71, 76].forEach((n, i) => this.tone({ type: 'triangle', f: midiHz(n), dur: 0.2, vol: 0.18, delay: i * 0.09 }));
        break;
      case 'gameover':
        [67, 63, 60, 55, 48].forEach((n, i) => this.tone({ type: 'square', f: midiHz(n), dur: 0.24, vol: 0.16, delay: 0.25 + i * 0.17, vib: 6, vibHz: 7 }));
        this.fart(true, false);
        break;
      default:
        break;
    }
  }
}
