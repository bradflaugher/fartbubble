import test from 'node:test';
import assert from 'node:assert/strict';
import { SPRITES, PALETTE, DMG_SHADES, ANGRY_SWAP, ENEMY_ANIM, ENEMY_TRAP, FONT, textWidth, vary } from '../js/sprites.js';
import { ENEMY_TYPES } from '../js/world.js';

test('every sprite is a square 16x16 or 8x8 grid of known palette keys', () => {
  for (const [name, rows] of Object.entries(SPRITES)) {
    assert.ok(rows.length === 16 || rows.length === 8, `${name} height ${rows.length}`);
    for (const row of rows) {
      assert.equal(row.length, rows.length, `${name} row width`);
      for (const ch of row) assert.ok(ch === '.' || PALETTE[ch], `${name} uses unknown key "${ch}"`);
    }
  }
});

test('the palette maps onto four DMG shades', () => {
  assert.equal(DMG_SHADES.length, 4);
  for (const [key, p] of Object.entries(PALETTE)) {
    assert.match(p.c, /^#[0-9a-f]{6}$/, key);
    assert.ok(Number.isInteger(p.d) && p.d >= 0 && p.d <= 3, key);
  }
  for (const [from, to] of Object.entries(ANGRY_SWAP)) assert.ok(PALETTE[from] && PALETTE[to]);
});

test('the pig and all five enemies have animation frames', () => {
  const pig = ['pig_idle1', 'pig_idle2', 'pig_blink', 'pig_sniff', 'pig_walk1', 'pig_walk2', 'pig_jump1', 'pig_jump2', 'pig_fall1', 'pig_fall2', 'pig_fart', 'pig_hurt'];
  for (const f of pig) assert.equal(SPRITES[f].length, 16, f);
  // Every expressive frame is a distinct drawing, and mid-air feet really kick.
  assert.equal(new Set(pig.map((f) => SPRITES[f].join('|'))).size, pig.length);
  assert.notDeepEqual(SPRITES.pig_jump1.slice(13), SPRITES.pig_jump2.slice(13));
  assert.notDeepEqual(SPRITES.pig_fall1.slice(13), SPRITES.pig_fall2.slice(13));
  assert.notDeepEqual(SPRITES.pig_idle1, SPRITES.pig_idle2);
  for (const type of ENEMY_TYPES) {
    const frames = ENEMY_ANIM[type];
    assert.equal(frames.length, 2, type);
    for (const f of frames) assert.equal(SPRITES[f].length, 16, f);
    assert.notDeepEqual(SPRITES[frames[0]], SPRITES[frames[1]]);
    // Trapped enemies get their own two-frame panic wiggle.
    const trap = ENEMY_TRAP[type];
    assert.equal(trap.length, 2, type);
    for (const f of trap) assert.equal(SPRITES[f].length, 16, f);
    assert.notDeepEqual(SPRITES[trap[0]], SPRITES[trap[1]]);
    assert.notDeepEqual(SPRITES[trap[0]], SPRITES[frames[0]]);
  }
  for (const s of ['beans', 'pizza', 'chili', 'coin1', 'coin2', 'heart', 'heart_empty']) assert.equal(SPRITES[s].length, 8, s);
});

test('vary replaces rows without mutating the base', () => {
  const base = ['aa', 'bb'];
  assert.deepEqual(vary(base, { 1: 'cc' }), ['aa', 'cc']);
  assert.deepEqual(base, ['aa', 'bb']);
});

test('the bitmap font covers everything the game prints', () => {
  for (const [ch, bits] of Object.entries(FONT)) assert.match(bits, /^[01]{15}$/, ch);
  const used = 'FART BUBBLE GAME OVER ZONE 0123456789 M HI +200 2x! 3x! 5x! SLUDGE RISING! 5x COMBO AUTO ANGRY! MEGA BEANS! PIZZA! CHILI JET! DRAINPIPE SHALLOWS SLIME WORKS STEAM TUNNELS TOXIC REACTOR ROYAL CISTERN STRATOSPHERE VENT';
  for (const ch of used) assert.ok(FONT[ch] || FONT[ch.toUpperCase()], `missing glyph "${ch}"`);
  assert.equal(textWidth(''), 0);
  assert.equal(textWidth('AB'), 7);
  assert.equal(textWidth('AB', 2), 14);
});
