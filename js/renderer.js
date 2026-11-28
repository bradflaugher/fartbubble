// FART BUBBLE — crisp pixel-art canvas renderer with CGB colour and DMG green palettes.
import { W, WALL, PX_PER_M, ZONES, zoneBlend, hash2 } from './world.js';
import { SPRITES, PALETTE, DMG_SHADES, ANGRY_SWAP, ENEMY_ANIM, FONT, LOGO_FONT, textWidth } from './sprites.js';
import { TUNE, comboMult } from './game.js';

// name -> [CGB colour, DMG shade index]
const UI = {
  ink: ['#0b0f14', 3], text: ['#fff8e8', 0], white: ['#ffffff', 0],
  bubble: ['#7be05b', 0], puff: ['#9be36a', 0], puffDark: ['#4c9c3c', 1],
  sludge: ['#2c9a4c', 3], sludgeMid: ['#58c848', 1], sludgeHi: ['#c8f878', 0],
  gold: ['#f8d048', 0], red: ['#e8413a', 0], fire: ['#f08830', 1], pink: ['#f9a9bc', 0],
  steam: ['#d8e0e8', 0], water: ['#6cb8f8', 0], dust: ['#c8c0b0', 1],
  pipe: ['#6c7a8a', 1], pipeHi: ['#b0c0d0', 0], pipeDark: ['#333c48', 3],
};
const BUBBLE_HUES = [
  ['#7be05b', '#f4ffe8', '#f0a0e0'],
  ['#62e0c0', '#f4ffe8', '#f8e060'],
  ['#c0f060', '#ffffff', '#70c8f8'],
];
const DMG_ZONE = { bg: 2, line: 3, wall: 1, wallDark: 3, plat: 1, platHi: 0, accent: 0 };
const ZONE_KEYS = Object.keys(DMG_ZONE);
const PICKUP_LABEL = { beans: 'MEGA BEANS!', pizza: 'PIZZA!', chili: 'CHILI JET!' };

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ZONE_RGB = ZONES.map((z) => Object.fromEntries(ZONE_KEYS.map((k) => [k, hexRgb(z[k])])));
const mix = (a, b, t) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dmg = false;
    this.k = 3;
    this.viewH = 216;
    this.t = 0;
    this.fx = [];
    this.shake = 0;
    this.calm = false; // reduced motion
    this.banner = null;
    this.cache = new Map();
    this.zoneCache = new Map();
    this.zc = {};
  }

  /** Set logical view height and integer backing-store scale. */
  resize(viewH, k) {
    this.viewH = viewH;
    this.k = k;
    this.canvas.width = W * k;
    this.canvas.height = viewH * k;
  }

  setDmg(on) {
    this.dmg = on;
  }

  col(name) {
    const c = UI[name];
    if (!c) return name; // already a raw colour (zone colours)
    return this.dmg ? DMG_SHADES[c[1]] : c[0];
  }

  // ---------------------------------------------------------------- caches
  zoneCols(m) {
    if (this.dmg) {
      if (!this.dmgZone) this.dmgZone = Object.fromEntries(ZONE_KEYS.map((k) => [k, DMG_SHADES[DMG_ZONE[k]]]));
      return this.dmgZone;
    }
    const { a, b, t } = zoneBlend(m);
    const key = a * 100 + Math.round(t * 20);
    let z = this.zoneCache.get(key);
    if (!z) {
      z = Object.fromEntries(ZONE_KEYS.map((k) => [k, mix(ZONE_RGB[a][k], ZONE_RGB[b][k], Math.round(t * 20) / 20)]));
      this.zoneCache.set(key, z);
    }
    return z;
  }

  spriteCanvas(name, variant = '') {
    const key = `${name}|${this.dmg ? 'd' : 'c'}|${variant}`;
    let c = this.cache.get(key);
    if (c) return c;
    const rows = SPRITES[name];
    c = document.createElement('canvas');
    c.width = rows[0].length;
    c.height = rows.length;
    const g = c.getContext('2d');
    rows.forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        let ch = row[x];
        if (ch === '.') continue;
        if (variant === 'angry' && !this.dmg) ch = ANGRY_SWAP[ch] || ch;
        const p = PALETTE[ch];
        if (variant === 'flash') g.fillStyle = this.dmg ? DMG_SHADES[0] : '#ffffff';
        else g.fillStyle = this.dmg ? DMG_SHADES[p.d] : p.c;
        g.fillRect(x, y, 1, 1);
      }
    });
    this.cache.set(key, c);
    return c;
  }

  bubbleCanvas(r, hue) {
    const h = this.dmg ? 0 : hue;
    const key = `bub|${this.dmg ? 'd' : 'c'}|${r}|${h}`;
    let c = this.cache.get(key);
    if (c) return c;
    const size = r * 2 + 1;
    c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const [ring, hi, tint] = this.dmg ? [DMG_SHADES[0], DMG_SHADES[0], DMG_SHADES[1]] : BUBBLE_HUES[h];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r;
        const dy = y - r;
        const d = Math.hypot(dx, dy);
        if (d > r + 0.4) continue;
        const ang = Math.atan2(dy, dx);
        if (d > r - 0.75) {
          g.globalAlpha = 1;
          g.fillStyle = ring;
        } else if (d > r - 3.2 && d < r - 1.6 && ang > -2.7 && ang < -1.9) {
          g.globalAlpha = 1;
          g.fillStyle = hi; // glassy highlight, upper-left
        } else if (d > r - 2.6 && d < r - 1.3 && ang > 0.3 && ang < 1.3) {
          g.globalAlpha = this.dmg ? 1 : 0.8;
          g.fillStyle = tint; // iridescent sheen, lower-right
        } else if (this.dmg) {
          continue; // DMG bubbles are clean outlines: no alpha on a 4-shade screen
        } else {
          g.globalAlpha = 0.2;
          g.fillStyle = ring;
        }
        g.fillRect(x, y, 1, 1);
      }
    }
    this.cache.set(key, c);
    return c;
  }

  // ------------------------------------------------------------ primitives
  rect(x, y, w, h, color) {
    this.ctx.fillStyle = this.col(color);
    this.ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  /** Draw a sprite anchored bottom-centre with optional flip / squash-stretch. */
  sprite(name, x, y, { flip = false, sx = 1, sy = 1, variant = '' } = {}) {
    const c = this.spriteCanvas(name, variant);
    const dw = Math.round(c.width * sx);
    const dh = Math.round(c.height * sy);
    const ctx = this.ctx;
    const px = Math.round(x);
    const py = Math.round(y);
    if (flip) {
      ctx.save();
      ctx.translate(px, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(c, -Math.round(dw / 2), py - dh, dw, dh);
      ctx.restore();
    } else {
      ctx.drawImage(c, px - Math.round(dw / 2), py - dh, dw, dh);
    }
  }

  /** 3x5 bitmap text. align: 0 left, 0.5 centre, 1 right. */
  text(str, x, y, color, { scale = 1, align = 0, shadow = true } = {}) {
    const s = String(str);
    const x0 = Math.round(x - textWidth(s, scale) * align);
    const y0 = Math.round(y);
    const ctx = this.ctx;
    const pass = (ox, oy, fill) => {
      ctx.fillStyle = fill;
      for (let i = 0; i < s.length; i++) {
        const g = FONT[s[i]] || FONT[s[i].toUpperCase()];
        if (!g) continue;
        for (let b = 0; b < 15; b++) {
          if (g[b] === '1') ctx.fillRect(x0 + ox + (i * 4 + (b % 3)) * scale, y0 + oy + Math.floor(b / 3) * scale, scale, scale);
        }
      }
    };
    if (shadow) pass(scale, scale, this.col('ink'));
    pass(0, 0, this.col(color));
  }

  /** Pixel-perfect circle outline (midpoint algorithm). */
  ring(cx, cy, r, color) {
    const ctx = this.ctx;
    ctx.fillStyle = this.col(color);
    const x0 = Math.round(cx);
    const y0 = Math.round(cy);
    let x = Math.max(1, Math.round(r));
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      for (const [px, py] of [[x, y], [y, x], [-x, y], [-y, x], [x, -y], [y, -x], [-x, -y], [-y, -x]]) {
        ctx.fillRect(x0 + px, y0 + py, 1, 1);
      }
      y++;
      if (err < 0) err += 2 * y + 1;
      else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
  }

  // ------------------------------------------------------------- particles
  part(x, y, vx, vy, life, color, o = {}) {
    if (this.fx.length > 400) return;
    this.fx.push({ kind: 'sq', x, y, vx, vy, life, max: life, color, size: 1, g: 0, drag: 0, ...o });
  }

  burst(x, y, n, color, speed, life, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.part(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + Math.random() * 0.4), color, o);
    }
  }

  popup(str, x, y, color, scale = 1) {
    const half = textWidth(str, scale) / 2 + 2;
    const cx = Math.max(WALL + half, Math.min(W - WALL - half, x));
    this.fx.push({ kind: 'text', str, x: cx, y, vx: 0, vy: -22, life: 1, max: 1, color, scale, g: 0, drag: 0 });
  }

  addShake(n) {
    this.shake = Math.max(this.shake, this.calm ? n * 0.25 : n);
  }

  /** React to a game event with visual juice. */
  onEvent(e) {
    const R = Math.random;
    switch (e.t) {
      case 'fart':
        for (let i = 0; i < (e.mega ? 10 : 6); i++) {
          this.part(e.x, e.y - R() * 4, -e.dir * (10 + R() * 26), -4 - R() * 14, 0.4 + R() * 0.5, R() < 0.5 ? 'puff' : 'puffDark', { size: R() < 0.4 ? 3 : 2, drag: 2.5, g: -20 });
        }
        break;
      case 'jump':
      case 'land':
        for (let i = 0; i < 4; i++) this.part(e.x + (R() - 0.5) * 8, e.y - 1, (R() - 0.5) * 40, -R() * 14, 0.25 + R() * 0.15, 'dust');
        break;
      case 'bounce':
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r: 5, r1: e.boost ? 18 : 13, life: 0.25, max: 0.25, color: 'bubble' });
        this.burst(e.x, e.y, 6, 'white', 50, 0.3);
        break;
      case 'trap':
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r: 14, r1: 8, life: 0.2, max: 0.2, color: 'white' });
        this.burst(e.x, e.y, 5, 'bubble', 40, 0.3);
        break;
      case 'pop':
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r: 4, r1: e.enemy ? TUNE.CHAIN_R : 12, life: 0.32, max: 0.32, color: e.enemy ? 'white' : 'bubble' });
        this.burst(e.x, e.y, e.enemy ? 10 : 5, 'bubble', 70, 0.4, { g: 120 });
        if (e.enemy) {
          this.fx.push({ kind: 'ring', x: e.x, y: e.y, r: 2, r1: TUNE.CHAIN_R * 0.6, life: 0.4, max: 0.4, color: 'gold' });
          this.burst(e.x, e.y, 6, 'gold', 90, 0.5, { g: 160 });
          this.popup(`+${e.pts}`, e.x, e.y - 6, e.mult >= 2 ? 'gold' : 'text');
          if (e.mult >= 2) this.popup(`${e.mult}x CHAIN!`, e.x, e.y - 16, 'gold', e.mult >= 5 ? 2 : 1);
          this.addShake(1.5 + Math.min(e.combo, 5) * 0.6);
        }
        break;
      case 'fizz':
        this.burst(e.x, e.y, 4, 'bubble', 24, 0.25);
        break;
      case 'clink':
        this.burst(e.x, e.y, 5, 'white', 60, 0.2);
        break;
      case 'breakfree':
        this.fx.push({ kind: 'ring', x: e.x, y: e.y, r: 4, r1: 16, life: 0.3, max: 0.3, color: 'red' });
        this.burst(e.x, e.y, 10, 'red', 80, 0.4);
        this.popup('ANGRY!', e.x, e.y - 14, 'red');
        break;
      case 'pickup':
        this.burst(e.x, e.y, 8, 'gold', 60, 0.4);
        this.popup(e.pts ? `+${e.pts}` : PICKUP_LABEL[e.kind] || '', e.x, e.y - 8, 'gold');
        break;
      case 'hurt':
        this.addShake(5);
        this.burst(e.x, e.y, 12, 'red', 90, 0.5, { g: 200 });
        this.burst(e.x, e.y, 6, 'pink', 70, 0.5, { g: 200 });
        break;
      case 'splash':
        for (let i = 0; i < 14; i++) this.part(e.x + (R() - 0.5) * 16, e.y, (R() - 0.5) * 80, -60 - R() * 90, 0.7, R() < 0.5 ? 'sludgeMid' : 'sludgeHi', { g: 320, size: 2 });
        break;
      case 'zone':
        this.banner = { name: e.name, index: e.index, t: 0 };
        break;
      case 'gameover':
        this.addShake(7);
        break;
      default:
        break;
    }
  }

  /** Advance particles and spawn continuous effects for the visible scene. */
  update(dt, game) {
    this.t += dt;
    const R = Math.random;
    this.shake = Math.max(0, this.shake - dt * 18);
    if (this.banner) {
      this.banner.t += dt;
      if (this.banner.t > 3) this.banner = null;
    }
    for (let i = this.fx.length - 1; i >= 0; i--) {
      const f = this.fx[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.fx.splice(i, 1);
        continue;
      }
      if (f.kind === 'ring') continue;
      f.vy += f.g * dt;
      if (f.drag) {
        f.vx *= 1 - f.drag * dt;
        f.vy *= 1 - f.drag * dt * 0.5;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
    if (!game) return;
    const p = game.player;
    const top = game.camY;
    const bottom = top + this.viewH;

    if (game.state === 'play') {
      if (p.chili > 0) {
        for (let i = 0; i < 3; i++) this.part(p.x + (R() - 0.5) * 8, p.y, (R() - 0.5) * 30, 60 + R() * 80, 0.3 + R() * 0.2, R() < 0.5 ? 'fire' : R() < 0.5 ? 'gold' : 'puff', { size: 2 });
      } else if (p.beans > 0 && R() < dt * 14) {
        this.part(p.x + (R() - 0.5) * 12, p.y - R() * 12, 0, -14, 0.4, 'gold');
      }
    }

    // Dripping pipes and steam vents on the side walls.
    for (const row of game.world.rows) {
      if (row.y < top - 20 || row.y > bottom + 20) continue;
      for (const d of row.decor) {
        const edge = d.side < 0 ? WALL : W - WALL;
        if (d.kind === 'pipe' && R() < dt * 0.9) {
          this.part(edge - d.side * 6, d.y + 6, 0, 10, 1.2, 'water', { g: 260 });
        } else if (d.kind === 'vent' && (this.t + (row.i % 7) * 0.6) % 3.2 < 0.9 && R() < dt * 26) {
          this.part(edge - d.side * 2, d.y + 2 + R() * 4, -d.side * (30 + R() * 30), -6 - R() * 12, 0.5 + R() * 0.4, 'steam', { size: R() < 0.5 ? 2 : 3, drag: 2.2, g: -30 });
        }
      }
    }

    // Zone atmosphere motes.
    const mote = ZONES[game.zone].mote;
    if (R() < dt * 5 && !this.calm) {
      const x = WALL + 2 + R() * (W - WALL * 2 - 4);
      const y = top + R() * this.viewH;
      if (mote === 'drip') this.part(x, top - 2, 0, 90, 1.6, 'water', { g: 120 });
      else if (mote === 'steam') this.part(x, bottom, (R() - 0.5) * 10, -28, 1.8, 'steam', { size: 2 });
      else if (mote === 'sparkle') this.part(x, y, 0, 0, 0.35, 'gold');
      else if (mote === 'wind') this.part(x, bottom, 0, -220, 0.9, 'accent', { size: 1, tall: 5 });
      else this.part(x, y, (R() - 0.5) * 8, -10, 1.6, 'accent');
    }
  }

  // ------------------------------------------------------------------ draw
  /** Render one frame. opts: { title: bool, best: number } */
  draw(game, opts = {}) {
    const ctx = this.ctx;
    const k = this.k;
    const H = this.viewH;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    const cam = Math.round(game.camY);
    const m = Math.max(0, -(cam + H * 0.5) / PX_PER_M);
    const zc = this.zoneCols(m);
    this.zc = zc;

    let ox = 0;
    let oy = 0;
    if (this.shake > 0.3) {
      ox = Math.round((Math.random() - 0.5) * this.shake);
      oy = Math.round((Math.random() - 0.5) * this.shake);
    }
    ctx.translate(ox, oy);

    this.drawBackdrop(cam, H, zc);
    this.drawWalls(game, cam, H, zc);
    this.drawPlatforms(game, cam, H, zc);
    for (const pk of game.pickups) this.drawPickup(pk, cam);
    for (const e of game.enemies) this.drawEnemy(e, e.x, e.y - cam, false);
    for (const b of game.bubbles) this.drawBubble(b, cam);
    this.drawPig(game, cam);
    this.drawFx(cam);
    this.drawSludge(game, cam, H);

    ctx.setTransform(k, 0, 0, k, 0, 0);
    if (opts.title) this.drawLogo(H);
    else this.drawHud(game, H, opts);
    this.drawBanner(H, zc);
  }

  drawBackdrop(cam, H, zc) {
    const ctx = this.ctx;
    ctx.fillStyle = zc.bg;
    ctx.fillRect(-4, -4, W + 8, H + 8);
    // Parallax brickwork (half speed).
    const par = Math.floor(cam * 0.5);
    ctx.fillStyle = zc.line;
    const first = Math.floor(par / 8);
    for (let r = first; r * 8 - par < H + 4; r++) {
      const y = r * 8 - par;
      ctx.fillRect(0, y, W, 1);
      for (let x = (r & 1) * 8; x < W; x += 16) ctx.fillRect(x, y, 1, 8);
    }
    // Two fat background pipes with flanged joints.
    for (const [px, pw] of [[34, 7], [116, 9]]) {
      ctx.fillStyle = zc.line;
      ctx.fillRect(px, -4, pw, H + 8);
      ctx.fillStyle = zc.wallDark;
      ctx.fillRect(px + 1, -4, 1, H + 8);
      for (let y = -(((par % 56) + 56) % 56); y < H + 4; y += 56) ctx.fillRect(px - 1, y + px, pw + 2, 3);
    }
  }

  drawWalls(game, cam, H, zc) {
    const ctx = this.ctx;
    for (const x of [0, W - WALL]) {
      ctx.fillStyle = zc.wall;
      ctx.fillRect(x === 0 ? -4 : x, -4, WALL + 4, H + 8); // overdraw outward for screen shake
      ctx.fillStyle = zc.wallDark;
      const first = Math.floor(cam / 8);
      for (let r = first; r * 8 - cam < H + 4; r++) {
        const y = r * 8 - cam;
        ctx.fillRect(x, y, WALL, 1);
        ctx.fillRect(x + (r & 1 ? 2 : 6), y, 1, 8);
      }
      ctx.fillRect(x === 0 ? WALL - 1 : x, -4, 1, H + 8);
    }
    for (const row of game.world.rows) {
      for (const d of row.decor) {
        const y = d.y - cam;
        if (y < -12 || y > H + 4) continue;
        const left = d.side < 0;
        if (d.kind === 'pipe') {
          const x = left ? WALL - 1 : W - WALL - 7;
          this.rect(x, y, 8, 6, 'pipe');
          this.rect(x, y, 8, 1, 'pipeHi');
          this.rect(x, y + 5, 8, 1, 'pipeDark');
          this.rect(left ? x + 6 : x, y - 1, 2, 8, 'pipeDark');
          this.rect(left ? x + 6 : x, y, 1, 6, 'pipeHi');
        } else {
          const x = left ? WALL - 2 : W - WALL - 1;
          this.rect(x, y - 1, 3, 10, 'pipeDark');
          for (let s = 0; s < 4; s++) this.rect(x, y + s * 2, 3, 1, 'pipe');
        }
      }
    }
  }

  drawPlatforms(game, cam, H, zc) {
    const ctx = this.ctx;
    for (const row of game.world.rows) {
      const y = row.y - cam;
      if (y < -8 || y > H + 2) continue;
      for (const p of row.platforms) {
        if (p.floor) {
          ctx.fillStyle = zc.wall;
          ctx.fillRect(p.x, y, p.w, H - y + 8);
          ctx.fillStyle = zc.wallDark;
          for (let r = 1; y + r * 8 < H + 8; r++) {
            ctx.fillRect(p.x, y + r * 8, p.w, 1);
            for (let x = p.x + (r & 1) * 8; x < p.x + p.w; x += 16) ctx.fillRect(x, y + r * 8, 1, 8);
          }
          ctx.fillStyle = zc.platHi;
          ctx.fillRect(p.x, y, p.w, 1);
          ctx.fillStyle = zc.plat;
          ctx.fillRect(p.x, y + 1, p.w, 2);
          continue;
        }
        ctx.fillStyle = zc.plat;
        ctx.fillRect(p.x, y, p.w, 6);
        ctx.fillStyle = zc.platHi;
        ctx.fillRect(p.x, y, p.w, 1);
        ctx.fillStyle = zc.wallDark;
        ctx.fillRect(p.x, y + 5, p.w, 1);
        ctx.fillRect(p.x, y + 1, 1, 5);
        ctx.fillRect(p.x + p.w - 1, y + 1, 1, 5);
        for (let x = p.x + 3; x < p.x + p.w - 2; x += 8) ctx.fillRect(x, y + 2, 2, 2);
        ctx.fillStyle = this.col('ink');
        ctx.fillRect(p.x + 1, y + 6, p.w - 2, 1);
      }
    }
  }

  drawPickup(pk, cam) {
    const bob = pk.fixed ? Math.round(Math.sin(this.t * 4 + pk.x) * 1.5) : 0;
    if (!pk.fixed && pk.t > 7 && Math.floor(this.t * 12) % 2) return; // about to vanish
    const name = pk.kind === 'coin' ? (Math.floor(this.t * 6 + pk.x) % 4 === 3 ? 'coin2' : 'coin1') : pk.kind;
    this.sprite(name, pk.x, pk.y - cam + bob);
  }

  drawEnemy(e, x, y, trapped) {
    const frames = ENEMY_ANIM[e.type];
    const t = e.t ?? this.t;
    let name = frames[Math.floor(t * (e.type === 'bat' ? 8 : 6)) % 2];
    if (e.type === 'turtle' && e.shell > 0) name = Math.floor(t * 14) % 2 ? 'shell1' : 'shell2';
    if (e.type === 'slime' && !trapped) name = e.onGround && e.hopCd > 0.25 ? 'slime1' : 'slime2';
    const variant = e.angry ? 'angry' : '';
    this.sprite(name, x, y, { flip: e.dir < 0, variant });
    if (e.angry && !trapped && Math.floor(this.t * 6) % 2) this.sprite('anger', x + 5, y - 13);
  }

  drawBubble(b, cam) {
    const ctx = this.ctx;
    const y = b.y - cam;
    const fading = !b.enemy && b.life - b.age < 1;
    if (fading && Math.floor(this.t * 14) % 2) return;
    const panic = b.enemy && b.trapT < 2;
    if (b.enemy) {
      const wig = Math.round(Math.sin(this.t * (panic ? 30 : 12) + b.seed) * (panic ? 2 : 1));
      this.drawEnemy({ ...b.enemy, t: this.t + b.seed, dir: Math.sin(this.t * 3 + b.seed) > 0 ? 1 : -1 }, b.x + wig, y + 8, true);
    }
    const hue = panic && Math.floor(this.t * 10) % 2 ? 1 : Math.floor(this.t * 2.5 + b.seed) % 3;
    const c = this.bubbleCanvas(b.r, hue);
    const wob = Math.sin(this.t * 7 + b.seed) * 0.07 + b.squash * 0.28;
    const stretch = b.shootT > 0 ? 0.18 : 0;
    const dw = Math.round(c.width * (1 + wob + stretch));
    const dh = Math.round(c.height * (1 - wob - stretch * 0.6));
    ctx.drawImage(c, Math.round(b.x - dw / 2), Math.round(y - dh / 2), dw, dh);
  }

  drawPig(game, cam) {
    const p = game.player;
    const t = this.t;
    const over = game.state === 'over';
    const y = p.y - cam;
    if (game.auto && !over) {
      // Beat-pulse ring: snaps tight on the beat, then breathes out.
      const pulse = game.beat.pulse;
      if (pulse > 0.05) this.ring(p.x, y - 7, 10 + (1 - pulse) * 7, pulse > 0.6 ? 'white' : 'bubble');
    }
    if (!over && p.inv > 0 && p.chili <= 0 && Math.floor(t * 20) % 2) return;
    let name;
    if (over || p.inv > TUNE.INV - 0.4) name = 'pig_blink';
    else if (p.fartT > 0) name = 'pig_fart';
    else if (!p.onGround) name = p.vy < 0 ? (Math.floor(t * 12) % 2 ? 'pig_jump1' : 'pig_jump2') : 'pig_jump2';
    else if (Math.abs(p.vx) > 12) name = Math.floor(t * 10) % 2 ? 'pig_walk1' : 'pig_walk2';
    else if (t % 3.1 < 0.12) name = 'pig_blink';
    else name = Math.floor(t * 2.5) % 2 ? 'pig_idle1' : 'pig_idle2';
    let sy = 1 + p.squash;
    let sx = 1 - p.squash * 0.7;
    if (p.celebrate > 0 && p.onGround) {
      const c = Math.sin(t * 24) * 0.14 * Math.min(1, p.celebrate * 3);
      sy += c;
      sx -= c * 0.7;
    }
    const variant = !over && p.inv > TUNE.INV - 0.12 && p.chili <= 0 ? 'flash' : '';
    this.sprite(name, p.x, y + 1, { flip: p.face < 0, sx, sy, variant });
  }

  drawFx(cam) {
    const ctx = this.ctx;
    for (const f of this.fx) {
      const y = f.y - cam;
      if (f.kind === 'ring') {
        const u = 1 - f.life / f.max;
        this.ring(f.x, y, f.r + (f.r1 - f.r) * u, f.color);
      } else if (f.kind === 'text') {
        if (f.life < 0.25 && Math.floor(this.t * 20) % 2) continue;
        this.text(f.str, f.x, y, f.color, { scale: f.scale, align: 0.5 });
      } else {
        ctx.fillStyle = f.color === 'accent' ? this.zc.accent : this.col(f.color);
        const s = f.life < f.max * 0.35 ? Math.max(1, f.size - 1) : f.size;
        ctx.fillRect(Math.round(f.x), Math.round(y), s, f.tall || s);
      }
    }
  }

  drawSludge(game, cam, H) {
    const top = Math.round(game.sludgeY - cam);
    if (top > H + 4) return;
    const ctx = this.ctx;
    const t = this.t;
    ctx.fillStyle = this.col('sludge');
    ctx.fillRect(-4, top + 3, W + 8, H - top + 8);
    for (let x = -4; x < W + 4; x += 2) {
      const wv = Math.round(Math.sin(x * 0.12 + t * 2.2) * 1.5 + Math.sin(x * 0.31 - t * 1.4));
      ctx.fillStyle = this.col('sludgeHi');
      ctx.fillRect(x, top + wv, 2, 1);
      ctx.fillStyle = this.col('sludgeMid');
      ctx.fillRect(x, top + wv + 1, 2, 2);
      ctx.fillStyle = this.col('sludge');
      ctx.fillRect(x, top + wv + 3, 2, 3);
    }
    // Lazy gas bubbles rising through the sludge and popping at the surface.
    for (let i = 0; i < 7; i++) {
      const h = hash2(i, 77);
      const cyc = (t * (0.25 + (h % 5) * 0.06) + (h % 100) / 100) % 1;
      const bx = 6 + (h % (W - 12));
      const by = top + 34 - cyc * 32;
      if (by > H) continue;
      if (cyc > 0.93) this.ring(bx, top + 1, 3, 'sludgeHi');
      else {
        const s = cyc > 0.5 ? 3 : 2;
        this.rect(bx, by, s, s, 'sludgeMid');
        this.rect(bx, by, 1, 1, 'sludgeHi');
      }
    }
  }

  drawHud(game, H, opts) {
    const p = game.player;
    const slots = Math.max(TUNE.HEARTS, p.hearts);
    for (let i = 0; i < slots; i++) {
      const beat = i === p.hearts - 1 && p.hearts === 1 && Math.floor(this.t * 4) % 2 ? 1 : 0;
      this.sprite(i < p.hearts ? 'heart' : 'heart_empty', 7 + i * 9, 11 - beat);
    }
    this.text(String(game.score), W - 3, 3, 'text', { align: 1 });
    this.text(`${game.altitude}M`, W - 3, 10, 'gold', { align: 1 });
    if (opts.best) this.text(`HI ${opts.best}`, W / 2, 3, 'text', { align: 0.5 });

    let y = 14;
    const meter = (icon, frac, color) => {
      this.sprite(icon, 7, y + 8);
      this.rect(13, y + 2, 22, 4, 'ink');
      this.rect(14, y + 3, Math.max(1, Math.round(20 * frac)), 2, color);
      y += 10;
    };
    if (p.beans > 0) meter('beans', p.beans / TUNE.BEANS_T, 'bubble');
    if (p.chili > 0) meter('chili', p.chili / TUNE.CHILI_T, 'fire');

    if (game.combo >= 2) {
      const mult = comboMult(game.combo);
      const big = game.comboT > TUNE.COMBO_WINDOW - 0.15;
      this.text(`${mult}x COMBO`, W / 2, 12 - (big ? 1 : 0), 'gold', { align: 0.5 });
    } else if (game.auto) {
      const on = game.beat.pulse > 0.5;
      this.text('AUTO', W / 2 + 3, 11, on ? 'white' : 'bubble', { align: 0.5 });
      this.rect(W / 2 - 9, 12, 3, 3, on ? 'white' : 'bubble');
    }
    if (game.state === 'over') {
      this.text('GAME OVER', W / 2, H * 0.2, 'red', { scale: 2, align: 0.5 });
    }
  }

  drawBanner(H, zc) {
    const b = this.banner;
    if (!b) return;
    const ctx = this.ctx;
    const ease = (v) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);
    const slide = b.t < 0.4 ? 1 - ease(b.t / 0.4) : b.t > 2.6 ? -ease((b.t - 2.6) / 0.4) : 0;
    const x = Math.round(slide * W);
    const y = Math.round(H * 0.3);
    ctx.fillStyle = this.col('ink');
    ctx.fillRect(x, y, W, 24);
    ctx.fillStyle = zc.accent;
    ctx.fillRect(x, y, W, 1);
    ctx.fillRect(x, y + 23, W, 1);
    this.text(`ZONE ${b.index + 1}`, x + W / 2, y + 4, 'text', { align: 0.5, shadow: false });
    const scale = textWidth(b.name, 2) <= W - 12 ? 2 : 1;
    ctx.fillStyle = zc.accent;
    this.text(b.name, x + W / 2, y + (scale === 2 ? 11 : 13), zc.accent, { scale, align: 0.5, shadow: false });
  }

  drawLogo(H) {
    const t = this.t;
    const y0 = Math.max(18, Math.round(H * 0.12));
    const ctx = this.ctx;
    const word = (str, y, scale, color) => {
      const total = (str.length * 6 - 1) * scale;
      const glyph = (g, gx, gy, fill, grow) => {
        ctx.fillStyle = fill;
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            if (g[r][c] === '1') ctx.fillRect(gx + c * scale - grow, gy + r * scale - grow, scale + grow * 2, scale + grow * 2);
          }
        }
      };
      for (let i = 0; i < str.length; i++) {
        const g = LOGO_FONT[str[i]];
        const x = Math.round((W - total) / 2) + i * 6 * scale;
        const yy = y + Math.round(Math.sin(t * 3 + i * 0.7 + y) * 2);
        glyph(g, x + 1, yy + 2, this.col('ink'), 1); // outline + drop shadow
        glyph(g, x, yy, this.col(color), 0);
        ctx.fillStyle = this.col('white'); // glossy top edge
        for (let c = 0; c < 5; c++) if (g[0][c] === '1') ctx.fillRect(x + c * scale, yy, scale, 1);
      }
    };
    word('FART', y0, 5, 'bubble');
    word('BUBBLE', y0 + 42, 4, 'pink');
    // A few big lazy bubbles drifting past the logo.
    for (let i = 0; i < 5; i++) {
      const h = hash2(i, 9);
      const cyc = (t * (0.05 + (h % 7) * 0.012) + (h % 100) / 100) % 1;
      const c = this.bubbleCanvas(5 + (h % 5), Math.floor(t * 2 + i) % 3);
      this.ctx.drawImage(c, 10 + (h % (W - 30)) + Math.round(Math.sin(t * 1.5 + i) * 4), Math.round(H * (1 - cyc)) - 10);
    }
  }
}
