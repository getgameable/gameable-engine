# gameable/audio

## What

The audio `EngineModule`: a four-bus WebAudio graph (`master` over `sfx`,
`music`, `voice`), pooled one-shot playback by sound handle, positional voices
through an HRTF `PannerNode`, a listener driven by a position and a quaternion,
an `ended` pool the host turns into `sound-ended` events; streamed music with
crossfades, playlists and sample-locked stems; a beat clock on the AudioContext
clock that schedules sounds exactly on the beat and reports beats to the game;
per-bus effects (reverb, low-pass, high-pass, compressor) with presets; and a
low-pass per positioned voice for distance and occlusion.

It has no three.js dependency — positions and rotations are plain
`[x, y, z]` / `[x, y, z, w]` arrays.

## When to use

Your game plays sound or music. Put `audio()` in the engine's module list; the
guest emits `play-sound`, `play-music`, `set-bus-fx` and the other audio
commands and the host maps them onto `engine.get('audio')`. Game code never
imports this package: it calls `ctx.audio` and `ctx.music` from `gameable`.

## Install

```sh
npm install gameable
```

Inside this repository the package is a workspace member and needs no install.

## Minimal example

```ts
import { audio } from 'gameable/audio';

// `init` builds the engine and returns it, so it is published as the 'audio'
// service. Before `init` there is no engine and no AudioContext at all.
const mod = audio({ masterVolume: 0.8 });
const engine = mod.init(ctx);

// A play-sound command carries an asset handle, never a URL. The first shot
// awaits the decode; every later one reads the settled buffer straight back.
const buffer = mod.decodedAsset(pistolHandle) ?? (await mod.decodeAsset(pistolHandle));
engine.play({ id: 1, buffer, pos: [3, 0, -4], volume: 0.9, bus: 'sfx' });
engine.setListener([0, 1.7, 0], [0, 0, 0, 1]);

// Once per frame: pump the engine, then drain the ended pool.
mod.update(1 / 60, 0);
for (const soundId of engine.ended) emitSoundEnded(soundId);
engine.ended.length = 0;
```

## API

- `audio(options?)` — the `EngineModule` factory. `id` is `'audio'`, `order`
  defaults to 30, and `init` returns the engine (so it is published as the
  `'audio'` service) and arms the phone unlock (`module.unlock`). `service` is
  the same engine, `null` before `init` and after `dispose`;
  `decodeAsset(idOrHandle)` bridges a manifest asset to an `AudioBuffer`, and
  `decodedAsset(idOrHandle)` returns that buffer synchronously once the decode
  has settled, so the host can play a repeated sound inside the frame that
  asked for it.
- `createAudioUnlock(context, { target?, playback?, keepAlive?, onChange? })` —
  sound on the first touch on every phone: the resume and a silent sample in
  the tap, the page as media under the silent switch, a silent loop for an
  older iPhone, again after a call suspended the context.
- `createAudioEngine({ context?, masterVolume? })` — the engine on its own, for
  tests and for hosts that already own an `AudioContext`.
- Engine surface: `context`, `buses.{master,sfx,music,voice}`,
  `decode(id, data)`, `play({ id, buffer, pos?, volume?, loop?, bus?, when?,
pitch? })`, `stop(id, fadeMs?)`, `setListener(pos, rotQuat)`,
  `setVolume(id, v)`, `setBusFx(bus, { preset?, reverb?, lowpassHz?,
highpassHz?, compressor? }, fadeMs?)`, `setOcclusion(id, amount, fadeMs?)`,
  `music`, `update()`, `ended`, `resume()`, `dispose()`.
- `engine.music` — `play({ tracks?, stems?, stemGains?, grid?, fadeMs?, start?,
loop?, volume? })`, `stop(fadeMs?)`, `setLayer(i, gain, fadeMs?)`,
  `nextGridTime(quantize, subdivision?)`, `prime()`, `update()`,
  `drain(onBeat, onTrack)`, `playing`, `blocked`, `grid`.
- Presets (`FX_PRESETS`): `dry`, `room`, `hall`, `cave`, `underwater`, `radio`,
  `muffled`, `arena`. `distanceLowpass` option (`near`, `far`, `minHz`; default
  8 m, 80 m, 2.5 kHz; `false` for none).
- From game code (`gameable`): `ctx.audio.play(asset, { entity?, volume?, pitch?,
looping?, bus? })`, `stop(sound, fadeMs?)`, `playOnBeat(asset, { quantize?,
subdivision?, volume?, bus? })`, `fx(bus, preset, { reverb?, lowpassHz?, highpassHz?,
compressor?, fadeMs? })`, `occlude(sound, amount, fadeMs?)`; `ctx.music.play(asset |
assets, { bpm?, beatsPerBar?, firstBeat?, fadeMs?, start?, loop?, volume? })`,
  `stems(assets, { gains?, ... })`, `layer(i, gain, fadeMs?)`, `stop(fadeMs?)`, and
  `beat`, `bar`, `beatInBar`, `bpm`, `offsetMs()`, `nearestBeat()` from the `beat` events.
- `gameable/audio/testing` — `createFakeAudioContext()`,
  `createFakeAudioBuffer(duration)` and `asAudioContext(fake)`, a
  dependency-free fake for node tests in any package.
- Commands: `play-sound`, `stop-sound`, `set-listener`, `play-music`,
  `stop-music`, `set-music-layer`, `play-sound-on-beat`, `set-bus-fx`,
  `set-sound-occlusion`.
- Events: `sound-ended`, `beat` and `music-track` arrive in the next
  `frame-input`.

## Gotchas

- Browsers keep the context suspended until a user gesture; before the first
  touch, key or click, `play` is silent.
- `ended` is a pool, not a stream. `update` appends to it and never clears it —
  the host must do `ended.length = 0` after turning it into events. It stops
  growing at 256 handles, so a host that never drains it cannot leak.
- `maxVoices` defaults to 32; `concurrency` groups default to max 4, `stopOldest`, 30 ms retrigger; `play({ group })` overrides the asset/id group; stolen voices fade 30 ms and report `ended`.
- `reservedBuses` defaults to music and dialogue (`voice`); `stats()` reports `{ voices, reserved, dropped, stolen }` (excluding fade tails); explicit stops do not report `ended`.
- `update()` times voices on `context.currentTime`, so a long frame, a
  background tab or a `timeScale` change cannot drift playback and
  bookkeeping apart; a suspended context advances neither.
- Sounds are addressed by manifest id, never by URL. `decode` caches by that id,
  so decoding the same asset twice costs nothing.
- Voices are pooled and `update` allocates nothing, so it is safe in the frame
  loop. Do not hold on to the `GainNode` behind a voice: it is recycled.
- A single music track **streams** through an `<audio>` element, so a long
  track costs the browser's media buffer, not its decoded PCM. Stems are
  decoded whole (`seconds x sampleRate x channels x 4` bytes each) because only
  buffers stay sample-locked; keep them short loops. Above 48 MB of stems in one
  `play` the player warns.
- A track on another origin needs CORS headers: without them the element plays
  **silent** through WebAudio. The decks are created with
  `crossOrigin = 'anonymous'`.
- Phones refuse `element.play()` outside a gesture. The module primes both music
  decks inside the first tap; a play that was still refused sets
  `music.blocked` and is retried on the next tap.
- Beats are reported as **heard**: `context.currentTime` minus
  `outputLatency`. `nextGridTime` is in context time, which is what
  `play({ when })` wants: a scheduled sound and the music are delayed by the
  same latency, so they line up.
- The game states the tempo (`bpm`, `beatsPerBar`, `firstBeat`); nothing detects
  it. A looping track must be a whole number of bars or the grid drifts at the
  loop point.
- A bus's effect chain is built the first time `setBusFx` names it and only
  re-parameterised after that. Reverb impulse responses are generated, not
  loaded; each convolver costs CPU, so put reverb on a bus, not on many voices.
- Occlusion is a number the game sends (usually from a raycast it already
  does); the engine does not raycast.
- `dispose()` closes the `AudioContext` only when the engine created it. A
  context you passed in stays yours. `dispose()` before `init` is a no-op —
  there is nothing to close.

## See also

- [Play a sound](../../docs/recipes/play-a-sound.md)
- [Engine modules](../../docs/concepts/modules.md)
