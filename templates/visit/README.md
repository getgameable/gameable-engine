# Gameable Engine visit template

A character's own page, and a person's first game: **where the character lives
and how people visit.** The studio's exporter hands it a character package, a
place and the owner's choices; the page shows the character in the place,
idling with its life clips, greets the visitor, listens (microphone or typed
text) and answers with a voice and a moving face.

```sh
npm install
npm run dev          # http://localhost:5188 — the engine's sample character in the white world
```

Point it at a real export with query parameters (every address on the page's
own site), for example:

```
/?character=/local/characters/<name>/character.json&name=<Name>&greeting=Hey!&mode=hangout&view=room
  &place=/local/places/<place>/world.spz&collider=/local/places/<place>/collider.glb
  &pano=/local/places/<place>/pano.png&placeBase=<scale>,<floor>,<flip>
```

`public/local/` is ignored by git: copy packages and places there to try them.

## The three modes

| Mode      | What the visitor gets                                                                                  | Controls                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `chat`    | The character faces the visitor, greets, and talks. Looks at the camera.                               | Drag to orbit (a little way round), wheel or pinch to zoom toward the aim, right-drag or two fingers to move the aim |
| `hangout` | The visitor walks round the place; the character turns to them, greets when they come near, talks then | WASD / arrows or the thumb stick, drag to look, tap the floor to walk there |
| `show`    | The character performs the clips its rig carries, the camera drifts round; stops to talk               | Drag to orbit, wheel or pinch to zoom toward the aim, right-drag or two fingers to move the aim |

## The input contract

Query parameters, or a same-origin JSON document named by `?visit=` (the publish
lookup), with the same fields. A parameter wins over the JSON.

| Parameter         | JSON field           | Meaning                                                                                    |
| ----------------- | -------------------- | ------------------------------------------------------------------------------------------ |
| `visit`           | —                    | Address of the JSON document                                                               |
| `character`       | `character`          | The character package's `character.json` (or a folder under `characters/`)                 |
| `level`           | `level`              | A lighter package's `character.json`: phones load it alone, computers first                |
| —                 | `levels`             | The lighter levels by name (`"512"`, `"256"`, `"128"`), each a `character.json` (below)    |
| —                 | `packages.*.bytes`   | Each package's size (`full`, `level`), for the wait's ring                                 |
| —                 | `packages.*.first`   | The first part of each package's points: the wait's particles take its shape (below)       |
| `talk`            | `talk`               | The conversation relay's base (`<talk>conversation`, `<talk>transcribe`)                   |
| `id`              | `id`                 | The name the relay knows the character by                                                  |
| `name`            | `name`               | The character's name on the page                                                           |
| `greeting`        | `greeting`           | What the character says to a visitor who arrives                                           |
| `mode`            | `mode`               | `chat` (default), `hangout`, `show`; the studio's `companion` means `chat`                 |
| `view`            | `view`               | `portrait`, `half` (default), `body`, `room`; `tight` / `medium` / `wide` too              |
| `place`           | `setting.splat`      | The place's splat (`.spz` or `.ply`); none means the white world                           |
| `placeLite`       | `setting.lite`       | A lighter splat of the same place, loaded on phones                                        |
| `collider`        | `setting.collider`   | The place's collision mesh (`.glb`), downloaded only in `hangout`                          |
| `pano`            | `setting.pano`       | The place's panorama, drawn behind the splat                                               |
| `placeBase`       | `setting.base`       | `scale,floor,flip` — the place's own base (`meta.json` `base`)                             |
| `placeAt`         | `setting.placement`  | `scale,height,turn,x,z` — the owner's placement (`host.environment.placement`)             |
| `placeColorSpace` | `setting.colorSpace` | `srgb` (default; a studio place) or `linear`                                               |
| `world`           | `world`              | A made world instead of a place: a world package's `world.json` or its folder              |
| `lite`            | —                    | `1` forces the phone load, `0` refuses it                                                  |
| `chat`            | —                    | `0`: the page does not talk (no talk controls, no greeting, no conversation); address only |
| `thing`           | `thing.splat`        | A thing's points (a studio object) shown instead of a character                            |
| `thingSize`       | `thing.sizeM`        | The thing's longest side, metres (`thing.heightM` too, when known)                         |
| —                 | `badge`              | The page's credit, `{show, href, text}`; without one the page keeps its own                |

`levels`: a phone shows 256, a headset the lightest then 256, read again on entering a view
(`src/levels.ts`). `packages.*.first` is `{src, sha256, count}`, asked for with its package
(`src/early.ts`).

Until the character is ready it shows the studio stage's waiting cloud (`src/wait/`):
particles where he will stand, and a ring that counts from the first file asked (his files
are nine tenths of it, his making the last tenth) to 100 when he is ready. The moment his
first part is in it is drawn, a still figure, soft (blurred) under a thinner cloud; when he is
ready the cloud goes and he comes sharp. Nothing of the character waits for the cloud. Talk
looks unavailable until he is ready; a press before then is kept and acted on when he is
(`src/page.ts`). The page tells a page that
frames it `gameable-wait` when the loading effect can be shown (a picture over it can fade
into it). If the character arrives first, the page skips the wait message. It sends
`gameable-shown` when the first copy is available and when the character is ready (`src/shown.ts`).

The place stands exactly where the owner put it in the studio: the same maths
as the studio's `envPlacement.ts` (`placeTransform` in `src/visit.ts`).

## What is here

```
index.html            the page: the backdrop and the canvas; everything else is built by page.ts
src/
  page.ts             the page's controls: the one-press talk button, the typing field, the dock, the waveform
  micWave.ts          the sound drawn on the talk button in a short picture (a card): the visitor's level, the character's
  level.json, actors/ the actor level: the character, PlayerStart, GameMode
  game.ts             THE FILE YOU EDIT — the rules: views, greeting, modes, the show routine
  visit.ts            the input contract, read once
  main.ts             runHost configuration: character guest or guest-free thing page
  instance.ts         page choices, phone load, scene and status lines to the game
  stage.ts            the place (splat, collision, panorama) or the white world
  thingFraming.ts     pure framing for the orbiting thing page in instance.ts
  talk.ts             the hello world's conversation and lip-sync wiring
  controls.ts         a tap on the floor (hangout); every other touch is the engine's input module
  sent.ts             the character sent to a tapped spot (hangout's tapSends rule, the room view's walk)
  xr.ts               a headset or a phone's room: the one button, the levels by device, the walk rule
  drawnFace.ts        a character whose eye and mouth are drawn (face2d.json): its face, hung, talking and blinking
  ui.ts, style.css    the controls as the rest of the page sees them; the one look
tests/                the contract and the rules, headless
```

`game.ts`, `sent.ts`, `actors/`, `level.json` and `levels/index.ts` run in the guest;
the other files stay in the browser. `game.ts` is
compiled into the wasm guest by `npm run build`.

## Talking locally

`/services/visit/` is proxied to port 8788: run the hello world's relay
(`npm run relay -w examples/wasm-hello`, see its README) and open the page with
`?id=greeter`. A published page passes its own relay with `?talk=`. A studio
character talks as itself (its persona and voice) when its relay entry names
its brain and NO story (`{ character: 'gameable-<slug>', a2f: 'isaac-gnm' }`):
a story the service does not hold made the character answer as a generic
assistant; a story is for a game copy of the brain with the game's rules.

## Gotchas

- **The page waits for nothing but the character.** The place streams in behind
  it; the panorama shows while the splat downloads.
- **Phones get the lighter load**: the `level` package alone (with its own pose
  corrections) and the place's `lite` splat. A computer draws the `level`
  package first and the full one takes over once it is ready. `?lite=1` tries
  the phone load on a desktop.
- **A place's colours are sRGB** (`placeColorSpace`, the default): `linear` is
  only for a place trained in linear light.
- **The walker needs the ground first**: in `hangout` the visitor steps in
  once the place's collision mesh is in the physics world.
- **A headset or a phone's room is the engine's too** (`gameable/xr`, GUIDE
  rule 13). The page boots exactly as before unless the device is a headset or
  a person pressed the button (`xrBoot`): the ordinary page shows the one
  button, "Enter VR" or "View in your room", where the browser has a view; the
  press reloads into the lighter path (`src/xr.ts`), the button reads ready,
  and that press enters; leaving reloads the ordinary page back. `?xrtest=1`
  (scripts only) adds the test levers, the frames card and the log.
- **She walks where you tap in the room** (the lighter path only). Once she
  is placed, a tap on the floor (a phone: the spot the ring shows; a headset:
  the right controller pointed at the floor, where a ring shows, and the
  trigger) sends her walking there through the engine's movement system, the
  same road as hangout's `tapSends: 'character'` (`sent.toward`, the status
  line `walkto:<x>,<z>,<px>,<pz>`): her own pace, a natural stop, then she
  faces the person. A ring marks where she is going until she stops. A tap on
  her, or at her feet, moves nothing; before placing a tap places; "Place here"
  re-places. On the table view the same tap moves her on the table. The game's
  HUD says `walking: 1` meanwhile. The emulator rig proves it as a clip
  (`tools/xr-emu/run-walk.mjs`).
- **Touch is the engine's.** The input module makes the first finger the
  pointer (drag to orbit or look, two fingers to zoom, a tap is a click) and,
  in `hangout`, the left thumb a stick that `input.axis2` reads; `overlay`
  draws it. Nothing here maps a finger to a mouse event.

- **The head's own face when speaking**: the relay asks for native face frames
  (`a2f: 'isaac-gnm'`) and the page ships `public/face/gnm_voice.json`; without
  the entry the 52 standard weights barely move these heads' lips (SPEAKING.md).

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.
