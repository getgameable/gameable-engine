# AGENTS.md

## What this is

Tideglass Commons is an original seaside hangout. Walk between a house, a stall
and a pier; choose a job, collect fish, adopt a companion and dress your character.
The Visit host loads the user's published character. Edit `src/cast.json` to assign separate published packages to the player, two
visitors and companion. Null entries reuse Visit’s published character; no
character identity or artwork is fixed in the game.

## The one rule

Start with `src/game.ts`; edit content in `src/content.ts` and placements in
`src/level.json`. Never edit `packages/` to finish a game.

| File                            | What lives there                                             |
| ------------------------------- | ------------------------------------------------------------ |
| `src/game.ts`                   | Start, input, restart and third-person controller            |
| `src/content.ts`                | Jobs, outfits, fish weights/chances, prices and dialogue     |
| `src/activities.ts`             | Validated station actions and companion adoption             |
| `src/resident.ts`               | Seated inventory and companion attribute composition         |
| `src/stations.ts`               | Interactable hooks for the board, house and stall            |
| `src/town.ts`                   | Fishing clocks, pet care and AI destinations                 |
| `src/save.ts`                   | Strict version 1 game-data validation and application        |
| `src/hangoutHud.ts`             | Reused HUD and save records                                  |
| `src/townPage.ts`               | Page controls, Play and localStorage handshake               |
| `src/main.ts`                   | Engine host configuration; page choices in `src/instance.ts` |
| `src/visit.ts`, `src/levels.ts` | Inherited publish inputs and phone detail selection          |
| `src/level.json`                | Zones, stations, visitors and navigation bounds              |
| `tests/`                        | Real guest loop with mock host physics                       |

## Engine pieces

| Piece                                 | What it does here                                                                |
| ------------------------------------- | -------------------------------------------------------------------------------- |
| GameMode, GameState, PlayerController | Solo seat login, possession and lifecycle; a room can later supply seats         |
| PlayerState + inventoryComponent      | ResidentState derives PlayerState only to add the four inventory stacks          |
| prefab + createThirdPersonController  | The base third-person capsule, movement and orbiting follow camera               |
| TriggerBox + onTrigger                | House, shop and pier entry/exit names                                            |
| Interactable                          | CommonsStation derives it only to dispatch board/wardrobe/job/sale actions       |
| defineDataTable + pickWeighted        | All content and fishing rarity selection                                         |
| CharacterActor + abilities            | Companion derives CharacterActor only to add bounded happiness                   |
| AIController + NavigationBounds       | Pet follows an offset point; two visitors wander on the nav grid                 |
| Visited                               | Inherited Visit scene-root actor preserves the published character host contract |
| character.say, WorldText              | Visitor greetings and authored location/station labels                           |
| setMaterialParam                      | Outfit/role tint through the character material bridge                           |

No replacement movement, inventory, physics, rendering or navigation systems.
The small fishing timing rule and local save record are game logic rather than
new framework actors.

## Changing it

Add rows to content tables, align new item ids with inventory slots and save
validation, and place stations in the level. The house picker changes tint;
accessory meshes and competitive fashion judging are not supplied. Station
buttons are zone-gated; E also uses Interactable's actual range/facing checks.
Cook meals at the shop for 3 coins with a two-second cooldown. Anglers earn 2
extra coins per catch. Select species with 8:2 weights, wait 1–3 seconds, and
reel when the bar is 0.35–0.65. A good timed reel has a 95% common or 55% rare
catch chance. A late/early reel ends that attempt; there is no player elimination.

## Save contract

The host sends `load:<JSON>` exactly once, including `load:null` for a fresh visit.
The guest validates the whole record before applying inventory, outfit, role and
pet spawning. Only then is `saveReady` true and the host may write `save` under
`gameable:hangout-roleplay:save-v1`. Unknown versions or corrupt records start
fresh. No engine snapshot or restore is used. Position, visitor routes and an
in-flight catch are deliberately transient. End visit freezes activities; Return
starts a new visit with belongings retained. Storage permission is optional.

The page sends `town:<action>` status events on the existing conversation bridge.
Start uses `onStart`/`startGame`; pointer lock and audio are optional, including capture.

## Verify

Run `npm test` for the headless tests and `npm run build` to compile the guest and the page.

The engine owns page boot through `runHost` from `gameable/game-host`. Keep page
choices in `src/instance.ts` (`VisitInstance`); keep gameplay in `src/game.ts`.
The same host runs `?thing=<same-origin splat>` with `game: false`: no character,
conversation, guest sandbox or host loop. Readiness and asset failure cards belong
to the engine on both paths. Do not copy host boot or failure handling into the game.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
