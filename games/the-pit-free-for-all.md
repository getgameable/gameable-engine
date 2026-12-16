# The Pit - Free For All

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** An all-weapons practice arena with unlimited respawns and periodically cleared player builds.

**core loop:** Choose a weapon, enter the arena, build and fight, earn gold from eliminations, respawn and try another kit.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** FPS gives arena shooting scaffolding; change to third-person-follow and add building, unlimited respawn, weapon selection and periodic build cleanup.

## rules

**objective:** Accumulate eliminations and improve combat; no finite match victory published.

**lose conditions:** Death triggers another respawn rather than permanent elimination.

**scoring:** Each elimination awards 5 gold; scoreboard stats persist.

**round structure:** Continuous free-for-all; builds reset every 10 minutes, which is not a published match-ending timer.

### key mechanics

- All weapons are advertised; current seasonal availability may change.
- Unlimited respawns.
- Clear player-built structures every 10 minutes.
- Award 5 gold per elimination.
- Persist scoreboard statistics.

## players

**min:** 1

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; left mouse fire, right mouse aim, R reload, 1–5 inventory; Q build, F edit, mouse select/place/confirm construction.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; RT fire, LT aim, reload/context button, shoulder buttons cycle inventory; separate build/edit mode.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; aim/fire/reload and inventory buttons plus build/edit palette. Poor fit for competitive rapid edits without input matching.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Large shared combat pit with a weapon-selection area; exact arena dimensions unknown.

## ui hud

- Verified system: persistent scoreboard.
- Proposed HUD: crosshair, health/shield, weapon/ammo, inventory, materials/edit controls, elimination count, gold, build-clear countdown, weapon selection and respawn feedback.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical native combat HUD places health/shield lower-left, reticle center and ammo, five loadout slots and building materials lower-right; elimination notifications appear close to the lower center. A saved-stat scoreboard and build-clear status supplement the arena view, while weapon selection is largely physical racks/pickups around the safe upper lobby; custom tracker coordinates are unverified.

**typography:** Condensed bold sans serif for status and scoreboard headings, white shadowed numerals and native keycap prompts; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF combat labels and stat rows (approximate)
- #192942 scoreboard/overlay backing (approximate)
- #65D54A health (approximate)
- #38B8EF shield (approximate)
- #F1CA4A gold and reward emphasis (approximate)

**screens:**

- Safe lobby/armory: weapon-lined upper area with pickup prompts, arena opening and visible instructions/stat information.
- Live combat: native weapon/build HUD plus eliminations/gold and reset information; no last-survivor round requirement.
- Scoreboard: persistent player-stat rows that survive sessions, accessed without a high-score name-entry flow.
- Eliminated/respawn: short native death transition, then quick return to the weapon/lobby-combat cycle.
- Build clear: periodic warning/state change followed by removal of player structures; official listing specifies ten-minute resets.
- Pause/settings: Fortnite menu, loadout/settings and leave controls; no normal match-win/results screen in the continuous FFA.

**notes:** The physical armory above a drop-in fight, saved statistics and periodic build wipe define this practice arena. Native UI is the approximate baseline; avoid The Pit branding, exact arena, Fortnite weapons/skins/UI/audio and licensed promotional assets.

ui sources: https://www.fortnite.com/@thepitland/4590-4493-7113, https://fortnite.gg/island/4590-4493-7113

## juice

- Pick weapon: the rack/pickup supplies an inventory icon and held model with native pickup/equip sound.
- Drop into pit: the camera follows an uninterrupted fall from the safe armory into ongoing gunfire; movement supplies the entry beat.
- Weapon hit: floating native damage numbers and a hit tick confirm contact amid rapid firing.
- Shield break: blue shattering feedback and a crack sound mark exposed health.
- Eliminate: native elimination text/audio confirms the kill, saved stats advance and the current official listing awards five gold.
- Die: avatar dissolution/death cue is followed by a short respawn, keeping downtime low rather than presenting a full results modal.
- Build/edit: placement thunks, edit confirms and destruction fragments make cover construction readable.
- Build wipe: structures clear on the documented ten-minute cycle, visibly opening the pit; exact countdown sound/animation is unverified.

**look feel:** Low-downtime combat laboratory: repeated gunfire, quick retries and rapidly growing constructions.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 1–12-player continuous free-for-all; unlimited respawns, killScore=1, no finite match victory. Every elimination requests a 5-gold ledger reward; clear player builds every 600 seconds without ending play. Respawn delay unknown.
- **name:** GameState; **role:** Shared elapsed play time and next 600-second construction-clear deadline; no match-ending timer.
- **name:** PlayerState; **role:** Eliminations, scoreboard stats, 5-gold-per-kill ledger balance and held inventory; persist scoreboard stats.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Weapon-area/arena respawn points for up to 12 seats; unlimited respawns.
- **name:** MeshActor; **role:** Fixed combat-pit shell and weapon-selection area.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.
- **name:** Interactable; **role:** Weapon-selection stations; onInteract grants an original catalog weapon through validated inventory.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.

### custom

- **what:** Third-person aiming, ammunition/reload and selectable weapon catalog; all weapons is an advertised scope, seasonal availability remains unknown.; **capability:** weapon-handling
- **what:** Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.; **capability:** combat-abilities
- **what:** Equipped weapon ownership and selection inventory.; **capability:** inventory-ownership
- **what:** Owned grid construction placement and edit validation for walls, floors and ramps.; **capability:** construction-placement
- **what:** Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.; **capability:** mutable-world-collision
- **what:** Gold ledger grants exactly 5 per credited elimination.; **capability:** currency-transactions
- **what:** Save and restore scoreboard statistics and the associated gold ledger; exact stat fields beyond eliminations unknown.; **capability:** persistent-state

**hud:** matchSummary(): eliminations/score; extra widgets: gold (+5 per elimination), persistent scoreboard, health/shield, ammo/weapon selection and time to 10-minute build clear.

**level:** src/level.json places pit MeshActors/BlockingVolumes, PlayerStarts and weapon Interactables. Runtime build actors are tracked separately so the 600-second clear preserves the arena shell. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 12 players; server-authoritative movement, shots, damage, inventory and eliminations; replicate construction edits when enabled.

**ip note:** Use The Pit - Free For All only as a reference/search label. Do not ship its title, creator branding (thepitland), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** Captured arena scenery works, but frequently reset builds must be runtime objects.

**adaptation:** Use a captured sunken courtyard with a separate loadout balcony and dynamic construction layer.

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
- Projectile
- Interactable
- characterMovement
- cameraArm
- cameraComponent

### missing

- Third-person aiming, ammunition/reload and selectable weapon catalog; all weapons is an advertised scope, seasonal availability remains unknown.
- Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.
- Equipped weapon ownership and selection inventory.
- Owned grid construction placement and edit validation for walls, floors and ramps.
- Runtime collision updates for constructed/edited/destroyed structures; static BlockingVolume alone cannot provide this.
- Gold ledger grants exactly 5 per credited elimination.
- Save and restore scoreboard statistics and the associated gold ledger; exact stat fields beyond eliminations unknown.

## capabilities missing

- combat-abilities
- construction-placement
- currency-transactions
- inventory-ownership
- mutable-world-collision
- persistent-state
- weapon-handling
- world-calendar-scheduling

**id:** the-pit-free-for-all

## aliases

- the pit
- pit ffa
- thepit
- geerzy pit
- free for all pit
- 4590-4493-7113

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 6,916 players right now in retrieved island-page snapshot; 139,621 all-time peak on 2024-11-30. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/4590-4493-7113

**as of:** 2026-10

## routing

### genres

- shooter
- practice
- free for all

### keywords

- the pit
- all weapons
- respawn
- 5 gold
- build reset

