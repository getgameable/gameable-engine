# GO UP FOR BRAINROTS

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A jump-upgrade collection simulator in which stronger jumps unlock higher floors and rarer collectibles.

**core loop:** Improve jump strength, attempt the next obstacle floor, collect a character, upgrade it and work toward rebirth.

**template:** tycoon

**template status:** exists

**Base template:** tycoon

**Start instruction:** Start from the tycoon template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** tycoon-sim

**template fit notes:** Tycoon-sim provides currency and upgrades; add jump-power movement progression, vertical collection gates and rebirth.

## rules

**objective:** Reach the highest floors and collect the full roster; no finite victory condition is published.

**lose conditions:** Obstacles interrupt climbs; exact death, fall recovery and checkpoint rules unknown. Rebirth reset scope unknown.

**scoring:** Cash, jump power, collectible levels and rebirth perks; prices, income and rarity odds unknown.

**round structure:** Open-ended progression with repeat ascents and rebirth; no published round timer.

### key mechanics

- Jump power is an upgradeable progression stat.
- Higher jumps permit attempts at higher floors with collectible rewards.
- Dodge obstacles while climbing.
- Collectibles can level up.
- Rebirth awards extra earning potential; prerequisites and retained items unknown.

## players

**min:** 1

**max:** 5

**mode:** solo

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Vertical stack of obstacle floors connected to collection/upgrade space.

## ui hud

- Proposed HUD: cash, jump strength, current floor/height, collectible rarity and level, collection index, upgrade prices, rebirth requirements/confirmation, event notice.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical presentation combines Fortnite lower-corner player/equipment HUD with much larger outlined cash/jump-progression labels and world-space collectible/floor information. Upgrade, rebirth and collection interfaces are modal cards/grids so the central view remains available for judging jumps; precise custom counter corners and panel geometry are not established by the public listing.

**typography:** Heavy rounded/geometric sans serif for custom income and upgrade labels, bold white with dark outline; condensed native prompts underneath; Google Font: Fredoka.

**palette:**

- #FFFFFF outlined custom labels (approximate)
- #20223A panels/outlines (approximate)
- #6BE357 cash and affordable upgrades (approximate)
- #FFD34F jump/reward emphasis (approximate)
- #B76DE8 rare collectible accents (approximate)
- #EE4E52 danger/close accents (approximate)

**screens:**

- Island entry: bright base and vertical obstacle route, with jump/collect instructions; no verified bespoke title screen.
- Upgrade interface: Jump improvement and creature-level prices/benefits, presumably compact purchase cards; exact visual treatment unverified.
- Collection: rarity-based creature index/equipment management; the official listing confirms collecting, not the exact grid.
- Rebirth: extra-cash benefits and progression requirements; confirmation layout unverified.
- Live event: seasonal notices/boosts over the persistent base; event names and decorations change.
- Fall/revive: recovery or revive choices where offered; a mandatory full-match loss/results screen is not established.
- Pause/settings: Fortnite system overlay and island leave/reconnect options.

**notes:** Progress is expressed through increasingly exaggerated vertical reach and rarer collectibles, not a combat score race. This is a plausible style reconstruction where custom HUD evidence is limited; replace Ferins branding, meme creatures/audio and all Fortnite-owned art.

ui sources: https://www.fortnite.com/@ferins/7875-7934-3852?lang=en-US, https://fortnite.gg/island/7875-7934-3852/items, https://getreadyup.com/project/7875-7934-3852

## juice

- Jump: the avatar launches unusually high, with native movement/wind feedback; the route itself demonstrates the upgraded stat.
- Reach higher floor: a new tier of collectibles becomes visible, rewarding height with immediate visual novelty; custom floor fanfare unverified.
- Collect: a collectible becomes carried/owned and its information updates; pickup sound is typical, exact cue unverified.
- Earn cash: owned collectibles advance earnings/cash readouts; a special coin shower is not verified.
- Improve Jump: purchase feedback updates price/stat, then the next launch visibly gains reach; exact upgrade sound unverified.
- Level collectible: displayed creature level/income increases, providing a local progression beat; exact VFX unverified.
- Hit obstacle/fall: lost height and native collision/fall movement break the climb; do not assume a checkpoint or death sting.
- Rebirth/event: benefits and progression change through a modal/notice; bespoke celebratory particles and audio are unverified.

**look feel:** Bright collectible spectacle and increasingly exaggerated jumps; exact audio unknown.

**session length:** 18.9 minutes observed average session time in the retrieved Fortnite.GG island-page snapshot; round/completion duration unknown. This is a changing analytics metric, not a prescribed game timer.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 1–5 seats, independent open-ended ascents; no finite win or round timer. Higher floor visits advance collection goals; no assumed checkpoint, death penalty or rebirth reset scope.
- **name:** GameState; **role:** Shared floor/obstacle availability and event notice; no countdown to a match ending.
- **name:** PlayerState; **role:** Cash, jump power, current floor, collectible levels and rebirth perks; no invented costs or income rates.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Climb/upgrade-area start; recovery destination remains unconfigured until fall rules are verified.
- **name:** MeshActor; **role:** Stacked authored obstacle floors and ledges; actual floor heights gate traversal.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** TriggerBox; **role:** Floor/height gates report reached floors to GameMode; hazard overlaps report interrupted climbs without inventing a death penalty.
- **name:** Pickup; **role:** Collectible rewards on higher floors; onPickedUp updates custom roster; give item rewards require that inventory, respawnSeconds remains authored/unknown.
- **name:** Interactable; **role:** Upgrade and rebirth stations; onInteract opens the relevant menu and requests validated progression changes; prices and prerequisites unknown.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.

### custom

- **what:** Cash purchases and collectible upgrade charges with unknown price/income tables.; **capability:** currency-transactions
- **what:** Collectible roster, ownership and full-collection progress.; **capability:** inventory-ownership
- **what:** Apply jump-power upgrades to characterMovement, collectible levels and rebirth earning perks; prerequisites and reset/retention scope remain unknown.; **capability:** progression-upgrades
- **what:** Save cash, jump upgrades, roster, levels and rebirth state.; **capability:** persistent-state
- **what:** Higher-floor reward/rarity and event tables; no assumed odds, floor count or prices.; **capability:** configurable-content-tables

**hud:** matchSummary() score/progression summary plus cash, jump power, floor/height, rarity/level, collection index, upgrade prices, rebirth requirements/confirmation and event notice.

**level:** src/level.json places vertical MeshActor floors, BlockingVolume collision, PlayerStarts, floor TriggerBoxes, higher-floor Pickups and upgrade/rebirth Interactables. Do not add checkpoints or a kill boundary without verified recovery rules. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 5 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use GO UP FOR BRAINROTS only as a reference/search label. Do not ship its title, creator branding (ferins), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 2

**why:** Extreme vertical scaling and stylized collectible characters conflict with a fixed captured scene.

**adaptation:** Use a captured atrium as backdrop with authored ledges; replace meme creatures with original robotic specimens and cap jump upgrades to readable tiers.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- CharacterActor
- PlayerStart
- MeshActor
- BlockingVolume
- TriggerBox
- Pickup
- Interactable
- characterMovement
- cameraArm
- cameraComponent

### missing

- Cash purchases and collectible upgrade charges with unknown price/income tables.
- Collectible roster, ownership and full-collection progress.
- Apply jump-power upgrades to characterMovement, collectible levels and rebirth earning perks; prerequisites and reset/retention scope remain unknown.
- Save cash, jump upgrades, roster, levels and rebirth state.
- Higher-floor reward/rarity and event tables; no assumed odds, floor count or prices.

## capabilities missing

- configurable-content-tables
- currency-transactions
- inventory-ownership
- persistent-state
- progression-upgrades

**id:** go-up-for-brainrots

## aliases

- go up brainrots
- jump for brainrots
- brainrot jump simulator
- 7875-7934-3852

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 14,069 players right now in retrieved island-page snapshot; 362,337 all-time peak on 2026-05-17. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/7875-7934-3852

**as of:** 2026-10

## routing

### genres

- simulator
- tycoon
- collection
- parkour

### keywords

- jump power
- brainrots
- rebirth
- floors
- collect

