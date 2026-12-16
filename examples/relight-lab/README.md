# Relight lab

An exported studio character standing in a place, every light set from a script, so a picture can be
taken again exactly. Written for a re-lighting study; nothing here is a product control.

The characters and places are never committed. Point `RELIGHT_LAB_ASSETS` at a folder that holds
`characters/<name>/character.json` (an exported package) and `places/<name>/place.spz`:

```bash
RELIGHT_LAB_ASSETS=/path/to/assets npx vite        # http://127.0.0.1:5420/?character=Ari&place=manor
```

`window.__lab` is the whole interface: `camera`, `turn`, `key` (a far light), `lamps`,
`characterLighting`, `placeLighting`, `keyLight` (the shadows' light), `shadows`, `motion`.

- `node tools/shots.mjs <shots.json> <out dir>` takes a list of pictures in one headless browser with
  WebGPU on (each shot is a script run on the page).
- `node tools/clip.mjs <out dir> <name>` records the key travelling once round the character, then a
  lamp carried past as she turns (needs `ffmpeg` on the path).
