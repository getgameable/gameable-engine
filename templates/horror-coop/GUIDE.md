# The horror co-op template: the guide for the agent

Read `docs/kit/GUIDE.md` first for the kit standards. The README beside this
file describes the playable demo and the files.

## When a brief routes here

Team exploration of dark interiors, scavenging, quotas, extraction, room keys,
hiding or ghost investigation. The shipped game is a salvage run; ghost tools,
hotel generation and video objectives are extensions, not existing features.
Solo stalker games and deathrun courses belong to other families.

## What it carries ready-made

- FPS host, splat environment, capsule walking, XR, audio unlock and start gate.
- Three GameMode phases and days, cumulative quotas, weighted inventory loot.
- Signal-controlled archive door, entry door, locker concealment.
- Camera flashlight with draining battery, darkness fear and a host vignette.
- Sprint stamina with delayed recovery and exhaustion lock.
- A sight/hearing threat and two AI companions that follow, collect and die.

## The one rule

Use the engine's actors first. Keep content in tables and placements in JSON.
The engine-pieces table in AGENTS.md explains every custom actor.

## Files and what a game customises

| File                        | Purpose                                                             |
| --------------------------- | ------------------------------------------------------------------- |
| src/game.ts                 | Controls and ordered systems                                        |
| src/content.ts              | Quotas, weights, value, threat and puzzle rows                      |
| src/level.json              | Original room layout and placements                                 |
| src/cast.json               | User character manifest ids                                         |
| src/cargo.ts, src/actors.ts | Inventory, attributes and small actor hooks                         |
| src/mode.ts, src/crew.ts    | Round settlement and AI decisions                                   |
| src/flashlight.ts           | Guest camera flashlight and battery rules                           |
| src/hud.ts, src/pageHud.ts  | Quiet HUD and fear overlay                                          |
| src/main.ts                 | Packaged host call; edit choices in src/instance.ts and assets.json |

## In a headset and in a room

The FPS base's through-the-eyes headset view and table-sized phone view remain.
Change view choices in src/instance.ts and src/xr.ts. Device playback and rendering
need browser verification beyond headless gameplay tests.

## What is not here

Live co-op, proximity voice, evidence tools, video recording, carts, procedural
hotel assembly and underwater locomotion. Room adaptation must replace bot
roles through GameMode and apply authority to shared interactions. No between-visit save; a future save must be versioned game data.

## Starting play

The page registers `onStart`; clicking calls `startGame({ reason: 'player' })`.
The guest waits on `ctx.started`. Capture and playtest use
`window.__gameable.startGame()` and skip pointer lock for capture. Enter deploys
from briefing, X extracts near the bay, Enter advances the day, R restarts an
ended contract. Keep pointer lock and sound optional.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
