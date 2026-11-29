// FART BUBBLE — deterministic endless sewer generation. Pure logic (no DOM).
// World space: x right, y DOWN. The floor is y = 0 and the climb goes to negative y.

export const W = 160; // logical screen / shaft width in pixels
export const WALL = 8; // side brick wall thickness
export const ROW_H = 26; // vertical distance between platform rows
export const PX_PER_M = 16; // pixels per "metre" of altitude
export const MAX_ROW_SHIFT = 44; // max horizontal drift of the main path per row

export const ZONES = [
  { name: 'DRAINPIPE SHALLOWS', start: 0, bg: '#1c2a3a', line: '#141e2b', wall: '#4a5a6e', wallDark: '#2c3848', plat: '#8a96a8', platHi: '#c8d4e0', accent: '#58a8f0', mote: 'drip' },
  { name: 'SLIME WORKS', start: 80, bg: '#16301f', line: '#0f2217', wall: '#3e6a44', wallDark: '#24452c', plat: '#7aa85a', platHi: '#c0e890', accent: '#7be05b', mote: 'spore' },
  { name: 'STEAM TUNNELS', start: 200, bg: '#33261f', line: '#241a15', wall: '#7a5a44', wallDark: '#4e382a', plat: '#b89070', platHi: '#f0d0a8', accent: '#f0e0d0', mote: 'steam' },
  { name: 'TOXIC REACTOR', start: 350, bg: '#2a1838', line: '#1c0f28', wall: '#6a3c94', wallDark: '#42245e', plat: '#b0d030', platHi: '#f0ff80', accent: '#d0ff40', mote: 'spore' },
  { name: 'ROYAL CISTERN', start: 550, bg: '#14243c', line: '#0c182a', wall: '#40589c', wallDark: '#283866', plat: '#d8b048', platHi: '#fff0a0', accent: '#f8d048', mote: 'sparkle' },
  { name: 'STRATOSPHERE VENT', start: 800, bg: '#10364a', line: '#0a2836', wall: '#5aa0b8', wallDark: '#2e6c84', plat: '#e8f4f8', platHi: '#ffffff', accent: '#a0f0ff', mote: 'wind' },
];

/** Altitude (metres) at which each enemy type first appears. */
export const ENEMY_INTRO = { rat: 0, slime: 40, bat: 80, turtle: 200, roach: 350 };
export const ENEMY_TYPES = Object.keys(ENEMY_INTRO);

/** Width (metres) of the colour cross-fade leading into each new zone. */
export const ZONE_FADE = 24;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2(a, b) {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return h >>> 0;
}

export function zoneIndexAt(m) {
  let z = 0;
  for (let i = 0; i < ZONES.length; i++) if (m >= ZONES[i].start) z = i;
  return z;
}

/** Zone pair and blend factor for smooth palette transitions: { a, b, t } with t in 0..1. */
export function zoneBlend(m) {
  const a = zoneIndexAt(m);
  const b = Math.min(a + 1, ZONES.length - 1);
  if (a === b) return { a, b, t: 0 };
  const t = (m - (ZONES[b].start - ZONE_FADE)) / ZONE_FADE;
  return { a, b, t: Math.max(0, Math.min(1, t)) };
}

/** Enemy types available at altitude `m`, oldest first. */
export function enemyPool(m) {
  return ENEMY_TYPES.filter((t) => m >= ENEMY_INTRO[t]);
}

/** Centre x of the guaranteed climbable path at row `i`. */
export function pathX(seed, i) {
  const p1 = ((seed % 1000) / 1000) * Math.PI * 2;
  const p2 = (((seed >>> 10) % 1000) / 1000) * Math.PI * 2;
  return W / 2 + 40 * Math.sin(i * 0.55 + p1) + 14 * Math.sin(i * 1.27 + p2);
}

const snap = (v) => Math.round(v / 8) * 8;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

/** Generate row `i` (0 = the floor). Fully determined by (seed, i). */
export function genRow(seed, i) {
  const y = i === 0 ? 0 : -i * ROW_H; // avoid -0 for the floor
  const row = { i, y, platforms: [], spawns: [], coins: [], powerups: [], decor: [] };
  if (i === 0) {
    row.platforms.push({ x: WALL, y, w: W - WALL * 2, floor: true, main: true });
    return row;
  }
  const rnd = mulberry32(hash2(seed, i));
  const m = (i * ROW_H) / PX_PER_M;
  const zi = zoneIndexAt(m);

  // Main path platform: always present and always within reach of the row below.
  const tiles = Math.max(3, 6 - Math.floor(zi * 0.6) - (rnd() < 0.3 ? 1 : 0));
  const w = tiles * 8;
  const x = clamp(snap(pathX(seed, i) - w / 2), WALL, W - WALL - w);
  row.platforms.push({ x, y, w, main: true });

  // Optional side ledge on whichever side has room.
  if (rnd() < 0.72 - zi * 0.06) {
    const w2 = (2 + Math.floor(rnd() * 3)) * 8;
    const spots = [];
    if (x - 12 - w2 >= WALL) spots.push([WALL, x - 12 - w2]);
    if (x + w + 12 <= W - WALL - w2) spots.push([x + w + 12, W - WALL - w2]);
    if (spots.length) {
      const [lo, hi] = spots[Math.floor(rnd() * spots.length)];
      row.platforms.push({ x: clamp(snap(lo + rnd() * (hi - lo)), lo, hi), y, w: w2 });
    }
  }

  // Enemies: nothing in the first few rows so the player can learn to fart in peace.
  const spawnOne = () => {
    const pool = enemyPool(m);
    const weights = pool.map((_, k) => (k === pool.length - 1 && pool.length > 1 ? 2.2 : 1));
    let pick = rnd() * weights.reduce((s, v) => s + v, 0);
    let type = pool[0];
    for (let k = 0; k < pool.length; k++) {
      pick -= weights[k];
      if (pick <= 0) {
        type = pool[k];
        break;
      }
    }
    if (type === 'bat') {
      row.spawns.push({ type, x: WALL + 16 + rnd() * (W - WALL * 2 - 32), y: y - 12 });
    } else {
      const p = row.platforms[Math.floor(rnd() * row.platforms.length)];
      row.spawns.push({ type, x: p.x + 6 + rnd() * (p.w - 12), y });
    }
  };
  if (i >= 4 && rnd() < 0.34 + zi * 0.05) spawnOne();
  if (i >= 4 && zi >= 2 && rnd() < 0.1 + zi * 0.04) spawnOne();

  // Bonus coin hovering over a platform, or a rare swarm-countering power-up in Zone 1+.
  if (rnd() < 0.3) {
    const p = row.platforms[Math.floor(rnd() * row.platforms.length)];
    row.coins.push({ x: p.x + p.w / 2, y: y - 10 });
  } else if (zi >= 1 && rnd() < 0.06 + Math.min(zi, 4) * 0.01) {
    const p = row.platforms[Math.floor(rnd() * row.platforms.length)];
    const r = rnd();
    const kind = r < 0.4 ? 'beans' : r < 0.78 ? 'garlic' : 'chili';
    row.powerups.push({ kind, x: p.x + p.w / 2, y: y - 10 });
  }

  // Wall dressing: dripping pipes and steam vents.
  if (rnd() < 0.24) row.decor.push({ kind: 'pipe', side: rnd() < 0.5 ? -1 : 1, y: y - 14 });
  if (rnd() < (zi === 2 ? 0.3 : 0.1)) row.decor.push({ kind: 'vent', side: rnd() < 0.5 ? -1 : 1, y: y - 10 });
  return row;
}

/** Lazily generated, prunable window of rows. */
export class World {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.rows = [];
    this.nextRow = 0;
  }

  /** Generate rows up to world-y `topY` (more negative = higher). Returns the new rows. */
  ensure(topY) {
    const made = [];
    while (-this.nextRow * ROW_H >= topY) {
      const row = genRow(this.seed, this.nextRow++);
      this.rows.push(row);
      made.push(row);
    }
    return made;
  }

  /** Drop rows that are entirely below world-y `bottomY`. */
  prune(bottomY) {
    while (this.rows.length && this.rows[0].y > bottomY) this.rows.shift();
  }

  /**
   * One-way platform landing test for something whose feet moved from prevY to newY
   * (downwards) at centre `x` with half-width `hw`. Returns the platform or null.
   */
  landing(x, hw, prevY, newY) {
    let best = null;
    for (const row of this.rows) {
      if (row.y < prevY - 0.001 || row.y > newY) continue;
      for (const p of row.platforms) {
        if (x + hw > p.x && x - hw < p.x + p.w && (!best || p.y < best.y)) best = p;
      }
    }
    return best;
  }
}
