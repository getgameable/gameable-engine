# The arcade board template: the guide for the agent

Read the repository AGENTS.md first. The README says how to run the page and
what each file does; AGENTS.md records the engine pieces and editing rules.

## When a brief routes here

A bounded arcade board: pellets and chasers, formations, a paddle and bricks,
lane crossing, falling blocks or a bomb grid. Routing describes a family;
only Lantern Lanes, the original maze chase, is implemented by this demo.

## What it carries ready-made

The packaged engine host, cast resolution,
character loading bridge, scripts, test harness pattern and HUD channel.
A fixed CameraActor sees the board instead of following the player.
GameMode owns seat 0 and match state; PlayerState owns score and saved
lives/record. A six-second tag effect makes watchers edible. Grid dots are a
compact store and walls become static BlockingVolumes. Seeded wandering and
preallocated BFS keep the fixed loop deterministic.

## The one rule

Change the grid, the data tables and one rules module. Rules never read DOM,
URLs or localStorage. Characters always come from cast.json, using the same
export folders and sample fallback as the action page.

## Files you change

| File                              | What a game customises                                             |
| --------------------------------- | ------------------------------------------------------------------ |
| src/level.json                    | Grid, tunnel rows, player spawn, watcher homes and corners         |
| src/content.ts                    | Three speed tiers, score values, power duration, timetable         |
| src/rules.ts                      | Family-specific movement, collision, objective and scoring         |
| src/game.ts                       | Compose SDK pieces, map inputs, mirror state, frame a larger board |
| src/cast.json                     | Character exports, names and title                                 |
| src/room.ts                       | Board presentation; keep colliders aligned with data               |
| src/hud.ts, ui.ts                 | Counters, banners and controls                                     |
| src/main.ts, instance.ts, save.ts | runHost choices and versioned high-score persistence               |

## The proof: Lantern Lanes

A new 13 by 11 layout, four corner power lights and one side tunnel. The four
watchers target the hero, two cells ahead, the farthest corner, or a seeded
random open cell. A seven-second scatter and twenty-second chase repeat.
Power changes their target to their corner; an eaten watcher returns home
without contact damage and becomes dangerous again there. Contact, including
crossed edges, loses one life and resets positions with a one-second READY.
Collecting the last dot fills a faster wave. The run ends at zero lives;
restart keeps the record and restores three lives, score zero and wave one.

## How to change the family

- **Fixed shooter:** lane grid, formation/fire tables, formation rules in
  rules.ts; compose Projectile and Spawner for shots and opponents.
- **Brick breaker:** brick grid, brick rewards/health tables, paddle/ball rules in
  rules.ts; use swept collision instead of point-only ball tests.
- **Crossing:** lane grid, traffic/log tables, hop/carrier/goal rules in
  rules.ts; MovingPlatform and Trigger volumes cover carriers and goals.

Adapt the small composition in game.ts for new controls and actors. Keep the
host bridge and framework seat routing. Add tests for every replacement rule.
Never copy a reference game's branding, characters, art or maze layout.

## What is not here yet

Other arcade modes, multiplayer, a scrolling camera and resumable runs.
Only the record is saved, under a template/version-specific key. A mismatch
starts fresh. Touch has the engine's left stick; keyboard has buffered turns.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
