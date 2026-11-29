import test from 'node:test';
import assert from 'node:assert/strict';
import {
  W, WALL, ROW_H, PX_PER_M, MAX_ROW_SHIFT, ZONES, ENEMY_INTRO, ENEMY_TYPES,
  World, genRow, zoneIndexAt, zoneBlend, enemyPool, mulberry32,
} from '../js/world.js';

const SEEDS = [1, 42, 1337, 0xdeadbeef, 987654321];

test('mulberry32 is deterministic and stays in [0, 1)', () => {
  const a = mulberry32(7);
  const b = mulberry32(7);
  for (let i = 0; i < 200; i++) {
    const v = a();
    assert.equal(v, b());
    assert.ok(v >= 0 && v < 1);
  }
});

test('rows are a pure function of (seed, index)', () => {
  for (const seed of SEEDS) {
    for (const i of [0, 1, 5, 73, 400]) assert.deepEqual(genRow(seed, i), genRow(seed, i));
  }
  assert.notDeepEqual(genRow(1, 9), genRow(2, 9));
});

test('row 0 is a wall-to-wall floor with nothing hostile on it', () => {
  const row = genRow(5, 0);
  assert.equal(row.y, 0);
  assert.deepEqual(row.platforms, [{ x: WALL, y: 0, w: W - WALL * 2, floor: true, main: true }]);
  assert.equal(row.spawns.length, 0);
});

test('platforms stay inside the shaft, on the tile grid, and never overlap', () => {
  for (const seed of SEEDS) {
    for (let i = 1; i < 600; i++) {
      const row = genRow(seed, i);
      assert.equal(row.y, -i * ROW_H);
      assert.ok(row.platforms.length >= 1 && row.platforms.length <= 2);
      assert.ok(row.platforms[0].main);
      for (const p of row.platforms) {
        assert.ok(p.x >= WALL && p.x + p.w <= W - WALL, `row ${i} platform in bounds`);
        assert.equal(p.x % 8, 0);
        assert.ok(p.w >= 16 && p.w % 8 === 0);
      }
      if (row.platforms.length === 2) {
        const [a, b] = row.platforms;
        assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x, `row ${i} platforms overlap`);
      }
    }
  }
});

test('the main path is always climbable from the row below', () => {
  for (const seed of SEEDS) {
    let prev = genRow(seed, 0).platforms[0];
    for (let i = 1; i < 800; i++) {
      const cur = genRow(seed, i).platforms[0];
      // Horizontal gap between the two ledges' nearest edges (0 when they overlap).
      const gap = Math.max(0, cur.x - (prev.x + prev.w), prev.x - (cur.x + cur.w));
      assert.ok(gap <= MAX_ROW_SHIFT, `seed ${seed} row ${i}: gap ${gap}`);
      prev = cur;
    }
  }
});

test('zones progress in order with smooth blends', () => {
  assert.equal(ZONES.length, 6);
  assert.equal(ZONES[0].start, 0);
  for (let i = 1; i < ZONES.length; i++) assert.ok(ZONES[i].start > ZONES[i - 1].start);
  assert.equal(zoneIndexAt(0), 0);
  assert.equal(zoneIndexAt(ZONES[1].start - 0.1), 0);
  assert.equal(zoneIndexAt(ZONES[1].start), 1);
  assert.equal(zoneIndexAt(1e6), ZONES.length - 1);
  assert.equal(zoneBlend(0).t, 0);
  const mid = zoneBlend(ZONES[1].start - 12);
  assert.deepEqual([mid.a, mid.b], [0, 1]);
  assert.ok(mid.t > 0 && mid.t < 1);
  assert.equal(zoneBlend(1e6).t, 0);
  let lastT = 0;
  for (let m = ZONES[1].start - 30; m < ZONES[1].start; m++) {
    const { t } = zoneBlend(m);
    assert.ok(t >= lastT);
    lastT = t;
  }
});

test('enemy types are introduced progressively with altitude', () => {
  assert.deepEqual(ENEMY_TYPES, ['rat', 'slime', 'bat', 'turtle', 'roach']);
  assert.deepEqual(enemyPool(0), ['rat']);
  assert.deepEqual(enemyPool(ENEMY_INTRO.bat), ['rat', 'slime', 'bat']);
  assert.deepEqual(enemyPool(5000), ENEMY_TYPES);
  const seen = new Set();
  for (const seed of SEEDS) {
    for (let i = 0; i < 700; i++) {
      const row = genRow(seed, i);
      const m = (i * ROW_H) / PX_PER_M;
      if (i < 4) assert.equal(row.spawns.length, 0, 'opening rows are safe');
      for (const s of row.spawns) {
        assert.ok(m >= ENEMY_INTRO[s.type], `${s.type} too early at ${m}m`);
        assert.ok(s.x > WALL && s.x < W - WALL);
        seen.add(s.type);
      }
    }
  }
  assert.equal(seen.size, ENEMY_TYPES.length, 'every enemy type eventually appears');
});

test('World generates lazily, prunes, and finds one-way landings', () => {
  const world = new World(3);
  const made = world.ensure(-ROW_H * 10);
  assert.equal(made.length, 11);
  assert.equal(world.ensure(-ROW_H * 10).length, 0);
  assert.equal(world.ensure(-ROW_H * 12).length, 2);

  // Falling onto the floor lands; rising through it does not register.
  assert.equal(world.landing(W / 2, 4, -3, 2).floor, true);
  assert.equal(world.landing(W / 2, 4, 3, 6), null);
  // Missing a ledge horizontally means no landing on that row.
  const ledge = world.rows[3].platforms[0];
  assert.equal(world.landing(ledge.x + ledge.w / 2, 3, ledge.y - 2, ledge.y + 1), ledge);

  world.prune(-ROW_H * 5);
  assert.equal(world.rows[0].i, 5);
});

test('swarm-countering world power-ups spawn from Zone 1 onward inside the shaft', () => {
  const seen = new Set();
  for (const seed of SEEDS) {
    for (let i = 0; i < 400; i++) {
      const row = genRow(seed, i);
      const m = (i * ROW_H) / PX_PER_M;
      if (zoneIndexAt(m) === 0) assert.equal(row.powerups.length, 0, 'no world power-ups in Zone 0');
      for (const pu of row.powerups) {
        assert.ok(['beans', 'garlic', 'chili'].includes(pu.kind));
        assert.ok(pu.x > WALL && pu.x < W - WALL);
        seen.add(pu.kind);
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['beans', 'chili', 'garlic']);
});
