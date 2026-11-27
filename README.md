# Skyline Run

[![Skyline Run](https://make.fun/badge/best-flight-game-20261126-0057.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Rank](https://make.fun/badge/best-flight-game-20261126-0057/jgui30335-ctrl/flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)
[![Reward](https://make.fun/badge/best-flight-game-20261126-0057/jgui30335-ctrl/flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261126-0057)

A flight game for the [make.fun "Make the best flight game" bounty](https://make.fun/bounty/best-flight-game-20261126-0057).
Fly a valley in a chase view over procedurally generated terrain, thread
rings, mind the fuel, and land it soft on the strip.

## How to play

Serve the game and open it in a desktop browser:

```sh
node serve.ts
# open http://localhost:8080
```

Pick a mission on the title screen, then press **Space** to fly.

| Key | Action |
| --- | --- |
| `1` / `2` / `3` | Pick a mission (Ring Run / Strip Landing / Canyon Dash) |
| `Space` / `Enter` | Start, confirm |
| `Arrow Up` / `W` | Pitch up (climb) |
| `Arrow Down` / `S` | Pitch down (descend) |
| `Arrow Left` / `A` | Bank left |
| `Arrow Right` / `D` | Bank right |
| `Shift` | Throttle up |
| `Ctrl` | Throttle down |
| `P` / `Esc` | Pause |

## The three sorties

1. **Ring Run** — thread all 8 rings over the valley, then land on the
   runway. 100 points a ring, plus a landing bonus for a soft, centred
   touchdown.
2. **Strip Landing** — take the circuit and put her down on the runway.
   A landing counts only if it is slow, level and gentle; anything else
   is a crash.
3. **Canyon Dash** — low and fast through 10 gates down the carved
   canyon, against the clock.

## Flying it well

- **Throttle discipline:** full throttle drinks the tank; cruise at
  60–70% and you will make the course. Empty tank means a dead engine
  and a glide.
- **Turn discipline:** bank to turn. A steep bank at low speed bleeds
  speed fast, and below stall speed the wing stops answering and the
  nose drops.
- **Landing:** come in slow (under 48 m/s), level, and descending
  gently (under 4.5 m/s) on the strip, or it counts as a crash.

## Screenshots

The game stages its own screenshot scenes deterministically:
`?shot=start`, `?shot=play` and `?shot=end` (with `&seed=N`) play the
flight model forward with an autopilot and set `window.__shotReady`
when the frame is ready to capture. See `shots.json`.

## Layout

- `game/index.html` — the page: canvas, HUD and status line.
- `game/src/config.js` — every tunable number (physics, missions, palette).
- `game/src/random.js` — seeded PRNG and value-noise helpers.
- `game/src/terrain.js` — the seeded valley, the runway strip, the courses.
- `game/src/flight.js` — the flight model: throttle, lift, stall, fuel,
  rings, landings and crashes.
- `game/src/input.js` — keyboard: the stick and the one-shot actions.
- `game/src/render.js` — sky, terrain, runway, rings, aircraft and HUD.
- `game/src/shots.js` — the autopilot and the three screenshot scenes.
- `game/src/main.js` — boot, the fixed-step loop, the five screens.
- `main.ts` — the hand-in program: copies `game/` and `screenshots/`
  to the output directory and writes `dossier.json`.
- `serve.ts` — a tiny static server for local play.

Plain HTML, CSS and JavaScript only. No libraries, no network requests:
everything the game loads is a file under `game/`.
