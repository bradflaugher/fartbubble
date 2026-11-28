import test from 'node:test';
import assert from 'node:assert/strict';
import { viewMetrics, cameraFocus, TARGET_H } from '../js/view.js';
import { W } from '../js/world.js';

// [name, device-pixel width, device-pixel height]
const SCREENS = [
  ['phone portrait 390x844 @3x', 1170, 2532],
  ['phone landscape 844x390 @3x', 2532, 1170],
  ['desktop 1280x800 @1x', 1280, 800],
  ['small phone 320x568 @2x', 640, 1136],
  ['ultrawide 3440x1440', 3440, 1440],
  ['tiny', 150, 200],
];

test('the view fills the whole screen at a whole-number pixel scale', () => {
  for (const [name, pw, ph] of SCREENS) {
    const m = viewMetrics(pw, ph);
    assert.ok(Number.isInteger(m.k) && m.k >= 1, `${name}: integer scale`);
    assert.ok(m.viewW * m.k >= pw, `${name}: no bars left or right`);
    assert.ok(m.viewH * m.k >= ph, `${name}: no bars top or bottom`);
    assert.ok(m.viewH * m.k - ph < m.k, `${name}: at most one partial row is cropped`);
    assert.ok(m.viewW >= W, `${name}: the whole shaft fits the logical view`);
  }
});

test('the sewer shaft is centred with equal flanks', () => {
  for (const [name, pw, ph] of SCREENS) {
    const m = viewMetrics(pw, ph);
    assert.ok(Number.isInteger(m.offX) && m.offX >= 0, `${name}: whole-pixel flank`);
    assert.equal(m.offX * 2 + W, m.viewW, name);
    // Centre of the shaft on screen, in device pixels, sits on the screen centre.
    const centre = m.blitX + (m.offX + W / 2) * m.k;
    assert.ok(Math.abs(centre - pw / 2) <= 1, `${name}: shaft centre ${centre} vs ${pw / 2}`);
  }
});

test('portrait phones fit the shaft to the width; wide screens get flanking masonry', () => {
  const phone = viewMetrics(1170, 2532);
  assert.equal(phone.k, 7);
  assert.ok(phone.offX <= 8, 'the shaft nearly fills a portrait phone');
  const desk = viewMetrics(1280, 800);
  assert.equal(desk.k, Math.round(800 / TARGET_H));
  assert.ok(desk.offX > 100, 'desktop has wide flanks to decorate');
  assert.ok(Math.abs(desk.viewH - TARGET_H) < 60);
});

test('the camera focus is centred, nudged up on portrait touch screens', () => {
  assert.equal(cameraFocus(false, false), 0.5);
  assert.equal(cameraFocus(true, false), 0.5);
  assert.equal(cameraFocus(false, true), 0.5);
  const f = cameraFocus(true, true);
  assert.ok(f >= 0.46 && f <= 0.5);
});
