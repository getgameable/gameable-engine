# AGENTS.md

## What this is

Little moments is a solo third-person life simulation. Live seven days, each with
morning, afternoon and evening. Spend two actions per moment on conversation,
food, market work or rest. Sleep skips the remaining actions. Your choices change
needs, relationships and traits; the final evening gives a personal summary.

## The one rule

**Change content tables before writing systems.** Edit `src/level.json` for places,
`src/content.ts` for rules content, `src/{arden,brook,cleo,dev}.json` for conversations
and `src/cast.json` for the user's characters. `src/game.ts` sets days and actions.
Never edit engine packages. If an engine feature is missing, say so instead of working around it.

## Files

| File                                                                            | What to change                                               |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `src/game.ts`                                                                   | Days, actions per moment and movement rules                  |
| `src/level.json`                                                                | TargetPoints, navigation, neighbours and activity placements |
| `src/cast.json`, `src/assets.json`                                              | Cast slots and their manifest character ids                  |
| `src/content.ts`, `src/dialogue.ts`, neighbour JSON                             | Schedules, effects, prices, thresholds, endings and lines    |
| `src/calendar.ts`                                                               | GameMode hooks for moment budgets and ending                 |
| `src/state.ts`                                                                  | PlayerState needs, inventory and game state shape            |
| `src/choices.ts`, `src/conversation.ts`                                         | Action and reply interpretation                              |
| `src/systems/life.ts`, `src/hud.ts`                                             | Input, movement and retained HUD                             |
| `src/pageLife.ts`, `src/save.ts`, `src/persistence.ts`, `src/saveValidation.ts` | Host seating bridge and versioned persistence                |
| `src/main.ts`, `src/instance.ts`, `src/session.ts`                              | runHost configuration, page choices and features             |
| `tests/`                                                                        | Headless guest-loop tests and routing checks                 |

## Engine pieces

| Piece                                | What it does here                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------------- |
| GameMode phases + rounds / GameState | Moments, days, match end and phase mirror; LifeMode only supplies hooks                   |
| PlayerController + PlayerState       | Route the solo seat to its hero and retain per-player state                               |
| abilities + defineEffect             | Mood, energy, hunger, action modifiers and tired/seated tags on LifePlayerState           |
| inventoryComponent                   | Currency is the `coin` item stack; no separate wallet                                     |
| defineDataTable                      | Schedules, stages, activities, items, replies, conversations and endings                  |
| CharacterPawn + AIController.moveTo  | Neighbours walk over NavigationBounds to named TargetPoints                               |
| Interactable + interactable          | Engine handles proximity/input selection for people and places                            |
| createThirdPersonController          | Hero locomotion and follow camera from the base template                                  |
| WorldText                            | Place names in the village                                                                |
| Public SDK persistence operations    | GameMode phase advancement, placed actor spawning, needs, inventory and positions         |
| characters.seat                      | Page reads the seated HUD intent and supplies bench/feet/floor objects to the engine pose |

New actors only compose these pieces: **Neighbour** adds a conversation hook to
CharacterPawn and interactable; **Place** adds an activity id to Interactable;
**LifePlayerState** attaches needs and a bag to PlayerState. **LifeMode** derives
GameMode, without a separate clock or match state machine. `state.life` belongs to
the mode; the game builds a separate JSON record for durable saves. No actor stores live handles in state.

## How to change it

Add a cast slot with a unique id, corresponding Neighbour and AIController in the
level, schedule row and stage/moment dialogue rows. Existing cast slots can use any
character manifest id. The placeholder shares a CC0 sample rig across all slots;
it is not a prescribed character. Sitting needs a rig the engine can pose.

Change thresholds in the stage table and the ending table together. Each reply
has a closeness change, an ability effect and a trait. Dialogue chooses a seeded
line and excludes that neighbour's last index, including across moments. Keep at
least two variants per key. Opening a conversation reserves the choice; committing
a reply spends its action. Sleeping advances one moment, not an entire day.
Zero energy automatically applies sleep and advances once. Hunger is a fullness
attribute: eating raises it. Low hunger is shown, but never kills the hero.

## Hard rules

Game code imports only `gameable`; host code stays in the page. Assets are manifest
ids. No DOM, clocks or unseeded randomness in the guest. Do not allocate in idle
systems; rebuild HUD/UI only on state revision changes. Turn with SDK helpers.
Use STYLE.md tokens and engine UI widgets. Keep direct and wasm rules identical.

The game publishes versioned JSON data to the page, which stores it under
`gameable.life-sim.saveVersion.2`, with `saveVersion: 2`. Startup options hand it
back to the guest. The game advances GameMode phases, respawns saved Places, sets
needs and positions, and fills the coin inventory through public SDK operations.
No engine snapshot is used. Version mismatch, invalid data or denied storage start fresh. Saves are for this build; bump the version
when the actor schema/content becomes incompatible. R or the ending's button
rebuilds the level and its PlayerState, clearing the old week. There is one local
save slot, no cloud sync or multiplayer. The seat is released on movement, phase
advance, conversation or another activity. A final action advances immediately.

## Starting play

The base host uses `onStart` and `startGame({ reason: 'player' })`; capture/playtest
may use `window.__gameable.startGame()`. LifeMode waits for `ctx.started`.
Pointer lock and audio are optional. The page keeps the pointer free for replies.

## Commands

Run `npm run dev` here. From the repo root run
`npx vitest run templates/life-sim`,
`node tools/typecheck-apps.mjs templates/life-sim`,
`npx eslint templates/life-sim` and `npx prettier --check templates/life-sim`.
`npm run build` uses the base guest-component build and Vite host build.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
