// FART BUBBLE — Auto-Fart Beat Mode clock. Pure logic (no DOM, no audio).

export const BEAT_BPM = 108;
export const STEPS_PER_BEAT = 2; // eighth notes
export const BEAT_STEPS = 16; // two bars of 4/4

/** 1 = puff a fart bubble on this eighth-note step. A syncopated funk figure. */
export const FART_PATTERN = [1, 0, 1, 1, 0, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0];

/** MIDI bass notes per step (0 = rest). E minor pentatonic sewer funk. */
export const BASS_PATTERN = [40, 0, 40, 43, 0, 45, 0, 43, 40, 0, 40, 47, 0, 45, 43, 38];

export class BeatClock {
  constructor(bpm = BEAT_BPM, stepsPerBeat = STEPS_PER_BEAT, length = BEAT_STEPS) {
    this.stepDur = 60 / bpm / stepsPerBeat;
    this.length = length;
    this.reset();
  }

  /** Rewind so the very next advance() fires step 0 (the downbeat). */
  reset() {
    this.acc = this.stepDur;
    this.step = -1;
    this.pulse = 0;
  }

  /**
   * Advance by `dt` seconds. Returns the step indices crossed (usually none or one).
   * `pulse` snaps to 1 on every step and decays towards 0 for visual indicators.
   */
  advance(dt) {
    const fired = [];
    this.acc += dt;
    this.pulse = Math.max(0, this.pulse - dt / this.stepDur);
    // Tiny epsilon keeps accumulated float error from delaying a step by a frame.
    while (this.acc >= this.stepDur - 1e-9) {
      this.acc -= this.stepDur;
      this.step = (this.step + 1) % this.length;
      this.pulse = 1;
      fired.push(this.step);
    }
    return fired;
  }
}
