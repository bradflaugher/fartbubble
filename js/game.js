// FART BUBBLE — core game simulation. Pure logic: no DOM, no canvas, no audio.
// Everything visual/audible is driven by the `events` queue this emits.
import { W, WALL, ROW_H, PX_PER_M, ZONES, World, mulberry32, zoneIndexAt } from './world.js';
import { BeatClock, FART_PATTERN } from './beat.js';

export const DT = 1 / 60;

export const TUNE = {
  GRAV: 560, MAX_FALL: 260, MOVE: 74, ACCEL_GROUND: 900, ACCEL_AIR: 560,
  JUMP: 208, JUMP_CUT: 70, COYOTE: 0.1, BUFFER: 0.12,
  BOUNCE: 215, BOUNCE_BOOST: 262, BOUNCES_PER_BUBBLE: 2, AUTO_AIR_BOUNCES: 1,
  APEX_V: 34, APEX_GRAV: 0.6, // floaty jump apex while the button is held
  FART_CD: 0.26, FART_CD_BEANS: 0.11, FART_BUFFER: 0.12, SHOOT_V: 170, SHOOT_T: 0.34, SHOOT_INHERIT: 0.45,
  BUBBLE_R: 7, BUBBLE_R_MEGA: 9, BUBBLE_LIFE: 5.5, BUBBLE_RISE: 20, POP_AGE: 0.35,
  TRAP_R: 9, TRAP_RISE: 9, TRAP_TIME: 7, TRAP_REACH: 7, RIDE_REACH: 6,
  MAX_BUBBLES: 18, CHAIN_R: 30, CHAIN_DELAY: 0.09, COMBO_WINDOW: 1.6,
  ZONE_MOVE_STEP: 0.05, ZONE_AIR_STEP: 0.07, ZONE_CHAIN_STEP: 2, ZONE_SCALE_CAP: 4,
  HEARTS: 3, MAX_HEARTS: 5, INV: 1.6,
  BEANS_T: 9, BEANS_MOVE: 1.2, BEANS_SPREAD_VY: -34,
  CHILI_T: 2.2, CHILI_V: 250, CHILI_BUBBLE_CD: 0.32,
  HYPE_T: 2.5, HYPE_MOVE: 1.18,
  NOVA_R: 64,
  SLUDGE_START: 70, SLUDGE_LEASH: 165, SLUDGE_MARGIN: 32, SLUDGE_SPEED: 5,
  COIN: 200, COIN_FLOAT: 50, PIZZA_FULL: 500, M_SCORE: 20,
  HITSTOP_CHAIN: 2, HITSTOP_HURT: 3, // impact freeze, in 1/60 s ticks
  CAM_RATE: 9, CAM_FOCUS: 0.5, PIG_MID: 8,
};

export const ENEMY = {
  rat: { score: 100, speed: 26, trap: 7 },
  slime: { score: 150, speed: 22, trap: 8 },
  bat: { score: 200, speed: 32, trap: 7 },
  turtle: { score: 300, speed: 15, trap: 7 },
  roach: { score: 400, speed: 46, trap: 4.5 },
};

/** Combo multiplier for the n-th enemy popped in one chain: 1x, 2x, 3x, then 5x. */
export function comboMult(n) {
  if (n >= 4) return 5;
  if (n === 3) return 3;
  if (n === 2) return 2;
  return 1;
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const approach = (v, target, step) => (v < target ? Math.min(v + step, target) : Math.max(v - step, target));
const LEFT = WALL + 5;
const RIGHT = W - WALL - 5;

export class Game {
  /** @param {{seed?: number, auto?: boolean, demo?: boolean, viewH?: number, focus?: number}} [opts] */
  constructor(opts = {}) {
    this.seed = (opts.seed ?? 1) >>> 0;
    this.demo = !!opts.demo;
    this.auto = !!opts.auto;
    this.viewH = opts.viewH || 216;
    // Fraction of the view height (from the top) where the camera holds the pig.
    this.focus = opts.focus ?? TUNE.CAM_FOCUS;
    this.beat = new BeatClock();
    this.events = [];
    this.reset();
  }

  reset() {
    this.rng = mulberry32(this.seed ^ 0x5eed5eed);
    this.world = new World(this.seed);
    this.state = 'play';
    this.time = 0;
    this.score = 0;
    this.combo = 0;
    this.comboT = 0;
    this.bestCombo = 0;
    this.pops = 0;
    this.maxM = 0;
    this.bestY = 0;
    this.zone = 0;
    this.nextId = 1;
    this.player = {
      x: W / 2, y: 0, vx: 0, vy: 0, face: 1,
      onGround: true, plat: null, coyote: 0, jumpBuf: 0, jumping: false, airT: 0, dropT: 0,
      hearts: TUNE.HEARTS, inv: 0, fartCd: 0, fartT: 0, fartBuf: 0,
      beans: 0, chili: 0, chiliDropCd: 0, hype: 0, airBubbleBounces: 0,
      squash: 0, celebrate: 0, holdJump: false,
    };
    this.bubbles = [];
    this.enemies = [];
    this.pickups = [];
    this.sludgeY = TUNE.SLUDGE_START;
    this.sludgeOn = false;
    this.camY = this._camTarget();
    this.hitstop = 0;
    this.prevJump = false;
    this.prevFart = false;
    this.beat.reset();
    this.events.length = 0;
    this._grow();
  }

  get altitude() {
    return this.maxM;
  }

  get zoneName() {
    return ZONES[this.zone].name;
  }

  emit(t, data) {
    this.events.push({ t, ...data });
  }

  /** Return and clear queued events. */
  drain() {
    const out = this.events;
    this.events = [];
    return out;
  }

  toggleAuto(on = !this.auto) {
    if (on && !this.auto) this.beat.reset();
    this.auto = on;
    return this.auto;
  }

  // ------------------------------------------------------------------ spawn
  _grow() {
    for (const row of this.world.ensure(this.camY - ROW_H * 3)) {
      for (const s of row.spawns) this.addEnemy(s.type, s.x, s.y);
      for (const c of row.coins) this.pickups.push({ kind: 'coin', x: c.x, y: c.y, vx: 0, vy: 0, t: 0, fixed: true });
      for (const pu of row.powerups || []) this.pickups.push({ kind: pu.kind, x: pu.x, y: pu.y, vx: 0, vy: 0, t: 0, fixed: true });
    }
  }

  addEnemy(type, x, y, angry = false) {
    const e = {
      id: this.nextId++, type, x, y, vx: 0, vy: 0,
      dir: this.rng() < 0.5 ? -1 : 1,
      onGround: false, plat: null, t: this.rng() * 3, angry, active: false,
      shell: 0, shellCd: 3 + this.rng() * 2, hopCd: 0.5, jumpCd: 1, baseY: y,
    };
    this.enemies.push(e);
    return e;
  }

  addBubble(x, y, vx = 0, mega = false, vy = 0) {
    const b = {
      id: this.nextId++, x, y, vx, vy,
      shootT: vx || vy ? TUNE.SHOOT_T : 0,
      r: mega ? TUNE.BUBBLE_R_MEGA : TUNE.BUBBLE_R,
      age: 0, life: TUNE.BUBBLE_LIFE + (mega ? 1.5 : 0),
      enemy: null, trapT: 0, popAt: -1, squash: vx || vy ? 1 : 0, bounces: 0, mega,
      seed: this.rng() * Math.PI * 2,
    };
    this.bubbles.push(b);
    return b;
  }

  /** Keep bubble count under MAX_BUBBLES by fizzing the oldest free bubble. */
  _trimBubbles() {
    if (this.bubbles.length < TUNE.MAX_BUBBLES) return;
    const old = this.bubbles.findIndex((b) => !b.enemy && b.popAt < 0);
    if (old >= 0) {
      const [gone] = this.bubbles.splice(old, 1);
      this.emit('fizz', { x: gone.x, y: gone.y });
    }
  }

  /** Trap an enemy object inside bubble `b` (removing it from the free-enemy list). */
  trap(b, e) {
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    b.enemy = { type: e.type, angry: e.angry };
    b.trapT = ENEMY[e.type].trap * (e.angry ? 0.7 : 1);
    b.r = TUNE.TRAP_R;
    b.shootT = 0;
    b.vx = 0;
    b.squash = 1;
    this.emit('trap', { x: b.x, y: b.y, enemy: e.type });
  }

  // ------------------------------------------------------------------- step
  /** Advance one fixed tick. input: { x: -1..1, jump, fart, down } */
  step(input = {}) {
    this.time += DT;
    if (this.state !== 'play') return;
    if (this.hitstop > 0) {
      // Impact freeze: the world holds for a frame or two, while newly pressed
      // jump/fart taps are still buffered so quick taps during hitstop never drop.
      if (input.jump && !this.prevJump) this.player.jumpBuf = TUNE.BUFFER;
      if (input.fart && !this.prevFart) this.player.fartBuf = TUNE.FART_BUFFER;
      this.prevJump = !!input.jump;
      this.prevFart = !!input.fart;
      this.hitstop -= 1;
      return;
    }
    this._player(DT, input);
    if (this.auto) {
      for (const s of this.beat.advance(DT)) {
        const puff = FART_PATTERN[s % FART_PATTERN.length] === 1;
        this.emit('beat', { step: s, puff });
        if (puff) this.fart(true);
      }
    }
    this._bubbles(DT);
    this._enemies(DT);
    this._pickups(DT);
    this._pops();
    if (this.comboT > 0) {
      this.comboT -= DT;
      if (this.comboT <= 0) this.combo = 0;
    }
    this._progress(DT);
    this.prevJump = !!input.jump;
    this.prevFart = !!input.fart;
  }

  /** Freeze the simulation for `ticks` frames (never shortens a running freeze). */
  freeze(ticks) {
    this.hitstop = Math.max(this.hitstop, ticks);
  }

  _camTarget() {
    return this.player.y - TUNE.PIG_MID - this.viewH * this.focus;
  }

  /** Keep the rising-sludge leash safely below the visible viewport on tall portrait screens too. */
  _sludgeLeash() {
    return Math.max(TUNE.SLUDGE_LEASH, Math.ceil(this.viewH * (1 - this.focus) + TUNE.SLUDGE_MARGIN));
  }

  _player(dt, inp) {
    const p = this.player;
    const jumpPressed = !!inp.jump && !this.prevJump;
    const autoJump = this.auto && !this.demo;
    const holdingJump = !!inp.jump || autoJump;
    const ax = clamp(inp.x || 0, -1, 1);
    p.holdJump = holdingJump; // held jump (or auto mode) boosts bubble bounces
    for (const k of ['inv', 'fartCd', 'fartT', 'fartBuf', 'beans', 'chili', 'chiliDropCd', 'hype', 'celebrate', 'dropT']) {
      p[k] = Math.max(0, p[k] - dt);
    }
    p.squash *= Math.pow(0.0001, dt);
    if (ax !== 0) p.face = ax > 0 ? 1 : -1;
    const zScale = Math.min(this.zone, TUNE.ZONE_SCALE_CAP);
    const buffMove = (p.beans > 0 ? TUNE.BEANS_MOVE : 1) * (p.hype > 0 ? TUNE.HYPE_MOVE : 1);
    const moveSpeed = TUNE.MOVE * (1 + zScale * TUNE.ZONE_MOVE_STEP) * buffMove;
    const accel = (p.onGround ? TUNE.ACCEL_GROUND : TUNE.ACCEL_AIR * (1 + zScale * TUNE.ZONE_AIR_STEP)) * buffMove;
    p.vx = approach(p.vx, ax * moveSpeed, accel * dt);

    p.coyote = p.onGround ? TUNE.COYOTE : p.coyote - dt;
    p.jumpBuf = jumpPressed ? TUNE.BUFFER : p.jumpBuf - dt;
    const autoTrigger = autoJump && p.onGround;
    if ((p.jumpBuf > 0 && p.coyote > 0) || autoTrigger) {
      p.jumpBuf = 0;
      p.coyote = 0;
      if (inp.down && p.plat && !p.plat.floor) {
        p.dropT = 0.2; // hop down through a one-way ledge
      } else {
        p.vy = -TUNE.JUMP;
        p.jumping = true;
        p.squash = 0.3;
        this.emit('jump', { x: p.x, y: p.y });
      }
      p.onGround = false;
    }
    // Variable jump height: releasing early clips the rise (skipped in auto mode for full arcs).
    if (p.jumping && !holdingJump && p.vy < -TUNE.JUMP_CUT) p.vy = -TUNE.JUMP_CUT;
    if (p.vy >= 0) p.jumping = false;

    if (p.chili > 0) {
      p.vy = -TUNE.CHILI_V;
      if (p.chiliDropCd <= 0) {
        p.chiliDropCd = TUNE.CHILI_BUBBLE_CD;
        this._trimBubbles();
        this.addBubble(clamp(p.x + (this.rng() - 0.5) * 10, LEFT, RIGHT), p.y + 2, 0, false);
      }
    } else {
      // A touch of hang time at the top of a held jump makes landings easier to aim.
      const hang = p.jumping && holdingJump && Math.abs(p.vy) < TUNE.APEX_V ? TUNE.APEX_GRAV : 1;
      p.vy = Math.min(p.vy + TUNE.GRAV * hang * dt, TUNE.MAX_FALL);
    }

    p.x += p.vx * dt;
    if (p.x < LEFT || p.x > RIGHT) {
      p.x = clamp(p.x, LEFT, RIGHT);
      p.vx = 0;
    }
    const prevY = p.y;
    p.y += p.vy * dt;
    const wasGround = p.onGround;
    p.onGround = false;
    p.plat = null;
    if (p.vy >= 0 && p.dropT <= 0) {
      const pl = this.world.landing(p.x, 4, prevY, p.y);
      if (pl) {
        if (!wasGround && p.airT > 0.15) {
          p.squash = -0.3;
          this.emit('land', { x: p.x, y: pl.y });
        }
        p.y = pl.y;
        p.vy = 0;
        p.onGround = true;
        p.plat = pl;
        p.airBubbleBounces = 0;
      }
    }
    p.airT = p.onGround ? 0 : p.airT + dt;

    // Edge-triggered fart: one bubble per press (a tap just before cooldown ends still buffers).
    if (inp.fart && !this.prevFart) p.fartBuf = TUNE.FART_BUFFER;
    if (p.fartBuf > 0) this.fart();
  }

  /** Puff a fart bubble (or twin spread with Baked Beans) when the shared cooldown is ready. */
  fart(beat = false) {
    const p = this.player;
    if (p.fartCd > 0) return null;
    const mega = p.beans > 0;
    p.fartCd = mega ? TUNE.FART_CD_BEANS : TUNE.FART_CD;
    p.fartBuf = 0;
    p.fartT = 0.22;
    p.squash = -0.22;
    p.vx -= p.face * 24; // recoil
    this._trimBubbles();
    const sx = clamp(p.x + p.face * 7, LEFT, RIGHT);
    // Running shots carry the pig's momentum, so farting on the move feels snappy.
    const svx = p.face * TUNE.SHOOT_V * (mega ? 1.3 : 1) + (Math.sign(p.vx) === p.face ? p.vx * TUNE.SHOOT_INHERIT : 0);
    const b = this.addBubble(sx, p.y - 7, svx, mega);
    if (mega) {
      // Twin-bubble spread: an angled upper shot catches bats and upper ledges.
      this._trimBubbles();
      this.addBubble(sx, p.y - 11, svx * 0.85, true, TUNE.BEANS_SPREAD_VY);
    }
    this.emit('fart', { x: p.x - p.face * 6, y: p.y - 4, dir: p.face, mega, beat });
    return b;
  }

  _bubbles(dt) {
    const p = this.player;
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.age += dt;
      b.squash = Math.max(0, b.squash - dt * 3);
      if (b.shootT > 0) {
        b.shootT -= dt;
        b.x += b.vx * dt;
        b.y += (b.vy || 0) * dt;
        b.vx *= 1 - 3.5 * dt;
        b.vy = (b.vy || 0) * (1 - 3.5 * dt);
        if (b.x < WALL + b.r || b.x > W - WALL - b.r) b.shootT = 0;
        if (b.shootT <= 0) b.squash = Math.max(b.squash, 0.7); // jelly settle as it stalls
      } else {
        b.y -= (b.enemy ? TUNE.TRAP_RISE : TUNE.BUBBLE_RISE) * dt;
        b.x += Math.sin(b.age * 3 + b.seed) * 7 * dt;
      }
      b.x = clamp(b.x, WALL + b.r, W - WALL - b.r);
      if (b.popAt >= 0) continue;

      if (b.enemy) {
        b.trapT -= dt;
        if (b.trapT <= 0) {
          // Ignored too long: the enemy bursts out angry and faster.
          this.bubbles.splice(i, 1);
          const e = this.addEnemy(b.enemy.type, b.x, b.y + 6, true);
          e.active = true;
          this.emit('breakfree', { x: b.x, y: b.y, enemy: e.type });
          continue;
        }
      } else if (b.age >= b.life || b.y > this.sludgeY) {
        this.bubbles.splice(i, 1);
        this.emit('fizz', { x: b.x, y: b.y });
        continue;
      } else {
        // Empty bubbles trap the first free enemy they touch.
        let hit = false;
        for (const e of this.enemies) {
          if (Math.hypot(e.x - b.x, e.y - 6 - b.y) > b.r + TUNE.TRAP_REACH) continue;
          if (e.type === 'turtle' && e.shell > 0 && !b.mega) {
            this.bubbles.splice(i, 1);
            this.emit('clink', { x: b.x, y: b.y });
          } else {
            this.trap(b, e);
          }
          hit = true;
          break;
        }
        if (hit) continue;
      }

      // Player contact.
      const dx = Math.abs(b.x - p.x);
      const autoPlay = this.auto && !this.demo;
      if (b.enemy) {
        const cx = clamp(b.x, p.x - 5, p.x + 5);
        const cy = clamp(b.y, p.y - 12, p.y);
        if (Math.hypot(b.x - cx, b.y - cy) <= b.r + 1) {
          if (p.vy > 0 && p.y <= b.y + 2) {
            this._bounce(p.holdJump, b);
            p.airBubbleBounces = 0;
          }
          this.pop(b);
        }
      } else if (b.shootT <= TUNE.SHOOT_T * 0.5 && p.vy > 0 && p.chili <= 0 && dx < b.r + TUNE.RIDE_REACH && p.y >= b.y - b.r - 4 && p.y <= b.y + 2) {
        // Ride your own gas: land on top of a bubble to bounce higher.
        // In Auto Mode, allow one stepping-stone bubble bounce per platform landing so
        // players still climb platforms instead of infinitely escalatering on their own gas.
        if (autoPlay && p.airBubbleBounces >= TUNE.AUTO_AIR_BOUNCES) {
          this.pop(b);
        } else {
          this._bounce(autoPlay ? false : p.holdJump, b);
          p.airBubbleBounces += 1;
          b.bounces += 1;
          b.shootT = 0;
          b.y += 3;
          b.squash = 1;
          if (autoPlay || b.bounces >= TUNE.BOUNCES_PER_BUBBLE) this.pop(b);
        }
      } else if (b.shootT <= 0 && b.age >= TUNE.POP_AGE) {
        // Bumping a settled empty bubble from the side or below
        // pops it and cascades through any connected group of bubbles.
        const cx = clamp(b.x, p.x - 5, p.x + 5);
        const cy = clamp(b.y, p.y - 12, p.y);
        if (Math.hypot(b.x - cx, b.y - cy) <= b.r + 1) this.pop(b);
      }
    }
  }

  _bounce(boost, b) {
    const p = this.player;
    p.vy = -(boost ? TUNE.BOUNCE_BOOST : TUNE.BOUNCE);
    p.jumping = false;
    p.onGround = false;
    p.squash = 0.35;
    this.emit('bounce', { x: b.x, y: b.y, boost });
  }

  /** Schedule bubble `b` to pop (starting a chain) after `delay` seconds. */
  pop(b, delay = 0) {
    if (b.popAt < 0) b.popAt = this.time + delay;
  }

  _pops() {
    let again = true;
    while (again) {
      again = false;
      for (let i = 0; i < this.bubbles.length; i++) {
        const b = this.bubbles[i];
        if (b.popAt < 0 || b.popAt > this.time + 1e-9) continue;
        this.bubbles.splice(i, 1);
        this._burst(b);
        again = true;
        break;
      }
    }
  }

  _burst(b) {
    if (b.enemy) {
      this.combo += 1;
      this.comboT = TUNE.COMBO_WINDOW;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.pops += 1;
      const mult = comboMult(this.combo);
      const pts = ENEMY[b.enemy.type].score * (b.enemy.angry ? 2 : 1) * mult;
      this.score += pts;
      if (this.combo >= 2) {
        this.player.celebrate = 0.6;
        this.freeze(TUNE.HITSTOP_CHAIN);
      }
      if (this.combo >= 3) {
        const wasHype = this.player.hype > 0;
        this.player.hype = TUNE.HYPE_T;
        if (!wasHype) this.emit('hype', { x: this.player.x, y: this.player.y - 10 });
      }
      this.emit('pop', { x: b.x, y: b.y, enemy: b.enemy.type, combo: this.combo, mult, pts });
      this._drop(b.x, b.y);
    } else {
      this.emit('pop', { x: b.x, y: b.y, enemy: null, combo: this.combo, mult: 1, pts: 0 });
    }
    // Cascade: every nearby bubble pops a beat later; reach scales gently with zone.
    const chainR = TUNE.CHAIN_R + Math.min(this.zone, TUNE.ZONE_SCALE_CAP) * TUNE.ZONE_CHAIN_STEP;
    for (const o of this.bubbles) {
      if (o.popAt < 0 && Math.hypot(o.x - b.x, o.y - b.y) <= chainR) this.pop(o, TUNE.CHAIN_DELAY);
    }
  }

  _drop(x, y) {
    const r = this.rng();
    let kind = 'coin';
    if (r < 0.16) kind = 'beans';
    else if (r < 0.30) kind = 'garlic';
    else if (r < 0.44) kind = this.player.hearts < TUNE.MAX_HEARTS ? 'pizza' : 'coin';
    else if (r < 0.56) kind = 'chili';
    this.pickups.push({ kind, x, y, vx: (this.rng() - 0.5) * 50, vy: -110, t: 0, fixed: false });
  }

  _enemies(dt) {
    const p = this.player;
    const viewBottom = this.camY + this.viewH;
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.active) {
        if (e.y > this.camY - 20) e.active = true;
        else continue;
      }
      if (e.y > this.sludgeY + 8 || e.y > viewBottom + 120) {
        this.enemies.splice(i, 1);
        continue;
      }
      e.t += dt;
      const speed = ENEMY[e.type].speed * (e.angry ? 1.6 : 1);
      if (e.type === 'bat') {
        e.x += e.dir * speed * dt;
        const targetY = p.y - 18;
        e.baseY += clamp(targetY - e.baseY, -1, 1) * (e.angry ? 22 : 12) * dt;
        e.y = e.baseY + Math.sin(e.t * 4) * 6;
        if (e.x < WALL + 8 || e.x > W - WALL - 8) {
          e.x = clamp(e.x, WALL + 8, W - WALL - 8);
          e.dir = -e.dir;
        }
      } else {
        this._walker(e, speed, dt);
      }

      // Touching the pig.
      if (Math.abs(e.x - p.x) < 10 && e.y > p.y - 11 && e.y - 11 < p.y) {
        if (p.chili > 0) {
          this.enemies.splice(i, 1);
          this.score += ENEMY[e.type].score;
          this.pops += 1;
          this.emit('pop', { x: e.x, y: e.y - 6, enemy: e.type, combo: 1, mult: 1, pts: ENEMY[e.type].score });
        } else if (p.inv <= 0) {
          this.hurt(e.x);
        }
      }
    }
  }

  _walker(e, speed, dt) {
    const p = this.player;
    let move = speed;
    let edge = 'turn';
    if (e.type === 'rat') {
      edge = 'maybe';
    } else if (e.type === 'slime') {
      // Slimes only travel while hopping.
      e.hopCd -= dt;
      if (e.onGround) {
        move = 0;
        if (e.hopCd <= 0) {
          e.vy = -150;
          e.onGround = false;
          e.hopCd = e.angry ? 0.7 : 1.2;
        }
      }
      edge = 'fall';
    } else if (e.type === 'turtle') {
      e.shellCd -= dt;
      if (e.shell > 0) {
        e.shell -= dt;
        move = 80 * (e.angry ? 1.3 : 1);
      } else if (e.shellCd <= 0 && e.onGround) {
        e.shell = 1.6;
        e.shellCd = 3.5 + this.rng() * 2;
      }
    } else if (e.type === 'roach') {
      edge = 'fall';
      e.jumpCd -= dt;
      if (e.onGround && e.jumpCd <= 0 && p.y < e.y - 14 && Math.abs(p.x - e.x) < 70) {
        e.vy = -215;
        e.onGround = false;
        e.jumpCd = e.angry ? 0.9 : 1.6;
        e.dir = p.x >= e.x ? 1 : -1;
      }
    }

    let nx = e.x + e.dir * move * dt;
    if (nx < WALL + 6 || nx > W - WALL - 6) {
      nx = clamp(nx, WALL + 6, W - WALL - 6);
      if ((nx <= WALL + 6 && e.dir < 0) || (nx >= W - WALL - 6 && e.dir > 0)) {
        e.dir = -e.dir;
      }
      e.leaping = null;
    } else if (e.onGround && e.plat && move > 0 && e.leaping !== e.plat) {
      const leftEdge = Math.max(WALL + 6, e.plat.x + 2);
      const rightEdge = Math.min(W - WALL - 6, e.plat.x + e.plat.w - 2);
      const hitLeft = e.dir < 0 && nx < leftEdge;
      const hitRight = e.dir > 0 && nx > rightEdge;
      if ((hitLeft || hitRight) && leftEdge <= rightEdge) {
        const leap = edge === 'fall' || (edge === 'maybe' && this.rng() < 0.3);
        if (leap) {
          e.leaping = e.plat;
        } else {
          nx = hitLeft ? leftEdge : rightEdge;
          e.dir = -e.dir;
        }
      }
    }
    e.x = nx;
    e.vy = Math.min(e.vy + TUNE.GRAV * dt, TUNE.MAX_FALL);
    const prevY = e.y;
    e.y += e.vy * dt;
    e.onGround = false;
    e.plat = null;
    if (e.vy >= 0) {
      const pl = this.world.landing(e.x, 3, prevY, e.y);
      if (pl) {
        e.y = pl.y;
        e.vy = 0;
        e.onGround = true;
        e.plat = pl;
      }
    }
    if (!e.onGround || e.plat !== e.leaping) e.leaping = null;
  }

  hurt(fromX) {
    const p = this.player;
    p.inv = TUNE.INV;
    p.vy = -150;
    p.vx = (p.x >= fromX ? 1 : -1) * 90;
    p.onGround = false;
    p.jumping = false;
    p.airBubbleBounces = 0;
    if (!this.demo) p.hearts -= 1;
    this.freeze(TUNE.HITSTOP_HURT);
    this.emit('hurt', { x: p.x, y: p.y - 6, hearts: p.hearts });
    if (p.hearts <= 0) this.gameOver();
  }

  gameOver() {
    if (this.state === 'over') return;
    this.state = 'over';
    this.emit('gameover', { score: this.score, altitude: this.maxM, zone: this.zone });
  }

  _pickups(dt) {
    const p = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.t += dt;
      if (!k.fixed) {
        k.vy = Math.min(k.vy + TUNE.GRAV * dt, TUNE.MAX_FALL);
        k.x = clamp(k.x + k.vx * dt, WALL + 4, W - WALL - 4);
        const prevY = k.y;
        k.y += k.vy * dt;
        if (k.vy >= 0) {
          const pl = this.world.landing(k.x, 2, prevY, k.y);
          if (pl) {
            k.y = pl.y;
            k.vy = 0;
            k.vx = 0;
          }
        }
      }
      if ((!k.fixed && k.t > 9) || k.y > this.sludgeY + 4) {
        this.pickups.splice(i, 1);
        continue;
      }
      if (Math.abs(k.x - p.x) < 10 && k.y > p.y - 16 && k.y - 8 < p.y + 2) {
        this.pickups.splice(i, 1);
        this.collect(k);
      }
    }
  }

  collect(k) {
    const p = this.player;
    let pts = 0;
    if (k.kind === 'coin') pts = k.fixed ? TUNE.COIN_FLOAT : TUNE.COIN;
    else if (k.kind === 'beans') p.beans = TUNE.BEANS_T;
    else if (k.kind === 'pizza') {
      if (p.hearts < TUNE.MAX_HEARTS) p.hearts += 1;
      else pts = TUNE.PIZZA_FULL;
    } else if (k.kind === 'chili') {
      p.chili = TUNE.CHILI_T;
      p.chiliDropCd = 0.08;
      p.inv = Math.max(p.inv, TUNE.CHILI_T + 0.6);
    } else if (k.kind === 'garlic') {
      this.stinkNova();
    }
    this.score += pts;
    p.celebrate = 0.5;
    this.emit('pickup', { kind: k.kind, x: k.x, y: k.y - 4, pts });
  }

  /** Instant swarm-countering shockwave: traps every free enemy within NOVA_R (even shelled turtles). */
  stinkNova() {
    const p = this.player;
    const cx = p.x;
    const cy = p.y - 6;
    const targets = [];
    for (const e of this.enemies) {
      if (Math.hypot(e.x - cx, e.y - 6 - cy) <= TUNE.NOVA_R) targets.push(e);
    }
    for (const e of targets) {
      this._trimBubbles();
      const b = this.addBubble(clamp(e.x, WALL + TUNE.TRAP_R, W - WALL - TUNE.TRAP_R), e.y - 6, 0, true);
      this.trap(b, e);
    }
    if (targets.length > 0) this.freeze(TUNE.HITSTOP_CHAIN);
    this.emit('nova', { x: cx, y: cy, r: TUNE.NOVA_R, trapped: targets.length });
    return targets.length;
  }

  _progress(dt) {
    const p = this.player;
    // Altitude score and zone banners.
    if (p.y < this.bestY) this.bestY = p.y;
    const m = Math.floor(-p.y / PX_PER_M);
    if (m > this.maxM) {
      this.score += (m - this.maxM) * TUNE.M_SCORE;
      this.maxM = m;
      const z = zoneIndexAt(m);
      if (z !== this.zone) {
        this.zone = z;
        this.emit('zone', { index: z, name: ZONES[z].name });
      }
    }

    // Rising sludge: slow creep plus an off-screen leash so it never falls far behind
    // without visibly jumping up on tall portrait screens.
    if (!this.demo) {
      if (!this.sludgeOn && (this.maxM >= 4 || this.time > 6)) this.sludgeOn = true;
      if (this.sludgeOn) {
        this.sludgeY -= (TUNE.SLUDGE_SPEED + this.zone * 1.2) * dt;
        this.sludgeY = Math.min(this.sludgeY, this.bestY + this._sludgeLeash());
      }
      if (p.y > this.sludgeY + 3) {
        // Sludge burns straight through post-hit invulnerability (only the chili jet is
        // immune), otherwise an idle pig could trampoline on it forever.
        if (p.chili <= 0) this.hurt(p.x);
        if (this.state === 'play') {
          p.vy = -330; // sludge burp launches the pig back up
          p.vx = 0;
          p.inv = Math.max(p.inv, 1);
          this.emit('splash', { x: p.x, y: this.sludgeY });
        }
      }
    }

    // Camera: keep the pig centred, easing after it both up and down.
    this.camY += (this._camTarget() - this.camY) * Math.min(1, TUNE.CAM_RATE * dt);
    this._grow();
    this.world.prune(Math.max(this.sludgeY, this.camY + this.viewH) + ROW_H * 3);
  }
}
