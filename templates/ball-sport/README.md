# Lantern Court

## What

An original 3v3 street football template for Gameable: you and two AI teammates
against three AI opponents. Outscore the Comets in two halves. A dynamic Jolt
ball, team tactics and a broadcast camera make the whole pitch readable.

## When to use

Start ball-and-court sports here. The demo plays football. Basketball,
volleyball, dodgeball, tennis, baseball, disc sports and car soccer require
sport-specific contact/scoring rules; GUIDE.md explains the main changes.

## Install

From an installed engine workspace, run `npm run dev -w @gameable/template-ball-sport`.
A copied standalone scaffold uses `npm install`, then `npm run dev`.
Run `npm test` for the headless tests.
The base's build scripts compile the same guest for direct and wasm modes.

## Minimal example

Click the court to start. WASD moves and remembers your pass direction.
E passes to the best-aligned teammate. Hold Space (up to one second) and release
to shoot; Q tackles within 1.8 metres with a one-second cooldown. Tab controls
the teammate nearest the ball; C changes camera. R restarts after full time.
The HUD shows score, half clock, possession and charged shot power.

```ts
// src/game.ts: two short halves and next-goal-wins on a tie.
rules: { halfSeconds: 45, kickoffSeconds: 1.5, tieBreak: true }
```

## API

| File                             | Purpose                                                 |
| -------------------------------- | ------------------------------------------------------- |
| `src/game.ts`                    | Tune match duration and tie break; compose systems      |
| `src/level.json`                 | Place goals, bounds, cast athletes, nav grid and camera |
| `src/possession.ts`              | Ball owner, dribble, pass, charged shot and tackle      |
| `src/rules.ts`                   | Engine teams/phases, scoring and restarts               |
| `src/state.ts`, `src/tactics.ts` | Data-table roles and AI decisions                       |
| `src/controls.ts`, `src/hud.ts`  | Switching, cameras and HUD model                        |
| `src/assets.json`                | Replace `char.hero` / `char.guide` with user characters |
| `src/main.ts`, `src/instance.ts` | Packaged host call and GameInstance choices             |
| `template.json`                  | Validated routing metadata and adaptation limits        |
| `tests/`                         | Command-integrating headless guest tests                |

To make basketball, move the goal trigger to a hoop, add downward crossings,
2/3-point zones and rebounds in rules, and tune ball mass/bounce. For volleyball,
replace held possession with touches and serves, add a net and ground faults,
and lift ball impulses. For dodgeball, use hit/catch windows and elimination
instead of a goal trigger. Test those rules before advertising the adaptation.

## Gotchas

The running half clock continues through goal/kick-in pauses. The visitors take
second-half kickoff; teams keep their ends. No offside, fouls or keeper hand
catches. Shot direction targets the attacking goal; pass aim follows movement.
The court deck is at y=4, above the placeholder arena props; ball centre starts at y=4.3.
Five bots fill the field; this manifest supports one human seat, with no network
prediction or ranked play. The base has no cast file; its manifest character ids
remain the substitution points. Visits start fresh; no save or snapshot restore.
Headless tests integrate commands but do not replace a browser/Jolt playtest.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
