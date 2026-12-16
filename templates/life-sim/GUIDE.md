# The life-sim template: the guide for the agent

Read `docs/kit/GUIDE.md` first. This page describes the life simulation skeleton;
README.md lists its files and commands. AGENTS.md maps each engine piece.

## When a brief routes here

Life choices for characters, cozy town friendships, days and moods, relationships
and a week in a village where people react to choices. Third-person, solo first.
Choose another template for combat, racing, trivia or a single character chat.

## What it carries ready-made

- GameMode rounds as days and morning/afternoon/evening phases, action budgets,
  sleep, exhaustion and a final summary.
- Four cast-based neighbours following a data-table routine via AIController.
- Ability-system mood, energy and hunger; relationships and emerging traits.
- Stage/moment conversations with three replies and seeded non-repeating lines.
- Eat, work, sit and sleep Interactables. Coins are an inventory item stack.
- A retained people/reply panel and need bars. Local versioned JSON game-data saving.
- The third-person base's host page, sandbox, camera, touch and XR plumbing.

## The one rule

Change tables before writing systems. Add content rather than replacing the
calendar, seat bridge, movement, inventory or ability system.

## Files and how to change them

| File                                                       | Change                                                |
| ---------------------------------------------------------- | ----------------------------------------------------- |
| `src/game.ts`                                              | Days, actions per moment, movement and camera         |
| `src/cast.json`, `src/assets.json`                         | Cast characters, never prescribed identities          |
| `src/level.json`                                           | Neighbours, named routine targets and activities      |
| `src/content.ts`                                           | Effects, stages, routines, replies, items and endings |
| `src/{arden,brook,cleo,dev}.json`                          | Lines keyed by cast id, stage and moment              |
| `src/actors/Neighbour.ts`, `src/actors/Place.ts`           | Thin component composition/hooks                      |
| `src/calendar.ts`, `src/choices.ts`, `src/conversation.ts` | Interpret authored choices                            |
| `src/hud.ts`                                               | Day, actions, needs, people and replies               |
| `src/pageLife.ts`, `src/save.ts`                           | Engine seat pose and durable game-data slot           |

Use the user's cast ids in content; replace manifest assets as the base does.
For more neighbours add schedule/dialogue rows and matching Neighbour/AIController
placements. Keep at least two line variants per conversation key. Add an activity
row and an effect, then place an Interactable with that `activity` id.

## In a headset and in a room

The third-person base keeps the over-shoulder view and tabletop alternative;
`src/xr.ts` owns the view settings. Keep engine UI and touch controls available.

## What is not here

House construction, furniture editing, real-time aging, family trees, multiplayer
or cloud saves. Saves belong to the same build and `saveVersion` (currently 2).
Sleep advances one moment. Hunger is fullness, not a damage timer. Ending a run
summarises each relationship, mood trend and dominant trait; restarting clears it.

## Starting play

Use the base page's `onStart` / `startGame` contract. LifeMode gates its start on
`ctx.started`; capture and playtest use the same path. Audio and pointer lock are
optional. Keep the pointer available to select replies.

The guest builds JSON game data; the page stores it under
`gameable.life-sim.saveVersion.2`. Startup options return it to the guest, which
applies phases, needs, coins, positions and placed activities with public SDK
operations. Invalid data starts fresh. Saves are taken on choices/phase changes;
continuous walking between choices is not saved until the next change.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
