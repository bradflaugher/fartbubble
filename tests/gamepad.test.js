import test from 'node:test';
import assert from 'node:assert/strict';
import { DT, Game, TUNE } from '../js/game.js';
import {
  BTN,
  DEADZONE,
  NAV_REPEAT_DELAY,
  NAV_REPEAT_RATE,
  GamepadInput,
  applyDeadzone,
  buttonDown,
  selectGamepad,
  rumble,
} from '../js/gamepad.js';

function makePad({
  index = 0,
  connected = true,
  mapping = 'standard',
  axes = [0, 0, 0, 0],
  pressed = [],
  values = {},
  vibrationActuator,
} = {}) {
  const buttons = Array.from({ length: 16 }, (_, i) => {
    const hasVal = Object.prototype.hasOwnProperty.call(values, i);
    const isPressed = pressed.includes(i);
    return {
      pressed: isPressed,
      value: hasVal ? values[i] : isPressed ? 1 : 0,
    };
  });
  return { index, connected, mapping, axes, buttons, vibrationActuator };
}

test('applyDeadzone zeroes stick inside radial deadzone and rescales smoothly outside', () => {
  assert.deepEqual(applyDeadzone(0, 0), { x: 0, y: 0 });
  assert.deepEqual(applyDeadzone(0.2, 0), { x: 0, y: 0 });
  assert.deepEqual(applyDeadzone(0.15, 0.15), { x: 0, y: 0 }); // hypot ~0.212 < 0.22
  assert.deepEqual(applyDeadzone(NaN, undefined), { x: 0, y: 0 });

  const fullRight = applyDeadzone(1, 0);
  assert.equal(fullRight.x, 1);
  assert.equal(fullRight.y, 0);

  const fullLeft = applyDeadzone(-1.5, 0);
  assert.equal(fullLeft.x, -1);
  assert.equal(fullLeft.y, 0);

  const mid = applyDeadzone(0.61, 0);
  assert.ok(Math.abs(mid.x - (0.61 - DEADZONE) / (1 - DEADZONE)) < 1e-9);
  assert.equal(mid.y, 0);

  // Diagonal outside deadzone preserves angle
  const diag = applyDeadzone(0.5, 0.5);
  assert.ok(diag.x > 0 && diag.y > 0);
  assert.ok(Math.abs(diag.x - diag.y) < 1e-9);
});

test('selectGamepad handles null, disconnected, standard-mapped and active gamepads', () => {
  assert.equal(selectGamepad(null), null);
  assert.equal(selectGamepad(undefined), null);
  assert.equal(selectGamepad([]), null);
  assert.equal(selectGamepad([null, makePad({ connected: false })]), null);

  // Prefers standard mapping over non-standard when both are idle
  const nonStd = makePad({ index: 0, mapping: '' });
  const std = makePad({ index: 1, mapping: 'standard' });
  assert.equal(selectGamepad([nonStd, std]), std);

  // Falls back to non-standard when no standard pad is connected
  assert.equal(selectGamepad([null, nonStd]), nonStd);

  // Prefers active gamepad over an idle standard gamepad
  const idleStd = makePad({ index: 0, mapping: 'standard' });
  const activeStd = makePad({ index: 1, mapping: 'standard', pressed: [BTN.A] });
  assert.equal(selectGamepad([idleStd, activeStd]), activeStd);

  // Works with array-like GamepadList (not an Array instance)
  const padList = { 0: null, 1: std, length: 2 };
  assert.equal(selectGamepad(padList), std);
});

test('blends analog stick and D-pad movement and down-drop cleanly', () => {
  const gp = new GamepadInput();

  // Pure analog right
  let s = gp.poll([makePad({ axes: [0.6, 0] })]);
  assert.ok(s.x > 0.4 && s.x < 0.6);
  assert.equal(s.down, false);
  assert.equal(s.active, true);

  // D-pad left overrides analog right
  s = gp.poll([makePad({ axes: [0.8, 0], pressed: [BTN.LEFT] })]);
  assert.equal(s.x, -1);

  // D-pad right
  s = gp.poll([makePad({ pressed: [BTN.RIGHT] })]);
  assert.equal(s.x, 1);

  // Opposing D-pad cancels and falls back to stick
  s = gp.poll([makePad({ axes: [-0.8, 0], pressed: [BTN.LEFT, BTN.RIGHT] })]);
  assert.ok(s.x < -0.5);

  // Down-drop from D-pad Down
  s = gp.poll([makePad({ pressed: [BTN.DOWN] })]);
  assert.equal(s.down, true);

  // Down-drop from Left Stick Y past threshold
  s = gp.poll([makePad({ axes: [0, 0.85] })]);
  assert.equal(s.down, true);

  // Slight stick Y below down threshold does not trigger down-drop
  s = gp.poll([makePad({ axes: [0, 0.35] })]);
  assert.equal(s.down, false);
});

test('maps action buttons continuously and edge-triggers discrete actions', () => {
  const gp = new GamepadInput();

  // Frame 1: press A (jump/confirm), Y (auto), Select (palette), Start (pause)
  let s = gp.poll([makePad({ pressed: [BTN.A, BTN.Y, BTN.SELECT, BTN.START] })]);
  assert.equal(s.jump, true);
  assert.equal(s.fart, false);
  assert.equal(s.anyPressed, true);
  assert.equal(s.pressed.confirm, true);
  assert.equal(s.pressed.toggleAuto, true);
  assert.equal(s.pressed.togglePalette, true);
  assert.equal(s.pressed.pause, true);
  assert.equal(s.pressed.back, false);

  // Frame 2: still held -> continuous stays true, edge triggers become false
  s = gp.poll([makePad({ pressed: [BTN.A, BTN.Y, BTN.SELECT, BTN.START] })]);
  assert.equal(s.jump, true);
  assert.equal(s.anyPressed, false);
  assert.equal(s.pressed.confirm, false);
  assert.equal(s.pressed.toggleAuto, false);
  assert.equal(s.pressed.togglePalette, false);
  assert.equal(s.pressed.pause, false);

  // Release all
  s = gp.poll([makePad()]);
  assert.equal(s.jump, false);
  assert.equal(s.active, false);

  // Fart via X, B, and analog RT (value >= 0.35 even with pressed: false)
  assert.equal(gp.poll([makePad({ pressed: [BTN.X] })]).fart, true);
  s = gp.poll([makePad({ pressed: [BTN.B] })]);
  assert.equal(s.fart, true);
  assert.equal(s.pressed.back, true);

  // Analog RT half-pull
  const rtPad = makePad({ values: { [BTN.RT]: 0.4 } });
  assert.equal(buttonDown(rtPad, BTN.RT, 0.35), true);
  assert.equal(gp.poll([rtPad]).fart, true);

  // Alternate bindings: LB -> toggleAuto, RB -> togglePalette
  s = gp.poll([makePad({ pressed: [BTN.LB, BTN.RB] })]);
  assert.equal(s.pressed.toggleAuto, true);
  assert.equal(s.pressed.togglePalette, true);
});

test('holding Xbox Y or LB toggles Auto Mode once and puffs only on the normal beat', () => {
  for (const button of [3, BTN.LB]) {
    const input = new GamepadInput();
    const game = new Game({ seed: 11 });
    const auto = new Game({ seed: 11, auto: true });
    const held = [makePad({ pressed: [button] })];
    let puffs = 0;

    for (let tick = 0; tick < 240; tick++) {
      const state = input.poll(held, DT);
      assert.equal(state.pressed.toggleAuto, tick === 0);
      assert.equal(state.fart, false);
      if (state.pressed.toggleAuto) game.toggleAuto();
      game.step(state);
      auto.step();
      const shots = game.drain().filter((event) => event.t === 'fart');
      assert.deepEqual(shots, auto.drain().filter((event) => event.t === 'fart'));
      puffs += shots.length;
    }

    assert.ok(puffs > 1);
    assert.equal(game.auto, true);
    input.poll([makePad()], DT);
    assert.equal(input.poll(held, DT).pressed.toggleAuto, true);
  }
});

test('rapid Xbox Y re-toggles and manual fire share one bubble cooldown', () => {
  const manualButtons = [BTN.X, BTN.B, BTN.RT];
  for (const [beans, cooldown] of [[0, TUNE.FART_CD], [TUNE.BEANS_T, TUNE.FART_CD_BEANS]]) {
    const input = new GamepadInput();
    const game = new Game({ seed: 11 });
    game.player.beans = beans;
    let lastShot = -Infinity;
    let beatShots = 0;
    let manualShots = 0;

    for (let tick = 0; tick < 120; tick++) {
      const pressed = tick % 2 === 0 ? [BTN.Y] : [];
      // Start with Auto Mode alone, then tap each manual binding in turn.
      const manual = manualButtons[Math.floor((tick - 30) / 20)];
      if (manual !== undefined && tick % 2 === 1) pressed.push(manual);
      const state = input.poll([makePad({ pressed })], DT);
      if (state.pressed.toggleAuto) game.toggleAuto();
      game.step(state);

      for (const event of game.drain().filter((event) => event.t === 'fart')) {
        assert.ok((tick - lastShot) * DT >= cooldown, `shot at tick ${tick} followed tick ${lastShot}`);
        lastShot = tick;
        if (event.beat) beatShots++;
        else manualShots++;
      }
    }

    assert.ok(beatShots > 1);
    assert.ok(manualShots > 1);
  }

  // Holding any gamepad fart button shoots once (never acts as a turbo button).
  for (const button of manualButtons) {
    const input = new GamepadInput();
    const game = new Game({ seed: 11 });
    let shots = 0;
    for (let tick = 0; tick < 60; tick++) {
      const state = input.poll([makePad({ pressed: [button] })], DT);
      game.step(state);
      shots += game.drain().filter((event) => event.t === 'fart').length;
    }
    assert.equal(shots, 1, `holding gamepad button ${button} fires only one bubble`);
  }
});

test('selecting another controller does not turn a held toggle or menu button into a new press', () => {
  const input = new GamepadInput();
  const first = makePad({ axes: [1, 0] });
  const second = makePad({ index: 1, pressed: [BTN.Y, BTN.A, BTN.START, BTN.RB] });
  assert.equal(input.poll([first, second]).gamepad, first);
  const switched = input.poll([null, second]);
  assert.equal(switched.gamepad, second);
  assert.equal(switched.anyPressed, false);
  assert.ok(Object.values(switched.pressed).every((pressed) => !pressed));
  input.poll([null, makePad({ index: 1 })]);
  assert.equal(input.poll([null, second]).pressed.toggleAuto, true);
});

test('suppressButtons prevents overlay confirm/back from leaking into gameplay', () => {
  const gp = new GamepadInput();

  // Player presses A on title screen
  let s = gp.poll([makePad({ pressed: [BTN.A] })]);
  assert.equal(s.pressed.confirm, true);
  assert.equal(s.jump, true);

  // Game starts and suppresses held buttons
  gp.suppressButtons();

  // Next frame with A still held: jump is suppressed
  s = gp.poll([makePad({ pressed: [BTN.A] })]);
  assert.equal(s.jump, false);

  // Release A, then press again -> jump works normally
  s = gp.poll([makePad()]);
  assert.equal(s.jump, false);
  s = gp.poll([makePad({ pressed: [BTN.A] })]);
  assert.equal(s.jump, true);

  // Same for B resuming from pause
  s = gp.poll([makePad({ pressed: [BTN.B] })]);
  assert.equal(s.pressed.back, true);
  gp.suppressButtons();
  assert.equal(gp.poll([makePad({ pressed: [BTN.B] })]).fart, false);
  assert.equal(gp.poll([makePad({ pressed: [BTN.B, BTN.X] })]).fart, true);
  assert.equal(gp.poll([makePad({ pressed: [BTN.B] })]).fart, false);
  gp.poll([makePad()]);
  assert.equal(gp.poll([makePad({ pressed: [BTN.B] })]).fart, true);
});

test('menu navigation fires immediately, respects repeat delay/rate, and resets on release or reversal', () => {
  const gp = new GamepadInput();

  // Initial down press fires immediately
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], 1 / 60).nav, 1);

  // Holding before repeatDelay does not repeat
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], NAV_REPEAT_DELAY * 0.5).nav, 0);
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], NAV_REPEAT_DELAY * 0.4).nav, 0);

  // Crossing repeatDelay fires a repeat
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], NAV_REPEAT_DELAY * 0.2).nav, 1);

  // Subsequent repeats fire at repeatRate
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], NAV_REPEAT_RATE * 0.5).nav, 0);
  assert.equal(gp.poll([makePad({ pressed: [BTN.DOWN] })], NAV_REPEAT_RATE * 0.6).nav, 1);

  // Immediate reversal to up (via analog stick) fires immediately without waiting
  assert.equal(gp.poll([makePad({ axes: [0, -0.9] })], 1 / 60).nav, -1);
  assert.equal(gp.poll([makePad({ axes: [0, -0.9] })], 1 / 60).nav, 0);

  // Releasing resets repeat state so pressing up again fires immediately
  assert.equal(gp.poll([makePad()], 1 / 60).nav, 0);
  assert.equal(gp.poll([makePad({ axes: [0, -0.9] })], 1 / 60).nav, -1);

  // Slight stick tilt below nav threshold does not navigate
  assert.equal(gp.poll([makePad({ axes: [0, 0.3] })], 1 / 60).nav, 0);
});

test('disconnecting mid-hold resets state cleanly and recovers on reconnect', () => {
  const gp = new GamepadInput();
  let s = gp.poll([makePad({ axes: [1, 0], pressed: [BTN.A, BTN.DOWN] })], 1 / 60);
  assert.equal(s.connected, true);
  assert.equal(s.jump, true);
  assert.equal(s.nav, 1);

  // Gamepad disappears
  s = gp.poll([null], 1 / 60);
  assert.equal(s.connected, false);
  assert.equal(s.active, false);
  assert.equal(s.x, 0);
  assert.equal(s.jump, false);
  assert.equal(s.fart, false);
  assert.equal(s.down, false);
  assert.equal(s.nav, 0);
  assert.equal(s.gamepad, null);

  // Reconnects with A pressed -> edge trigger fires again
  s = gp.poll([makePad({ pressed: [BTN.A] })], 1 / 60);
  assert.equal(s.connected, true);
  assert.equal(s.pressed.confirm, true);
});

test('rumble safely invokes dual-rumble and guards missing or throwing actuators', () => {
  let called = null;
  const okPad = makePad({
    vibrationActuator: {
      playEffect(type, params) {
        called = { type, params };
        return Promise.resolve('complete');
      },
    },
  });
  assert.equal(rumble(okPad, { duration: 120, strong: 0.5, weak: 0.25 }), true);
  assert.deepEqual(called, {
    type: 'dual-rumble',
    params: { startDelay: 0, duration: 120, strongMagnitude: 0.5, weakMagnitude: 0.25 },
  });

  // Missing actuator / null gamepad
  assert.equal(rumble(null), false);
  assert.equal(rumble(makePad()), false);

  // Throwing actuator never propagates
  const badPad = makePad({
    vibrationActuator: {
      playEffect() {
        throw new Error('unsupported');
      },
    },
  });
  assert.equal(rumble(badPad), false);
});
