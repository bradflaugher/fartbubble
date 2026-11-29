// FART BUBBLE — crisp pixel-art canvas renderer with CGB colour and DMG green palettes.
// The whole scene is painted into a small logical-resolution buffer (one canvas pixel per
// game pixel) and then blitted to the full-bleed screen canvas at a whole-number scale, so
// every pixel stays square and sharp. The 160px sewer shaft sits in the middle; any extra
// width is filled with flanking masonry, deep pipes and alcoves.
import { W, WALL, PX_PER_M, ZONES, zoneBlend, hash2 } from './world.js';
import { SPRITES, PALETTE, DMG_SHADES, ANGRY_SWAP, ENEMY_ANIM, ENEMY_TRAP, FONT, LOGO_FONT, textWidth } from './sprites.js';
import { TUNE, comboMult } from './game.js';

// name -> [CGB colour, DMG shade index]
const UI = {
  ink: ['#0b0f14', 3], text: ['#fff8e8', 0], white: ['#ffffff', 0], dim: ['#9fb4c4', 1],
  bubble: ['#7be05b', 0], mint: ['#a8f8d8', 0], puff: ['#9be36a', 0], puffDark: ['#4c9c3c', 1],
  sludge: ['#2c9a4c', 3], sludgeMid: ['#58c848', 1], sludgeHi: ['#c8f878', 0],
  sludgeBack: ['#1f7a3c', 2], sludgeDeep: ['#17592f', 3], foam: ['#f0ffc0', 0],
  gold: ['#f8d048', 0], red: ['#e8413a', 0], fire: ['#f08830', 1], pink: ['#f9a9bc', 0],
  steam: ['#d8e0e8', 0], water: ['#6cb8f8', 0], dust: ['#c8c0b0', 1], moon: ['#cfe4ff', 1],
  pipe: ['#6c7a8a', 1], pipeHi: ['#b0c0d0', 0], pipeDark: ['#333c48', 3], rust: ['#b0603a', 2],
  bandana: ['#e8413a', 1], bandanaDark: ['#9c1f2e', 2],
};
// Bubble rim colours by angle: green drifting through mint, with a pearly glint.
const RIM = ['#7be05b', '#8cf08c', '#a8f8d8', '#e0fff0', '#a8f8d8', '#6ee0a8'];
const DMG_ZONE = {
  bg: 2, line: 3, wall: 1, wallDark: 3, plat: 1, platHi: 0, accent: 0,
  far: 3, bgHi: 2, hint: 3, wallHi: 0, wallLine: 2, platDark: 2, moss: 1, wallMoss: 2, mossTop: 0,
  flank: 3, flankHi: 2, flankLo: 3, fPipe: 2, fPipeHi: 1, glow: 1, deep: 3,
};
const ZONE_KEYS = ['bg', 'line', 'wall', 'wallDark', 'plat', 'platHi', 'accent'];
const PICKUP_LABEL = { beans: 'MEGA BEANS!', pizza: 'PIZZA!', chili: 'CHILI JET!', garlic: 'STINK NOVA!' };
const BACK_H = 192;
const MID_H = 256;
const FLANK_W = 96;
const FLANK_H = 208;
const WALL_TILE_H = 128;
const TAIL_N = 9;
/** Water drips falling from the mid-layer pipes: [x, y, phase] in tile space. */
const DRIPS = [[33, 26, 0], [122, 154, 0.37], [70, 120, 0.71]];
/** Slime trickles baked into the flank tile that get an animated glint: [x, y, length]. */
const TRICKLES = [[62, 112, 22], [81, 176, 26]];

const hexRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ZONE_RGB = ZONES.map((z) => Object.fromEntries(ZONE_KEYS.map((k) => [k, hexRgb(z[k])])));
const lerp3 = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c) => `rgb(${c.map((v) => Math.round(v)).join(',')})`;
const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const BLACK = [0, 0, 0];
const MOSS = [104, 196, 84];

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.out = canvas.getContext('2d');
    this.buf = document.createElement('canvas');
    this.ctx = this.buf.getContext('2d');
    this.dmg = false;
    this.k = 3;
    this.viewW = W;
    this.viewH = 216;
    this.offX = 0;
    this.blitX = 0;
    this.safe = { t: 0, l: 0 };
    this.t = 0;
    this.fx = [];
    this.shake = 0;
    this.calm = false; // reduced motion
    this.banner = null;
    this.cache = new Map();
    this.patterns = new Map();
    this.zoneCache = new Map();
    this.zc = {};
    this.tiles = null;
    this.tails = [0, 1].map(() => Array.from({ length: TAIL_N }, () => ({ x: 0, y: 0 })));
    this.tailsLive = false;
    this.danger = 0;
  }

  /**
   * Size the full-bleed screen canvas (`pw` x `ph` device pixels) and the logical buffer.
   * `m` comes from viewMetrics(); `safe` is the notch inset { t, l } in logical pixels.
   */
  resize(pw, ph, m, safe = { t: 0, l: 0 }) {
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
    this.k = m.k;
    this.viewW = m.viewW;
    this.viewH = m.viewH;
    this.offX = m.offX;
    this.blitX = m.blitX;
    this.safe = safe;
    this.buf.width = m.viewW;
    this.buf.height = m.viewH;
  }

  setDmg(on) {
    this.dmg = on;
    this.tiles = null;
  }

  col(name) {
    const c = UI[name];
    if (!c) return name; // already a raw colour (zone colours)
    return this.dmg ? DMG_SHADES[c[1]] : c[0];
  }

  // ---------------------------------------------------------------- caches
  /** Zone palette (with derived shades) for altitude `m`, cross-faded between zones. */
  zoneCols(m) {
    if (this.dmg) {
      if (!this.dmgZone) {
        this.dmgZone = Object.fromEntries(Object.entries(DMG_ZONE).map(([k, s]) => [k, DMG_SHADES[s]]));
        this.dmgZone.key = 'dmg';
      }
      return this.dmgZone;
    }
    const { a, b, t } = zoneBlend(m);
    const step = Math.round(t * 20);
    const key = a * 100 + step;
    let z = this.zoneCache.get(key);
    if (!z) {
      const c = Object.fromEntries(ZONE_KEYS.map((k) => [k, lerp3(ZONE_RGB[a][k], ZONE_RGB[b][k], step / 20)]));
      c.far = lerp3(c.bg, c.line, 0.6);
      c.bgHi = lerp3(c.bg, c.wall, 0.2);
      c.hint = lerp3(c.bg, c.wallDark, 0.8);
      c.wallHi = lerp3(c.wall, c.platHi, 0.32);
      c.wallLine = c.wallDark;
      c.platDark = lerp3(c.plat, c.wallDark, 0.6);
      c.moss = lerp3(MOSS, c.bg, 0.62);
      c.wallMoss = lerp3(MOSS, c.wallDark, 0.45);
      c.mossTop = lerp3(MOSS, c.platHi, 0.25);
      c.flank = lerp3(c.wallDark, c.line, 0.6);
      c.flankHi = lerp3(c.wallDark, c.wall, 0.12);
      c.flankLo = lerp3(c.line, BLACK, 0.4);
      c.fPipe = lerp3(c.wallDark, c.wall, 0.3);
      c.fPipeHi = lerp3(c.wall, c.platHi, 0.2);
      c.glow = c.accent;
      c.deep = lerp3(c.line, BLACK, 0.6);
      z = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, css(v)]));
      z.key = `c${key}`;
      this.zoneCache.set(key, z);
    }
    return z;
  }

  /** Ordered-dither fill pattern of `color` at density level 1 (25%), 2 (50%) or 3 (75%). */
  dither(color, level) {
    const key = `${color}|${level}`;
    let p = this.patterns.get(key);
    if (!p) {
      const c = document.createElement('canvas');
      c.width = 2;
      c.height = 2;
      const g = c.getContext('2d');
      g.fillStyle = color;
      g.fillRect(0, 0, 1, 1);
      if (level >= 2) g.fillRect(1, 1, 1, 1);
      if (level >= 3) g.fillRect(1, 0, 1, 1);
      p = this.ctx.createPattern(c, 'repeat');
      this.patterns.set(key, p);
    }
    return p;
  }

  /**
   * Translucent fill. Colour mode uses real alpha (still pixel-crisp: it lands in the
   * logical buffer); DMG mode stays strictly four-shade by dithering instead.
   */
  fillA(x, y, w, h, color, alpha, g = this.ctx) {
    if (w <= 0 || h <= 0) return;
    const c = this.col(color);
    if (!this.dmg) {
      g.globalAlpha = alpha;
      g.fillStyle = c;
      g.fillRect(Math.round(x), Math.round(y), w, h);
      g.globalAlpha = 1;
      return;
    }
    const level = alpha < 0.09 ? 0 : alpha < 0.3 ? 1 : alpha < 0.55 ? 2 : 3;
    if (!level) return;
    g.fillStyle = this.dither(c, level);
    g.fillRect(Math.round(x), Math.round(y), w, h);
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

  /** Glossy iridescent bubble of radius `r`; `phase` (0-5) rotates the rim shimmer. */
  bubbleCanvas(r, phase = 0) {
    const ph = this.dmg ? 0 : phase;
    const key = `bub|${this.dmg ? 'd' : 'c'}|${r}|${ph}`;
    let c = this.cache.get(key);
    if (c) return c;
    const size = r * 2 + 1;
    c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    const S = DMG_SHADES;
    const px = (x, y, color, a = 1) => {
      g.globalAlpha = a;
      g.fillStyle = color;
      g.fillRect(x, y, 1, 1);
    };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - r;
        const dy = y - r;
        const d = Math.hypot(dx, dy);
        if (d > r + 0.4) continue;
        const ang = Math.atan2(dy, dx);
        const lowerRight = ang > -0.2 && ang < 1.9;
        if (d > r - 0.75) {
          // Rim: green-to-mint shimmer that crawls round with the phase.
          const i = mod(Math.floor((ang / (Math.PI * 2)) * 12 + ph * 2), 12);
          px(x, y, this.dmg ? S[0] : RIM[i < 6 ? i : 11 - i]);
        } else if (d > r - 3.5 && d < r - 1.5 && ang > -2.85 && ang < -1.7) {
          px(x, y, this.dmg ? S[0] : '#ffffff'); // big glassy specular arc, upper-left
        } else if (d > r - 2.9 && d < r - 1.4 && ang > 0.45 && ang < 1.15) {
          px(x, y, this.dmg ? S[1] : ph % 2 ? '#f8e060' : '#f0a0e0', this.dmg ? 1 : 0.85); // soap-film glint
        } else if (this.dmg) {
          if (lowerRight && d > r - 1.8 && (x + y) % 2 === 0) px(x, y, S[1]); // dithered inner shade
        } else if (lowerRight && d > r - 1.9) {
          px(x, y, '#2a9a5c', 0.42); // inner rim shadow gives the sphere volume
        } else {
          px(x, y, '#9cf0a0', d > r - 2.6 ? 0.24 : 0.13);
        }
      }
    }
    // Tiny secondary sparkle beside the main highlight.
    const sp = Math.round(r * 0.42);
    px(r - sp - 1, r + 1 - sp + Math.round(r * 0.5), this.dmg ? S[0] : '#ffffff', this.dmg ? 1 : 0.9);
    g.globalAlpha = 1;
    this.cache.set(key, c);
    return c;
  }

  // --------------------------------------------------------- baked scenery
  /** Scanline arch: flat-bottomed opening with a semicircular top. */
  arch(g, cx, top, w, h, color) {
    const r = w / 2;
    g.fillStyle = color;
    for (let dy = 0; dy < h; dy++) {
      const hw = dy < r ? Math.sqrt(Math.max(0, r * r - (r - dy - 0.5) ** 2)) : r;
      const half = Math.max(1, Math.round(hw));
      g.fillRect(Math.round(cx - half), top + dy, half * 2, 1);
    }
  }

  disc(g, cx, cy, r, color) {
    g.fillStyle = color;
    for (let dy = -r; dy <= r; dy++) {
      const hw = Math.round(Math.sqrt(r * r - dy * dy));
      g.fillRect(cx - hw, cy + dy, hw * 2 + 1, 1);
    }
  }

  /** Rebuild the tiling scenery layers whenever the zone palette changes. */
  buildTiles(zc) {
    const mk = (w, h) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return [c, c.getContext('2d')];
    };
    const F = (g, x, y, w, h, c) => {
      g.fillStyle = c;
      g.fillRect(x, y, w, h);
    };

    // ---- Far wall of the shaft (slow parallax): brickwork, a grand arch, drains.
    const [back, b] = mk(W, BACK_H);
    F(b, 0, 0, W, BACK_H, zc.bg);
    for (let r = 0; r < BACK_H / 8; r++) {
      for (let c = -1; c < W / 16 + 1; c++) {
        const x = c * 16 + (r & 1) * 8;
        const y = r * 8;
        const h = hash2(r * 31 + 7, c + 50);
        if (h % 7 === 0) F(b, x + 1, y + 1, 15, 7, zc.bgHi);
        else if (h % 11 === 0) F(b, x + 1, y + 1, 15, 7, zc.far);
        else if (this.dmg && h % 10 === 1) this.fillA(x + 1, y + 1, 15, 7, zc.line, 0.2, b);
        if (h % 13 === 3) {
          F(b, x + 5, y + 3, 3, 1, zc.line); // hairline crack
          F(b, x + 7, y + 4, 2, 1, zc.line);
          F(b, x + 8, y + 5, 1, 2, zc.line);
        }
        if (h % 17 === 5) {
          F(b, x + 3, y + 1, 5, 1, zc.moss); // moss creeping along the mortar
          F(b, x + 4, y + 2, 2, 1, zc.moss);
        }
      }
      F(b, 0, r * 8, W, 1, zc.line);
      for (let x = (r & 1) * 8; x < W; x += 16) F(b, x, r * 8, 1, 8, zc.line);
    }
    // Grand arched side tunnel with iron bars and a slimy sill.
    this.arch(b, 80, 28, 48, 64, zc.bgHi);
    this.arch(b, 80, 28, 46, 64, zc.far);
    for (let i = 0; i < 9; i++) F(b, 57 + i * 5 + (i > 4 ? 1 : 0), 30 + (i === 4 ? 0 : 3), 2, 2, zc.bgHi); // keystones
    this.arch(b, 80, 32, 38, 60, zc.line);
    this.arch(b, 80, 44, 22, 48, zc.deep);
    F(b, 69, 74, 22, 1, zc.far); // distant catwalk inside the tunnel
    F(b, 69, 70, 22, 1, zc.far);
    for (let x = 71; x < 91; x += 6) F(b, x, 70, 1, 4, zc.far);
    for (let x = 65; x <= 95; x += 6) {
      const top = 32 + Math.round(19 - Math.sqrt(Math.max(0, 361 - (x - 80) ** 2)));
      F(b, x, top, 1, 92 - top, zc.bg);
    }
    F(b, 61, 58, 38, 1, zc.bg);
    F(b, 54, 92, 52, 3, zc.bgHi);
    F(b, 54, 95, 52, 1, zc.line);
    F(b, 55, 92, 50, 1, zc.hint);
    for (const [x, len] of [[66, 16], [67, 9], [90, 11], [98, 6]]) F(b, x, 96, 1, len, zc.moss);
    F(b, 66, 112, 1, 2, zc.glow);
    // Round drains with weeping slime stains.
    for (const [cx, cy, r] of [[128, 150, 8], [28, 172, 6]]) {
      this.disc(b, cx, cy, r, zc.bgHi);
      this.disc(b, cx, cy, r - 1, zc.far);
      this.disc(b, cx, cy, r - 2, zc.deep);
      for (let x = cx - r + 3; x < cx + r - 1; x += 3) F(b, x, cy - r + 2, 1, r * 2 - 3, zc.far);
      F(b, cx - 1, cy + r, 2, 14, zc.moss);
      F(b, cx, cy + r + 14, 1, 5, zc.moss);
      F(b, cx - 1, cy + r - 1, 2, 1, zc.glow);
    }

    // ---- Mid layer (faster parallax): fat pipes, catwalks, chains, a lantern.
    const [mid, m] = mk(W, MID_H);
    for (const [px, pw] of [[30, 7], [118, 9]]) {
      F(m, px, 0, pw, MID_H, zc.line);
      F(m, px + 1, 0, 1, MID_H, zc.hint);
      F(m, px + pw - 1, 0, 1, MID_H, zc.deep);
      for (const fy of [20, 148]) {
        F(m, px - 1, fy, pw + 2, 5, zc.line);
        F(m, px - 1, fy, pw + 2, 1, zc.hint);
        F(m, px - 1, fy + 4, pw + 2, 1, zc.deep);
        F(m, px + 1, fy + 2, 1, 1, zc.hint);
        F(m, px + pw - 2, fy + 2, 1, 1, zc.hint);
      }
    }
    // Valve wheel on the right-hand pipe.
    this.disc(m, 122, 196, 5, zc.line);
    this.disc(m, 122, 196, 3, zc.far);
    F(m, 117, 196, 11, 1, zc.hint);
    F(m, 122, 191, 1, 11, zc.hint);
    // Catwalk slung between the pipes, with railing and brackets.
    F(m, 37, 100, 81, 3, zc.line);
    F(m, 37, 100, 81, 1, zc.hint);
    F(m, 37, 91, 81, 1, zc.line);
    for (let x = 40; x < 118; x += 11) F(m, x, 91, 1, 9, zc.line);
    for (let i = 0; i < 6; i++) {
      F(m, 37 + i, 103 + i, 2, 1, zc.line);
      F(m, 116 - i, 103 + i, 2, 1, zc.line);
    }
    for (let i = 0; i < 7; i++) F(m, 70, 103 + i * 2, 1, 1, zc.hint); // hanging chain
    F(m, 69, 117, 3, 2, zc.line);
    // Caged lantern glowing under the catwalk.
    F(m, 96, 103, 1, 4, zc.line);
    F(m, 94, 107, 5, 6, zc.line);
    F(m, 95, 108, 3, 4, zc.glow);
    F(m, 96, 109, 1, 2, this.col('white'));
    this.fillA(92, 105, 9, 10, zc.glow, 0.1, m);
    this.fillA(89, 102, 15, 16, zc.glow, 0.06, m);
    // Lower gantry from the left wall, with a ladder dropping away.
    F(m, 0, 226, 30, 3, zc.line);
    F(m, 0, 226, 30, 1, zc.hint);
    F(m, 0, 218, 30, 1, zc.line);
    for (let x = 9; x < 30; x += 9) F(m, x, 218, 1, 8, zc.line);
    F(m, 14, 229, 1, 27, zc.line);
    F(m, 20, 229, 1, 27, zc.line);
    for (let y = 232; y < MID_H; y += 4) F(m, 14, y, 7, 1, zc.line);
    F(m, 14, 0, 1, 12, zc.line);
    F(m, 20, 0, 1, 12, zc.line);
    for (let y = 0; y < 12; y += 4) F(m, 14, y, 7, 1, zc.line);

    // ---- Flanking masonry outside the shaft walls (x = 0 touches the wall).
    const [flank, f] = mk(FLANK_W, FLANK_H);
    F(f, 0, 0, FLANK_W, FLANK_H, zc.flank);
    for (let r = 0; r < FLANK_H / 8; r++) {
      for (let c = -1; c < FLANK_W / 16 + 1; c++) {
        const x = c * 16 + (r & 1) * 8;
        const y = r * 8;
        const h = hash2(r * 13 + 3, c + 90);
        if (h % 5 === 0) F(f, x + 1, y + 1, 15, 7, zc.flankHi);
        else if (h % 7 === 0) F(f, x + 1, y + 1, 15, 7, zc.flankLo);
        if (this.dmg && h % 3 === 0) this.fillA(x + 1, y + 1, 15, 7, zc.flankHi, 0.2, f);
        if (h % 4 === 1) F(f, x + 1, y + 1, 15, 1, zc.flankHi); // chipped top edge catches light
        if (h % 19 === 2) {
          F(f, x + 4, y + 2, 1, 3, zc.flankLo);
          F(f, x + 5, y + 4, 3, 1, zc.flankLo);
        }
        if (h % 11 === 4) {
          F(f, x + 2, y + 1, 6, 1, zc.wallMoss);
          F(f, x + 3, y + 2, 3, 1, zc.wallMoss);
        }
      }
      F(f, 0, r * 8, FLANK_W, 1, zc.flankLo);
      for (let x = (r & 1) * 8; x < FLANK_W; x += 16) F(f, x, r * 8, 1, 8, zc.flankLo);
    }
    // Deep horizontal main running into the shaft wall.
    F(f, 0, 58, FLANK_W, 9, zc.fPipe);
    F(f, 0, 59, FLANK_W, 1, zc.fPipeHi);
    F(f, 0, 65, FLANK_W, 2, zc.flankLo);
    for (const x of [8, 56]) {
      F(f, x, 56, 4, 13, zc.fPipe);
      F(f, x, 56, 1, 13, zc.fPipeHi);
      F(f, x + 3, 56, 1, 13, zc.flankLo);
    }
    this.fillA(0, 67, FLANK_W, 2, 'ink', 0.3, f);
    // Vertical riser with flanged joints, crossing in front of the main.
    F(f, 22, 0, 9, FLANK_H, zc.fPipe);
    F(f, 23, 0, 2, FLANK_H, zc.fPipeHi);
    F(f, 29, 0, 2, FLANK_H, zc.flankLo);
    for (const y of [26, 130]) {
      F(f, 20, y, 13, 5, zc.fPipe);
      F(f, 20, y, 13, 1, zc.fPipeHi);
      F(f, 20, y + 4, 13, 1, zc.flankLo);
    }
    this.fillA(31, 0, 2, FLANK_H, 'ink', 0.25, f);
    // Arched alcove with bars and a glowing slime pool.
    this.arch(f, 62, 84, 30, 40, zc.flankHi);
    this.arch(f, 62, 87, 24, 37, zc.deep);
    for (let x = 53; x <= 71; x += 6) F(f, x, 90, 1, 30, zc.flankLo);
    F(f, 46, 124, 32, 3, zc.flankHi);
    F(f, 46, 127, 32, 1, zc.flankLo);
    F(f, 51, 121, 22, 3, zc.glow);
    F(f, 53, 120, 8, 1, this.col('foam'));
    F(f, 62, 111, 1, 10, zc.glow);
    for (let i = 0; i < 4; i++) this.fillA(51 - i * 2, 117 - i * 4, 22 + i * 4, 4, zc.glow, 0.2 - i * 0.045, f);
    for (const [x, len] of [[50, 9], [58, 5], [69, 12]]) F(f, x, 128, 1, len, zc.wallMoss);
    // Small barred drain with a weeping trickle.
    this.disc(f, 81, 170, 6, zc.flankHi);
    this.disc(f, 81, 170, 4, zc.deep);
    F(f, 79, 166, 1, 9, zc.flankLo);
    F(f, 83, 166, 1, 9, zc.flankLo);
    F(f, 81, 175, 1, 26, zc.glow);
    this.fillA(80, 175, 3, 26, zc.glow, 0.14, f);
    // Rusty service ladder.
    F(f, 40, 140, 1, FLANK_H - 140, zc.fPipe);
    F(f, 46, 140, 1, FLANK_H - 140, zc.fPipe);
    for (let y = 142; y < FLANK_H; y += 5) F(f, 40, y, 7, 1, zc.fPipe);
    F(f, 40, 0, 1, 20, zc.fPipe);
    F(f, 46, 0, 1, 20, zc.fPipe);
    for (let y = 2; y < 20; y += 5) F(f, 40, y, 7, 1, zc.fPipe);
    // Contact shadow where the masonry meets the shaft wall.
    this.fillA(0, 0, 2, FLANK_H, 'ink', 0.45, f);
    this.fillA(2, 0, 2, FLANK_H, 'ink', 0.2, f);

    // ---- Shaft wall strip (x = 7 is the inner face).
    const [wall, w] = mk(WALL, WALL_TILE_H);
    F(w, 0, 0, WALL, WALL_TILE_H, zc.wall);
    for (let r = 0; r < WALL_TILE_H / 8; r++) {
      const y = r * 8;
      const h = hash2(r, 311);
      const joint = r & 1 ? 2 : 5;
      F(w, 0, y + 1, WALL, 1, zc.wallHi);
      if (h % 4 === 0 && !this.dmg) this.fillA(0, y + 2, WALL, 6, zc.wallDark, 0.3, w);
      F(w, 0, y, WALL, 1, zc.wallLine);
      F(w, joint, y, 1, 8, zc.wallLine);
      if (h % 3 === 1) {
        F(w, 5, y + 2, 2, 1, zc.wallMoss);
        F(w, 6, y + 3, 1, 2, zc.wallMoss);
      }
      if (h % 5 === 2) F(w, 1, y + 4, 2, 1, zc.wallLine);
    }
    F(w, WALL - 1, 0, 1, WALL_TILE_H, zc.wallDark);
    F(w, 0, 0, 1, WALL_TILE_H, zc.wallDark);

    this.tiles = { key: zc.key, back, mid, flank, wall };
  }

  /** Repeat `img` vertically at `x`, scrolled by `par` pixels, covering the view. */
  tileV(img, x, par, H) {
    for (let y = -mod(par, img.height) - img.height; y < H + 4; y += img.height) {
      if (y + img.height > -4) this.ctx.drawImage(img, x, y);
    }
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

  /** 3x5 bitmap text. align: 0 left, 0.5 centre, 1 right. outline: full ink border. */
  text(str, x, y, color, { scale = 1, align = 0, shadow = true, outline = false } = {}) {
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
    const ink = this.col('ink');
    if (outline) {
      for (const [ox, oy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) pass(ox, oy, ink);
      pass(1, 2, ink);
    } else if (shadow) pass(scale, scale, ink);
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
    if (this.fx.length > 500) return;
    this.fx.push({ kind: 'sq', x, y, vx, vy, life, max: life, color, size: 1, g: 0, drag: 0, ...o });
  }

  burst(x, y, n, color, speed, life, o = {}) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.6);
      this.part(x, y, Math.cos(a) * v, Math.sin(a) * v, life * (0.6 + Math.random() * 0.4), color, o);
    }
  }

  /** Expanding shockwave ring; `delay` staggers multi-ring pops. */
  shock(x, y, r, r1, life, color, delay = 0, thick = false) {
    this.fx.push({ kind: 'ring', x, y, r, r1, life: life + delay, max: life, color, thick });
  }

  popup(str, x, y, color, scale = 1) {
    const half = textWidth(str, scale) / 2 + 2;
    const cx = clamp(x, WALL + half, W - WALL - half);
    this.fx.push({ kind: 'text', str, x: cx, y, vx: 0, vy: -22, life: 1, max: 1, color, scale, g: 0, drag: 0 });
  }

  /** Comic-book combo callout that punches in big, then floats away. */
  callout(str, x, y, scale) {
    const half = textWidth(str, scale + 1) / 2 + 3;
    const cx = clamp(x, WALL + half, W - WALL - half);
    this.fx.push({ kind: 'callout', str, x: cx, y, vx: 0, vy: -9, life: 1.1, max: 1.1, scale, g: 0, drag: 0 });
  }

  addShake(n) {
    this.shake = Math.max(this.shake, this.calm ? n * 0.25 : n);
  }

  /** React to a game event with visual juice. */
  onEvent(e) {
    const R = Math.random;
    switch (e.t) {
      case 'fart':
        for (let i = 0; i < (e.mega ? 12 : 7); i++) {
          this.part(e.x, e.y - R() * 4, -e.dir * (10 + R() * 30), -4 - R() * 14, 0.4 + R() * 0.5, R() < 0.5 ? 'puff' : 'puffDark', { size: R() < 0.4 ? 3 : 2, drag: 2.5, g: -20 });
        }
        this.shock(e.x + e.dir * 12, e.y - 3, 2, e.mega ? 9 : 6, 0.14, 'mint');
        if (e.mega) this.addShake(1);
        break;
      case 'jump':
        for (let i = 0; i < 4; i++) this.part(e.x + (R() - 0.5) * 8, e.y - 1, (R() - 0.5) * 40, -R() * 14, 0.25 + R() * 0.15, 'dust');
        break;
      case 'land':
        for (let i = 0; i < 6; i++) this.part(e.x + (R() - 0.5) * 8, e.y - 1, (i % 2 ? 1 : -1) * (14 + R() * 34), -R() * 10, 0.25 + R() * 0.2, 'dust', { drag: 3 });
        break;
      case 'bounce':
        this.shock(e.x, e.y, 5, e.boost ? 19 : 13, 0.25, 'bubble');
        this.shock(e.x, e.y, 3, e.boost ? 13 : 9, 0.2, 'white', 0.05);
        this.burst(e.x, e.y, 7, 'white', 55, 0.3);
        for (let i = 0; i < 4; i++) this.micro(e.x + (R() - 0.5) * 12, e.y + 4, (R() - 0.5) * 30, 10 + R() * 20);
        this.addShake(e.boost ? 1.6 : 1.1);
        break;
      case 'trap':
        this.shock(e.x, e.y, 15, 8, 0.2, 'white');
        this.shock(e.x, e.y, 20, 9, 0.24, 'mint', 0.04);
        this.burst(e.x, e.y, 6, 'bubble', 42, 0.3);
        this.addShake(0.9);
        break;
      case 'pop': {
        if (!e.enemy) {
          this.shock(e.x, e.y, 4, 12, 0.28, 'bubble');
          this.burst(e.x, e.y, 6, 'bubble', 70, 0.4, { g: 120 });
          for (let i = 0; i < 3; i++) this.micro(e.x + (R() - 0.5) * 8, e.y, (R() - 0.5) * 40, -R() * 30);
          break;
        }
        const big = Math.min(e.combo, 5);
        // Multi-ring shockwave: white core, bubble-green body, mint echo.
        this.shock(e.x, e.y, 4, TUNE.CHAIN_R, 0.3, 'white', 0, true);
        this.shock(e.x, e.y, 3, TUNE.CHAIN_R * 0.8, 0.32, 'bubble', 0.05);
        this.shock(e.x, e.y, 2, TUNE.CHAIN_R * 0.58, 0.36, 'gold', 0.1);
        if (big >= 2) this.shock(e.x, e.y, 6, TUNE.CHAIN_R + 4 + big * 2, 0.4, 'mint', 0.14);
        this.burst(e.x, e.y, 10, 'bubble', 75, 0.4, { g: 120 });
        this.burst(e.x, e.y, 6 + big, 'gold', 95, 0.5, { g: 160 });
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + 0.4;
          this.fx.push({ kind: 'ray', x: e.x + Math.cos(a) * 7, y: e.y + Math.sin(a) * 7, vx: Math.cos(a) * 90, vy: Math.sin(a) * 90, life: 0.16, max: 0.16, color: i % 2 ? 'white' : 'gold', g: 0, drag: 5 });
        }
        for (let i = 0; i < 5; i++) this.micro(e.x + (R() - 0.5) * 14, e.y + (R() - 0.5) * 10, (R() - 0.5) * 50, -10 - R() * 30);
        this.popup(`+${e.pts}`, e.x, e.y - 4, e.mult >= 2 ? 'gold' : 'text');
        if (e.mult >= 2) {
          this.callout(`${e.mult}x!`, e.x, e.y - 24, e.mult >= 5 ? 3 : 2);
          if (!this.calm) this.flash = e.mult >= 5 ? 0.09 : 0.05;
        }
        this.addShake(1.4 + big * 0.7);
        break;
      }
      case 'fizz':
        this.burst(e.x, e.y, 4, 'bubble', 24, 0.25);
        this.micro(e.x, e.y, 0, -12);
        break;
      case 'clink':
        this.burst(e.x, e.y, 6, 'white', 60, 0.2);
        this.shock(e.x, e.y, 2, 8, 0.15, 'white');
        break;
      case 'breakfree':
        this.shock(e.x, e.y, 4, 16, 0.3, 'red', 0, true);
        this.burst(e.x, e.y, 10, 'red', 80, 0.4);
        this.popup('ANGRY!', e.x, e.y - 14, 'red');
        this.addShake(1.5);
        break;
      case 'pickup':
        this.burst(e.x, e.y, 8, 'gold', 60, 0.4);
        this.shock(e.x, e.y, 3, 11, 0.22, 'gold');
        this.popup(e.pts ? `+${e.pts}` : PICKUP_LABEL[e.kind] || '', e.x, e.y - 8, 'gold');
        break;
      case 'nova':
        this.addShake(3);
        this.shock(e.x, e.y, 6, e.r, 0.34, 'bubble', 0, true);
        this.shock(e.x, e.y, 4, e.r * 0.85, 0.28, 'mint', 0.05);
        this.burst(e.x, e.y, 16, 'bubble', 95, 0.45);
        this.burst(e.x, e.y, 8, 'mint', 75, 0.38);
        break;
      case 'hype':
        this.burst(e.x, e.y, 8, 'mint', 55, 0.32);
        this.popup('SPEED UP!', e.x, e.y - 10, 'mint');
        break;
      case 'hurt':
        this.addShake(5);
        this.burst(e.x, e.y, 12, 'red', 90, 0.5, { g: 200 });
        this.burst(e.x, e.y, 6, 'pink', 70, 0.5, { g: 200 });
        this.shock(e.x, e.y, 4, 18, 0.25, 'red', 0, true);
        break;
      case 'splash':
        for (let i = 0; i < 16; i++) this.part(e.x + (R() - 0.5) * 16, e.y, (R() - 0.5) * 80, -60 - R() * 90, 0.7, R() < 0.5 ? 'sludgeMid' : 'sludgeHi', { g: 320, size: 2 });
        this.shock(e.x, e.y, 4, 20, 0.3, 'sludgeHi');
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

  /** Tiny trailing micro-bubble. */
  micro(x, y, vx = 0, vy = -10) {
    if (this.fx.length > 500) return;
    const life = 0.45 + Math.random() * 0.5;
    this.fx.push({ kind: 'mb', x, y, vx, vy, life, max: life, color: Math.random() < 0.5 ? 'bubble' : 'mint', size: Math.random() < 0.45 ? 3 : 1, g: -34, drag: 2.4 });
  }

  /** Verlet-ish ribbon physics for the pig's two bandana tails. */
  updateTails(dt, p) {
    const ax = p.x - p.face * 6;
    const ay = p.y - 9;
    const far = Math.hypot(this.tails[0][0].x - ax, this.tails[0][0].y - ay) > 40;
    for (let r = 0; r < 2; r++) {
      const pts = this.tails[r];
      pts[0].x = ax;
      pts[0].y = ay + r;
      for (let i = 1; i < TAIL_N; i++) {
        const q = pts[i];
        const prev = pts[i - 1];
        if (!this.tailsLive || far) {
          q.x = prev.x - p.face * 1.1;
          q.y = prev.y + 0.5;
          continue;
        }
        // A light breeze behind the pig, gravity, and a flutter that travels down the ribbon.
        q.x += (-p.face * 16 + Math.sin(this.t * 13 + i * 1.3 + r * 2.1) * 9) * dt;
        q.y += (14 + r * 9 + Math.cos(this.t * 10 + i * 1.6 + r) * 13) * dt;
        const dx = q.x - prev.x;
        const dy = q.y - prev.y;
        const d = Math.hypot(dx, dy) || 1;
        const seg = 1.1;
        if (d > seg) {
          q.x = prev.x + (dx / d) * seg;
          q.y = prev.y + (dy / d) * seg;
        }
      }
    }
    this.tailsLive = true;
  }

  /** Advance particles and spawn continuous effects for the visible scene. */
  update(dt, game) {
    this.t += dt;
    const R = Math.random;
    this.shake = Math.max(0, this.shake - dt * 15);
    this.flash = Math.max(0, (this.flash || 0) - dt);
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
      if (f.sway) f.x += Math.sin(this.t * 3 + f.sway) * 7 * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
    }
    if (!game) return;
    const p = game.player;
    const top = game.camY;
    const bottom = top + this.viewH;
    this.updateTails(dt, p);

    if (game.state === 'play') {
      if (p.chili > 0) {
        for (let i = 0; i < 3; i++) this.part(p.x + (R() - 0.5) * 8, p.y, (R() - 0.5) * 30, 60 + R() * 80, 0.3 + R() * 0.2, R() < 0.5 ? 'fire' : R() < 0.5 ? 'gold' : 'puff', { size: 2 });
      } else if (p.beans > 0 && R() < dt * 14) {
        this.part(p.x + (R() - 0.5) * 12, p.y - R() * 12, 0, -14, 0.4, 'gold');
      }
      if (p.hype > 0 && R() < dt * 18) {
        this.part(p.x - p.face * 5 + (R() - 0.5) * 6, p.y - 3 - R() * 9, -p.vx * 0.2, -10, 0.28, R() < 0.5 ? 'mint' : 'gold');
      }
    }

    // Trailing micro-bubbles: a stream behind fresh shots, the odd one under floaters.
    for (const b of game.bubbles) {
      if (b.shootT > 0) {
        if (R() < dt * 45) this.micro(b.x - Math.sign(b.vx) * b.r, b.y + (R() - 0.5) * b.r, -b.vx * 0.15, (R() - 0.5) * 12);
      } else if (R() < dt * 1.6) {
        this.micro(b.x + (R() - 0.5) * b.r, b.y + b.r, 0, 4);
      }
    }

    // Dripping pipes and steam vents on the side walls.
    for (const row of game.world.rows) {
      if (row.y < top - 20 || row.y > bottom + 20) continue;
      for (const d of row.decor) {
        const edge = d.side < 0 ? WALL : W - WALL;
        if (d.kind === 'pipe' && R() < dt * 0.9) {
          this.part(edge - d.side * 6, d.y + 6, 0, 10, 1.2, 'water', { g: 260, tall: 2 });
        } else if (d.kind === 'vent' && (this.t + (row.i % 7) * 0.6) % 3.2 < 0.9 && R() < dt * 26) {
          this.part(edge - d.side * 2, d.y + 2 + R() * 4, -d.side * (30 + R() * 30), -6 - R() * 12, 0.5 + R() * 0.4, 'steam', { size: R() < 0.5 ? 2 : 3, drag: 2.2, g: -30, soft: true });
        }
      }
    }

    // Sludge: vapour wisps curl off the surface, thicker as it closes on the pig.
    const gap = game.sludgeY - p.y;
    const danger = game.sludgeOn && game.state === 'play' ? clamp(1 - (gap - 14) / 70, 0, 1) : 0;
    this.danger += (danger - this.danger) * Math.min(1, dt * 6);
    if (game.sludgeY < bottom + 4 && !this.calm && R() < dt * (5 + this.danger * 16)) {
      const x = WALL + 3 + R() * (W - WALL * 2 - 6);
      this.part(x, game.sludgeY - 1, (R() - 0.5) * 8, -12 - R() * 16, 1.1 + R() * 0.9, R() < 0.3 ? 'foam' : 'sludgeHi', { size: R() < 0.5 ? 2 : 1, soft: true, sway: R() * 6 });
    }

    // Zone atmosphere motes.
    const mote = ZONES[game.zone].mote;
    if (R() < dt * 5 && !this.calm) {
      const x = WALL + 2 + R() * (W - WALL * 2 - 4);
      const y = top + R() * this.viewH;
      if (mote === 'drip') this.part(x, top - 2, 0, 90, 1.6, 'water', { g: 120, tall: 2 });
      else if (mote === 'steam') this.part(x, bottom, (R() - 0.5) * 10, -28, 1.8, 'steam', { size: 2, soft: true });
      else if (mote === 'sparkle') this.part(x, y, 0, 0, 0.35, 'gold');
      else if (mote === 'wind') this.part(x, bottom, 0, -220, 0.9, 'accent', { size: 1, tall: 5 });
      else this.part(x, y, (R() - 0.5) * 8, -10, 1.6, 'accent', { soft: true });
    }
  }

  // ------------------------------------------------------------------ draw
  /** Render one frame. opts: { title: bool, best: number } */
  draw(game, opts = {}) {
    const ctx = this.ctx;
    const H = this.viewH;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1;
    const cam = Math.round(game.camY);
    const m = Math.max(0, -(cam + H * 0.5) / PX_PER_M);
    const zc = this.zoneCols(m);
    this.zc = zc;
    if (!this.tiles || this.tiles.key !== zc.key) this.buildTiles(zc);
    ctx.fillStyle = zc.line;
    ctx.fillRect(0, 0, this.viewW, H);

    let ox = 0;
    let oy = 0;
    if (this.shake >= 0.5) {
      ox = Math.round((Math.random() * 2 - 1) * this.shake * 0.7);
      oy = Math.round((Math.random() * 2 - 1) * this.shake * 0.7);
    }
    ctx.translate(this.offX + ox, oy);
    const L = -this.offX - 4; // visible extent in shaft coordinates, with shake margin
    const Rr = W + this.offX + 4;

    this.drawBackdrop(cam, H);
    this.drawFlanks(game, cam, H, zc, L, Rr);
    this.drawWalls(game, cam, H);
    this.drawPlatforms(game, cam, H, zc);
    for (const pk of game.pickups) this.drawPickup(pk, cam);
    for (const e of game.enemies) this.drawEnemy(e, e.x, e.y - cam, false);
    for (const b of game.bubbles) this.drawBubble(b, cam);
    this.drawPig(game, cam);
    this.drawFx(cam);
    this.drawSludge(game, cam, H, L, Rr);
    if (this.flash > 0) this.fillA(L, -4, Rr - L, H + 8, 'white', 0.1);

    ctx.setTransform(1, 0, 0, 1, this.offX, 0);
    if (opts.title) this.drawLogo(H);
    else this.drawHud(game, H, opts);
    this.drawBanner(H, zc);

    // Blit the logical buffer to the screen at a whole-number scale.
    const out = this.out;
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.imageSmoothingEnabled = false;
    out.drawImage(this.buf, this.blitX, 0, this.viewW * this.k, H * this.k);
  }

  drawBackdrop(cam, H) {
    const ctx = this.ctx;
    const t = this.t;
    this.tileV(this.tiles.back, 0, Math.floor(cam * 0.3), H);
    const par = Math.floor(cam * 0.6);
    this.tileV(this.tiles.mid, 0, par, H);

    // Water beading on the mid-layer pipes and falling away.
    ctx.fillStyle = this.col('water');
    for (const [dx, dy, phase] of DRIPS) {
      for (let y = dy - mod(par, MID_H) - MID_H; y < H; y += MID_H) {
        if (y < -80) continue;
        const cyc = (t * 0.45 + phase) % 1;
        if (cyc < 0.3) ctx.fillRect(dx, y, 1, cyc < 0.15 ? 1 : 2);
        else {
          const u = (cyc - 0.3) / 0.7;
          const fall = Math.round(u * u * 64);
          if (u < 0.94) ctx.fillRect(dx, y + fall, 1, 2);
          else {
            ctx.fillRect(dx - 1, y + 62, 1, 1);
            ctx.fillRect(dx + 1, y + 62, 1, 1);
          }
        }
      }
    }

    // Shafts of eerie manhole moonlight slanting down the sewer, with steam haze.
    for (let i = 0; i < 2; i++) {
      const sway = this.calm ? 0 : Math.sin(t * 0.25 + i * 2.2) * 5;
      const x0 = 58 + i * 66 + sway - mod(cam * 0.08, 40) + 20;
      const bw = 15 + i * 7;
      const a = 0.07 + 0.02 * Math.sin(t * 0.8 + i * 1.7);
      for (let y = -4; y < H + 4; y += 4) {
        const x = Math.round(x0 - y * 0.3);
        this.fillA(x, y, bw, 4, 'moon', a);
        if (!this.dmg) this.fillA(x + 4, y, bw - 9, 4, 'moon', a * 0.8);
      }
    }
    if (!this.dmg && !this.calm) {
      for (let i = 0; i < 4; i++) {
        const h = hash2(i, 41);
        const hx = mod((h % 200) + t * (4 + (h % 5)), W + 80) - 60;
        const hy = mod((h >>> 8) % 400 - cam * 0.45, H + 60) - 30;
        this.fillA(hx, hy, 46, 5, 'steam', 0.035);
        this.fillA(hx + 8, hy - 3, 30, 11, 'steam', 0.03);
      }
    }
  }

  drawFlanks(game, cam, H, zc, L, Rr) {
    if (this.offX <= 0) return;
    const ctx = this.ctx;
    const tile = this.tiles.flank;
    for (let x = W; x < Rr; x += FLANK_W) this.tileV(tile, x, cam, H);
    ctx.save();
    ctx.scale(-1, 1);
    for (let x = 0; x < -L; x += FLANK_W) this.tileV(tile, x, cam, H);
    ctx.restore();

    // Glints sliding down the slime trickles.
    ctx.fillStyle = this.col('foam');
    for (let x = 0; x < this.offX + 4; x += FLANK_W) {
      for (let y = -mod(cam, FLANK_H) - FLANK_H; y < H; y += FLANK_H) {
        for (const [tx, ty, len] of TRICKLES) {
          const u = (this.t * 0.6 + tx * 0.13 + x * 0.01) % 1;
          const gy = y + ty + Math.floor(u * len);
          ctx.fillRect(W + x + tx, gy, 1, 2);
          ctx.fillRect(-1 - x - tx, gy, 1, 2);
        }
      }
    }

    // The masonry sinks into darkness away from the shaft.
    const bands = this.dmg ? [[36, 0.2], [84, 0.4], [150, 0.7]] : [[14, 0.12], [34, 0.13], [60, 0.14], [92, 0.15], [130, 0.16], [176, 0.17], [232, 0.18]];
    for (const [d, a] of bands) {
      if (W + d >= Rr) break;
      this.fillA(W + d, -4, Rr - W - d, H + 8, 'ink', a);
      this.fillA(L, -4, -d - L, H + 8, 'ink', a);
    }

    // Ambient sludge-light seeping up the stonework beside the shaft.
    const sy = Math.round(game.sludgeY - cam);
    if (sy < H + 30) {
      const pulse = 0.75 + 0.25 * Math.sin(this.t * 2.4);
      for (let i = 0; i < 4; i++) {
        const w = 22 - i * 5;
        const a = (0.035 + i * 0.022) * pulse * (1 + this.danger);
        const gy = sy - 26 + i * 7;
        this.fillA(W, gy, Math.min(w, Rr - W), H + 8 - gy, 'sludgeMid', a);
        this.fillA(Math.max(L, -w), gy, Math.min(w, -L), H + 8 - gy, 'sludgeMid', a);
      }
    }
  }

  drawWalls(game, cam, H) {
    const ctx = this.ctx;
    const tile = this.tiles.wall;
    this.tileV(tile, 0, cam, H);
    ctx.save();
    ctx.translate(W, 0);
    ctx.scale(-1, 1);
    this.tileV(tile, 0, cam, H);
    ctx.restore();
    // Soft shadow the walls cast into the shaft.
    this.fillA(WALL, -4, 2, H + 8, 'ink', 0.28);
    this.fillA(W - WALL - 2, -4, 2, H + 8, 'ink', 0.28);

    for (const row of game.world.rows) {
      for (const d of row.decor) {
        const y = d.y - cam;
        if (y < -12 || y > H + 4) continue;
        const left = d.side < 0;
        if (d.kind === 'pipe') {
          const x = left ? WALL - 1 : W - WALL - 7;
          this.rect(x, y, 8, 6, 'pipe');
          this.rect(x, y + 1, 8, 1, 'pipeHi');
          this.rect(x, y + 5, 8, 1, 'pipeDark');
          this.rect(x, y, 8, 1, 'pipeDark');
          const rim = left ? x + 6 : x;
          this.rect(rim, y - 1, 2, 8, 'pipe');
          this.rect(rim, y - 1, 2, 1, 'pipeHi');
          this.rect(rim, y + 6, 2, 1, 'pipeDark');
          this.rect(left ? rim + 1 : rim, y, 1, 6, 'pipeDark');
          this.rect(left ? x + 2 : x + 5, y + 2, 1, 1, 'rust');
          this.rect(left ? rim : rim + 1, y + 6, 1, 1, 'water');
        } else {
          const x = left ? WALL - 2 : W - WALL - 1;
          this.rect(x, y - 1, 3, 10, 'pipeDark');
          for (let s = 0; s < 4; s++) this.rect(x, y + s * 2, 3, 1, 'pipe');
          this.rect(left ? x + 2 : x, y - 1, 1, 10, 'pipeHi');
        }
      }
    }
  }

  drawPlatforms(game, cam, H, zc) {
    for (const row of game.world.rows) {
      const y = row.y - cam;
      if (y < -10 || y > H + 4) continue;
      for (const p of row.platforms) {
        const style = p.floor ? 3 : hash2(row.i * 7 + 1, p.x) % 3;
        this.drawPlatform(p.x, y, p.w, style, zc, row.i);
      }
    }
  }

  /** style 0: rusted iron grate, 1: mossy brick ledge, 2: sewer pipe, 3: the floor gantry. */
  drawPlatform(x, y, w, style, zc, seed) {
    const ctx = this.ctx;
    const F = (c, fx, fy, fw, fh) => {
      ctx.fillStyle = c;
      ctx.fillRect(fx, fy, fw, fh);
    };
    const ink = this.col('ink');
    this.fillA(x + 1, y + 6, w - 1, 2, 'ink', 0.3); // drop shadow on the far wall
    if (style === 1) {
      F(zc.plat, x, y, w, 5);
      F(zc.platHi, x, y, w, 1);
      F(zc.platDark, x, y + 3, w, 1);
      for (let i = x + 4; i < x + w - 1; i += 8) {
        F(zc.platDark, i, y + 1, 1, 2);
        F(zc.platDark, i - 4 < x ? x : i - 4, y + 4, 1, 1);
      }
      F(zc.wallDark, x, y + 5, w, 1);
      F(zc.wallDark, x, y + 1, 1, 4);
      F(zc.wallDark, x + w - 1, y + 1, 1, 4);
      F(ink, x + 1, y + 6, w - 2, 1);
      // Moss carpet on top, tufts hanging off the lip.
      for (let i = x; i < x + w; i++) {
        const h = hash2(i, seed);
        if (h % 3) F(zc.mossTop, i, y, 1, 1);
        if (h % 5 === 0) F(zc.mossTop, i, y + 1, 1, 1);
        if (h % 7 === 0) F(zc.wallMoss, i, y + 6, 1, 1 + (h % 2));
        if (h % 11 === 0) F(zc.mossTop, i, y - 1, 1, 1);
      }
      return;
    }
    if (style === 2) {
      F(zc.plat, x + 1, y, w - 2, 6);
      F(zc.platHi, x + 1, y + 1, w - 2, 1);
      F(zc.platDark, x + 1, y + 4, w - 2, 1);
      F(zc.wallDark, x + 1, y + 5, w - 2, 1);
      for (let i = x + 13; i < x + w - 10; i += 16) {
        F(zc.platDark, i, y, 3, 6);
        F(zc.platHi, i, y, 3, 1);
        F(zc.wallDark, i + 2, y + 1, 1, 5);
      }
      for (const rx of [x, x + w - 3]) {
        F(zc.plat, rx, y - 1, 3, 8);
        F(zc.platHi, rx, y - 1, 3, 1);
        F(zc.platHi, rx, y, 1, 5);
        F(zc.wallDark, rx + 2, y, 1, 6);
        F(zc.wallDark, rx, y + 6, 3, 1);
      }
      F(this.col('rust'), x + 6 + (hash2(seed, 5) % Math.max(1, w - 12)), y + 3, 2, 1);
      F(ink, x + 1, y + 6, w - 2, 1);
      return;
    }
    // Iron grate (and the heavier floor gantry).
    const deep = style === 3;
    F(zc.plat, x, y, w, 4);
    F(zc.platHi, x, y, w, 1);
    for (let i = x + 2; i < x + w - 1; i += 3) F(zc.wallDark, i, y + 1, 1, 2);
    F(zc.platDark, x, y + 3, w, 1);
    F(zc.wallDark, x, y + 4, w, 1);
    F(zc.wallDark, x, y + 1, 1, 3);
    F(zc.wallDark, x + w - 1, y + 1, 1, 3);
    for (let i = x + 1; i < x + w - 2; i += deep ? 24 : 16) {
      F(zc.platDark, i, y + 5, 2, deep ? 4 : 2); // bolted truss feet
      F(zc.plat, i, y + 5, 1, 1);
    }
    F(zc.platDark, x + w - 3, y + 5, 2, deep ? 4 : 2);
    for (let i = 0; i < w; i += 5) {
      const h = hash2(x + i, seed + 9);
      if (h % 4 === 0) F(this.col('rust'), x + i, y + 3, 2, 1);
    }
    if (deep) {
      F(zc.platDark, x, y + 6, w, 2);
      F(zc.plat, x, y + 6, w, 1);
      F(ink, x, y + 8, w, 1);
      for (let i = 0; i < 7; i++) {
        F(zc.platDark, x + i, y + 8 + i, 2, 1); // braces into the shaft walls
        F(zc.platDark, x + w - 2 - i, y + 8 + i, 2, 1);
      }
    }
  }

  drawPickup(pk, cam) {
    const bob = pk.fixed ? Math.round(Math.sin(this.t * 4 + pk.x) * 1.5) : 0;
    if (!pk.fixed && pk.t > 7 && Math.floor(this.t * 12) % 2) return; // about to vanish
    const name = pk.kind === 'coin' ? (Math.floor(this.t * 6 + pk.x) % 4 === 3 ? 'coin2' : 'coin1') : pk.kind;
    const y = pk.y - cam + bob;
    this.sprite(name, pk.x, y);
    // Periodic twinkle so loot catches the eye.
    const tw = (this.t * 1.3 + pk.x * 0.37) % 1.6;
    if (tw < 0.18) {
      const sx = Math.round(pk.x) + 2;
      const sy = Math.round(y) - 7;
      this.rect(sx, sy - 1, 1, 3, 'white');
      this.rect(sx - 1, sy, 3, 1, 'white');
    }
  }

  drawEnemy(e, x, y, trapped) {
    const t = e.t ?? this.t;
    let name;
    if (trapped) name = ENEMY_TRAP[e.type][Math.floor(t * (e.panic ? 12 : 5)) % 2];
    else {
      name = ENEMY_ANIM[e.type][Math.floor(t * (e.type === 'bat' ? 8 : e.angry ? 9 : 6)) % 2];
      if (e.type === 'turtle' && e.shell > 0) name = Math.floor(t * 14) % 2 ? 'shell1' : 'shell2';
      if (e.type === 'slime') name = e.onGround && e.hopCd > 0.25 ? 'slime1' : 'slime2';
    }
    let sx = 1;
    let sy = 1;
    if (!trapped) {
      if (e.onGround) this.fillA(x - 5, y, 10, 1, 'ink', 0.3);
      if (e.type === 'slime') {
        // Squash before a hop, stretch in the air, jiggle on landing.
        const s = e.onGround ? (e.hopCd < 0.25 ? -0.18 : Math.sin(t * 5) * 0.05) : clamp(-e.vy / 600, -0.1, 0.22);
        sy += s;
        sx -= s * 0.8;
      } else if (e.type === 'rat' || e.type === 'roach') {
        y -= Math.floor(t * 12) % 2 && e.onGround ? 1 : 0; // scurry bob
      }
      if (e.angry && !this.calm) x += Math.floor(this.t * 24) % 2 ? 1 : 0; // furious jitter
    }
    this.sprite(name, x, y, { flip: e.dir < 0, variant: e.angry ? 'angry' : '', sx, sy });
    if (e.angry && !trapped && Math.floor(this.t * 6) % 2) this.sprite('anger', x + 5, y - 13);
  }

  drawBubble(b, cam) {
    const ctx = this.ctx;
    const t = this.t;
    const y = b.y - cam;
    const left = b.life - b.age;
    const fading = !b.enemy && left < 1;
    if (fading && Math.floor(t * 14) % 2) return;
    const panic = b.enemy && b.trapT < 2;
    if (b.enemy) {
      const wig = Math.round(Math.sin(t * (panic ? 30 : 11) + b.seed) * (panic ? 2 : 1));
      const hop = Math.round(Math.abs(Math.sin(t * (panic ? 16 : 6) + b.seed)) * 1.5);
      this.drawEnemy({ ...b.enemy, panic, t: t + b.seed, dir: Math.sin(t * 3 + b.seed) > 0 ? 1 : -1 }, b.x + wig, y + 8 - hop, true);
    }
    const phase = panic && Math.floor(t * 10) % 2 ? 3 : Math.floor(t * 7 + b.seed) % 6;
    const c = this.bubbleCanvas(b.r, phase);
    // Jelly: an idle breath, a decaying wobble after impacts, and a stretch while shot.
    const breathe = this.calm ? 0 : Math.sin(t * 6 + b.seed) * 0.06;
    const jelly = Math.sin(b.squash * 11) * b.squash * 0.3;
    const shoot = b.shootT > 0 ? Math.min(0.3, (Math.abs(b.vx) / TUNE.SHOOT_V) * 0.34) : 0;
    const shrink = fading ? 0.8 + left * 0.2 : 1;
    const dw = Math.max(3, Math.round(c.width * (1 + breathe + jelly + shoot) * shrink));
    const dh = Math.max(3, Math.round(c.height * (1 - breathe - jelly - shoot * 0.55) * shrink));
    ctx.drawImage(c, Math.round(b.x - dw / 2), Math.round(y - dh / 2), dw, dh);
    if (panic && Math.floor(t * 10) % 2) this.ring(b.x, y, b.r + 2, 'red');
  }

  drawPig(game, cam) {
    const p = game.player;
    const t = this.t;
    const over = game.state === 'over';
    const y = p.y - cam;
    if (p.onGround) this.fillA(p.x - 5, y, 11, 1, 'ink', 0.32);
    if (game.auto && !over) {
      // Beat-pulse ring: snaps tight on the beat, then breathes out.
      const pulse = game.beat.pulse;
      if (pulse > 0.05) this.ring(p.x, y - 7, 10 + (1 - pulse) * 7, pulse > 0.6 ? 'white' : 'bubble');
    }
    if (!over && p.inv > 0 && p.chili <= 0 && Math.floor(t * 20) % 2) return;

    // Bandana tails streaming behind the knot.
    const ctx = this.ctx;
    for (let r = 0; r < 2; r++) {
      const pts = this.tails[r];
      for (let i = 1; i < TAIL_N - r; i++) {
        ctx.fillStyle = this.col(i >= TAIL_N - 3 - r ? 'bandanaDark' : 'bandana');
        ctx.fillRect(Math.round(pts[i].x), Math.round(pts[i].y - cam), i < 5 ? 2 : 1, 1);
      }
    }

    let name;
    let bob = 0;
    if (over || p.inv > TUNE.INV - 0.4) name = 'pig_hurt';
    else if (p.fartT > 0) name = 'pig_fart';
    else if (!p.onGround) {
      const kick = Math.floor(t * 11) % 2;
      name = p.vy < 20 ? (kick ? 'pig_jump1' : 'pig_jump2') : kick ? 'pig_fall1' : 'pig_fall2';
    } else if (Math.abs(p.vx) > 12) {
      const step = Math.floor(t * 13) % 4;
      name = ['pig_walk1', 'pig_idle1', 'pig_walk2', 'pig_idle2'][step];
      bob = step % 2 ? 0 : 1;
    } else if (t % 3.1 < 0.12) name = 'pig_blink';
    else if (t % 4.7 > 4.1) name = Math.floor(t * 9) % 2 ? 'pig_sniff' : 'pig_idle1';
    else name = Math.floor(t * 2.5) % 2 ? 'pig_idle1' : 'pig_idle2';
    let sy = 1 + p.squash;
    let sx = 1 - p.squash * 0.7;
    if (!p.onGround) {
      const st = clamp(Math.abs(p.vy) / TUNE.MAX_FALL, 0, 1) * 0.1; // stretch with speed
      sy += st;
      sx -= st * 0.7;
    } else if (name.startsWith('pig_idle')) {
      sy += Math.sin(t * 2.5) * 0.025; // breathing
    }
    if (p.celebrate > 0 && p.onGround) {
      const c = Math.sin(t * 24) * 0.14 * Math.min(1, p.celebrate * 3);
      sy += c;
      sx -= c * 0.7;
    }
    const variant = !over && p.inv > TUNE.INV - 0.12 && p.chili <= 0 ? 'flash' : '';
    this.sprite(name, p.x, y + 1 - bob, { flip: p.face < 0, sx, sy, variant });
  }

  drawFx(cam) {
    const ctx = this.ctx;
    for (const f of this.fx) {
      const y = f.y - cam;
      if (f.kind === 'ring') {
        if (f.life > f.max) continue; // still waiting out its stagger delay
        const u = 1 - f.life / f.max;
        const r = f.r + (f.r1 - f.r) * (1 - (1 - u) * (1 - u));
        this.ring(f.x, y, r, f.color);
        if (f.thick && u < 0.6) this.ring(f.x, y, r - 1, f.color);
      } else if (f.kind === 'text') {
        if (f.life < 0.25 && Math.floor(this.t * 20) % 2) continue;
        this.text(f.str, f.x, y, f.color, { scale: f.scale, align: 0.5, outline: true });
      } else if (f.kind === 'callout') {
        this.drawCallout(f, y);
      } else if (f.kind === 'ray') {
        ctx.fillStyle = this.col(f.color);
        const n = Math.hypot(f.vx, f.vy) || 1;
        for (let i = 0; i < 4; i++) ctx.fillRect(Math.round(f.x - (f.vx / n) * i), Math.round(y - (f.vy / n) * i), 1, 1);
      } else if (f.kind === 'mb') {
        ctx.fillStyle = this.col(f.color);
        const x = Math.round(f.x);
        const yy = Math.round(y);
        if (f.size >= 3 && f.life > f.max * 0.3) {
          ctx.fillRect(x, yy - 1, 1, 1);
          ctx.fillRect(x - 1, yy, 1, 1);
          ctx.fillRect(x + 1, yy, 1, 1);
          ctx.fillRect(x, yy + 1, 1, 1);
        } else ctx.fillRect(x, yy, 1, 1);
      } else {
        const u = f.life / f.max;
        ctx.fillStyle = f.color === 'accent' ? this.zc.accent : this.col(f.color);
        const s = u < 0.35 ? Math.max(1, f.size - 1) : f.size;
        if (f.soft && !this.dmg) ctx.globalAlpha = Math.min(1, u * 1.6) * 0.7;
        ctx.fillRect(Math.round(f.x), Math.round(y), s, f.tall || s);
        ctx.globalAlpha = 1;
      }
    }
  }

  /** "3x!" — starburst, chunky outlined digits, punch-in scale and a colour strobe. */
  drawCallout(f, y) {
    const ctx = this.ctx;
    const age = f.max - f.life;
    if (f.life < 0.25 && Math.floor(this.t * 20) % 2) return;
    const scale = f.scale + (age < 0.07 ? 1 : 0); // lands oversized, then settles
    const h = 5 * scale;
    const cy = Math.round(y - (age < 0.14 ? 3 : 0));
    const burst = clamp(age / 0.12, 0, 1);
    if (age < 0.5) {
      const len = (5 + f.scale * 3) * burst;
      ctx.fillStyle = this.col(Math.floor(this.t * 16) % 2 ? 'gold' : 'white');
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const r0 = h * 0.5 + f.scale * 3 + 2;
        const n = Math.round(len * (i % 2 ? 0.55 : 1));
        for (let s = 0; s < n; s++) {
          ctx.fillRect(Math.round(f.x + Math.cos(a) * (r0 + s) * 1.25), Math.round(cy + Math.sin(a) * (r0 + s) * 0.8), 1, 1);
        }
      }
    }
    const strobe = Math.floor(this.t * 12) % 3;
    this.text(f.str, f.x, cy - h / 2, strobe === 0 ? 'white' : 'gold', { scale, align: 0.5, outline: true });
  }

  drawSludge(game, cam, H, L, Rr) {
    const top = Math.round(game.sludgeY - cam);
    if (top > H + 14) return;
    const ctx = this.ctx;
    const t = this.t;
    const x0 = WALL;
    const x1 = W - WALL;
    const dz = this.danger;
    const pulse = 0.5 + 0.5 * Math.sin(t * 9);

    // Sickly glow hanging over the surface; flares up as the sludge closes in.
    for (let i = 0; i < 5; i++) {
      const a = (0.11 - i * 0.02) * (1 + dz * (0.8 + pulse * 0.8));
      this.fillA(x0, top - 5 * (i + 1) + 2, x1 - x0, 5, i < 2 ? 'sludgeHi' : 'sludgeMid', a);
    }
    if (dz > 0.05) {
      // Danger: a hot warning glow climbs the screen edges towards the pig.
      const reach = Math.round(18 + dz * 46);
      for (let i = 0; i < 4; i++) {
        const a = dz * (0.07 + pulse * 0.07) * (1 - i / 4);
        this.fillA(L, top - reach * (1 - i / 4), Rr - L, reach * (1 - i / 4), i % 2 ? 'red' : 'fire', a * 0.85);
      }
    }

    // Back swell (slower, darker), then the body.
    for (let x = x0; x < x1; x += 2) {
      const wv = Math.round(Math.sin(x * 0.08 - t * 1.3) * 2.2 + Math.sin(x * 0.21 + t * 0.9));
      ctx.fillStyle = this.col('sludgeBack');
      ctx.fillRect(x, top + wv - 2, 2, 6);
      ctx.fillStyle = this.col('sludgeMid');
      if ((x >> 1) % 3 === 0) ctx.fillRect(x, top + wv - 2, 2, 1);
    }
    ctx.fillStyle = this.col('sludge');
    ctx.fillRect(x0, top + 3, x1 - x0, H - top + 8);
    // Depth bands: the sludge darkens as it gets deeper.
    this.fillA(x0, top + 16, x1 - x0, 6, 'sludgeDeep', 0.5);
    ctx.fillStyle = this.col('sludgeDeep');
    if (top + 22 < H + 8) ctx.fillRect(x0, top + 22, x1 - x0, H - top);
    // Lazy light streaks drifting through the body.
    for (let i = 0; i < 6; i++) {
      const h = hash2(i, 19);
      const sx = x0 + mod((h % 140) + t * (5 + (h % 4) * 2) * (i % 2 ? 1 : -1), x1 - x0 - 8);
      const sy = top + 8 + (h % 5) * 5;
      this.fillA(sx, sy, 5 + (h % 4), 1, 'sludgeMid', sy > top + 20 ? 0.4 : 0.8);
    }
    // Front wave with a bright crest.
    for (let x = x0; x < x1; x += 2) {
      const wv = Math.round(Math.sin(x * 0.12 + t * 2.2) * 1.6 + Math.sin(x * 0.31 - t * 1.4));
      ctx.fillStyle = this.col(dz > 0.4 && pulse > 0.6 ? 'foam' : 'sludgeHi');
      ctx.fillRect(x, top + wv, 2, 1);
      ctx.fillStyle = this.col('sludgeMid');
      ctx.fillRect(x, top + wv + 1, 2, 2);
      ctx.fillStyle = this.col('sludge');
      ctx.fillRect(x, top + wv + 3, 2, 3);
    }
    // Glowing foam rafts riding the crest.
    for (let i = 0; i < 5; i++) {
      const h = hash2(i, 131);
      const fx = x0 + mod((h % 150) + t * (7 + (h % 5)) * (i % 2 ? 1 : -1), x1 - x0 - 6);
      const wv = Math.round(Math.sin(fx * 0.12 + t * 2.2) * 1.6 + Math.sin(fx * 0.31 - t * 1.4));
      ctx.fillStyle = this.col('foam');
      ctx.fillRect(Math.round(fx), top + wv - 1, 3 + (h % 3), 1);
      ctx.fillRect(Math.round(fx) + 1, top + wv, 4 + (h % 2), 1);
    }
    // Gas bubbles rising through the sludge and popping at the surface.
    for (let i = 0; i < 9; i++) {
      const h = hash2(i, 77);
      const cyc = (t * (0.25 + (h % 5) * 0.06) + (h % 100) / 100) % 1;
      const bx = x0 + 4 + (h % (x1 - x0 - 10));
      const by = top + 34 - cyc * 32;
      if (by > H) continue;
      if (cyc > 0.92) {
        this.ring(bx, top, 3 + (cyc > 0.96 ? 1 : 0), 'sludgeHi');
        this.rect(bx - 4, top - 3, 1, 1, 'foam');
        this.rect(bx + 4, top - 4, 1, 1, 'foam');
      } else {
        const s = cyc > 0.5 ? 3 : 2;
        this.rect(bx, by, s, s, 'sludgeMid');
        this.rect(bx, by, 1, 1, 'sludgeHi');
      }
    }
    // Wall shadows fall across the sludge too.
    this.fillA(x0, top + 4, 2, H - top + 4, 'ink', 0.25);
    this.fillA(x1 - 2, top + 4, 2, H - top + 4, 'ink', 0.25);
  }

  drawHud(game, H, opts) {
    const p = game.player;
    const x = -this.offX + this.safe.l + 4;
    const top = this.safe.t + 4;
    const slots = Math.max(TUNE.HEARTS, p.hearts);
    for (let i = 0; i < slots; i++) {
      const beat = i === p.hearts - 1 && p.hearts === 1 && Math.floor(this.t * 4) % 2 ? 1 : 0;
      this.sprite(i < p.hearts ? 'heart' : 'heart_empty', x + 4 + i * 9, top + 8 - beat);
    }
    this.text(String(game.score), x, top + 12, 'text', { scale: 2, outline: true });
    this.text(`${game.altitude}M`, x, top + 26, 'gold', { outline: true });
    if (opts.best) this.text(`HI ${opts.best}`, x + textWidth(`${game.altitude}M`) + 5, top + 26, 'dim', { outline: true });

    let y = top + 34;
    const meter = (icon, frac, color) => {
      this.sprite(icon, x + 4, y + 8);
      this.rect(x + 10, y + 2, 24, 4, 'ink');
      this.rect(x + 11, y + 3, Math.max(1, Math.round(22 * frac)), 2, color);
      y += 10;
    };
    if (p.beans > 0) meter('beans', p.beans / TUNE.BEANS_T, 'bubble');
    if (p.chili > 0) meter('chili', p.chili / TUNE.CHILI_T, 'fire');

    // Combo / beat indicator sits top-centre of the shaft, clear of the corner HUD.
    const cy = top + 24;
    if (game.combo >= 2) {
      const mult = comboMult(game.combo);
      const big = game.comboT > TUNE.COMBO_WINDOW - 0.15;
      const left = clamp(game.comboT / TUNE.COMBO_WINDOW, 0, 1);
      this.text(`${mult}x COMBO`, W / 2, cy - (big ? 1 : 0), big ? 'white' : 'gold', { align: 0.5, outline: true });
      this.rect(W / 2 - 15, cy + 8, 30, 3, 'ink');
      this.rect(W / 2 - 14, cy + 9, Math.round(28 * left), 1, 'gold');
    } else if (game.auto && game.state === 'play') {
      const on = game.beat.pulse > 0.5;
      this.text('AUTO', W / 2 + 3, cy, on ? 'white' : 'bubble', { align: 0.5, outline: true });
      this.rect(W / 2 - 10, cy, 5, 5, 'ink');
      this.rect(W / 2 - 9, cy + 1, 3, 3, on ? 'white' : 'bubble');
    }
    if (this.danger > 0.45 && Math.floor(this.t * 5) % 2 && game.state === 'play') {
      this.text('SLUDGE RISING!', W / 2, Math.round(H * 0.72), 'red', { align: 0.5, outline: true });
    }
    if (game.state === 'over') {
      this.text('GAME OVER', W / 2, H * 0.2, 'red', { scale: 2, align: 0.5, outline: true });
    }
  }

  drawBanner(H, zc) {
    const b = this.banner;
    if (!b) return;
    const ctx = this.ctx;
    const full = this.viewW;
    const left = -this.offX;
    const ease = (v) => 1 - Math.pow(1 - Math.max(0, Math.min(1, v)), 3);
    const slide = b.t < 0.4 ? 1 - ease(b.t / 0.4) : b.t > 2.6 ? -ease((b.t - 2.6) / 0.4) : 0;
    const x = Math.round(slide * full);
    const y = Math.round(H * 0.27);
    ctx.fillStyle = this.col('ink');
    ctx.fillRect(left + x, y, full, 24);
    ctx.fillStyle = zc.accent;
    ctx.fillRect(left + x, y, full, 1);
    ctx.fillRect(left + x, y + 23, full, 1);
    this.fillA(left + x, y + 2, full, 1, zc.accent, 0.35);
    this.fillA(left + x, y + 21, full, 1, zc.accent, 0.35);
    this.text(`ZONE ${b.index + 1}`, x + W / 2, y + 4, 'text', { align: 0.5, shadow: false });
    const scale = textWidth(b.name, 2) <= W - 12 ? 2 : 1;
    this.text(b.name, x + W / 2, y + (scale === 2 ? 11 : 13), zc.accent, { scale, align: 0.5, shadow: false });
  }

  drawLogo(H) {
    const t = this.t;
    // Short views (landscape phones) get a smaller logo so the demo pig stays visible.
    const small = H < 260;
    const y0 = Math.max(12, Math.round(this.safe.t + H * 0.06) + (H >= 320 ? 14 : 0));
    const ctx = this.ctx;
    const s1 = small ? 4 : 5;
    const s2 = small ? 3 : 4;
    const word = (str, y, scale, color, shade) => {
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
        const yy = y + (this.calm ? 0 : Math.round(Math.sin(t * 3 + i * 0.7 + y) * 2));
        glyph(g, x + 1, yy + 3, this.col('ink'), 1); // outline + drop shadow
        glyph(g, x, yy, this.col('ink'), 1);
        glyph(g, x, yy + 1, this.col(shade), 0); // chunky bottom bevel
        glyph(g, x, yy, this.col(color), 0);
        ctx.fillStyle = this.col('white'); // glossy top edge
        for (let r = 0; r < 7; r++) {
          for (let c = 0; c < 5; c++) {
            if (g[r][c] === '1' && (r === 0 || g[r - 1][c] !== '1')) ctx.fillRect(x + c * scale, yy + r * scale, scale, 1);
          }
        }
      }
    };
    word('FART', y0, s1, 'bubble', 'puffDark');
    word('BUBBLE', y0 + s1 * 7 + 7, s2, 'pink', 'bandanaDark');
    // A few big lazy bubbles drifting past the logo.
    for (let i = 0; i < 6; i++) {
      const h = hash2(i, 9);
      const cyc = (t * (0.05 + (h % 7) * 0.012) + (h % 100) / 100) % 1;
      const c = this.bubbleCanvas(5 + (h % 5), Math.floor(t * 5 + i) % 6);
      ctx.drawImage(c, 10 + (h % (W - 30)) + Math.round(Math.sin(t * 1.5 + i) * 4), Math.round((H + 20) * (1 - cyc)) - 20);
    }
  }
}
