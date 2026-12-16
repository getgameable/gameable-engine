# Make this race yours

This is Mint Circuit, a solo three-lap kart race with five computer rivals.
Your published character drives the player kart. The guest runs the rules;
the page loads characters, draws the track and renders the HUD.

## The one rule

Use the engine's actors first. WheeledVehicle drives; AIController follows the
line; CheckpointVolume and createCircuitRace validate laps and rank drivers.
Keep new code to the policy those pieces do not supply: charge tiers, gadgets
and race presentation. Do not write a second vehicle or checkpoint system.

## Files

| File                                               | What it owns                                                  |
| -------------------------------------------------- | ------------------------------------------------------------- |
| `src/game.ts`                                      | The definition and order of systems.                          |
| `src/content.ts`                                   | Immutable class stats, boost tiers and item distributions.    |
| `src/level.json`                                   | Gates, TargetPoints, collision floor, boxes and infield grip. |
| `src/cast.json`                                    | Driver labels and manifest character ids.                     |
| `src/assets.json`                                  | Published character sources; paths never enter game code.     |
| `src/grid.ts`, `src/mode.ts`                       | Grid resets, AI routes, seats and match phase hooks.          |
| `src/driving.ts`                                   | Drift charge, boost, start timing and wrong-way detection.    |
| `src/items.ts`                                     | Pickup extension, bolt effect and dropped slick.              |
| `src/hud.ts`, `src/pageHud.ts`                     | Guest/page model bridge.                                      |
| `src/main.ts`, `src/instance.ts`, `src/scenery.ts` | runHost choices and visual course.                            |
| `tests/`                                           | Real guest rule loops and headless Jolt integration.          |

## How to change it

Change a table row for a class's pace or handling. `cast.json` selects each
driver's class. Keep each stat in its table rather than adding constants to a
system. Item rows have leader, middle and trailing weights; tune those to
change comeback pressure. There is exactly one held slot.

Move the named gates and TargetPoints in the level to reshape the route;
update the host's visual road to match. Gate zero is the start. Dense gate
orders and their forward yaw must match the circuit's traversal direction.
Keep safe floor below the whole route, and preserve its half extents in art.
The current wrong-way tangent and road bounds describe a circle; edit that
terrain/direction policy together with the route for a different course shape.
The boost pad is a named TriggerBox in the level; createTriggers watches all
six vehicles for entry. Move its marker and the mint pad art together.

Use `assets.json` to change cast sources and `cast.json` for labels/classes.
The race base's picker and `?look=` choose the user's own driver. The host's
character bridge owns loading; the guest only addresses manifest ids.

Play through `startGame`, keep capture free of pointer lock, and run all tests
before shipping. R clears laps, items, transient projectiles/hazards and boost,
then resets the actual chassis and racing-line requests. Nothing persists
between visits; add a versioned game-data record if you later add progression.

The engine owns the host through `runHost` from `gameable/game-host`. Customise page
choices by extending `GameInstance` in `src/instance.ts`; keep asset configuration
in `src/main.ts`. A game must not re-implement boot or error handling.
