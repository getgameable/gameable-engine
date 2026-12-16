# CRAZY RED VS BLUE

Generated from games/catalog.json by tools/games/build.mjs.

**pitch:** A red-versus-blue team deathmatch arena with a broad weapon selection and persistent elimination progression.

**core loop:** Pick a weapon, move from your team side into contested space, eliminate enemies, earn gold and return after death.

**template:** shooter

**template status:** exists

**Base template:** fps

**Start instruction:** Start from the fps template; the card's rules and HUD are the spec. Style the UI after the card's ui style section. Add the feedback from its juice section.

**template family:** fps

**template fit notes:** FPS supplies arena shooting and teams; switch to third-person aiming and add persistent rank, gold and weapon selection.

## rules

**objective:** Accumulate eliminations for your side and progress personal rank; finite team victory threshold unknown.

**lose conditions:** Death interrupts combat; precise respawn delay and round-end rules unknown.

**scoring:** 10 gold per elimination; eliminations save; Bronze-to-top-tier rank progression advertised, thresholds unknown.

**round structure:** Ongoing team-deathmatch play; match timer and kill target unknown.

### key mechanics

- Red and blue teams oppose each other.
- All weapons advertised, with changing seasonal/custom additions.
- Award 10 gold per elimination.
- Persist eliminations.
- Custom scoreboard and progression from Bronze to the top tier.

## players

**min:** unknown

**max:** 18

**mode:** pvp

**local or online:** online

**camera:** third-person-follow

## controls

**keyboard mouse:** Proposed Gizmo bindings: WASD move, mouse look, Space jump, Shift sprint, E interact; left mouse fire, right mouse aim, R reload, 1–5 inventory; Q build, F edit, mouse select/place/confirm construction.

**gamepad:** Proposed: left stick move, right stick look, south button jump, left-stick click sprint, west button interact; RT fire, LT aim, reload/context button, shoulder buttons cycle inventory; separate build/edit mode.

**touch:** Proposed: left virtual stick, right drag to look, jump/sprint/interact buttons; aim/fire/reload and inventory buttons plus build/edit palette. Poor fit for competitive rapid edits without input matching.

**movement:** walk/run/jump

**ai:** None required by the published rules.

**world:** Two opposing team areas with common firing lanes and contested center; exact geometry unknown.

## ui hud

- Verified: custom scoreboard and saved eliminations.
- Proposed HUD: team color/score, personal eliminations, gold, rank/progress bar, health/shield, crosshair/ammo, inventory, weapon-selection menu, death/respawn feedback.
- Proposed shared screens: island instructions, input/settings menu, reconnect/leave menu. Exact original HUD layout is unknown.

## ui style

**layout:** Typical Fortnite health/shield bars remain lower-left and ammo/loadout/build information lower-right, with the reticle centered on the red/blue arena divide. A custom scoreboard, saved eliminations, gold and rank progress add a more conspicuous peripheral stat layer; team totals belong visually above the fight and personal progression beside the scoreboard, although exact custom widget placement is unverified.

**typography:** Condensed heavy uppercase sans serif for team/rank headings and large score numbers, white with dark shadow on saturated accents; Google Font: Barlow Condensed.

**palette:**

- #F04444 red team/score accent (approximate)
- #3488EB blue team/score accent (approximate)
- #FFFFFF counters and labels (approximate)
- #1D2335 scoreboard backing (approximate)
- #F2CE4C gold/rank rewards (approximate)
- #64D94D health/positive progress (approximate)

**screens:**

- Spawn/weapon selection: color-coded safe team area with large weapon selection and arena entry.
- Active combat: native shooter HUD with custom scoreboard and tracked personal eliminations.
- Rank progression: Bronze-to-top-tier rank/progress information attached to persistent play; exact bar geometry unverified.
- Special weapon/unlock: item prompts, prices or secret/unlock information in the base; selection changes with updates.
- Death/respawn: short native elimination and return to team spawn, sustaining continuous fighting.
- Scoreboard/pause: custom saved-stat view and Fortnite menu; the listing does not establish a fixed score-limit victory/results flow.

**notes:** Bold red/blue ownership and persistent rank advancement are the defining layer over constant shooter feedback. Custom widgets/colors are approximations; avoid RVB branding, Fortnite assets/audio and collaboration weapons/art such as Dune promotional content.

ui sources: https://www.fortnite.com/@rvb/2898-7886-8847, https://fortnite.gg/island/2898-7886-8847/history, https://www.fortnite.com/@rvb?lang=en-US

## juice

- Equip weapon: selection immediately changes the native hotbar/held model with a ready sound.
- Fire/hit: native muzzle flash, weapon report and floating damage numbers provide the rapid repeated reward.
- Headshot/shield crack: emphasized damage and blue shield-break sound/particles distinguish high-value hits.
- Eliminate: the saved elimination stat advances and the documented reward adds ten gold, alongside native kill text/audio.
- Gain rank progress: elimination/play progress moves the rank display toward the next tier; exact per-action gains and promotion sting are unverified.
- Take damage: shield/health bars and directional hit feedback expose incoming fire without hiding the crosshair.
- Respawn: brief death/dissolve feedback returns the player to their colored base for another attempt.
- Unlock special weapon: the owned/available state changes and a distinctive held weapon appears; custom ability effects/audio vary by weapon/update.

**look feel:** Clear red/blue contrast, constant ranged combat and visible rank growth; original weapon effects and audio required.

**session length:** unknown; public listing does not establish typical round/session duration

## Build with

### framework

- **name:** GameMode; **derive:** defineGameMode; **role:** Up to 18 players split red/blue; ongoing team deathmatch, killScore=1; each credited elimination awards 10 gold. Death interrupts play; respawn delay, round-end timer and team win threshold unknown.
- **name:** GameState; **role:** Red/blue team totals and ongoing match phase without an invented kill target.
- **name:** PlayerState; **role:** Team, eliminations, gold, Bronze-to-top-tier rank and weapon inventory; load/save eliminations.
- **name:** PlayerController; **derive:** definePlayerController; **role:** Possess definition.player; route the proposed keyboard/mouse, gamepad and touch movement, jump, sprint and interaction bindings, plus game-specific menus.
- **name:** CharacterActor; **derive:** defineActor; **role:** Original character bundle and animation for the player representation; characterMovement supplies locomotion, not FlyingPawn flight.

### actors

- **name:** PlayerStart; **role:** Team-tagged red/blue starts for up to 18 seats; exact allocation unknown.
- **name:** MeshActor; **role:** Opposing team areas, firing lanes and contested center.
- **name:** BlockingVolume; **role:** Fixed collision proxies with authored halfExtents aligned to playable scenery.
- **name:** Projectile; **role:** Owner-attributed swept shots for projectile weapons; speed, damage, gravityScale, bounces and lifeSpan supplied by custom weapon data; hitscan handled separately.
- **name:** Interactable; **role:** Team weapon selection; onInteract uses the changing original weapon catalog.

### components

- **name:** characterMovement; **on:** definition.player body; **role:** Walk, run and jump with collision on authored playable surfaces. Move the player with collision: 'Pawn'; capsule sweeps, wall sliding, step-up, floors and slopes; characters block one another. See docs/recipes/walk-with-character-movement.md.
- **name:** cameraArm; **on:** definition.player body; **role:** Third-person follow offset around the player.
- **name:** cameraComponent; **on:** definition.player body; **role:** Third-person-follow view and mouse/stick/touch look.

### custom

- **what:** All-weapons selection plus seasonal/custom weapon behavior, aiming and reload; exact catalog unknown.; **capability:** weapon-handling
- **what:** Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.; **capability:** combat-abilities
- **what:** Original weapon catalog and custom/seasonal additions; no invented seasonal inventory.; **capability:** configurable-content-tables
- **what:** Award exactly 10 gold per elimination in the authoritative ledger.; **capability:** currency-transactions
- **what:** Bronze-to-top-tier rank progression and custom scoreboard rank fields; thresholds unknown.; **capability:** progression-upgrades
- **what:** Save and restore eliminations and associated rank progression; gold persistence policy unknown.; **capability:** persistent-state
- **what:** Scale movement/combat room replication to 18 players.; **capability:** large-session-streaming

**hud:** matchSummary(): team totals and eliminations; custom scoreboard adds saved eliminations, rank (Bronze through the top tier), gold (+10 per kill), health/shield and weapon/ammo.

**level:** src/level.json places original team-area MeshActors/BlockingVolumes, tagged PlayerStarts and weapon Interactables; runtime Projectile shots use authored catalog data. Walls and solid level obstacles use body collision: 'BlockAll'; build tile walls with spawnTileColliders. Trigger/sensor bodies use collision: 'Trigger'.

**multiplayer needs:** Realtime rooms for up to 18 players; server-authoritative movement, shots, damage, inventory and eliminations; replicate construction edits when enabled.

**ip note:** Use CRAZY RED VS BLUE only as a reference/search label. Do not ship its title, creator branding (rvb), Fortnite assets, music, UI art or recognizable licensed characters; implement original environments and characters.

## gsplat fit

**score:** 4

**why:** Two-sided combat fits a captured yard well; color overlays and cover can be authored without changing the splat.

**adaptation:** Capture an industrial courtyard, mark bases with red/blue lights and use separate collision cover and neutral original weapons.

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

- All-weapons selection plus seasonal/custom weapon behavior, aiming and reload; exact catalog unknown.
- Health/shield and damage resolution integrated with GameMode death scoring; exact health, shield and damage tables unknown.
- Original weapon catalog and custom/seasonal additions; no invented seasonal inventory.
- Award exactly 10 gold per elimination in the authoritative ledger.
- Bronze-to-top-tier rank progression and custom scoreboard rank fields; thresholds unknown.
- Save and restore eliminations and associated rank progression; gold persistence policy unknown.
- Scale movement/combat room replication to 18 players.

## capabilities missing

- configurable-content-tables
- currency-transactions
- progression-upgrades
- round-phase-orchestration
- teams-roles-loadouts
- weapon-handling

**id:** crazy-red-vs-blue

## aliases

- crazy rvb
- red vs blue
- red versus blue
- rojo vs azul
- vermelho contra azul
- 2898-7886-8847

**category:** uefn

**platform:** Fortnite Creative / UEFN

## popularity

**evidence:** 2,243 players right now in retrieved island-page snapshot; 163,049 all-time peak on 2024-03-09. Counts are not a simultaneous census. Retrieved 2026-10-26.

**source:** https://fortnite.gg/island/2898-7886-8847

**as of:** 2026-10

## routing

### genres

- shooter
- team deathmatch
- practice

### keywords

- red vs blue
- rvb
- 10 gold
- rank
- all weapons

