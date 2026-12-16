# Steal a Brainrot

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Buy passive-income creatures, raid unlocked rival bases and defend your own collection.

**core loop:** Collect income, check the base-lock countdown, buy a creature or gear, then exploit an open base and carry a stolen creature home.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** The candidate tycoon-sim supplies passive income, slots and upgrades; add PvP carry-and-steal ownership, lock cycles, defensive gear and configurable rebirth resets.

## rules

**objective:** Grow income and collection value while progressing through rebirth unlocks; no final round winner.

**lose conditions:** A defender hitting a thief can send the carried creature back; leaving the base open risks losing owned units. Rebirth consumes progression resources.

**scoring:** Cash balance and income per second per unit, collectible rarity/variants, rebirth progression and collection index.

**round structure:** Persistent eight-player base arena with recurring lock windows and optional rebirth resets; no fixed match.

### key mechanics

- Each player owns a base; units bought from the central moving carpet walk toward the buyer's base and generate income once placed.
- Enter an unlocked opponent base, pick up a unit and return to your own base to transfer ownership.
- Bat/slap gear interrupts thieves; a successful defensive hit returns the carried unit.
- New-player base protection lasts 60 seconds; documented rebirth bonuses add 10 seconds to the lock per rebirth.
- Rebirth requires cash and specified creatures and unlocks income/gear/capacity benefits. Exact current reset scope is unknown because 2025 and October 2026 sources disagree.
- Higher-value creatures and variants increase earning power and make a base a more attractive theft target.

## players

**min:** 1

**max:** 8

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse look, click equipped gear and contextual buy/steal prompts; exact native steal key unknown.

**gamepad:** Official listing names desktop/mobile/tablet; native console support unknown. Adaptation: sticks, jump/interact buttons, trigger slap, focusable shops.

**touch:** Virtual joystick, camera drag, hotbar gear and contextual buy/steal buttons; touch lock panel and rebirth menu.

**movement:** Walk/run/jump and carry a stolen unit back to base; knockback from defensive gear.

**ai:** Purchased creatures follow the carpet-to-base route; no independent tactical enemy AI is required.

**world:** Compact central carpet with eight surrounding personal bases, storage slots, lock panels and gear shop.

## ui hud

- Cash and unit income per second
- Creature price, rarity and ownership labels
- Base lock/unlock countdown
- Carry/steal alert and equipped gear hotbar
- Rebirth requirements and rewards preview
- Gear shop and collection index
- Base slots/capacity and settings

## ui style

**layout:** A large outlined green cash total sits lower-left beneath a left-side stack of colorful shop, rebirth and index buttons; gear fills the bottom-center hotbar. Floating multiline labels above each creature show its name, colored rarity, price and income, while the base lock countdown is prominently attached to the base in world space.

**typography:** Chunky bold sans serif with rounded forms, mixed-case creature names and heavy black strokes around white or saturated labels; Google Font: Fredoka.

**palette:**

- #FFFFFF outlined creature names and panel text (approximate)
- #151515 outlines and modal backing (approximate)
- #55EF55 cash and income (approximate)
- #FFE34A prices/legendary emphasis (approximate)
- #EF4545 theft, lock and close accents (approximate)
- #BA55F2 high-rarity/rebirth accents (approximate)

**screens:**

- Arrival: spawn into the base/runway with tutorial prompts, without a traditional match-ready screen.
- Shop: large colored equipment cards with prices and purchase controls.
- Index: centered creature grid with silhouettes and rarity/mutation categories.
- Rebirth: centered requirements checklist showing cash, required creatures and permanent benefits, followed by confirmation.
- Theft/lock: a red warning/notice and base countdown over the live world.
- Settings: compact toggles/base appearance controls; Roblox pause does not freeze the server.
- Progression: persistent collecting, without a normal final win/loss or level-clear results screen.

**notes:** Floating stacks of rarity, price and income labels turn the runway into an auction-like spectacle. Preserve the label hierarchy with original creatures, voices and icons; do not reuse meme characters, borrowed music, branding or exact base art.

ui sources: https://stealabrainrot.wiki/wiki/base/, https://stealabrainrot.wiki/wiki/rebirth/, https://www.pcgamer.com/games/sim/one-of-robloxs-biggest-experiences-right-now-is-a-bizarre-italian-brainrot-character-stealing-simulator-and-lord-help-me-i-now-understand-why-its-so-popular/

## juice

- Creature enters runway: its oversized model and rarity-colored label advertise the new purchase; many creatures have a distinctive spoken/musical cue.
- Buy: cash drops and the purchased unit walks toward the buyer base, making ownership visible before arrival; a purchase cue accompanies it.
- Collect earnings: crossing the collection pad adds stored income to the cash counter with a cash/coin cue and gain feedback.
- Lock base: laser barriers appear and a conspicuous countdown begins; the visible red barrier is the primary protection feedback.
- Steal: the creature is carried bodily and a warning alerts the owner; the carrier becomes an obvious moving target.
- Hit carrier: slap/weapon impact knocks the carrier around and interrupts the theft; impact audio sells the sudden reversal.
- Rare/event spawn: saturated labels, glow and loud character/event cues pull attention toward the runway; intensity depends on rarity/event.
- Rebirth: a confirmation panel resolves into updated multipliers/slots and reset resources, with celebratory progression feedback; exact sting is unverified.

**look feel:** Loud collectible reveals, absurd character silhouettes, ostentatious wealth and short high-stakes theft windows.

**session length:** Unknown typical measured session; repeated short raids within persistent progression.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Persistent eight-player base arena, no final round winner; manage respawns without a fixed match timer. Custom authority owns theft, lock windows and rebirth transitions.
- **name:** GameState; **role:** Shared arena lifecycle and elapsed time; custom base state exposes lock deadlines and protection status.
- **name:** PlayerState; **role:** Player identity; custom profile owns cash, income rate, creatures, rebirth count, gear and capacity.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route carpet purchases, stealing/carrying, bat/slap, locking and rebirth requests.
- **name:** AIController; **derive:** defineAIController; **role:** Possess purchased creature actors and route to buyer base slots; custom ownership state chooses the destination.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original collectible creatures use character bundles; movement is AI-controlled, income and ownership are custom.

### actors

- **name:** PlayerStart; **role:** One home-base spawn per player. Eight bases total.
- **name:** Interactable; **role:** Creature purchase/theft, base lock and rebirth prompts with custom onInteract validation.
- **name:** TriggerBox; **role:** Base boundaries and delivery zones; return validates the carrier's owned base.
- **name:** MeshActor; **role:** Carpet, base slots and fixed arena collision.
- **name:** TargetPoint; **role:** Carpet path and each base-slot destination.
- **name:** NavigationBounds; **role:** Walkable carpet-to-base paths for purchased units.
- **name:** Door; **role:** Visible base gate; custom base permissions and timer control locking, not a permanent inventory key.

### components

- **name:** characterMovement; **on:** CharacterActor (walking NPCs and enemies) and the definition.player body; **role:** Movement and carry collision. Move the player and NPCs/enemies on foot with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** spline; **on:** Custom carpet route actor; **role:** Moving-carpet path used by custom unit routing.
- **name:** worldWidget; **on:** Creature CharacterActor; **role:** Rarity, variant and cash-per-second labels.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person view.
- **name:** audioComponent; **on:** definition.player body; **role:** Purchase, slap and delivery feedback.

### custom

- **what:** Buy units, carry stolen units and atomically transfer ownership on home delivery; a defensive hit sends the carried unit back.; **capability:** inventory-ownership
- **what:** Placed units generate cash per second according to their rarity and variant.; **capability:** production-scheduling
- **what:** Authorize carpet purchases, collected income and upgrade costs.; **capability:** currency-transactions
- **what:** Per-base entry/steal permissions: initial protection 60 seconds and documented +10 lock seconds per rebirth.; **capability:** matchmaking-session-policy
- **what:** Bat/slap hit and interruption/return logic.; **capability:** combat-abilities
- **what:** Knockback and recovery from defensive gear without repeated free hits.; **capability:** ragdoll-recovery
- **what:** Rebirth cash/creature prerequisites and income/gear/capacity unlocks; retain unknown reset scope as explicit configurable policy.; **capability:** progression-upgrades
- **what:** Creature rarity, variants, price/yield definitions and collection index.; **capability:** configurable-content-tables
- **what:** Save owned units, cash, base slots, collection and rebirth progression.; **capability:** persistent-state

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Cash and unit income per second; Creature price, rarity and ownership labels; Base lock/unlock countdown; Carry/steal alert and equipped gear hotbar; Rebirth requirements and rewards preview; Gear shop and collection index; Base slots/capacity and settings. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places eight base PlayerStarts, lock Interactables, gate Doors, delivery TriggerBoxes, carpet/base-slot TargetPoints, meshes and navigation bounds; custom creature actors follow the carpet and purchase routes. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 8-player realtime movement, knockback and carrying; authoritative base lock timers and transactional unit transfers; persistent inventory.

**ip note:** Avoid the title, Italian Brainrot characters, Nyan Cat, borrowed meme audio and exact base art; substitute original collectible creatures.

## gsplat fit

**score:** 3

**why:** Base raids work in real courtyards, but the meme aesthetic and conveyor of creatures are foreign to a natural capture.

**adaptation:** Capture a courtyard with eight stalls; use original animated curios, clear lock barriers and a visible delivery route as dynamic meshes.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- AIController
- CharacterActor
- PlayerStart
- Interactable
- TriggerBox
- MeshActor
- TargetPoint
- NavigationBounds
- Door
- characterMovement
- spline
- worldWidget
- cameraArm
- audioComponent

### missing

- Buy units, carry stolen units and atomically transfer ownership on home delivery; a defensive hit sends the carried unit back.
- Placed units generate cash per second according to their rarity and variant.
- Authorize carpet purchases, collected income and upgrade costs.
- Per-base entry/steal permissions: initial protection 60 seconds and documented +10 lock seconds per rebirth.
- Bat/slap hit and interruption/return logic.
- Knockback and recovery from defensive gear without repeated free hits.
- Rebirth cash/creature prerequisites and income/gear/capacity unlocks; retain unknown reset scope as explicit configurable policy.
- Creature rarity, variants, price/yield definitions and collection index.
- Save owned units, cash, base slots, collection and rebirth progression.

## capabilities missing

- authoritative-network-validation
- combat-abilities
- configurable-content-tables
- currency-transactions
- inventory-ownership
- matchmaking-session-policy
- persistent-state
- progression-upgrades
- tactical-status-ui

**id:** steal-a-brainrot

## aliases

- steal a brainrot
- steal brainrot
- steal a brain rot
- brainrot stealing game
- roube um brainrot
- roba un brainrot

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 232,587 concurrent players (rank 5); 74,174,941,760 lifetime visits (rank 2) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- simulation
- pvp
- collection

### keywords

- base raids
- passive income
- stealing
- rebirth
- lock timer
- carry
- slaps

