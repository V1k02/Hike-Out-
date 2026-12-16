# Hike Out!

A cozy top-down dinghy sailing game for the browser. Read the wind, trim the sail,
hike out in the gusts and race around the buoys across four venues.

Built with Vite + TypeScript + PixiJS v8 (WebGL). No backend: progress is saved to
`localStorage`.

## Running

```bash
npm install
npm run dev        # dev server on http://localhost:5173
npm run build      # typecheck + production build into dist/
npm run preview    # serve the production build
```

## Controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Steer | ← / → or A / D | drag left/right on the left half of the screen |
| Trim sail (in / out) | ↑ / ↓ or W / S | sheet slider on the right |
| Hike out | Space or Shift | HIKE button |
| Pause | Esc or P | pause button |
| Restart | R | pause menu |
| Start race (intro) | Space or Enter | Ready button |
| Mute | M | speaker button |
| Next course (results) | Enter | button |

### Sailing basics

- You can't sail closer than ~45° to the wind (the red wedge on the wind dial). To go
  upwind, zig-zag (tack). Turning through the wind loses speed.
- Fastest point of sail is a reach (wind from the side): the green POWER arcs on the wind
  dial. Trim well there and the POWER badge lights up.
- Steering needs speed: a fast boat tacks in about a second, a slow one stalls "in irons".
- The trim gauge shows the sweet spot: sheet out until the sail just stops luffing.
  Over-trimmed = slow and heeling, under-trimmed = flapping.
- Darker ripple patches are gusts: more speed, more heel. Hike out (or ease the
  sheet) or you'll capsize, which costs time.
- Gybing (turning the stern through the wind) is quick, but risky in strong wind.
- Round the marks in order on the side shown by the arrow, then cross the finish. A
  **gate** (two buoys, e.g. 2s/2p) is passed by sailing between them.
- The intro card shows the course board (marks, legs, course sequence); a live minimap sits
  top-right during the race (click / tap to shrink it).

### Starts and racing rules

- **Start sequence**: races begin with a 15 second countdown and the boats free to sail.
  Be close to the start line at GO, but behind it. A boat over the line at GO is **OCS**
  (over early). It has to sail back behind the line and cross again; the HUD flags this.
- **Right of way** (simplified Racing Rules of Sailing): a boat tacking keeps clear; a
  boat on port tack keeps clear of one on starboard tack (wind over its right side); on
  the same tack the boat clear astern keeps clear, and when overlapped the windward boat
  keeps clear. A boat that tacks right in front of another one is in the wrong.
- If boats collide, the boat that had to keep clear owes **two penalty turns** (two
  full 360° turns; the HUD ring shows progress). Turns not taken by the finish cost 15 s
  each. Rivals keep clear and take their turns too; their name labels show `↻2` or `OCS`.
- In races with rivals, the third star is "Clean racing": no buoy hits and no fouls.

### Ghost and settings

- When you replay a course you have finished, a translucent ghost of your best run sails
  with you, starting from the beginning of the start sequence. It is saved per course in
  `localStorage` whenever you set a new best time.
- Settings (gear button on the title and chart screens, or Settings in the pause menu):
  sound, ghost of best run, course minimap, graphics quality (Auto / High / Low).

The Sheltered Lake is a tutorial: 1 tacking drill (3 tacks), 2 gybing drill (3 gybes),
3 rounding marks, 4 reaching / power zones, 5 a first race against two rivals. Later venues
use regatta courses: windward–leeward with a leeward gate, triangle, and Olympic-style
trapezoid inner and outer loops.

Stars per course: finish under par (or reach the target place, when there are rivals), no
capsizes, and no buoy hits (races with rivals: no fouls either; drills: no stalls in irons
/ controlled gybes). Stars unlock the next venues and the faster boats
(Optimist → Laser → 420).

## Project layout

```
src/
  config.ts          all tuning values: boats/polars, physics, wind, camera, unlocks
  core/              math helpers, input, procedural Web Audio, save data
  physics/           wind field + gusts, environment (land, current, swell), boat sim
  game/              course/rounding tracker, race (shared by game + scripts), rival AI,
                     racing rules, ghost recording, world
  render/            water shader, land SDF + view, boats, wake, particles, lighting, camera
  ui/                HUD, touch controls, overlays, nautical chart level select
  scenes/            title, map, game
  levels/            level types, venue palettes, generated level JSON (data/*.json)
scripts/
  levelgen.ts        authoring script that generates src/levels/data/*.json
  sim.ts             runs the AI over every level (headless) and reports / writes par times
```

## Tuning and levels

- Gameplay feel lives in `src/config.ts` (boat polars, max speed, turn rates, heel and
  capsize thresholds, gust strength, camera follow, unlock thresholds).
- Venue colors, fog, grade and weather live in `src/levels/venues.ts`.
- Levels are JSON (`src/levels/data/*.json`, type `LevelData` in `src/levels/types.ts`):
  bounds, wind (`from` in degrees, `speed`, optional shifts and gusts), current zones,
  waves, land polygons, start line, marks with rounding side (optional `gate` second buoy
  and `label`), start position, par, laylines, rival count / `rivalSkill` / `goalPlace`,
  `courseName`, tips. Drill levels omit `start` and set `objective: { kind, count }`.
- `scripts/levelgen.ts` has builders for regatta courses (`windwardLeeward`, `triangle`,
  `trapezoid`) laid out in a wind-relative frame.
- `npm run levels` regenerates the JSON from `scripts/levelgen.ts` (existing pars are kept).
- `npm run sim` checks every level is completable by the AI (with real starts) and reports
  fouls and OCS starts; `npm run sim -- --write` rewrites pars from the AI's times
  (`--boat laser` to test another boat).

## Debug URL parameters

- `?level=lake-3` jump straight into a course
- `?map` open the chart
- `?autopilot` let the AI sail your boat
- `?fps` show an FPS / frame-time overlay

The renderer lowers its resolution automatically if the frame rate stays below 50.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` builds the game and publishes `dist/` on every push to
`main` (or when run by hand from the Actions tab). One-time setup: repository
**Settings → Pages → Build and deployment → Source: GitHub Actions**. The game is then
served at `https://<user>.github.io/<repo>/`.
