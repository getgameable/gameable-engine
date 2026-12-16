# Mintworks Workshop

## What

An original solo workshop tycoon. Earn → buy → place → upgrade → earn faster. Rebirth at 500 coins
resets producers and purchases, restores 100 starting coins and permanently adds +1 to income.

## When to use

Start a persistent plot economy, garden or production business. Four fixed pads replace free placement.

## Install

Use the repository's existing workspace installation. The copied template keeps the third-person host,
Vite configuration, build scripts and dependency versions.

## Minimal example

Run the template's dev server, click the arena to Play, then walk to a pad. E buys its default producer.
Wait for a cycle and E collects. U upgrades, C buys a collector (80), G buys a guard (60), B rebirths.
The page buttons also offer a choice of three catalog producers on an empty pad.

## API

See GUIDE.md's file table. Tune `src/content.ts`, author pads in `src/level.json`, replace the user's
characters through `src/assets.json`, and keep rules in `src/game.ts` and the economy modules.

## Gotchas

The rival takes half a store only after walking to it; staying within 3 m or buying a guard blocks theft.
Output stores cap at 200. Income/s is nominal, before store caps and theft. Collector purchases sweep
on completed cycles. Offline income pays straight to coins at the current rate for at most one hour.
A versioned JSON game-data record is published through the HUD and saved every five seconds and on
pagehide in localStorage, key `gameable.tycoon.saveVersion.1`. Fresh level loading creates pad actors
and physics; startup applies saved producers, inventory and income attributes through game logic.
saveVersion 1 only; corrupt records, old snapshot envelopes and version mismatches start fresh.
Saves stay in this browser; there is no cloud sync, multiplayer economy or final match victory.

Run the tests with `npm test`. They drive the real guest with the engine harness.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
