import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioEngine } from '../js/audio.js';

function makeFakeAudioContext(initialState = 'suspended') {
  let resumeCalls = 0;
  let shouldResume = false;
  class FakeAudioContext {
    constructor() {
      this.state = initialState;
      this.sampleRate = 48000;
      this.currentTime = 0;
      this.destination = {};
      this._listeners = new Map();
    }

    addEventListener(type, fn) {
      this._listeners.set(type, fn);
    }

    createGain() {
      return {
        gain: { value: 0, setTargetAtTime() {} },
        connect() {},
      };
    }

    createBuffer(_ch, len) {
      const data = new Float32Array(len);
      return { getChannelData: () => data };
    }

    resume() {
      resumeCalls += 1;
      if (!shouldResume) return Promise.reject(new Error('not allowed'));
      this.state = 'running';
      this._listeners.get('statechange')?.();
      return Promise.resolve();
    }
  }
  return {
    FakeAudioContext,
    allowResume() { shouldResume = true; },
    get resumeCalls() { return resumeCalls; },
  };
}

test('AudioEngine.unlock safely retries suspended/interrupted contexts on later gestures', async () => {
  const prevAC = globalThis.AudioContext;
  const fake = makeFakeAudioContext('suspended');
  globalThis.AudioContext = fake.FakeAudioContext;
  try {
    const states = [];
    const engine = new AudioEngine({ onStateChange: (s) => states.push(s) });

    // First attempt while blocked by autoplay stays suspended without throwing
    assert.equal(engine.unlock(), false);
    assert.equal(engine.ready, false);
    assert.equal(fake.resumeCalls, 1);

    // Later real DOM gesture allows resume -> transitions to running
    fake.allowResume();
    engine.unlock();
    await Promise.resolve();
    assert.equal(engine.ctx.state, 'running');
    assert.equal(engine.ready, true);
    assert.ok(states.includes('running'));

    // Also handles iOS 'interrupted' state
    engine.ctx.state = 'interrupted';
    assert.equal(engine.ready, false);
    engine.unlock();
    await Promise.resolve();
    assert.equal(engine.ctx.state, 'running');
    assert.equal(engine.ready, true);
  } finally {
    if (prevAC === undefined) delete globalThis.AudioContext;
    else globalThis.AudioContext = prevAC;
  }
});
