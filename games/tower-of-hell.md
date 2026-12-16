# Tower of Hell

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** Climb a randomly assembled tower of obstacles before the shared clock expires, with no checkpoints.

**core loop:** Read the next colored section, time jumps over gaps and moving hazards, recover a fall if possible or restart the climb.

**template:** obby-race

**template status:** exists

**Base template:** race

**Start instruction:** Start from the race template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** obby

**template fit notes:** The candidate obby supplies jumps, hazards, timers and resets; add vertical random section assembly, strict no-checkpoint behavior and finisher-driven time acceleration.

## rules

**objective:** Reach and touch the finish before the round clock expires.

**lose conditions:** Lethal hazards reset you to the bottom; a fall can drop you to lower geometry instead of killing you. Time expiration replaces the tower.

**scoring:** Completion/wins, XP/progression and coins; default Noob tower pays up to 100 coins based on progress according to its wiki.

**round structure:** Default Noob towers assemble 6 sections with an 8-minute starting timer; finishers accelerate the remaining shared clock. Pro/private variants differ.

### key mechanics

- Randomize section sequence each round so players cannot memorize one permanent route.
- There are no standard checkpoints; dying does not preserve the highest section reached.
- Use narrow beams, moving/rotating platforms and lethal parts; collision precision matters more than realistic surface detail.
- Touching the finish speeds the shared timer and pressures players still climbing; exact current stacking multiplier unknown.
- Round reset builds a new tower; progress within the old layout does not carry to the next.
- Coins buy gears/mutators; some modifiers affect the whole round, so display active modifiers rather than silently altering movement.

## players

**min:** 1

**max:** 20

**mode:** party

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** WASD move, Space jump, mouse rotate/zoom, Shift Lock where enabled; click shop/gear menus.

**gamepad:** Left stick movement, right stick camera and jump button; exact native gear/menu bindings unknown.

**touch:** Joystick, swipe camera and jump; keep jump placement clear for precise repeated landings; touch shop/gear.

**movement:** Precision running/jumping, ladders/trusses and moving-platform traversal; falls and hazard resets.

**ai:** No enemy AI; timed moving obstacles are deterministic scripted actors.

**world:** Vertical cylindrical tower with a bottom lobby and stacked, differently colored platforming sections.

## ui hud

- Shared countdown and acceleration indicator
- Vertical player/progress markers and section colors
- Coins and XP/level
- Equipped gear hotbar
- Shop: gears, mutators and cosmetic effects
- Active round modifiers
- Finish/win feedback and new-tower reset

## ui style

**layout:** A large plain countdown sits top-center, with a speed multiplier beside it once finishes accelerate time. A thin right-side vertical tower strip mirrors section colors and carries player-position markers; coins and the shop/menu toggle sit bottom-left, XP/level near the lower edge and purchased gear in the bottom hotbar.

**typography:** Plain rounded/light-to-medium sans serif, large uncluttered white timer numerals and compact mixed-case menu labels, with modest dark shadow; Google Font: Nunito Sans.

**palette:**

- #FFFFFF timer and menu labels (approximate)
- #2D2D2D translucent shop panels (approximate)
- #B7B7B7 inactive controls/dividers (approximate)
- #F1C84B coin emphasis (approximate)
- #69C9DB selected/control accents (approximate)

**screens:**

- Arrival: spawn at the foot of the active tower; its current timer is already running.
- Shop/menu: dark overlay tabs for settings, effects and shop; shop subdivides into gears, mutators and coins.
- Climb: only timer, vertical progress strip and minimal currency/level information compete with the geometry.
- Finish: reach the bright top/end area, receive progress rewards and accelerate the shared countdown; no compulsory full-screen podium.
- Death/fall: fall back to lower geometry or die/respawn at the base without a conventional game-over card.
- Tower reset: timer exhaustion replaces the tower and restarts the shared round.
- Pause/settings: Roblox or in-game options over the live timer, with server mutators affecting the world.

**notes:** The color-segmented vertical progress strip and increasingly fast timer are the signature UI, not a checkpoint map. Use original section geometry, effects, sounds and menu icon instead of the title, studio logo or copied obstacle layouts.

ui sources: https://tower-of-hell.fandom.com/wiki/Menu, https://tower-of-hell.fandom.com/wiki/Noob_Towers, https://towerofhell.wiki/

## juice

- Jump/land: small Roblox jump/landing sounds accompany direct avatar movement; there is little automatic camera shake.
- Climb higher: the player marker moves up the colored strip, supplying progress without repeated large reward pop-ups.
- Fall: the camera follows the long drop and the marker descends; losing height itself is the failure feedback.
- Touch kill part: immediate avatar death/breakup and a short death sound interrupt the climb, followed by base respawn.
- Reach finish: a completion/reward indication and the shared time-speed multiplier mark success; background music continues rather than a long victory cutscene.
- Another player finishes: the multiplier increases and timer digits tick faster for everyone, visibly raising urgency.
- Buy mutator: a shared notification identifies the change and the world responds immediately, such as altered gravity, speed, fog or colors.
- Time runs out: the old tower clears and a newly colored route appears with a reset timer, beginning another attempt.

**look feel:** Abstract colored geometry, minimal decoration, focused jumping and frustration-driven immediate retries.

**session length:** 8-minute initial default round, shortened by finishers; players may retry repeatedly during the same tower.

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Default Noob round starts at 480 seconds with 6 sections; finish touch wins and accelerates remaining shared time; expiry replaces the tower. Death respawns only at bottom, never highest progress. Unknown stacking multiplier and Pro/private policies stay configurable.
- **name:** GameState; **role:** Round lifecycle, remaining time and winning seats; custom timer view includes current acceleration and active mutators.
- **name:** PlayerState; **role:** Wins/deaths and round progress; custom profile owns coins, XP/level and gear.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route precision movement/jump, camera/Shift Lock, gear and mutator-shop actions.

### actors

- **name:** PlayerStart; **role:** Bottom-lobby spawn/respawn only; no CheckpointVolume.
- **name:** MovingPlatform; **role:** Kinematic translating platforms with authored points, positive seconds and loop/pingPong mode.
- **name:** KillVolume; **role:** Only below the tower or at explicit lethal parts; ordinary falls can land on lower sections.
- **name:** TriggerBox; **role:** Finish-touch and section-progress signals; finish callback applies timer acceleration.
- **name:** BlockingVolume; **role:** Exact beams, platforms and safe lower landing collision.
- **name:** MeshActor; **role:** Colored section visuals and fixed platform geometry; custom hazards handle rotated collision.
- **name:** Interactable; **role:** Gear/mutator shop hooks.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Precision running/jumping collision. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Rotate/zoom follow and Shift Lock input handling.
- **name:** carryRiders; **on:** MovingPlatform; **role:** Carry riders on translated platforms.
- **name:** rotatingMovement; **on:** Custom rotating obstacle actor; **role:** Visual rotation; custom collision synchronization must match lethal/collidable geometry.
- **name:** audioComponent; **on:** Custom round director actor; **role:** Finish, death and tower-reset cues.

### custom

- **what:** Randomly select/order 6 default sections per tower, rebuild on expiry and discard prior-layout progress.; **capability:** procedural-level-assembly
- **what:** Precisely rotate and synchronize collision/lethal geometry; use instant death contacts rather than arbitrary interval damage for kill parts; falls onto lower safe geometry remain playable.; **capability:** mutable-world-collision
- **what:** Shared 480-second initial timer accelerated by each eligible finisher; stacking factor and Pro/private variants remain configurable.; **capability:** round-phase-orchestration
- **what:** Ladders/trusses and precise attachment transitions beyond base walk/jump.; **capability:** specialized-traversal
- **what:** Wins, XP/levels, progress-based default Noob payout up to 100 coins and persistent gear progression.; **capability:** progression-upgrades
- **what:** Coin rewards and gear/mutator shop purchases.; **capability:** currency-transactions
- **what:** Equipped gear actions and round-wide movement/hazard mutators, with active modifiers exposed to HUD.; **capability:** item-interaction-states
- **what:** Synchronize the 20-player tower and obstacle interest sets.; **capability:** large-session-streaming

**hud:** matchSummary() for built-in lifecycle/stat fields; extra HUD widgets: Shared countdown and acceleration indicator; Vertical player/progress markers and section colors; Coins and XP/level; Equipped gear hotbar; Shop: gears, mutators and cosmetic effects; Active round modifiers; Finish/win feedback and new-tower reset. Custom state supplies fields absent from the built-in summary.

**level:** src/level.json places bottom PlayerStarts, finish/progress TriggerBoxes, translation MovingPlatforms, exact BlockingVolumes, selective KillVolumes, section meshes and shop Interactables; custom assembler selects 6 sections. No checkpoints anywhere. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** 20-player realtime position/obstacle synchronization; authoritative hazard deaths, finish detection and shared accelerated clock; low-rate progression.

**ip note:** Avoid Tower of Hell title/logo, exact sections, copyrighted music and cosmetic effects; create original modular platform routes.

## gsplat fit

**score:** 2

**why:** Floating precision platforms and lethal beams fight a static photoreal capture, which does not provide trustworthy collision or arbitrary moving structure.

**adaptation:** Capture an industrial shaft as background only; build every playable platform/hazard as exact mesh geometry and leave wide visual clearance from the splat.

## engine needs

### uses

- GameMode
- GameState
- PlayerState
- PlayerController
- PlayerStart
- MovingPlatform
- KillVolume
- TriggerBox
- BlockingVolume
- MeshActor
- Interactable
- characterMovement
- cameraArm
- carryRiders
- rotatingMovement
- audioComponent

### missing

- Randomly select/order 6 default sections per tower, rebuild on expiry and discard prior-layout progress.
- Precisely rotate and synchronize collision/lethal geometry; use instant death contacts rather than arbitrary interval damage for kill parts; falls onto lower safe geometry remain playable.
- Shared 480-second initial timer accelerated by each eligible finisher; stacking factor and Pro/private variants remain configurable.
- Ladders/trusses and precise attachment transitions beyond base walk/jump.
- Wins, XP/levels, progress-based default Noob payout up to 100 coins and persistent gear progression.
- Coin rewards and gear/mutator shop purchases.
- Equipped gear actions and round-wide movement/hazard mutators, with active modifiers exposed to HUD.
- Synchronize the 20-player tower and obstacle interest sets.

## capabilities missing

- currency-transactions
- mutable-world-collision
- procedural-level-assembly
- progression-upgrades
- round-phase-orchestration

**id:** tower-of-hell

## aliases

- toh
- tower of hell
- tower hell
- torre do inferno
- torre del infierno
- no checkpoint tower obby

**category:** roblox

**platform:** Roblox

## popularity

**evidence:** 42,172 concurrent players (rank 33); 29,269,247,637 lifetime visits (rank 8) in the captured Rolimon's indexed game table on 2026-10-26, 18:31:57 UTC (retrieval time; underlying rows update asynchronously). Ranks are within that table, not an official worldwide chart.

**source:** https://www.rolimons.com/gametable

**as of:** 2026-10

## routing

### genres

- platformer
- obby
- party

### keywords

- tower
- no checkpoints
- random sections
- precision jumping
- timer
- moving platforms

