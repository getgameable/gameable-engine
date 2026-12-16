# Tideglass Commons

## What

An original seaside hangout: walk, take a job, fish, sell catches, adopt and feed
a companion, and choose your character's colour. Two visitors wander and greet you.

## When to use

Use for solo roleplay towns, pet care, collecting, fishing or simple dress-up.
The routing manifest explains what this small demo does and what needs extending.

## Install

In a normal installed Gameable workspace, run `npm run dev -w @gameable/template-hangout-roleplay`.
The package scripts and dependencies match Visit, including direct and wasm builds.

## Minimal example

Press Play. WASD moves; drag to orbit. At the commons board press E to choose a
job. Cook at the east shop stall, or fish at the north pier. Wait for a bite,
then reel in the middle of the bar. Sell fish at the shop; adopt for 5 coins,
buy food for 1 coin and press F to feed. Pick colours at the west house.
The page buttons provide each action too. End visit freezes activities; Return
resumes with belongings retained.

## API

Start at `src/game.ts`; content lives in `src/content.ts`, placements in
`src/level.json`. `AGENTS.md` maps files and engine pieces; `GUIDE.md` describes
how to extend them. Visit's character/publish inputs still load the user's own
character. Set `src/cast.json` entries to give visitors and the companion their
own same-origin published packages; null entries reuse that character.

## Gotchas

Saves contain `{ saveVersion: 1, coins, inventory, pet, happiness, outfit, role }`.
The page stores game data under `gameable:hangout-roleplay:save-v1`; invalid or
incompatible saves start fresh. Storage is local and optional. Saves do not
include position, visitor paths or an unfinished cast. No engine snapshots are
used. No trading, vehicles, garment assets, competitive judging or multiplayer
are supplied. The inherited Visit host keeps its platform and XR loading paths;
a browser/WebGPU and XR visual playtest remains separate from headless checks.

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.
