// FART BUBBLE — full-bleed view maths. Pure logic (no DOM), shared by layout and tests.
import { W } from './world.js';

/** Logical view height the integer pixel scale aims for on roomy screens. */
export const TARGET_H = 232;

/**
 * Fit the 160px-wide sewer shaft into a backing store of `pw` x `ph` device pixels.
 * The scale `k` is always a whole number of device pixels per game pixel, so the art
 * stays perfectly crisp; whatever width is left over becomes flanking masonry.
 * Returns { k, viewW, viewH, offX, blitX }: the logical view size, the shaft's x offset
 * inside it, and where to blit the logical buffer so the shaft is exactly centred.
 */
export function viewMetrics(pw, ph) {
  const k = Math.max(1, Math.min(Math.floor(pw / W), Math.round(ph / TARGET_H)));
  let viewW = Math.max(W, Math.ceil(pw / k));
  if ((viewW - W) % 2) viewW += 1; // equal flanks on both sides
  const viewH = Math.ceil(ph / k);
  return { k, viewW, viewH, offX: (viewW - W) / 2, blitX: Math.floor((pw - viewW * k) / 2) };
}

/**
 * Where the camera holds the pig, as a fraction of the view height from the top.
 * Portrait touch screens nudge it up a little so thumbs on the floating controls
 * never cover the pig; everything else is dead centre.
 */
export function cameraFocus(portrait, touch) {
  return portrait && touch ? 0.47 : 0.5;
}
