// FART BUBBLE — pure Web Gamepad API polling, deadzone, edge-triggers, menu repeat and rumble.
// No DOM globals required; pass `navigator.getGamepads?.()` into `poll(pads, dt)`.

export const BTN = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  SELECT: 8,
  START: 9,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
};

export const DEADZONE = 0.22;
export const NAV_THRESHOLD = 0.5;
export const DOWN_THRESHOLD = 0.55;
export const TRIGGER_THRESHOLD = 0.35;
export const NAV_REPEAT_DELAY = 0.36;
export const NAV_REPEAT_RATE = 0.14;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v) => (Number.isFinite(v) ? v : 0);

/** True if button `index` on `gp` is currently pressed (supports analog triggers). */
export function buttonDown(gp, index, threshold = 0.5) {
  const b = gp?.buttons?.[index];
  if (!b) return false;
  return Boolean(b.pressed || (typeof b.value === 'number' && b.value >= threshold));
}

/**
 * Apply a radial deadzone to a 2D analog stick vector and smoothly rescale
 * the remaining range [deadzone, 1] back onto [0, 1].
 */
export function applyDeadzone(rawX, rawY, deadzone = DEADZONE) {
  const x = clamp(finite(rawX), -1, 1);
  const y = clamp(finite(rawY), -1, 1);
  const mag = Math.hypot(x, y);
  if (mag <= deadzone || deadzone >= 1) return { x: 0, y: 0 };
  const scaled = Math.min(1, (mag - deadzone) / (1 - deadzone));
  return {
    x: clamp((x / mag) * scaled, -1, 1),
    y: clamp((y / mag) * scaled, -1, 1),
  };
}

/** True if `gp` has any button pressed or its left stick tilted past `deadzone`. */
export function isGamepadActive(gp, deadzone = DEADZONE) {
  if (!gp || gp.connected === false) return false;
  const buttons = gp.buttons;
  if (buttons) {
    for (let i = 0; i < buttons.length; i++) {
      const threshold = i === BTN.LT || i === BTN.RT ? TRIGGER_THRESHOLD : 0.5;
      if (buttonDown(gp, i, threshold)) return true;
    }
  }
  const stick = applyDeadzone(gp.axes?.[0], gp.axes?.[1], deadzone);
  return stick.x !== 0 || stick.y !== 0;
}

/**
 * Pick the best connected gamepad from a GamepadList or array:
 * active standard-mapped > active any > first standard-mapped > first connected.
 */
export function selectGamepad(pads, deadzone = DEADZONE) {
  if (!pads || typeof pads.length !== 'number') return null;
  let activeStd = null;
  let activeAny = null;
  let firstStd = null;
  let firstAny = null;
  for (let i = 0; i < pads.length; i++) {
    const gp = pads[i];
    if (!gp || gp.connected === false) continue;
    const isStd = gp.mapping === 'standard';
    if (!firstAny) firstAny = gp;
    if (isStd && !firstStd) firstStd = gp;
    if (isGamepadActive(gp, deadzone)) {
      if (isStd && !activeStd) activeStd = gp;
      else if (!activeAny) activeAny = gp;
    }
  }
  return activeStd || activeAny || firstStd || firstAny;
}

/** Trigger subtle dual-rumble haptic feedback when supported; never throws. */
export function rumble(gp, { duration = 80, strong = 0.3, weak = 0.2 } = {}) {
  try {
    const act = gp?.vibrationActuator;
    if (act && typeof act.playEffect === 'function') {
      const res = act.playEffect('dual-rumble', {
        startDelay: 0,
        duration,
        strongMagnitude: clamp(strong, 0, 1),
        weakMagnitude: clamp(weak, 0, 1),
      });
      res?.catch?.(() => {});
      return true;
    }
  } catch {
    /* rumble unsupported or blocked */
  }
  return false;
}

function emptyState() {
  return {
    connected: false,
    active: false,
    anyPressed: false,
    gamepad: null,
    x: 0,
    down: false,
    jump: false,
    fart: false,
    pressed: {
      confirm: false,
      back: false,
      pause: false,
      toggleAuto: false,
      togglePalette: false,
    },
    nav: 0,
  };
}

export class GamepadInput {
  constructor(opts = {}) {
    this.deadzone = opts.deadzone ?? DEADZONE;
    this.navThreshold = opts.navThreshold ?? NAV_THRESHOLD;
    this.downThreshold = opts.downThreshold ?? DOWN_THRESHOLD;
    this.repeatDelay = opts.repeatDelay ?? NAV_REPEAT_DELAY;
    this.repeatRate = opts.repeatRate ?? NAV_REPEAT_RATE;
    this.reset();
  }

  reset() {
    this._prev = {
      confirm: false,
      back: false,
      pause: false,
      toggleAuto: false,
      togglePalette: false,
    };
    this._prevButtons = [];
    this._navDir = 0;
    this._navTimer = 0;
    this._lastRawJump = false;
    this._lastRawFart = false;
    this._suppressJump = false;
    this._suppressFart = false;
  }

  /**
   * Suppress currently held jump/fart buttons until released so an overlay confirm (A)
   * or pause-resume (B) does not immediately trigger a jump or fart on frame 1 of play.
   */
  suppressButtons() {
    if (this._lastRawJump) this._suppressJump = true;
    if (this._lastRawFart) this._suppressFart = true;
  }

  /** Poll the current GamepadList and advance repeat timers by `dt` seconds. */
  poll(pads, dt = 1 / 60) {
    const gp = selectGamepad(pads, this.deadzone);
    if (!gp) {
      this.reset();
      return emptyState();
    }

    const stick = applyDeadzone(gp.axes?.[0], gp.axes?.[1], this.deadzone);
    const dLeft = buttonDown(gp, BTN.LEFT);
    const dRight = buttonDown(gp, BTN.RIGHT);
    const dUp = buttonDown(gp, BTN.UP);
    const dDown = buttonDown(gp, BTN.DOWN);

    const dpadX = (dRight ? 1 : 0) - (dLeft ? 1 : 0);
    const x = dpadX !== 0 ? dpadX : stick.x;
    const down = dDown || stick.y >= this.downThreshold;

    const a = buttonDown(gp, BTN.A);
    const b = buttonDown(gp, BTN.B);
    const xBtn = buttonDown(gp, BTN.X);
    const yBtn = buttonDown(gp, BTN.Y);
    const lb = buttonDown(gp, BTN.LB);
    const rb = buttonDown(gp, BTN.RB);
    const rt = buttonDown(gp, BTN.RT, TRIGGER_THRESHOLD);
    const select = buttonDown(gp, BTN.SELECT);
    const start = buttonDown(gp, BTN.START);

    const rawJump = a;
    const rawFart = xBtn || b || rt;
    this._lastRawJump = rawJump;
    this._lastRawFart = rawFart;
    if (!rawJump) this._suppressJump = false;
    if (!rawFart) this._suppressFart = false;

    const jump = rawJump && !this._suppressJump;
    const fart = rawFart && !this._suppressFart;

    const cur = {
      confirm: a,
      back: b,
      pause: start,
      toggleAuto: yBtn || lb,
      togglePalette: select || rb,
    };
    const pressed = {
      confirm: cur.confirm && !this._prev.confirm,
      back: cur.back && !this._prev.back,
      pause: cur.pause && !this._prev.pause,
      toggleAuto: cur.toggleAuto && !this._prev.toggleAuto,
      togglePalette: cur.togglePalette && !this._prev.togglePalette,
    };
    this._prev = cur;

    // Detect any button transition up -> down (for unlocking Web Audio).
    let anyPressed = false;
    let anyHeld = false;
    const buttons = gp.buttons || [];
    const nextButtons = new Array(buttons.length);
    for (let i = 0; i < buttons.length; i++) {
      const threshold = i === BTN.LT || i === BTN.RT ? TRIGGER_THRESHOLD : 0.5;
      const isDown = buttonDown(gp, i, threshold);
      nextButtons[i] = isDown;
      if (isDown) {
        anyHeld = true;
        if (!this._prevButtons[i]) anyPressed = true;
      }
    }
    this._prevButtons = nextButtons;

    // Menu Up/Down navigation with initial delay and steady repeat rate.
    const upNav = dUp || stick.y <= -this.navThreshold;
    const downNav = dDown || stick.y >= this.navThreshold;
    const dir = (downNav ? 1 : 0) - (upNav ? 1 : 0);
    let nav = 0;
    if (dir === 0) {
      this._navDir = 0;
      this._navTimer = 0;
    } else if (dir !== this._navDir) {
      this._navDir = dir;
      this._navTimer = this.repeatDelay;
      nav = dir;
    } else {
      this._navTimer -= Math.max(0, dt);
      if (this._navTimer <= 0) {
        this._navTimer = Math.max(0, this._navTimer + this.repeatRate);
        nav = dir;
      }
    }

    const active = anyHeld || stick.x !== 0 || stick.y !== 0;
    return {
      connected: true,
      active,
      anyPressed,
      gamepad: gp,
      x,
      down,
      jump,
      fart,
      pressed,
      nav,
    };
  }
}
