# Mintworks Workshop: instructions for the agent

Read `GUIDE.md` and the engine actor bundle before changing rules.

## The one rule

Earn → buy a producer on a fixed pad → collect → upgrade → earn faster → rebirth.
Coins always live in the workshop's `inventoryComponent` coin stack. Do not add a second wallet.

## Engine pieces

| Piece                                                 | What it does here                                                                                            |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| GameMode / GameState / PlayerState / PlayerController | Own the solo seat and its possessed hero; no multiplayer feature is enabled.                                 |
| Third-person controller / camera arm                  | Base walking, jump, follow camera and character motion.                                                      |
| Interactable                                          | Build-pad proximity and E interaction.                                                                       |
| TargetPoint                                           | Fixed build-pad markers for later authored content.                                                          |
| inventoryComponent                                    | One coin stack, atomic purchase deductions and collection.                                                   |
| defineDataTable / curve                               | Catalog, prices, output, cycle upgrades, settings and rival schedule.                                        |
| abilities / defineEffect                              | Rebirth's permanent +1 income multiplier effect.                                                             |
| CharacterActor / AIController / NavigationBounds      | Manifest-selected rival walks over the plot's flat nav grid.                                                 |
| JSON game-data record + HUD bridge                    | Publish coins, placed pad states, rebirths and timestamp; page localStorage persists them.                   |
| New Workshop actor                                    | Persistent ledger combines wallet, income attribute and plot bookkeeping; no premade producer ledger exists. |
| New BuildPad actor                                    | Interactable with producer cycle/store state; no premade producer actor exists.                              |

## Files to edit

| File                                   | Owns                                                       |
| -------------------------------------- | ---------------------------------------------------------- |
| `src/game.ts`                          | Game declaration and base controller                       |
| `src/content.ts`                       | All economic content and curves                            |
| `src/level.json`                       | Four pads, markers, nav bounds, rival, seat mode           |
| `src/economy.ts`                       | Atomic transactions and offline payout                     |
| `src/simulation.ts`                    | Production, guest-checked actions and rival schedule       |
| `src/actors/`                          | Game-owned ledger and producer states                      |
| `src/hud.ts`, `src/pageHud.ts`         | Guest model and host cards/bars/buttons                    |
| `src/gameSave.ts`, `src/saveRecord.ts` | Build/apply records and reject corrupt or old data         |
| `src/persistence.ts`                   | Versioned browser game-data storage                        |
| `src/assets.json`                      | User-selected hero and rival character ids, as in the base |

Keep host modules, scripts, headset support and direct/wasm paths intact. Game code imports only
`gameable`. Tests import `gameable/test`. No trademarked content or engine edits.

Saves never use engine snapshots. Fresh level loading creates all four pad actors and host bodies;
startup applies saved placements through placeProducer, fills inventory and sets the income attribute.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.

Host migration guide: `docs/upgrades/engine-host.md` in the engine build.
