// FART BUBBLE — pixel-art sprite data (16x16 & 8x8 grids) and a 3x5 bitmap font.
// Pure data: safe to import from Node tests. Each character is a palette key.

/** Authentic 4-shade DMG ramp, lightest (0) to darkest (3). */
export const DMG_SHADES = ['#e0f8d0', '#88c070', '#346856', '#081820'];

/** Palette key -> { c: CGB colour, d: DMG shade index }. '.' is transparent. */
export const PALETTE = {
  k: { c: '#1b1626', d: 3 }, // outline
  p: { c: '#f9a9bc', d: 0 }, // pig pink
  P: { c: '#d9668a', d: 1 }, // pig shade
  w: { c: '#fff8f0', d: 0 }, // white
  r: { c: '#e8413a', d: 1 }, // bandana red
  R: { c: '#9c1f2e', d: 2 },
  g: { c: '#58c848', d: 1 }, // green
  G: { c: '#2a7a3c', d: 2 },
  l: { c: '#b8f070', d: 0 }, // light green
  y: { c: '#f8d048', d: 0 }, // yellow
  o: { c: '#f08830', d: 1 }, // orange
  b: { c: '#58a8f0', d: 1 }, // blue
  B: { c: '#2c5cb0', d: 2 },
  n: { c: '#b07a4c', d: 1 }, // brown
  N: { c: '#6a3c28', d: 2 },
  s: { c: '#a8b0c0', d: 1 }, // steel
  S: { c: '#5c6478', d: 2 },
  v: { c: '#a468e0', d: 1 }, // purple
  V: { c: '#5c2c94', d: 2 },
  c: { c: '#f8e0b0', d: 0 }, // cream
  h: { c: '#e8413a', d: 0 }, // HUD heart (reads bright on DMG)
  H: { c: '#3a4054', d: 3 }, // empty heart slot
};

/** Colour swap used for the "angry" enemy variant (CGB only; DMG keeps shades). */
export const ANGRY_SWAP = {
  n: 'r', N: 'R', g: 'r', G: 'R', l: 'o', v: 'r', V: 'R', s: 'o', S: 'R', c: 'y',
};

/** Copy `base` replacing the given row indices. */
export function vary(base, rows) {
  const out = base.slice();
  for (const [i, row] of Object.entries(rows)) out[Number(i)] = row;
  return out;
}

const E = '................';

// ---------------------------------------------------------------- Sewer Pig
// Faces right. The bandana's knot sits at (1,6); its two flowing tails are drawn
// procedurally by the renderer so they can flutter with the pig's velocity.
const PIG = [
  E,
  '.....kk....kk...',
  '....kPpk..kpPk..',
  '....kppkkkkppk..',
  '...kpppppppppwk.',
  '..krrrrrrrrrrrrk',
  '.kkrrwkrrrrwkrrk',
  '..kRrwkrrrrwkrrk',
  '..kpppppppPPPPPk',
  '.PkpppppppPkPkPk',
  'P.kPpppppppPPPPk',
  '.PkPpppppppppppk',
  '..kPPppppppppPk.',
  '...kppkkkkkkppk.',
  '...kPPk....kPPk.',
  '...kkk.....kkk..',
];
const TAIL_B = { 9: 'P.kpppppppPkPkPk', 10: '.PkPpppppppPPPPk', 11: 'P.kPpppppppppppk' };
const EYES_SHUT = { 6: '.kkrrrrrrrrrrrrk', 7: '..kRrkkrrrrkkrrk' };
const EYES_WIDE = { 6: '.kkrrwwrrrrwwrrk', 7: '..kRrwkrrrrwkrrk', 8: '..kpppppppPPPPPk' };
const EARS_FLAT = { 1: E, 2: '...kkk....kkk...', 3: '..kPppkkkkppPk..' };
const KICK_A = { 13: '...kppkkkkkkppk.', 14: '...kPPk....kkk..', 15: '...kkk..........' };
const KICK_B = { 13: '...kppkkkkkkppk.', 14: '...kkk.....kPPk.', 15: '...........kkk..' };

const PIG_FRAMES = {
  pig_idle1: PIG,
  pig_idle2: vary(PIG, TAIL_B),
  pig_blink: vary(PIG, EYES_SHUT),
  // Snout wiggle: nostrils twitch and the snout tucks up a pixel.
  pig_sniff: vary(PIG, { 8: '..kppppppppPPPPk', 9: '.PkpppppppPPkPkk', 10: 'P.kPppppppppPPPk' }),
  pig_walk1: vary(PIG, { 14: '..kPPk......kPPk', 15: '..kkk.......kkk.' }),
  pig_walk2: vary(PIG, { ...TAIL_B, 14: '.....kPPk.kPPk..', 15: '.....kkk..kkk...' }),
  pig_jump1: vary(PIG, { ...EARS_FLAT, ...KICK_A }),
  pig_jump2: vary(PIG, { ...EARS_FLAT, ...KICK_B }),
  pig_fall1: vary(PIG, { ...EYES_WIDE, ...KICK_A }),
  pig_fall2: vary(PIG, { ...EYES_WIDE, ...TAIL_B, ...KICK_B }),
  // Eyes squeezed shut, cheeks puffed and blushing, tail hoisted for take-off.
  pig_fart: vary(PIG, {
    ...EYES_SHUT,
    7: '.PkRrkkrrrrkkrrk',
    8: '.PkphhppppPPPPPk',
    9: '.kpphhppppPkPkPk',
    10: '.kpPpppppppPPPPk',
    11: '..kPpppppppppppk',
  }),
  pig_hurt: vary(PIG, { 6: '.kkrrkwrrrrkwrrk', 7: '..kRrwkrrrrwkrrk', 9: '.PkpppppppPkPkPk', 12: '..kPPpppkkpppPk.' }),
};

// ------------------------------------------------------------------ Enemies
const RAT = [
  E, E, E,
  '.........kk..kk.',
  '........kPPkkPPk',
  '........kPnkknPk',
  '.......kknnnnnnk',
  '.....kknnnnwknwk',
  '...kknnnnnnnnnnk',
  '..knnnnnnnnnnnPP',
  'P.knNnnnnnnnnkwk',
  'PPkNNnnncccnnk..',
  '..kNnnnccccnk...',
  '..kNnkkkkkNnk...',
  '..kPPk...kPPk...',
  '..kkk....kkk....',
];
const RAT_RUN = {
  10: '..knNnnnnnnnnkwk',
  11: '.PkNNnnncccnnk..',
  12: 'P.kNnnnccccnk...',
  14: '...kPPk.kPPk....',
  15: '...kkk..kkk.....',
};
const SLIME = [
  E, E, E, E,
  '.....kkkkkk.....',
  '...kkllggggkk...',
  '..kllwgggggggk..',
  '.kglwggggggggGk.',
  '.kgggggggggggGk.',
  'kggwwkgggwwkggGk',
  'kggwkkgggwkkggGk',
  'kgggggggggggggGk',
  'kggggkkkkkkggGGk',
  'kGgggggggggggGGk',
  'kGGGgGGGGGgGGGGk',
  '.kkkkkkkkkkkkkk.',
];
const BAT = [
  E, E,
  '..k..........k..',
  '.kvk..k..k..kvk.',
  '.kvvk.kkkk.kvvk.',
  'kvvvvkvvvvkvvvvk',
  'kvVvvvwkwkvvvVvk',
  'kvVVvvvvvvvvVVvk',
  'kVkkVvwvvwvVkkVk',
  'kk..kVvvvvVk..kk',
  '.....kVVVVk.....',
  '......kkkk......',
  E, E, E, E,
];
const BAT_DOWN = {
  2: E,
  3: '......k..k......',
  4: '......kkkk......',
  5: '.kkkkkvvvvkkkkk.',
  6: 'kvvvvvwkwkvvvvvk',
  7: 'kvVVvvvvvvvvVVvk',
  8: 'kvVkVvwvvwvVkVvk',
  9: 'kVk.kVvvvvVk.kVk',
  10: 'kk...kVVVVk...kk',
};
const TURTLE = [
  E, E, E, E,
  '...kkkkk........',
  '.kkGgGGgkk.kkkk.',
  'kGglGgGGgGkllllk',
  'kgGGgGGgGGkllwkk',
  'kGGgGGgGGgkllllk',
  'kgGGgGGgGGkkllk.',
  'kkkkkkkkkkkkkk..',
  '.kccccccccck....',
  '..kkkkkkkkk.....',
  '..kllk..kllk....',
  '..kllk..kllk....',
  '..kkk...kkk.....',
];
const SHELL = [
  E, E, E, E, E, E, E,
  '....kkkkkkkk....',
  '..kkGgGGgGgGkk..',
  '.kGglGgGGgGGgGk.',
  '.kgGGgGGgGGgGGk.',
  '.kGGgGGgGGgGGgk.',
  '.kkkkkkkkkkkkkk.',
  '.kcccccccccccck.',
  '..kkkkkkkkkkkk..',
  E,
];
const ROACH = [
  E, E, E,
  '..........k...k.',
  '...........k.k..',
  '....kkkkkkkkkk..',
  '..kksSsSsSsssSk.',
  '.kSswSsSsSkkkksk',
  '.ksSsSsSsSkrrksk',
  '.kSsSsSsSskkkksk',
  '.ksSsSsSsSsssssk',
  '.kkkkkkkkkkkkkk.',
  '..kNNNNNNNNNNk..',
  '...kkkkkkkkkk...',
  '..k..k..k..k....',
  '.k..k..k..k.....',
];
const ROACH_RUN = {
  3: '.........k.....k',
  4: '..........k...k.',
  14: '...k..k..k..k...',
  15: '....k..k..k..k..',
};

const swapCase = (rows, a, b) =>
  rows.map((row) => row.replace(new RegExp(`[${a}${b}]`, 'g'), (ch) => (ch === a ? b : a)));

const ENEMY_FRAMES = {
  rat1: RAT,
  rat2: vary(RAT, RAT_RUN),
  rat_trap1: vary(RAT, { 7: '.....kknnnwwkwwk' }),
  rat_trap2: vary(RAT, { ...RAT_RUN, 7: '.....kknnnkwnkwk' }),
  slime1: SLIME,
  slime2: vary(SLIME, {
    4: E,
    5: E,
    6: '....kkkkkkkk....',
    7: '..kkllgggggGkk..',
    8: '.kgllwggggggGGk.',
  }),
  slime_trap1: vary(SLIME, { 9: 'kggwwwgggwwwggGk', 10: 'kggwkwgggwkwggGk', 12: 'kgggggkkkkgggGGk', 13: 'kGggggkkkkgggGGk' }),
  slime_trap2: vary(SLIME, { 9: 'kggkwwgggkwwggGk', 10: 'kggkkwgggkkwggGk', 12: 'kggggggkkggggGGk' }),
  bat1: BAT,
  bat2: vary(BAT, BAT_DOWN),
  bat_trap1: vary(BAT, { 6: 'kvVvvwwkwwvvvVvk' }),
  bat_trap2: vary(BAT, { ...BAT_DOWN, 6: 'kvvvvkwvkwvvvvvk' }),
  turtle1: TURTLE,
  turtle2: vary(TURTLE, { 13: '...kllk.kllk....', 14: '...kllk.kllk....', 15: '...kkk..kkk.....' }),
  turtle_trap1: vary(TURTLE, { 7: 'kgGGgGGgGGklwwkk' }),
  turtle_trap2: vary(TURTLE, { 7: 'kgGGgGGgGGklkwlk', 13: '...kllk.kllk....', 14: '...kllk.kllk....', 15: '...kkk..kkk.....' }),
  shell1: SHELL,
  shell2: swapCase(SHELL, 'g', 'G'),
  roach1: ROACH,
  roach2: vary(ROACH, ROACH_RUN),
  roach_trap1: vary(ROACH, { 8: '.ksSsSsSsSkwwksk' }),
  roach_trap2: vary(ROACH, { ...ROACH_RUN, 8: '.ksSsSsSsSkrwksk' }),
};

// ------------------------------------------------------- 8x8 pickups & HUD
const SMALL = {
  beans: [
    '.kkkkkk.',
    'kssssssk',
    'kkkkkkkk',
    'kroooork',
    'kronnork',
    'kroooork',
    'kkkkkkkk',
    '.kkkkkk.',
  ],
  pizza: [
    'kkkkkkkk',
    'knnnnnnk',
    '.kyryyk.',
    '.kyyryk.',
    '..kyrk..',
    '..kyyk..',
    '...kk...',
    '........',
  ],
  chili: [
    '.....gk.',
    '....kgk.',
    '..kkrrk.',
    '.krrrrk.',
    'krrwrk..',
    'krrrk...',
    'krrk....',
    '.kk.....',
  ],
  garlic: [
    '...kg...',
    '..kglk..',
    '.kkwckk.',
    'kwcwcvwk',
    'kwcwcvck',
    'kccvcvck',
    '.kcccck.',
    '..kkkk..',
  ],
  coin1: [
    '..kkkk..',
    '.kyyyyk.',
    'kywyyyok',
    'kywyyyok',
    'kyyyyyok',
    'kyyyyook',
    '.kooook.',
    '..kkkk..',
  ],
  coin2: [
    '...kk...',
    '..kyyk..',
    '..kwyk..',
    '..kyok..',
    '..kyok..',
    '..kyok..',
    '..kook..',
    '...kk...',
  ],
  heart: [
    '.kk..kk.',
    'khhkkhhk',
    'khwhhhhk',
    'khhhhhhk',
    'khhhhhhk',
    '.khhhhk.',
    '..khhk..',
    '...kk...',
  ],
  heart_empty: [
    '.kk..kk.',
    'kHHkkHHk',
    'kHHHHHHk',
    'kHHHHHHk',
    'kHHHHHHk',
    '.kHHHHk.',
    '..kHHk..',
    '...kk...',
  ],
  anger: [
    '........',
    '.r...r..',
    '.rr.rr..',
    '........',
    '.rr.rr..',
    '.r...r..',
    '........',
    '........',
  ],
};

export const SPRITES = { ...PIG_FRAMES, ...ENEMY_FRAMES, ...SMALL };

/** Animation frame lists per enemy type. */
export const ENEMY_ANIM = {
  rat: ['rat1', 'rat2'],
  slime: ['slime1', 'slime2'],
  bat: ['bat1', 'bat2'],
  turtle: ['turtle1', 'turtle2'],
  roach: ['roach1', 'roach2'],
};

/** Panicked wiggle frames shown while an enemy is trapped in a bubble. */
export const ENEMY_TRAP = {
  rat: ['rat_trap1', 'rat_trap2'],
  slime: ['slime_trap1', 'slime_trap2'],
  bat: ['bat_trap1', 'bat_trap2'],
  turtle: ['turtle_trap1', 'turtle_trap2'],
  roach: ['roach_trap1', 'roach_trap2'],
};

// ------------------------------------------------------------- 3x5 font
// Each glyph is 15 bits, row-major, 3 wide by 5 tall.
export const FONT = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '111101101101111', P: '110101110100100',
  Q: '010101101111011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001110',
  '!': '010010010000010', '+': '000010111010000', '-': '000000111000000',
  '.': '000000000000010', ':': '000010000010000', x: '000101010101000',
  '?': '110001010000010', "'": '010010000000000', '/': '001001010100100',
  '>': '100010001010100', ' ': '000000000000000',
};

/** Chunky 5x7 glyphs used only for the big title logo. */
export const LOGO_FONT = {
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
};

/** Width in pixels of `str` drawn with the 3x5 font at `scale`. */
export function textWidth(str, scale = 1) {
  return str.length ? (str.length * 4 - 1) * scale : 0;
}
