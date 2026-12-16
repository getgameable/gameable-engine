# World walk

A made world, playable at once. The page opens a world package (one folder with
a `world.json`: [the format](../../docs/concepts/worlds.md)), and the engine's
sample character walks in it: the walls stop it, the loose things can be
pushed and make their own sounds, and every thing, loose or part of the place,
has its name.

```sh
npm install
GAMEABLE_WORLDS_DIR=/path/to/worlds npm run dev -w examples/world-walk   # http://localhost:5430
```

`GAMEABLE_WORLDS_DIR` is a folder of world packages, one sub-folder each. The
packages are hundreds of MB and are never committed; without the variable the
page looks in `public/worlds/` (ignored by git).

## What is on the page

| Control          | Does                                                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The world list   | Picks the world, when the folder holds several (the page reloads with it)                                                                                                                    |
| Names            | Each thing's name over it and its box: mint for loose, grey for fixed                                                                                                                        |
| Things as points | The loose things drawn as their points instead of their models (shown when the world gives them points)                                                                                      |
| Ride             | Gets on and off a thing that can be driven (shown when the world holds one; it presses F for a touch screen). The walker sits on it: hips on the seat, hands on the grips, feet on the rests |
| Put things back  | Every loose thing back where the package placed it                                                                                                                                           |
| The card         | The world's name, how many things, the nearest one, the last one knocked                                                                                                                     |

Keys: WASD walk, shift runs, space jumps, the mouse turns the view after a
click (Q and E turn it without one). Touch: the left thumb walks, a drag turns
the view. Riding (F, or the Ride control, beside a thing that can be driven): W
and S are the throttle (S backs up once stopped), A and D steer, space brakes;
the left thumb does the same. The view sits behind the thing; F again gets off
and the walker stands beside it (getting on and off are cuts: there is no
climbing on yet).

The walker is the engine's sample character. A measurement may have it be a
studio character instead: set `GAMEABLE_CHARACTERS_DIR` to a folder of exported
characters (or drop them in `public/characters/`, ignored by git) and, in the
browser's session storage, `world-walk.character` to a folder's name. Nothing
on the page sets it.

## What is here

```
vite.config.ts   serves /worlds/ from GAMEABLE_WORLDS_DIR, and /worlds/index.json (the list)
index.html       the page: the card, the controls, the loading bar
src/main.ts      the host: the engine, the world module, the bridge to the game
src/game.ts      the game, in the guest: walk, the walk limit, "near you", "knocked"
```

`src/game.ts` never learns which world it is in. It hears `world-event`s
(`loaded`, `hit`) and asks the SDK's `things` facade: `things.world.spawn` for
the start, `things.near(feet, 1.2)` for the card, `things.limit` for an open
world's edge.

## Gotchas

- **A phone takes the lighter copies**: the place's `lite` points and each
  thing's lighter mesh; a thing with no lighter copy has its textures made
  smaller on arrival (1024), because a phone cannot hold five things at 4096.
- **A thing by itself** (a package of `kind: "object"`, no place) opens in the
  white world: the thing in front of the start, seen past the walker (the view
  starts turned a little to one side), a floor that takes its shadow. On a desk
  its full copy loads; a phone takes its lighter copy.
- **Things rest asleep where the package placed them** until something touches
  them.
- **A thing with moving parts** (a package's `parts` and `joints`) is drawn from
  its parts; `__WORLD_WALK__.joint(id, 'steering', 10)` sets a joint by hand. One
  with a `vehicle` drives: the game sends `things.drive`, the wheels, arms and
  handlebars follow the physics. A motorbike drives on its two wheels; a monowheel
  stands in its one, stays level while its ring turns, and leans to steer, and
  its levers follow the keys. Its top speed is 12 m/s in a world with no place
  and 6 in a made world, and in an open world it is held at the walk limit's soft
  edge.
- **Things as points are drawn inside the place's own points** (they sort
  together, so a thing is hidden by what stands in front of it). That needs
  WebGPU; on the WebGL fallback they are drawn over the place's points.
- **The numbers** a test reads are on `window.__WORLD_WALK__`: the timings, the
  bytes from the world's folder, the frame times, every thing's position, and
  which form the things are drawn in. Three switches of a measurement live in
  `sessionStorage` and nothing on the page sets them: `world-walk.copies`
  (`full` or `lite`, instead of the loader's own choice), `world-walk.settle`
  (`on`: things drop and settle on load) and the report's
  `view(from, at, fov, alone)`, which holds the camera for a close picture
  (`alone` leaves the walker's figure out: the view from the walker's eye).
