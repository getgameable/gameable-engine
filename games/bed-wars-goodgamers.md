# Bed Wars

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A team base battle where trios protect their bed, gather diamonds and destroy rival beds before eliminating opponents.

**core loop:** Collect upgrade resources, strengthen the base, defend its bed, then coordinate an attack on a rival bed.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** battle-royale

**template fit notes:** Battle-royale provides team elimination and final-team victory; add resource collection, upgrade shops and bed-gated respawns. This is not a full crafting-survival loop.

## rules

**objective:** Destroy enemy beds and eliminate their teams.

**lose conditions:** Team defeat follows loss of its bed and elimination of its remaining players; exact respawn timing and sudden-death settings unknown.

**scoring:** Diamonds purchase base upgrades; team survival decides the match. Exact shop prices and other currencies unknown.

**round structure:** Four teams of three (creator website), up to 12 players; team elimination match; duration unknown.

### key mechanics

- Four teams of three, confirmed by the creator website.
- Defend a destructible team bed.
- Collect diamonds to upgrade the base.
- Enemy beds must be destroyed as part of eliminating opposing teams.
- Bed-dependent respawn is the reconstruction interpretation of the win rule; exact implementation is not stated in the retrieved listings.

## players

**min:** 1

**max:** 12

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; mouse select menu entries; Escape pause/settings.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; D-pad navigate upgrade/inventory panels, confirm/cancel buttons.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; tap clearly separated menus; parkour needs a large jump button and reliable camera drag.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Separated team bases connected by contested resource routes; precise bridge-building and layout rules unknown.

## ui hud

- Proposed HUD: team color and roster, bed-intact icons for every team, alive players, diamond balance, shop and upgrade prices, health/shield, weapon inventory, respawn/spectate screen, team victory.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Team identity, remaining teams/bed state and objective notices sit in the upper/peripheral HUD over color-coded island bases; native health/shield remains lower-left and weapon/ammo slots lower-right. Diamond purchases use local base-shop/upgrade prompts or modal item choices, while the documented build-break warning is specifically at the bottom of the screen; exact team-strip geometry is unverified.

**typography:** Bold condensed sans serif for objectives, white shadowed figures and large team-colored status labels; Google Font: Barlow Condensed.

**palette:**

- #FFFFFF objective/price text (approximate)
- #19243B dark shop/score backing (approximate)
- #EB5151 red-team/status accent (approximate)
- #428EE9 blue-team/status accent (approximate)
- #58D7EA diamond costs (approximate)
- #F2CE4F warnings and upgrade emphasis (approximate)

**screens:**

- Team ready: trios join color-coded bases and receive protect/destroy-bed instructions.
- Base shop/upgrades: item or upgrade choices with diamond requirements; exact custom catalog styling unverified.
- Active raid: team/bed status and native equipment HUD stay visible over building and island traversal.
- Build warning: bottom-screen notice announces breaking/clearing builds; this replaced an older glowing-pulse treatment.
- Death/respawn: recover while the bed allows it; once eliminated from further respawns, transition to spectator status.
- Bed destruction/team result: high-priority objective notice, then final surviving-team result and next-match flow.
- Cosmetics/pause: in-island cosmetic shop announcements and Fortnite settings/leave overlay.

**notes:** Team-colored bases, vulnerable-bed status and diamond purchasing make the UI an objective-defense game rather than plain elimination scoring. Custom layout/colors are reconstructed except the documented bottom build warning; do not copy Good Gamers branding, Fortnite art or shop cosmetics.

ui sources: https://www.fortnite.com/@goodgamers/7048-8422-2298, https://communities.epicgames.com/thread/build-break-warning-system/CRHC, https://getreadyup.com/project/7048-8422-2298

## juice

- Collect diamonds: resource pickups disappear with native pickup feedback and the spendable total changes.
- Purchase upgrade: the diamond balance falls and the base/equipment improves; a short transaction response is typical, exact sound unverified.
- Build bridge/defense: blueprints snap into physical pieces with placement sounds and material consumption.
- Build degradation warning: a notice appears at the bottom before breaking builds; use this documented replacement for the older glowing pulse.
- Damage bed: repeated hits and visible target response make the objective under attack; exact unique alarm is unverified.
- Destroy bed: an objective-state change announces lost respawn protection; destroyed-bed icon/notice styling is unverified.
- Combat elimination: native hit numbers, shield crack and elimination cue confirm local fights; death may still lead to respawn.
- Final team elimination/win: remaining-team state resolves into team victory/result feedback; the exact fanfare and result-card art are unverified.

**look feel:** Alternating resource runs, hurried defense and coordinated base raids; strong team colors make ownership obvious.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** 1–12 players, four teams of three; derived damage/death hooks disable a team respawn only after its bed is destroyed, as the card reconstruction interpretation. Last surviving team wins; respawn delay and sudden death unknown.
- **name:** GameState; **role:** Four team bed-intact flags, alive/respawn-eligible seats, resource generator state and winning team.
- **name:** PlayerState; **role:** Team 0–3 with at most 3 seats each, diamonds, purchased base upgrades and current equipment.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Team base spawns with seat/tag allocation for four teams of three.
- **name:** MeshActor; **role:** Separated bases and contested routes; fixed bed visuals only, custom component owns destructible bed state.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Pickup; **role:** Diamond resource collection; give item rewards through shared inventory and generator logic; respawnSeconds/rate unknown.
- **name:** Interactable; **role:** Team shops/base-upgrade stations; onInteract requests a priced team purchase.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.
- **name:** worldWidget; **on:** MeshActor (team bed); **role:** Bed intact/destroyed and team base-upgrade status.

### custom

- **what:** Destructible team-bed health/ownership and damage events; update GameState so GameMode gates respawns and evaluates team defeat. Exact durability unknown.; **capability:** objective-scoring
- **what:** Diamond resource generators and collection availability; exact rates and any other currencies unknown.; **capability:** production-scheduling
- **what:** Team shop transactions and diamond spending; prices unknown.; **capability:** currency-transactions
- **what:** Purchased base upgrade effects and team unlock state; upgrade list unknown.; **capability:** progression-upgrades
- **what:** Original team-combat weapons and held equipment for attacking beds/players; exact weapon catalog unknown.; **capability:** weapon-handling
- **what:** Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.; **capability:** combat-abilities
- **what:** Conditional only: bridge/build construction if verified later; do not enable or assume bridge rules now.; **capability:** construction-placement

**hud:** matchSummary(): winning team and eliminations; extra widgets: four bed states, surviving teams, respawn eligibility, diamonds, shop prices and base upgrades.

**level:** src/level.json places four base groups of MeshActors/BlockingVolumes and tagged PlayerStarts, diamond Pickups and shop Interactables. Bed visuals receive custom objective damage logic. Bridge construction stays deferred because the card has not verified it. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 12 players; replicate movement, interactions, ownership and shared progression; authoritative rewards and saves.

**ip note:** Use Bed Wars only as a reference/search label. Do not ship its title, creator branding (goodgamers), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 3

**why:** Captured compounds work as bases but destructive objectives and any constructed bridges need independent geometry.

**adaptation:** Use a captured industrial yard with four compounds, original generator-core objectives replacing beds, and authored resource routes.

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
- Pickup
- Interactable
- Projectile
- characterMovement
- cameraArm
- cameraComponent
- worldWidget

### missing

- Destructible team-bed health/ownership and damage events; update GameState so GameMode gates respawns and evaluates team defeat. Exact durability unknown.
- Diamond resource generators and collection availability; exact rates and any other currencies unknown.
- Team shop transactions and diamond spending; prices unknown.
- Purchased base upgrade effects and team unlock state; upgrade list unknown.
- Original team-combat weapons and held equipment for attacking beds/players; exact weapon catalog unknown.
- Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.
- Conditional only: bridge/build construction if verified later; do not enable or assume bridge rules now.

## capabilities missing

- construction-placement
- currency-transactions
- objective-scoring
- production-scheduling
- round-phase-orchestration
- teams-roles-loadouts

**id:** bed-wars-goodgamers

## aliases

- bedwars fortnite
- bed wars trios
- good gamers bedwars
- 7048-8422-2298

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 8,853 players right now in retrieved island-page snapshot; 66,058 all-time peak on 2023-11-12. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/7048-8422-2298

**as of:** 2026-10

## routing

### genres

- team strategy
- pvp
- base defense

### keywords

- bed wars
- trios
- diamonds
- protect bed
- destroy base

