# Presentation

## What

Pure settings validation and match transport contracts for the portable player.
No browser renderer or guest SDK API is added here.

## When to use

Use this contract before allocating player resources or publishing a bundle.

## Install

```sh
npm install gameable
```

## Minimal example

```ts
import { parseSettings } from 'gameable/presentation';
const settings = parseSettings({
  features: {},
  world: {},
  physics: {},
  maxPlayers: 1,
  sendHz: 20,
});
console.log(settings.maxPlayers);
```

## API

`parseSettings(value, assetIds?)` validates and copies JSON data. Legacy host-only
settings omit `schemaVersion`; authored `ui`, `gameplay` and `scene` require settings
schema version 1 (independent of bundle schema version). All option objects are
closed: stale fields, callbacks and arbitrary renderer code URLs are rejected.
`ui.modules` optionally declares built-in module IDs with version 1; duplicate
IDs, including multiple HUD writers, are rejected. Each keyed UI option schema
also has a fixed built-in renderer contract; renderer versions default to 1.
`raceCandy` is the engine-owned gameplay/scene theme; the shell is `gameable`.
Character change policy is `lobby-unready-swap`.

The game root's `settings.json` is read by bundle and direct serve. Its features,
world, camera, seats and send rate must match `src/game.ts`. Gameplay settings
must also be embedded in the existing definition's `rules.gameplay`, so the CLI
can compare guest module data without adding a guest API. Character IDs must
appear in the definition's assets and in the bundle asset manifest. Gameplay
characters/spawns are seat-sized; floors/movers/checkpoints respect entity
capacity. Match deadlines, checkpoint order, shape dimensions and unit rotations
are validated before resource allocation.

`definitionSettings` derives legacy host settings. `assertDefinitionSettings`
rejects authored host/guest drift. `MatchModel` retains the authority's phase,
round, revision, roster and private sequenced cue history. Ready is null, Loaded
is `{ round }`, Freeze is `{ frozen }`; the existing race message names and
8/64/32-byte limits remain unchanged. Model revision must change when reused
roster/event arrays mutate; renderers consume authority placement and readiness.

## Gotchas

Authored physics cannot choose `wasmUrl`. A legacy `src/physicsOptions.ts` may
choose that host URL, but it is stripped before serialization. If both physics
sources exist their validated data must match. Scalar world gravity becomes
`[0, gravity, 0]`; vector world gravity is retained. Physics settings and world
gravity must agree. There is no runtime guest settings fetch: import settings
into the script at build time. These contracts select future engine-owned
modules; this package does not yet mount their drawings or run their gameplay.
