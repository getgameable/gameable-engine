# Routing a brief to a template

Gizmo reads the version 1 `template.json` contract exported by `gameable/bundle`.
Call `validateTemplateManifest` on each installed manifest before passing it to
`scoreTemplates`. This metadata is separate from the compiled bundle's
`manifest.json`, which inventories immutable payloads.

The supported catalog is
`templates/{action,action-rpg,arcade-board,ball-sport,blank,empty,fps,golf,hangout-roleplay,horror,horror-coop,kart,life-sim,off-road,party-arena,platformer,puzzle-grid,side-scroller,strategy,survival-craft,third-person,top-down-click,tycoon,visit,vr}`
and `examples/race-modular`. `templates/race` is the frozen reference, not a new
routing candidate. Host show and Social are design directions, not installed
templates; unsupported briefs must be reported as weak matches.

| Id               | Best starting point                                                                                               | Camera              | Seats |
| ---------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------- | ----- |
| action           | Hero selection, melee, enemies, boss fights                                                                       | third-person        | 1     |
| fps              | Rifle, arena, enemies, health and pickups                                                                         | first-person        | 1     |
| third-person     | Exploration, dialogue, chests, key and door                                                                       | third-person        | 1     |
| visit            | One character, chat, greeting, hangout or show                                                                    | orbit               | 1     |
| blank            | A new script with no authored scene                                                                               | fixed               | 1     |
| empty            | An empty scene with one third-person hero, for bringing your own place and pieces                                 | third-person        | 1     |
| race-modular     | Obstacle races, checkpoints, sweepers, platforms and places                                                       | third-person        | 1–12  |
| action-rpg       | A cast-led action RPG: combo combat, mana skills, equipment and an arena shop                                     | third-person        | 1     |
| arcade-board     | A fixed overhead arcade maze with buffered turns, light pickups, four watchers, lives and accelerating waves      | fixed               | 1     |
| ball-sport       | Solo 3v3 street football: dribble, pass, charge shots and switch teammates                                        | fixed, third-person | 1     |
| golf             | Aim, charge and putt across nine original mini-golf holes against three CPU golfers                               | orbit, third-person | 1     |
| hangout-roleplay | A solo seaside social space with jobs, fishing, outfits and a companion                                           | third-person, orbit | 1     |
| horror-coop      | Co-op scavenging horror: explore dark rooms with two AI companions, recover salvage and extract to a rising quota | first-person        | 1     |
| kart             | Solo kart racing against five AI drivers: drift, boost, collect gadgets and complete three laps                   | third-person        | 1     |
| life-sim         | Live a week in a small village: choose activities, care for needs and befriend neighbours                         | third-person        | 1     |
| party-arena      | Lantern Shuffle: a solo party arena with five AI rivals                                                           | third-person        | 1     |
| survival-craft   | Gather, craft, build and survive five nights at a forest camp                                                     | third-person        | 1     |
| tycoon           | Earn, buy, place and upgrade producers on fixed pads; defend stores and rebirth for permanent income              | third-person        | 1     |
| side-scroller    | 2.5D platforming, double jump, soft floors, stomps and checkpoints                                                | side                | 1     |
| platformer       | Floating obstacle courses, double jump, dash, stars and flag                                                      | third-person        | 1     |
| horror           | Solo dark interiors: flashlight, stamina sprint, a stalker and escape keys                                        | first-person        | 1     |
| top-down-click   | Click-to-move dungeon, melee guardians, treasure and exit                                                         | fixed (top-down)    | 1     |
| strategy         | Party selection, formation orders, real time or initiative turns                                                  | top-down            | 1     |
| puzzle-grid      | Lights-out blocks, cursor selection, undo and bigger boards                                                       | fixed               | 1     |
| vr               | Life-size room, teleport, grab/throw, button and lever door                                                       | first-person        | 1     |
| off-road         | Solo 4x4 terrain driving, ordered gates and time trials                                                           | third-person        | 1     |

Click-driven games (a party commanded from above, click-to-move, a board you click) start from
`strategy`, `top-down-click` or `puzzle-grid`: they ship the cursor picking, the top-down camera
and the move orders, with no pointer lock. Do not start them from `third-person`.

`horror` is the solo first-person stalker starter (flashlight with battery, stamina sprint,
sight/sound stalker, three keys, escape door); `horror-coop` is the co-op scavenging one.
`vr` routes room-scale headset interactions; it also supplies desktop first-person and phone
room placement. `puzzle-grid` is the single-player lights-out starter with an unlocked pointer.

## Scoring

Convert the brief to a structured request: `genres`, optional `camera`, optional
`multiplayer` (simultaneous seat count, including the local player), and
`keywords` (words or phrases). This is deterministic routing, not a free-text
language model. Genres compare exactly ignoring case; keywords are tokenized
into distinct lowercase words. Do not invent constraints absent from the brief.

Each supplied dimension contributes to a weighted score:

- Genre overlap: 4 times the fraction of requested genres matched.
- Camera: 3 for a supported camera, otherwise 0.
- Seats: 3 when the requested count is in the inclusive range, otherwise 0.
- Keywords: 2 times the fraction of requested words found in the id, genres or
  curated keywords. Example prompts are examples, not extra matching vocabulary.

Divide by the sum of supplied weights. Scores range from 0 to 1. Empty requests
score 0. Sort descending, breaking ties by ascending id. Results include reasons
for both matches and conflicts. A score below 0.5 is a `weakMatch`; any camera or
seat-count conflict is always weak even with a high score. The caller can supply
a different threshold. Weak matches require Gizmo to explain the missing
capability before building; they are not proof that a template supports a brief.

```ts
import { scoreTemplates, validateTemplateManifest } from 'gameable/bundle';

const manifest = validateTemplateManifest(await (await fetch('template.json')).json());
const ranked = scoreTemplates([manifest], {
  genres: ['racing'],
  camera: 'third-person',
  multiplayer: 12,
  keywords: ['obstacle race', 'checkpoints', 'moving platforms'],
});
console.log(ranked[0]?.reasons, ranked[0]?.weakMatch);
```

## Building from the result

State the chosen id, its reasons, and the brief's requirements that appear in
`limits` or `notSupported`. `modules` describes what the template uses; it does
not grant permission to import host modules into guest code. Game scripts import
only from `gameable`. Assets remain manifest string ids.

Edit `src/game.ts` and only the JSON keys listed in `settings.keys`, in the file
named by `settings.file`. Keys are dotted object paths, never array indices.
`validateTemplateSettings(manifest, patch)` checks a proposed scalar patch,
rejecting unknown keys, wrong types, out-of-range numbers, oversized strings and
invalid enum choices. Full player settings still pass `parseSettings` during
bundling. Never treat routing metadata as a replacement for runtime validation.

`blank`, `off-road` and `race-modular` use the generic player and ship no page code. Bundle
with `gameable bundle --id <id> --version <semver>` and open the immutable bundle
in `examples/play` with solo mode. Blank starts with an empty scene and a title
HUD model; add gameplay in its script. Race exposes bounded speed, jump and
round-duration tuning; changing seat capacity also requires aligned seat arrays
and is deliberately outside its settings allowlist.

Action, FPS, Third-person and Visit retain their existing host pages. Their
JSON settings allowlists are empty: Gizmo edits their TypeScript rules. Existing
art, loading, character selection, conversation and custom UI remain owned by
those pages. These manifests do not promise generic-player parity for those
legacy templates. Use their guides for asset or host-page changes beyond the
script. The existing scaffolder still reads title/description/exclude from
`template.json`; versioned routing fields do not change its copying behavior.

## In a headset and on a phone

Every template carries the engine's headset and room part (`gameable/xr`, the kit's guide rule 12) with a
default view set in its `main.ts`; a game made from it opens in a headset and in a phone's room with no extra work.
The in-headset panel offers only the views the template lists.

| Template             | In a headset                                                 | On a phone                                                       | Change it in                            |
| -------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------- |
| Visit                | life-size in the character's place; table size second        | life-size on your floor (the character alone); table size second | `src/main.ts`, the `xr({ views })` line |
| Host show (to build) | life-size, the host in front of you                          | life-size on your floor                                          | the same line                           |
| Action               | the heroes' row, then the room, on a table; life-size second | on a table; life-size second                                     | `src/main.ts`, `xr({ views, numbers })` |
| Social (to build)    | life-size among the cast                                     | life-size on your floor                                          | the same line                           |
| First-person         | through the eyes; the arena on a table second                | the arena on a table                                             | `src/main.ts`, `xr({ views, follow })`  |
| Third-person         | over the shoulder; the arena on a table second               | the arena on a table                                             | `src/main.ts`, `xr({ views, follow })`  |

`side-scroller` starts single-plane platformers with a fixed side camera, two jumps, moving and one-way platforms, pickups, patrol sentries and a lever-operated goal door.
Strategy uses the action host lineage with a camera-only human controller, AI-possessed party units, selection and formation orders. Route party tactics and optional turn-based melee briefs here; it has no inventory or spell system.
