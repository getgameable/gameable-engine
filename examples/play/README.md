# Portable bundle player

## What

The app builds a fixed loader page and a generic engine runtime as separate static artifacts.
This is an app workspace because it produces deployable browser files, rather than
an npm API. It contains no game definition or game-specific page code.

## When to use

Use for published `gameable bundle` games at `/g/<gameId>/<slug>`. Existing
template pages, including race, keep their own presentation. The public store
at `/games` lives in a separate repository.

## Install

Run `npm install` at the repository root. Then:

```sh
npm run build -w examples/play
```

The build writes `dist/engine/<compositionId>/player.js`, its chunks and assets,
`frame.html`, `frame.js`, `frame.css`, and readable `composition.json`. Upload that directory unchanged under the storage
base's `engine/<compositionId>/`. The id is the first 16 hex characters of SHA-256
over canonical JSON containing the exact core cohort version and optional module
versions sorted by id. The release inventory defines core and optional packages;
the player includes animation, bundle, character, net, rooms and world.
The loader checks this metadata against schema 2 manifests before embedding the storage-origin frame. Schema 1 bundles retain their original `engine/<version>/` mapping.
The independent `dist/loader/` holds the loader page and small script/styles.

## Minimal example

Serve the loader's assets at `/loader/` and its `index.html` at every `/g/*` route.
Set its `gameable-storage` meta tag to the HTTP storage base on a **different
origin** from the loader. Same-origin embedding is refused. Optional
`gameable-rooms` selects the rooms endpoint; otherwise the loader uses its own
origin's `/services/rooms/`. It passes an absolute rooms URL to the frame.
The rooms server's `ORIGINS` must include the **storage origin**, because online
connections now originate there. Storage must allow cross-origin GETs from the
loader, allow framing by the play origin, and serve HTML, JavaScript, CSS and wasm
with their proper MIME types.

Publish `{ "version": "1.0.0" }` as `games/tiny-game/live.json`, alongside the
immutable output from `gameable bundle --id tiny-game --version 1.0.0`.
Open `/g/tiny-game/any-slug?solo`. A session resolves live once and pins that
manifest until reload. The slug is corrected with `history.replaceState`.

Embed `/g/<gameId>/<slug>?embed=1` to fill an iframe without the site header.
The play page posts `{ source: 'gameable-embed', v: 1, event, message? }` to the
parent, targeting the referrer origin or the play origin if the referrer is empty.
The events are `ready`, `error` (with a message), and `exit`. For bundles,
`ready` follows the runtime's start handshake. For site releases, it follows
the loader mounting the site's iframe.

## API

The loader embeds `engine/<compositionId>/frame.html` with
`sandbox="allow-scripts allow-same-origin allow-pointer-lock"` and
`allow="fullscreen; gamepad; autoplay; microphone"` (a game asks the player for the microphone itself). `allow-same-origin` depends on the enforced
separate storage origin. The frame imports the selected runtime, which exports:

```ts
const { start } = await import(`${storageBase}/engine/${manifest.engine.compositionId}/player.js`);
const session = await start({
  storageBase,
  gameId: manifest.gameId,
  manifest,
  mount: document.querySelector('#player'),
  mode: 'solo',
});
await session.dispose();
```

`mode: 'online'` uses the declared multiplayer feature and sends the manifest's
`gameId` and exact `version` to the room server. `roomCode` joins a room; `new` and
`quick` retain the engine's existing matchmaking conventions. `roomsUrl` overrides
the default endpoint. `?solo` selects local play, including the in-page authority
for multiplayer games. Player camera settings accompany the compiled guest; its
camera commands drive the generic host camera. Static level colliders are prepared
before local guest init, while the world bridge handles guest world commands.

## Gotchas

The frame and loader accept messages only from each other's exact origin and window.
The versioned protocol is `gameable:frame:v1:ready|heartbeat|error|exit` and
`gameable:parent:v1:start|stop`. Heartbeats come from animation frames every 500 ms.
The loader removes the iframe and shows an error after more than three seconds
without a heartbeat while visible, including a frame that never becomes ready.
Hidden time is ignored, with a fresh deadline on visibility changes. The frame
fetches the pinned immutable manifest, never a second live pointer.
Browser site isolation provides the process boundary; verify it on the target browser.

The loader reports unknown games, missing published versions and unavailable
engine compositions, including missing or mismatched runtime metadata. The runtime
validates settings and its embedded composition before booting.
It owns the canvas, loading/error presentation, host modules, sandbox and teardown.
It does not reproduce scenery or controls authored in a template's page code.

`npx vitest run examples/play packages/cli packages/bundle` includes a test that
builds both artifacts into temporary storage, serves them with an in-process HTTP
server, resolves the loader and initializes the downloaded tiny-game wasm guest
with real Jolt physics configured by its settings. Node cannot render WebGPU, so
that test exercises the shared settings/guest acquisition through a headless host.
It does not decode the fixture's LFS visual/collider pointers. A browser test with
real assets still needs to verify rendering, input/audio, optional character
features, collider loading, online matchmaking and canvas teardown.
