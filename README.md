# FART BUBBLE

<p align="center">
  <a href="https://fartbubble.win">
    <img src="docs/gameplay.gif" width="100%" alt="FART BUBBLE gameplay: a ninja-bandana Sewer Pig climbs an endless parallax sewer shaft, puffing iridescent fart bubbles to trap sewer pests, bouncing on gas, and toggling 4-shade Game Boy DMG green.">
  </a>
</p>

An endless vertical Bubble-Bobble-style sewer climber for phone and browser, starring a
gassy little ninja Sewer Pig. Live at **[fartbubble.win](https://fartbubble.win)**.

Zero runtime dependencies: plain ES modules, one canvas, procedural pixel art and
procedural Web Audio. No images, no fonts, no audio files, no CDNs.

## Screenshots

<table>
  <tr>
    <td align="center" width="50%">
      <img src="docs/portrait.png" width="280" alt="FART BUBBLE on portrait phone: full-bleed sewer shaft, centered ninja Sewer Pig, and floating translucent touch controls">
      <br><sub><b>Phone Portrait (Full Color)</b> — floating thumbstick, FART, JUMP &amp; AUTO</sub>
    </td>
    <td align="center" width="50%">
      <img src="docs/dmg.png" width="280" alt="FART BUBBLE in 4-shade 1989 Game Boy DMG Green palette">
      <br><sub><b>1989 Game Boy DMG Green</b> — live 1-tap palette toggle</sub>
    </td>
  </tr>
</table>

## How to play

Puff shimmering fart bubbles. A bubble that touches an enemy traps it and floats it
upward. Jump into (or stomp) a trapped bubble — or bump any settled bubble in a
connected cluster — to pop the whole group in a cascade worth **2x / 3x / 5x**. Land on
top of your own empty bubbles to bounce higher (hold jump for a boost; Auto Mode caps
empty-bubble bounces to one per platform landing so platforms stay essential). Keep
climbing: the sludge is rising, and it hurts.

| | Desktop | Gamepad | Phone |
|---|---|---|---|
| Move | Arrows / `A` `D` | Left Stick / D-Pad | Drag anywhere on screen |
| Jump | `Space` / `W` / `Up` / `Z` | `A` | **JUMP** |
| Fart | `X` / `J` / `Shift` | `X` / `B` / `RT` | **FART** |
| Drop through a ledge | `Down` + jump | Stick Down / D-Pad Down + `A` | Stick down + **JUMP** |
| Auto Mode | `B` / `T` | `Y` / `LB` | top **AUTO** button |
| Fullscreen | `F` | — | fullscreen icon |
| Game Boy palette | `P` | `Select` / `RB` | Game Boy icon |
| Mute | `M` | — | speaker icon |
| Pause / Resume | `Esc` | `Start` (`B` resumes) | pause icon |

**Auto Mode** turns the game into a one-thumb climber: the pig automatically jumps on
landing and puffs fart bubbles on a syncopated funk pattern (with a chiptune bassline and
beat-pulse ring), hiding the JUMP and FART buttons on phones so you just steer anywhere
on screen.

**Enemies** arrive as you climb: Sewer Rat, Ooze Slime (40 m), Drain Bat (80 m),
Pipe Turtle (200 m — bubbles bounce off its spinning shell) and Roach Bot (350 m — fast,
jumps after you, escapes bubbles quickly). Leave anything trapped too long and it breaks
free angry and faster.

**Pickups** drop from popped enemies and appear on higher platforms from Zone 1 onward:
Baked Beans (rapid twin-spread mega-farts that pierce turtle shells + speed boost),
Garlic (instant Stink Nova shockwave that bubbles every nearby enemy, even shelled turtles),
Pizza Slice (+1 heart), Chili Pepper (invincible turbo fart-jet that trails rising bubbles)
and Golden Coins. Popping a **3x+** chain triggers a brief **Speed Up** boost, and your
agility and chain reach scale gently as you climb into deeper zones.

**Zones** blend into each other with no loading and no levels: Drainpipe Shallows →
Slime Works → Steam Tunnels → Toxic Reactor → Royal Cistern → Stratosphere Vent.

## Develop

```sh
npm install      # dev tools only (eslint)
npm start        # http://localhost:8080
npm run lint
npm test         # node:test unit tests
```

## Layout

| File | Role |
|---|---|
| `js/world.js` | Seeded, deterministic endless row generation, zones, enemy schedule |
| `js/game.js` | The whole simulation at a fixed 60 Hz step; emits events, touches no DOM |
| `js/beat.js` | Auto-Fart beat clock and patterns |
| `js/sprites.js` | 16x16 / 8x8 sprite grids, palettes (CGB + 4-shade DMG), bitmap fonts |
| `js/renderer.js` | Canvas renderer: parallax sewer, flanking masonry, particles, HUD, zone palette blending |
| `js/view.js` | Full-bleed view maths: whole-number pixel scale, shaft centring, camera focus |
| `js/audio.js` | Web Audio synth: farts, boings, chain chimes, funk beat |
| `js/gamepad.js` | Web Gamepad API polling: deadzone, D-pad/stick blending, edge triggers, menu repeat, rumble |
| `js/main.js` | Input (keyboard, touch stick/pads, gamepad), layout, fullscreen, main loop |
| `css/style.css` | Full-bleed canvas, floating HUD icons, overlays, floating touch controls, safe-area insets |
| `tests/` | World generation, trapping, chain-pop combos, beat timing, gamepad input, scoring and game over |

`game.js`, `world.js`, `beat.js`, `view.js`, `sprites.js` and `gamepad.js` are pure and run under Node, which is
what the tests exercise. The renderer and audio engine only react to the event queue.

## Deploy

Pushing to `main` runs lint and tests, then publishes to Cloudflare Pages
(`.github/workflows/deploy.yml`). The workflow appends a commit hash to `css/style.css`,
`js/main.js` and every relative `from './x.js'` import for cache-busting, so keep module
imports relative and single-quoted. `_headers` sets a strict CSP: no inline scripts and
nothing loaded from other origins.

## License

See [LICENSE](LICENSE).
