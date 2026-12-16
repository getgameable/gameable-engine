# AGENTS.md

## What this is

Ember Court is a solo action RPG arena. Choose a hero from the user's cast, chain
three melee strikes, spend mana on area skills, drink equipped potions, and earn
tokens through waves. Every fifth wave is a boss. The shop opens after each clear.

## The one rule

**Edit `src/content.ts` for content and `src/game.ts` for movement tuning.**
Keep the host, cast selection, room, loading, XR and `character.hit` plumbing.
Guest code imports only `gameable`. Assets are manifest ids. Do not edit engine
packages. Read `GUIDE.md` before adding gameplay.

| File                                | What lives there                                             |
| ----------------------------------- | ------------------------------------------------------------ |
| `src/game.ts`                       | Guest lifecycle and ordered systems                          |
| `src/content.ts`                    | Items, combo damage multipliers, waves, loot and level curve |
| `src/stats.ts`                      | Attributes and the one damage effect/formula                 |
| `src/combat.ts`                     | Ability activation, hit windows, mana and potion consumption |
| `src/equipment.ts`                  | SDK inventory, purchases and upgrades                        |
| `src/run.ts`                        | Arena wave, loot and shop transitions                        |
| `src/persistence.ts`                | Version 1 progress snapshot projection and validation        |
| `src/rpg-page.ts`, `src/rpg-hud.ts` | Host command and HUD bridge                                  |
| `src/rpg-ui.ts`                     | Nine slots, shop and localStorage ownership                  |
| `src/actors/`                       | Cast bodies, selector, mode and boss variant                 |
| `src/systems/hits.ts`               | Every hit applies the effect then calls `character.hit`      |
| `src/cast.json`                     | User's cast and package folders                              |
| `src/level.json`, `src/room.ts`     | Placements and base room geometry                            |
| `src/main.ts`                       | Packaged host call; choices in src/instance.ts               |

## Engine pieces

| Piece                                  | What it does here                                                                      |
| -------------------------------------- | -------------------------------------------------------------------------------------- |
| GameMode / PlayerController            | Solo seat login, selected cast pawn possession and restart                             |
| abilities                              | Health, maxHealth, mana, maxMana, attackPower, defensePower, moveSpeed                 |
| defineAbility / canActivate            | Melee, skills and item cost, cooldown and tag gates                                    |
| defineEffect                           | Shared damage, healing and `cooldown.skill` duration                                   |
| defineDataTable / curve                | Items, combo hits, waves and upgrade scaling                                           |
| pickWeighted                           | Seeded item drops; tokens always drop as inventory stacks                              |
| inventoryComponent                     | Bag plus weapon/skill/potion equip slots, three of each                                |
| AIController / moveTo                  | Possesses each enemy and follows the chosen hero; straight steering without nav bounds |
| Spawner                                | Wave enemy placement and counts                                                        |
| characterBody / character.hit          | Cast walkers, animation and physics hit reactions                                      |
| SDK snapshots                          | Progress projection plus engine actor/inventory snapshot support                       |
| TriggerBox / PlayerStart / TargetPoint | Base authored room markers and spawn                                                   |
| ActionHero / ActionSoldier             | Base cast-backed bodies; carry stats and inventory                                     |
| ActionSelector / ActionMode            | Base row and possession lifecycle                                                      |
| CourtBoss (new actor)                  | Soldier variant with 300 health and higher attack/defense; no duplicated combat        |

## Change it

Add rows to the tables before writing behaviour. An inventory item declares one
compatible named equip slot; alternate items replace the item in that slot. The
active weapon, skill and potion slot are selected by clicking their HUD buttons.
All area skills use a five metre overlap distance. New skill ids must be granted
in `combat.ts`. Do not add damage math anywhere except `stats.ts`.

Keep frame scratch and HUD slots preallocated. Seed randomness in init using the
SDK's `ctx.rng`, already seeded from `env.seed()`. Retain the base optional pointer
lock/audio and capture start flow. Do not commit character packages.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
