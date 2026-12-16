# The survival-craft template: the guide for the agent

Read docs/kit/GUIDE.md first. This is an original camp survival demo called Ember
Clearing. See README.md for commands and AGENTS.md for engine composition.

## When a brief routes here

Gather/craft/build/survive in a forest: hunger, warmth, fire fuel, walls and night
creatures. Start here for the survival-craft cards' core loop; their larger worlds,
creature capture and worker automation need additional game content and rules.

## The one rule

Reach dawn after N nights. Default N is five. Dying loses half the bag and pauses
movement until morning; structures and the day/night clock remain.

## What it carries ready-made

The third-person hero, host page, sandbox, audio/input, character assets, follow
camera and XR entry. Six harvest nodes, recipe panel, inventory hotbar, stat bars,
placed fire, two-metre wall sockets, nocturnal AI, local browser saves and restart.

## What a game customises

| File                             | Purpose                                      |
| -------------------------------- | -------------------------------------------- |
| src/game.ts                      | Night target and phase duration settings     |
| src/content.ts                   | Items, recipes, nodes, waves, phase look     |
| src/level.json                   | Layout and actor placement                   |
| src/actors/                      | Camp, harvest and creature behaviour         |
| src/crafting.ts, src/building.ts | Crafting and build validation                |
| src/assets.json                  | Substitute the user's hero for char.hero     |
| src/main.ts, src/page.ts         | runHost configuration, save slot and restart |

Change recipes as data; keep all item ids in the inventory catalog. A station recipe
requires a lit fire within four metres. Place a fire with C; B places a wall at the
nearest two-metre grid socket four to eight metres from camp. Solid walls have a
navigation blocker. Keep resource nodes out of those sockets.

## In a headset and in a room

The copied third-person XR host offers the over-shoulder view and table view. Input
and desktop craft keys are the demo's defaults; a full touch/XR crafting menu is not
provided. Replace the HUD/input surface when targeting those devices.

## Starting play

Use the host's onStart/startGame contract. Gameplay waits for ctx.started. R or New
run clears the save and reloads. Version 1 JSON game data saves every five seconds and on exit. On Play the guest
applies it through normal actor construction, SDK inventory/attributes and GameMode
phase APIs. Corrupt records or version mismatches start fresh. Effect pulses and AI
paths restart, and the HUD record can lag by one second. Clear after editing rules.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
