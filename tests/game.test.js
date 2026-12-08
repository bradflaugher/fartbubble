import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, TUNE, ENEMY, DT, comboMult } from '../js/game.js';
import { W, PX_PER_M, ZONES } from '../js/world.js';

/** A quiet arena: no generated enemies or pickups. */
function arena(opts = {}) {
  const g = new Game({ seed: 11, ...opts });
  g.enemies.length = 0;
  g.pickups.length = 0;
  return g;
}
const run = (g, ticks, input = {}) => {
  const events = [];
  for (let i = 0; i < ticks; i++) {
    g.step(input);
    events.push(...g.drain());
  }
  return events;
};
const of = (events, t) => events.filter((e) => e.t === t);
/** Skip any pending impact freeze so single-tick assertions stay exact. */
const thaw = (g) => {
  g.hitstop = 0;
};
function trapped(g, x, y, type = 'rat') {
  const b = g.addBubble(x, y);
  g.trap(b, g.addEnemy(type, x, y));
  return b;
}

test('a new game starts on the floor with full hearts', () => {
  const g = new Game({ seed: 1 });
  assert.equal(g.state, 'play');
  assert.equal(g.player.hearts, TUNE.HEARTS);
  assert.equal(g.score, 0);
  run(g, 30);
  assert.equal(g.player.y, 0);
  assert.equal(g.player.onGround, true);
});

test('jumping: buffered presses, coyote time and variable height', () => {
  const g = arena();
  run(g, 5);
  const ev = run(g, 1, { jump: true });
  assert.equal(of(ev, 'jump').length, 1);
  assert.ok(g.player.vy < 0);

  // Holding rises higher than tapping.
  const peak = (hold) => {
    const a = arena();
    run(a, 5);
    let top = 0;
    for (let i = 0; i < 80; i++) {
      a.step({ jump: i < hold });
      top = Math.min(top, a.player.y);
    }
    return -top;
  };
  assert.ok(peak(60) > peak(3) + 8);
  assert.ok(peak(60) > 26, 'a full jump clears one platform row');

  // Coyote time: walk off a ledge, then jump a few frames late.
  const c = arena();
  c.player.y = -200;
  c.player.onGround = false;
  c.player.coyote = TUNE.COYOTE;
  c.player.vy = 0;
  run(c, 3);
  assert.equal(of(run(c, 1, { jump: true }), 'jump').length, 1);
});

test('a fart bubble shoots forward, then floats upward', () => {
  const g = arena();
  run(g, 2);
  const ev = run(g, 1, { fart: true });
  assert.equal(of(ev, 'fart').length, 1);
  assert.equal(g.bubbles.length, 1);
  const b = g.bubbles[0];
  const x0 = b.x;
  const y0 = b.y;
  run(g, Math.ceil(TUNE.SHOOT_T / DT) + 2);
  assert.ok(b.x > x0 + 20, 'travelled forward');
  const y1 = b.y;
  run(g, 30);
  assert.ok(b.y < y1 && y1 <= y0, 'now rising');
  // Holding fart shoots only once (no turbo auto-fire).
  const held = arena();
  assert.equal(of(run(held, 60, { fart: true }), 'fart').length, 1, 'holding fart fires one bubble');
  // Releasing and pressing again fires a second bubble once cooldown elapses.
  run(held, 1, { fart: false });
  assert.equal(of(run(held, 1, { fart: true }), 'fart').length, 1, 'a fresh press fires again');
  // Repeated rapid taps still respect the cooldown.
  const tapped = arena();
  let tapFarts = 0;
  for (let i = 0; i < 60; i++) {
    tapFarts += of(run(tapped, 1, { fart: i % 2 === 0 }), 'fart').length;
  }
  assert.ok(tapFarts >= 3 && tapFarts <= Math.ceil(1 / TUNE.FART_CD) + 1);
});

test('a fart bubble traps an enemy, which floats up wiggling inside', () => {
  const g = arena();
  const rat = g.addEnemy('rat', g.player.x + 34, 0);
  rat.dir = -1;
  const ev = run(g, 40, { fart: true });
  assert.equal(of(ev, 'trap').length, 1);
  assert.equal(g.enemies.length, 0);
  const b = g.bubbles.find((x) => x.enemy);
  assert.equal(b.enemy.type, 'rat');
  assert.equal(b.r, TUNE.TRAP_R);
  const y = b.y;
  g.player.x = 140; // step away so we do not pop it
  g.bubbles = [b];
  run(g, 60);
  assert.ok(b.y < y, 'trapped bubble drifts upward');
});

test('an ignored trapped enemy breaks free angry and faster', () => {
  const g = arena();
  g.player.x = 140;
  trapped(g, 30, -80, 'rat');
  const ev = run(g, Math.ceil(ENEMY.rat.trap / DT) + 5);
  assert.equal(of(ev, 'breakfree').length, 1);
  assert.equal(g.bubbles.length, 0);
  assert.equal(g.enemies.length, 1);
  assert.equal(g.enemies[0].angry, true);

  // Angry rats cover more ground than calm ones.
  const dist = (angry) => {
    const a = arena();
    a.player.x = 20;
    const e = a.addEnemy('rat', 80, 0, angry);
    e.dir = 1;
    run(a, 30);
    return Math.abs(e.x - 80);
  };
  assert.ok(dist(true) > dist(false) * 1.3);
});

test('a shelled turtle deflects bubbles', () => {
  const g = arena();
  g.player.x = 20;
  const t = g.addEnemy('turtle', 80, 0);
  t.active = true;
  t.shell = 5;
  g.addBubble(80, -6);
  const ev = run(g, 2);
  assert.equal(of(ev, 'clink').length, 1);
  assert.equal(g.enemies.length, 1);
  assert.equal(g.bubbles.length, 0);
});

test('comboMult gives 1x, 2x, 3x then 5x', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map(comboMult), [1, 2, 3, 5, 5, 5]);
});

test('popping a trapped bubble chain-pops neighbours with rising multipliers', () => {
  const g = arena();
  g.player.x = 140;
  const first = trapped(g, 30, -100);
  trapped(g, 30 + 22, -100);
  trapped(g, 30 + 44, -100);
  const far = trapped(g, 30, -100 - TUNE.CHAIN_R * 3); // out of range
  g.pop(first);
  const ev = run(g, 30);
  const pops = of(ev, 'pop');
  assert.deepEqual(pops.map((e) => e.mult), [1, 2, 3]);
  assert.deepEqual(pops.map((e) => e.pts), [100, 200, 300]);
  assert.equal(g.score, 600);
  assert.equal(g.bestCombo, 3);
  assert.deepEqual(g.bubbles, [far]);
  assert.equal(g.pickups.length, 3, 'each popped enemy drops a pickup');
  for (const k of g.pickups) assert.ok(['coin', 'beans', 'garlic', 'pizza', 'chili'].includes(k.kind));
  // The cascade is staggered, not instantaneous.
  assert.equal(of(run(arenaWithChain(), 1), 'pop').length, 1);

  // The combo expires after the window.
  run(g, Math.ceil(TUNE.COMBO_WINDOW / DT) + 2);
  assert.equal(g.combo, 0);
});

function arenaWithChain() {
  const g = arena();
  g.player.x = 140;
  const first = trapped(g, 30, -100);
  trapped(g, 52, -100);
  g.pop(first);
  return g;
}

test('a long cascade reaches the 5x multiplier through empty bubbles too', () => {
  const g = arena();
  g.player.x = 140;
  const first = trapped(g, 20, -120, 'slime');
  g.addBubble(42, -120); // an empty bubble carries the chain onward
  trapped(g, 64, -120, 'slime');
  trapped(g, 86, -120, 'slime');
  trapped(g, 108, -120, 'slime');
  g.pop(first);
  const pops = of(run(g, 60), 'pop').filter((e) => e.enemy);
  assert.deepEqual(pops.map((e) => e.mult), [1, 2, 3, 5]);
  assert.equal(g.score, 150 * (1 + 2 + 3 + 5));
  assert.equal(g.bubbles.length, 0);
});

test('stomping a trapped bubble pops it and bounces the pig', () => {
  const g = arena();
  const b = trapped(g, g.player.x, -60, 'bat');
  Object.assign(g.player, { y: b.y - b.r - 1, vy: 120, onGround: false });
  const ev = run(g, 3);
  assert.equal(of(ev, 'pop').length, 1);
  assert.equal(of(ev, 'bounce').length, 1);
  assert.ok(g.player.vy < 0);
  assert.equal(of(ev, 'pop')[0].pts, ENEMY.bat.score);
});

test('the pig can ride its own bubbles, with a boost while holding jump', () => {
  const drop = (input) => {
    const g = arena();
    const b = g.addBubble(g.player.x, -50);
    Object.assign(g.player, { y: b.y - b.r - 2, vy: 100, onGround: false });
    g.prevJump = true; // already holding: no fresh jump press
    const ev = run(g, 4, input);
    return { g, b, ev };
  };
  const plain = drop({});
  assert.equal(of(plain.ev, 'bounce').length, 1);
  assert.ok(plain.g.player.vy < -TUNE.BOUNCE * 0.8);
  assert.equal(plain.g.bubbles.length, 1, 'bubble survives the first bounce');
  const boosted = drop({ jump: true });
  assert.equal(of(boosted.ev, 'bounce')[0].boost, true);
  assert.ok(boosted.g.player.vy < plain.g.player.vy);
});

test('auto-fart beat mode puffs on the beat pattern', async () => {
  const { FART_PATTERN } = await import('../js/beat.js');
  const g = arena({ auto: true });
  const ticks = Math.round((g.beat.stepDur * (FART_PATTERN.length - 0.5)) / DT);
  const stamps = [];
  let farts = 0;
  for (let i = 0; i < ticks; i++) {
    g.step({});
    for (const e of g.drain()) {
      if (e.t === 'beat') stamps.push({ time: g.time, step: e.step, puff: e.puff });
      if (e.t === 'fart') {
        farts += 1;
        assert.equal(e.beat, true);
      }
    }
  }
  assert.deepEqual(stamps.map((s) => s.step), FART_PATTERN.map((_, i) => i));
  assert.deepEqual(stamps.map((s) => (s.puff ? 1 : 0)), FART_PATTERN);
  assert.equal(farts, FART_PATTERN.reduce((a, b) => a + b, 0));
  for (let i = 1; i < stamps.length; i++) {
    const gap = stamps[i].time - stamps[i - 1].time;
    assert.ok(Math.abs(gap - g.beat.stepDur) <= DT + 1e-9, `step ${i} gap ${gap}`);
  }
  assert.ok(g.bubbles.length <= TUNE.MAX_BUBBLES);

  // Off by default, and togglable mid-run (auto mode both farts on the beat and auto-jumps).
  const off = arena();
  assert.equal(of(run(off, 120), 'beat').length, 0);
  assert.equal(of(run(off, 20), 'jump').length, 0);
  off.toggleAuto();
  const firstTick = run(off, 1);
  assert.equal(of(firstTick, 'beat').length, 1);
  assert.equal(of(firstTick, 'jump').length, 1, 'auto mode jumps automatically when grounded');
  assert.ok(off.player.vy < 0 && off.player.holdJump, 'auto jump gives full arc & bubble bounce boost');
  off.toggleAuto(false);
  assert.equal(of(run(off, 120), 'beat').length, 0);

  // Holding down on a one-way ledge in auto mode drops through instead of jumping.
  const drop = arena();
  const plat = { x: 40, y: -60, w: 60, floor: false };
  drop.world.rows.push({ index: 2, y: plat.y, platforms: [plat], enemies: [] });
  drop.toggleAuto(true);
  Object.assign(drop.player, { x: 70, y: plat.y, vy: 0, onGround: true, plat });
  const dropEv = run(drop, 1, { down: true });
  assert.equal(of(dropEv, 'jump').length, 0, 'holding down drops instead of auto-jumping');
  assert.ok(drop.player.dropT > 0, 'sets dropT to pass through ledge');
});

test('climbing scores altitude and announces new zones', () => {
  const g = arena();
  g.player.y = -10 * PX_PER_M - 4;
  run(g, 1);
  assert.equal(g.altitude, 10);
  assert.equal(g.score, 10 * TUNE.M_SCORE);
  // Dropping back down never loses score or altitude.
  g.player.y = -5 * PX_PER_M;
  run(g, 1);
  assert.equal(g.altitude, 10);
  assert.equal(g.score, 10 * TUNE.M_SCORE);

  g.player.y = -ZONES[1].start * PX_PER_M - 4;
  g.player.vy = 0;
  const z = of(run(g, 1), 'zone');
  assert.deepEqual(z.map((e) => [e.index, e.name]), [[1, ZONES[1].name]]);
  assert.equal(g.zoneName, 'SLIME WORKS');
});

test('pickups: coin, pizza, beans and chili', () => {
  const g = arena();
  const give = (kind) => {
    g.pickups.push({ kind, x: g.player.x, y: g.player.y, vx: 0, vy: 0, t: 0, fixed: false });
    return of(run(g, 1), 'pickup');
  };
  assert.equal(give('coin')[0].pts, TUNE.COIN);
  assert.equal(g.score, TUNE.COIN);

  g.player.hearts = 2;
  give('pizza');
  assert.equal(g.player.hearts, 3);
  g.player.hearts = TUNE.MAX_HEARTS;
  assert.equal(give('pizza')[0].pts, TUNE.PIZZA_FULL);
  assert.equal(g.player.hearts, TUNE.MAX_HEARTS);

  give('beans');
  assert.ok(g.player.beans > 0);
  // Holding still fires only one mega-fart; rapid tapping uses the shorter beans cooldown.
  assert.equal(of(run(g, 20, { fart: true }), 'fart').length, 1, 'beans do not turn hold into turbo');
  run(g, 1, { fart: false });
  const rapid = [];
  for (let i = 0; i < 60; i++) {
    rapid.push(...of(run(g, 1, { fart: i % 2 === 0 }), 'fart'));
  }
  assert.ok(rapid.length > 5 && rapid.every((e) => e.mega), 'beans mean rapid mega-farts when tapping');

  const y = g.player.y;
  give('chili');
  run(g, 30);
  assert.ok(g.player.y < y - 60, 'chili fart-jet rockets upward');
  assert.ok(g.player.inv > 0);
});

test('enemies hurt, hearts run out, and the game ends with a final score', () => {
  const g = arena();
  g.score = 1234;
  const hit = () => {
    g.player.inv = 0;
    g.enemies.length = 0;
    const e = g.addEnemy('rat', g.player.x, g.player.y);
    e.active = true;
    thaw(g);
    return run(g, 1);
  };
  let ev = hit();
  assert.equal(of(ev, 'hurt').length, 1);
  assert.equal(g.player.hearts, TUNE.HEARTS - 1);
  assert.ok(g.player.inv > 0);
  // Invulnerability frames: an immediate second touch does nothing.
  g.addEnemy('rat', g.player.x, g.player.y).active = true;
  thaw(g);
  run(g, 1);
  assert.equal(g.player.hearts, TUNE.HEARTS - 1);

  hit();
  ev = hit();
  assert.equal(g.player.hearts, 0);
  assert.equal(g.state, 'over');
  assert.deepEqual(of(ev, 'gameover'), [{ t: 'gameover', score: 1234, altitude: 0, zone: 0 }]);

  // A finished game is frozen.
  const snap = JSON.stringify([g.player, g.score]);
  assert.equal(run(g, 60, { x: 1, jump: true, fart: true }).length, 0);
  assert.equal(JSON.stringify([g.player, g.score]), snap);
});

test('rising sludge applies pressure, burps the pig upward, and can end the run', () => {
  const g = arena();
  const y0 = g.sludgeY;
  run(g, 60);
  assert.equal(g.sludgeY, y0, 'sludge waits while the player gets their bearings');
  g.player.y = -40 * PX_PER_M;
  run(g, 1);
  assert.ok(g.altitude >= 39 && g.sludgeY <= -g.altitude * PX_PER_M + TUNE.SLUDGE_LEASH, 'sludge is leashed to the best altitude');
  const y1 = g.sludgeY;
  run(g, 30);
  assert.ok(g.sludgeY < y1, 'and keeps creeping up');

  Object.assign(g.player, { y: g.sludgeY + 6, vy: 0, inv: 0 });
  const ev = run(g, 1);
  assert.equal(of(ev, 'splash').length, 1);
  assert.equal(g.player.hearts, TUNE.HEARTS - 1);
  assert.ok(g.player.vy < -200);

  // Invulnerability frames do not protect against sludge, so idling is fatal.
  Object.assign(g.player, { y: g.sludgeY + 6, vy: 0, inv: 1 });
  thaw(g);
  run(g, 1);
  assert.equal(g.player.hearts, TUNE.HEARTS - 2);

  Object.assign(g.player, { y: g.sludgeY + 6, vy: 0 });
  thaw(g);
  run(g, 1);
  assert.equal(g.state, 'over');

  // An idle pig is eventually sludged.
  const idle = arena();
  run(idle, 60 * 60);
  assert.equal(idle.state, 'over');
});

test('portrait mobile sludge leash stays smoothly off-screen while climbing fast', () => {
  const g = arena({ viewH: 362, focus: 0.47 });
  // Simulate a steady fast climb (2.5 px/tick) well ahead of the sludge's base creep speed.
  let maxJump = 0;
  for (let step = 0; step < 120; step++) {
    g.enemies.length = 0;
    g.pickups.length = 0;
    const prev = g.sludgeY;
    g.player.vy = -150;
    g.camY = g._camTarget();
    run(g, 1);
    const delta = prev - g.sludgeY;
    if (g.sludgeOn) maxJump = Math.max(maxJump, delta);
    const viewBottom = g.camY + g.viewH;
    if (g.altitude >= 12) {
      assert.ok(g.sludgeY > viewBottom, `sludge (${g.sludgeY.toFixed(1)}) stays below portrait viewport (${viewBottom.toFixed(1)}) while climbing fast`);
    }
  }
  assert.ok(maxJump < 4, `sludge rises smoothly without 16px jumps (max step ${maxJump.toFixed(2)}px)`);
});

test('the title-screen demo never dies or floods', () => {
  const g = new Game({ seed: 4, demo: true, auto: true });
  for (let i = 0; i < 5; i++) g.hurt(0);
  assert.equal(g.player.hearts, TUNE.HEARTS);
  run(g, 600, { x: 1 });
  assert.equal(g.state, 'play');
  assert.equal(g.sludgeY, TUNE.SLUDGE_START);
});

test('long random play stays sane (fuzz)', () => {
  for (const seed of [1, 2, 3]) {
    const g = new Game({ seed, auto: seed === 2 });
    let r = seed * 7919;
    const rnd = () => ((r = (r * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    let input = {};
    for (let i = 0; i < 6000 && g.state === 'play'; i++) {
      if (i % 12 === 0) input = { x: Math.round(rnd() * 2 - 1), jump: rnd() < 0.6, fart: rnd() < 0.5, down: rnd() < 0.1 };
      g.step(input);
      g.drain();
      const p = g.player;
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
      assert.ok(p.x >= 0 && p.x <= W);
      assert.ok(g.bubbles.length <= TUNE.MAX_BUBBLES + 1);
      assert.ok(g.world.rows.length < 80, 'old rows are pruned');
    }
    assert.ok(g.score >= 0 && Number.isInteger(g.score));
  }
});

test('big chain pops and hits freeze the action for a few frames (hitstop)', () => {
  const g = arenaWithChain();
  run(g, 1); // first pop: combo 1, no freeze
  assert.equal(g.hitstop, 0);
  let pops = [];
  for (let i = 0; i < 20 && !pops.length; i++) pops = of(run(g, 1), 'pop');
  assert.deepEqual(pops.map((e) => e.mult), [2]);
  assert.equal(g.hitstop, TUNE.HITSTOP_CHAIN, 'the 2x pop lands with a freeze');
  assert.ok(TUNE.HITSTOP_CHAIN * DT >= 0.02 && TUNE.HITSTOP_CHAIN * DT <= 0.035, '20-35 ms');

  // While frozen nothing moves, and a jump pressed mid-freeze still registers afterwards.
  const h = arena();
  run(h, 5);
  h.freeze(2);
  const y = h.player.y;
  assert.equal(run(h, 2, { jump: true }).length, 0);
  assert.equal(h.player.y, y);
  assert.equal(h.hitstop, 0);
  assert.equal(of(run(h, 1, { jump: true }), 'jump').length, 1);

  // Even a quick jump/fart tap that ends entirely inside the freeze is buffered.
  const q = arena();
  run(q, 5);
  q.freeze(2);
  assert.equal(run(q, 1, { jump: true, fart: true }).length, 0);
  assert.equal(run(q, 1, {}).length, 0);
  assert.equal(q.hitstop, 0);
  const resumed = run(q, 1, {});
  assert.equal(of(resumed, 'jump').length, 1);
  assert.equal(of(resumed, 'fart').length, 1);

  // Getting hurt lands with a slightly longer freeze.
  const k = arena();
  k.hurt(0);
  assert.equal(k.hitstop, TUNE.HITSTOP_HURT);
});

test('the camera keeps the pig centred, following both up and down', () => {
  const g = arena({ viewH: 300 });
  const mid = () => g.player.y - TUNE.PIG_MID - g.camY; // pig's distance from the top of the view
  assert.equal(mid(), 150, 'starts dead centre');
  let worst = 0;
  const track = (ticks, input) => {
    for (let i = 0; i < ticks; i++) {
      g.step(typeof input === 'function' ? input(i) : input);
      g.drain();
      worst = Math.max(worst, Math.abs(mid() - 150));
    }
  };
  track(240, (i) => ({ jump: i % 50 < 30, x: i % 100 < 50 ? 1 : -1 }));
  // A long fall, then a chili rocket: the view follows in both directions.
  Object.assign(g.player, { y: -400, vy: 0, onGround: false });
  g.camY = g._camTarget();
  track(120, {});
  g.player.chili = TUNE.CHILI_T;
  track(120, {});
  assert.ok(worst < 300 * 0.16, `pig stays near the middle of the view (drifted ${worst.toFixed(1)}px)`);
  run(g, 90);
  assert.ok(Math.abs(mid() - 150) < 3, 'and settles back to centre');

  // Portrait phones hold the pig a touch above centre, clear of the thumbs.
  const p = arena({ viewH: 360, focus: 0.47 });
  run(p, 60);
  assert.ok(Math.abs(p.player.y - TUNE.PIG_MID - p.camY - 360 * 0.47) < 1);
});

test('farting feels snappy: buffered taps and momentum-carrying shots', () => {
  // A tap during the cooldown fires as soon as the cooldown ends.
  const g = arena();
  run(g, 2);
  run(g, 1, { fart: true });
  const wait = Math.ceil((TUNE.FART_CD - TUNE.FART_BUFFER) / DT) + 2;
  run(g, wait);
  assert.equal(of(run(g, 1, { fart: true }), 'fart').length, 0, 'still cooling down');
  assert.equal(of(run(g, Math.ceil(TUNE.FART_BUFFER / DT)), 'fart').length, 1, 'buffered tap fires');

  // Running shots travel further than standing shots.
  const reach = (x) => {
    const a = arena();
    a.player.x = 40;
    run(a, 30, { x });
    const x0 = a.player.x;
    run(a, 1, { x, fart: true });
    const b = a.bubbles[0];
    run(a, Math.ceil(TUNE.SHOOT_T / DT), { x });
    return b.x - x0;
  };
  assert.ok(reach(1) > reach(0) + 4);

  // Fresh bubbles wobble like jelly, and settle again once they stall.
  const j = arena();
  run(j, 2);
  run(j, 1, { fart: true });
  assert.ok(j.bubbles[0].squash > 0.5);
});

test('bubble riding is generous: near-misses and just-shot bubbles still bounce', () => {
  const g = arena();
  const b = g.addBubble(g.player.x + TUNE.BUBBLE_R + TUNE.RIDE_REACH - 1, -50);
  Object.assign(g.player, { y: b.y - b.r - 2, vy: 100, onGround: false });
  g.prevJump = true;
  assert.equal(of(run(g, 4), 'bounce').length, 1, 'clipping the edge of a bubble counts');

  // Trapping reaches a little beyond the bubble's rim.
  const t = arena();
  const tb = t.addBubble(60, -40);
  const e = t.addEnemy('rat', 60 + tb.r + TUNE.TRAP_REACH - 1, -34);
  e.active = true;
  e.dir = 1;
  assert.equal(of(run(t, 1), 'trap').length, 1);
});

test('walking enemies do not jitter or get stuck at platform edges', () => {
  // Place a turtle on the outer landing overhang (outside plat.x + plat.w - 2,
  // still caught by landing() margin) and verify it turns once and patrols cleanly.
  const g = arena();
  const plat = { x: 40, y: -60, w: 48, floor: false };
  g.world.rows.push({ index: 2, y: plat.y, platforms: [plat], enemies: [] });

  const turtle = g.addEnemy('turtle', plat.x + plat.w + 1, plat.y);
  turtle.active = true;
  turtle.onGround = true;
  turtle.plat = plat;
  turtle.dir = 1;
  turtle.shellCd = 99;

  let flips = 0;
  let lastDir = turtle.dir;
  for (let i = 0; i < 60; i++) {
    g.step({});
    g.drain();
    if (turtle.dir !== lastDir) {
      flips += 1;
      lastDir = turtle.dir;
    }
  }
  assert.ok(flips <= 2, `turtle should patrol cleanly without rapid edge jitter (got ${flips} flips)`);
  assert.ok(turtle.x >= plat.x + 2 && turtle.x <= plat.x + plat.w - 2, 'turtle stays cleanly on platform');

  // A rat that decides to leap off an edge commits cleanly instead of dithering.
  const rGame = arena();
  const rPlat = { x: 40, y: -60, w: 48, floor: false };
  rGame.world.rows.push({ index: 2, y: rPlat.y, platforms: [rPlat], enemies: [] });
  rGame.rng = () => 0.1; // always < 0.3 -> leap
  const rat = rGame.addEnemy('rat', rPlat.x + rPlat.w - 2.5, rPlat.y);
  rat.active = true;
  rat.onGround = true;
  rat.plat = rPlat;
  rat.dir = 1;

  let ratFlips = 0;
  let ratDir = rat.dir;
  for (let i = 0; i < 20; i++) {
    rGame.step({});
    rGame.drain();
    if (rat.dir !== ratDir) {
      ratFlips += 1;
      ratDir = rat.dir;
    }
  }
  assert.equal(ratFlips, 0, 'leaping rat walks straight off without reversing');
  assert.equal(rat.onGround, false, 'leaping rat drops off the ledge');
});

test('Baked Beans fire twin-spread bubbles, boost speed, and pierce turtle shells', () => {
  const g = arena();
  g.collect({ kind: 'beans', x: g.player.x, y: 0 });
  const ev = run(g, 1, { fart: true });
  assert.equal(of(ev, 'fart').length, 1);
  assert.equal(g.bubbles.length, 2, 'twin-spread spawns 2 mega bubbles');
  assert.ok(g.bubbles.every((b) => b.mega));
  assert.ok(g.bubbles.some((b) => b.vy < 0), 'upper spread bubble angles upward');

  // Speed boost while beans are active.
  const plain = arena();
  run(plain, 20, { x: 1 });
  const boosted = arena();
  boosted.collect({ kind: 'beans', x: boosted.player.x, y: 0 });
  run(boosted, 20, { x: 1 });
  assert.ok(boosted.player.x > plain.player.x + 2, 'beans increase horizontal move speed');

  // Mega bean bubbles pierce spinning turtle shells instead of clinking off.
  const tGame = arena();
  tGame.player.x = 20;
  const turtle = tGame.addEnemy('turtle', 80, 0);
  turtle.active = true;
  turtle.shell = 5;
  tGame.addBubble(80, -6, 0, true);
  const tev = run(tGame, 2);
  assert.equal(of(tev, 'clink').length, 0);
  assert.equal(of(tev, 'trap').length, 1);
  assert.equal(tGame.enemies.length, 0);
});

test('Garlic triggers a Stink Nova that bubbles nearby enemies including shelled turtles', () => {
  const g = arena();
  g.player.x = 80;
  g.player.y = 0;
  const rat = g.addEnemy('rat', 100, 0);
  const turtle = g.addEnemy('turtle', 60, 0);
  turtle.shell = 4;
  const far = g.addEnemy('bat', 80, -TUNE.NOVA_R - 30);
  g.collect({ kind: 'garlic', x: 80, y: 0 });
  const ev = g.drain();
  const nova = of(ev, 'nova');
  assert.equal(nova.length, 1);
  assert.equal(nova[0].trapped, 2);
  assert.equal(g.enemies.length, 1);
  assert.equal(g.enemies[0], far, 'out-of-range enemy stays free');
  assert.equal(g.bubbles.filter((b) => b.enemy).length, 2);
  assert.ok(rat && turtle);
});

test('Chili Jet trails rising fart bubbles while rocketing upward', () => {
  const g = arena();
  g.collect({ kind: 'chili', x: g.player.x, y: 0 });
  run(g, 30);
  assert.ok(g.bubbles.length >= 1, 'chili jet leaves rising bubbles behind');
});

test('3x+ combo triggers a temporary Hype speed boost and zone rank scales agility & chain reach', () => {
  const g = arena();
  g.player.x = 140;
  const first = trapped(g, 30, -100);
  trapped(g, 52, -100);
  trapped(g, 74, -100);
  g.pop(first);
  const ev = run(g, 30);
  assert.equal(of(ev, 'hype').length, 1, '3x combo emits hype speed boost');
  assert.ok(g.player.hype > 0);

  // Higher zone grants faster movement speed.
  const z0 = arena();
  z0.zone = 0;
  run(z0, 20, { x: 1 });
  const z4 = arena();
  z4.zone = 4;
  run(z4, 20, { x: 1 });
  assert.ok(z4.player.x > z0.player.x + 2, 'higher zone scales pig agility');

  // Higher zone extends chain-pop reach beyond base CHAIN_R.
  const c0 = arena();
  c0.zone = 0;
  c0.player.x = 140;
  const a0 = trapped(c0, 30, -100);
  trapped(c0, 30 + TUNE.CHAIN_R + 5, -100);
  c0.pop(a0);
  run(c0, 20);
  assert.equal(c0.bubbles.length, 1, 'out of base CHAIN_R in zone 0');

  const c4 = arena();
  c4.zone = 4;
  c4.player.x = 140;
  const a4 = trapped(c4, 30, -100);
  trapped(c4, 30 + TUNE.CHAIN_R + 5, -100);
  c4.pop(a4);
  run(c4, 20);
  assert.equal(c4.bubbles.length, 0, 'zone 4 chain reach connects the wider gap');
});

test('auto mode caps empty-bubble bounces to one per platform landing', () => {
  const g = arena({ auto: true });
  const b1 = g.addBubble(g.player.x, -50);
  Object.assign(g.player, { y: b1.y - b1.r - 2, vy: 100, onGround: false });
  const ev1 = run(g, 3);
  assert.equal(of(ev1, 'bounce').length, 1, 'first empty-bubble bounce works as a stepping stone');
  assert.equal(of(ev1, 'bounce')[0].boost, false, 'auto mode uses normal bounce height on empty bubbles');
  assert.equal(g.player.airBubbleBounces, 1);

  // A second empty bubble without landing on a platform pops instead of bouncing.
  const b2 = g.addBubble(g.player.x, -80);
  Object.assign(g.player, { y: b2.y - b2.r - 2, vy: 100, onGround: false });
  const ev2 = run(g, 3);
  assert.equal(of(ev2, 'bounce').length, 0, 'second mid-air empty bubble does not bounce in auto mode');
  assert.equal(of(ev2, 'pop').length, 1, 'second mid-air empty bubble pops instead');

  // Stomping a trapped enemy resets the limit and still bounces.
  const enemyBubble = trapped(g, g.player.x, -110, 'rat');
  Object.assign(g.player, { y: enemyBubble.y - enemyBubble.r - 2, vy: 100, onGround: false });
  const ev3 = run(g, 3);
  assert.equal(of(ev3, 'bounce').length, 1, 'stomping a trapped enemy still bounces');
  assert.equal(g.player.airBubbleBounces, 0, 'stomping a trapped enemy resets empty-bubble bounce count');
});

test('bumping a settled empty bubble pops the entire connected group', () => {
  const g = arena();
  // Chain: settled empty bubble -> empty bridge -> two trapped rats.
  const lead = g.addBubble(g.player.x, -30);
  lead.age = TUNE.POP_AGE + 0.1;
  const bridge = g.addBubble(g.player.x + 22, -30);
  bridge.age = TUNE.POP_AGE + 0.1;
  trapped(g, g.player.x + 44, -30, 'rat');
  trapped(g, g.player.x + 66, -30, 'rat');

  // Jump up into the empty lead bubble from below.
  Object.assign(g.player, { y: -22, vy: -80, onGround: false });
  const ev = run(g, 40);
  const enemyPops = of(ev, 'pop').filter((e) => e.enemy);
  assert.equal(enemyPops.length, 2, 'touching the empty bubble cascades to all connected enemies');
  assert.deepEqual(enemyPops.map((e) => e.mult), [1, 2]);
  assert.equal(g.bubbles.length, 0);

  // Freshly-shot bubbles do not immediately pop on the pig.
  const fresh = arena();
  run(fresh, 2, { fart: true, x: 1 });
  assert.equal(fresh.bubbles.length, 1, 'freshly-shot bubble stays intact while moving forward');
});
