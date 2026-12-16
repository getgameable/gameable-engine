# Rhythm

## What

A tiny direct-mode rhythm game: eight bars of original CC0 kick-and-hat audio at
120 BPM in 4/4. Click **Start music**, listen for four count-in beats, then tap
**Space** on each beat until the song ends. Reload to replay.

Perfect (≤45 ms early or late) earns 100 points; good (≤110 ms) earns 50;
miss earns zero and resets the combo. A note expires more than 150 ms after its
beat. Presses during the count-in or after a note was already judged are ignored.
Three consecutive misses muffle the music; the next hit restores the dry bus.
The HUD shows score, combo, last judgement and the next zero-based chart beat
(`-1` means finished).

## Run

From the repository root, after the usual `npm install`:

```sh
npm run dev -w examples/rhythm
npm run test -w examples/rhythm
npm run build -w examples/rhythm
```

The start button unlocks browser audio. Headless tests exercise the same guest
without a renderer or audio device. Both dev and production builds use direct
mode; no wasm toolchain or character assets are needed.

## Files

- `src/game.ts`: fixed chart, one system, SDK beat-offset judging and pooled HUD.
  Options, chart and model are preallocated; the system creates no objects or
  strings. The HUD SDK serializes only changed values.
- `src/main.ts`: engine, input, audio, default HUD and direct sandbox wiring.
- `src/assets.json`: `song` and `tick` ids; file paths stay on the host.
- `tests/game.test.ts`: beat events and Space input through `gameable/test`
  (the public subpath for `@gameable/test-harness`).
- `scripts/make-audio.mjs`: deterministic 22050 Hz, 16-bit mono WAV generator.
  Run `npm run make:audio -w examples/rhythm` to reproduce `public/audio/*.wav`.
  These original synthesized sounds are dedicated to the public domain under
  [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); no samples are used.
  Together they occupy 707452 bytes (under 1 MB).
