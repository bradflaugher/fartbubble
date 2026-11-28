import test from 'node:test';
import assert from 'node:assert/strict';
import { BeatClock, FART_PATTERN, BASS_PATTERN, BEAT_BPM, STEPS_PER_BEAT, BEAT_STEPS } from '../js/beat.js';

test('patterns cover the whole loop', () => {
  assert.equal(FART_PATTERN.length, BEAT_STEPS);
  assert.equal(BASS_PATTERN.length, BEAT_STEPS);
  assert.ok(FART_PATTERN.every((v) => v === 0 || v === 1));
  assert.equal(FART_PATTERN[0], 1, 'always fart on the downbeat');
  const puffs = FART_PATTERN.reduce((a, b) => a + b, 0);
  assert.ok(puffs > BEAT_STEPS / 4 && puffs < BEAT_STEPS, 'syncopated, not constant');
});

test('step duration follows the tempo', () => {
  assert.equal(new BeatClock().stepDur, 60 / BEAT_BPM / STEPS_PER_BEAT);
  assert.equal(new BeatClock(120, 2).stepDur, 0.25);
  assert.equal(new BeatClock(60, 4).stepDur, 0.25);
});

test('fires the downbeat immediately, then one step per interval', () => {
  const c = new BeatClock(120, 2, 8);
  assert.deepEqual(c.advance(0.001), [0]);
  assert.equal(c.pulse, 1);
  assert.deepEqual(c.advance(0.1), []);
  assert.ok(c.pulse < 1 && c.pulse > 0);
  assert.deepEqual(c.advance(0.15), [1]);
  assert.deepEqual(c.advance(0.25), [2]);
});

test('keeps exact time over many frames at 60fps', () => {
  const c = new BeatClock(120, 2, 8);
  const fired = [];
  for (let i = 0; i < 594; i++) fired.push(...c.advance(1 / 60)); // 9.9 seconds
  assert.equal(fired.length, 40); // steps at 0, 0.25, ... 9.75 s
  fired.forEach((s, i) => assert.equal(s, i % 8));
});

test('catches up after a long frame and wraps around', () => {
  const c = new BeatClock(120, 2, 4);
  assert.deepEqual(c.advance(1.0), [0, 1, 2, 3, 0]);
  c.reset();
  assert.deepEqual(c.advance(0), [0]);
});
