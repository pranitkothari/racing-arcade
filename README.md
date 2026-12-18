# Relic Racer

An endless **racing + temple-run** game for the browser. Drive a hyper-car down an ancient
sky-causeway at sunset: switch lanes, jump chasms and energy barriers, collect relics, fire nitro,
and **turn at the glowing gates** or slam into the wall.

Pure static HTML/JS: no server logic, no AI, no network calls, no external assets. Every model,
texture, sky and sound is generated procedurally at startup (Three.js + WebAudio).

## Play

- **Easiest:** open `dist/relic-racer.html` (single self-contained file) in any modern browser.
- **Static site:** serve the repo root (`index.html` + `game.js`), e.g. GitHub Pages, Netlify, or
  `npm start` for a local server at http://localhost:8080. Opening `index.html` from disk also works.

## Controls

| Action | Mac / keyboard | Phone / tablet |
| --- | --- | --- |
| Change lane | ← → or A D | Swipe left / right, or **tilt** (menu: Tilt: On) |
| Turn at a gate | ← → when the TURN arrow shows | Swipe toward the arrow |
| Jump | ↑, W or Space (hold = higher) | Tap anywhere, or swipe up (keep finger down = higher) |
| Double jump | Jump again in mid-air | Tap again in mid-air |
| Nitro (when the bar is full) | ↓, S or Shift | Swipe down or tap **NOS** |
| Pause / mute | P or Esc / M | Pause button |

Jumping: hold for ~3 m of height (enough to clear ruin blocks), one double jump per airtime
(~4 m), a short grace period after rolling off an edge, jump presses just before landing are
remembered, and a quick double jump can pull you back out of a chasm.

Tilt: works in portrait and landscape and recalibrates to however you hold the phone when a run
starts or resumes. iPhone asks for Motion permission when you turn it on. Motion sensors need the
game served over **https** (e.g. GitHub Pages) and are blocked inside embedded previews.

Nitro makes you smash through ruins, fly over gaps and take turns automatically.

## Graphics

Physically based materials, clearcoat car paint reflecting a procedural sky environment map,
real-time shadows, ACES tone mapping, HDR bloom, speed blur, volumetric-style fog and particles.
The **Graphics** button cycles Low / Medium / High; if you leave it alone the game drops quality
automatically when the frame rate falls below ~42 fps. Phones start on Medium.

## Develop

```bash
npm install
npm run build   # bundles src/ -> game.js, index.html, dist/relic-racer.html
```

Source lives in `src/` (`main.js` game loop, `track.js` world generation, `car.js` car model,
`sky.js`, `textures.js`, `particles.js`, `audio.js`, `index.template.html` UI).
