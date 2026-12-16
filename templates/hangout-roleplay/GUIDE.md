# The hangout-roleplay template: the guide for the agent

## What this is

Tideglass Commons grows Visit into a solo social space. The user supplies the
character through Visit's publish inputs; the third-person controller walks it
around a house, shop and pier. The cast file can give each visitor and the companion a different user character.

## The one rule

Edit `src/game.ts` for flow, `src/content.ts` for content, and `src/level.json` for
placements. Compose engine pieces before introducing a new actor.

| File                                   | What lives there                                             |
| -------------------------------------- | ------------------------------------------------------------ |
| `src/game.ts`                          | Shared start, keyboard input and return after ending a visit |
| `src/content.ts`                       | Jobs, outfit tints, weighted fish, dialogue and prices       |
| `src/activities.ts`, `src/stations.ts` | Station rules and engine interaction hooks                   |
| `src/town.ts`                          | Bite/timing bar, pet care and visitor navigation             |
| `src/save.ts`                          | Versioned JSON record and normal game-logic reapplication    |
| `src/hangoutHud.ts`, `src/townPage.ts` | Guest HUD to page controls and local storage                 |
| `src/main.ts`                          | Engine host configuration; page choices in `src/instance.ts` |
| `src/visit.ts`                         | Published character/place inputs; keep its same-origin rules |
| `tests/`                               | Start, activities, failures, save/load and restart           |

## How to change it

Add a job or outfit row, then expose its id in the page picker. Job rows name
their activity zone and reward. Fish rows define relative rarity weights,
success chances and sale prices. The four inventory stacks have fixed slot
capacities: update the inventory and save validation together when adding items.

Use E at the board, wardrobe, merchant and stall. Fishing uses E to cast/reel;
F feeds a companion. The page provides the same actions for touch. Reeling in
the middle band offers the species' success chance. Missed catches end one
attempt. End visit and Return exercise the session boundary without erasing
belongings. There is no compulsory winner in this social template.

## Limits

This is a solo demo, with no trading, vehicles, property claiming, multiplayer
persistence or competitive fashion judging. Dress-up changes the character tint;
it does not promise garment meshes. Saves are local version 1 game data under
a template-specific key. Invalid records start fresh. The game applies saves
through inventory, actor spawning and the material API, never engine snapshots.

The inherited host retains Visit's phone load, conversation and XR plumbing.
Walking and pet AI are authored for the desktop/touch world; room-scale placement
still needs testing for a production XR experience.

## Starting play

The page registers Play with `onStart` from `gameable/host` and calls
`startGame({ reason: 'player' })`. Capture and playtest use the same contract.
Pointer lock and sound are optional. Save loading completes before the page is
allowed to persist the first HUD record.

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.
