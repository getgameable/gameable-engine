# gameable/game-host

## What

The optional game-page runner, composing core and optional modules.

## When to use

Let the engine own boot, sandbox selection, XR, online attachment, Play,
pointer lock, readiness and failures. Extend `GameInstance` for page choices.

## Install

```sh
npm install gameable
```

## Minimal example

```ts
import { GameInstance, runHost } from 'gameable/game-host';

class MyGame extends GameInstance {}
void runHost({ game: () => import('./game'), instance: MyGame });
```

## API

`runHost(options: RunHostOptions): Promise<GameInstance>` selects a no-argument
instance class (base `GameInstance` when omitted). Constructor failure emits
`GAMEABLE_INSTANCE_FALLBACK` at error severity and uses the base instance.
Boot and online loop failures call `onFailure(error)`; the default shows the
engine failure card and leaves the room. Returning `'handled'` replaces it.
Global network failures belong to `installGameRuntime` alone; `onLoadFailure(message)` routes a
legacy loader's text failure through `onFailure`. `game: false` boots an engine page with no guest
(no features, sandbox or host loop); readiness reports `mode: 'page'`.

Hooks run in order: `inputOptions`, `physicsOptions`, `pageModules`,
`setupScene` (calls `setupLights`), `bind`, `installTestHooks` (test mode).
XR reads `hero` live; `readyCharacters` labels readiness. `onStart(reason)`
hides the hint. Override and call super to retain that behavior.
Physics defaults to none; non-predicting multiplayer clients always omit it.

## Gotchas

Use `gameable/host` for `makeSandbox`, `wasmGuest`, `onStart` and `startGame`.
Keep game data in the app; customise page choices through hooks.
