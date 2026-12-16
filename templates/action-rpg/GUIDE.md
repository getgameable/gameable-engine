# The action RPG template

## What this is

An arena run built from the action template: choose a cast hero, fight waves,
collect tokens and equipment, then shop before continuing. The boss returns every
fifth wave. Death ends the run; Again restarts wave one while retaining equipment
and best wave. There is no final victory in this endless arena.

## The one rule

**Put content in `src/content.ts`; put combat rules in the SDK ability hooks.**
Every blow still goes through `src/systems/hits.ts` and `character.hit`. The host
keeps rendering, audio, physics and storage; the guest owns gameplay.

| File                                                             | Change it for                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `src/game.ts`                                                    | Speeds, reach, clips, objectives, ordered systems                              |
| `src/content.ts`                                                 | Items, prices, max counts/levels, wave kinds/counts, loot weights              |
| `src/stats.ts`                                                   | Attributes, clamp rules, damage formula                                        |
| `src/combat.ts`                                                  | Three-hit combo timing, skill gates, potion effects                            |
| `src/equipment.ts`                                               | Inventory transactions and upgrade curve sampling                              |
| `src/run.ts`                                                     | Wave and shop lifecycle                                                        |
| `src/persistence.ts`                                             | Versioned progress snapshot                                                    |
| `src/rpg-ui.ts`, `src/ui.ts`, `src/rpg-style.css`                | HUD and shop presentation                                                      |
| `src/page.ts`, `src/rpg-page.ts`, `src/hud.ts`, `src/rpg-hud.ts` | Host/guest messages                                                            |
| `src/cast.json`                                                  | User heroes; missing packages use the engine sample                            |
| `src/level.json`, `src/room.ts`                                  | Spawn markers and arena room                                                   |
| `src/main.ts`, `src/xr.ts`                                       | Packaged host call and headset/phone room plumbing; choices in src/instance.ts |
| `tests/*.test.ts`, `tests/harness.ts`                            | Headless guest gameplay verification                                           |

## How to play

Arrows select, Enter chooses. WASD walks, Shift runs, Space jumps, J or a click
attacks, K uses the active skill, H drinks the active potion. Press attack after
a strike and before its 0.9 second hit window expires to chain steps 1, 2 and 3.
Each strike has its own table multiplier. The attack's animation must finish
before the next swing. Skills cost 20 mana and share a four second cooldown tag.
The shop offers buy, equip and upgrade, then Enter starts the next wave. Click a
slot to make it active. Touch retains the base stick/tap controls and adds skill,
potion and shop buttons.

## How to change it

Change prices and effect powers in the item rows. Upgrades sample the level curve
and stop at maxLevel. Weapons alter melee damage; skills choose the activated
ability; potions consume the equipped dose and refill that slot from the bag.
Tokens are an ordinary inventory stack. Defeated enemies award ten tokens once
and roll the weighted item table. Waves repeat the five authored rows.

The page stores the progress snapshot under `gameable.action-rpg.saveVersion1`.
It includes bag contents, equipped items, levels, tokens and best wave, and loads
after hero selection. A version mismatch starts fresh. Current health, mana,
position and wave are run state; revisiting starts a new run. Browser storage may
be unavailable; gameplay still works. This is local solo progression, without
cloud saves or multiplayer reconciliation.

Keep original branding and user-provided cast. This template implements an arena
adaptation, with no open world, quests, mount, invasions or side-view duel rules.

The engine owns page boot, sandbox selection, start, readiness and failure handling through
`gameable/game-host`. `src/main.ts` calls `runHost`; extend `GameInstance` in
`src/instance.ts` for this template's modules, scene, HUD and view choices.
