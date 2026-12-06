// FART BUBBLE — boot, input (keyboard + touch + gamepad), layout, fullscreen and the main loop.
import { W, ZONES } from './world.js';
import { Game, DT } from './game.js';
import { Renderer } from './renderer.js';
import { viewMetrics, cameraFocus } from './view.js';
import { AudioEngine } from './audio.js';
import { GamepadInput, rumble } from './gamepad.js';

const $ = (id) => document.getElementById(id);
const STORE_KEY = 'fartbubble.v1';

// ------------------------------------------------------------- settings
const settings = { best: 0, dmg: false, muted: false, auto: false };
try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
  if (Number.isFinite(saved.best)) settings.best = saved.best;
  for (const k of ['dmg', 'muted', 'auto']) if (typeof saved[k] === 'boolean') settings[k] = saved[k];
} catch {
  /* private mode or corrupt data: defaults are fine */
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable */
  }
}

// ---------------------------------------------------------------- state
const canvas = $('canvas');
const safeProbe = $('safe');
const renderer = new Renderer(canvas);
const audio = new AudioEngine({ onStateChange: () => syncSoundUi() });
const newSeed = () => (Math.random() * 0xffffffff) >>> 0;

let mode = 'title'; // 'title' | 'play' | 'paused' | 'over'
let game = null;
let demo = new Game({ seed: newSeed(), demo: true, auto: true });
let viewH = 216;
let focus = 0.5;

const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
renderer.calm = motion.matches;
motion.addEventListener?.('change', () => {
  renderer.calm = motion.matches;
});

const coarse = window.matchMedia('(pointer: coarse)');
function markTouch() {
  clearGamepadFocus();
  if (document.body.classList.contains('touch') && !document.body.classList.contains('gamepad')) return;
  const wasGamepad = document.body.classList.contains('gamepad');
  document.body.classList.remove('gamepad');
  if (wasGamepad) wakeDockHint();
  document.body.classList.add('touch');
  layout();
}
let dockHintTimer = 0;
function wakeDockHint() {
  const el = $('dock-hint');
  if (!el) return;
  el.classList.remove('is-dimmed');
  clearTimeout(dockHintTimer);
  dockHintTimer = setTimeout(() => el.classList.add('is-dimmed'), 6000);
}

function markGamepad() {
  if (document.body.classList.contains('gamepad') && !document.body.classList.contains('touch')) return;
  document.body.classList.remove('touch');
  document.body.classList.add('gamepad');
  wakeDockHint();
  releaseJoy();
  pad.jump = false;
  pad.fart = false;
  layout();
}
if (coarse.matches) document.body.classList.add('touch');
window.addEventListener('touchstart', markTouch, { passive: true });

// --------------------------------------------------------------- layout
function layout() {
  // The canvas is full-bleed; its backing store matches the screen's device pixels and
  // the game is drawn at a whole-number scale so the pixel art stays perfectly crisp.
  const r = canvas.getBoundingClientRect();
  if (r.width < 10 || r.height < 10) return;
  const dpr = window.devicePixelRatio || 1;
  const m = viewMetrics(Math.round(r.width * dpr), Math.round(r.height * dpr));
  const cs = getComputedStyle(safeProbe);
  const toGame = (css) => Math.ceil(((parseFloat(css) || 0) * dpr) / m.k);
  renderer.resize(Math.round(r.width * dpr), Math.round(r.height * dpr), m, {
    t: toGame(cs.paddingTop),
    l: toGame(cs.paddingLeft),
  });
  viewH = m.viewH;
  focus = cameraFocus(r.height > r.width, document.body.classList.contains('touch'));
  for (const g of [demo, game]) {
    if (!g) continue;
    g.viewH = viewH;
    g.focus = focus;
  }
}
window.addEventListener('resize', layout);
window.addEventListener('orientationchange', () => setTimeout(layout, 120));
window.visualViewport?.addEventListener('resize', layout);

// ------------------------------------------------------------ UI toggles
function setPressed(id, on) {
  $(id).setAttribute('aria-pressed', String(on));
}

function applyPalette() {
  document.body.classList.toggle('dmg', settings.dmg);
  renderer.setDmg(settings.dmg);
  setPressed('btn-palette', settings.dmg);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', settings.dmg ? '#346856' : '#163024');
}
function togglePalette() {
  settings.dmg = !settings.dmg;
  applyPalette();
  save();
}

function isAudioSuspended() {
  return !settings.muted && audio.ctx?.state !== 'running';
}
function unlockAudioFromGesture(e) {
  if (e && e.isTrusted === false) return;
  if (audio.ctx?.state !== 'running') audio.unlock();
  syncSoundUi();
}
function syncSoundUi() {
  const locked = mode === 'play' && isAudioSuspended();
  const btn = $('btn-sound');
  btn.classList.toggle('audio-locked', locked);
  btn.setAttribute('aria-label', locked ? 'Enable sound (tap or press any key)' : 'Toggle sound');
  btn.setAttribute('title', locked ? 'Audio paused by browser — tap or press a key to enable' : 'Sound (M)');
  $('audio-hint').hidden = !locked;
}
function applySound() {
  audio.setMuted(settings.muted);
  setPressed('btn-sound', !settings.muted);
  syncSoundUi();
}
function toggleSound() {
  settings.muted = !settings.muted;
  applySound();
  save();
}

function applyAuto() {
  for (const id of ['btn-auto', 'btn-auto-title']) setPressed(id, settings.auto);
  $('btn-auto-title').lastElementChild.textContent = `AUTO MODE: ${settings.auto ? 'ON' : 'OFF'}`;
  document.body.classList.toggle('auto', settings.auto);
  if (settings.auto) {
    pad.jump = false;
    pad.fart = false;
    for (const el of document.querySelectorAll('.pad.down')) el.classList.remove('down');
  }
}
function toggleAuto() {
  settings.auto = !settings.auto;
  if (game) game.toggleAuto(settings.auto);
  applyAuto();
  save();
}

function beatPulse() {
  const el = $('btn-auto');
  el.classList.remove('beat');
  void el.offsetWidth; // restart the CSS animation
  el.classList.add('beat');
}

// ----------------------------------------------------------- fullscreen
const fsRoot = document.documentElement;
const fsRequest = fsRoot.requestFullscreen || fsRoot.webkitRequestFullscreen;
const fsExit = document.exitFullscreen || document.webkitExitFullscreen;
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;

function toggleFullscreen() {
  if (!fsRequest) return;
  try {
    const res = fsElement() ? fsExit.call(document) : fsRequest.call(fsRoot, { navigationUI: 'hide' });
    res?.catch?.(() => {});
  } catch {
    /* fullscreen refused */
  }
}
function onFullscreenChange() {
  const on = !!fsElement();
  setPressed('btn-fullscreen', on);
  $('btn-fullscreen-title').lastElementChild.textContent = on ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
  setTimeout(layout, 60);
}
if (fsRequest) {
  $('btn-fullscreen').hidden = false;
  $('btn-fullscreen-title').hidden = false;
  document.addEventListener('fullscreenchange', onFullscreenChange);
  document.addEventListener('webkitfullscreenchange', onFullscreenChange);
}

// ------------------------------------------------------------ game flow
function showBest() {
  const el = $('title-best');
  el.hidden = settings.best <= 0;
  el.textContent = `BEST ${settings.best}`;
}

function setMode(next) {
  mode = next;
  $('title').hidden = mode !== 'title';
  $('pause').hidden = mode !== 'paused';
  $('over').hidden = mode !== 'over';
  $('btn-pause').hidden = mode !== 'play' && mode !== 'paused';
  setPressed('btn-pause', mode === 'paused');
  $('btn-pause').setAttribute('aria-label', mode === 'paused' ? 'Resume' : 'Pause');
  document.body.classList.toggle('playing', mode === 'play');
  if (mode === 'play') wakeDockHint();
  resetInput();
  clearGamepadFocus();
  if (document.body.classList.contains('gamepad')) {
    const btns = overlayButtons();
    if (btns.length) setGamepadFocus(btns[0]);
  }
  syncSoundUi();
}

function startGame() {
  game = new Game({ seed: newSeed(), auto: settings.auto, viewH, focus });
  renderer.fx.length = 0;
  renderer.tailsLive = false;
  renderer.onEvent({ t: 'zone', index: 0, name: ZONES[0].name });
  setMode('play');
}

function toTitle() {
  game = null;
  demo = new Game({ seed: newSeed(), demo: true, auto: true, viewH, focus });
  renderer.fx.length = 0;
  renderer.tailsLive = false;
  renderer.banner = null;
  showBest();
  setMode('title');
}

function pause() {
  if (mode === 'play') setMode('paused');
}
function resume() {
  if (mode === 'paused') setMode('play');
}

function endGame() {
  const newBest = game.score > settings.best;
  if (newBest) {
    settings.best = game.score;
    save();
  }
  $('over-head').textContent = newBest ? 'NEW BEST!' : 'SLUDGED!';
  $('over-score').textContent = String(game.score);
  $('over-best').textContent = String(settings.best);
  $('over-alt').textContent = `${game.altitude} M`;
  $('over-chain').textContent = `${game.bestCombo}x`;
  $('over-zone').textContent = `ZONE ${game.zone + 1}: ${game.zoneName}`;
  setMode('over');
}

function handleEvent(e) {
  audio.handle(e);
  renderer.onEvent(e);
  if (e.t === 'beat') beatPulse();
  else if (e.t === 'hurt') {
    navigator.vibrate?.(60);
    if (gpState.gamepad) rumble(gpState.gamepad, { duration: 140, strong: 0.55, weak: 0.35 });
  } else if (e.t === 'pop' && e.enemy && e.combo >= 2) {
    if (gpState.gamepad) {
      rumble(gpState.gamepad, e.combo >= 4
        ? { duration: 130, strong: 0.45, weak: 0.6 }
        : { duration: 80, strong: 0.22, weak: 0.35 });
    }
  } else if (e.t === 'gameover') {
    if (gpState.gamepad) rumble(gpState.gamepad, { duration: 220, strong: 0.65, weak: 0.4 });
    const ended = game;
    setTimeout(() => {
      if (game === ended && mode === 'play') endGame();
    }, 1100);
  }
}

// ---------------------------------------------------------------- input
const held = new Set();
const pad = { jump: false, fart: false };
const joy = { x: 0, down: false, id: null, cx: 0, cy: 0 };
const gamepad = new GamepadInput();
let gpState = gamepad.poll(null, 0);
const OVERLAYS = { title: 'title', paused: 'pause', over: 'over' };
let gpFocusEl = null;

function overlayButtons() {
  const id = OVERLAYS[mode];
  if (!id) return [];
  return [...$(id).querySelectorAll('button')].filter((b) => !b.hidden);
}

function clearGamepadFocus() {
  if (gpFocusEl) {
    gpFocusEl.classList.remove('gp-focus');
    gpFocusEl = null;
  }
}

function setGamepadFocus(el) {
  clearGamepadFocus();
  if (!el) return;
  gpFocusEl = el;
  gpFocusEl.classList.add('gp-focus');
  gpFocusEl.focus({ preventScroll: true });
}

function moveGamepadFocus(dir) {
  const btns = overlayButtons();
  if (!btns.length) return;
  const cur = gpFocusEl && btns.includes(gpFocusEl) ? btns.indexOf(gpFocusEl) : 0;
  setGamepadFocus(btns[(cur + dir + btns.length) % btns.length]);
}

function activateGamepadFocus() {
  const btns = overlayButtons();
  if (!btns.length) return;
  const target = gpFocusEl && btns.includes(gpFocusEl) ? gpFocusEl : btns[0];
  const before = mode;
  target.click();
  if (mode === before && !target.hidden) setGamepadFocus(target);
}

function pollGamepad(dt) {
  gpState = gamepad.poll(navigator.getGamepads?.(), dt);
  if (!gpState.connected) return;
  if (gpState.active) {
    const wasGamepad = document.body.classList.contains('gamepad');
    markGamepad();
    if (!wasGamepad && OVERLAYS[mode] && !gpFocusEl) {
      const btns = overlayButtons();
      if (btns.length) setGamepadFocus(btns[0]);
    }
  }
  const p = gpState.pressed;
  if (p.toggleAuto) toggleAuto();
  if (p.togglePalette) togglePalette();
  if (p.pause) {
    if (mode === 'play') pause();
    else if (mode === 'paused') resume();
    else if (mode === 'title' || mode === 'over') startGame();
    return;
  }
  if (mode !== 'play') {
    if (gpState.nav !== 0) moveGamepadFocus(gpState.nav);
    if (p.confirm) activateGamepadFocus();
    else if (p.back && mode === 'paused') resume();
  }
}

const KEYS = {
  left: ['ArrowLeft', 'KeyA'],
  right: ['ArrowRight', 'KeyD'],
  down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'KeyW', 'ArrowUp', 'KeyZ'],
  fart: ['KeyX', 'KeyJ', 'ShiftLeft', 'ShiftRight'],
};
const any = (codes) => codes.some((c) => held.has(c));

function resetInput() {
  held.clear();
  pad.jump = false;
  pad.fart = false;
  gpState.jump = false;
  gpState.fart = false;
  gamepad.suppressButtons();
  releaseJoy();
  for (const el of document.querySelectorAll('.pad.down')) el.classList.remove('down');
}

function readInput() {
  let x = (any(KEYS.right) ? 1 : 0) - (any(KEYS.left) ? 1 : 0);
  if (x === 0) x = joy.x;
  if (x === 0) x = gpState.x;
  return {
    x,
    jump: any(KEYS.jump) || pad.jump || gpState.jump,
    fart: any(KEYS.fart) || pad.fart || gpState.fart,
    down: any(KEYS.down) || joy.down || gpState.down,
  };
}

window.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  unlockAudioFromGesture(e);
  const wasGamepad = document.body.classList.contains('gamepad');
  document.body.classList.remove('gamepad');
  if (wasGamepad) wakeDockHint();
  clearGamepadFocus();
  const c = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(c)) e.preventDefault();
  // A key held through an input reset must be released before it can act again.
  if (e.repeat) return;
  if (c === 'KeyB' || c === 'KeyT') toggleAuto();
  else if (c === 'KeyF') toggleFullscreen();
  else if (c === 'KeyP') togglePalette();
  else if (c === 'KeyM') toggleSound();
  else if (c === 'Escape') {
    if (mode === 'play') pause();
    else if (mode === 'paused') resume();
  } else if (c === 'Enter' || c === 'Space') {
    if (mode === 'title' || mode === 'over') {
      e.preventDefault();
      startGame();
      return; // don't let this press also count as a jump
    }
    if (mode === 'paused' && c === 'Enter') resume();
  }
  held.add(c);
});
window.addEventListener('keyup', (e) => held.delete(e.code));
window.addEventListener('blur', () => {
  held.clear();
  pause();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});

// Virtual joystick: appears wherever a finger touches on screen and follows drags.
const joyZone = $('joy');
const joyBase = $('joy-base');
const joyKnob = $('joy-knob');
const JOY_R = 40;

function releaseJoy() {
  joy.id = null;
  joy.x = 0;
  joy.down = false;
  joyZone.classList.remove('live');
  joyKnob.style.transform = '';
}

function moveJoy(e) {
  let dx = e.clientX - joy.cx;
  let dy = e.clientY - joy.cy;
  const d = Math.hypot(dx, dy);
  if (d > JOY_R) {
    // Drag the base along so reversing direction is always instant.
    const pull = d - JOY_R;
    joy.cx += (dx / d) * pull;
    joy.cy += (dy / d) * pull;
    dx = (dx / d) * JOY_R;
    dy = (dy / d) * JOY_R;
    placeBase();
  }
  const nx = dx / JOY_R;
  const mag = Math.abs(nx);
  joy.x = mag < 0.12 ? 0 : Math.sign(nx) * Math.min(1, (mag - 0.12) / 0.43);
  joy.down = dy / JOY_R > 0.6;
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
}

function placeBase() {
  const r = joyZone.getBoundingClientRect();
  joyBase.style.transform = `translate(${joy.cx - r.left}px, ${joy.cy - r.top}px)`;
}

joyZone.addEventListener('pointerdown', (e) => {
  if (joy.id !== null || e.pointerType === 'mouse') return;
  e.preventDefault();
  joy.id = e.pointerId;
  joy.cx = e.clientX;
  joy.cy = e.clientY;
  try {
    joyZone.setPointerCapture?.(e.pointerId);
  } catch {
    /* pointer already gone or synthetic */
  }
  placeBase();
  joyZone.classList.add('live');
  moveJoy(e);
});
joyZone.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) moveJoy(e);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  joyZone.addEventListener(type, (e) => {
    if (e.pointerId === joy.id) releaseJoy();
  });
}

function bindPad(id, onDown, onUp) {
  const el = $(id);
  const up = (e) => {
    if (!el.classList.contains('down')) return;
    e.preventDefault();
    el.classList.remove('down');
    onUp?.();
  };
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      el.setPointerCapture?.(e.pointerId);
    } catch {
      /* pointer already gone or synthetic */
    }
    el.classList.add('down');
    navigator.vibrate?.(8);
    onDown();
  });
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}
bindPad('pad-jump', () => (pad.jump = true), () => (pad.jump = false));
bindPad('pad-fart', () => (pad.fart = true), () => (pad.fart = false));

function onClick(id, fn) {
  $(id).addEventListener('click', (e) => {
    unlockAudioFromGesture(e);
    e.currentTarget.blur(); // keep Space/Enter for the game, not the focused button
    fn(e);
  });
}
onClick('btn-play', startGame);
onClick('btn-again', startGame);
onClick('btn-title', toTitle);
onClick('btn-quit', toTitle);
onClick('btn-resume', resume);
onClick('btn-pause', () => (mode === 'paused' ? resume() : pause()));
onClick('btn-auto', toggleAuto);
onClick('btn-auto-title', toggleAuto);
onClick('btn-palette', togglePalette);
$('btn-sound').addEventListener('click', (e) => {
  const wasLocked = mode === 'play' && isAudioSuspended();
  unlockAudioFromGesture(e);
  e.currentTarget.blur();
  if (!wasLocked) toggleSound();
});
onClick('audio-hint', () => {});
onClick('btn-fullscreen', toggleFullscreen);
onClick('btn-fullscreen-title', toggleFullscreen);
document.addEventListener('contextmenu', (e) => {
  if (document.body.classList.contains('touch')) e.preventDefault();
});
// Browsers only allow audio to start from a real user gesture (pointer / touch / click / key).
for (const type of ['pointerdown', 'pointerup', 'touchend', 'click']) {
  window.addEventListener(type, unlockAudioFromGesture, { passive: true });
}

window.addEventListener('pointerdown', clearGamepadFocus, { passive: true });

// ----------------------------------------------- title-screen attract bot
function botInput(g) {
  const p = g.player;
  let target = null;
  for (const row of g.world.rows) {
    if (row.y < p.y - 4) {
      target = row.platforms[0];
      break;
    }
  }
  const dx = (target ? target.x + target.w / 2 : W / 2) - p.x;
  const jump = p.onGround ? Math.abs(dx) < 36 && Math.floor(g.time * 30) % 2 === 0 : p.vy < 0;
  return { x: Math.abs(dx) > 5 ? Math.sign(dx) : 0, jump, fart: false, down: false };
}

// ------------------------------------------------------------ main loop
let last = performance.now();
let acc = 0;

function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  pollGamepad(dt);
  const sim = mode === 'title' ? demo : game;
  if (mode !== 'paused') {
    acc += dt;
    while (acc >= DT) {
      acc -= DT;
      if (mode === 'title') {
        demo.step(botInput(demo));
        for (const e of demo.drain()) if (e.t !== 'zone' && e.t !== 'gameover') renderer.onEvent(e);
      } else {
        game.step(readInput());
        for (const e of game.drain()) handleEvent(e);
      }
    }
    renderer.update(dt, sim);
  }
  renderer.draw(sim, { title: mode === 'title', best: settings.best });
  requestAnimationFrame(frame);
}

applyPalette();
applySound();
applyAuto();
showBest();
setMode('title');
layout();
requestAnimationFrame(frame);
