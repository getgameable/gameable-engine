# Lantern Shuffle — agent rules

## What this is

A solo party arena: one local player and five AI rivals compete over five short
rounds. Third-person host plumbing comes from the third-person template.

## The one rule

GameMode owns phases, rounds, hooks and the timer with the one real seat.
The template roster owns bot placement, elimination, points, teams and roles.
Never manufacture GameMode seats or edit the engine.

## Engine pieces

| Piece                           | What it does here                                                          |
| ------------------------------- | -------------------------------------------------------------------------- |
| GameMode / GameState            | Lobby → timed round → results, five rounds and hooks                       |
| PlayerState / PlayerController  | Local seat possession; score mirrors roster points                         |
| GameMode teams / setTeam        | Runners and seeker; local seat receives its roster team                    |
| AIController / possess / moveTo | Bots seek safe tiles, reach goals or chase runners                         |
| characterBody                   | Bot character physics and cast manifest ID                                 |
| Third-person controller         | Base player movement, jumping and camera                                   |
| abilities / defineAbility       | Two-second shove and tag cooldown                                          |
| defineDataTable                 | Rotation, difficulty, collapse schedule, goal locations, points            |
| box components                  | Visible collision tiles, moved away on the collapse schedule               |
| KillVolume                      | Fall recovery/destruction; derived PartyFall records elimination first     |
| Interactable                    | Lantern range, E input and selection; derived PartyLantern validates goals |

New actors: PartyMode installs round hooks; PartyTile adds a scheduled ring to a box component;
PartyCompetitor combines characterBody and abilities with elimination on destruction;
PartySkills gives the base prefab player an actor ability owner without another body;
PartyFall adapts the premade recovery policy to roster elimination; PartyLantern
composes a visible box and Interactable for runner-only, shared distinct-goal rules. Each composes an existing piece.

## Room swap point

`src/roster.ts: seatFor(entry)` is the only roster-to-real-seat mapping.
It returns seat 0 for the human and null for bots. A room adaptation replaces bot
entries with real seats here and binds their bodies/input/HUD privately. `syncSeats`
applies teams and mirrors points only for mapped seats. Do not register bot
PlayerStates. Never send opponents' roles or teams in the public HUD.

## Change safely

Edit only this template. Content belongs in src/content.ts. Actor placements live
in src/level.json; assets use manifest IDs. The base has no cast.json: replace
char.hero/char.guide in assets.json and hostAssets.ts to use the user's cast.
The seeded ctx.rng is initialized by the engine from env.seed(); role randomness
is seeded inside init. No random values are sampled at module scope.

The base host keeps Play/onStart/startGame, optional capture pointer lock, XR,
asset loading and direct/wasm sandbox selection. Persistence is intentionally off.

## Verify

Run `npm test` for the headless tests and `npm run build` to compile the guest and the page.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
